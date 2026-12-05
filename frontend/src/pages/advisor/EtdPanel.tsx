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
  const locale = i18n.language

  const override = useMutation({
    mutationFn: () => advisorApi.overrideEtd(ro.ro_id, { window_start: todayAt(start), window_end: todayAt(end), note: note.trim() || undefined }),
    onSuccess: async () => {
      setNote('')
      await refresh()
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (start && end) override.mutate()
  }

  return (
    <Card title={t('advisor.etd')}>
      <div className="flex flex-wrap items-center gap-3">
        <StatusPill status={detail.status} />
        {etd.window_start && etd.window_end && <span className="text-sm text-ink-secondary">{formatWindow(etd.window_start, etd.window_end, t('etd.to'), locale)}</span>}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted">{t('advisor.projectedDone')}</dt>
        <dd>{detail.projected_done ? formatTime(detail.projected_done, locale) : t('common.none')}</dd>
        <dt className="text-muted">{t('advisor.approveBy')}</dt>
        <dd>{detail.approve_by_for_same_day ? formatTime(detail.approve_by_for_same_day, locale) : t('common.none')}</dd>
      </dl>
      {detail.reasons.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-sm text-ink-secondary">
          {detail.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="mt-4 border-t border-line pt-3">
        <h3 className="text-sm font-semibold text-ink">{t('advisor.override')}</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-sm text-ink-secondary">
            {t('advisor.windowStart')}
            <input type="time" required value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 block w-full rounded-lg border border-line-strong p-2" />
          </label>
          <label className="text-sm text-ink-secondary">
            {t('advisor.windowEnd')}
            <input type="time" required value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 block w-full rounded-lg border border-line-strong p-2" />
          </label>
        </div>
        <label className="mt-2 block text-sm text-ink-secondary">
          {t('advisor.note')}
          <input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 block w-full rounded-lg border border-line-strong p-2" />
        </label>
        <Button type="submit" className="mt-2" disabled={override.isPending || !start || !end}>
          {t('advisor.applyOverride')}
        </Button>
        {override.isError && <div className="mt-2"><ErrorMessage error={override.error} /></div>}
      </form>
    </Card>
  )
}
