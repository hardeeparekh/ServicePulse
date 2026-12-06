import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { StatusPill } from '../../components/StatusPill'
import { formatTime, formatWindow, todayAt, toTimeInput } from '../../lib/format'
import { useAdvisorRefresh } from './useAdvisorRefresh'

export function EtdPanel({ ro }: { ro: AdvisorRoView }) {
  const { t, i18n } = useTranslation()
  const refresh = useAdvisorRefresh(ro.ro_id)
  const { etd, etd_detail: detail } = ro
  const [start, setStart] = useState(etd.window_start ? toTimeInput(etd.window_start) : '')
  const [end, setEnd] = useState(etd.window_end ? toTimeInput(etd.window_end) : '')
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState(false)
  const locale = i18n.language

  const override = useMutation({
    mutationFn: () => advisorApi.overrideEtd(ro.ro_id, { window_start: todayAt(start), window_end: todayAt(end), note: note.trim() || undefined }),
    onSuccess: async () => {
      setNote('')
      setEditing(false)
      await refresh()
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (start && end) override.mutate()
  }

  return (
    <Card className="h-full">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{t('advisor.etd')}</h2>
        <StatusPill status={detail.status} />
      </header>

      <p className="mt-3 text-2xl font-bold tracking-tight text-ink">
        {etd.window_start && etd.window_end ? formatWindow(etd.window_start, etd.window_end, t('etd.to'), locale) : t('common.none')}
      </p>
      <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted">
        <div className="flex gap-1">
          <dt>{t('advisor.projectedDone')}:</dt>
          <dd className="font-medium text-ink-secondary">{detail.projected_done ? formatTime(detail.projected_done, locale) : t('common.none')}</dd>
        </div>
        <div className="flex gap-1">
          <dt>{t('advisor.approveBy')}:</dt>
          <dd className="font-medium text-ink-secondary">{detail.approve_by_for_same_day ? formatTime(detail.approve_by_for_same_day, locale) : t('common.none')}</dd>
        </div>
      </dl>

      {detail.reasons.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-surface-muted/60 p-2.5 text-xs text-ink-secondary">
          {detail.reasons.map((reason) => (
            <li key={reason} className="flex gap-1.5">
              <span aria-hidden className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-warn-fg" />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <form onSubmit={submit} className="mt-3 space-y-2 border-t border-line pt-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">
              {t('advisor.windowStart')}
              <input type="time" required value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-line-strong px-2 text-sm" />
            </label>
            <label className="text-xs text-muted">
              {t('advisor.windowEnd')}
              <input type="time" required value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-line-strong px-2 text-sm" />
            </label>
          </div>
          <label className="block text-xs text-muted">
            {t('advisor.note')}
            <input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-line-strong px-2 text-sm" />
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={override.isPending || !start || !end}>
              {t('advisor.applyOverride')}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={override.isPending}>
              {t('advisor.stage.cancel')}
            </Button>
          </div>
          {override.isError && <ErrorMessage error={override.error} />}
        </form>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          {t('advisor.adjustWindow')}
        </button>
      )}
    </Card>
  )
}
