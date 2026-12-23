import { Send } from 'lucide-react'
import { Link } from 'react-router'
import { Container } from '../components/layout/Container'
import { Button } from '../components/ui/Button'
import { FestiveBox, FestiveInput } from '../features/assistant/FestiveDecor'
import { FESTIVE_KINDS, festiveOn } from '../features/assistant/festive'
import type { Festive } from '../features/assistant/festive'
import { useI18n } from '../i18n/I18nProvider'

/** Every decoration of the AI input on one page, live, with when each one shows. */
export function DecorPreviewPage() {
  const { t } = useI18n()
  const today = festiveOn(new Date())
  // 跨年 twice: the countdown as it looks most of the day, and its last minute played on a loop.
  const kinds = FESTIVE_KINDS.filter((k): k is Exclude<Festive, 'none'> => k !== 'none').flatMap((k) => (k === 'nye' ? (['nye', 'nye_last'] as const) : [k]))
  return (
    <Container className="py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{t('festive.previewTitle')}</h1>
        <Link to="/hat-preview" className="text-sm font-bold text-ink-soft hover:text-ink">
          {t('hats.toHats')}
        </Link>
      </div>
      <p className="mt-1 text-sm text-ink-soft">{t('festive.previewHint')}</p>
      <div className="mt-6 grid gap-x-8 gap-y-4 md:grid-cols-2">
        {kinds.map((k) => (
          <section key={k} className="rounded-2xl border border-line bg-surface px-4 pt-3 pb-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold text-ink">
                {t(`festive.${k}`)}
                {k === today && <span className="ml-2 rounded-full bg-sage-100 px-2 py-0.5 text-[10px] text-ink-soft">{t('festive.today')}</span>}
              </h2>
              <span className="text-[11px] text-muted">{t(`festive.when.${k}`)}</span>
            </div>
            <div className={k === 'nye' || k === 'nye_last' ? 'pt-28' : 'pt-16'}>
              <FestiveInput kind={k === 'nye_last' ? 'nye' : k} lastMinute={k === 'nye_last'} preview>
                <div className="flex gap-2">
                  <FestiveBox className="flex flex-1">
                    <div className="field-control min-h-11 flex-1 !rounded-2xl !py-2.5 text-sm text-placeholder">{t('assistant.placeholder')}</div>
                  </FestiveBox>
                  <Button type="button" icon={<Send className="size-4" />} className="!rounded-full" tabIndex={-1}>
                    {t('planner.guided.send')}
                  </Button>
                </div>
              </FestiveInput>
            </div>
          </section>
        ))}
      </div>
    </Container>
  )
}
