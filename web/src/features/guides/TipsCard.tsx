import { useState } from 'react'
import { Car, Check, CloudRain, Lightbulb, ListPlus, Moon, Plug, Snowflake, Sun, ThermometerSnowflake, ThermometerSun } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { useChecklist, useChecklistMutations } from '../checklist/queries'
import type { ChecklistCategory } from '../checklist/types'
import type { Tip, TipKind } from './tips'

const ICON: Record<TipKind, LucideIcon> = {
  freezing: Snowflake,
  cold: ThermometerSnowflake,
  cool: ThermometerSnowflake,
  warm: ThermometerSun,
  hot: ThermometerSun,
  rainy: CloudRain,
  dark: Moon,
  bright: Sun,
  plug: Plug,
  drive: Car,
}
const CATEGORY: Record<TipKind, ChecklistCategory> = {
  freezing: 'packing',
  cold: 'packing',
  cool: 'packing',
  warm: 'packing',
  hot: 'packing',
  rainy: 'packing',
  dark: 'todo',
  bright: 'packing',
  plug: 'electronics',
  drive: 'todo',
}

export function useTipText() {
  const { t } = useI18n()
  return (tip: Tip) => {
    const vars = tip.kind === 'drive' ? { side: t(tip.vars.side === 'left' ? 'guide.driveLeft' : 'guide.driveRight') } : tip.vars
    return { text: t(`tip.${tip.kind}` as MessageKey, vars), item: t(`tip.${tip.kind}.item` as MessageKey, vars) }
  }
}

function AddToChecklist({ tripId, tips }: { tripId: string; tips: Tip[] }) {
  const { t } = useI18n()
  const text = useTipText()
  const list = useChecklist(tripId)
  const { add } = useChecklistMutations(tripId)
  const [done, setDone] = useState(false)
  const existing = new Set((list.data ?? []).map((i) => i.title))
  const todo = tips.map((tip) => ({ title: text(tip).item, category: CATEGORY[tip.kind] })).filter((x) => !existing.has(x.title))
  if (done || (list.isSuccess && todo.length === 0))
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-forest-700">
        <Check className="size-3.5" /> {t('guide.tipsInChecklist')}
      </span>
    )
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<ListPlus className="size-4" />}
      disabled={!list.isSuccess || add.isPending}
      onClick={async () => {
        for (const x of todo) await add.mutateAsync({ ...x, assignee: '' })
        setDone(true)
      }}
    >
      {t('guide.tipsAdd', { n: todo.length })}
    </Button>
  )
}

/** Planning tips that follow from the measured climate and Wikidata facts, each with its number. */
export function TipsCard({ tips, monthsLabel, tripId }: { tips: Tip[]; monthsLabel: string; tripId?: string }) {
  const { t } = useI18n()
  const text = useTipText()
  return (
    <Card className="p-5">
      <CardTitle icon={<Lightbulb />} actions={tripId && tips.length > 0 ? <AddToChecklist tripId={tripId} tips={tips} /> : undefined}>
        {t('guide.tipsTitle', { months: monthsLabel })}
      </CardTitle>
      {tips.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('guide.tipsNone')}</p>
      ) : (
        <ul className="grid gap-2">
          {tips.map((tip) => {
            const Icon = ICON[tip.kind]
            return (
              <li key={tip.kind} className="flex gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm text-ink">
                <Icon className="mt-0.5 size-4 shrink-0 text-sage-500" aria-hidden />
                <span>{text(tip).text}</span>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted">{t('guide.tipsBasis')}</p>
    </Card>
  )
}
