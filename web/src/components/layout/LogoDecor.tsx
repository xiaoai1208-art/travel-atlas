import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { useDecorOff } from '../../features/assistant/decorSwitch'
import { FESTIVE_KINDS, WINTER_KINDS, festivalDay, isWinter } from '../../features/assistant/festive'
import type { Festive, HatFestive } from '../../features/assistant/festive'
import { Frost } from '../../features/assistant/Frost'

/** Today's hat (only on a festival's own day) and whether it is winter ("?decor=christmas" previews them). */
function useToday(): { kind: HatFestive | null; winter: boolean } {
  return useMemo(() => {
    const now = new Date()
    try {
      const q = new URLSearchParams(window.location.search).get('decor')
      if (q && (FESTIVE_KINDS as string[]).includes(q))
        return { kind: (HAT_KINDS as string[]).includes(q) ? (q as HatFestive) : null, winter: WINTER_KINDS.includes(q as Festive) }
    } catch {
      // ignore
    }
    return { kind: festivalDay(now), winter: isWinter(now) }
  }, [])
}

/**
 * What the logo wears: a thin frost all winter, and a hat only on a festival's own day (a Santa hat on
 * Christmas Day, set at an angle on its corner; it gives a little shake when the logo is hovered).
 * Other days it is plain. Off with the festive decorations.
 */
export function LogoDecor({ preview }: { preview?: { kind: HatFestive | null; winter: boolean } }) {
  const off = useDecorOff()
  const today = useToday()
  const { kind, winter } = preview ?? today
  if (off && !preview) return null
  return (
    <>
      {winter && <Frost radius={12} crystals="bottom" crystalSize={10} grain={1.8} haze={0.45} clear={0.62} />}
      {kind && <Hat kind={kind} />}
    </>
  )
}

/** Every festival's hat or head ornament. */
export const HAT_KINDS = FESTIVE_KINDS.filter(
  (k): k is HatFestive => !['none', 'zhongyuan', 'winter', 'spring', 'autumn'].includes(k),
)

function Hat({ kind }: { kind: HatFestive }) {
  switch (kind) {
    case 'christmas':
      return <SantaHat />
    case 'spring_festival':
      return <SkullCap />
    case 'lantern':
      return <MiniLantern />
    case 'qingming':
      return <WillowWreath />
    case 'dragon_boat':
      return <BambooHat />
    case 'qixi':
      return <Magpie />
    case 'mid_autumn':
      return <RabbitEars />
    case 'chongyang':
      return <MumSprig />
    case 'dongzhi':
      return <Beanie />
    case 'nye':
    case 'new_year':
      return <PartyHat confetti={kind === 'new_year'} />
    case 'april_fools':
      return <PropellerCap />
    case 'mothers_day':
      return <CarnationPin />
    case 'fathers_day':
      return <BowTie />
    case 'midsummer':
      return <FlowerCrown />
    case 'oktoberfest':
      return <AlpineHat />
    case 'valentine':
      return <HeartBopper />
    case 'easter':
      return <EggshellHat />
    case 'halloween':
      return <WitchHat />
    case 'thanksgiving':
      return <WheatSprig />
    case 'black_friday':
      return <PriceTag />
  }
}

/** A hat sits on the top-right corner of the 36 px tile, a little tilted; it shakes when the logo is hovered. */
function HatSvg({ children, className = '', w = 26, h = 22, top = -13, right = -9, view = '0 0 26 22' }: { children: ReactNode; className?: string; w?: number; h?: number; top?: number; right?: number; view?: string }) {
  // The tile sits 10 px below the top of the window: a hat taller than the Santa hat (rabbit ears, a witch's hat) is made a
  // little smaller, its brim where it was, so its tip is never cut off by the edge of the screen.
  // (The Santa hat, at -13, stays exactly as it is.)
  const ROOM = 11
  if (-top > 13) {
    const keep = h + top + ROOM
    w = Math.round((w * keep) / h)
    h = keep
    top = -ROOM
  }
  return (
    <svg className={`logo-hat pointer-events-none absolute z-10 overflow-visible ${className}`} style={{ top, right, width: w, height: h }} viewBox={view} aria-hidden>
      {children}
    </svg>
  )
}

