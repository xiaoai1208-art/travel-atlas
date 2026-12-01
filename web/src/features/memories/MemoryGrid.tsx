import { Camera, Images } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatDate } from '../../lib/format'
import { Stars } from './PhotoPicker'
import type { Memory } from './types'

export function MemoryCard({ memory, active, onOpen }: { memory: Memory; active: boolean; onOpen: () => void }) {
  const { t, lang } = useI18n()
  const cover = memory.photos[0]
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={active}
      className={cn('flex flex-col overflow-hidden rounded-card border bg-surface text-left shadow-card transition-shadow hover:shadow-lg', active ? 'border-sage-500' : 'border-line')}
    >
      {cover ? (
        <div className="relative">
          <img src={cover.url} alt={cover.caption || memory.title} loading="lazy" className="aspect-[4/3] w-full object-cover" />
          {memory.photos.length > 1 && (
            <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">
              <Images className="size-3" aria-hidden /> {memory.photos.length}
            </span>
          )}
        </div>
      ) : (
        <div className="flex aspect-[4/3] w-full items-center justify-center bg-sage-100 text-sage-500">
          <Camera className="size-8" aria-hidden />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1 p-4">
        <div className="font-bold text-ink">{memory.title}</div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-soft">
          {memory.date ? formatDate(memory.date, lang, { year: 'numeric', month: 'short', day: 'numeric' }) : t('memories.noDate')}
          <Stars value={memory.rating} size="sm" />
        </div>
        {memory.body && <p className="line-clamp-3 text-xs text-ink-soft">{memory.body}</p>}
      </div>
    </button>
  )
}
