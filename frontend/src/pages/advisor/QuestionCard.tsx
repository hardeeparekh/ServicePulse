import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { OpenQuestion } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { useAdvisorRefresh } from './useAdvisorRefresh'

export function QuestionCard({ question, roId }: { question: OpenQuestion; roId: string }) {
  const { t } = useTranslation()
  const refresh = useAdvisorRefresh(roId)
  const [text, setText] = useState(question.advisor_draft ?? '')

  const reply = useMutation({ mutationFn: () => advisorApi.reply(question.id, text), onSuccess: refresh })

  return (
    <Card>
      <p className="text-sm font-medium text-ink">{question.question}</p>
      <label htmlFor={`reply-${question.id}`} className="mt-3 block text-sm text-ink-secondary">
        {t('advisor.yourReply')}
      </label>
      <textarea
        id={`reply-${question.id}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        className="mt-1 w-full rounded-lg border border-line-strong p-2 text-sm"
      />
      <Button className="mt-2" disabled={reply.isPending || !text.trim()} onClick={() => reply.mutate()}>
        {t('advisor.reply')}
      </Button>
      {reply.isError && <div className="mt-2"><ErrorMessage error={reply.error} /></div>}
    </Card>
  )
}
