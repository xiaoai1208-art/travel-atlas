import { SnowPlay } from './SnowPlay'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Sparkles, X } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import { FESTIVE_KINDS, WINTER_KINDS, festiveOn, isWinter } from './festive'
import { setDecorOff, useDecorOff } from './decorSwitch'
import { Frost } from './Frost'
import type { Festive } from './festive'


/**
 * Interactions travel as events on one bus, in screen coordinates; each layer only answers those that
 * land on its own area (so the preview page's many inputs do not set each other off).
 */
type Pt = { x: number; y: number }
const bus = new EventTarget()
const emit = (type: 'spawn' | 'gust' | 'line' | 'firework', detail: Pt & { n?: number; x2?: number }) => bus.dispatchEvent(new CustomEvent(type, { detail }))
const inside = (el: Element, p: Pt, pad = 0) => {
  const r = el.getBoundingClientRect()
  return p.x >= r.left - pad && p.x <= r.right + pad && p.y >= r.top - pad && p.y <= r.bottom + pad
}

/** Where the pointer is, as a direction from an element's centre (for eyes that follow it). */
function useLook(ref: { current: Element | null }, reach = 3): [number, number] {
  const [look, setLook] = useState<[number, number]>([0, 0])
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const dx = e.clientX - (r.left + r.width / 2)
      const dy = e.clientY - (r.top + r.height / 2)
      const d = Math.hypot(dx, dy) || 1
      setLook([(dx / d) * Math.min(reach, d / 40), (dy / d) * Math.min(reach, d / 40)])
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [ref, reach])
  return look
}

/** Today's decoration; "?decor=halloween" previews another one. */
function useFestive(fixed?: Festive): Festive {
  const [day, setDay] = useState(() => new Date().toDateString())
  useEffect(() => {
    if (fixed) return
    // Every second (same string → no re-render), so midnight on New Year's Eve turns into New Year at once.
    const id = window.setInterval(() => setDay(new Date().toDateString()), 1000)
    return () => window.clearInterval(id)
  }, [fixed])
  return useMemo(() => {
    if (fixed) return fixed
    try {
      const q = new URLSearchParams(window.location.search).get('decor')
      if (q && (FESTIVE_KINDS as string[]).includes(q)) return q as Festive
    } catch {
      // ignore
    }
    return festiveOn(new Date())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixed, day])
}

/** Seconds ticking (for the New Year's Eve countdown). */
function useNow(active: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [active])
  return now
}

type ParticleKind = 'tag' | 'snow' | 'petal' | 'leaf' | 'confetti' | 'spark' | 'heart' | 'gold' | 'ember' | 'feather' | 'star' | 'sprinkle' | 'rain' | 'glow' | 'mum' | 'carnation' | 'plane' | 'meadow' | 'bubble' | 'prank' | 'droplet'
const PARTICLES: Partial<Record<Festive, ParticleKind>> = {
  winter: 'snow',
  christmas: 'snow',
  spring: 'petal',
  easter: 'sprinkle',
  autumn: 'leaf',
  thanksgiving: 'feather',
  black_friday: 'tag',
  new_year: 'confetti',
  spring_festival: 'spark',
  lantern: 'spark',
  valentine: 'heart',
  qixi: 'star',
  mid_autumn: 'gold',
  halloween: 'ember',
  qingming: 'rain',
  zhongyuan: 'glow',
  chongyang: 'mum',
  dongzhi: 'snow',
  mothers_day: 'carnation',
  fathers_day: 'plane',
  midsummer: 'meadow',
  oktoberfest: 'bubble',
  april_fools: 'prank',
}
const COLORS: Record<ParticleKind, string[]> = {
  tag: ['#1d1d1f', '#2a2a2d', '#1d1d1f'],
  snow: ['#ffffff'],
  petal: ['#f7c6d3', '#f9d9e2', '#f2b3c4'],
  leaf: ['#d9822b', '#c4572e', '#e0a83a', '#a8542a'],
  confetti: ['#e85a5a', '#f2c14e', '#4fa3e0', '#6cc58a', '#b67be0'],
  spark: ['#f4c542', '#e8b730', '#d6342c'],
  heart: ['#e85a7a', '#f28ba8', '#f5a3bb'],
  gold: ['#f2c14e', '#f7d77a', '#e8b23a'],
  ember: ['#ff9a3c', '#ffb85c', '#ff7a2e'],
  feather: ['#8b5a2b', '#b5651d', '#c0392b', '#d4a017'],
  star: ['#f3e3b0', '#e8d48a', '#c9d6f0'],
  sprinkle: ['#f7c6d3', '#9fd3f2', '#c7e8a8', '#f7e49a', '#d9c2f0'],
  rain: ['#9fb4c8', '#b7c7d6'],
  glow: ['#f6e3a8', '#f2d48a', '#fbeecb'],
  mum: ['#f2c14e', '#e8a92c', '#f6d36b'],
  carnation: ['#e8506a', '#f27a92', '#d6335a', '#f7a8b8'],
  plane: ['#dbe7f5', '#c4d7ee', '#ffffff'],
  meadow: ['#ffffff', '#f6d36b', '#b79be0', '#8fc3ee', '#f7a8c8'],
  bubble: ['#f2c14e', '#f7d77a'],
  prank: ['#e85a5a', '#f2c14e', '#4fa3e0', '#6cc58a', '#b67be0'],
  droplet: ['#4fa3e0', '#7cc0ee', '#a9d6f5'],
}
/** Kinds with nothing drifting by themselves, only what a click sets off (端午's splashes). */
const SPAWN_ONLY: Partial<Record<Festive, ParticleKind>> = { dragon_boat: 'droplet' }

/** bvx / bvy: the drift it returns to after a push; life: set on particles a click or the pointer made. */
type P = { x: number; y: number; r: number; vx: number; vy: number; bvx: number; bvy: number; rot: number; vr: number; phase: number; color: string; life?: number }