function SantaHat() {
  return (
    <HatSvg>
      <g transform="rotate(18 13 14)">
        {/* the red hat, its tip flopping over to the right */}
        <path d="M4 16 Q6 6 13 3 Q19 1 22 6 Q20 5 18 7 Q20 11 21 16 Z" fill="#d6342c" />
        <path d="M13 3 Q19 1 22 6 Q20 5 18 7 Q15 6 13 3 Z" fill="#b02720" />
        {/* white fur brim */}
        <rect x="2" y="15" width="21" height="5" rx="2.5" fill="#ffffff" />
        <path d="M4 17 h1 M8 18 h1 M12 17 h1 M16 18 h1 M20 17 h1" stroke="#e3e8ee" strokeWidth="1" strokeLinecap="round" />
      </g>
      {/* the pompom, swinging */}
      <g className="logo-hat-pom">
        <circle cx="23" cy="9.5" r="2.6" fill="#ffffff" />
        <circle cx="22.3" cy="8.8" r="0.8" fill="#eef2f6" />
      </g>
    </HatSvg>
  )
}

/** 春节: a little red 瓜皮帽 with a gold band and a red knot on top. */
function SkullCap() {
  return (
    <HatSvg>
      <g transform="rotate(16 13 14)">
        <path d="M3 17 Q3 6 13 5 Q23 6 23 17 Z" fill="#c8241c" />
        <path d="M13 5 V17 M8 6.5 Q7 11 7 17 M18 6.5 Q19 11 19 17" stroke="#9e1a14" strokeWidth="0.8" fill="none" />
        <rect x="2.5" y="15.5" width="21" height="3.4" rx="1.4" fill="#e8b23a" />
        <circle cx="13" cy="4" r="2.3" fill="#e0342a" />
        <circle cx="12.4" cy="3.4" r="0.7" fill="#ff8a80" />
      </g>
    </HatSvg>
  )
}

/** Black Friday: a small black price tag on a gold string, hanging off the corner and swaying. */
function PriceTag() {
  return (
    <HatSvg w={14} h={24} top={-4} right={-7} view="0 0 14 24" className="logo-hat-swing">
      <path d="M7 0 V7" stroke="#c9a14a" strokeWidth="0.9" />
      <path d="M3 7 H11 L12.5 9.5 V21.5 Q12.5 23 11 23 H3 Q1.5 23 1.5 21.5 V9.5 Z" fill="#1d1d1f" stroke="#c9a14a" strokeWidth="0.8" />
      <circle cx="7" cy="10" r="1.1" fill="#f7f9f6" />
      <text x="7" y="19.6" textAnchor="middle" fontSize="7" fontWeight="700" fill="#e0b553" fontFamily="Manrope, system-ui, sans-serif">%</text>
    </HatSvg>
  )
}

/** 元宵: a tiny red lantern hanging off the corner, swaying. */
function MiniLantern() {
  return (
    <HatSvg w={14} h={26} top={-6} right={-8} view="0 0 14 26" className="logo-hat-swing">
      <line x1="7" y1="0" x2="7" y2="5" stroke="#8a5a1c" strokeWidth="1" />
      <rect x="4" y="4.5" width="6" height="2" rx="0.6" fill="#e0a52c" />
      <ellipse cx="7" cy="12" rx="6.2" ry="5.8" fill="#d6342c" />
      <path d="M7 6.5 V17.5 M3.6 7.6 Q1.6 12 3.6 16.4 M10.4 7.6 Q12.4 12 10.4 16.4" stroke="#b02720" strokeWidth="0.7" fill="none" />
      <rect x="4" y="17.2" width="6" height="2" rx="0.6" fill="#e0a52c" />
      <path d="M5.5 19.5 V25 M7 19.5 V26 M8.5 19.5 V25" stroke="#e0a52c" strokeWidth="0.8" />
    </HatSvg>
  )
}

/** 清明: a wreath of willow twigs (wearing willow at Qingming is an old custom). */
function WillowWreath() {
  const leaves = Array.from({ length: 11 }, (_, i) => i)
  return (
    <HatSvg w={30} h={14} top={-7} right={3} view="0 0 30 14">
      <ellipse cx="15" cy="8" rx="13" ry="4" fill="none" stroke="#6b8f4a" strokeWidth="1.6" />
      {leaves.map((i) => {
        const a = (i / leaves.length) * Math.PI * 2
        const x = 15 + Math.cos(a) * 13
        const y = 8 + Math.sin(a) * 4
        return <ellipse key={i} cx={x} cy={y} rx="1.2" ry="3" fill={i % 2 ? '#8dbb62' : '#a6cf78'} transform={`rotate(${(a * 180) / Math.PI + 90} ${x} ${y})`} />
      })}
    </HatSvg>
  )
}

