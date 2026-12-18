import { Flag } from '../../components/ui/Flag'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { useCountries } from '../explore/queries'

/** A country's name in the reader's language (the code until the list has loaded). */
export function useCountryName() {
  const { lang } = useI18n()
  const countries = useCountries()
  return (code: string) => {
    const c = countries.data?.countries.find((x) => x.code === code)
    return c ? (lang === 'zh' ? c.name.zh : c.name.en) : code
  }
}

/** Flags with names for a trip across borders; with onChange, one of them can be picked. */
export function CountryChips({ codes, value, onChange, className }: { codes: string[]; value?: string; onChange?: (code: string) => void; className?: string }) {
  const name = useCountryName()
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)} role={onChange ? 'tablist' : undefined}>
      {codes.map((code) =>
        onChange ? (
          <button
            key={code}
            type="button"
            role="tab"
            aria-selected={value === code}
            onClick={() => onChange(code)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold',
              value === code ? 'bg-forest-700 text-white' : 'bg-sage-100 text-forest-700 hover:bg-sage-200',
            )}
          >
            <Flag code={code} className="!h-3 !w-4" /> {name(code)}
          </button>
        ) : (
          <span key={code} className="inline-flex items-center gap-1.5 rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">
            <Flag code={code} className="!h-3 !w-4" /> {name(code)}
          </span>
        ),
      )}
    </div>
  )
}
