import { useRef, useState } from 'react'
import { CheckCircle2, Copy, Play, Square, XCircle } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { cn } from '../lib/cn'
import { QA_SCENARIOS, type QaDay, type QaRun, type QaScenario } from '../features/qa/scenarios'

type Msg = { role: string; text?: string; cards?: Array<{ type: string; days?: Array<{ date: string; places?: string[] }> }>; card?: { type: string; days?: Array<{ date: string; places?: string[] }> } | null }
type Conv = { messages?: Msg[]; state?: { brief?: Record<string, unknown> & { cities?: Array<{ name: string; countryCode: string | null }>; countries?: string[] } }; busy?: boolean }
type Result = { id: string; status: 'pass' | 'fail' | 'error' | 'busy'; checks: Array<{ label: string; ok: boolean }>; seconds: number; last: string; conversation: string | null; error?: string }

const STORE = 'travel-atlas.qa-results'
const BUSY = /AI 服务现在太忙|too busy|busy right now/i
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } })
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${res.status}`)
  return (await res.json()) as T
}

/** Send one message and wait for the assistant's answer (the turn runs on the server; polled until done). */
async function turn(id: string, text: string, stop: () => boolean): Promise<Conv> {
  const before = (await json<Conv>(`/assistant/conversations/${id}`)).messages?.length ?? 0
  void fetch(`/api/assistant/conversations/${id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang: /[\u4e00-\u9fff]/.test(text) ? 'zh' : 'en' }) }).catch(() => undefined)
  const until = Date.now() + 8 * 60_000
  await sleep(3000)
  while (Date.now() < until && !stop()) {
    const c = await json<Conv>(`/assistant/conversations/${id}`)
    const msgs = c.messages ?? []
    if (!c.busy && msgs.length >= before + 2 && msgs[msgs.length - 1]!.role === 'assistant') return c
    await sleep(4000)
  }
  throw new Error(stop() ? 'stopped' : 'no answer in 8 minutes')
}

function toRun(c: Conv, firstUser: number, seconds: number): QaRun {
  const msgs = (c.messages ?? []).slice(firstUser)
  const replies = msgs.filter((m) => m.role === 'assistant').map((m) => m.text ?? '')
  let days: QaDay[] | null = null
  for (const m of msgs) {
    const plan = [...(m.cards ?? []), ...(m.card ? [m.card] : [])].find((x) => x.type === 'plan' && x.days)
    if (plan) days = plan.days!.map((d) => ({ date: d.date, places: d.places ?? [] }))
  }
  const brief = c.state?.brief ?? {}
  return { replies, last: replies[replies.length - 1] ?? '', cities: brief.cities ?? [], countries: brief.countries ?? [], days, brief, seconds }
}

async function runOne(s: QaScenario, stop: () => boolean): Promise<Result> {
  const t0 = Date.now()
  let id: string | null = null
  try {
    const made = await json<{ id?: string; conversation?: { id: string } }>('/assistant/conversations', { method: 'POST', body: '{}' })
    id = made.id ?? made.conversation?.id ?? null
    if (!id) throw new Error('no conversation id')
    const firstUser = (await json<Conv>(`/assistant/conversations/${id}`)).messages?.length ?? 0
    let c: Conv = {}
    for (const text of s.turns) {
      // The free model is often busy: wait (1, 2, 4, 4 minutes) and send the same turn again. Still busy is
      // not a failure of the app: the scenario is marked "AI busy" and can be run again.
      let busy = false
      for (let attempt = 0; attempt < 5; attempt++) {
        c = await turn(id, text, stop)
        const last = c.messages?.[c.messages.length - 1]?.text ?? ''
        busy = BUSY.test(last)
        if (!busy || stop()) break
        await sleep(Math.min(4, 2 ** attempt) * 60_000)
      }
      if (busy) return { id: s.id, status: 'busy', checks: [], seconds: Math.round((Date.now() - t0) / 1000), last: '', conversation: id, error: 'AI 服务太忙，稍后再跑' }
    }
    const run = toRun(c, firstUser, Math.round((Date.now() - t0) / 1000))
    const checks = s.checks.map((k) => {
      let ok = false
      try {
        ok = k.ok(run)
      } catch {
        ok = false
      }
      return { label: k.label, ok }
    })
    const pass = checks.every((k) => k.ok)
    return { id: s.id, status: pass ? 'pass' : 'fail', checks, seconds: run.seconds, last: run.last.slice(0, 600), conversation: id }
  } catch (e) {
    return { id: s.id, status: 'error', checks: [], seconds: Math.round((Date.now() - t0) / 1000), last: '', conversation: id, error: e instanceof Error ? e.message : String(e) }
  }
}

function loadSaved(): Record<string, Result> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, Result>
  } catch {
    return {}
  }
}

/**
 * Admin-only regression run of the QA scenarios against the real assistant: one after another (the free
 * model is rate-limited), each scored by its checks. Results stay in this browser.
 */
