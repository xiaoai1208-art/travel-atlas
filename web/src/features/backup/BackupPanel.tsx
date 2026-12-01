import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DatabaseBackup, Download, FileUp, History, ShieldCheck } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Card, CardTitle } from '../../components/ui/Card'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/zh'
import { api, ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDate, formatNumber } from '../../lib/format'

const TABLES = ['trips', 'planner_plans', 'assistant_conversations', 'trip_days', 'activities', 'places', 'favourites', 'expenses', 'checklist_items', 'memories', 'photos', 'settings'] as const
type Table = (typeof TABLES)[number]

const tableLabel: Record<Table, MessageKey> = {
  trips: 'backup.table.trips',
  planner_plans: 'backup.table.planner_plans',
  assistant_conversations: 'backup.table.assistant_conversations',
  trip_days: 'backup.table.trip_days',
  activities: 'backup.table.activities',
  places: 'backup.table.places',
  favourites: 'backup.table.favourites',
  expenses: 'backup.table.expenses',
  checklist_items: 'backup.table.checklist_items',
  memories: 'backup.table.memories',
  photos: 'backup.table.photos',
  settings: 'backup.table.settings',
}

type Preview = {
  exportedAt: string
  counts: Record<Table, number>
  existing: Record<Table, number>
  conflicts: Record<Table, number>
  files: number
  warnings: string[]
}

const ERROR_KEYS: Record<string, MessageKey> = {
  not_a_backup: 'backup.err.not_a_backup',
  backup_too_new: 'backup.err.too_new',
  backup_schema_too_new: 'backup.err.too_new',
  backup_invalid: 'backup.err.invalid',
  backup_inconsistent: 'backup.err.inconsistent',
  invalid_json: 'backup.notJson',
}

type Snapshots = { directory: string; snapshots: Array<{ name: string; bytes: number; createdAt: string }> }