/** Particles drifting over the input: snow falls and sways, hearts and embers rise, leaves tumble. */
function ParticleLayer({ kind, ambient = true }: { kind: ParticleKind; ambient?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    // Bubbles rise in the beer; on April Fools' Day even the confetti falls upwards.
    const rising = kind === 'heart' || kind === 'ember' || kind === 'glow' || kind === 'bubble' || kind === 'prank'
    let w = 0
    let h = 0
    let ps: P[] = []
    const make = (fresh: boolean): P => {
      const r =
        kind === 'snow' ? 1 + Math.random() * 2.2
        : kind === 'spark' || kind === 'gold' || kind === 'ember' || kind === 'sprinkle' ? 1 + Math.random() * 1.6
        : kind === 'star' ? 1.5 + Math.random() * 2
        : kind === 'rain' ? 5 + Math.random() * 4
        : kind === 'glow' ? 2 + Math.random() * 2
        : kind === 'mum' ? 1.6 + Math.random() * 1.4
        : kind === 'bubble' ? 1 + Math.random() * 2
        : kind === 'meadow' ? 2 + Math.random() * 1.4
        : kind === 'plane' ? 5 + Math.random() * 2
        : kind === 'prank' ? 3 + Math.random() * 3
        : kind === 'feather' ? 5 + Math.random() * 3
        : kind === 'tag' ? 3.2 + Math.random() * 1.6
        : 3 + Math.random() * 3
      const speed = kind === 'snow' ? 0.25 + r * 0.18 : kind === 'leaf' ? 0.5 + Math.random() * 0.4 : kind === 'star' ? 0.08 + Math.random() * 0.1 : kind === 'feather' ? 0.3 + Math.random() * 0.2 : kind === 'rain' ? 2.2 + Math.random() * 1.2 : kind === 'glow' ? 0.12 + Math.random() * 0.12 : kind === 'plane' ? 0.12 + Math.random() * 0.1 : kind === 'bubble' ? 0.35 + Math.random() * 0.35 : 0.3 + Math.random() * 0.4
      const vx = kind === 'plane' ? 0.6 + Math.random() * 0.4 : (Math.random() - 0.5) * 0.3
      const vy = rising ? -speed : speed
      return {
        x: kind === 'plane' && !fresh ? -16 : Math.random() * w,
        y: kind === 'plane' && !fresh ? Math.random() * h * 0.7 : fresh ? Math.random() * h : rising ? h + 10 : -10,
        r,
        vx,
        vy,
        bvx: vx,
        bvy: vy,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.04,
        phase: Math.random() * Math.PI * 2,
        color: COLORS[kind][Math.floor(Math.random() * COLORS[kind].length)]!,
      }
    }
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const want = Math.min(kind === 'snow' ? 70 : kind === 'rain' ? 45 : kind === 'star' ? 36 : kind === 'glow' ? 14 : kind === 'tag' ? 12 : 28, Math.round(w / (kind === 'snow' ? 10 : kind === 'rain' ? 12 : kind === 'star' ? 16 : kind === 'glow' ? 40 : kind === 'plane' ? 120 : kind === 'tag' ? 60 : 24)))
      ps = ambient ? Array.from({ length: want }, () => make(true)) : []
    }
    // Burst of particles from a point (a click, a poked ornament), flying out then settling into the drift.
    const burstAt = (x: number, y: number, n: number, speed = 2.2) => {
      for (let k = 0; k < n && ps.length < 320; k++) {
        const p = make(true)
        const a = Math.random() * Math.PI * 2
        const v = speed * (0.4 + Math.random() * 0.8)
        Object.assign(p, { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (rising ? 0.6 : 0.3), bvx: (Math.random() - 0.5) * 0.3, life: 1 })
        if (kind === 'droplet') p.vy = -Math.abs(p.vy) - 1
        ps.push(p)
      }
    }
    const local = (pt: Pt) => {
      const r = canvas.getBoundingClientRect()
      return { x: pt.x - r.left, y: pt.y - r.top }
    }
    let pointer: Pt | null = null
    let moved = false
    const onMove = (e: PointerEvent) => {
      const pt = { x: e.clientX, y: e.clientY }
      pointer = inside(canvas, pt) ? local(pt) : null
      moved = true
    }
    const onSpawn = (e: Event) => {
      const d = (e as CustomEvent<Pt & { n?: number }>).detail
      if (!inside(canvas, d)) return
      const l = local(d)
      burstAt(l.x, l.y, d.n ?? 12)
    }
    // Typing blows the particles sideways for a moment.
    const onGust = (e: Event) => {
      const d = (e as CustomEvent<Pt>).detail
      if (!inside(canvas, d)) return
      for (const p of ps) p.vx += 0.8 + Math.random() * 1.4
    }
    // Focusing the box knocks a little of what lies on it loose (snow off the snow cap).
    const onLine = (e: Event) => {
      const d = (e as CustomEvent<Pt & { x2?: number; n?: number }>).detail
      if (!inside(canvas, d)) return
      const a = local(d)
      const b = local({ x: d.x2 ?? d.x, y: d.y })
      for (let k = 0; k < (d.n ?? 14) && ps.length < 320; k++) {
        const p = make(true)
        Object.assign(p, { x: a.x + Math.random() * (b.x - a.x), y: a.y + (rising ? -4 : 4), vx: (Math.random() - 0.5) * 0.6, vy: (rising ? -1 : 1) * (0.6 + Math.random()), life: 1 })
        ps.push(p)
      }
    }
    window.addEventListener('pointermove', onMove)
    bus.addEventListener('spawn', onSpawn)
    bus.addEventListener('gust', onGust)
    bus.addEventListener('line', onLine)
    const draw = (p: P, t: number) => {
      ctx.save()
      ctx.translate(p.x + Math.sin(t / 1400 + p.phase) * (kind === 'snow' ? 6 : 10), p.y)
      ctx.rotate(p.rot)
      ctx.fillStyle = p.color
      // Fade out towards the edges so nothing pops in or out.
      const edge = Math.min(p.y, h - p.y) / 24
      ctx.globalAlpha = Math.max(0, Math.min(1, edge)) * (kind === 'snow' ? 0.95 : 0.85) * (p.life ?? 1)
      if (kind === 'snow') {
        ctx.shadowColor = 'rgba(110,140,170,0.55)'
        ctx.shadowBlur = 2
        ctx.beginPath()
        ctx.arc(0, 0, p.r, 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'petal') {
        ctx.beginPath()
        ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'leaf') {
        ctx.beginPath()
        ctx.moveTo(0, -p.r * 1.2)
        ctx.quadraticCurveTo(p.r, 0, 0, p.r * 1.2)
        ctx.quadraticCurveTo(-p.r, 0, 0, -p.r * 1.2)
        ctx.fill()
      } else if (kind === 'carnation') {
        // A carnation petal: a little frilled edge.
        ctx.beginPath()
        for (let k = 0; k <= 12; k++) {
          const a = (k / 12) * Math.PI
          const rr = p.r * (k % 2 ? 1 : 0.78)
          ctx.lineTo(Math.cos(a) * rr, -Math.sin(a) * rr * 0.8)
        }
        ctx.closePath()
        ctx.fill()
      } else if (kind === 'plane') {
        // A paper plane gliding across, nose a little down.
        ctx.rotate(-p.rot + 0.12 + Math.sin(t / 700 + p.phase) * 0.08)
        ctx.globalAlpha *= 0.95
        ctx.beginPath()
        ctx.moveTo(p.r * 1.6, 0)
        ctx.lineTo(-p.r, -p.r * 0.7)
        ctx.lineTo(-p.r * 0.4, 0)
        ctx.lineTo(-p.r, p.r * 0.5)
        ctx.closePath()
        ctx.fill()
        ctx.strokeStyle = 'rgba(90,120,160,0.6)'
        ctx.lineWidth = 0.6
        ctx.stroke()
      } else if (kind === 'meadow') {
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2
          ctx.beginPath()
          ctx.arc(Math.cos(a) * p.r * 0.7, Math.sin(a) * p.r * 0.7, p.r * 0.55, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = '#f2c14e'
        ctx.beginPath()
        ctx.arc(0, 0, p.r * 0.4, 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'bubble') {
        ctx.strokeStyle = p.color
        ctx.lineWidth = 0.9
        ctx.beginPath()
        ctx.arc(0, 0, p.r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.beginPath()
        ctx.arc(-p.r * 0.35, -p.r * 0.35, p.r * 0.25, 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'prank') {
        ctx.fillRect(-p.r * 0.5, -p.r * 0.25, p.r, p.r * 0.5)
      } else if (kind === 'rain') {
        // 清明 drizzle: thin slanted streaks.
        ctx.rotate(-p.rot + 0.18)
        ctx.strokeStyle = p.color
        ctx.lineWidth = 0.9
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(0, -p.r)
        ctx.lineTo(0, p.r)
        ctx.stroke()
      } else if (kind === 'glow') {
        // Soft lantern lights rising slowly.
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 2.4)
        g.addColorStop(0, p.color)
        g.addColorStop(1, 'rgba(246,227,168,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(0, 0, p.r * 2.4, 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'mum') {
        ctx.beginPath()
        ctx.ellipse(0, 0, p.r * 1.6, p.r * 0.45, 0, 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'tag') {
        // A tiny price tag (black, gold edge and hole), turning slowly as it drifts down.
        ctx.rotate(Math.sin(t / 1100 + p.phase) * 0.5)
        const w2 = p.r * 0.9
        const h2 = p.r * 1.6
        ctx.beginPath()
        ctx.moveTo(-w2, -h2 + w2 * 0.7)
        ctx.lineTo(-w2 * 0.45, -h2)
        ctx.lineTo(w2 * 0.45, -h2)
        ctx.lineTo(w2, -h2 + w2 * 0.7)
        ctx.lineTo(w2, h2)
        ctx.lineTo(-w2, h2)
        ctx.closePath()
        ctx.fill()
        ctx.strokeStyle = '#c9a14a'
        ctx.lineWidth = 0.7
        ctx.stroke()
        ctx.fillStyle = '#e8d9b0'
        ctx.beginPath()
        ctx.arc(0, -h2 + w2 * 0.75, Math.max(0.6, p.r * 0.22), 0, Math.PI * 2)
        ctx.fill()
      } else if (kind === 'feather') {
        // A feather: a long vane with a quill down the middle, see-sawing as it falls.
        ctx.rotate(Math.sin(t / 900 + p.phase) * 0.6)
        ctx.beginPath()
        ctx.moveTo(0, -p.r * 1.6)
        ctx.quadraticCurveTo(p.r * 0.55, -p.r * 0.2, 0, p.r * 1.4)
        ctx.quadraticCurveTo(-p.r * 0.55, -p.r * 0.2, 0, -p.r * 1.6)
        ctx.fill()
        ctx.strokeStyle = 'rgba(255,240,220,0.8)'
        ctx.lineWidth = 0.6
        ctx.beginPath()
        ctx.moveTo(0, -p.r * 1.5)
        ctx.lineTo(0, p.r * 1.9)
        ctx.stroke()
      } else if (kind === 'star') {
        // Four-pointed stars that breathe in and out.
        const s = p.r * (0.7 + 0.3 * Math.sin(t / 500 + p.phase * 3))
        ctx.shadowColor = p.color
        ctx.shadowBlur = 5
        ctx.beginPath()
        ctx.moveTo(0, -s * 2)
        ctx.quadraticCurveTo(0, 0, s * 2, 0)
        ctx.quadraticCurveTo(0, 0, 0, s * 2)
        ctx.quadraticCurveTo(0, 0, -s * 2, 0)
        ctx.quadraticCurveTo(0, 0, 0, -s * 2)
        ctx.fill()
      } else if (kind === 'sprinkle') {
        ctx.beginPath()
        if (ctx.roundRect) ctx.roundRect(-p.r * 1.6, -p.r * 0.5, p.r * 3.2, p.r, p.r * 0.5)
        else ctx.rect(-p.r * 1.6, -p.r * 0.5, p.r * 3.2, p.r)
        ctx.fill()
      } else if (kind === 'confetti') {
        ctx.fillRect(-p.r * 0.5, -p.r * 0.25, p.r, p.r * 0.5)
      } else if (kind === 'heart') {
        const s = p.r / 3
        ctx.beginPath()
        ctx.moveTo(0, s * 1.2)
        ctx.bezierCurveTo(-s * 3, -s * 1, -s * 1.2, -s * 3, 0, -s * 1.2)
        ctx.bezierCurveTo(s * 1.2, -s * 3, s * 3, -s * 1, 0, s * 1.2)
        ctx.fill()
      } else {
        ctx.shadowColor = p.color
        ctx.shadowBlur = 4
        ctx.beginPath()
        ctx.arc(0, 0, p.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
    let raf = 0
    let last = 0
    let visible = true
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible || document.hidden || t - last < 30) return
      last = t
      ctx.clearRect(0, 0, w, h)
      // 七夕: the pointer leaves a trail of little stars across the Milky Way.
      if (kind === 'star' && pointer && moved && ps.length < 320) {
        const p = make(true)
        Object.assign(p, { x: pointer.x, y: pointer.y, vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.4, bvx: 0, bvy: 0.05, life: 1 })
        ps.push(p)
      }
      moved = false
      for (const p of ps) {
        // The pointer pushes particles out of its way; then they drift back to their own pace.
        if (pointer && kind !== 'star') {
          const dx = p.x - pointer.x
          const dy = p.y - pointer.y
          const d = Math.hypot(dx, dy)
          if (d < 70 && d > 0.1) {
            const f = (1 - d / 70) * 0.9
            p.vx += (dx / d) * f
            p.vy += (dy / d) * f * 0.6
          }
        }
        p.vx += (p.bvx - p.vx) * 0.04
        p.vy += (p.bvy - p.vy) * (kind === 'droplet' ? 0 : 0.04)
        if (kind === 'droplet') p.vy += 0.12
        p.x += p.vx
        p.y += p.vy
        p.rot += p.vr
        if (p.life !== undefined) p.life -= kind === 'star' ? 0.025 : 0.012
        if (p.y > h + 12 || p.y < -12 || p.x < -20 || p.x > w + 20) {
          if (p.life === undefined) Object.assign(p, make(false))
          else p.life = 0
        }
        draw(p, t)
      }
      ps = ps.filter((p) => p.life === undefined || p.life > 0)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting))
    io.observe(canvas)
    if (reduce) {
      for (const p of ps) draw(p, 0)
    } else raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      window.removeEventListener('pointermove', onMove)
      bus.removeEventListener('spawn', onSpawn)
      bus.removeEventListener('gust', onGust)
      bus.removeEventListener('line', onLine)
    }
  }, [kind, ambient])
  return <canvas ref={ref} className="pointer-events-none absolute inset-x-0 -top-20 z-20 h-[calc(100%+5rem)] w-full" aria-hidden />
}

/**
 * New Year's Eve fireworks: rockets climb from below the box and burst. Each spark leaves a streak of
 * light behind it, and the bursts take turns: long radiating lines (chrysanthemum), golden drooping
 * trails (willow), short-tailed balls (peony) and rings. Denser in the last minute; at midnight a finale.
 */
type BurstKind = 'chrysanthemum' | 'willow' | 'peony' | 'ring'
const BURSTS: BurstKind[] = ['chrysanthemum', 'willow', 'peony', 'ring', 'chrysanthemum', 'peony']

function FireworksLayer({ intense, finale = false }: { intense: boolean; finale?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const mode = useRef({ intense, finale })
  mode.current = { intense, finale }
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const colors = ['#ff5a5a', '#ffd25a', '#5ac8ff', '#7dff8a', '#d88bff', '#ffffff', '#ff9a3c', '#ff7ac8']
    type Rocket = { x: number; y: number; vy: number; top: number; color: string }
    type Spark = { x: number; y: number; vx: number; vy: number; life: number; fade: number; drag: number; gravity: number; color: string; trail: Array<[number, number]>; tail: number; width: number }
    let w = 0
    let h = 0
    let rockets: Rocket[] = []
    let sparks: Spark[] = []
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const burst = (x: number, y: number, color: string, kind: BurstKind) => {
      const n = kind === 'ring' ? 36 : kind === 'willow' ? 40 : 54
      const second = colors[Math.floor(Math.random() * colors.length)]!
      const power = (kind === 'willow' ? 1.5 : kind === 'ring' ? 2.2 : 2) * (0.85 + Math.random() * 0.3)
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + (kind === 'ring' ? 0 : Math.random() * 0.12)
        const v = kind === 'ring' ? power : power * (0.55 + Math.random() * 0.5)
        const sp: Spark =
          kind === 'willow'
            ? { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.008, drag: 0.975, gravity: 0.045, color: '#f6c453', trail: [], tail: 16, width: 1.4 }
            : kind === 'chrysanthemum'
              ? { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.014, drag: 0.965, gravity: 0.025, color: k % 5 === 0 ? '#ffffff' : color, trail: [], tail: 10, width: 1.6 }
              : kind === 'ring'
                ? { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.016, drag: 0.955, gravity: 0.02, color: k % 2 ? color : second, trail: [], tail: 5, width: 1.8 }
                : { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.013, drag: 0.96, gravity: 0.03, color: Math.random() < 0.25 ? second : color, trail: [], tail: 4, width: 2 }
        sparks.push(sp)
      }
    }
    const launch = () =>
      rockets.push({ x: w * (0.08 + Math.random() * 0.84), y: h, vy: -(3.4 + Math.random() * 1.4), top: h * (0.1 + Math.random() * 0.3), color: colors[Math.floor(Math.random() * colors.length)]! })
    let raf = 0
    let last = 0
    let next = 0
    let count = 0
    let visible = true
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible || document.hidden || t - last < 30) return
      last = t
      const m = mode.current
      if (t > next) {
        launch()
        if (m.finale) {
          launch()
          launch()
        }
        next = t + (m.finale ? 220 : m.intense ? 200 : 600) + Math.random() * (m.finale ? 150 : m.intense ? 250 : 800)
      }
      ctx.clearRect(0, 0, w, h)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const r of rockets) {
        r.y += r.vy
        r.vy += 0.03
        // The rocket's own climbing streak.
        const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + 18)
        g.addColorStop(0, r.color)
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.globalAlpha = 0.9
        ctx.strokeStyle = g
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.moveTo(r.x, r.y)
        ctx.lineTo(r.x, r.y + 18)
        ctx.stroke()
      }
      rockets = rockets.filter((r) => {
        if (r.y <= r.top || r.vy >= 0) {
          burst(r.x, r.y, r.color, BURSTS[count++ % BURSTS.length]!)
          return false
        }
        return true
      })
      for (const sp of sparks) {
        sp.trail.push([sp.x, sp.y])
        if (sp.trail.length > sp.tail) sp.trail.shift()
        sp.x += sp.vx
        sp.y += sp.vy
        sp.vx *= sp.drag
        sp.vy = sp.vy * sp.drag + sp.gravity
        sp.life -= sp.fade
        const a = Math.max(0, sp.life)
        // The streak: from the oldest point (faint, thin) to the spark (bright).
        const pts = [...sp.trail, [sp.x, sp.y] as [number, number]]
        for (let k = 1; k < pts.length; k++) {
          const f = k / (pts.length - 1)
          ctx.globalAlpha = a * f * 0.9
          ctx.strokeStyle = sp.color
          ctx.lineWidth = sp.width * (0.35 + f * 0.65)
          ctx.beginPath()
          ctx.moveTo(pts[k - 1]![0], pts[k - 1]![1])
          ctx.lineTo(pts[k]![0], pts[k]![1])
          ctx.stroke()
        }
        // A bright head; willows sparkle as they fall.
        ctx.globalAlpha = sp.tail > 10 && Math.random() < 0.3 ? a * 0.4 : a
        ctx.fillStyle = sp.life > 0.6 ? '#ffffff' : sp.color
        ctx.beginPath()
        ctx.arc(sp.x, sp.y, sp.width * 0.8, 0, Math.PI * 2)
        ctx.fill()
      }
      sparks = sparks.filter((sp) => sp.life > 0)
      ctx.globalAlpha = 1
    }
    // A click (or a poked ornament) sends a rocket up to exactly that spot.
    const onFirework = (e: Event) => {
      const d = (e as CustomEvent<Pt>).detail
      if (!inside(canvas, d)) return
      const r = canvas.getBoundingClientRect()
      const x = d.x - r.left
      const y = d.y - r.top
      if (y > h - 24) burst(x, y - 30, colors[Math.floor(Math.random() * colors.length)]!, BURSTS[count++ % BURSTS.length]!)
      else rockets.push({ x, y: h, vy: -(3.6 + Math.random()), top: y, color: colors[Math.floor(Math.random() * colors.length)]! })
    }
    bus.addEventListener('firework', onFirework)
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting))
    io.observe(canvas)
    if (reduce) {
      // Still picture: two bursts drawn as lines from their centres.
      for (const [cx, cy, c] of [
        [w * 0.3, h * 0.3, '#ffd25a'],
        [w * 0.7, h * 0.25, '#5ac8ff'],
      ] as Array<[number, number, string]>) {
        ctx.strokeStyle = c
        ctx.lineWidth = 1.2
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6)
          ctx.lineTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26)
          ctx.stroke()
        }
      }
    } else raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      bus.removeEventListener('firework', onFirework)
    }
  }, [])
  return <canvas ref={ref} className="pointer-events-none absolute inset-x-0 -top-36 z-20 h-[calc(100%+9rem)] w-full" aria-hidden />
}

