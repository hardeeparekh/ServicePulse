import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerDecision, EstimateLineView, MediaView } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { MediaGallery } from '../../components/MediaGallery'
import { ErrorMessage } from '../../components/QueryState'
import { SeverityChip } from '../../components/SeverityChip'
import { formatCents, formatTime, unitLabel } from '../../lib/format'
import { MediaApproval } from './MediaApproval'
import { useCustomerCache } from './useCustomerCache'
import { WaitingNote } from './WaitingNote'

export function DecisionCard({ line, token, media = [] }: { line: EstimateLineView; token: string; media?: MediaView[] }) {
  const { t, i18n } = useTranslation()
  const setView = useCustomerCache(token)
  const [asking, setAsking] = useState(false)
  const [question, setQuestion] = useState('')
  const locale = i18n.language

  const decide = useMutation({
    mutationFn: (vars: { decision: CustomerDecision; question?: string }) => customerApi.decide(token, line.id, vars),
    onSuccess: (view) => {
      setView(view)
      setAsking(false)
      setQuestion('')
    },
  })

  const unit = unitLabel(line.reading_unit)
  const checked = line.reading !== null && line.spec_limit !== null

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-base font-semibold text-ink">{line.description}</h3>
        <SeverityChip severity={line.severity} />
      </div>
      {checked && (
        <p className="mt-2 inline-block rounded-full bg-brand-500/10 px-3 py-1 text-xs font-medium text-brand-700">{t('decision.specBadge')}</p>
      )}
      {line.explanation && <p className="mt-3 text-sm text-ink-secondary">{line.explanation}</p>}
      {media.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-muted">{t('decision.media')}</p>
          <WaitingNote items={media} />
          <div className="mt-1">
            <MediaGallery items={media} title={line.description} details={(m) => <MediaApproval item={m} token={token} />} />
          </div>
        </div>
      )}
      {checked && (
        <p className="mt-2 text-sm font-medium text-ink">
          {t('decision.reading', { reading: line.reading, limit: line.spec_limit, unit })}
        </p>
      )}
      {!line.parts_in_stock && (
        <p className="mt-2 text-sm text-warn-fg">
          {line.parts_eta ? t('decision.partOnOrderEta', { time: formatTime(line.parts_eta, locale) }) : t('decision.partOnOrder')}
        </p>
      )}
      <p className="mt-3 text-lg font-semibold text-ink">
        {t('decision.total')}: {formatCents(line.total_cents, locale)}
      </p>
      {line.approve_by_for_same_day && (
        <p className="text-sm text-brand-700">{t('decision.approveBy', { time: formatTime(line.approve_by_for_same_day, locale) })}</p>
      )}

      <div className="mt-4 grid gap-2">
        <Button size="lg" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'approved' })}>
          {t('decision.approve')}
        </Button>
        <Button variant="secondary" size="lg" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'deferred' })}>
          {t('decision.defer')}
        </Button>
        <Button variant="ghost" size="lg" disabled={decide.isPending} onClick={() => setAsking((v) => !v)} aria-expanded={asking}>
          {t('decision.ask')}
        </Button>
      </div>

      {asking && (
        <div className="mt-3">
          <label className="block text-sm text-ink-secondary" htmlFor={`q-${line.id}`}>
            {t('decision.askLabel')}
          </label>
          <textarea
            id={`q-${line.id}`}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-lg border border-line-strong p-2 text-base"
          />
          <Button
            className="mt-2"
            size="lg"
            block
            disabled={decide.isPending}
            onClick={() => decide.mutate({ decision: 'ask_advisor', question: question.trim() || undefined })}
          >
            {t('decision.askSend')}
          </Button>
        </div>
      )}
      {decide.isError && <div className="mt-3"><ErrorMessage error={decide.error} /></div>}
    </Card>
  )
}
