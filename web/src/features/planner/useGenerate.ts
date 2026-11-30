import { useNavigate } from 'react-router'
import { useI18n } from '../../i18n/I18nProvider'
import { ApiError } from '../../lib/api'
import { toInput, validateDraft } from './draft'
import type { PlannerDraft } from './draft'
import { useCreatePlan } from './queries'

/** Validate → generate on the server → open the plan. */
export function useGenerate() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const create = useCreatePlan()
  const errorText = (e: unknown) => {
    if (!(e instanceof ApiError)) return e instanceof Error ? e.message : String(e)
    if (e.code === 'provider_rate_limited' || e.code === 'provider_quota_exceeded') return t('planner.err.rateLimited')
    if (e.status === 0) return e.message
    if (e.code.startsWith('provider_')) return t('planner.err.provider')
    return e.message
  }
  return {
    pending: create.isPending,
    error: create.error ? errorText(create.error) : null,
    generate(draft: PlannerDraft) {
      if (Object.keys(validateDraft(draft)).length) return false
      create.mutate(toInput(draft), { onSuccess: (p) => navigate(`/planner/${p.id}`) })
      return true
    },
  }
}
