import { useId } from 'react'
import { useTheme } from '../../lib/theme'

/**
 * A thin, realistic layer of frost on an element's edges: fine frost grain from fractal noise (thicker
 * towards the corners and the bottom, clear in the middle), a faint icy haze, a few ice-crystal ferns
 * growing in from two corners and a glint now and then. Pale blue on light pages so it shows on white.
 */
export function Frost({
  radius = 16,
  crystals = 'bottom',
  grain = 0.9,
  crystalSize = 22,
  haze = 1,
  clear = 0.5,
  className = '',
}: {
  radius?: number
  crystals?: 'bottom' | 'top' | 'all' | 'none'
  grain?: number
  /** px size of the ice ferns in the corners */
  crystalSize?: number
  /** 0–1: how much of the soft haze */
  haze?: number
  /** 0–1: how much of the middle stays clear */
  clear?: number
  className?: string
}) {
  const id = useId().replace(/:/g, '')
  const { dark } = useTheme()
  // Frost colour: white on dark (kept light: white on black reads much heavier), a cold pale blue on light pages.
  const [r, g, b] = dark ? [1, 1, 1] : [0.72, 0.84, 0.95]
  const corners = crystals === 'none' ? [] : crystals === 'all' ? ['tl', 'tr', 'bl', 'br'] : crystals === 'top' ? ['tl', 'tr'] : ['bl', 'br']
  return (
    <span className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} style={{ borderRadius: radius }} aria-hidden>
      <svg className="absolute inset-0 size-full">
        <defs>
          {/* sparse bright specks: the frost grain */}
          <filter id={`fg${id}`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency={grain} numOctaves="3" seed="7" />
            <feColorMatrix type="matrix" values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  5.5 0 0 0 -2.9`} />
          </filter>
          {/* a soft haze under it */}
          <filter id={`fh${id}`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency={grain / 6} numOctaves="2" seed="3" />
            <feColorMatrix type="matrix" values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  1.6 0 0 0 -0.55`} />
          </filter>
          {/* thick at the edges and corners (more at the bottom), clear in the middle */}
          <radialGradient id={`fm${id}`} cx="0.5" cy="0.38" r="0.72">
            <stop offset={clear} stopColor="#000" />
            <stop offset={clear + (1 - clear) * 0.64} stopColor="#888" />
            <stop offset="1" stopColor="#fff" />
          </radialGradient>
          <mask id={`fk${id}`}>
            <rect width="100%" height="100%" fill={`url(#fm${id})`} />
          </mask>
        </defs>
        <g mask={`url(#fk${id})`}>
          <rect width="100%" height="100%" filter={`url(#fh${id})`} opacity={(dark ? 0.32 : 0.7) * haze} />
          <rect width="100%" height="100%" filter={`url(#fg${id})`} opacity={dark ? 0.6 : 1} />
        </g>
      </svg>
      {corners.map((c) => (
        <Crystal key={c} size={crystalSize} corner={c as 'tl' | 'tr' | 'bl' | 'br'} color={dark ? 'rgba(255,255,255,0.55)' : 'rgba(140,175,210,0.85)'} />
      ))}
      <span className="festive-glint absolute right-[18%] bottom-[22%] size-1 rounded-full bg-white" />
      {/* the cold rim light along the edge */}
      <span className="absolute inset-0" style={{ borderRadius: radius, boxShadow: dark ? 'inset 0 0 6px rgba(220,235,255,0.2)' : 'inset 0 0 6px rgba(150,190,230,0.5)' }} />
    </span>
  )
}

/** An ice-crystal fern growing in from a corner: a stem with short side branches at 60°. */
function Crystal({ corner, color, size }: { corner: 'tl' | 'tr' | 'bl' | 'br'; color: string; size: number }) {
  const stems = [
    { a: 38, len: 15 },
    { a: 62, len: 10 },
    { a: 16, len: 8 },
  ]
  const lines: string[] = []
  for (const s of stems) {
    const rad = (s.a * Math.PI) / 180
    const dx = Math.cos(rad)
    const dy = Math.sin(rad)
    lines.push(`M2 2 L${2 + dx * s.len} ${2 + dy * s.len}`)
    for (let k = 3; k < s.len; k += 3) {
      const bx = 2 + dx * k
      const by = 2 + dy * k
      const l = (s.len - k) * 0.4
      for (const side of [-1, 1]) {
        const ra = rad + side * (Math.PI / 3)
        lines.push(`M${bx.toFixed(1)} ${by.toFixed(1)} L${(bx + Math.cos(ra) * l).toFixed(1)} ${(by + Math.sin(ra) * l).toFixed(1)}`)
      }
    }
  }
  const flip = { tl: '', tr: 'scale(-1 1) translate(-22 0)', bl: 'scale(1 -1) translate(0 -22)', br: 'scale(-1 -1) translate(-22 -22)' }[corner]
  const pos = { tl: 'left-0 top-0', tr: 'right-0 top-0', bl: 'left-0 bottom-0', br: 'right-0 bottom-0' }[corner]
  return (
    <svg className={`absolute ${pos}`} style={{ width: size, height: size }} viewBox="0 0 22 22">
      <g transform={flip} stroke={color} strokeWidth={size < 14 ? 0.9 : 0.55} strokeLinecap="round" fill="none">
        <path d={lines.join(' ')} />
      </g>
    </svg>
  )
}
