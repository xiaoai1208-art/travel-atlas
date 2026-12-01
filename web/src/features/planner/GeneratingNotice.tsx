import { useEffect, useRef } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'

export function GeneratingNotice({ destination }: { destination: string }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  // The form above is taller than this notice; keep the notice in view while waiting.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [])
  return (
    <div ref={ref} className="flex flex-col items-center gap-3 py-12 text-center" role="status" aria-live="polite">
      <LoaderCircle className="size-8 animate-spin text-sage-500" aria-hidden />
      <div className="text-sm font-bold text-ink">{t('planner.generating', { destination })}</div>
      <p className="max-w-md text-xs text-ink-soft">{t('planner.generatingHint')}</p>
    </div>
  )
}
