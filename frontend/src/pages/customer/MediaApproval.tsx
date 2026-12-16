import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { MediaView } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorMessage } from '../../components/QueryState'
import { useCustomerCache } from './useCustomerCache'

/** Caption plus the customer's Approve / Decline for one shared photo or video. */
export function MediaApproval({ item, token, subtitle }: { item: MediaView; token: string; subtitle?: string }) {
  const { t } = useTranslation()
  const setView = useCustomerCache(token)
  const [editing, setEditing] = useState(false)
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const decide = useMutation({
    mutationFn: (vars: { decision: 'approved' | 'declined'; note?: string }) =>
      customerApi.decideMedia(token, item.id, vars.decision, vars.note),
    onSuccess: (view) => {
      setView(view)
      setEditing(false)
      setDeclining(false)
      setNote('')
    },
  })
  const decided = item.customer_decision && !editing

  return (
    <div className="space-y-1">
      {item.caption && <p className="text-sm font-medium text-ink">{item.caption}</p>}
      {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      {decided ? (
        <p className="flex items-center gap-2 text-sm">
          <span className={`font-semibold ${item.customer_decision === 'approved' ? 'text-ok-fg' : 'text-danger-fg'}`}>
            {item.customer_decision === 'approved' ? t('media.approved') : t('media.declined')}
          </span>
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-brand-700 hover:underline">
            {t('media.change')}
          </button>
        </p>
      ) : declining ? (
        <div className="space-y-1">
          <input
            value={note}
            maxLength={500}
            placeholder={t('media.declineNote')}
            onChange={(e) => setNote(e.target.value)}
            className="block h-9 w-full rounded-lg border border-line-strong px-2 text-sm"
          />
          <div className="flex gap-2">
            <Button size="sm" variant="danger" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'declined', note: note.trim() || undefined })}>
              {t('media.decline')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeclining(false)}>{t('media.cancel')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'approved' })}>{t('media.approve')}</Button>
          <Button size="sm" variant="secondary" disabled={decide.isPending} onClick={() => setDeclining(true)}>{t('media.decline')}</Button>
        </div>
      )}
      {decide.error && <ErrorMessage error={decide.error} />}
    </div>
  )
}
