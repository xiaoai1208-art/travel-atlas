import { useT } from '../../i18n/I18nProvider'

export type MascotMood = 'walk' | 'idle' | 'lost'

/**
 * The little suitcase that keeps you company where there is nothing else to look at: walking while
 * something loads, waiting by an empty list (an occasional blink), looking around on a missing page.
 * Only ever used in those three places; it stands still for people who ask for reduced motion.
 */
export function Mascot({ mood, size = 48, className = '' }: { mood: MascotMood; size?: number; className?: string }) {
  const t = useT()
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={`mascot mascot-${mood} overflow-visible ${className}`}
      role="img"
      aria-label={t('mascot.label')}
    >
      {/* shadow on the ground */}
      <ellipse className="mascot-shadow" cx="24" cy="44.5" rx="11" ry="1.6" fill="currentColor" opacity=".12" />
      {/* legs */}
      <g className="stroke-forest-700" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path className="mascot-leg mascot-leg-l" d="M18 37 V43.5 h-2.2" />
        <path className="mascot-leg mascot-leg-r" d="M30 37 V43.5 h2.2" />
      </g>
      <g className="mascot-body">
        {/* handle */}
        <path d="M19 14 V10.5 a2 2 0 0 1 2 -2 h6 a2 2 0 0 1 2 2 V14" fill="none" className="stroke-forest-700" strokeWidth="2" />
        {/* case */}
        <rect x="9" y="13.5" width="30" height="24" rx="5" className="fill-sage-500" />
        <rect x="9" y="13.5" width="30" height="24" rx="5" fill="none" className="stroke-forest-700" strokeOpacity=".35" />
        {/* strap */}
        <rect x="9" y="27" width="30" height="3" className="fill-sage-300" opacity=".9" />
        {/* face */}
        <g className="mascot-eyes fill-forest-800">
          <circle cx="19.5" cy="21.5" r="1.6" />
          <circle cx="28.5" cy="21.5" r="1.6" />
        </g>
        {mood === 'lost' ? (
          <circle cx="24" cy="25" r="1" className="fill-forest-800" />
        ) : (
          <path d="M21.5 24.2 q2.5 1.8 5 0" fill="none" className="stroke-forest-800" strokeWidth="1.3" strokeLinecap="round" />
        )}
        {/* a travel sticker */}
        <circle cx="34" cy="33.5" r="2" className="fill-amber-200" opacity=".9" />
      </g>
      {mood === 'lost' && (
        <g className="mascot-map" transform="translate(37 19) rotate(8)">
          <path d="M0 0 l3 -1 l3 1 l3 -1 v8 l-3 1 l-3 -1 l-3 1 z" className="fill-surface stroke-ink-soft" strokeWidth=".8" strokeLinejoin="round" />
          <path d="M3 -1 v8 M6 0 v8" className="stroke-ink-soft" strokeWidth=".5" />
        </g>
      )}
    </svg>
  )
}
