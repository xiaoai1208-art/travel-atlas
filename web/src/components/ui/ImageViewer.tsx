import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode, WheelEvent as ReactWheelEvent } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, LoaderCircle, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useT } from '../../i18n/I18nProvider'
import type { SmartImageSource } from './SmartImage'

const MIN = 1
const MAX = 5

/**
 * Full-image viewer: the complete photo at its own aspect ratio, never cropped.
 * Starts with the 1920-px file for speed and swaps to the high-resolution file once it has loaded.
 * Zoom with the buttons, mouse wheel or double-click; drag to pan when zoomed; Esc / ✕ / backdrop to close.
 */
export function ImageViewer({ image, alt, onClose }: { image: SmartImageSource; alt: string; onClose: () => void }) {
  const t = useT()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [hiResLoaded, setHiResLoaded] = useState(false)
  const [previewLoaded, setPreviewLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  const preview = image.largeUrl ?? image.url
  const full = image.fullUrl ?? preview

  useEffect(() => {
    const el = dialogRef.current
    if (el && !el.open) el.showModal()
    return () => el?.close()
  }, [])

  const zoomTo = useCallback((next: number) => {
    const s = Math.min(MAX, Math.max(MIN, next))
    setScale(s)
    if (s === 1) setOffset({ x: 0, y: 0 })
  }, [])

  function onWheel(e: ReactWheelEvent) {
    zoomTo(scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2))
  }
  function onPointerDown(e: ReactPointerEvent) {
    if (scale === 1) return
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
    ;(e.target as Element).setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: ReactPointerEvent) {
    if (!drag.current) return
    setOffset({ x: drag.current.ox + (e.clientX - drag.current.x) / scale, y: drag.current.oy + (e.clientY - drag.current.y) / scale })
  }
  function onPointerUp() {
    drag.current = null
  }

  const credit = [image.author ?? t('media.unknownAuthor'), image.licence ?? t('media.unknownLicence')].join(' · ')

  return createPortal(
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      aria-label={alt}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/92 p-0 text-white backdrop:bg-black/60"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0 truncate text-sm font-medium">{image.title ?? alt}</div>
          <div className="flex shrink-0 items-center gap-1">
            <ToolButton label={t('viewer.zoomOut')} onClick={() => zoomTo(scale / 1.5)} disabled={scale <= MIN}>
              <Minus className="size-4" />
            </ToolButton>
            <span className="w-12 text-center text-xs tabular-nums text-white/80">{Math.round(scale * 100)}%</span>
            <ToolButton label={t('viewer.zoomIn')} onClick={() => zoomTo(scale * 1.5)} disabled={scale >= MAX}>
              <Plus className="size-4" />
            </ToolButton>
            <ToolButton label={t('viewer.reset')} onClick={() => zoomTo(1)} disabled={scale === 1}>
              <RotateCcw className="size-4" />
            </ToolButton>
            <ToolButton label={t('viewer.close')} onClick={onClose}>
              <X className="size-5" />
            </ToolButton>
          </div>
        </div>

        <div
          className="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden select-none"
          onWheel={onWheel}
          onDoubleClick={() => zoomTo(scale > 1 ? 1 : 2.5)}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose()
          }}
        >
          {failed ? (
            <p className="text-sm text-white/80">{t('viewer.failed')}</p>
          ) : (
            <img
              src={hiResLoaded ? full : preview}
              alt={alt}
              draggable={false}
              onLoad={() => setPreviewLoaded(true)}
              onError={() => setFailed(true)}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              style={{ transform: `scale(${scale}) translate(${offset.x}px, ${offset.y}px)`, cursor: scale > 1 ? 'grab' : 'zoom-in' }}
              className="max-h-full max-w-full object-contain transition-transform duration-150 ease-out"
            />
          )}
          {/* Preload the high-resolution file and swap it in when ready. */}
          {full !== preview && !hiResLoaded && <img src={full} alt="" hidden onLoad={() => setHiResLoaded(true)} />}
          {(!previewLoaded || (full !== preview && !hiResLoaded)) && !failed && (
            <span className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/50 px-3 py-1 text-xs text-white/85">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              {previewLoaded ? t('viewer.loadingHiRes') : t('state.loading')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-white/80">
          <span>
            {t('media.photo')}: {credit}
            {image.width && image.height ? ` · ${image.width} × ${image.height}px` : ''}
          </span>
          <span className="flex gap-3">
            {image.licenceUrl && (
              <a href={image.licenceUrl} target="_blank" rel="noreferrer" className="underline hover:text-white">
                {t('viewer.licence')}
              </a>
            )}
            {image.sourceUrl && (
              <a href={image.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-white">
                {t('viewer.source')} <ExternalLink className="size-3" />
              </a>
            )}
          </span>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}

function ToolButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex size-9 items-center justify-center rounded-full text-white/90 hover:bg-white/15 disabled:opacity-35"
    >
      {children}
    </button>
  )
}
