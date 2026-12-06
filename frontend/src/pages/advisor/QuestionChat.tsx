import { useEffect, useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView, OpenQuestion } from '../../api/types'
import { formatTime } from '../../lib/format'
import { useAdvisorRefresh } from './useAdvisorRefresh'

/**
 * Open customer questions as a chat: a round button in the corner (with a count badge)
 * opens a small chat window where the advisor reads each question and replies.
 */
export function QuestionChat({ ro }: { ro: AdvisorRoView }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  // Fixed-size button, badge and window: nothing grows with the number of questions.
  const questions = [...ro.open_questions].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const count = questions.length
  const name = `${ro.customer.first_name} ${ro.customer.last_name ?? ''}`.trim()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-labelledby={titleId}
          className="fixed bottom-24 right-6 z-40 flex h-[520px] max-h-[calc(100vh-8rem)] w-[380px] max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-2xl bg-white text-[#0f1f3a] shadow-2xl ring-1 ring-black/10"
        >
          <header className="flex items-center gap-3 bg-gradient-to-r from-brand-600 to-brand-700 px-4 py-3 text-white">
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold">
              {ro.customer.first_name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="truncate text-sm font-semibold">{name}</h2>
              <p className="text-xs text-white/80">{ro.ro_number} · {t('advisor.chat.subtitle', { count })}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('advisor.chat.close')}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          <div className="flex-1 space-y-5 overflow-y-auto bg-[#f4f7f9] px-4 py-4">
            {count === 0 ? (
              <p className="flex h-full items-center justify-center text-center text-sm text-slate-500">{t('advisor.chat.empty')}</p>
            ) : (
              questions.map((q) => <QuestionThread key={q.id} question={q} roId={ro.ro_id} name={ro.customer.first_name} />)
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t('advisor.chat.open', { count })}
        className="fixed bottom-6 right-6 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-xl shadow-brand-900/30 transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
      >
        {open ? (
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
        )}
        {count > 0 && !open && (
          <span aria-hidden className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold leading-none ring-2 ring-white">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
    </>
  )
}

function QuestionThread({ question, roId, name }: { question: OpenQuestion; roId: string; name: string }) {
  const { t, i18n } = useTranslation()
  const refresh = useAdvisorRefresh(roId)
  const [text, setText] = useState(question.advisor_draft ?? '')
  const inputId = useId()
  const reply = useMutation({ mutationFn: () => advisorApi.reply(question.id, text.trim()), onSuccess: refresh })

  return (
    <article className="space-y-2">
      {/* customer bubble */}
      <div className="flex items-end gap-2">
        <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-300 text-[11px] font-bold text-slate-700">
          {name.charAt(0).toUpperCase()}
        </span>
        <div className="max-w-[80%]">
          <p className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm shadow-sm ring-1 ring-slate-200">{question.question}</p>
          <p className="mt-0.5 pl-1 text-[10px] text-slate-500">{formatTime(question.created_at, i18n.language)}</p>
        </div>
      </div>

      {/* advisor reply composer, on the right like an outgoing message */}
      <div className="ml-9 rounded-2xl rounded-br-sm bg-brand-50 p-2 ring-1 ring-brand-200">
        <label htmlFor={inputId} className="flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wide text-brand-700">
          {question.advisor_draft && text === question.advisor_draft ? t('advisor.chat.aiDraft') : t('advisor.yourReply')}
        </label>
        <textarea
          id={inputId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && !reply.isPending) reply.mutate()
          }}
          rows={3}
          placeholder={t('advisor.chat.placeholder')}
          className="mt-1 block w-full resize-y rounded-xl border border-brand-200 bg-white p-2 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
        <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
          <span className="text-[10px] text-slate-500">{t('advisor.chat.shortcut')}</span>
          <button
            type="button"
            onClick={() => reply.mutate()}
            disabled={reply.isPending || !text.trim()}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {reply.isPending ? t('advisor.chat.sending') : t('advisor.reply')}
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
        {reply.isError && (
          <p role="alert" className="mt-1 px-1 text-[11px] text-red-700">
            {reply.error instanceof Error ? reply.error.message : t('common.error')}
          </p>
        )}
      </div>
    </article>
  )
}
