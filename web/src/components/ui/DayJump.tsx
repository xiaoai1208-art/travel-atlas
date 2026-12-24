import { useEffect, useState } from 'react'
import { cn } from '../../lib/cn'

/** Which day section (elements `${prefix}${i}`) is at the top of the screen, 0-based. */
export function useDayInView(count: number, prefix: string): number {
  const [day, setDay] = useState(0)
  useEffect(() => {
    const pick = () => {
      let best = 0
      for (let i = 0; i < count; i++) {
        const el = document.getElementById(`${prefix}${i}`)
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.4) best = i
      }
      setDay(best)
    }
    pick()
    window.addEventListener('scroll', pick, { passive: true })
    window.addEventListener('resize', pick)
    return () => {
      window.removeEventListener('scroll', pick)
      window.removeEventListener('resize', pick)
    }
  }, [count, prefix])
  return day
}

/** Day 1 … day N, always at hand under the top bar: a tap goes to that day. Hidden for one-day trips. */
export function DayJump({ labels, prefix, active, label }: { labels: string[]; prefix: string; active: number; label: string }) {
  if (labels.length < 2) return null
  return (
    <nav aria-label={label} className="sticky top-14 z-30 -mx-4 mb-4 border-b border-line bg-page/95 px-4 py-2 backdrop-blur-md sm:mx-0 sm:px-0">
      <div className="scrollbar-none flex gap-1.5 overflow-x-auto">
        {labels.map((text, i) => (
          <a
            key={i}
            href={`#${prefix}${i}`}
            aria-current={i === active ? 'true' : undefined}
            onClick={(e) => {
              e.preventDefault()
              const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
              document.getElementById(`${prefix}${i}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
            }}
            className={cn(
              'shrink-0 rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap',
              i === active ? 'bg-sage-500 text-white' : 'bg-sage-100 text-forest-700 hover:bg-sage-200',
            )}
          >
            {text}
          </a>
        ))}
      </div>
    </nav>
  )
}
