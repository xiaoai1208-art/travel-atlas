import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { ChevronLeft, ChevronRight, MapPin, Pause, Play } from 'lucide-react'
import { Container } from '../../components/layout/Container'
import { CreditLine } from '../../components/ui/CommonsImage'
import { heroSlides, slideUrl } from '../../content/media'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'

/** How long each photo stays before the next one fades in. */
const SLIDE_MS = 7000
const SWIPE_PX = 50

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * The home page's cover as a slideshow of landscapes (sea, ice, mountains, desert, aurora…): photos
 * cross-fade every few seconds with a slow zoom, and can be swiped, dragged, stepped with the arrows,
 * the dots or the keyboard. It pauses while the pointer or focus is on it, while the tab is hidden, and
 * never moves on its own for people who ask for reduced motion. Each photo's credit follows it.
 */
export function HeroSlides({ children }: { children: ReactNode }) {
  const { t, lang } = useI18n()
  const n = heroSlides.length
  const [index, setIndex] = useState(0)
  // The photo fading out keeps its zoom until it is gone (no jump back while it fades).
  const [prev, setPrev] = useState<number | null>(null)
  // Photos are only fetched once they are shown or next in line (nine 1920px photos up front would be slow).
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0, 1]))
  const [hover, setHover] = useState(false)
  const [focusWithin, setFocusWithin] = useState(false)
  const [stopped, setStopped] = useState(prefersReducedMotion)
  const [hidden, setHidden] = useState(false)
  const drag = useRef<{ x: number; y: number; id: number } | null>(null)
  const [dx, setDx] = useState(0)

  const go = useCallback(
    (to: number) => {
      const next = ((to % n) + n) % n
      setIndex((cur) => {
        if (cur !== next) setPrev(cur)
        return next
      })
      setSeen((s) => new Set([...s, next, (next + 1) % n, (next - 1 + n) % n]))
    },
    [n],
  )

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const paused = stopped || hover || focusWithin || hidden || dx !== 0
  useEffect(() => {
    if (paused) return
    const id = window.setTimeout(() => go(index + 1), SLIDE_MS)
    return () => window.clearTimeout(id)
  }, [index, paused, go])

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('a,button,input,select,textarea')) return
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.x
    // A mostly vertical move is the page scrolling, not a swipe.
    if (Math.abs(e.clientY - d.y) > Math.abs(x) && Math.abs(x) < 12) return
    setDx(x)
  }
  const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    drag.current = null
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.x
    setDx(0)
    if (x <= -SWIPE_PX) go(index + 1)
    else if (x >= SWIPE_PX) go(index - 1)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('input,textarea,select')) return
    if (e.key === 'ArrowRight') go(index + 1)
    else if (e.key === 'ArrowLeft') go(index - 1)
    else return
    e.preventDefault()
  }

  const slide = heroSlides[index]!
  const label = (i: number) => heroSlides[i]!.label[lang === 'zh' ? 'zh' : 'en']
  return (
    <section
      className="relative isolate touch-pan-y overflow-hidden bg-forest-700 select-none"
      aria-roledescription={t('hero.slides.role')}
      aria-label={t('hero.slides.label')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setHover(false)
        if (drag.current) onPointerEnd(e)
      }}
      onFocus={() => setFocusWithin(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setFocusWithin(false)}
      onKeyDown={onKeyDown}
    >
      {/* The photos, stacked: the current one fades in over the others and zooms in slowly. */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-br from-[#7a9c84] to-[#395b46]" aria-hidden>
        {heroSlides.map((s, i) => (
          <div
            key={s.file}
            className={cn('absolute inset-0 transition-opacity duration-[1200ms] ease-out', i === index ? 'opacity-100' : 'opacity-0')}
            style={i === index && dx ? { transform: `translateX(${dx * 0.15}px)` } : undefined}
          >
            {seen.has(i) && (
              <img
                src={slideUrl(s, 1920)}
                srcSet={`${slideUrl(s, 960)} 960w, ${slideUrl(s, 1280)} 1280w, ${slideUrl(s, 1920)} 1920w`}
                sizes="100vw"
                alt=""
                draggable={false}
                decoding="async"
                fetchPriority={i === 0 ? 'high' : 'low'}
                className={cn('hero-slide-img size-full object-cover', (i === index || i === prev) && !stopped && 'hero-slide-zoom')}
                style={{ objectPosition: s.focus ?? '50% 50%' }}
              />
            )}
          </div>
        ))}
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(20_32_25/0.66)_0%,rgb(20_32_25/0.3)_55%,rgb(20_32_25/0.08)_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[rgb(20_32_25/0.45)] to-transparent" />
      </div>

      {children}

      {/* Where the photo is, dots to pick one (the current one fills up while it is shown), pause. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10">
        <Container className="flex items-center gap-3">
          <div className="pointer-events-auto flex items-center gap-1.5" role="group" aria-label={t('hero.slides.pick')}>
            {heroSlides.map((s, i) => (
              <button
                key={s.file}
                type="button"
                onClick={() => go(i)}
                aria-label={t('hero.slides.goto', { n: i + 1, label: label(i) })}
                aria-current={i === index ? 'true' : undefined}
                className={cn(
                  'relative h-1.5 overflow-hidden rounded-full bg-white/40 transition-all duration-300 hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none',
                  i === index ? 'w-8' : 'w-1.5',
                )}
              >
                {i === index && (
                  <span
                    key={`${index}-${paused ? 'p' : 'r'}`}
                    className={cn('absolute inset-y-0 left-0 rounded-full bg-white', paused ? 'w-full' : 'hero-slide-progress')}
                    style={{ animationDuration: `${SLIDE_MS}ms` }}
                  />
                )}
              </button>
            ))}
          </div>
          <div className="pointer-events-auto flex items-center">
            {(['prev', 'next'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => go(index + (dir === 'next' ? 1 : -1))}
                aria-label={t(dir === 'next' ? 'hero.slides.next' : 'hero.slides.prev')}
                className="grid size-6 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                {dir === 'prev' ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setStopped((v) => !v)}
            className="pointer-events-auto grid size-6 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            aria-label={stopped ? t('hero.slides.play') : t('hero.slides.pause')}
          >
            {stopped ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          </button>
          <span className="flex min-w-0 items-center gap-1 truncate text-xs font-bold text-white/90 drop-shadow" aria-live={stopped ? 'polite' : 'off'}>
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            {label(index)}
          </span>
        </Container>
      </div>

      {/* Big arrows only where they cannot cover the text; elsewhere the small ones by the dots, or a swipe. */}
      {(['prev', 'next'] as const).map((dir) => (
        <button
          key={dir}
          type="button"
          onClick={() => go(index + (dir === 'next' ? 1 : -1))}
          aria-label={t(dir === 'next' ? 'hero.slides.next' : 'hero.slides.prev')}
          className={cn(
            'absolute top-1/2 z-10 hidden size-10 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-black/20 text-white backdrop-blur-sm transition hover:bg-black/35 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none min-[1360px]:grid',
            dir === 'prev' ? 'left-4' : 'right-4',
          )}
        >
          {dir === 'prev' ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
        </button>
      ))}

      <div className="absolute right-3 bottom-2 z-10 max-w-[70%]">
        <CreditLine credit={slide.credit} tone="light" />
      </div>
    </section>
  )
}
