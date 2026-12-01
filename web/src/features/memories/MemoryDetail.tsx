import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Pencil, Save, Trash2, X } from 'lucide-react'
import { Button, IconButton } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field'
import { useI18n } from '../../i18n/I18nProvider'
import { formatDate } from '../../lib/format'
import type { TripSummary } from '../trips/types'
import { PhotoPicker, Stars, checkFiles } from './PhotoPicker'
import { useMemoryMutations } from './queries'
import type { Memory, Photo } from './types'

/** Full-screen photo viewer: arrows / swipe-free keyboard navigation, Esc to close. */
export function Lightbox({ photos, index, onClose, onIndex }: { photos: Photo[]; index: number; onClose: () => void; onIndex: (i: number) => void }) {
  const { t, lang } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const p = photos[index]
  const go = useCallback((d: number) => onIndex((index + d + photos.length) % photos.length), [index, photos.length, onIndex])
  useEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [go])
  if (!p) return null
  return (
    <dialog ref={ref} onClose={onClose} className="m-0 h-full max-h-none w-full max-w-none bg-black/90 p-0 backdrop:bg-black/80" aria-label={t('memories.viewer')}>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between px-4 py-3 text-white">
          <span className="text-sm">
            {index + 1} / {photos.length}
            {p.takenAt && <span className="ml-3 text-white/70">{t('memories.takenAt', { date: formatDate(p.takenAt.slice(0, 10), lang) })}</span>}
          </span>
          <button type="button" onClick={() => ref.current?.close()} className="rounded-full p-2 hover:bg-white/10" aria-label={t('action.close')}>
            <X className="size-5" />
          </button>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-12">
          <img src={p.url} alt={p.caption || t('memories.photo')} className="max-h-full max-w-full object-contain" />
          {photos.length > 1 && (
            <>
              <button type="button" onClick={() => go(-1)} className="absolute left-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label={t('memories.prev')}>
                <ChevronLeft className="size-6" />
              </button>
              <button type="button" onClick={() => go(1)} className="absolute right-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label={t('memories.next')}>
                <ChevronRight className="size-6" />
              </button>
            </>
          )}
        </div>
        <p className="min-h-10 px-4 py-3 text-center text-sm text-white/90">{p.caption}</p>
      </div>
    </dialog>
  )
}

export function MemoryDetail({ memory, trips, onClose }: { memory: Memory; trips: TripSummary[]; onClose: () => void }) {
  const { t, lang } = useI18n()
  const m = useMemoryMutations()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(memory.title)
  const [date, setDate] = useState(memory.date ?? '')
  const [body, setBody] = useState(memory.body)
  const [rating, setRating] = useState(memory.rating)
  const [tripId, setTripId] = useState(memory.tripId ?? '')
  const [files, setFiles] = useState<File[]>([])
  const [viewer, setViewer] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<'memory' | Photo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileError = checkFiles(files, t)

  async function save() {
    setError(null)
    if (!title.trim()) return setError(t('form.required'))
    try {
      await m.update.mutateAsync({ id: memory.id, title: title.trim(), date: date || null, body, rating, tripId: tripId || null })
      setEditing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function upload() {
    if (!files.length || fileError) return
    setError(null)
    try {
      await m.addPhotos.mutateAsync({ id: memory.id, files })
      setFiles([])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="rounded-card border border-sage-300 bg-surface p-5 shadow-card">
      <div className="mb-3 flex items-start justify-between gap-3">
        {editing ? (
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <TextField label={t('memories.form.title')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} wrapperClassName="sm:col-span-3" />
            <TextField type="date" label={t('memories.form.date')} value={date} onChange={(e) => setDate(e.target.value)} />
            <SelectField label={t('memories.form.trip')} value={tripId} onChange={(e) => setTripId(e.target.value)}>
              <option value="">{t('memories.noTrip')}</option>
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </SelectField>
            <div>
              <div className="mb-1.5 text-xs font-bold text-ink">{t('memories.rating')}</div>
              <Stars value={rating} onChange={setRating} />
            </div>
          </div>
        ) : (
          <div>
            <h3 className="text-lg font-bold text-ink">{memory.title}</h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              {memory.date && <span>{formatDate(memory.date, lang, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })}</span>}
              <Stars value={memory.rating} size="sm" />
            </div>
          </div>
        )}
        <div className="flex shrink-0 gap-1">
          {!editing && (
            <IconButton label={t('action.edit')} onClick={() => setEditing(true)}>
              <Pencil className="size-4" />
            </IconButton>
          )}
          <IconButton label={t('memories.delete')} tone="danger" onClick={() => setConfirm('memory')}>
            <Trash2 className="size-4" />
          </IconButton>
          <IconButton label={t('action.close')} onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </div>
      </div>

      {editing ? (
        <div className="space-y-3">
          <TextAreaField label={t('memories.form.body')} value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={50_000} />
          <div className="flex gap-2">
            <Button icon={<Save className="size-4" />} loading={m.update.isPending} onClick={() => void save()}>
              {t('action.save')}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              {t('action.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        memory.body && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{memory.body}</p>
      )}

      {memory.photos.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {memory.photos.map((p, i) => (
            <li key={p.id} className="group relative">
              <button type="button" onClick={() => setViewer(i)} className="block w-full overflow-hidden rounded-lg" aria-label={t('memories.openPhoto', { n: i + 1 })}>
                <img src={p.url} alt={p.caption || t('memories.photo')} loading="lazy" className="aspect-square w-full object-cover transition-transform group-hover:scale-[1.03]" />
              </button>
              <input
                className="mt-1 w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[11px] text-ink-soft hover:border-line focus:border-sage-300 focus:outline-none"
                defaultValue={p.caption}
                placeholder={t('memories.captionPlaceholder')}
                aria-label={t('memories.caption')}
                maxLength={500}
                onBlur={(e) => e.target.value !== p.caption && m.caption.mutate({ id: p.id, caption: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
              <button
                type="button"
                onClick={() => setConfirm(p)}
                className="absolute top-1.5 right-1.5 hidden rounded-full bg-black/60 p-1 text-white group-hover:block focus:block"
                aria-label={t('memories.deletePhoto')}
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <div className="min-w-60 flex-1">
          <PhotoPicker id={`add-${memory.id}`} label={t('memories.addPhotos')} files={files} onChange={setFiles} />
        </div>
        <Button variant="secondary" icon={<ImagePlus className="size-4" />} disabled={!files.length || Boolean(fileError)} loading={m.addPhotos.isPending} onClick={() => void upload()}>
          {t('memories.upload')}
        </Button>
      </div>
      {(fileError || error) && (
        <p className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">
          {fileError ?? error}
        </p>
      )}

      {viewer !== null && <Lightbox photos={memory.photos} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />}
      <ConfirmDialog
        open={confirm !== null}
        danger
        title={confirm === 'memory' ? t('memories.delete') : t('memories.deletePhoto')}
        message={confirm === 'memory' ? t('memories.deleteBody', { title: memory.title, n: memory.photos.length }) : t('memories.deletePhotoBody')}
        confirmLabel={t('action.delete')}
        busy={m.remove.isPending || m.removePhoto.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === 'memory') m.remove.mutate(memory.id, { onSuccess: () => { setConfirm(null); onClose() } })
          else if (confirm) m.removePhoto.mutate(confirm.id, { onSuccess: () => setConfirm(null) })
        }}
      />
    </div>
  )
}
