import { useState } from 'react'
import type { FormEvent } from 'react'
import { CloudUpload } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { TextAreaField, TextField } from '../../components/ui/Field'
import { useI18n } from '../../i18n/I18nProvider'
import { PhotoPicker, Stars, checkFiles } from './PhotoPicker'
import { useMemoryMutations } from './queries'
import { MAX_FILES } from './types'

export function MemoryForm({ tripId, defaultDate }: { tripId: string | null; defaultDate?: string }) {
  const { t } = useI18n()
  const m = useMemoryMutations()
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(defaultDate ?? '')
  const [body, setBody] = useState('')
  const [rating, setRating] = useState<number | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileError = checkFiles(files, t)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    setError(null)
    if (!title.trim() || fileError) return
    try {
      await m.create.mutateAsync({ tripId, title: title.trim(), date, body, rating, files })
      setTitle('')
      setBody('')
      setRating(null)
      setFiles([])
      setSubmitted(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <TextField label={t('memories.form.title')} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} error={submitted && !title.trim() ? t('form.required') : undefined} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField type="date" label={t('memories.form.date')} value={date} onChange={(e) => setDate(e.target.value)} />
        <PhotoPicker id="memory-photos" label={t('memories.form.photos')} files={files} onChange={setFiles} />
      </div>
      <TextAreaField label={t('memories.form.body')} value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={50_000} />
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-bold text-ink">{t('memories.rating')}</span>
        <Stars value={rating} onChange={setRating} />
        <span className="text-[11px] text-muted">{t('memories.ratingHint')}</span>
      </div>
      <p className="text-xs text-muted">{t('memories.form.photosHint', { n: MAX_FILES })}</p>
      {(fileError || error) && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">
          {fileError ?? error}
        </p>
      )}
      <Button type="submit" icon={<CloudUpload className="size-4" />} loading={m.create.isPending}>
        {t('memories.add')}
      </Button>
    </form>
  )
}