/* ---------- ornaments (original simple drawings) ---------- */

/** Snow lying on the top edge of the box, with a few soft drips. */
function SnowCap() {
  return (
    <svg className="pointer-events-none absolute -top-[7px] right-3 left-3 z-10 h-4 w-[calc(100%-1.5rem)] drop-shadow-[0_1px_1px_rgba(90,120,150,0.35)]" viewBox="0 0 400 16" preserveAspectRatio="none" aria-hidden>
      <path
        d="M0 9 C 20 3, 40 3, 60 7 S 100 2, 130 6 S 170 9, 190 5 S 240 1, 270 6 S 320 9, 345 5 S 385 3, 400 8 L 400 11 C 380 12, 372 15, 366 12 C 350 11, 330 12, 300 11 C 270 12, 262 16, 255 12 C 230 11, 190 12, 160 11 C 140 12, 134 15, 128 12 C 100 11, 70 12, 40 11 C 25 12, 20 15, 14 12 C 8 11, 3 12, 0 11 Z"
        fill="#ffffff"
      />
    </svg>
  )
}

/** A string of small lights along the top edge, twinkling one after another. */
function Lights() {
  const bulbs = ['#e53e3e', '#f2c14e', '#38a169', '#4fa3e0', '#e53e3e', '#f2c14e', '#38a169', '#4fa3e0', '#e53e3e', '#f2c14e', '#38a169', '#4fa3e0']
  return (
    <svg className="pointer-events-none absolute -top-3 right-6 left-6 z-10 h-5 w-[calc(100%-3rem)] overflow-visible" viewBox="0 0 480 20" preserveAspectRatio="none" aria-hidden>
      <path d="M0 4 Q 20 12 40 4 T 80 4 T 120 4 T 160 4 T 200 4 T 240 4 T 280 4 T 320 4 T 360 4 T 400 4 T 440 4 T 480 4" fill="none" stroke="#4a5a50" strokeWidth="1.2" />
      {bulbs.map((c, i) => (
        <ellipse key={i} cx={20 + i * 40} cy={11} rx={3.2} ry={4.4} fill={c} className="festive-twinkle" style={{ animationDelay: `${(i % 4) * 0.4}s` }} />
      ))}
    </svg>
  )
}