export function BackupPanel() {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [pending, setPending] = useState<{ name: string; data: unknown; preview: Preview } | null>(null)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [confirm, setConfirm] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const snaps = useQuery({ queryKey: ['backup', 'snapshots'], queryFn: () => api<Snapshots>('/backup/snapshots') })

  // Known server error codes get a translated message; the server's own text is kept as detail.
  const errorText = (e: unknown) =>
    e instanceof ApiError && ERROR_KEYS[e.code] ? `${t(ERROR_KEYS[e.code])}${e.code === 'backup_invalid' ? ` (${e.message})` : ''}` : e instanceof Error ? e.message : String(e)

  async function onExport() {
    setExporting(true)
    setMessage(null)
    try {
      const res = await fetch('/api/backup/export')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      const name = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'travel-atlas-backup.json'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      URL.revokeObjectURL(url)
      setMessage({ kind: 'ok', text: t('backup.exported', { name }) })
    } catch (e) {
      setMessage({ kind: 'error', text: t('backup.exportFailed', { reason: e instanceof Error ? e.message : String(e) }) })
    } finally {
      setExporting(false)
    }
  }

  async function onFile(file: File) {
    setMessage(null)
    setPending(null)
    try {
      const data: unknown = JSON.parse(await file.text())
      const preview = await api<Preview>('/backup/preview', { method: 'POST', body: data as Record<string, unknown> })
      setPending({ name: file.name, data, preview })
    } catch (e) {
      const text = e instanceof SyntaxError ? t('backup.notJson') : errorText(e)
      setMessage({ kind: 'error', text })
    }
  }

  async function onRestore() {
    if (!pending) return
    setRestoring(true)
    try {
      const res = await api<{ inserted: Record<Table, number>; skipped: Record<Table, number>; safetySnapshot: string }>('/backup/restore', {
        method: 'POST',
        body: { mode, backup: pending.data } as Record<string, unknown>,
      })
      const added = TABLES.reduce((s, k) => s + (res.inserted[k] ?? 0), 0)
      const skipped = TABLES.reduce((s, k) => s + (res.skipped[k] ?? 0), 0)
      setMessage({ kind: 'ok', text: t('backup.restored', { added, skipped, snapshot: res.safetySnapshot }) })
      setPending(null)
      setConfirm(false)
      await qc.invalidateQueries()
    } catch (e) {
      setMessage({ kind: 'error', text: errorText(e) })
      setConfirm(false)
    } finally {
      setRestoring(false)
    }
  }

  return (
    <Card className="p-5">
      <CardTitle icon={<DatabaseBackup />}>{t('backup.title')}</CardTitle>
      <p className="mb-4 text-xs leading-relaxed text-ink-soft">{t('backup.intro')}</p>

      <div className="flex flex-wrap gap-2">
        <Button icon={<Download className="size-4" />} loading={exporting} onClick={onExport}>
          {t('backup.export')}
        </Button>
        <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => fileInput.current?.click()}>
          {t('backup.import')}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-label={t('backup.import')}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void onFile(f)
            e.target.value = ''
          }}
        />
      </div>

      {message && (
        <p className={cn('mt-3 rounded-lg px-3 py-2 text-sm', message.kind === 'ok' ? 'bg-sage-100 text-forest-700' : 'bg-danger/10 text-danger')} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      {pending && (
        <div className="mt-4 rounded-xl border border-line bg-page p-4">
          <div className="text-sm font-medium text-ink">{t('backup.previewTitle', { name: pending.name })}</div>
          <div className="mt-0.5 text-xs text-ink-soft">
            {t('backup.exportedAt', { date: formatDate(pending.preview.exportedAt, lang, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
          </div>
          {pending.preview.warnings.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-danger">
              {pending.preview.warnings.map((w) => (
                <li key={w}>{w === 'older-schema' ? t('backup.olderSchema') : w}</li>
              ))}
            </ul>
          )}
          <table className="mt-3 w-full text-xs">
            <thead>
              <tr className="text-left text-ink-soft">
                <th className="py-1 font-bold">{t('backup.col.data')}</th>
                <th className="py-1 text-right font-bold">{t('backup.col.inFile')}</th>
                <th className="py-1 text-right font-bold">{t('backup.col.here')}</th>
                <th className="py-1 text-right font-bold">{t('backup.col.same')}</th>
              </tr>
            </thead>
            <tbody>
              {TABLES.filter((k) => pending.preview.counts[k] || pending.preview.existing[k]).map((k) => (
                <tr key={k} className="border-t border-line">
                  <td className="py-1">{t(tableLabel[k])}</td>
                  <td className="py-1 text-right">{formatNumber(pending.preview.counts[k], lang)}</td>
                  <td className="py-1 text-right">{formatNumber(pending.preview.existing[k], lang)}</td>
                  <td className="py-1 text-right">{formatNumber(pending.preview.conflicts[k], lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <fieldset className="mt-3 space-y-1.5 text-sm">
            <legend className="mb-1 text-xs font-bold text-ink">{t('backup.mode')}</legend>
            {(['merge', 'replace'] as const).map((m) => (
              <label key={m} className="flex items-start gap-2">
                <input type="radio" name="restore-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 accent-sage-500" />
                <span>
                  <span className="font-bold">{t(m === 'merge' ? 'backup.mode.merge' : 'backup.mode.replace')}</span>
                  <span className="block text-xs text-ink-soft">{t(m === 'merge' ? 'backup.mode.mergeHint' : 'backup.mode.replaceHint')}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="mt-3 flex gap-2">
            <Button variant={mode === 'replace' ? 'danger' : 'primary'} icon={<ShieldCheck className="size-4" />} onClick={() => setConfirm(true)}>
              {t('backup.restore')}
            </Button>
            <Button variant="secondary" onClick={() => setPending(null)}>
              {t('action.cancel')}
            </Button>
          </div>
        </div>
      )}

      <div className="mt-5 border-t border-line pt-4">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-ink">
          <History className="size-3.5" aria-hidden /> {t('backup.snapshots')}
        </div>
        <p className="mb-2 text-[11px] text-muted">{t('backup.snapshotsHint', { dir: snaps.data?.directory ?? '' })}</p>
        {snaps.data && snaps.data.snapshots.length > 0 ? (
          <ul className="space-y-1 text-xs text-ink-soft">
            {snaps.data.snapshots.slice(0, 8).map((s) => (
              <li key={s.name} className="flex justify-between gap-3">
                <span className="truncate font-mono">{s.name}</span>
                <span className="shrink-0">{formatNumber(s.bytes / 1024, lang)} KB</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">{t('backup.noSnapshots')}</p>
        )}
      </div>

      <ConfirmDialog
        open={confirm}
        danger={mode === 'replace'}
        title={t(mode === 'replace' ? 'backup.confirmReplaceTitle' : 'backup.confirmMergeTitle')}
        message={t(mode === 'replace' ? 'backup.confirmReplace' : 'backup.confirmMerge')}
        confirmLabel={t('backup.restore')}
        busy={restoring}
        onCancel={() => setConfirm(false)}
        onConfirm={onRestore}
      />
    </Card>
  )
}
