import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/**
 * Snow lying on top of the AI input box, to play with in winter:
 * - it slowly gets deeper while the page is open;
 * - drag along it to sweep it — it piles up in front of the pointer and spills off the ends;
 * - keep pushing and the snow rolls into a ball that grows as it rolls over more snow;
 * - or press and hold on the snow to scoop a small ball where you are;
 * - drop a ball onto another to build a snowman (coal eyes, carrot nose, stick arms, a sage scarf);
 * - the snowman says hello, watches the pointer, looks down while you type, waves when you send, looks up
 *   while the AI thinks and hops when it answers; tap it and it wobbles and blinks; hit it with a snowball and
 *   it wobbles — or its head comes off;
 * - throw a ball off the box and it falls down the page and bursts; press a ball into the box and it crumbles.
 * Drawn on one canvas that follows the box; pointer events are only taken where there is snow or a ball,
 * so the box and the page around it work as usual.
 */

const COL = 1 // px per snow column (fine, so the surface is smooth)
const INSET = -4 // the snow reaches a little past both ends of the box
const START = 4 // depth when the page opens (px)
const CAP = 42 // how deep falling snow gets on its own (it keeps piling up while the page is open)
const DRAPE = 10 // how far deep snow hangs down over the front of the box (kept clear of the text)
const SLOPE = 0.5 // steepest step between two columns (px per px) before snow slides
const MAX_R = 24
const MIN_R = 4
const GRAVITY = 1500 // px/s²
const MAX_BALLS = 8

type Ball = { id: number; x: number; y: number; r: number; vx: number; vy: number; rot: number; mode: 'rest' | 'held' | 'fly'; below: number | null; above: number | null; born: number }
type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number }
/** What a snowman is doing: times (ms) when each little movement started, and a word to say. */
type Mood = { wobble?: number; wobbleAmp?: number; hop?: number; wave?: number; blinkUntil?: number; nextBlink?: number; bubble?: { text: string; at: number }; lastNear?: number }