function Tree() {
  return (
    <svg data-poke className="pointer-events-none absolute -top-9 right-3 z-10 h-10 w-8" viewBox="0 0 32 40" aria-hidden>
      <rect x="14" y="32" width="4" height="6" fill="#7a4b2a" />
      <path d="M16 3 L27 17 H21 L29 27 H22 L30 34 H2 L10 27 H3 L11 17 H5 Z" fill="#2f7d4a" />
      <circle cx="12" cy="22" r="1.6" fill="#e53e3e" className="festive-twinkle" />
      <circle cx="20" cy="26" r="1.6" fill="#f2c14e" className="festive-twinkle" style={{ animationDelay: '0.5s' }} />
      <circle cx="17" cy="15" r="1.4" fill="#4fa3e0" className="festive-twinkle" style={{ animationDelay: '1s' }} />
      <circle cx="9" cy="31" r="1.5" fill="#f2c14e" className="festive-twinkle" style={{ animationDelay: '0.8s' }} />
      <circle cx="24" cy="31" r="1.5" fill="#e53e3e" className="festive-twinkle" style={{ animationDelay: '0.3s' }} />
      <path d="M16 0.5 L17.2 3.3 L20.2 3.4 L17.8 5.2 L18.7 8 L16 6.4 L13.3 8 L14.2 5.2 L11.8 3.4 L14.8 3.3 Z" fill="#f2c14e" />
    </svg>
  )
}

/** Red lanterns hanging over the right end of the box, swaying a little. */
function Lanterns({ n }: { n: number }) {
  return (
    <div className="pointer-events-none absolute -top-10 right-4 z-10 flex gap-2" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <svg data-poke key={i} className="festive-sway h-11 w-7 origin-top" style={{ animationDelay: `${i * 0.6}s` }} viewBox="0 0 28 44">
          <line x1="14" y1="0" x2="14" y2="6" stroke="#8a5a1c" strokeWidth="1.2" />
          <rect x="9" y="6" width="10" height="3" rx="1" fill="#e0a52c" />
          <ellipse cx="14" cy="19" rx="11" ry="10" fill="#d6342c" />
          <path d="M14 9 V29 M8 10.5 Q4 19 8 27.5 M20 10.5 Q24 19 20 27.5" stroke="#b02720" strokeWidth="1" fill="none" />
          <rect x="9" y="28.5" width="10" height="3" rx="1" fill="#e0a52c" />
          <path d="M11 32 V41 M14 32 V43 M17 32 V41" stroke="#e0a52c" strokeWidth="1.2" />
        </svg>
      ))}
    </div>
  )
}

function Pumpkin() {
  const ref = useRef<SVGSVGElement>(null)
  const [lx, ly] = useLook(ref, 1.6)
  return (
    <svg ref={ref} data-poke className="pointer-events-none absolute -top-7 right-4 z-10 h-8 w-9" viewBox="0 0 36 32" aria-hidden>
      <path d="M17 6 Q18 1 22 2" stroke="#4a6b2c" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <ellipse cx="11" cy="19" rx="8" ry="11" fill="#e8771e" />
      <ellipse cx="25" cy="19" rx="8" ry="11" fill="#e8771e" />
      <ellipse cx="18" cy="19" rx="8" ry="12" fill="#f28a2c" />
      {/* the eyes look at you */}
      <g transform={`translate(${lx} ${ly})`}>
        <path d="M10 16 L14 13 L15 17 Z M26 16 L22 13 L21 17 Z" fill="#3a1d05" />
        <circle cx="13.2" cy="15.6" r="0.8" fill="#ffd25a" />
        <circle cx="22.8" cy="15.6" r="0.8" fill="#ffd25a" />
      </g>
      <path d="M11 22 Q18 28 25 22 L22 23.5 L20 22.5 L18 24 L16 22.5 L14 23.5 Z" fill="#3a1d05" />
    </svg>
  )
}

function Web() {
  return (
    <svg className="pointer-events-none absolute -top-1 left-0 z-10 size-9 opacity-70" viewBox="0 0 36 36" aria-hidden>
      <g stroke="#9aa0a6" strokeWidth="0.7" fill="none">
        <path d="M0 0 L36 4 M0 0 L28 22 M0 0 L8 36 M0 0 L20 34" />
        <path d="M9 1 Q8 7 6.5 9.5 Q4 9.5 2 9 M17 2 Q15 12 12 17 Q7 18 4 18 M26 3 Q22 17 17 25 Q10 27 6 27" />
      </g>
    </svg>
  )
}

function Bats() {
  const ref = useRef<HTMLDivElement>(null)
  const [scared, setScared] = useState(false)
  useEffect(() => {
    let timer = 0
    const onMove = (e: PointerEvent) => {
      if (!ref.current || !inside(ref.current, { x: e.clientX, y: e.clientY }, 60)) return
      setScared(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setScared(false), 2600)
    }
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.clearTimeout(timer)
    }
  }, [])
  return (
    <div ref={ref} className="pointer-events-none absolute -top-16 left-1/3 z-10 flex gap-10" aria-hidden>
      {[0, 1].map((i) => (
        <div
          key={i}
          className="transition-all duration-700 ease-out"
          style={scared ? { transform: `translate(${i ? 90 : -90}px, -46px) scale(0.5)`, opacity: 0 } : undefined}
        >
          <svg className="festive-flap h-4 w-8" style={{ animationDelay: `${i * 0.35}s`, animationDuration: scared ? '0.4s' : undefined }} viewBox="0 0 32 16">
            <path d="M16 6 Q14 3 16 2 Q18 3 16 6 M16 6 C 12 2, 6 2, 0 6 C 4 7, 6 10, 8 12 C 10 9, 12 10, 14 12 L16 9 L18 12 C 20 10, 22 9, 24 12 C 26 10, 28 7, 32 6 C 26 2, 20 2, 16 6 Z" fill="#2b2b33" />
          </svg>
        </div>
      ))}
    </div>
  )
}

function Moon() {
  const [rabbit, setRabbit] = useState(0)
  useEffect(() => {
    if (!rabbit) return
    const id = window.setTimeout(() => setRabbit(0), 2800)
    return () => window.clearTimeout(id)
  }, [rabbit])
  return (
    <>
      <svg data-poke onClick={() => setRabbit(Date.now())} className="festive-moon pointer-events-none absolute -top-12 right-4 z-10 size-12" viewBox="0 0 48 48" aria-hidden>
        <circle cx="24" cy="24" r="20" fill="#f7d77a" opacity="0.25" />
        <circle cx="24" cy="24" r="14" fill="#f6d36b" />
        <circle cx="19" cy="20" r="2.4" fill="#e9bf4f" />
        <circle cx="28" cy="28" r="3" fill="#e9bf4f" />
        <circle cx="27" cy="18" r="1.5" fill="#e9bf4f" />
        <path d="M2 36 Q12 32 22 36 T 44 36" stroke="#c9ced6" strokeWidth="2" fill="none" opacity="0.8" strokeLinecap="round" />
      </svg>
      {rabbit > 0 && (
        <svg key={rabbit} className="festive-hop pointer-events-none absolute -top-9 right-16 z-10 h-8 w-8" viewBox="0 0 32 32" aria-hidden>
          <ellipse cx="17" cy="22" rx="9" ry="7" fill="#ffffff" />
          <circle cx="10" cy="17" r="5" fill="#ffffff" />
          <ellipse cx="8" cy="8" rx="1.8" ry="5.5" fill="#ffffff" transform="rotate(-12 8 8)" />
          <ellipse cx="12" cy="8" rx="1.8" ry="5.5" fill="#ffffff" transform="rotate(10 12 8)" />
          <ellipse cx="12" cy="8" rx="0.8" ry="3.6" fill="#f7c6d3" transform="rotate(10 12 8)" />
          <circle cx="8.5" cy="16.5" r="0.9" fill="#d6342c" />
          <circle cx="26" cy="21" r="2.2" fill="#ffffff" />
          <path d="M4 29 H30" stroke="#c9ced6" strokeWidth="1" />
        </svg>
      )}
    </>
  )
}

/**
 * 端午: little zongzi with arms and legs wandering along the top of the box. Now and then one walks over
 * to another and sits down beside it, so they gather in twos and threes, chat a while, and wander off
 * again. Clicking one makes it hop (and splash).
 */
type Zz = { x: number; dir: 1 | -1; speed: number; state: 'walk' | 'sit' | 'stand'; until: number; target: number | null; hue: number }
const ZZ_W = 22

