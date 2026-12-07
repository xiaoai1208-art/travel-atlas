import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { zh } from './zh'
import type { MessageKey } from './zh'
import { en } from './en'

export type Lang = 'zh' | 'en'

const dictionaries: Record<Lang, Record<MessageKey, string>> = { zh, en }
const STORAGE_KEY = 'travel-atlas.lang'

/**
 * {n} is replaced by the value; {n|day|days} picks the singular when n is 1 (English plurals —
 * Chinese strings simply don't use it).
 */
export function interpolate(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s
  let out = s.replace(/\{(\w+)\|([^|}]*)\|([^}]*)\}/g, (m, k: string, one: string, many: string) => (k in vars ? (Number(vars[k]) === 1 ? one : many) : m))
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v))
  return out
}

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string
type I18nValue = { lang: Lang; setLang: (lang: Lang) => void; t: Translate }

const I18nContext = createContext<I18nValue | null>(null)

function readStoredLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'zh' || v === 'en') return v
  } catch {
    /* storage unavailable — fall back to default */
  }
  return 'zh'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readStoredLang)

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  }, [lang])

  const t = useCallback<Translate>(
    (key, vars) => {
      return interpolate(dictionaries[lang][key], vars)
    },
    [lang],
  )

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>')
  return ctx
}

export function useT(): Translate {
  return useI18n().t
}

/**
 * Renders a subtree in another language without changing the app's setting — used for a handbook
 * printed in English while the app is in Chinese, or the reverse.
 */
export function LangOverride({ lang, children }: { lang: Lang; children: ReactNode }) {
  const outer = useI18n()
  const t = useCallback<Translate>(
    (key, vars) => {
      return interpolate(dictionaries[lang][key], vars)
    },
    [lang],
  )
  const value = useMemo(() => ({ lang, setLang: outer.setLang, t }), [lang, outer.setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
