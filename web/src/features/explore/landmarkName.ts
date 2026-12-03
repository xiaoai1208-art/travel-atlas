import type { Lang } from '../../i18n/I18nProvider'
import type { LandmarkRef } from './types'

/** The landmark's name in the reader's language, else the other one; null when Wikidata has neither. */
export function landmarkName(ref: LandmarkRef, lang: Lang): string | null {
  return (lang === 'zh' ? (ref.nameZh ?? ref.nameEn) : (ref.nameEn ?? ref.nameZh)) ?? null
}