function ZongziCrowd() {
  const box = useRef<HTMLDivElement>(null)
  const els = useRef<Array<HTMLDivElement | null>>([])
  const [n, setN] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let width = el.clientWidth
    const count = () => Math.max(3, Math.min(7, Math.floor(width / 70)))
    let zs: Zz[] = []
    const spread = () => {
      const k = count()
      // Start in little groups: two or three side by side, sitting.
      zs = Array.from({ length: k }, (_, i) => {
        const group = Math.floor(i / 2.5)
        const groups = Math.ceil(k / 2.5)
        const x = ((group + 0.5) / groups) * (width - ZZ_W) + (i % 3) * (ZZ_W + 2) - ZZ_W
        return { x: Math.max(0, Math.min(width - ZZ_W, x)), dir: i % 2 ? -1 : 1, speed: 14 + Math.random() * 10, state: 'sit', until: performance.now() + 800 + Math.random() * 4000, target: null, hue: i }
      })
      setN(k)
    }
    spread()
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      if (Math.abs(w - width) > 40) {
        width = w
        spread()
      } else width = w
    })
    ro.observe(el)
    const decide = (z: Zz, now: number) => {
      const others = zs.filter((o) => o !== z)
      const r = Math.random()
      if (r < 0.5 && others.length) {
        // Go and sit next to someone (left or right of them, whichever side is free and on the box).
        const buddy = others[Math.floor(Math.random() * others.length)]!
        const sides = [buddy.x - ZZ_W - 1, buddy.x + ZZ_W + 1].filter((t) => t >= 0 && t <= width - ZZ_W && !others.some((o) => o !== buddy && Math.abs(o.x - t) < ZZ_W - 4))
        if (sides.length) {
          z.target = sides[Math.floor(Math.random() * sides.length)]!
          z.dir = z.target > z.x ? 1 : -1
          z.state = 'walk'
          return
        }
      }
      if (r < 0.85) {
        z.target = Math.random() * (width - ZZ_W)
        z.dir = z.target > z.x ? 1 : -1
        z.state = 'walk'
        return
      }
      z.state = 'stand'
      z.until = now + 800 + Math.random() * 1600
    }
    const paint = () => {
      zs.forEach((z, i) => {
        const node = els.current[i]
        if (!node) return
        node.style.transform = `translateX(${z.x.toFixed(1)}px)`
        const inner = node.firstElementChild as HTMLElement | null
        if (inner) {
          inner.dataset.state = z.state
          inner.style.scale = `${z.dir} 1`
        }
      })
    }
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (document.hidden) return
      for (const z of zs) {
        if (z.state === 'walk') {
          z.x += z.dir * z.speed * dt
          if (z.target !== null && (z.dir > 0 ? z.x >= z.target : z.x <= z.target)) {
            z.x = z.target
            z.target = null
            // Sit and face the nearest neighbour, as if to chat.
            const near = zs.filter((o) => o !== z).sort((a, b) => Math.abs(a.x - z.x) - Math.abs(b.x - z.x))[0]
            if (near && Math.abs(near.x - z.x) < ZZ_W * 2.5) z.dir = near.x > z.x ? 1 : -1
            z.state = Math.random() < 0.8 ? 'sit' : 'stand'
            z.until = now + (z.state === 'sit' ? 3500 + Math.random() * 6000 : 1200 + Math.random() * 1500)
          }
          if (z.x <= 0 || z.x >= width - ZZ_W) {
            z.x = Math.max(0, Math.min(width - ZZ_W, z.x))
            z.dir = z.dir > 0 ? -1 : 1
            z.target = null
          }
          if (z.target === null && Math.random() < 0.004) {
            z.state = 'sit'
            z.until = now + 2500 + Math.random() * 5000
          }
        } else if (now > z.until) decide(z, now)
      }
      paint()
    }
    paint()
    if (!reduce) raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])
  const greens = ['#4c8a3a', '#5a9a44', '#447f34', '#5fa047']
  return (
    <div ref={box} className="pointer-events-none absolute right-24 bottom-full left-3 z-10 h-0" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} ref={(d) => void (els.current[i] = d)} className="absolute bottom-[-3px] left-0" style={{ width: ZZ_W }}>
          <div className="zz" data-state="sit">
            <svg data-poke className="block overflow-visible" width={ZZ_W} height="26" viewBox="0 0 22 26">
              {/* legs (they swing when walking and stick out forward when sitting) */}
              <g stroke="#3a2a1a" strokeWidth="1.6" strokeLinecap="round">
                <line className="zz-leg zz-leg-l" x1="8" y1="19" x2="8" y2="25" />
                <line className="zz-leg zz-leg-r" x1="14" y1="19" x2="14" y2="25" />
              </g>
              <g className="zz-body">
                {/* arms */}
                <g stroke="#3a2a1a" strokeWidth="1.4" strokeLinecap="round">
                  <line className="zz-arm zz-arm-l" x1="5" y1="13" x2="1" y2="17" />
                  <line className="zz-arm zz-arm-r" x1="17" y1="13" x2="21" y2="17" />
                </g>
                {/* the zongzi: a leaf-wrapped triangle with a string around it */}
                <path d="M11 1.5 Q12 1.5 13 3 L19.5 17 Q20 20 17 20 H5 Q2 20 2.5 17 L9 3 Q10 1.5 11 1.5 Z" fill={greens[i % greens.length]} />
                <path d="M11 1.5 L14 20 H8 Z" fill="#6cb352" opacity="0.55" />
                <path d="M3.6 14.5 Q11 16.5 18.4 14.5" stroke="#e8d7a0" strokeWidth="1.6" fill="none" />
                {/* face */}
                <circle cx="9" cy="10.5" r="0.95" fill="#1d2b23" />
                <circle cx="13.6" cy="10.5" r="0.95" fill="#1d2b23" />
                <path d="M10 12.6 Q11.3 13.6 12.6 12.6" stroke="#1d2b23" strokeWidth="0.8" fill="none" strokeLinecap="round" />
                <circle cx="7.6" cy="12.4" r="0.9" fill="#f28ba8" opacity="0.7" />
                <circle cx="15" cy="12.4" r="0.9" fill="#f28ba8" opacity="0.7" />
              </g>
            </svg>
          </div>
        </div>
      ))}
    </div>
  )
}

function Waves() {
  return (
    <svg data-poke className="festive-waves pointer-events-none absolute right-3 -bottom-3 left-3 z-10 h-5 w-[calc(100%-1.5rem)]" viewBox="0 0 400 12" preserveAspectRatio="none" aria-hidden>
      <path d="M0 6 Q 12.5 0 25 6 T 50 6 T 75 6 T 100 6 T 125 6 T 150 6 T 175 6 T 200 6 T 225 6 T 250 6 T 275 6 T 300 6 T 325 6 T 350 6 T 375 6 T 400 6 T 425 6 T 450 6" stroke="#4fa3e0" strokeWidth="2" fill="none" className="festive-wave" />
    </svg>
  )
}

function Stars({ color = '#f2c14e' }: { color?: string }) {
  const xs = [8, 22, 38, 61, 77, 90]
  return (
    <div className="pointer-events-none absolute inset-x-0 -top-7 z-10 h-7" aria-hidden>
      {xs.map((x, i) => (
        <svg data-poke key={x} className="festive-twinkle absolute size-3" style={{ left: `${x}%`, top: `${(i % 3) * 6}px`, animationDelay: `${i * 0.3}s` }} viewBox="0 0 12 12">
          <path d="M6 0 L7.4 4.6 L12 6 L7.4 7.4 L6 12 L4.6 7.4 L0 6 L4.6 4.6 Z" fill={color} />
        </svg>
      ))}
    </div>
  )
}

function Eggs() {
  return (
    <svg data-poke className="pointer-events-none absolute -top-6 right-4 z-10 h-7 w-14" viewBox="0 0 56 28" aria-hidden>
      <ellipse cx="12" cy="16" rx="7" ry="9" fill="#9fd3f2" />
      <path d="M5.5 14 Q12 11 18.5 14" stroke="#ffffff" strokeWidth="1.5" fill="none" />
      <ellipse cx="28" cy="15" rx="7.5" ry="10" fill="#f7c6d3" />
      <path d="M21 17 L24 14 L28 17 L32 14 L35 17" stroke="#e85a7a" strokeWidth="1.3" fill="none" />
      <ellipse cx="44" cy="16" rx="7" ry="9" fill="#c7e8a8" />
      <circle cx="42" cy="14" r="1.3" fill="#f2c14e" />
      <circle cx="46" cy="18" r="1.3" fill="#f2c14e" />
      <path d="M0 26 Q6 20 10 26 Q16 20 20 26 Q26 21 30 26 Q36 20 40 26 Q46 21 50 26 Q53 22 56 26" fill="#6cc58a" />
    </svg>
  )
}

function Leaves() {
  return (
    <svg data-poke className="pointer-events-none absolute -top-4 left-3 z-10 h-5 w-12" viewBox="0 0 48 20" aria-hidden>
      <path d="M6 18 Q2 8 12 4 Q14 14 6 18 Z" fill="#d9822b" />
      <path d="M18 19 Q20 7 30 8 Q28 18 18 19 Z" fill="#c4572e" />
      <path d="M32 19 Q36 9 44 12 Q40 20 32 19 Z" fill="#e0a83a" />
    </svg>
  )
}

function Hearts() {
  return (
    <svg data-poke className="pointer-events-none absolute -top-6 right-4 z-10 h-7 w-12" viewBox="0 0 48 28" aria-hidden>
      <path d="M14 26 C 2 18, 2 6, 10 6 C 13 6, 14 9, 14 9 C 14 9, 15 6, 18 6 C 26 6, 26 18, 14 26 Z" fill="#e85a7a" className="festive-beat" />
      <path d="M34 22 C 26 16, 26 8, 31 8 C 33 8, 34 10, 34 10 C 34 10, 35 8, 37 8 C 42 8, 42 16, 34 22 Z" fill="#f28ba8" className="festive-beat" style={{ animationDelay: '0.4s' }} />
    </svg>
  )
}

function Sprig() {
  return (
    <svg data-poke className="pointer-events-none absolute -top-5 left-3 z-10 h-6 w-12" viewBox="0 0 48 24" aria-hidden>
      <path d="M2 22 Q20 18 40 6" stroke="#6b8f5a" strokeWidth="1.4" fill="none" />
      {[
        [14, 17],
        [26, 12],
        [38, 6],
      ].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-3" rx="2" ry="3" fill="#f7c6d3" transform={`rotate(${a})`} />
          ))}
          <circle r="1.3" fill="#f2c14e" />
        </g>
      ))}
    </svg>
  )
}

