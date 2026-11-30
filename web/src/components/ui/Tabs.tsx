import { useId, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'

export type TabItem<K extends string> = { key: K; label: string }

/** Text tabs with a filled sage pill for the active tab (original design). */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: ReadonlyArray<TabItem<K>>
  value: K
  onChange: (key: K) => void
  ariaLabel: string
}) {
  const id = useId()
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  function onKeyDown(e: KeyboardEvent, index: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const next = (index + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length
    refs.current[next]?.focus()
    onChange(items[next].key)
  }

  return (
    <div role="tablist" aria-label={ariaLabel} className="scrollbar-none -mx-1 mb-4 flex gap-1 overflow-x-auto px-1 py-1">
      {items.map((item, i) => {
        const active = item.key === value
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[i] = el
            }}
            id={`${id}-${item.key}`}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'h-9 shrink-0 rounded-full px-4 text-[13px] font-bold transition-colors',
              active ? 'bg-sage-500 text-white shadow-button' : 'text-ink-soft hover:bg-sage-100 hover:text-ink',
            )}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