/** 端午: a small conical bamboo hat (斗笠). */
function BambooHat() {
  return (
    <HatSvg>
      <g transform="rotate(12 13 14)">
        <path d="M1 17 L13 4 L25 17 Q13 20.5 1 17 Z" fill="#d9b26a" />
        <path d="M13 4 L5 17.6 M13 4 L9.5 18.6 M13 4 V19 M13 4 L16.5 18.6 M13 4 L21 17.6" stroke="#b08a43" strokeWidth="0.6" />
        <path d="M1 17 Q13 20.5 25 17" stroke="#8a6a2e" strokeWidth="1" fill="none" />
        <circle cx="13" cy="4" r="1" fill="#8a6a2e" />
      </g>
    </HatSvg>
  )
}

/** 七夕: a magpie standing on the corner. */
function Magpie() {
  return (
    <HatSvg w={24} h={18} top={-15} right={-4} view="0 0 24 18">
      <path d="M2 9 L-3 6 L1 11 Z" className="festive-ink" />
      <path d="M3 10 Q4 4 11 4 Q15 4 17 6 L21 5 L18 8 Q17 13 10 13 Q5 13 3 10 Z" className="festive-ink" />
      <path d="M8 9 Q11 12 15 9 Q12 11.5 8 9 Z" fill="#ffffff" />
      <path d="M6 7 Q9 5 12 7 Q9 8 6 7 Z" fill="#3b5a9a" />
      <circle cx="15.5" cy="6" r="0.8" fill="#ffffff" />
      <path d="M10 13 V17 M13 13 V17" className="festive-ink-stroke" strokeWidth="0.9" />
    </HatSvg>
  )
}

/** 中秋: a pair of rabbit ears. */
function RabbitEars() {
  return (
    <HatSvg w={24} h={22} top={-18} right={1} view="0 0 24 22">
      <g className="logo-hat-ear">
        <ellipse cx="7" cy="10" rx="3.4" ry="9" fill="#ffffff" transform="rotate(-14 7 18)" />
        <ellipse cx="7" cy="10.5" rx="1.6" ry="6.5" fill="#f7c6d3" transform="rotate(-14 7 18)" />
      </g>
      <ellipse cx="16" cy="10" rx="3.4" ry="9" fill="#ffffff" transform="rotate(12 16 18)" />
      <ellipse cx="16" cy="10.5" rx="1.6" ry="6.5" fill="#f7c6d3" transform="rotate(12 16 18)" />
      <path d="M2 20 Q12 17 22 20" stroke="#e3e8ee" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </HatSvg>
  )
}

/** 重阳: a sprig of chrysanthemum tucked on the corner. */
function MumSprig() {
  const petals = Array.from({ length: 12 }, (_, i) => i * 30)
  return (
    <HatSvg w={22} h={22} top={-11} right={-9} view="0 0 22 22">
      <path d="M4 20 Q8 14 11 10" stroke="#5f8a4a" strokeWidth="1.3" fill="none" />
      <path d="M6 17 q-4 -1 -5 -4 q4 0 5 4 z" fill="#6f9a55" />
      {petals.map((a) => (
        <ellipse key={a} cx="13" cy="5" rx="1.1" ry="3.4" fill="#f2c14e" transform={`rotate(${a} 13 8.5)`} />
      ))}
      <circle cx="13" cy="8.5" r="1.8" fill="#c98a1c" />
    </HatSvg>
  )
}

/** 冬至: a knitted beanie with a pompom. */
function Beanie() {
  return (
    <HatSvg>
      <g transform="rotate(14 13 14)">
        <path d="M4 16 Q4 5 13 5 Q22 5 22 16 Z" fill="#3f6fa8" />
        <path d="M8 6.5 V16 M13 5 V16 M18 6.5 V16" stroke="#355f92" strokeWidth="1.2" />
        <rect x="3" y="14.5" width="20" height="5" rx="2" fill="#e8edf3" />
        <path d="M5 15.5 V18.5 M8 15.5 V18.5 M11 15.5 V18.5 M14 15.5 V18.5 M17 15.5 V18.5 M20 15.5 V18.5" stroke="#c9d3de" strokeWidth="0.9" />
        <circle cx="13" cy="4" r="3" fill="#e8edf3" />
      </g>
    </HatSvg>
  )
}

