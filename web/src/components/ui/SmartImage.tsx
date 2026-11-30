import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { ImageOff, Maximize2 } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useT } from '../../i18n/I18nProvider'
import { ImageViewer } from './ImageViewer'

/** Any photo we display. Width/height are the ORIGINAL file's dimensions when known. */
export type SmartImageSource = {
  url: string
  largeUrl?: string
  fullUrl?: string
  srcset?: Array<{ width: number; url: string }>
  width?: number | null
  height?: number | null
  title?: string | null
  author?: string | null
  licence?: string | null
  licenceUrl?: string | null
  sourceUrl?: string
}

type Variant = 'hero' | 'card'

const CARD_RATIO = 16 / 9
/** A card photo is cropped to fill only when its shape is within ~25 % of the frame; otherwise it is shown whole. */
const COVER_TOLERANCE = 1.25

function smallestAtLeast(src: SmartImageSource, width: number) {
  const list = src.srcset ?? []
  return list.find((s) => s.width >= width)?.url ?? list.at(-1)?.url ?? src.url
}

/**
 * Adaptive photo display.
 *
 * - The photo is never distorted, and is only cropped when its shape is already close to the frame (cards).
 * - Otherwise the complete photo is shown (object-fit: contain) over a blurred, dimmed copy of itself.
 * - hero: the frame follows the photo's own aspect ratio within sensible bounds and a maximum height.
 * - srcset lets the browser pick a sharp enough file; low-resolution photos are never enlarged far beyond their size.
 * - Loading skeleton, broken-image fallback, and a click-to-open full-image viewer with attribution.
 */
