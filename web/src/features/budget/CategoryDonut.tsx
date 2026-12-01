import { useState } from 'react'
import { useI18n } from '../../i18n/I18nProvider'
import { formatMoney } from '../../lib/format'
import { expenseCategoryColor, expenseCategoryLabel } from './labels'
import type { BudgetSummary } from './types'

/**
 * Share of actual spending by category. Slices are separated by a 2px surface gap,
 * colours are fixed per category, and every slice is named with its amount and share
 * in the legend (so colour is never the only cue). Hover or focus a slice to see it in the middle.
 */
export function CategoryDonut({ summary, measure = 'actual' }: { summary: BudgetSummary; measure?: 'actual' | 'planned' }) {
  const { t, lang } = useI18n()
  const [active, setActive] = useState<string | null>(null)
  const rows = summary.byCategory.map((c) => ({ ...c, value: c[measure] })).filter((c) => c.value > 0)
  const total = rows.reduce((s, r) => s + r.value, 0)
  const R = 80
  const r = 52
  const C = 2 * Math.PI * ((R + r) / 2)
  let offset = 0
  const focus = rows.find((x) => x.category === active)

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-center sm:gap-8">
      <svg viewBox="0 0 200 200" className="size-48 shrink-0" role="img" aria-label={t('budget.donutLabel')}>
        {total === 0 ? (
          <circle cx="100" cy="100" r={(R + r) / 2} fill="none" stroke="var(--color-sage-500)" strokeWidth={R - r} opacity={0.9} />
        ) : (
          rows.map((row) => {
            const len = (row.value / total) * C
            const gap = rows.length > 1 ? 2 : 0
            const el = (
              <circle
                key={row.category}
                cx="100"
                cy="100"
                r={(R + r) / 2}
                fill="none"
                stroke={expenseCategoryColor[row.category]}
                strokeWidth={active === row.category ? R - r + 6 : R - r}
                strokeDasharray={`${Math.max(0, len - gap)} ${C - Math.max(0, len - gap)}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 100 100)"
                tabIndex={0}
                onMouseEnter={() => setActive(row.category)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(row.category)}
                onBlur={() => setActive(null)}
                className="cursor-pointer outline-none transition-[stroke-width]"
              >
                <title>{`${t(expenseCategoryLabel[row.category])}: ${formatMoney(row.value, summary.currency, lang)} (${Math.round((row.value / total) * 100)}%)`}</title>
              </circle>
            )
            offset += len
            return el
          })
        )}
        <text x="100" y="96" textAnchor="middle" className="fill-ink-soft text-[10px]">
          {focus ? t(expenseCategoryLabel[focus.category]) : t(measure === 'actual' ? 'budget.actual' : 'budget.planned')}
        </text>
        <text x="100" y="114" textAnchor="middle" className="fill-ink text-[13px] font-bold">
          {formatMoney(focus ? focus.value : total, summary.currency, lang)}
        </text>
      </svg>
      {total === 0 ? (
        <div className="flex items-center gap-2 text-xs text-ink-soft">
          <span className="inline-block h-2.5 w-6 rounded-sm bg-sage-500" aria-hidden /> {t('budget.noData')}
        </div>
      ) : (
        <ul className="w-full max-w-xs space-y-1.5 text-xs">
          {rows.map((row) => (
            <li
              key={row.category}
              className="flex items-center justify-between gap-3 rounded-md px-1.5 py-0.5"
              onMouseEnter={() => setActive(row.category)}
              onMouseLeave={() => setActive(null)}
              style={active === row.category ? { background: 'var(--color-sage-100)' } : undefined}
            >
              <span className="flex items-center gap-2 text-ink">
                <span className="inline-block size-3 rounded-sm" style={{ background: expenseCategoryColor[row.category] }} aria-hidden />
                {t(expenseCategoryLabel[row.category])}
              </span>
              <span className="text-ink-soft">
                {formatMoney(row.value, summary.currency, lang)} · {Math.round((row.value / total) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