/** 跨年 / 元旦: a striped party cone with a star on top (confetti dots on New Year's Day). */
function PartyHat({ confetti }: { confetti: boolean }) {
  return (
    <HatSvg>
      <g transform="rotate(20 13 14)">
        <path d="M5 19 L13 1 L21 19 Z" fill="#6b4fd8" />
        <path d="M7.7 13 L18.3 13 L17.4 11 L8.6 11 Z M9.9 8 L16.1 8 L15.2 6 L10.8 6 Z" fill="#f2c14e" />
        {confetti && <path d="M10 16 h1 M15 15.5 h1 M12.5 10 h1" stroke="#ff7ac8" strokeWidth="1.4" strokeLinecap="round" />}
        <path d="M4.5 18.5 Q13 21 21.5 18.5" stroke="#ff7ac8" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M13 -2.5 L13.9 0 L16.5 0.1 L14.4 1.6 L15.2 4 L13 2.6 L10.8 4 L11.6 1.6 L9.5 0.1 L12.1 0 Z" fill="#ffd25a" className="festive-twinkle" />
      </g>
    </HatSvg>
  )
}

/** 愚人节: a propeller cap — the propeller spins. */
function PropellerCap() {
  return (
    <HatSvg>
      <g transform="rotate(10 13 14)">
        <path d="M3 17 Q3 7 13 7 Q23 7 23 17 Z" fill="#e85a5a" />
        <path d="M13 7 Q8 9 8 17 M13 7 Q18 9 18 17" stroke="#4fa3e0" strokeWidth="3" fill="none" />
        <path d="M3 17 Q13 19 23 17" stroke="#f2c14e" strokeWidth="2" fill="none" />
        <line x1="13" y1="7" x2="13" y2="3.5" stroke="#555" strokeWidth="1" />
        <g className="logo-hat-propeller">
          <ellipse cx="9" cy="3.5" rx="4" ry="1.2" fill="#6cc58a" />
          <ellipse cx="17" cy="3.5" rx="4" ry="1.2" fill="#f2c14e" />
        </g>
        <circle cx="13" cy="3.5" r="1" fill="#333" />
      </g>
    </HatSvg>
  )
}

/** 母亲节: a carnation pinned on the corner. */
function CarnationPin() {
  return (
    <HatSvg w={20} h={22} top={-10} right={-8} view="0 0 20 22">
      <path d="M8 21 Q9 15 10 12" stroke="#5f8a4a" strokeWidth="1.3" fill="none" />
      <path d="M9 17 q-4 0 -5 -3 q4 0 5 3 z" fill="#6f9a55" />
      <path d="M3 9 q2 -6 5 -3 q2 -5 4 -1 q3 -4 4 1 q4 -1 2 4 q-2 4 -7 3 q-6 0 -8 -4 z" fill="#e8506a" />
      <path d="M5 9 q3 -3 5 -1 q3 -3 4 1" stroke="#f7a8b8" strokeWidth="0.9" fill="none" />
    </HatSvg>
  )
}

/** 父亲节: a little bow tie under the compass. */
function BowTie() {
  return (
    <svg className="logo-hat pointer-events-none absolute -bottom-[6px] left-1/2 z-10 h-[10px] w-[20px] -translate-x-1/2" viewBox="0 0 20 10" aria-hidden>
      <path d="M1 1 L9 4 V6 L1 9 Z M19 1 L11 4 V6 L19 9 Z" fill="#2c5aa0" />
      <path d="M3 3 L7 4.5 M3 7 L7 5.5 M17 3 L13 4.5 M17 7 L13 5.5" stroke="#9fc0ec" strokeWidth="0.6" />
      <rect x="8.2" y="3" width="3.6" height="4" rx="1" fill="#1f3a68" />
    </svg>
  )
}

/** 仲夏节: a crown of wildflowers. */
function FlowerCrown() {
  const cols = ['#ffffff', '#f6d36b', '#b79be0', '#8fc3ee', '#f7a8c8', '#ffffff', '#f6d36b']
  return (
    <HatSvg w={32} h={14} top={-8} right={2} view="0 0 32 14">
      <path d="M2 9 Q16 3 30 9" stroke="#5f8a4a" strokeWidth="1.8" fill="none" />
      {cols.map((c, i) => {
        const x = 3.5 + i * 4.2
        const y = 9 - Math.sin((i / 6) * Math.PI) * 4.2
        return (
          <g key={i}>
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse key={a} cx={x} cy={y - 1.6} rx="1" ry="1.6" fill={c} transform={`rotate(${a} ${x} ${y})`} />
            ))}
            <circle cx={x} cy={y} r="0.8" fill="#e8a92c" />
          </g>
        )
      })}
    </HatSvg>
  )
}