export function QaRunPage() {
  const [results, setResults] = useState<Record<string, Result>>(loadSaved)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(QA_SCENARIOS.map((s) => s.id)))
  const [running, setRunning] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const stopFlag = useRef(false)
  const [cleanup, setCleanup] = useState(true)

  const save = (next: Record<string, Result>) => {
    setResults(next)
    try {
      localStorage.setItem(STORE, JSON.stringify(next))
    } catch {
      // results only stay on screen
    }
  }

  async function run(ids: string[]) {
    stopFlag.current = false
    setStopping(false)
    let acc = { ...results }
    for (const s of QA_SCENARIOS.filter((x) => ids.includes(x.id))) {
      if (stopFlag.current) break
      setRunning(s.id)
      const r = await runOne(s, () => stopFlag.current)
      // Passing conversations are deleted (they only clutter the account); failing ones are kept to look at.
      if (cleanup && r.status === 'pass' && r.conversation) await fetch(`/api/assistant/conversations/${r.conversation}`, { method: 'DELETE' }).catch(() => undefined)
      if (r.status === 'busy' && r.conversation && cleanup) await fetch(`/api/assistant/conversations/${r.conversation}`, { method: 'DELETE' }).catch(() => undefined)
      acc = { ...acc, [s.id]: r }
      save(acc)
      // A pause between scenarios: the free model limits requests per minute.
      if (!stopFlag.current) await sleep(20_000)
    }
    setRunning(null)
  }

  const done = QA_SCENARIOS.filter((s) => results[s.id])
  const pass = done.filter((s) => results[s.id]!.status === 'pass').length
  const failedIds = done.filter((s) => results[s.id]!.status !== 'pass').map((s) => s.id)

  const summary = () =>
    QA_SCENARIOS.map((s) => {
      const r = results[s.id]
      if (!r) return `- ${s.name}：未运行`
      if (r.status === 'error') return `- ${s.name}：出错（${r.error}）`
      if (r.status === 'busy') return `- ${s.name}：AI 太忙，没跑成`
      const bad = r.checks.filter((k) => !k.ok).map((k) => k.label)
      return `- ${s.name}：${r.status === 'pass' ? '通过' : `不通过（${bad.join('；')}）`}，${r.seconds} 秒`
    }).join('\n')

  const toggle = (id: string) => setPicked((p) => {
    const n = new Set(p)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })

  return (
    <Container className="py-8">
      <h1 className="text-2xl font-extrabold text-forest-700">QA 回归测试</h1>
      <p className="mt-1 text-sm text-ink-soft">
        每个场景用真实的 AI 和地图数据跑一遍，按检查项判断。一个接一个跑（免费模型有频率限制），全部大约 40–90 分钟。结果只存在这个浏览器里。
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button icon={<Play className="size-4" />} disabled={!!running || !picked.size} onClick={() => void run([...picked])}>
          跑选中的 {picked.size} 个
        </Button>
        <Button variant="secondary" disabled={!!running || !failedIds.length} onClick={() => void run(failedIds)}>
          只跑没通过的 {failedIds.length} 个
        </Button>
        {running && (
          <Button variant="secondary" icon={<Square className="size-4" />} disabled={stopping} onClick={() => { stopFlag.current = true; setStopping(true) }}>
            {stopping ? '跑完这一个就停' : '停止'}
          </Button>
        )}
        <Button variant="ghost" icon={<Copy className="size-4" />} disabled={!done.length} onClick={() => void navigator.clipboard?.writeText(summary())}>
          复制结果
        </Button>
        <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-bold text-ink-soft">
          <input type="checkbox" checked={cleanup} onChange={(e) => setCleanup(e.target.checked)} />
          删除通过的测试对话
        </label>
        {done.length > 0 && (
          <span className="ml-auto text-sm font-bold text-forest-700">
            通过 {pass} / {done.length}
          </span>
        )}
      </div>

      {(['fixed', 'extra'] as const).map((g) => (
        <Card key={g} className="mt-5 p-0">
          <div className="border-b border-line px-4 py-2 text-xs font-bold text-ink-soft">{g === 'fixed' ? '固定场景（每轮都测）' : '补充场景'}</div>
          <ul>
            {QA_SCENARIOS.filter((s) => s.group === g).map((s) => {
              const r = results[s.id]
              return (
                <li key={s.id} className={cn('border-b border-line px-4 py-3 last:border-0', running === s.id && 'bg-sage-50')}>
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1" checked={picked.has(s.id)} onChange={() => toggle(s.id)} aria-label={s.name} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {r?.status === 'pass' ? <CheckCircle2 className="size-4 text-sage-500" aria-label="通过" /> : r?.status === 'busy' ? <span className="text-xs font-bold text-warning">AI 太忙</span> : r ? <XCircle className="size-4 text-danger" aria-label="不通过" /> : null}
                        <span className="font-bold text-ink">{s.name}</span>
                        {running === s.id && <span className="text-xs font-bold text-forest-700">运行中…</span>}
                        {r && <span className="text-xs text-ink-soft">{r.seconds} 秒</span>}
                        {r?.conversation && r.status !== 'pass' && <span className="text-xs text-ink-soft">对话留在 AI 助手的历史里</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-ink-soft">{s.turns.join(' → ')}</div>
                      {r?.error && <div className="mt-1 text-xs font-bold text-danger">出错：{r.error}</div>}
                      {r && r.checks.length > 0 && (
                        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                          {r.checks.map((k) => (
                            <li key={k.label} className={k.ok ? 'text-sage-600' : 'font-bold text-danger'}>
                              {k.ok ? '✓' : '✗'} {k.label}
                            </li>
                          ))}
                        </ul>
                      )}
                      {r && r.status !== 'pass' && r.last && <p className="mt-1 line-clamp-3 text-xs text-ink-soft">回复：{r.last}</p>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      ))}
    </Container>
  )
}