/** 七夕, in an old style: a faint Milky Way across the top and a magpie bridge with two magpies. */
function MagpieBridge() {
  return (
    <>
      <svg className="pointer-events-none absolute inset-x-0 -top-14 z-0 h-12 w-full" viewBox="0 0 400 48" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="festive-milkyway" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#c9d6f0" stopOpacity="0" />
            <stop offset="0.5" stopColor="#dfe6f7" stopOpacity="0.45" />
            <stop offset="1" stopColor="#c9d6f0" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 34 C 80 10, 160 6, 200 14 S 330 30, 400 6 L 400 18 C 330 40, 260 26, 200 26 S 80 26, 0 44 Z" fill="url(#festive-milkyway)" />
      </svg>
      <svg data-poke className="pointer-events-none absolute -top-[52px] left-1/2 z-10 h-14 w-48 -translate-x-1/2" viewBox="0 0 144 42" aria-hidden>
        {/* the bridge: an arch of small birds' wings, in ink and gold */}
        <path d="M8 40 Q72 -4 136 40" fill="none" stroke="#c9a24a" strokeWidth="1.8" />
        <path d="M14 40 Q72 4 130 40" fill="none" stroke="#c9a24a" strokeWidth="0.8" strokeDasharray="2 3" />
        {[24, 40, 56, 72, 88, 104, 120].map((x, i) => {
          const y = 40 - Math.sin((x / 144) * Math.PI) * 25
          return <path key={x} d={`M${x - 5} ${y} q5 -5 10 0 q-5 -2 -10 0 z`} className="festive-ink festive-twinkle" style={{ animationDelay: `${i * 0.25}s` }} />
        })}
        {/* the two magpies meeting at the top */}
        <g className="festive-ink" transform="translate(0 -4)">
          <path d="M52 16 q7 -7 15 -2.5 l5 -1 l-3.5 3.5 q-6 5 -16.5 0 z" />
          <path d="M57 12 l-10 -5 l7.5 7.5 z" />
          <path d="M92 16 q-7 -7 -15 -2.5 l-5 -1 l3.5 3.5 q6 5 16.5 0 z" />
          <path d="M87 12 l10 -5 l-7.5 7.5 z" />
          <circle cx="54" cy="15" r="2.2" fill="#ffffff" opacity="0.85" />
          <circle cx="90" cy="15" r="2.2" fill="#ffffff" opacity="0.85" />
        </g>
        <path d="M70 15 Q72 19 74 15" fill="none" stroke="#c0392b" strokeWidth="1.2" />
      </svg>
    </>
  )
}

/** Thanksgiving harvest: a sheaf of wheat on the left, a pie and two small pumpkins on the right. */
function Harvest() {
  return (
    <>
      <svg data-poke className="pointer-events-none absolute -top-8 left-3 z-10 h-9 w-8" viewBox="0 0 32 36" aria-hidden>
        <g stroke="#c9a14a" strokeWidth="1.2" fill="none">
          <path d="M16 36 V12 M16 36 Q12 22 8 10 M16 36 Q20 22 24 10" />
        </g>
        {[
          [16, 8],
          [8, 7],
          [24, 7],
        ].map(([x, y]) => (
          <g key={x} fill="#e0b553">
            {[0, 1, 2, 3].map((k) => (
              <ellipse key={k} cx={x! + (k % 2 ? 1.6 : -1.6)} cy={y! + k * 2.4} rx="1.4" ry="2.2" transform={`rotate(${k % 2 ? 25 : -25} ${x! + (k % 2 ? 1.6 : -1.6)} ${y! + k * 2.4})`} />
            ))}
          </g>
        ))}
        <path d="M11 26 Q16 29 21 26" stroke="#8b5a2b" strokeWidth="2" fill="none" />
      </svg>
      <svg data-poke className="pointer-events-none absolute -top-6 right-4 z-10 h-7 w-16" viewBox="0 0 64 28" aria-hidden>
        <ellipse cx="10" cy="20" rx="7" ry="6" fill="#e8771e" />
        <path d="M10 14 q1 -3 3 -3" stroke="#4a6b2c" strokeWidth="1.5" fill="none" />
        <path d="M22 26 H58 L54 18 H26 Z" fill="#c98a3c" />
        <path d="M26 18 Q40 10 54 18 Z" fill="#9c4a1a" />
        <path d="M30 17 L36 14 M40 13 L40 16 M44 14 L50 17" stroke="#f0d9a8" strokeWidth="1" />
        <ellipse cx="60" cy="22" rx="4" ry="4" fill="#f28a2c" />
      </svg>
    </>
  )
}

/** Black Friday: one black price tag on a gold string, hanging off the top-right of the box and swaying. */
function SaleTag() {
  return (
    <svg data-poke className="festive-sway pointer-events-none absolute -top-10 right-6 z-10 h-12 w-8 origin-top" viewBox="0 0 32 48" aria-hidden>
      <path d="M16 0 V12" stroke="#c9a14a" strokeWidth="1.2" />
      <path d="M7 12 H25 L28 17 V43 Q28 46 25 46 H7 Q4 46 4 43 V17 Z" fill="#1d1d1f" stroke="#c9a14a" strokeWidth="1.2" />
      <circle cx="16" cy="17.5" r="2" fill="#f7f9f6" />
      <text x="16" y="37" textAnchor="middle" fontSize="15" fontWeight="800" fill="#e0b553" fontFamily="Manrope, system-ui, sans-serif">%</text>
    </svg>
  )
}

/** 清明: willow branches hanging over the left of the box, swaying in the spring rain. */
function Willow() {
  const strands = [
    { x: 8, len: 52, d: 0 },
    { x: 20, len: 66, d: 0.5 },
    { x: 32, len: 48, d: 1 },
    { x: 44, len: 60, d: 0.3 },
    { x: 56, len: 40, d: 0.8 },
    { x: 70, len: 54, d: 0.2 },
    { x: 84, len: 36, d: 0.6 },
    { x: 98, len: 44, d: 1.1 },
    { x: 112, len: 28, d: 0.4 },
  ]
  return (
    <svg data-poke className="pointer-events-none absolute -top-14 left-1 z-10 h-[84px] w-36 overflow-visible" viewBox="0 0 144 84" aria-hidden>
      <path d="M0 4 Q60 -4 140 8" stroke="#6b5a3a" strokeWidth="2" fill="none" strokeLinecap="round" />
      {strands.map((st) => (
        <g key={st.x} className="festive-sway" style={{ animationDelay: `${st.d}s`, transformOrigin: `${st.x}px 4px` }}>
          <path d={`M${st.x} 4 Q${st.x + 4} ${st.len / 2} ${st.x - 2} ${st.len}`} stroke="#7fa35a" strokeWidth="0.9" fill="none" />
          {Array.from({ length: Math.floor(st.len / 5) }, (_, k) => {
            const cx = st.x + (k % 2 ? 2.4 : -1.4) + Math.sin(k / 3) * 1.5
            const cy = 7 + k * 5
            return <ellipse key={k} cx={cx} cy={cy} rx="1.3" ry="3.2" fill={k % 2 ? '#8dbb62' : '#a6cf78'} transform={`rotate(${k % 2 ? 32 : -32} ${cx} ${cy})`} />
          })}
        </g>
      ))}
    </svg>
  )
}

/** 中元: lotus lanterns floating on a line of water under the box, glowing softly. */
function RiverLanterns() {
  return (
    <>
      <svg className="pointer-events-none absolute right-3 -bottom-2 left-3 z-10 h-3 w-[calc(100%-1.5rem)]" viewBox="0 0 400 12" preserveAspectRatio="none" aria-hidden>
        <path d="M0 6 Q 25 2 50 6 T 100 6 T 150 6 T 200 6 T 250 6 T 300 6 T 350 6 T 400 6" stroke="#7d95b5" strokeWidth="1.4" fill="none" opacity="0.75" />
      </svg>
      {/* Drifting downstream at their own pace, bobbing and tilting on the ripples; they fade in at one end and out at the other. */}
      {[
        { dur: 26, delay: 0, tilt: 0 },
        { dur: 34, delay: -14, tilt: 0.8 },
        { dur: 21, delay: -9, tilt: 1.6 },
        { dur: 30, delay: -23, tilt: 2.4 },
      ].map((l, i) => (
        <div key={i} className="festive-drift pointer-events-none absolute -bottom-3 z-10 h-7 w-10" style={{ animationDuration: `${l.dur}s`, animationDelay: `${l.delay}s` }}>
          <svg data-poke className="festive-bob size-full overflow-visible" style={{ animationDelay: `${l.tilt}s` }} viewBox="0 0 40 28" aria-hidden>
            <ellipse cx="20" cy="14" rx="19" ry="12" fill="#f6e3a8" opacity="0.28" />
            <path d="M7 22 Q4 12 12 10 Q13 16 20 22 Z M33 22 Q36 12 28 10 Q27 16 20 22 Z" fill="#f2a7b8" />
            <path d="M14 22 Q20 4 26 22 Z" fill="#f7c6d3" />
            <circle cx="20" cy="14" r="2.4" fill="#fff3c4" className="festive-twinkle" />
            <path d="M5 23 H35" stroke="#6cae75" strokeWidth="2.2" strokeLinecap="round" />
            {/* its reflection on the water */}
            <ellipse cx="20" cy="27" rx="9" ry="1.6" fill="#f6e3a8" opacity="0.35" />
          </svg>
        </div>
      ))}
    </>
  )
}

/** 重阳: chrysanthemums at the right and far mountains to climb above the box. */
function Chrysanthemum() {
  const flower = (cx: number, cy: number, r: number, c: string) => (
    <g>
      {Array.from({ length: 14 }, (_, k) => (
        <ellipse key={k} cx={cx} cy={cy - r * 0.6} rx={r * 0.18} ry={r * 0.6} fill={c} transform={`rotate(${k * (360 / 14)} ${cx} ${cy})`} />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.25} fill="#c98a1c" />
    </g>
  )
  return (
    <>
      <svg className="pointer-events-none absolute inset-x-10 -top-10 z-0 h-8 w-[calc(100%-5rem)] opacity-60" viewBox="0 0 400 32" preserveAspectRatio="none" aria-hidden>
        <path d="M0 32 L40 18 L70 26 L120 6 L160 22 L200 12 L250 28 L300 10 L340 24 L400 16 L400 32 Z" fill="#8a97a8" opacity="0.45" />
      </svg>
      <svg data-poke className="pointer-events-none absolute -top-9 right-3 z-10 h-10 w-14" viewBox="0 0 56 40" aria-hidden>
        <path d="M18 40 Q20 30 16 22 M38 40 Q36 30 40 18 M28 40 V28" stroke="#5f8a4a" strokeWidth="1.4" fill="none" />
        <path d="M24 34 q-6 -2 -8 -6 q6 0 8 6 z M32 32 q6 -3 8 -7 q-6 1 -8 7 z" fill="#6f9a55" />
        {flower(16, 18, 9, '#f2c14e')}
        {flower(40, 14, 10, '#e8a92c')}
        {flower(28, 26, 6, '#f6d36b')}
      </svg>
    </>
  )
}

/** 冬至: a bowl of 汤圆 with steam curling up. */
function Tangyuan() {
  return (
    <svg data-poke className="pointer-events-none absolute -top-11 right-4 z-10 h-12 w-12 overflow-visible" viewBox="0 0 48 48" aria-hidden>
      {[14, 24, 34].map((x, i) => (
        <path key={x} d={`M${x} 22 q-4 -5 0 -9 q4 -4 0 -9`} stroke="#c9d3de" strokeWidth="1.4" fill="none" strokeLinecap="round" className="festive-steam" style={{ animationDelay: `${i * 0.6}s` }} />
      ))}
      <circle cx="17" cy="28" r="5" fill="#ffffff" />
      <circle cx="27" cy="27" r="5" fill="#f9d5df" />
      <circle cx="34" cy="30" r="4.5" fill="#ffffff" />
      <circle cx="23" cy="31" r="4.5" fill="#ffffff" />
      <path d="M4 30 H44 Q42 46 24 46 Q6 46 4 30 Z" fill="#3f6fa8" />
      <path d="M8 34 H40" stroke="#ffffff" strokeWidth="1" opacity="0.6" />
      <path d="M14 39 q4 -3 8 0 q4 3 8 0" stroke="#ffffff" strokeWidth="1" fill="none" opacity="0.6" />
    </svg>
  )
}

/** 母亲节: a small bunch of carnations tied with a ribbon. */
function Carnations() {
  const bloom = (cx: number, cy: number, c: string, d: string) => (
    <g>
      {[0, 1, 2].map((k) => (
        <path key={k} d={`M${cx - 6 + k} ${cy + 2 - k * 2} q2 -5 ${5 - k} -2 q2 -4 4 -1 q2 -3 4 1 q3 -2 ${4 - k} 3 z`} fill={k === 1 ? d : c} />
      ))}
    </g>
  )
  return (
    <svg data-poke className="pointer-events-none absolute -top-10 right-3 z-10 h-11 w-12" viewBox="0 0 48 44" aria-hidden>
      <path d="M16 44 Q20 30 14 18 M24 44 V16 M32 44 Q28 30 34 18" stroke="#5f8a4a" strokeWidth="1.4" fill="none" />
      {bloom(14, 16, '#e8506a', '#f27a92')}
      {bloom(24, 12, '#f27a92', '#f7a8b8')}
      {bloom(34, 16, '#d6335a', '#e8506a')}
      <path d="M17 34 Q24 30 31 34 L29 38 Q24 35 19 38 Z" fill="#f2c14e" />
      <path d="M24 35 l-5 8 M24 35 l5 8" stroke="#f2c14e" strokeWidth="1.6" />
    </svg>
  )
}

/** 父亲节: a necktie hanging over the box and a cup of tea with steam. */
function TieAndTea() {
  return (
    <>
      <svg data-poke className="pointer-events-none absolute -top-3 left-8 z-10 h-11 w-6 origin-top festive-sway" viewBox="0 0 24 44" aria-hidden>
        <path d="M8 0 H16 L14 6 H10 Z" fill="#1f3a68" />
        <path d="M10 6 H14 L19 32 L12 42 L5 32 Z" fill="#2c5aa0" />
        <path d="M8 14 L16 11 M7 22 L17 19 M6 30 L18 27" stroke="#9fc0ec" strokeWidth="1.4" />
      </svg>
      <svg data-poke className="pointer-events-none absolute -top-9 right-4 z-10 h-10 w-11 overflow-visible" viewBox="0 0 44 40" aria-hidden>
        {[14, 22].map((x, i) => (
          <path key={x} d={`M${x} 16 q-3 -4 0 -7 q3 -3 0 -7`} stroke="#c9d3de" strokeWidth="1.3" fill="none" strokeLinecap="round" className="festive-steam" style={{ animationDelay: `${i * 0.7}s` }} />
        ))}
        <path d="M6 18 H30 V30 Q30 38 18 38 Q6 38 6 30 Z" fill="#e9ecef" />
        <path d="M30 21 Q38 21 38 26 Q38 31 30 31" stroke="#e9ecef" strokeWidth="3" fill="none" />
        <rect x="6" y="18" width="24" height="3" fill="#8b5a2b" opacity="0.7" />
      </svg>
    </>
  )
}

/** 愚人节: a pair of googly eyes peeking over the box, following the pointer. */
function GooglyEyes() {
  const ref = useRef<SVGSVGElement>(null)
  const look = useLook(ref)
  const [blink, setBlink] = useState(false)
  return (
    <svg
      ref={ref}
      data-poke
      onClick={() => {
        setBlink(true)
        window.setTimeout(() => setBlink(false), 220)
      }}
      className="pointer-events-none absolute -top-6 left-1/3 z-10 h-8 w-16"
      viewBox="0 0 64 32"
      aria-hidden
    >
      {[18, 44].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="16" r="11" fill="#ffffff" stroke="#2b2b33" strokeWidth="1.6" />
          {blink ? (
            <path d={`M${cx - 9} 16 Q${cx} 21 ${cx + 9} 16`} stroke="#2b2b33" strokeWidth="2" fill="none" strokeLinecap="round" />
          ) : (
            <>
              <circle cx={cx + look[0] * 1.6} cy={16 + look[1] * 1.6} r="5" fill="#2b2b33" />
              <circle cx={cx + look[0] * 1.6 - 1.6} cy={16 + look[1] * 1.6 - 1.6} r="1.4" fill="#ffffff" />
            </>
          )}
        </g>
      ))}
    </svg>
  )
}

/** 仲夏节: a garland of wildflowers along the top and a small maypole at the right. */
function Midsummer() {
  const flowers = Array.from({ length: 14 }, (_, i) => i)
  const cols = ['#ffffff', '#f6d36b', '#b79be0', '#8fc3ee', '#f7a8c8']
  return (
    <>
      <svg className="pointer-events-none absolute -top-2 right-14 left-4 z-10 h-4 w-[calc(100%-4.5rem)]" viewBox="0 0 420 16" preserveAspectRatio="none" aria-hidden>
        <path d="M0 8 Q 105 14 210 8 T 420 8" stroke="#5f8a4a" strokeWidth="2.4" fill="none" />
        {flowers.map((i) => (
          <circle key={i} cx={15 + i * 30} cy={8 + Math.sin(i) * 2} r="4" fill={cols[i % cols.length]} />
        ))}
      </svg>
      <svg data-poke className="pointer-events-none absolute -top-11 right-3 z-10 h-12 w-10" viewBox="0 0 40 48" aria-hidden>
        <path d="M20 4 V48" stroke="#8b5a2b" strokeWidth="2.2" />
        <path d="M8 14 H32" stroke="#8b5a2b" strokeWidth="2" />
        <circle cx="8" cy="20" r="6" fill="none" stroke="#5f8a4a" strokeWidth="2.4" />
        <circle cx="32" cy="20" r="6" fill="none" stroke="#5f8a4a" strokeWidth="2.4" />
        <path d="M20 4 Q12 10 20 14 Q28 10 20 4" fill="#5f8a4a" />
        {[
          [8, 14],
          [32, 14],
          [5, 22],
          [35, 22],
          [20, 9],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="1.8" fill={cols[(i + 1) % cols.length]} />
        ))}
        <path d="M20 24 q-4 6 -2 12 M20 24 q4 6 2 12" stroke="#f2c14e" strokeWidth="1" fill="none" />
      </svg>
    </>
  )
}

