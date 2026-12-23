import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/**
 * Snow lying on top of the AI input box, to play with in winter:
 * - it slowly gets deeper while the page is open;
 * - drag along it to sweep it — it piles up in front of the pointer and spills off the ends;
 * - keep pushing and the snow rolls into a ball that grows as it rolls over more snow;
 * - drop a ball onto a bigger one to build a snowman (coal eyes, carrot nose, stick arms, a sage scarf);
 * - throw a ball off the box and it falls down the page and bursts.
 * Drawn on one canvas that follows the box; pointer events are only taken where there is snow or a ball,
 * so the box and the page around it work as usual.
 */

const COL = 2 // px per snow column
const INSET = -4 // the snow reaches a little past both ends of the box
const START = 4 // depth when the page opens (px)
const CAP = 42 // how deep falling snow gets on its own (it keeps piling up while the page is open)
const DRAPE = 10 // how far deep snow hangs down over the front of the box (kept clear of the text)
const SLOPE = 1.1 // steepest step between two columns before snow slides
const MAX_R = 24
const MIN_R = 4
const GRAVITY = 1500 // px/s²
const MAX_BALLS = 8

type Ball = { id: number; x: number; y: number; r: number; vx: number; vy: number; rot: number; mode: 'rest' | 'held' | 'fly'; below: number | null; above: number | null; born: number }
type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number }

