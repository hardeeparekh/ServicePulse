import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerQuestion } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'

function Thread({ q }: { q: CustomerQuestion }) {
  const { t } = useTranslation()
  return (
    <li className="space-y-1 rounded-lg bg-surface p-3 text-sm">
      <p className="font-medium text-ink">{q.question}</p>
      {q.answer && <p className="text-ink-secondary">{q.answer}</p>}
      {q.handoff && !q.advisor_reply && <p className="text-brand-700">{t('ask.handoff')}</p>}
      {q.advisor_reply && (
        <p className="rounded-md bg-brand-500/10 p-2 text-brand-700">
          <span className="font-semibold">{t('ask.advisorReply')}: </span>
          {q.advisor_reply}
        </p>
      )}
    </li>
  )
}

export function AskBox({ token, questions }: { token: string; questions: CustomerQuestion[] }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [text, setText] = useState('')

  const ask = useMutation({
    mutationFn: (question: string) => customerApi.ask(token, question),
    onSuccess: () => {
      setText('')
      return client.invalidateQueries({ queryKey: queryKeys.customer(token) })
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const question = text.trim()
    if (question) ask.mutate(question)
  }

  return (
    <Card title={t('ask.title')}>
      <form onSubmit={submit}>
        <label htmlFor="ask-box" className="sr-only">
          {t('ask.label')}
        </label>
        <textarea
          id="ask-box"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={t('ask.placeholder')}
          className="w-full rounded-lg border border-line-strong p-2 text-base"
        />
        <Button type="submit" size="lg" block className="mt-2" disabled={ask.isPending || !text.trim()}>
          {t('ask.send')}
        </Button>
      </form>
      {ask.isError && <div className="mt-3"><ErrorMessage error={ask.error} /></div>}
      {questions.length > 0 && (
        <ul aria-live="polite" className="mt-4 space-y-2">
          {questions.map((q) => (
            <Thread key={q.id} q={q} />
          ))}
        </ul>
      )}
    </Card>
  )
}