const CUE = 'travel-atlas:assistant'
/** Tell the snowmen what the AI chat is doing: "sent" (wave), "replied" (hop), "done" (stop looking up). */
export function snowmanCue(state: 'sent' | 'replied' | 'done') {
  window.dispatchEvent(new CustomEvent(CUE, { detail: state }))
}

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
    let sm = new Float32Array(0)
    let tmp = new Float32Array(0)
    /** Moving average over ±r columns (ends: the average of what is there). */
    const boxBlur = (src: Float32Array, dst: Float32Array, r: number) => {
      const n = src.length
      let sum = 0
      let count = 0
      for (let i = 0; i < Math.min(n, r); i++) {
        sum += src[i]!
        count++
      }
      for (let i = 0; i < n; i++) {
        if (i + r < n) {
          sum += src[i + r]!
          count++
        }
        if (i - r - 1 >= 0) {
          sum -= src[i - r - 1]!
          count--
        }
        dst[i] = sum / count
      }
    }
    const waveAt = (i: number) => {
      if (wave.length !== h.length) {
        wave = new Float32Array(h.length)
        const a = Math.random() * 6
        for (let k = 0; k < h.length; k++) wave[k] = 0.7 + 0.18 * Math.sin(k * COL * 0.045 + a) + 0.12 * Math.sin(k * COL * 0.115 + a * 2)
      }
      return wave[i]!
    }
    /** How far the snow hangs down over the box at column i: more where it lies deep, none where swept. */
    const drapeAt = (i: number) => Math.max(0, Math.min(DRAPE, ((sm.length === h.length ? sm[i]! : h[i]!) - 2) * 0.3)) * waveAt(i)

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

    // ---------- snowmen ----------
    const moods = new Map<number, Mood>()
    const mood = (b: Ball): Mood => {
      let m = moods.get(b.id)
      if (!m) {
        m = { nextBlink: performance.now() + 2000 + Math.random() * 3000 }
        moods.set(b.id, m)
      }
      return m
    }
    const rootOf = (b: Ball): Ball => {
      let r = b
      for (let k = 0; k < 4 && r.below !== null; k++) r = byId(r.below) ?? r
      return r
    }
    const heads = () => balls.filter((b) => b.below !== null && b.above === null && b.mode !== 'held')
    const zh = () => (document.documentElement.lang || 'zh').startsWith('zh')
    const keepDrawing = (ms: number) => (busyUntil = Math.max(busyUntil, performance.now() + ms))
    const say = (head: Ball, zhText: string, enText: string) => {
      mood(head).bubble = { text: zh() ? zhText : enText, at: performance.now() }
      keepDrawing(1900)
    }
    const waveArm = (head: Ball) => {
      mood(head).wave = performance.now()
      keepDrawing(1500)
    }
    const wobble = (b: Ball, amp = 0.16) => {
      const m = mood(rootOf(b))
      m.wobble = performance.now()
      m.wobbleAmp = amp
      keepDrawing(1300)
    }
    const blink = (head: Ball) => {
      mood(head).blinkUntil = performance.now() + 170
      keepDrawing(200)
    }
    /** A snowman was just finished: it says hello. */
    const built = (head: Ball) => {
      waveArm(head)
      say(head, '你好！', 'Hi!')
      mood(head).lastNear = performance.now()
    }
    // Where it looks: the pointer; down into the box while you type; up while the AI thinks.
    let ptr = { x: 0, y: 0, at: 0 }
    let typingUntil = 0
    let thinking = false
    const onInput = () => {
      typingUntil = performance.now() + 1500
      keepDrawing(1600)
    }
    const onCue = (e: Event) => {
      const state = (e as CustomEvent<string>).detail
      if (state === 'sent') {
        thinking = true
        for (const hd of heads()) waveArm(hd)
      } else if (state === 'replied') {
        thinking = false
        const now = performance.now()
        for (const hd of heads()) {
          mood(rootOf(hd)).hop = now
          blink(hd)
        }
        keepDrawing(600)
      } else thinking = false
      keepDrawing(300)
    }
    box.addEventListener('input', onInput)
    window.addEventListener(CUE, onCue)

    // ---------- pointer ----------
    let mode: 'none' | 'plow' | 'ball' = 'none'
    let held: Ball | null = null
    let last = { x: 0, y: 0, t: 0 }
    // Where and when the press started, to tell a tap from a drag.
    let press = { x: 0, y: 0, t: 0 }
    let vel = { x: 0, y: 0 }
    let carry = 0
    let cursorSet = false
    // Keep drawing every frame until this time (after a stroke, while the snow settles).
    let busyUntil = 0
    let holdTimer = 0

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

    const BRUSH = 12 // px: half the width of the sweep
    // Fresh snow needed for a ball: more where the snow is deep, so a ball rolls up after about the same
    // stroke (roughly 100 px) whether the snow is thin or thick.
    let ballNeed = 110
    // What the last step laid ahead: picked up again by the next step, so it is not fresh snow.
    let laidAhead = 0
    /**
     * One small step of sweeping, from `from` to `to` (a few px at most). The brush is soft: strongest in
     * the middle, nothing at its edge; a quick stroke takes more than a slow one. What it takes is laid
     * down as a smooth mound just ahead of it, so the next step picks it up again — a bow wave of snow that
     * travels with the pointer, grows, and spills off the ends.
     */
    const plowStep = (from: { x: number; y: number }, to: { x: number; y: number }, speed: number) => {
      const dx = to.x - from.x
      const dir = Math.sign(dx)
      // A resting ball in the way is picked up and pushed on.
      const hit = dir !== 0 ? balls.find((b) => b.mode === 'rest' && b.below === null && Math.abs(b.x - to.x) < b.r + BRUSH * 0.6 && b.y - b.r < 14) : undefined
      if (hit) {
        grab(hit)
        return
      }
      const bite = Math.min(1, 0.25 + speed / 500)
      const lo = Math.max(0, Math.floor(colOf(to.x - BRUSH)))
      const hi = Math.min(h.length - 1, Math.ceil(colOf(to.x + BRUSH)))
      let removed = 0
      for (let i = lo; i <= hi; i++) {
        if (to.y > h[i]! + 10) continue
        const d = Math.abs(INSET + i * COL - to.x) / BRUSH
        if (d >= 1) continue
        const w = (1 - d * d) ** 2
        const take = Math.max(0, h[i]! - 0.6) * w * bite
        h[i] = h[i]! - take
        removed += take
      }
      if (removed <= 0) return
      if (dir === 0) {
        // Pressed without moving sideways: the snow goes to both sides.
        for (const side of [-1, 1]) {
          const c = Math.round(colOf(to.x + side * (BRUSH + 3)))
          if (c >= 0 && c < h.length) h[c] = h[c]! + removed / 2
        }
        return
      }
      // A smooth mound just ahead of the brush (a little of it packs into what becomes a ball).
      const ahead = removed * 0.85
      const centre = to.x + dir * (BRUSH * 0.85 + 5)
      const sigma = 6
      let total = 0
      const weights: Array<[number, number]> = []
      for (let x = centre - sigma * 2.5; x <= centre + sigma * 2.5; x += COL) {
        const w = Math.exp(-(((x - centre) / sigma) ** 2) / 2)
        weights.push([Math.round(colOf(x)), w])
        total += w
      }
      for (const [i, w] of weights) {
        const add = (ahead * w) / total
        if (i < 0 || i >= h.length) {
          // Pushed off the end: it falls.
          if (Math.random() < 0.08) puff(INSET + (i < 0 ? 0 : h.length * COL), 4, 1, 0.6)
          continue
        }
        h[i] = h[i]! + add
      }
      // Only snow the brush reached for the first time packs into a ball, not the wave it keeps pushing.
      carry += Math.max(0, removed - laidAhead) * 0.2 * COL
      laidAhead = ahead
      // A little spray off the crest when sweeping fast.
      if (speed > 250 && Math.random() < 0.35) puff(centre, (surface(centre) ?? 2) + 1, 1, 0.45 + speed / 2000)
      if (carry >= ballNeed) {
        const r = Math.max(MIN_R, Math.sqrt(carry / Math.PI))
        carry = 0
        held = spawn(to.x + dir * (r + BRUSH * 0.6), r)
        mode = 'ball'
      }
    }
    /** Sweep along the whole move in small steps, so a quick stroke leaves no gaps. */
    const plow = (p: { x: number; y: number }, speed: number) => {
      const dist = Math.hypot(p.x - last.x, p.y - last.y)
      const n = Math.max(1, Math.ceil(dist / 3))
      let prev = { x: last.x, y: last.y }
      for (let k = 1; k <= n && mode === 'plow'; k++) {
        const q = { x: last.x + ((p.x - last.x) * k) / n, y: last.y + ((p.y - last.y) * k) / n }
        plowStep(prev, q, speed)
        prev = q
      }
      if (mode === 'ball' && held) moveHeld(held, p)
    }

    const moveHeld = (b: Ball, p: { x: number; y: number }) => {
      const nx = b.x + (p.x - b.x) * 0.6
      const s = surface(nx)
      if (s !== null && p.y < s + b.r + 6) {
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
      else if (onSnow(p)) {
        mode = 'plow'
        let depth = 0
        for (let i = 0; i < h.length; i++) depth += h[i]!
        depth /= Math.max(1, h.length)
        ballNeed = Math.max(60, 16 * depth)
        // Press and hold without moving: scoop a small ball right here.
        clearTimeout(holdTimer)
        holdTimer = window.setTimeout(() => {
          if (mode !== 'plow' || Math.hypot(last.x - press.x, last.y - press.y) > 5) return
          let area = 0
          const lo = Math.max(0, Math.floor(colOf(press.x - 9)))
          const hi = Math.min(h.length - 1, Math.ceil(colOf(press.x + 9)))
          for (let i = lo; i <= hi; i++) {
            const take = Math.max(0, h[i]! - 0.7) * 0.8
            h[i] = h[i]! - take
            area += take * COL
          }
          held = spawn(press.x, Math.min(9, Math.max(5, Math.sqrt(area / Math.PI))))
          mode = 'ball'
          puff(press.x, 4, 5, 0.5)
          keepDrawing(400)
        }, 450)
      } else return false
      last = { x: p.x, y: p.y, t: performance.now() }
      press = { ...last }
      busyUntil = performance.now() + 600
      laidAhead = 0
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
      const now = performance.now()
      ptr = { x: p.x, y: p.y, at: now }
      const hs = heads()
      if (hs.length) {
        keepDrawing(250)
        // Come close after being away a while: it waves hello.
        for (const hd of hs) {
          if (Math.hypot(hd.x - p.x, hd.y - p.y) > 70) continue
          const m = mood(hd)
          if (now - (m.lastNear ?? 0) > 15000 && now - (m.bubble?.at ?? 0) > 3000) {
            waveArm(hd)
            say(hd, '嗨～', 'Hey!')
          }
          m.lastNear = now
        }
      }
      if (mode === 'none') {
        const over = !!ballAt(p) || onSnow(p)
        if (over && !cursorSet) setCursor('grab')
        else if (!over && cursorSet) setCursor('')
        return
      }
      // Every position the browser saw since the last event, not only the last one: smoother strokes.
      const all = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      for (const ev of all.length ? all : [e]) {
        const q = toBox(ev.clientX, ev.clientY)
        const now = ev.timeStamp || performance.now()
        const dt = Math.max(1, now - last.t) / 1000
        vel = { x: vel.x * 0.6 + ((q.x - last.x) / dt) * 0.4, y: vel.y * 0.6 + ((q.y - last.y) / dt) * 0.4 }
        if (mode === 'plow') plow(q, Math.abs(vel.x))
        else if (mode === 'ball' && held) moveHeld(held, q)
        last = { x: q.x, y: q.y, t: now }
      }
      busyUntil = performance.now() + 600
    }
    /** A ball pressed into the box crumbles back into snow where it is; anything on top of it falls. */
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
      clearTimeout(holdTimer)
      if (held && tap) {
        // A tap: the ball (or snowman) wobbles and blinks; the head picked up with it goes back where it was.
        const target = pressed && balls.includes(pressed) ? pressed : held
        if (held !== target) {
          const under = byId(satOn)
          if (under && under.above === null) {
            held.below = under.id
            under.above = held.id
          }
          held.mode = 'rest'
        }
        if (target === held && satOn !== null && byId(satOn)?.above === null) {
          const under = byId(satOn)!
          held.below = under.id
          under.above = held.id
        }
        held.mode = 'rest'
        wobble(target)
        const hd = top(rootOf(target))
        if (hd.below !== null) blink(hd)
        held = null
        mode = 'none'
        if (cursorSet) setCursor('')
        return
      }
      if (held && last.y < -4) {
        // Pressed down into the box: it crumbles.
        crumble(held)
        held = null
        mode = 'none'
        if (cursorSet) setCursor('')
        return
      }
      if (held) {
        const b = held
        // Let go right above another ball: it is put on top (a snowman), no aim needed.
        // Whatever their sizes: the bigger one goes underneath.
        const base = balls.find((o) => o !== b && o.mode !== 'held' && o.above === null && Math.abs(o.x - b.x) < o.r + b.r * 0.5 && b.y > o.y && b.y - o.y < o.r + b.r + 24)
        if (base && (b.r <= base.r * 1.1 || base.below !== null)) {
          b.mode = 'rest'
          b.below = base.id
          base.above = b.id
          b.vx = b.vy = 0
          puff(base.x, base.y + base.r, 4, 0.5)
          built(b)
        } else if (base) {
          // The one let go is bigger: it goes down where the other was, the other sits on top.
          b.mode = 'rest'
          b.vx = b.vy = 0
          b.x = base.x
          b.y = (surface(base.x) ?? 0) + b.r * 0.9
          base.mode = 'rest'
          base.below = b.id
          b.above = base.id
          puff(b.x, b.y + b.r, 5, 0.5)
          built(base)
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
      let slid = 0
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 0; i < h.length - 1; i++) {
          const d = h[i]! - h[i + 1]!
          if (Math.abs(d) > SLOPE) {
            const m = (Math.abs(d) - SLOPE) * 0.45 * Math.sign(d)
            slid += Math.abs(m)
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

      // Snow is soft: the top of a pile slumps outwards, so piles end up rounded, not pointed. Only where the
      // surface bends downwards (a top) does snow move, so flat snow and hollows stay as they are.
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 1; i < h.length - 1; i++) {
          const bend = h[i - 1]! + h[i + 1]! - 2 * h[i]!
          if (bend < -0.05) {
            const m = -bend * 0.12
            h[i] = h[i]! - m
            h[i - 1] = h[i - 1]! + m / 2
            h[i + 1] = h[i + 1]! + m / 2
            slid += m
          }
        }
      }
      // Snow still sliding: keep the full frame rate so it settles smoothly.
      if (slid > 0.2) busyUntil = Math.max(busyUntil, performance.now() + 100)
      const floorY = -(window.innerHeight - rect.top) // the bottom of the window, in box coordinates
      balls: for (const b of [...balls]) {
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
          // A pushed ball rolls a little, then stops — bumping into a snowman makes it wobble.
          if (Math.abs(b.vx) > 150) {
            const bump = balls.find((o) => o !== b && (o.below !== null || o.above !== null) && Math.hypot(o.x - b.x, o.y - b.y) < o.r + b.r)
            if (bump) {
              wobble(bump, 0.14)
              b.vx = -b.vx * 0.2
            }
          }
          if (Math.abs(b.vx) > 5) {
            b.x += b.vx * dt
            b.rot += (b.vx * dt) / b.r
            b.vx *= Math.pow(0.02, dt)
          }
          b.y += (s + b.r * 0.9 - b.y) * Math.min(1, dt * 12)
          continue
        }
        // Flying or falling, in small steps so a fast ball cannot pass through a snowman between frames.
        const steps = Math.min(8, Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy) * dt) / Math.max(3, b.r * 0.5))))
        const sub = dt / steps
        for (let k = 0; k < steps; k++) {
          b.vy -= GRAVITY * sub
          b.x += b.vx * sub
          b.y += b.vy * sub
          b.rot += (b.vx * sub) / b.r
          // Thrown at a snowman: the head comes off, or the snowman wobbles and complains.
          if (Math.hypot(b.vx, b.vy) > 350) {
            // The part it is closest to: a ball at head height knocks the head off.
            const target = balls
              .filter((o) => o !== b && o.mode === 'rest' && (o.below !== null || o.above !== null) && Math.hypot(o.x - b.x, o.y - b.y) < o.r + b.r * 0.8)
              .sort((p1, p2) => Math.hypot(p1.x - b.x, p1.y - b.y) - p1.r - (Math.hypot(p2.x - b.x, p2.y - b.y) - p2.r))[0]
            if (target) {
              if (target.above === null && target.below !== null) {
                const body = byId(target.below)
                detach(target)
                target.mode = 'fly'
                target.vx = b.vx * 0.5 + Math.sign(b.vx || 1) * 80
                target.vy = 260
                if (body) wobble(body, 0.22)
              } else {
                wobble(target, 0.24)
                const hd = top(rootOf(target))
                if (hd.below !== null) {
                  blink(hd)
                  say(hd, '哎呀！', 'Oof!')
                }
              }
              puff(b.x, b.y, 8, 0.8)
              remove(b)
              continue balls
            }
          }
          // Dropped onto a ball at least about its size: a snowman.
          const base = balls.find((o) => o !== b && o.mode === 'rest' && o.above === null && b.vy <= 0 && b.r <= o.r * 1.35 && Math.abs(o.x - b.x) < o.r * 0.8 && b.y > o.y && b.y - o.y < o.r + b.r * 0.9)
          if (base) {
            b.mode = 'rest'
            b.below = base.id
            base.above = b.id
            b.vx = b.vy = 0
            puff(b.x, b.y - b.r, 4, 0.5)
            built(b)
            continue balls
          }
          const s = surface(b.x)
          if (s !== null && b.vy <= 0 && b.y - b.r * 0.9 <= s && b.y > s - b.r) {
            if (b.vy < -1500 && b.r < 7) {
              // A small ball thrown hard bursts and adds to the snow.
              puff(b.x, s + 2, 10)
              const i = Math.round(colOf(b.x))
              if (i >= 0 && i < h.length) h[i] = h[i]! + (Math.PI * b.r * b.r) / COL / 3
              remove(b)
              continue balls
            }
            if (b.vy < -400) puff(b.x, s + 1, 5, 0.6)
            b.mode = 'rest'
            b.vy = 0
            b.vx *= 0.35
            continue balls
          }
          if (b.y - b.r <= floorY || b.x < -rect.left - 60 || b.x > window.innerWidth - rect.left + 60) {
            // Off the box and down the page: it bursts on the ground.
            puff(b.x, floorY + 4, 14, 1.2)
            remove(b)
            continue balls
          }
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
      // Drawn from a softened copy of the heights, so the outline is a smooth curve, not steps.
      if (sm.length !== h.length) {
        sm = new Float32Array(h.length)
        tmp = new Float32Array(h.length)
      }
      // Two box blurs of 6 px make a soft, round outline (close to a Gaussian); the snow itself is unchanged.
      boxBlur(h, tmp, 6)
      boxBlur(tmp, sm, 6)
      ctx.beginPath()
      const end = h.length - 1
      let px = X(INSET)
      let py = Y(Math.max(0.5, sm[0]!))
      ctx.moveTo(px, Y(-drapeAt(0)))
      ctx.lineTo(px, py)
      for (let i = 1; i <= end; i++) {
        px = X(INSET + i * COL)
        py = Y(Math.max(0.5, sm[i]!))
        ctx.lineTo(px, py)
      }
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
      // A soft highlight just under the top of the snow, where the light catches it.
      ctx.save()
      ctx.beginPath()
      for (let i = 0; i <= end; i++) {
        const x = X(INSET + i * COL)
        const y = Y(Math.max(0.5, sm[i]!)) + 1.2
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.restore()

      // Each stack (a lone ball, or a snowman) is drawn bottom to top, wobbling or hopping as one.
      const now = performance.now()
      const drawBall = (b: Ball, lone: boolean) => {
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
        if (lone) {
          ctx.strokeStyle = 'rgba(120,145,170,0.35)'
          ctx.lineWidth = 0.7
          for (const a of [b.rot, b.rot + 2.4]) {
            ctx.beginPath()
            ctx.arc(cx, cy, b.r * 0.6, a, a + 0.6)
            ctx.stroke()
          }
        }
      }
      const drawFeatures = (head: Ball, body: Ball) => {
        const m = mood(head)
        const cx = X(head.x)
        const cy = Y(head.y)
        const r = head.r
        // Stick arms on the ball below the head; the right one waves when it says hello.
        const bx = X(body.x)
        const by = Y(body.y)
        ctx.strokeStyle = '#6b4a2f'
        ctx.lineCap = 'round'
        ctx.lineWidth = Math.max(1, body.r * 0.08)
        const waving = m.wave !== undefined && now - m.wave < 1400 ? now - m.wave : null
        for (const sd of [-1, 1]) {
          const sx = bx + sd * body.r * 0.8
          const sy = by - body.r * 0.15
          let vx = sd * body.r * 0.85
          let vy = -body.r * 0.6
          if (sd === 1 && waving !== null) {
            const a = -(0.55 + 0.4 * Math.sin(waving * 0.02))
            ;[vx, vy] = [vx * Math.cos(a) - vy * Math.sin(a), vx * Math.sin(a) + vy * Math.cos(a)]
          }
          const ex = sx + vx
          const ey = sy + vy
          ctx.beginPath()
          ctx.moveTo(sx, sy)
          ctx.lineTo(ex, ey)
          // A small twig off each arm.
          const tx = sx + vx * 0.65
          const ty = sy + vy * 0.65
          ctx.moveTo(tx, ty)
          ctx.lineTo(tx + vx * 0.25 - vy * 0.15 * sd, ty + vy * 0.25 - body.r * 0.12)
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
        // Coal eyes looking at the pointer, down at the box while you type, up while the AI thinks; a blink now and then.
        if (now > (m.nextBlink ?? 0)) {
          m.blinkUntil = now + 160
          m.nextBlink = now + 2500 + Math.random() * 4000
        }
        let tx = ptr.x
        let ty = ptr.y
        if (thinking) {
          tx = head.x + 20
          ty = head.y + 300
        } else if (now < typingUntil) {
          tx = Math.min(rect.width - 40, Math.max(40, head.x))
          ty = -40
        } else if (now - ptr.at > 8000) {
          tx = head.x
          ty = head.y
        }
        const dx = tx - head.x
        const dy = ty - head.y
        const dist = Math.hypot(dx, dy)
        const look = dist > 1 ? Math.min(1, dist / 40) * r * 0.08 : 0
        const ox = dist > 1 ? (dx / dist) * look : 0
        const oy = dist > 1 ? -(dy / dist) * look : 0
        const er = Math.max(0.9, r * 0.09)
        ctx.fillStyle = '#2b2b2b'
        ctx.strokeStyle = '#2b2b2b'
        for (const sd of [-1, 1]) {
          const ex = cx + sd * r * 0.3 + ox
          const ey = cy - r * 0.18 + oy
          if (now < (m.blinkUntil ?? 0)) {
            ctx.lineWidth = Math.max(0.8, er * 0.7)
            ctx.beginPath()
            ctx.moveTo(ex - er, ey)
            ctx.lineTo(ex + er, ey)
            ctx.stroke()
          } else {
            ctx.beginPath()
            ctx.arc(ex, ey, er, 0, Math.PI * 2)
            ctx.fill()
          }
        }
        // The carrot points the way it looks.
        const side = ox < -0.2 ? -1 : 1
        ctx.fillStyle = '#ee8a3a'
        ctx.beginPath()
        ctx.moveTo(cx + ox * 0.6, cy + r * 0.02 + oy * 0.6)
        ctx.lineTo(cx + side * r * 0.55 + ox, cy + r * 0.14 + oy)
        ctx.lineTo(cx + ox * 0.6, cy + r * 0.24 + oy * 0.6)
        ctx.closePath()
        ctx.fill()
      }
      const drawBubble = (head: Ball) => {
        const m = mood(head)
        if (!m.bubble) return
        const t = now - m.bubble.at
        if (t > 1800) {
          m.bubble = undefined
          return
        }
        ctx.save()
        ctx.globalAlpha = Math.min(1, t / 150, (1800 - t) / 300)
        ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif'
        const w = ctx.measureText(m.bubble.text).width + 12
        const bx = X(head.x) - w / 2
        const byTop = Y(head.y) - head.r - 26 - Math.min(4, t / 40)
        ctx.beginPath()
        ctx.roundRect(bx, byTop, w, 18, 9)
        ctx.moveTo(X(head.x) - 4, byTop + 18)
        ctx.lineTo(X(head.x), byTop + 23)
        ctx.lineTo(X(head.x) + 4, byTop + 18)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.strokeStyle = edge
        ctx.lineWidth = 0.8
        ctx.stroke()
        ctx.fillStyle = '#2b3a33'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(m.bubble.text, X(head.x), byTop + 9.5)
        ctx.restore()
      }
      for (const root of balls.filter((b) => b.below === null).sort((a, c) => a.y - c.y)) {
        const stack: Ball[] = [root]
        for (let k = 0; k < 4; k++) {
          const up = byId(stack[stack.length - 1]!.above)
          if (!up) break
          stack.push(up)
        }
        const m = moods.get(root.id)
        ctx.save()
        // Wobble about the bottom of the stack; hop straight up.
        const wt = m?.wobble !== undefined ? now - m.wobble : Infinity
        if (wt < 1200) {
          const ang = (m!.wobbleAmp ?? 0.16) * Math.sin(wt * 0.016) * Math.exp(-wt / 350)
          const px = X(root.x)
          const py = Y(root.y - root.r)
          ctx.translate(px, py)
          ctx.rotate(ang)
          ctx.translate(-px, -py)
        }
        const ht = m?.hop !== undefined ? now - m.hop : Infinity
        if (ht < 450) ctx.translate(0, -8 * Math.sin((Math.PI * ht) / 450))
        for (const b of stack) drawBall(b, stack.length === 1)
        if (stack.length >= 2) drawFeatures(stack[stack.length - 1]!, stack[stack.length - 2]!)
        ctx.restore()
        if (stack.length >= 2) drawBubble(stack[stack.length - 1]!)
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
      const busy = mode !== 'none' || now < busyUntil || puffs.length > 0 || balls.some((b) => b.mode === 'fly' || Math.abs(b.vx) > 5)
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
      shareDepth()
    }
    raf = requestAnimationFrame(frame)

    // How high the snow (and anything built on it) stands above the box, for the chat above to leave room:
    // the last lines of a reply are never hidden behind the pile.
    let shared = -1
    function shareDepth() {
      let top = 0
      for (let i = 0; i < h.length; i++) if (h[i]! > top) top = h[i]!
      for (const b of balls) if (b.mode !== 'held' && b.mode !== 'fly') top = Math.max(top, b.y + b.r + 8)
      const depth = Math.min(220, Math.ceil(top))
      if (Math.abs(depth - shared) < 4) return
      shared = depth
      document.documentElement.style.setProperty('--snow-depth', `${depth}px`)
    }

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('touchstart', onTouchStart, { capture: true } as EventListenerOptions)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('resize', sizeCanvas)
      window.removeEventListener(CUE, onCue)
      box.removeEventListener('input', onInput)
      clearTimeout(holdTimer)
      if (cursorSet) document.body.style.cursor = ''
      document.documentElement.style.removeProperty('--snow-depth')
    }
  }, [])

  return (
    <>
      <span ref={anchor} hidden />
      {createPortal(<canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-20" aria-hidden />, document.body)}
    </>
  )
}
