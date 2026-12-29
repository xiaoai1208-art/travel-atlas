import { Hono } from 'hono'
import { z } from 'zod'
import { aiTargets } from '../assistant/llm.js'
import { createConversation, deleteConversation, getConversation, getProgress, listConversations, requireConversationOwner, sendMessage } from '../assistant/service.js'
import { userOf } from '../lib/session.js'
import type { AppContext } from '../context.js'
import { AppError } from '../lib/errors.js'

const lang = z.enum(['zh', 'en'])

export function assistantRoutes(ctx: AppContext) {
  const r = new Hono()
  /** One message at a time per conversation. */
  const busy = new Set<string>()

  r.get('/status', (c) => {
    const [t, ...rest] = aiTargets(ctx.env)
    return c.json({
      configured: Boolean(t),
      provider: t?.label ?? null,
      model: t?.model ?? null,
      usageToday: t ? ctx.fetcher.usageToday(t.provider) : null,
      // Used when the first service is busy or out of today's free quota.
      backups: rest.map((b) => ({ provider: b.label, model: b.model, usageToday: ctx.fetcher.usageToday(b.provider) })),
    })
  })

  // Conversations are personal: someone else's is "not found".
  r.use('/conversations/:id/*', async (c, next) => {
    requireConversationOwner(ctx, c.req.param('id')!, userOf(c).id)
    await next()
  })
  r.use('/conversations/:id', async (c, next) => {
    requireConversationOwner(ctx, c.req.param('id')!, userOf(c).id)
    await next()
  })

  r.get('/conversations', (c) => c.json({ conversations: listConversations(ctx, userOf(c).id) }))

  r.post('/conversations', async (c) => {
    const body = lang.safeParse((await c.req.json().catch(() => ({})) as { lang?: string }).lang)
    return c.json(createConversation(ctx, body.success ? body.data : 'zh', userOf(c).id), 201)
  })

  // `busy`: a reply is still being made (the traveller may have left the page and come back).
  r.get('/conversations/:id', (c) => c.json({ ...getConversation(ctx, c.req.param('id')), busy: busy.has(c.req.param('id')!) }))

  // What the assistant is doing right now for this conversation (while a reply is being made).
  r.get('/conversations/:id/progress', (c) => c.json({ progress: getProgress(c.req.param('id')!) }))

  r.delete('/conversations/:id', (c) => {
    deleteConversation(ctx, c.req.param('id'))
    return c.body(null, 204)
  })

  r.post('/conversations/:id/messages', async (c) => {
    const parsed = z.object({ text: z.string().trim().min(1).max(2000), lang }).safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) throw new AppError(400, 'validation_error', 'text (1–2000 characters) and lang are required')
    const id = c.req.param('id')
    if (busy.has(id)) throw new AppError(409, 'assistant_busy', 'The assistant is still answering the previous message.')
    busy.add(id)
    ctx.landmarkJob.yieldFor(120_000)
    try {
      return c.json(await sendMessage(ctx, id, parsed.data.text, parsed.data.lang))
    } finally {
      busy.delete(id)
      ctx.landmarkJob.resume()
    }
  })

  return r
}
