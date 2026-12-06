import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerQuestion, CustomerRoView } from '../../api/types'
import { formatTime } from '../../lib/format'
import { queryKeys } from '../../lib/queryKeys'

type Tone = 'customer' | 'auto' | 'advisor'

/** One chat bubble. The customer's own messages sit on the right, replies on the left. */
function Bubble({ who, tone, children }: { who: string; tone: Tone; children: ReactNode }) {
  const styles: Record<Tone, string> = {
    customer: 'ml-auto rounded-br-sm bg-brand-600 text-white',
    auto: 'rounded-bl-sm bg-white text-slate-600 ring-1 ring-slate-200',
    advisor: 'rounded-bl-sm bg-brand-50 text-slate-800 ring-1 ring-brand-200',
  }
  const label: Record<Tone, string> = { customer: 'text-white/85', auto: 'text-slate-400', advisor: 'text-brand-700' }
  return (
    <p className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm ${styles[tone]}`}>
      <span className={`font-semibold ${label[tone]}`}>{who}: </span>
      {children}
    </p>
  )
}

function ResolveControl({ token, questionId }: { token: string; questionId: string }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)

  const resolve = useMutation({
    mutationFn: () => customerApi.resolveQuestion(token, questionId),
    onSuccess: () => {
      client.setQueryData<CustomerRoView>(queryKeys.customer(token), (view) =>
        view ? { ...view, questions: view.questions.filter((q) => q.id !== questionId) } : view,
      )
      return client.invalidateQueries({ queryKey: queryKeys.customer(token) })
    },
  })

  if (resolve.isError) {
    return <span role="alert" className="text-danger-fg">{t('common.error')}</span>
  }
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold text-ink-secondary ring-1 ring-line hover:bg-ok-bg hover:text-ok-fg hover:ring-ok-fg/30"
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M2.5 6.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t('ask.resolve')}
      </button>
    )
  }
  return (
    <span role="group" aria-label={t('ask.resolveConfirm')} className="inline-flex items-center gap-1.5">
      <span className="text-ink-secondary">{t('ask.resolveConfirm')}</span>
      <button
        type="button"
        disabled={resolve.isPending}
        onClick={() => resolve.mutate()}
        className="rounded-full bg-danger-strong px-2 py-0.5 font-semibold text-white hover:brightness-110 disabled:opacity-60"
      >
        {t('ask.resolveYes')}
      </button>
      <button
        type="button"
        disabled={resolve.isPending}
        onClick={() => setConfirming(false)}
        className="rounded-full px-2 py-0.5 font-semibold text-ink-secondary ring-1 ring-line hover:bg-surface-muted"
      >
        {t('ask.resolveCancel')}
      </button>
    </span>
  )
}

function Thread({ q, token }: { q: CustomerQuestion; token: string }) {
  const { t, i18n } = useTranslation()
  const waiting = q.handoff && !q.advisor_reply
  return (
    <li className="space-y-1.5">
      <Bubble who={t('ask.customer')} tone="customer">{q.question}</Bubble>
      {q.answer && <Bubble who={t('ask.autoReply')} tone="auto">{q.answer}</Bubble>}
      {q.advisor_reply && <Bubble who={t('ask.advisor')} tone="advisor">{q.advisor_reply}</Bubble>}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
        <span>
          {formatTime(q.created_at, i18n.language)}
          {waiting && <span className="ml-2 font-medium text-brand-700">· {t('ask.handoff')}</span>}
        </span>
        <ResolveControl token={token} questionId={q.id} />
      </div>
    </li>
  )
}

/**
 * Questions as a chat: a round button in the corner opens a fixed-size chat window with every
 * question and answer (oldest at the top, like a messenger) and a box to ask a new one.
 * Links to #ask (sidebar, "Ask your advisor") open it too.
 */
export function AskChat({ token, questions, advisorName }: { token: string; questions: CustomerQuestion[]; advisorName?: string }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [open, setOpen] = useState(() => window.location.hash === '#ask')
  const [text, setText] = useState('')
  const titleId = useId()
  const listEnd = useRef<HTMLLIElement>(null)
  const waiting = questions.filter((q) => q.handoff && !q.advisor_reply).length

  const ask = useMutation({
    mutationFn: (question: string) => customerApi.ask(token, question),
    onSuccess: () => {
      setText('')
      return client.invalidateQueries({ queryKey: queryKeys.customer(token) })
    },
  })

  const close = () => {
    setOpen(false)
    if (window.location.hash === '#ask') history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  // Sidebar "Questions" and Quick info "Ask your advisor" link to #ask: open the chat instead of jumping.
  useEffect(() => {
    const onHash = () => window.location.hash === '#ask' && setOpen(true)
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // Keep the newest message in view.
  useEffect(() => {
    if (open) listEnd.current?.scrollIntoView({ block: 'end' })
  }, [open, questions.length])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const question = text.trim()
    if (question && !ask.isPending) ask.mutate(question)
  }

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-labelledby={titleId}
          className="fixed bottom-24 right-4 z-40 flex h-[520px] max-h-[calc(100vh-8rem)] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl bg-white text-[#0f1f3a] shadow-2xl ring-1 ring-black/10 sm:right-6"
        >
          <header className="flex items-center gap-3 bg-gradient-to-r from-brand-600 to-brand-700 px-4 py-3 text-white">
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="truncate text-sm font-semibold">{t('ask.chatTitle')}</h2>
              <p className="truncate text-xs text-white/80">{advisorName ? t('ask.chatWith', { name: advisorName }) : t('ask.label')}</p>
            </div>
            <button type="button" onClick={close} aria-label={t('ask.close')} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          <ul aria-live="polite" className="flex-1 space-y-5 overflow-y-auto bg-[#f4f7f9] px-4 py-4">
            {questions.length === 0 ? (
              <li className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-500">{t('ask.empty')}</li>
            ) : (
              questions.map((q) => <Thread key={q.id} q={q} token={token} />)
            )}
            <li ref={listEnd} aria-hidden />
          </ul>

          <form onSubmit={submit} className="border-t border-slate-200 bg-white p-3">
            {ask.isError && (
              <p role="alert" className="mb-2 text-xs text-red-700">{ask.error instanceof Error ? ask.error.message : t('common.error')}</p>
            )}
            <div className="flex items-end gap-2">
              <label htmlFor="ask-box" className="sr-only">{t('ask.label')}</label>
              <textarea
                id="ask-box"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) submit(e)
                }}
                rows={1}
                placeholder={t('ask.placeholder')}
                className="max-h-28 min-h-10 flex-1 resize-none rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
              <button
                type="submit"
                disabled={ask.isPending || !text.trim()}
                aria-label={t('ask.send')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </button>
            </div>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-label={t('ask.openChat')}
        className="fixed bottom-6 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-xl shadow-brand-900/30 transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 sm:right-6"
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
        {waiting > 0 && !open && (
          <span aria-hidden className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold leading-none ring-2 ring-white">
            {waiting > 9 ? '9+' : waiting}
          </span>
        )}
      </button>
    </>
  )
}
