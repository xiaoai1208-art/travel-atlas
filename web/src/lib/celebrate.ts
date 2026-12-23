/**
 * A short, small burst of paper confetti from the top of the page, for the few moments worth marking
 * (a first trip, a plan turned into a trip). Drawn on its own canvas on <body>, so it survives the page
 * change that usually follows; gone in about 1.6 s. Nothing for people who ask for reduced motion.
 */
const COLORS = ['#7f9a7a', '#a9bfa3', '#d9b26f', '#c98e7a', '#8ea7c0']

export function celebrate(): void {
  if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = window.innerWidth
  const h = window.innerHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: `${w}px`, height: `${h}px`, pointerEvents: 'none', zIndex: '90' })
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas.remove()
  ctx.scale(dpr, dpr)
  const bits = Array.from({ length: 42 }, (_, i) => ({
    x: w / 2 + (Math.random() - 0.5) * Math.min(w, 520),
    y: -10 - Math.random() * 40,
    vx: (Math.random() - 0.5) * 2.2,
    vy: 1.5 + Math.random() * 2.5,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    s: 5 + Math.random() * 4,
    c: COLORS[i % COLORS.length]!,
  }))
  const start = performance.now()
  const frame = (now: number) => {
    const t = now - start
    ctx.clearRect(0, 0, w, h)
    ctx.globalAlpha = t < 1100 ? 1 : Math.max(0, 1 - (t - 1100) / 500)
    for (const b of bits) {
      b.vy += 0.06
      b.vx *= 0.99
      b.x += b.vx + Math.sin((t + b.s * 40) / 220) * 0.6
      b.y += b.vy
      b.r += b.vr
      ctx.save()
      ctx.translate(b.x, b.y)
      ctx.rotate(b.r)
      ctx.fillStyle = b.c
      ctx.fillRect(-b.s / 2, -b.s / 4, b.s, (b.s / 2) * Math.abs(Math.cos(b.r * 2)) + 1)
      ctx.restore()
    }
    if (t < 1600) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}

const FIRST_TRIP = 'travel-atlas.firstTrip'

/** Confetti for the user's first trip only (remembered in this browser). */
export function celebrateFirstTrip(): void {
  try {
    if (localStorage.getItem(FIRST_TRIP)) return
    localStorage.setItem(FIRST_TRIP, '1')
  } catch {
    return
  }
  celebrate()
}
