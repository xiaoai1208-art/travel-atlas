import { cn } from '../../lib/cn'
import { useI18n } from '../../i18n/I18nProvider'
import type { Lang } from '../../i18n/I18nProvider'

const options: Array<{ value: Lang; label: string }> = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'EN' },
]

/** Segmented 中文 / EN switch from the original top bar. */
export function LanguageToggle() {
  const { lang, setLang, t } = useI18n()
  return (
    <div role="radiogroup" aria-label={t('nav.language')} className="inline-flex rounded-full border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={lang === o.value}
          onClick={() => setLang(o.value)}
          className={cn(
            'h-7 rounded-full px-3 text-xs font-bold transition-colors',
            lang === o.value ? 'bg-sage-500 text-white' : 'text-ink-soft hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