export function SmartImage({
  image,
  alt,
  variant,
  fallback,
  overlay,
  zoomable = false,
  aspect = CARD_RATIO,
  sizes,
  className,
}: {
  image: SmartImageSource | null | undefined
  alt: string
  variant: Variant
  /** Shown when there is no image or it fails to load (e.g. a flag). */
  fallback?: ReactNode
  /** Content laid over the bottom of a hero (caption, credit). */
  overlay?: ReactNode
  /** Click the photo to open the full-image viewer. Leave off when the photo sits inside a link. */
  zoomable?: boolean
  /** Card frame aspect ratio. */
  aspect?: number
  /** Approximate rendered width of the frame, for srcset selection. */
  sizes?: string
  className?: string
}) {
  const t = useT()
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [useFallbackSrc, setUseFallbackSrc] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)

  // Reset when the photo changes.
  const key = image?.url
  useEffect(() => {
    setStatus('loading')
    setNatural(null)
    setUseFallbackSrc(false)
  }, [key])

  // A cached image can finish loading before React attaches onLoad.
  useEffect(() => {
    const el = imgRef.current
    if (el?.complete && el.naturalWidth > 0) {
      setNatural({ w: el.naturalWidth, h: el.naturalHeight })
      setStatus('loaded')
    }
  }, [key, useFallbackSrc])

  const ratio = image?.width && image?.height ? image.width / image.height : natural ? natural.w / natural.h : null

  const fit: 'cover' | 'contain' = useMemo(() => {
    if (variant === 'hero' || ratio === null) return 'contain'
    const off = ratio > aspect ? ratio / aspect : aspect / ratio
    return off <= COVER_TOLERANCE ? 'cover' : 'contain'
  }, [variant, ratio, aspect])

  const srcSet = !useFallbackSrc && image?.srcset?.length ? image.srcset.map((s) => `${s.url} ${s.width}w`).join(', ') : undefined
  const effectiveSizes = useMemo(() => {
    if (variant === 'hero') {
      // Portrait photos are displayed narrower than the frame: ask for a proportionally smaller file.
      const share = ratio ? Math.min(1, ratio / CARD_RATIO) : 1
      return `calc(min(100vw, 1168px) * ${share.toFixed(3)})`
    }
    const share = fit === 'contain' && ratio ? Math.min(1, ratio / aspect) : 1
    const base = sizes ?? '(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw'
    return share < 1 ? base.replace(/(\d+(?:px|vw))/g, (m) => `calc(${m} * ${share.toFixed(3)})`) : base
  }, [variant, ratio, fit, sizes, aspect])

  // Don't blow a low-resolution photo up beyond ~1.5× its real pixel size.
  const dpr = typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio || 1)
  const knownW = image?.width ?? natural?.w ?? null
  const knownH = image?.height ?? natural?.h ?? null
  const limitStyle: CSSProperties | undefined =
    knownW && knownH && fit === 'contain' ? { maxWidth: `${Math.round((knownW / dpr) * 1.5)}px`, maxHeight: `${Math.round((knownH / dpr) * 1.5)}px` } : undefined

  const frameStyle: CSSProperties =
    variant === 'hero' ? ({ '--r': String(ratio ?? CARD_RATIO) } as CSSProperties) : { aspectRatio: String(aspect) }

  const frameClass =
    variant === 'hero'
      ? 'relative w-full overflow-hidden bg-forest-800 aspect-[clamp(1.333,var(--r),2)] sm:aspect-[clamp(1.778,var(--r),2.4)] max-h-[min(72vh,620px)]'
      : 'relative w-full overflow-hidden bg-sage-100'

  if (!image || status === 'error') {
    return (
      <div className={cn(frameClass, 'logo-tile flex items-center justify-center text-white/85', className)} style={frameStyle} role="img" aria-label={alt}>
        {fallback ?? (
          <span className="flex flex-col items-center gap-1 text-[11px]">
            <ImageOff className="size-5" aria-hidden />
            {t('media.noImage')}
          </span>
        )}
      </div>
    )
  }

  const canZoom = zoomable && status === 'loaded'
  const blurSrc = smallestAtLeast(image, 330)

  return (
    <div className={cn(frameClass, className)} style={frameStyle}>
      {/* Blurred, dimmed backdrop made from the same photo fills the frame around a contained image. */}
      {fit === 'contain' && status === 'loaded' && (
        <img src={blurSrc} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover blur-2xl brightness-[0.7] saturate-125" />
      )}
      {fit === 'contain' && <div className="absolute inset-0 bg-black/10" aria-hidden />}

      {status === 'loading' && <div className="absolute inset-0 animate-pulse bg-sage-100" aria-hidden />}

      <div className="absolute inset-0 flex items-center justify-center">
        <img
          ref={imgRef}
          src={useFallbackSrc ? image.url : (image.largeUrl && variant === 'hero' ? image.largeUrl : image.url)}
          srcSet={srcSet}
          sizes={srcSet ? effectiveSizes : undefined}
          alt={alt}
          loading={variant === 'hero' ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={(e) => {
            setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            setStatus('loaded')
          }}
          onError={() => {
            // One retry with the plain URL (no srcset) before giving up.
            if (!useFallbackSrc) setUseFallbackSrc(true)
            else setStatus('error')
          }}
          style={limitStyle}
          className={cn(
            fit === 'cover' ? 'size-full object-cover' : 'size-full object-contain drop-shadow-[0_8px_24px_rgb(0_0_0/0.25)]',
            // Hidden until fully loaded, so a partially loaded image is never shown as if it were complete.
            status === 'loaded' ? 'visible' : 'invisible',
          )}
        />
      </div>

      {canZoom && (
        <button
          type="button"
          onClick={() => setViewerOpen(true)}
          className="group/zoom absolute inset-0 cursor-zoom-in focus-visible:outline-offset-[-3px]"
          aria-label={`${t('viewer.open')}: ${alt}`}
        >
          <span
            aria-hidden
            className="absolute top-2 right-2 inline-flex size-8 items-center justify-center rounded-full bg-black/40 text-white opacity-80 backdrop-blur-sm transition-opacity group-hover/zoom:opacity-100"
          >
            <Maximize2 className="size-4" />
          </span>
        </button>
      )}

      {overlay && status === 'loaded' && <div className="pointer-events-none absolute inset-x-0 bottom-0 [&_a]:pointer-events-auto">{overlay}</div>}

      {viewerOpen && <ImageViewer image={image} alt={alt} onClose={() => setViewerOpen(false)} />}
    </div>
  )
}
