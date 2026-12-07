import type { ReactNode } from 'react'
import { Eye } from 'lucide-react'
import { useT } from '../../i18n/I18nProvider'

/**
 * Read-only view for people who can only look at a shared trip: every button and field inside is
 * disabled (the server refuses their changes anyway); links keep working.
 */
export function ReadOnly({ when, children }: { when: boolean; children: ReactNode }) {
  const t = useT()
  if (!when) return <>{children}</>
  return (
    <>
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-sage-100 px-3 py-1 text-[12px] font-bold text-forest-700">
        <Eye className="size-3.5" aria-hidden /> {t('share.readOnly')}
      </p>
      <fieldset disabled className="m-0 min-w-0 border-0 p-0">
        {children}
      </fieldset>
    </>
  )
}