/** 啤酒节: blue-and-white bunting along the top and two beer mugs clinking at the right. */
function Oktoberfest() {
  return (
    <>
      <svg className="pointer-events-none absolute -top-2 right-16 left-4 z-10 h-5 w-[calc(100%-5rem)]" viewBox="0 0 400 20" preserveAspectRatio="none" aria-hidden>
        <path d="M0 2 Q 200 8 400 2" stroke="#7a7f86" strokeWidth="1" fill="none" />
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={`M${i * 25 + 2} ${3 + Math.sin((i / 15) * Math.PI) * 2.5} h20 l-10 13 z`} fill={i % 2 ? '#ffffff' : '#3a7bd5'} stroke="#c9d3de" strokeWidth="0.5" />
        ))}
      </svg>
      <svg data-poke className="pointer-events-none absolute -top-10 right-3 z-10 h-11 w-14 overflow-visible" viewBox="0 0 56 44" aria-hidden>
        <g className="festive-clink-l">
          <path d="M4 12 H22 V40 H4 Z" fill="#f2b33a" />
          <path d="M3 12 Q6 4 13 7 Q18 3 23 11 Z" fill="#fffdf4" />
          <path d="M22 18 Q29 18 29 24 Q29 30 22 30" stroke="#d9dde2" strokeWidth="3" fill="none" />
          <path d="M8 16 V36 M13 16 V36 M18 16 V36" stroke="#e0a32a" strokeWidth="1" />
        </g>
        <g className="festive-clink-r">
          <path d="M34 12 H52 V40 H34 Z" fill="#f2b33a" />
          <path d="M33 11 Q38 3 43 7 Q50 4 53 12 Z" fill="#fffdf4" />
          <path d="M34 18 Q27 18 27 24 Q27 30 34 30" stroke="#d9dde2" strokeWidth="3" fill="none" />
          <path d="M38 16 V36 M43 16 V36 M48 16 V36" stroke="#e0a32a" strokeWidth="1" />
        </g>
      </svg>
    </>
  )
}

