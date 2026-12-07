import { useState } from 'react'
import type { ReactNode } from 'react'
import { ImageOff } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useT } from '../../i18n/I18nProvider'

export type ImageCredit = {
  title?: string | null
  author: string | null
  licence: string | null
  licenceUrl: string | null
  sourceUrl: string
  /** Set when the place / dish had no photo of its own and one was found on Commons. */
  via?: 'depicts' | 'category' | 'search' | 'nearby'
  /** For via = "nearby": metres from the place where the photo was taken. */
  distanceM?: number
}

/** One-line attribution, e.g. "Photo: Jane Doe · CC BY-SA 4.0 · Wikimedia Commons". */
export function CreditLine({ credit, className, tone = 'muted' }: { credit: ImageCredit; className?: string; tone?: 'muted' | 'light' }) {
  const t = useT()
  const parts = [credit.author ?? t('media.unknownAuthor'), credit.licence ?? t('media.unknownLicence')]
  return (
    <a
      href={credit.sourceUrl}
      target="_blank"
      rel="noreferrer"
      className={cn('block truncate text-[11px] hover:underline', tone === 'light' ? 'text-white/80' : 'text-muted', className)}
      title={[credit.via === 'nearby' ? t('media.nearbyHint') : null, credit.title, ...parts].filter(Boolean).join(' · ')}
    >
      {credit.via === 'nearby' && (
        <span className="font-bold">{credit.distanceM !== undefined ? t('media.nearbyDist', { m: credit.distanceM }) : t('media.nearby')} · </span>
      )}
      {t('media.photo')}: {parts.join(' · ')} · Wikimedia Commons
    </a>
  )
}

/** Lazy image with a graceful placeholder when it is missing or fails to load. */
export function RemoteImage({ src, alt, className, placeholder }: { src: string | null | undefined; alt: string; className?: string; placeholder?: ReactNode }) {
  const [failed, setFailed] = useState(false)
  const t = useT()
  if (!src || failed) {
    return (
      <div className={cn('logo-tile flex items-center justify-center text-white/85', className)} role="img" aria-label={alt}>
        {placeholder ?? (
          <span className="flex flex-col items-center gap-1 text-[11px]">
            <ImageOff className="size-5" aria-hidden />
            {t('media.noImage')}
          </span>
        )}
      </div>
    )
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className={cn('object-cover', className)} />
}
