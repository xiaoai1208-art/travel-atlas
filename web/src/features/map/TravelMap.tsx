import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import L from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { Link } from 'react-router'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'

export type MapStop = {
  id: string
  latlng: [number, number]
  /** Text in the pin: a stop number, or the day number in the all-days view. */
  label: string
  title: string
  subtitle?: string | null
  kind: 'visit' | 'meal' | 'stay'
  /** 1-based day number. */
  day: number
  href?: string
  image?: string | null
}

const TILE_URL = '/api/geo/tiles/{z}/{x}/{y}{r}.png'
const ATTRIBUTION =
  'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> · © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'

function pinIcon(stop: MapStop, faded: boolean, focused: boolean) {
  const cls = cn('ta-pin', stop.kind !== 'visit' && 'ta-pin--soft', faded && 'ta-pin--faded', focused && 'ta-pin--focus')
  const text = stop.kind === 'meal' ? '🍴' : stop.kind === 'stay' ? '🛏' : stop.label
  return L.divIcon({ className: 'ta-pin-wrap', html: `<span class="${cls}">${text}</span>`, iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, -14] })
}

/** Keep the visible stops in view whenever they change. */
function FitTo({ points }: { points: Array<[number, number]> }) {
  const map = useMap()
  const key = points.map((p) => p.join(',')).join(';')
  useEffect(() => {
    if (points.length === 0) return
    if (points.length === 1) map.setView(points[0], 15)
    else map.fitBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 16 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map])
  return null
}

function FocusOn({ stop, markers }: { stop: MapStop | null; markers: RefObject<Map<string, L.Marker>> }) {
  const map = useMap()
  useEffect(() => {
    if (!stop) return
    map.panTo(stop.latlng, { animate: true })
    markers.current?.get(stop.id)?.openPopup()
  }, [stop, map, markers])
  return null
}

/**
 * Interactive map of stops: pins numbered in visiting order, a dashed line for the order (not the road
 * route). With a day selected, the other days fade into the background.
 */
export function TravelMap({
  stops,
  activeDay,
  focusId,
  height = 420,
  className,
}: {
  stops: MapStop[]
  activeDay: number | null
  focusId?: string | null
  height?: number
  className?: string
}) {
  const { t } = useI18n()
  const [tileError, setTileError] = useState(false)
  const markers = useRef(new Map<string, L.Marker>())
  const visible = activeDay === null ? stops : stops.filter((s) => s.day === activeDay)
  const lines = useMemo(() => {
    const byDay = new Map<number, Array<[number, number]>>()
    for (const s of stops) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s.latlng])
    return [...byDay.entries()]
  }, [stops])
  const focus = focusId ? (stops.find((s) => s.id === focusId) ?? null) : null
  const centre = visible[0]?.latlng ?? stops[0]?.latlng ?? [0, 0]

  if (stops.length === 0) return null
  return (
    <div className={cn('relative overflow-hidden rounded-xl border border-line', className)} style={{ height }}>
      <MapContainer center={centre} zoom={13} scrollWheelZoom={false} className="size-full" attributionControl>
        <TileLayer url={TILE_URL} attribution={ATTRIBUTION} detectRetina={false} eventHandlers={{ tileerror: () => setTileError(true) }} maxZoom={20} />
        {lines.map(([day, pts]) => (
          <Polyline
            key={day}
            positions={pts}
            pathOptions={{
              color: '#395b46',
              weight: activeDay === null || activeDay === day ? 3 : 2,
              opacity: activeDay === null || activeDay === day ? 0.75 : 0.15,
              dashArray: '6 7',
            }}
          />
        ))}
        {stops.map((s) => {
          const faded = activeDay !== null && s.day !== activeDay
          return (
            <Marker
              key={s.id}
              position={s.latlng}
              icon={pinIcon(s, faded, s.id === focusId)}
              zIndexOffset={faded ? -1000 : s.id === focusId ? 1000 : 0}
              ref={(m) => {
                if (m) markers.current.set(s.id, m)
                else markers.current.delete(s.id)
              }}
            >
              <Popup>
                <div className="min-w-40 text-ink">
                  {s.image && <img src={s.image} alt="" className="mb-1.5 h-20 w-full rounded-md object-cover" />}
                  <div className="text-[11px] font-bold text-sage-500">{t('trip.dayN', { n: s.day })}</div>
                  <div className="text-sm font-bold">{s.title}</div>
                  {s.subtitle && <div className="text-[11px] text-ink-soft">{s.subtitle}</div>}
                  {s.href && (
                    <Link to={s.href} className="mt-1 inline-block text-[11px] font-bold text-forest-700 underline">
                      {t('map.open')}
                    </Link>
                  )}
                </div>
              </Popup>
            </Marker>
          )
        })}
        <FitTo points={visible.map((s) => s.latlng)} />
        <FocusOn stop={focus} markers={markers} />
      </MapContainer>
      {tileError && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] rounded-lg bg-surface/95 px-3 py-2 text-[11px] text-ink-soft shadow-card">{t('map.tilesUnavailable')}</div>
      )}
      <p className="pointer-events-none absolute bottom-1 left-2 z-[500] rounded bg-surface/85 px-1.5 text-[10px] text-ink-soft">{t('map.orderOnly')}</p>
    </div>
  )
}

/** Day chips above a map: 全部 / 第 1 天 / 第 2 天 … */
export function DayChips({ days, value, onChange }: { days: number[]; value: number | null; onChange: (d: number | null) => void }) {
  const { t } = useI18n()
  const chip = (active: boolean) =>
    cn('shrink-0 rounded-full px-3 py-1 text-xs font-bold', active ? 'bg-sage-500 text-white' : 'bg-sage-100 text-forest-700 hover:bg-sage-200')
  return (
    <div className="scrollbar-none -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1" role="group" aria-label={t('map.chooseDay')}>
      <button type="button" className={chip(value === null)} aria-pressed={value === null} onClick={() => onChange(null)}>
        {t('map.allDays')}
      </button>
      {days.map((d) => (
        <button key={d} type="button" className={chip(value === d)} aria-pressed={value === d} onClick={() => onChange(d)}>
          {t('trip.dayN', { n: d })}
        </button>
      ))}
    </div>
  )
}
