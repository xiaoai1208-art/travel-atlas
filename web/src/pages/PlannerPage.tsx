import { useState } from 'react'
import { Link } from 'react-router'
import { CalendarRange, ChevronRight, KeyRound, WandSparkles } from 'lucide-react'
import { Container } from '../components/layout/Container'
import { Card, CardTitle } from '../components/ui/Card'
import { PageHeader } from '../components/ui/PageHeader'
import { Tabs } from '../components/ui/Tabs'
import { LoadingState } from '../components/ui/States'
import { AssistantChat } from '../features/assistant/AssistantChat'
import { useAssistantStatus } from '../features/assistant/queries'
import { GuidedPlanner } from '../features/planner/GuidedPlanner'
import { paceLabel } from '../features/planner/labels'
import { PlannerForm } from '../features/planner/PlannerForm'
import { usePlans } from '../features/planner/queries'
import { useI18n } from '../i18n/I18nProvider'
import { formatDateRange, todayIso, tripLength } from '../lib/format'
import { cn } from '../lib/cn'
import type { PlanSummary } from '../features/planner/types'

/**
 * Recent plans: one row per destination + dates (repeats of the same request are folded, newest kept),
 * upcoming first, past dates marked and collapsed.
 */
function RecentPlans({ plans }: { plans: PlanSummary[] }) {
  const { t, lang } = useI18n()
  const [showPast, setShowPast] = useState(false)
  const seen = new Set<string>()
  const unique = [...plans]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((p) => {
      const key = `${p.destination}|${p.startDate}|${p.endDate}|${p.pace}|${p.tripId ?? ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  const today = todayIso()
  const upcoming = unique.filter((p) => p.endDate >= today)
  const past = unique.filter((p) => p.endDate < today)
  const row = (p: PlanSummary, expired: boolean) => (
    <li key={p.id}>
      <Link to={`/planner/${p.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-forest-700">
        <span className="min-w-0">
          <span className={cn('block truncate text-sm font-bold', expired ? 'text-ink-soft' : 'text-ink')}>{p.destination}</span>
          <span className="block text-xs text-ink-soft">
            {formatDateRange(p.startDate, p.endDate, lang)} · {t('planner.form.days', { n: tripLength(p.startDate, p.endDate) })} · {t(paceLabel[p.pace])}
            {p.tripId && ` · ${t('planner.savedAsTrip')}`}
            {expired && ` · ${t('planner.expired')}`}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  )
  return (
    <Card className="mt-6 p-5">
      <CardTitle icon={<CalendarRange />}>{t('planner.recent')}</CardTitle>
      {upcoming.length > 0 ? <ul className="divide-y divide-line">{upcoming.map((p) => row(p, false))}</ul> : <p className="text-sm text-ink-soft">{t('planner.noUpcoming')}</p>}
      {past.length > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)} className="text-xs font-bold text-ink-soft hover:text-ink">
            {t(showPast ? 'planner.hidePast' : 'planner.showPast', { n: past.length })}
          </button>
          {showPast && <ul className="mt-1 divide-y divide-line">{past.map((p) => row(p, true))}</ul>}
        </div>
      )}
      {plans.length > unique.length && <p className="mt-2 text-[11px] text-muted">{t('planner.foldedRepeats', { n: plans.length - unique.length })}</p>}
    </Card>
  )
}

export function PlannerPage() {
  const { t, lang } = useI18n()
  const [tab, setTab] = useState<'chat' | 'form'>('chat')
  const plans = usePlans()
  const status = useAssistantStatus()
  return (
    <Container className="pb-16">
      <PageHeader eyebrow={t('nav.planner')} eyebrowIcon={<WandSparkles />} title={t('nav.planner')} description={t('planner.subtitle')} />
      <Tabs
        ariaLabel={t('planner.modes')}
        value={tab}
        onChange={setTab}
        items={[
          { key: 'chat', label: t('planner.tab.chat') },
          { key: 'form', label: t('planner.tab.form') },
        ]}
      />
      <Card className="p-5">
        {tab === 'form' ? (
          <PlannerForm />
        ) : status.isLoading ? (
          <LoadingState />
        ) : status.data?.configured ? (
          <AssistantChat model={status.data.model ?? ''} provider={status.data.provider ?? ''} />
        ) : (
          <>
            <div className="mb-5 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-xs text-warning">
              <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div>
                <div className="font-bold">{t('assistant.notConfigured')}</div>
                <div className="mt-0.5 text-ink-soft">{t('assistant.notConfiguredHint')}</div>
              </div>
            </div>
            <GuidedPlanner />
          </>
        )}
      </Card>
      {tab === 'form' && <p className="mt-3 text-[11px] leading-relaxed text-muted">{t('planner.howItWorks')}</p>}

      {plans.data && plans.data.length > 0 && <RecentPlans plans={plans.data} />}
    </Container>
  )
}