/** 跨年: a clock about to strike twelve (its second hand ticks) and the coming year in gold. */
function NyeClock() {
  const now = useNow(true)
  const year = now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1
  const sec = now.getSeconds()
  return (
    <>
      <svg data-poke className="pointer-events-none absolute -top-12 right-3 z-10 size-12" viewBox="0 0 48 48" aria-hidden>
        <circle cx="24" cy="24" r="20" fill="#f7e7b0" opacity="0.2" />
        <circle cx="24" cy="24" r="16" fill="#fdfaf0" stroke="#c9a24a" strokeWidth="2.4" />
        {Array.from({ length: 12 }, (_, k) => (
          <line key={k} x1="24" y1="10" x2="24" y2={k % 3 ? 12 : 13.5} stroke="#6b5a3a" strokeWidth={k % 3 ? 0.8 : 1.4} transform={`rotate(${k * 30} 24 24)`} />
        ))}
        <line x1="24" y1="24" x2="24" y2="15" stroke="#2b2b33" strokeWidth="2" strokeLinecap="round" transform="rotate(-3 24 24)" />
        <line x1="24" y1="24" x2="24" y2="11.5" stroke="#2b2b33" strokeWidth="1.4" strokeLinecap="round" transform="rotate(-6 24 24)" />
        <line x1="24" y1="26" x2="24" y2="11" stroke="#d6342c" strokeWidth="0.8" transform={`rotate(${sec * 6} 24 24)`} />
        <circle cx="24" cy="24" r="1.6" fill="#d6342c" />
      </svg>
      <div data-poke className="festive-glow pointer-events-none absolute -top-8 left-1/2 z-10 -translate-x-1/2 font-display text-2xl font-extrabold tracking-widest text-[#e8b23a]" aria-hidden>
        {year}
      </div>
    </>
  )
}

/** Snow to play with on the box (sweep, roll, build, throw); still snow for people who ask for less motion. */
function Snow() {
  const reduce = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  return reduce ? <SnowCap /> : <SnowPlay />
}

function Ornaments({ kind }: { kind: Festive }) {
  switch (kind) {
    case 'winter':
      return <Snow />
    case 'christmas':
      return (
        <>
          <Snow />
          <Lights />
          <Tree />
        </>
      )
    case 'spring_festival':
      return <Lanterns n={2} />
    case 'lantern':
      return <Lanterns n={3} />
    case 'dragon_boat':
      return (
        <>
          <ZongziCrowd />
          <Waves />
        </>
      )
    case 'qixi':
      return <MagpieBridge />
    case 'mid_autumn':
      return <Moon />
    case 'qingming':
      return <Willow />
    case 'zhongyuan':
      return <RiverLanterns />
    case 'chongyang':
      return <Chrysanthemum />
    case 'dongzhi':
      return <Tangyuan />
    case 'new_year':
      return <Stars />
    case 'nye':
      return <NyeClock />
    case 'mothers_day':
      return <Carnations />
    case 'fathers_day':
      return <TieAndTea />
    case 'april_fools':
      return <GooglyEyes />
    case 'midsummer':
      return <Midsummer />
    case 'oktoberfest':
      return <Oktoberfest />
    case 'valentine':
      return <Hearts />
    case 'easter':
      return <Eggs />
    case 'halloween':
      return (
        <>
          <Web />
          <Pumpkin />
          <Bats />
        </>
      )
    case 'thanksgiving':
      return <Harvest />
    case 'black_friday':
      return <SaleTag />
    case 'autumn':
      return <Leaves />
    case 'spring':
      return <Sprig />
    default:
      return null
  }
}

/**
 * The AI input dressed for the day: falling snow and a snow cap in winter, lights and a tree at
 * Christmas, lanterns at Chinese New Year, a moon at Mid-Autumn, pumpkins and bats at Halloween… It never
 * blocks typing (no pointer events), stops when off screen, stays still for reduced motion, and can be
 * turned off (remembered on this device).
 */
/**
 * `lastMinute` (previews only): plays the final minute of New Year's Eve on a loop — 60 → 0, the
 * midnight finale and "Happy New Year" for a few seconds — instead of the real time left.
 */
export function FestiveInput({ children, kind: fixed, preview = false, lastMinute = false }: { children: ReactNode; kind?: Festive; preview?: boolean; lastMinute?: boolean }) {
  const { t } = useI18n()
  const kind = useFestive(lastMinute ? 'nye' : fixed)
  const [simStart, setSimStart] = useState(() => Date.now())
  // Shared with the logo's hat and frost: turning decorations off here takes those off too.
  const off = useDecorOff()
  const toggle = () => setDecorOff(!off)
  const particle = PARTICLES[kind]
  const on = kind !== 'none' && (preview || !off)
  const now = useNow(kind === 'nye' || kind === 'new_year')
  // 跨年: the countdown to midnight on New Year's Eve; on New Year's Day the new year's number.
  const midnight = new Date(now.getFullYear() + 1, 0, 1).getTime()
  const CELEBRATE = 9
  const simT = Math.floor((now.getTime() - simStart) / 1000) % (61 + CELEBRATE)
  const left = lastMinute ? Math.max(0, 60 - simT) : Math.max(0, Math.floor((midnight - now.getTime()) / 1000))
  const finale = lastMinute ? simT >= 60 : false
  const label = finale
    ? t('festive.nyeMidnight', { year: now.getFullYear() + 1 })
    : kind === 'nye'
      ? left <= 60
        ? t('festive.nyeLast', { s: left, year: now.getFullYear() + 1 })
        : left >= 86_400
          ? t('festive.nyeDays', { d: Math.floor(left / 86_400), h: Math.floor((left % 86_400) / 3600), year: now.getFullYear() + 1 })
          : t('festive.nyeCountdown', { h: Math.floor(left / 3600), m: Math.floor((left % 3600) / 60), year: now.getFullYear() + 1 })
      : kind === 'new_year'
        ? t('festive.newYearOf', { year: now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1 })
        : t(`festive.${kind}`)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!on) return
    const onDown = (e: PointerEvent) => {
      const el = wrap.current
      const target = e.target as Element | null
      if (!el || !target) return
      const pt = { x: e.clientX, y: e.clientY }
      const fire = (p: Pt, n: number) => (kind === 'nye' ? emit('firework', p) : emit('spawn', { ...p, n }))
      // A poked ornament wiggles and lets off a burst from its middle.
      const poke = target.closest('[data-poke]')
      if (poke && el.contains(poke)) {
        const r = poke.getBoundingClientRect()
        poke.classList.remove('festive-poke')
        void (poke as HTMLElement).getBoundingClientRect()
        poke.classList.add('festive-poke')
        window.setTimeout(() => poke.classList.remove('festive-poke'), 700)
        fire({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, 16)
        return
      }
      // A click on the empty space around the box (not on a button, link or the text box) sets one off there.
      const r = el.getBoundingClientRect()
      const over = kind === 'nye' ? 144 : 80
      const inArea = pt.x >= r.left && pt.x <= r.right && pt.y >= r.top - over && pt.y <= r.bottom
      if (inArea && !target.closest('a,button,textarea,input,select,label,[role="button"]')) fire(pt, 10)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [on, kind])
  const spawnOnly = SPAWN_ONLY[kind]
  return (
    <div ref={wrap} className="relative mt-6">
      {preview && on && (kind === 'nye' || kind === 'new_year') && (
        <div
          className={`absolute left-1 z-30 font-bold ${kind === 'nye' ? 'rounded-full bg-[#e8b23a]/20 px-2 py-0.5 text-ink' : 'text-ink-soft'} ${kind === 'nye' && (left <= 10 || finale) ? '-top-8 text-base text-[#e8b23a]' : '-top-6 text-[11px]'}`}
        >
          {label}
        </div>
      )}
      {kind !== 'none' && !preview && (
        <div className="absolute -top-6 left-1 z-30 flex items-center gap-1 text-[11px] text-muted">
          {on && <span className={kind === 'nye' ? 'rounded-full bg-[#e8b23a]/20 px-2 py-0.5 font-bold text-ink' : 'font-bold text-ink-soft'}>{label}</span>}
          <button type="button" onClick={toggle} className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 hover:bg-sage-100 hover:text-ink" aria-pressed={on} title={on ? t('festive.off') : t('festive.on')}>
            {on ? <X className="size-3" /> : <Sparkles className="size-3" />}
            <span className={on ? 'sr-only' : ''}>{on ? t('festive.off') : t('festive.on')}</span>
          </button>
        </div>
      )}
      {on && particle && <ParticleLayer kind={particle} />}
      {on && spawnOnly && <ParticleLayer kind={spawnOnly} ambient={false} />}
      {on && kind === 'nye' && <FireworksLayer intense={left <= 60} finale={finale} />}
      {lastMinute && (
        <button
          type="button"
          onClick={() => setSimStart(Date.now() - 50_000)}
          className="absolute -top-6 right-1 z-30 rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] text-ink-soft hover:text-ink"
        >
          {t('festive.jumpTen')}
        </button>
      )}
      <Ctx.Provider value={on ? kind : 'none'}>
        <WinterCtx.Provider value={on && (fixed || lastMinute ? WINTER_KINDS.includes(kind) : isWinter(new Date()) || WINTER_KINDS.includes(kind))}>{children}</WinterCtx.Provider>
      </Ctx.Provider>
    </div>
  )
}

const Ctx = createContext<Festive>('none')
const WinterCtx = createContext(false)

/** Wrap the text box with this: the ornaments sit on its edges (not on the send button). */
export function FestiveBox({ children, className }: { children: ReactNode; className?: string }) {
  const kind = useContext(Ctx)
  const winter = useContext(WinterCtx)
  const last = useRef(0)
  const centre = (el: Element) => {
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
  return (
    <div
      className={`relative ${className ?? ''}`}
      onInputCapture={(e) => {
        if (kind === 'none' || Date.now() - last.current < 350) return
        last.current = Date.now()
        emit('gust', centre(e.currentTarget))
      }}
      onFocusCapture={(e) => {
        if (kind === 'none') return
        const r = e.currentTarget.getBoundingClientRect()
        emit('line', { x: r.left + 12, x2: r.right - 12, y: r.top, n: 16 })
      }}
    >
      {children}
      {winter && <Frost radius={16} crystals="bottom" />}
      {kind !== 'none' && <Ornaments kind={kind} />}
    </div>
  )
}
