import type { Env } from '../env.js'
import { AppError, ProviderError } from '../lib/errors.js'
import type { ProviderFetcher } from '../providers/fetcher.js'
import type { JsonSchema } from './prompts.js'

export type LlmMessage = { role: 'system' | 'user' | 'assistant'; content: string }

type Completion = { choices?: Array<{ message: { content: string | null }; finish_reason?: string }>; usage?: { total_tokens: number } }

type AiTarget = { provider: 'groq' | 'gemini' | 'ollama'; label: string; url: string; model: string; keyed: boolean; jsonMode: boolean; fallbacks: string[] }

const DEFAULT_MODEL = { groq: 'openai/gpt-oss-120b', gemini: 'gemini-3.5-flash-lite', ollama: 'qwen3:8b' } as const
/** Other free models tried in order when the main one is overloaded (HTTP 503) or rate-limited. */
const FALLBACKS = { groq: ['llama-3.3-70b-versatile'], gemini: ['gemini-3.6-flash', 'gemini-3.8-flash'], ollama: [] as string[] } as const

/** Which AI service to use: AI_PROVIDER if set, otherwise whichever key is present (Gemini first). */
export function aiTarget(env: Env): AiTarget | null {
  const pick = env.AI_PROVIDER ?? (env.GEMINI_API_KEY ? 'gemini' : env.GROQ_API_KEY ? 'groq' : null)
  if (!pick) return null
  const model = env.AI_MODEL ?? DEFAULT_MODEL[pick]
  if (pick === 'gemini')
    return env.GEMINI_API_KEY
      ? { provider: 'gemini', label: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model, keyed: true, jsonMode: false, fallbacks: FALLBACKS.gemini.filter((m) => m !== model) }
      : null
  if (pick === 'groq')
    return env.GROQ_API_KEY ? { provider: 'groq', label: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions', model, keyed: true, jsonMode: true, fallbacks: FALLBACKS.groq.filter((m) => m !== model) } : null
  return { provider: 'ollama', label: 'Ollama', url: `${env.OLLAMA_URL.replace(/\/$/, '')}/v1/chat/completions`, model, keyed: false, jsonMode: true, fallbacks: [] }
}

export function assistantConfigured(env: Env) {
  return aiTarget(env) !== null
}

/**
 * One chat completion on an OpenAI-compatible endpoint (Gemini, Groq or Ollama), asking for a JSON object.
 * Keys are attached by the fetcher (server side only); conversations are never cached.
 */
export async function completeJson<T>(fetcher: ProviderFetcher, env: Env, input: LlmMessage[], maxTokens = 1200, schema?: JsonSchema): Promise<T> {
  const target = aiTarget(env)
  if (!target) throw new AppError(503, 'assistant_not_configured', 'The AI assistant needs GEMINI_API_KEY, GROQ_API_KEY or AI_PROVIDER=ollama in server/.env.')
  // One system message: some OpenAI-compatible services only honour the first.
  const system = input.filter((m) => m.role === 'system').map((m) => m.content)
  if (!target.jsonMode && !schema) system.push('Answer with the JSON object only, no other text.')
  const messages: LlmMessage[] = [{ role: 'system', content: system.join('\n\n') }, ...input.filter((m) => m.role !== 'system')]
  // A schema makes the service return exactly the fields the app expects (Gemini and Groq support it).
  const responseFormat =
    schema && target.provider !== 'ollama'
      ? { type: 'json_schema', json_schema: { name: schema.name, schema: schema.schema } }
      : target.jsonMode
        ? { type: 'json_object' }
        : undefined
  let data: Completion | undefined
  let lastError: unknown
  for (const model of [target.model, ...target.fallbacks]) {
    try {
      data = (
        await fetcher.fetchJson<Completion>(target.provider, {
          url: target.url,
          method: 'POST',
          auth: target.keyed ? { type: 'header', name: 'Authorization', prefix: 'Bearer ' } : undefined,
          noCache: true,
          // The next model is the retry: fail fast instead of waiting on an overloaded one.
          retries: target.provider === 'ollama' ? 0 : 1,
          timeoutMs: target.provider === 'ollama' ? 240_000 : 35_000,
          body: {
            model,
            messages,
            temperature: 0.4,
            // Gemini's thinking counts against the limit; leave room so the answer is not cut off.
            max_tokens: target.provider === 'gemini' ? Math.max(maxTokens * 3, 2048) : maxTokens,
            ...(responseFormat ? { response_format: responseFormat } : {}),
          },
        })
      ).data
      break
    } catch (e) {
      lastError = e
      const busy = e instanceof ProviderError && (['provider_rate_limited', 'provider_timeout', 'provider_network'].includes(e.code) || / HTTP (503|500|529)\b/.test(e.message))
      if (!busy) throw e
    }
  }
  if (!data) {
    if (lastError instanceof ProviderError && !/ HTTP 429\b/.test(lastError.message) && lastError.code !== 'provider_rate_limited')
      throw new ProviderError(target.provider, 'rate_limited', `All ${target.label} models are busy right now. ${lastError.message}`)
    throw lastError
  }
  const text = data.choices?.[0]?.message.content ?? ''
  if (!text.trim()) throw new AppError(502, 'assistant_empty', `The AI model returned an empty answer (finish reason: ${data.choices?.[0]?.finish_reason ?? 'unknown'}).`)
  return parseJsonObject<T>(text)
}

/** Parse the model's JSON; tolerate code fences or text around the object. */
export function parseJsonObject<T>(text: string): T {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')
  try {
    return JSON.parse(trimmed) as T
  } catch {
    const a = trimmed.indexOf('{')
    const b = trimmed.lastIndexOf('}')
    if (a >= 0 && b > a) return JSON.parse(trimmed.slice(a, b + 1)) as T
    throw new AppError(502, 'assistant_bad_output', `The AI model returned something that is not JSON: ${trimmed.slice(0, 200)}`)
  }
}
