import type { Lang } from '../../i18n/I18nProvider'
import type { LandmarkRef } from './types'

export function landmarkName(ref: LandmarkRef, lang: Lang): string {
  return (lang === 'zh' ? (ref.nameZh ?? ref.nameEn) : (ref.nameEn ?? ref.nameZh)) ?? ref.qid
}