export function SnowPlay() {
  const anchor = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const box = anchor.current?.parentElement
    const cv = canvasRef.current
    const ctx = cv?.getContext('2d')
    if (!box || !cv || !ctx) return

    // Box coordinates: x from the box's left edge, y upwards from its top edge (snow lies at y > 0).
    let rect = box.getBoundingClientRect()
    let h = new Float32Array(0)
    const balls: Ball[] = []
    const puffs: Puff[] = []
    let nextId = 1

    const fit = () => {
      const n = Math.max(4, Math.floor((rect.width - 2 * INSET) / COL))
      if (n === h.length) return
      const old = h
      h = new Float32Array(n)
      for (let i = 0; i < n; i++) h[i] = old.length ? old[Math.floor((i * old.length) / n)]! : START * (0.8 + Math.random() * 0.4)
    }
    const sizeCanvas = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      cv.width = Math.round(window.innerWidth * dpr)
      cv.height = Math.round(window.innerHeight * dpr)
      cv.style.width = `${window.innerWidth}px`
      cv.style.height = `${window.innerHeight}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    sizeCanvas()
    fit()

    const colOf = (x: number) => (x - INSET) / COL
    /** The snow surface height at x, or null where there is no snow (past the ends). */
    const surface = (x: number): number | null => {
      const f = colOf(x)
      if (f < 0 || f > h.length - 1) return null
      const i = Math.floor(f)
      const t = f - i
      return h[i]! * (1 - t) + (h[Math.min(i + 1, h.length - 1)] ?? 0) * t
    }
    /** The ends of the snow are rounded, like the end of a thick slab. */
    const edgeCap = (i: number) => {
      const d = Math.min(i, h.length - 1 - i) * COL
      const R = 16
      return d >= R ? Infinity : 2 + CAP * Math.sqrt(1 - (1 - d / R) ** 2)
    }
    /** A fixed wavy rim for the snow hanging over the box. */
    let wave = new Float32Array(0)
    const waveAt = (i: number) => {
      if (wave.length !== h.length) {
        wave = new Float32Array(h.length)
        const a = Math.random() * 6
        for (let k = 0; k < h.length; k++) wave[k] = 0.7 + 0.18 * Math.sin(k * 0.09 + a) + 0.12 * Math.sin(k * 0.23 + a * 2)
      }
      return wave[i]!
    }
    /** How far the snow hangs down over the box at column i: more where it lies deep, none where swept. */
    const drapeAt = (i: number) => Math.max(0, Math.min(DRAPE, (h[i]! - 2) * 0.3)) * waveAt(i)

    const puff = (x: number, y: number, n: number, spread = 1) => {
      for (let k = 0; k < n; k++)
        puffs.push({ x, y, vx: (Math.random() - 0.5) * 160 * spread, vy: 60 + Math.random() * 160 * spread, r: 0.8 + Math.random() * 1.6, life: 0.5 + Math.random() * 0.5 })
    }
    const byId = (id: number | null) => (id === null ? null : (balls.find((b) => b.id === id) ?? null))
    const top = (b: Ball): Ball => {
      let t = b
      for (let k = 0; k < 4 && t.above !== null; k++) t = byId(t.above) ?? t
      return t
    }
    const detach = (b: Ball) => {
      const lower = byId(b.below)
      if (lower) lower.above = null
      b.below = null
    }
    const remove = (b: Ball) => {
      detach(b)
      const upper = byId(b.above)
      if (upper) {
        upper.below = null
        upper.mode = 'fly'
      }
      balls.splice(balls.indexOf(b), 1)
    }
    const spawn = (x: number, r: number): Ball => {
      if (balls.length >= MAX_BALLS) {
        const old = balls.filter((b) => b.mode === 'rest' && b.above === null && b.below === null).sort((a, b) => a.born - b.born)[0]
        if (old) remove(old)
      }
      const s = surface(x) ?? 0
      const b: Ball = { id: nextId++, x, y: s + r * 0.9, r, vx: 0, vy: 0, rot: 0, mode: 'held', below: null, above: null, born: performance.now() }
      balls.push(b)
      return b
    }

    // ---------- pointer ----------
    let mode: 'none' | 'plow' | 'ball' = 'none'
    let held: Ball | null = null
    let last = { x: 0, y: 0, t: 0 }
    // Where and when the press started, to tell a tap from a drag.
    let press = { x: 0, y: 0, t: 0 }
    let vel = { x: 0, y: 0 }
    let carry = 0
    let cursorSet = false

    const toBox = (cx: number, cy: number) => ({ x: cx - rect.left, y: rect.top - cy })
    const onSnow = (p: { x: number; y: number }) => {
      const s = surface(p.x)
      return s !== null && p.y >= -1 && p.y <= s + 10
    }
    const ballAt = (p: { x: number; y: number }) =>
      balls
        .filter((b) => b.mode !== 'held' && Math.hypot(b.x - p.x, b.y - p.y) <= b.r + 4)
        .sort((a, b) => b.y - a.y)[0] ?? null
    const setCursor = (c: string) => {
      document.body.style.cursor = c
      cursorSet = c !== ''
    }

    // The ball pressed, and what the picked-up ball sat on (so a tap can put it back).
    let pressed: Ball | null = null
    let satOn: number | null = null
    const grab = (b: Ball) => {
      const t = top(b)
      satOn = t.below
      detach(t)
      t.mode = 'held'
      t.vx = t.vy = 0
      held = t
      mode = 'ball'
    }

    const plow = (p: { x: number; y: number }) => {
      const dx = p.x - last.x
      const dir = Math.sign(dx)
      const lo = Math.max(0, Math.floor(colOf(Math.min(p.x, last.x) - 7)))
      const hi = Math.min(h.length - 1, Math.ceil(colOf(Math.max(p.x, last.x) + 7)))
      // A resting ball in the way is picked up and pushed on.
      const hit = balls.find((b) => b.mode === 'rest' && b.below === null && Math.abs(b.x - p.x) < b.r + 7 && b.y - b.r < 14)
      if (hit && dir !== 0) {
        grab(hit)
        return
      }
      let removed = 0
      for (let i = lo; i <= hi; i++) {
        if (p.y > h[i]! + 10) continue
        const keep = 0.7
        if (h[i]! > keep) {
          removed += h[i]! - keep
          h[i] = keep
        }
      }
      if (removed <= 0) return
      if (dir === 0) {
        // Pressed straight down: the snow goes to both sides.
        const a = Math.max(0, lo - 3)
        const b = Math.min(h.length - 1, hi + 3)
        h[a] = h[a]! + removed / 2
        h[b] = h[b]! + removed / 2
        return
      }
      // Most of it is pushed ahead into a pile; the rest packs into what will become a ball.
      const front = dir > 0 ? hi + 1 : lo - 1
      const ahead = removed * 0.75
      for (let k = 0; k < 10; k++) {
        const i = front + dir * k
        if (i < 0 || i >= h.length) {
          // Pushed off the end: it falls.
          puff(INSET + (dir > 0 ? h.length * COL : 0), 4, 2, 0.6)
          continue
        }
        h[i] = h[i]! + (ahead * (10 - k)) / 55
      }
      carry += removed * 0.25 * COL
      if (Math.random() < 0.5) puff(p.x + dir * 8, Math.max(2, p.y), 1, 0.5)
      if (carry >= 110) {
        const r = Math.max(MIN_R, Math.sqrt(carry / Math.PI))
        carry = 0
        held = spawn(p.x + dir * (r + 4), r)
        mode = 'ball'
      }
    }

    const moveHeld = (b: Ball, p: { x: number; y: number }) => {
      const nx = b.x + (p.x - b.x) * 0.6
      const s = surface(nx)
      if (s !== null && p.y < s + b.r + 14) {
        // Rolling on the snow: it turns and picks snow up as it goes.
        const dx = nx - b.x
        b.rot += dx / b.r
        let gained = 0
        const lo = Math.max(0, Math.floor(colOf(nx - b.r * 0.7)))
        const hi = Math.min(h.length - 1, Math.ceil(colOf(nx + b.r * 0.7)))
        for (let i = lo; i <= hi; i++) {
          const take = Math.min(Math.max(0, h[i]! - 0.7), Math.abs(dx) * 0.06)
          h[i] = h[i]! - take
          gained += take * COL
        }
        if (b.r < MAX_R) b.r = Math.min(MAX_R, Math.sqrt(b.r * b.r + gained / Math.PI))
        b.x = nx
        b.y = (surface(nx) ?? 0) + b.r * 0.9
      } else {
        b.x = nx
        b.y += (p.y - b.y) * 0.6
      }
    }

    const down = (cx: number, cy: number): boolean => {
      rect = box.getBoundingClientRect()
      const p = toBox(cx, cy)
      const b = ballAt(p)
      pressed = b
      if (b) grab(b)
      else if (onSnow(p)) mode = 'plow'
      else return false
      last = { x: p.x, y: p.y, t: performance.now() }
      press = { ...last }
      vel = { x: 0, y: 0 }
      carry = 0
      setCursor('grabbing')
      return true
    }
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return
      // Buttons, links and fields under the snow keep working (the decoration's close button, the box itself).
      if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select, label, [role="button"]')) return
      if (down(e.clientX, e.clientY)) e.preventDefault()
    }
    const onTouchStart = (e: TouchEvent) => {
      // Stop the page from scrolling while snow is being pushed.
      const t = e.touches[0]
      if (!t) return
      if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select, label, [role="button"]')) return
      const p = toBox(t.clientX, t.clientY)
      if (ballAt(p) || onSnow(p)) e.preventDefault()
    }
    const onPointerMove = (e: PointerEvent) => {
      const p = toBox(e.clientX, e.clientY)
      if (mode === 'none') {
        const over = !!ballAt(p) || onSnow(p)
        if (over && !cursorSet) setCursor('grab')
        else if (!over && cursorSet) setCursor('')
        return
      }
      const now = performance.now()
      const dt = Math.max(1, now - last.t) / 1000
      vel = { x: vel.x * 0.5 + ((p.x - last.x) / dt) * 0.5, y: vel.y * 0.5 + ((p.y - last.y) / dt) * 0.5 }
      if (mode === 'plow') plow(p)
      if (mode === 'ball' && held) moveHeld(held, p)
      last = { x: p.x, y: p.y, t: now }
    }
    /** A ball tapped (not dragged) crumbles back into snow where it is; anything on top of it falls. */
    const crumble = (b: Ball) => {
      const area = Math.PI * b.r * b.r
      const lo = Math.max(0, Math.floor(colOf(b.x - b.r * 1.4)))
      const hi = Math.min(h.length - 1, Math.ceil(colOf(b.x + b.r * 1.4)))
      if (hi >= lo) {
        // A soft heap: most in the middle, less towards the sides.
        let w = 0
        for (let i = lo; i <= hi; i++) w += 1 - Math.abs(INSET + i * COL - b.x) / (b.r * 1.5)
        for (let i = lo; i <= hi; i++) h[i] = h[i]! + ((area / COL) * (1 - Math.abs(INSET + i * COL - b.x) / (b.r * 1.5))) / Math.max(1, w)
      }
      puff(b.x, b.y, Math.round(6 + b.r), 0.8)
      remove(b)
    }

    const onPointerUp = (e?: PointerEvent) => {
      const tap = !!e && performance.now() - press.t < 300 && Math.hypot(toBox(e.clientX, e.clientY).x - press.x, toBox(e.clientX, e.clientY).y - press.y) < 5
      if (held && tap) {
        // The tapped ball breaks — not the head that was picked up with it, which goes back where it was.
        const target = pressed && balls.includes(pressed) ? pressed : held
        if (held !== target) {
          const under = byId(satOn)
          if (under && under.above === null) {
            held.below = under.id
            under.above = held.id
          }
          held.mode = 'rest'
        }
        crumble(target)
        held = null
        mode = 'none'
        if (cursorSet) setCursor('')
        return
      }
      if (held) {
        const b = held
        // Let go right above another ball: it is put on top (a snowman), no aim needed.
        const base = balls.find((o) => o !== b && o.mode !== 'held' && o.above === null && b.r <= o.r * 1.35 && Math.abs(o.x - b.x) < o.r + b.r * 0.5 && b.y > o.y && b.y - o.y < o.r + b.r + 24)
        if (base) {
          b.mode = 'rest'
          b.below = base.id
          base.above = b.id
          b.vx = b.vy = 0
          puff(base.x, base.y + base.r, 4, 0.5)
        } else {
          b.mode = 'fly'
          b.vx = Math.max(-1200, Math.min(1200, vel.x))
          b.vy = Math.max(-1200, Math.min(1200, vel.y))
        }
      }
      held = null
      mode = 'none'
      if (cursorSet) setCursor('')
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: false })
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    const onCancel = () => onPointerUp()
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('resize', sizeCanvas)

    // ---------- simulation ----------
    const step = (dt: number) => {
      // Falling snow settles: faster where it is thin, never past its natural depth.
      for (let k = 0; k < h.length / 6; k++) {
        const i = Math.floor(Math.random() * h.length)
        // Steady, about 0.12 px a second, slowing only near the top: a dusting at first, a thick layer after
        // a few minutes, deeper still the longer the page stays open.
        if (h[i]! < CAP) h[i] = h[i]! + dt * 0.22 * Math.sqrt(1 - h[i]! / CAP) * 6
      }
      // Steep snow slides; the ends thin out and spill.
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < h.length - 1; i++) {
          const d = h[i]! - h[i + 1]!
          if (Math.abs(d) > SLOPE) {
            const m = (Math.abs(d) - SLOPE) * 0.4 * Math.sign(d)
            h[i] = h[i]! - m
            h[i + 1] = h[i + 1]! + m
          }
        }
        for (let i = 0; i < h.length; i++) {
          const c = edgeCap(i)
          if (h[i]! > c) {
            if (Math.random() < 0.02) puff(INSET + i * COL, h[i]!, 1, 0.4)
            h[i] = c
          }
        }
      }

      const floorY = -(window.innerHeight - rect.top) // the bottom of the window, in box coordinates
      for (const b of [...balls]) {
        if (b.mode === 'held') continue
        if (b.mode === 'rest') {
          const lower = byId(b.below)
          if (lower) {
            b.x = lower.x
            b.y = lower.y + lower.r * 0.78 + b.r * 0.78
            continue
          }
          const s = surface(b.x)
          if (s === null) {
            b.mode = 'fly'
            continue
          }
          // A pushed ball rolls a little, then stops.
          if (Math.abs(b.vx) > 5) {
            b.x += b.vx * dt
            b.rot += (b.vx * dt) / b.r
            b.vx *= Math.pow(0.02, dt)
          }
          b.y += (s + b.r * 0.9 - b.y) * Math.min(1, dt * 12)
          continue
        }
        // Flying or falling.
        b.vy -= GRAVITY * dt
        b.x += b.vx * dt
        b.y += b.vy * dt
        b.rot += (b.vx * dt) / b.r
        // Dropped onto a ball at least about its size: a snowman.
        const base = balls.find((o) => o !== b && o.mode === 'rest' && o.above === null && b.vy <= 0 && b.r <= o.r * 1.35 && Math.abs(o.x - b.x) < o.r * 0.8 && b.y > o.y && b.y - o.y < o.r + b.r * 0.9)
        if (base) {
          b.mode = 'rest'
          b.below = base.id
          base.above = b.id
          b.vx = b.vy = 0
          puff(b.x, b.y - b.r, 4, 0.5)
          continue
        }
        const s = surface(b.x)
        if (s !== null && b.vy <= 0 && b.y - b.r * 0.9 <= s && b.y > s - b.r) {
          if (b.vy < -1500 && b.r < 7) {
            // A small ball thrown hard bursts and adds to the snow.
            puff(b.x, s + 2, 10)
            const i = Math.round(colOf(b.x))
            if (i >= 0 && i < h.length) h[i] = h[i]! + (Math.PI * b.r * b.r) / COL / 3
            remove(b)
            continue
          }
          if (b.vy < -400) puff(b.x, s + 1, 5, 0.6)
          b.mode = 'rest'
          b.vy = 0
          b.vx *= 0.35
          continue
        }
        if (b.y - b.r <= floorY || b.x < -rect.left - 60 || b.x > window.innerWidth - rect.left + 60) {
          // Off the box and down the page: it bursts on the ground.
          puff(b.x, floorY + 4, 14, 1.2)
          remove(b)
        }
      }

      for (const p of [...puffs]) {
        p.vy -= GRAVITY * 0.6 * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.life -= dt
        if (p.life <= 0) puffs.splice(puffs.indexOf(p), 1)
      }
    }

    // ---------- drawing ----------
    const draw = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
      const dark = document.documentElement.classList.contains('dark')
      const X = (x: number) => rect.left + x
      const Y = (y: number) => rect.top - y
      const edge = dark ? 'rgba(255,255,255,0.08)' : 'rgba(110,140,170,0.45)'

      // The snow along the top of the box: its top, then the rim hanging over the front of the box.
      ctx.save()
      ctx.shadowColor = dark ? 'rgba(0,0,0,0.4)' : 'rgba(70,100,130,0.28)'
      ctx.shadowBlur = 4
      ctx.shadowOffsetY = 1.5
      ctx.beginPath()
      const end = h.length - 1
      let px = X(INSET)
      let py = Y(Math.max(0.5, h[0]!))
      ctx.moveTo(px, Y(-drapeAt(0)))
      ctx.lineTo(px, py)
      for (let i = 1; i <= end; i++) {
        const nx = X(INSET + i * COL)
        const ny = Y(Math.max(0.5, h[i]!))
        ctx.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2)
        px = nx
        py = ny
      }
      ctx.lineTo(px, py)
      let qy = Y(-drapeAt(end))
      ctx.lineTo(px, qy)
      for (let i = end - 1; i >= 0; i--) {
        const nx = X(INSET + i * COL)
        const ny = Y(-drapeAt(i))
        ctx.quadraticCurveTo(px, qy, (px + nx) / 2, (qy + ny) / 2)
        px = nx
        qy = ny
      }
      ctx.closePath()
      const g = ctx.createLinearGradient(0, Y(CAP), 0, Y(-DRAPE))
      g.addColorStop(0, '#ffffff')
      g.addColorStop(0.7, dark ? '#eef1f4' : '#f3f6fa')
      g.addColorStop(1, dark ? '#d6dce3' : '#dfe7ef')
      ctx.fillStyle = g
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle = edge
      ctx.lineWidth = 0.8
      ctx.stroke()

      // Balls, lowest first, then the snowman's face, arms and scarf on top.
      for (const b of [...balls].sort((a, c) => a.y - c.y)) {
        const cx = X(b.x)
        const cy = Y(b.y)
        const rg = ctx.createRadialGradient(cx - b.r * 0.35, cy - b.r * 0.4, b.r * 0.1, cx, cy, b.r)
        rg.addColorStop(0, '#ffffff')
        rg.addColorStop(1, dark ? '#d5dde6' : '#dbe5ef')
        ctx.beginPath()
        ctx.arc(cx, cy, b.r, 0, Math.PI * 2)
        ctx.fillStyle = rg
        ctx.fill()
        ctx.strokeStyle = edge
        ctx.lineWidth = 0.8
        ctx.stroke()
        // Faint marks that turn as it rolls.
        if (b.below === null && b.above === null) {
          ctx.strokeStyle = 'rgba(120,145,170,0.35)'
          ctx.lineWidth = 0.7
          for (const a of [b.rot, b.rot + 2.4]) {
            ctx.beginPath()
            ctx.arc(cx, cy, b.r * 0.6, a, a + 0.6)
            ctx.stroke()
          }
        }
      }
      for (const b of balls) {
        if (b.below === null || b.above !== null) continue
        const body = byId(b.below)
        if (!body) continue
        const cx = X(b.x)
        const cy = Y(b.y)
        const r = b.r
        // Stick arms on the ball below the head.
        const bx = X(body.x)
        const by = Y(body.y)
        ctx.strokeStyle = '#6b4a2f'
        ctx.lineCap = 'round'
        ctx.lineWidth = Math.max(1, body.r * 0.08)
        for (const s of [-1, 1]) {
          const sx = bx + s * body.r * 0.8
          const sy = by - body.r * 0.15
          const ex = bx + s * body.r * 1.65
          const ey = by - body.r * 0.75
          ctx.beginPath()
          ctx.moveTo(sx, sy)
          ctx.lineTo(ex, ey)
          ctx.moveTo(sx + (ex - sx) * 0.65, sy + (ey - sy) * 0.65)
          ctx.lineTo(sx + (ex - sx) * 0.65 + s * body.r * 0.25, sy + (ey - sy) * 0.65 - body.r * 0.05)
          ctx.stroke()
        }
        // A sage scarf where head meets body.
        ctx.fillStyle = '#7f9a7a'
        ctx.beginPath()
        ctx.ellipse(cx, cy + r * 0.8, r * 0.85, Math.max(1.5, r * 0.22), 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(cx + r * 0.35, cy + r * 0.85)
        ctx.lineTo(cx + r * 0.6, cy + r * 1.6)
        ctx.lineTo(cx + r * 0.2, cy + r * 1.5)
        ctx.closePath()
        ctx.fill()
        // Coal eyes and a carrot nose.
        ctx.fillStyle = '#2b2b2b'
        for (const s of [-1, 1]) {
          ctx.beginPath()
          ctx.arc(cx + s * r * 0.3, cy - r * 0.18, Math.max(0.9, r * 0.09), 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = '#ee8a3a'
        ctx.beginPath()
        ctx.moveTo(cx, cy + r * 0.02)
        ctx.lineTo(cx + r * 0.55, cy + r * 0.14)
        ctx.lineTo(cx, cy + r * 0.24)
        ctx.closePath()
        ctx.fill()
      }

      ctx.fillStyle = 'rgba(255,255,255,0.9)'
      for (const p of puffs) {
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2))
        ctx.beginPath()
        ctx.arc(X(p.x), Y(p.y), p.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    // For checking in development: where the balls are, in page coordinates.
    if (import.meta.env.DEV)
      (window as unknown as { __snowPlay?: unknown }).__snowPlay = {
        balls: () => balls.map((b) => ({ x: Math.round(rect.left + b.x), y: Math.round(rect.top - b.y), r: Math.round(b.r), mode: b.mode, below: b.below, above: b.above })),
        /** Skip the wait: snow this deep everywhere. */
        fill: (depth: number) => h.fill(depth),
      }

    // When nothing moves, redraw a few times a second only (the snow still deepens slowly).
    let raf = 0
    let prev = performance.now()
    let idleFrames = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const busy = mode !== 'none' || puffs.length > 0 || balls.some((b) => b.mode === 'fly' || Math.abs(b.vx) > 5)
      if (!busy && ++idleFrames % 8 !== 0) return
      const dt = Math.min(busy ? 0.05 : 0.25, (now - prev) / 1000)
      prev = now
      const r = box.getBoundingClientRect()
      if (r.width !== rect.width) {
        rect = r
        fit()
      }
      rect = r
      step(dt)
      draw()
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('touchstart', onTouchStart, { capture: true } as EventListenerOptions)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('resize', sizeCanvas)
      if (cursorSet) document.body.style.cursor = ''
    }
  }, [])

  return (
    <>
      <span ref={anchor} hidden />
      {createPortal(<canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-20" aria-hidden />, document.body)}
    </>
  )
}