/** 啤酒节: a green felt alpine hat with a feather. */
function AlpineHat() {
  return (
    <HatSvg>
      <g transform="rotate(14 13 14)">
        <path d="M2 17 Q13 13 24 17 Q13 20 2 17 Z" fill="#3f6b3a" />
        <path d="M6 16 Q6 7 13 6 Q20 7 20 16 Z" fill="#4f7d48" />
        <path d="M13 6 Q12.5 10 13 12" stroke="#3f6b3a" strokeWidth="0.8" fill="none" />
        <path d="M6.2 14.5 Q13 13 19.8 14.5 L19.9 16 Q13 14.6 6.1 16 Z" fill="#8b5a2b" />
        <path d="M18 14 Q24 6 21 1 Q23 7 18 14 Z" fill="#f2f2f2" />
        <path d="M18 14 Q22 8 21 1" stroke="#9aa0a6" strokeWidth="0.5" fill="none" />
      </g>
    </HatSvg>
  )
}

/** 情人节: a headband with two hearts on springs, bobbing. */
function HeartBopper() {
  return (
    <HatSvg w={28} h={22} top={-18} right={0} view="0 0 28 22">
      <path d="M2 21 Q14 16 26 21" stroke="#e85a7a" strokeWidth="2" fill="none" strokeLinecap="round" />
      {[
        [8, 'rotate(-10 8 18)'],
        [20, 'rotate(10 20 18)'],
      ].map(([x, tr], i) => (
        <g key={i} transform={tr as string}>
          <path d={`M${x} 18 q-2 -3 0 -6 q2 -3 0 -6`} stroke="#9aa0a6" strokeWidth="0.7" fill="none" />
          <path d={`M${x} 6.5 c -4 -3 -4 -7 -1.5 -7 c 1 0 1.5 1 1.5 1 c 0 0 0.5 -1 1.5 -1 c 2.5 0 2.5 4 -1.5 7 z`} fill="#e85a7a" className="festive-beat" style={{ animationDelay: `${i * 0.3}s` }} />
        </g>
      ))}
    </HatSvg>
  )
}

/** 复活节: half an eggshell worn as a hat. */
function EggshellHat() {
  return (
    <HatSvg>
      <g transform="rotate(12 13 14)">
        <path d="M3 13 L6 16 L9 13 L12 16 L15 13 L18 16 L21 13 L23 15 Q23 19 13 19.5 Q3 19 3 15 Z" fill="#fdf8ee" stroke="#e0d6c2" strokeWidth="0.6" />
        <circle cx="9" cy="17.4" r="0.9" fill="#9fd3f2" />
        <circle cx="15" cy="17.6" r="0.9" fill="#f7c6d3" />
        <circle cx="12" cy="18.3" r="0.7" fill="#c7e8a8" />
      </g>
    </HatSvg>
  )
}

/** 万圣节: a witch's hat. */
function WitchHat() {
  return (
    <HatSvg w={28} h={24} top={-16} right={-9} view="0 0 28 24">
      <g transform="rotate(14 14 16)">
        <path d="M1 19 Q14 15 27 19 Q14 22.5 1 19 Z" fill="#2b2b33" stroke="#6b6278" strokeWidth="0.6" />
        <path d="M7 18 L13 2 Q16 1 19 4 L17 4.5 L21 18 Z" fill="#3a3046" stroke="#6b6278" strokeWidth="0.6" />
        <path d="M7.6 16 L20.4 16 L20.9 17.8 L7.1 17.8 Z" fill="#8a5cc8" />
        <rect x="12" y="15.6" width="4" height="2.6" rx="0.4" fill="none" stroke="#f2c14e" strokeWidth="0.8" />
      </g>
    </HatSvg>
  )
}

/** 感恩节: a sprig of wheat tucked on the corner. */
function WheatSprig() {
  return (
    <HatSvg w={18} h={24} top={-14} right={-6} view="0 0 18 24">
      <path d="M6 24 Q8 14 11 4" stroke="#c9a14a" strokeWidth="1.1" fill="none" />
      {[0, 1, 2, 3, 4].map((k) => {
        const y = 4 + k * 3.2
        const x = 11 - k * 0.8
        return (
          <g key={k} fill="#e0b553">
            <ellipse cx={x - 1.8} cy={y + 1} rx="1.3" ry="2.3" transform={`rotate(-28 ${x - 1.8} ${y + 1})`} />
            <ellipse cx={x + 1.6} cy={y + 1} rx="1.3" ry="2.3" transform={`rotate(28 ${x + 1.6} ${y + 1})`} />
          </g>
        )
      })}
    </HatSvg>
  )
}

