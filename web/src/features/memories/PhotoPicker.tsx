import { useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import { ACCEPT, MAX_BYTES, MAX_FILES } from './types'

/** Checks chosen files in the browser first (type, size, count); the server checks again. */
export function checkFiles(files: File[], t: (k: 'memories.err.type' | 'memories.err.size' | 'memories.err.count', v?: Record<string, string | number>) => string): string | null {
  if (files.length > MAX_FILES) return t('memories.err.count', { n: MAX_FILES })
  const bad = files.find((f) => !ACCEPT.split(',').includes(f.type))
  if (bad) return t('memories.err.type', { name: bad.name })
  const big = files.find((f) => f.size > MAX_BYTES)
  if (big) return t('memories.err.size', { name: big.name })
  return null
}

export function PhotoPicker({ files, onChange, id, label }: { files: File[]; onChange: (f: File[]) => void; id: string; label: string }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  // Files that cannot be sent are left out at once (not kept in the list to block saving), and said so.
  const [left, setLeft] = useState<string | null>(null)
  const previews = useMemo(() => files.map((f) => ({ f, url: URL.createObjectURL(f) })), [files])
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews])
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-bold text-ink">
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-xl border border-line-strong bg-surface">
        <button type="button" onClick={() => input.current?.click()} className="rounded-l-xl border-r border-line-strong bg-page px-3 py-2.5 text-sm font-bold text-ink hover:bg-sage-100">
          {t('memories.chooseFiles')}
        </button>
        <span className="truncate text-sm text-ink-soft">{files.length ? t('memories.filesChosen', { n: files.length }) : t('memories.noFiles')}</span>
        <input
          ref={input}
          id={id}
          type="file"
          accept={ACCEPT}
          multiple
          className="sr-only"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []) as File[]
            const okType = (f: File) => ACCEPT.split(',').includes(f.type)
            const wrong = picked.filter((f) => !okType(f))
            const big = picked.filter((f) => okType(f) && f.size > MAX_BYTES)
            const good = picked.filter((f) => okType(f) && f.size <= MAX_BYTES)
            const all = [...files, ...good]
            const extra = Math.max(0, all.length - MAX_FILES)
            onChange(all.slice(0, MAX_FILES))
            const notes = [
              ...wrong.map((f) => t('memories.err.type', { name: f.name })),
              ...big.map((f) => t('memories.err.size', { name: f.name })),
              ...(extra ? [t('memories.err.count', { n: MAX_FILES })] : []),
            ]
            setLeft(notes.length ? `${t('memories.leftOut')} ${notes.join(' ')}` : null)
            e.target.value = ''
          }}
        />
      </div>
      {left && (
        <p className="mt-1.5 text-xs text-warning" role="status">
          {left}
        </p>
      )}
      {previews.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {previews.map((p, i) => (
            <li key={p.url} className="relative">
              <img src={p.url} alt={p.f.name} className="size-16 rounded-lg object-cover" />
              <button
                type="button"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-white"
                aria-label={t('memories.removeFile', { name: p.f.name })}
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => input.current?.click()} className="flex size-16 items-center justify-center rounded-lg border border-dashed border-line-strong text-ink-soft hover:bg-sage-100" aria-label={t('memories.chooseFiles')}>
              <ImagePlus className="size-5" />
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

export function Stars({ value, onChange, size = 'md' }: { value: number | null; onChange?: (v: number | null) => void; size?: 'sm' | 'md' }) {
  const { t } = useI18n()
  const cls = size === 'sm' ? 'text-sm' : 'text-xl'
  if (!onChange) {
    if (!value) return null
    return (
      <span className={`${cls} text-warning`} aria-label={t('memories.ratingValue', { n: value })} title={t('memories.ratingValue', { n: value })}>
        {'★'.repeat(value)}
        <span className="text-line-strong">{'★'.repeat(5 - value)}</span>
      </span>
    )
  }
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label={t('memories.rating')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={t('memories.ratingValue', { n })}
          onClick={() => onChange(value === n ? null : n)}
          className={`${cls} leading-none ${value !== null && n <= value ? 'text-warning' : 'text-line-strong'} hover:scale-110`}
        >
          ★
        </button>
      ))}
    </div>
  )
}
