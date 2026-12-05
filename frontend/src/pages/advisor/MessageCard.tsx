import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorMessage, Language } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { useAdvisorRefresh } from './useAdvisorRefresh'

export function MessageCard({ message, language, roId }: { message: AdvisorMessage; language: Language; roId: string }) {
  const { t } = useTranslation()
  const refresh = useAdvisorRefresh(roId)
  const original = (language === 'es' ? message.draft_es : null) ?? message.draft_en
  const [text, setText] = useState(original)

  const act = useMutation({
    mutationFn: (action: 'send' | 'hold' | 'call') => {
      if (action === 'send') return advisorApi.send(message.id, text === original ? undefined : text)
      if (action === 'hold') return advisorApi.hold(message.id)
      return advisorApi.callInstead(message.id)
    },
    onSuccess: refresh,
  })

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">{t(`messageKind.${message.kind}`)}</h3>
        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${message.status === 'held' ? 'tint-danger' : 'bg-surface-muted text-ink-secondary'}`}>
          {t(`messageStatus.${message.status}`)}
        </span>
      </div>
      {message.hold_reason && (
        <p role="alert" className="mt-2 rounded-md bg-danger-bg p-2 text-sm text-danger-fg">
          {t('advisor.holdReason')}: {message.hold_reason}
        </p>
      )}
      <label htmlFor={`msg-${message.id}`} className="mt-3 block text-sm text-ink-secondary">
        {t('advisor.messageText', { language: language.toUpperCase() })}
      </label>
      <textarea
        id={`msg-${message.id}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        className="mt-1 w-full rounded-lg border border-line-strong p-2 text-sm"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={act.isPending || !text.trim()} onClick={() => act.mutate('send')}>
          {t('advisor.send')}
        </Button>
        <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('hold')}>
          {t('advisor.hold')}
        </Button>
        <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('call')}>
          {t('advisor.callInstead')}
        </Button>
      </div>
      {act.isError && <div className="mt-2"><ErrorMessage error={act.error} /></div>}
    </Card>
  )
}
