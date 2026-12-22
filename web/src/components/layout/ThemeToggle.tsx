import { Monitor, Moon, Sun } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import { useTheme } from '../../lib/theme'
import type { ThemeChoice } from '../../lib/theme'

const NEXT: Record<ThemeChoice, ThemeChoice> = { system: 'light', light: 'dark', dark: 'system' }

/** One round button: follow the device → light → dark → follow the device. */
export function ThemeToggle() {
  const { t } = useI18n()
  const { choice, dark, setTheme } = useTheme()
  const now = t(`theme.${choice}`)
  return (
    <button
      type="button"
      onClick={() => setTheme(NEXT[choice])}
      className="inline-flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-soft transition-colors hover:text-ink"
      aria-label={t('theme.toggle', { now, next: t(`theme.${NEXT[choice]}`) })}
      title={t('theme.toggle', { now, next: t(`theme.${NEXT[choice]}`) })}
    >
      {choice === 'system' ? <Monitor className="size-4" /> : dark ? <Moon className="size-4" /> : <Sun className="size-4" />}
    </button>
  )
}
