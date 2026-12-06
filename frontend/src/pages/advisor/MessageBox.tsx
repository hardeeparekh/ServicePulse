import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorMessage, AdvisorRoView } from '../../api/types'
import { formatCents, formatWindow } from '../../lib/format'
import { pendingMessages } from './pendingMessages'
import { useAdvisorRefresh } from './useAdvisorRefresh'

const DOT: Partial<Record<AdvisorMessage['kind'], string>> = {
  delay: 'bg-amber-500',
  estimate: 'bg-sky-500',
  ready: 'bg-emerald-500',
}

/**
 * Every SMS waiting on the advisor, one at a time, pinned inside the journey scene.
 * Replaces the old "Messages to review" list: Send, Hold and Call instead all live here.
 */
export function MessageBox({ ro }: { ro: AdvisorRoView }) {
  const { t, i18n } = useTranslation()
  const refresh = useAdvisorRefresh(ro.ro_id)
  const messages = pendingMessages(ro)
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  // Edited text per message id; missing means "use the draft as written".
  const [edits, setEdits] = useState<Record<string, string>>({})

  const act = useMutation({
    mutationFn: ({ id, action, text }: { id: string; action: 'send' | 'hold' | 'call'; text?: string }) =>
      action === 'send' ? advisorApi.send(id, text) : action === 'hold' ? advisorApi.hold(id) : advisorApi.callInstead(id),
    onSuccess: async (_, { id }) => {
      setOpen(false)
      setEdits((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      await refresh()
    },
  })

  if (messages.length === 0) return null
  const i = Math.min(index, messages.length - 1)
  const message = messages[i]
  const original = (ro.customer.language === 'es' ? message.draft_es : null) ?? message.draft_en
  const text = edits[message.id] ?? original
  const edited = text !== original
  const setText = (value: string) => {
    act.reset()
    setEdits((prev) => ({ ...prev, [message.id]: value }))
  }
  const undo = () =>
    setEdits((prev) => {
      const next = { ...prev }
      delete next[message.id]
      return next
    })
  const go = (step: number) => {
    act.reset()
    setOpen(false)
    setIndex((i + step + messages.length) % messages.length)
  }

  return (
    <div role="region" aria-label={t('advisor.messages')} className="rounded-xl border border-white bg-white/95 p-2.5 text-[#0f1f3a] shadow-lg backdrop-blur">
      <div className="flex items-center gap-1.5">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[message.kind] ?? 'bg-brand-500'}`} />
        <p className="text-xs font-bold">{t(`messageKind.${message.kind}`)}</p>
        {message.status === 'held' && (
          <span className="rounded bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">{t('messageStatus.held')}</span>
        )}
        {messages.length > 1 && (
          <span className="ml-auto flex items-center gap-0.5 text-[10px] font-medium text-slate-500">
            <button type="button" onClick={() => go(-1)} aria-label={t('advisor.box.prev')} className="rounded px-1 text-sm leading-none hover:bg-slate-100">‹</button>
            {t('advisor.box.count', { n: i + 1, total: messages.length })}
            <button type="button" onClick={() => go(1)} aria-label={t('advisor.box.next')} className="rounded px-1 text-sm leading-none hover:bg-slate-100">›</button>
          </span>
        )}
      </div>

      <p className="mt-1 text-xs leading-snug text-slate-600">{summary(message, ro, t, i18n.language)}</p>
      {message.hold_reason && (
        <p className="mt-1 rounded bg-red-50 px-1.5 py-1 text-[11px] leading-snug text-red-700">
          {t('advisor.holdReason')}: {message.hold_reason}
        </p>
      )}
      {open && (
        <div className="mt-1.5">
          <label htmlFor={`box-${message.id}`} className="sr-only">
            {t('advisor.messageText', { language: ro.customer.language.toUpperCase() })}
          </label>
          <textarea
            id={`box-${message.id}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            className="block w-full resize-y rounded-md border border-slate-300 bg-white p-1.5 text-[11px] leading-snug text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
          {edited && (
            <p className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500">
              {t('advisor.box.edited')}
              <button type="button" onClick={undo} className="font-medium text-brand-700 hover:underline">
                {t('advisor.box.undo')}
              </button>
            </p>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          onClick={() => act.mutate({ id: message.id, action: 'send', text: edited ? text.trim() : undefined })}
          disabled={act.isPending || !text.trim()}
          className="rounded-md bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {act.isPending && act.variables?.action === 'send' ? t('advisor.box.sending') : t('advisor.send')}
        </button>
        {message.status !== 'held' && (
          <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: message.id, action: 'hold' })} className="text-[11px] font-medium text-slate-600 hover:underline disabled:opacity-60">
            {t('advisor.hold')}
          </button>
        )}
        <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: message.id, action: 'call' })} className="text-[11px] font-medium text-slate-600 hover:underline disabled:opacity-60">
          {t('advisor.callInstead')}
        </button>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="ml-auto text-[11px] font-medium text-brand-700 hover:underline">
          {open ? t('advisor.box.close') : t('advisor.box.edit')}
        </button>
      </div>
      {act.isError && <p role="alert" className="mt-1 text-[11px] text-red-700">{act.error instanceof Error ? act.error.message : t('common.error')}</p>}
    </div>
  )
}

/** One short line per kind, so the advisor knows what the SMS is without reading it. */
function summary(m: AdvisorMessage, ro: AdvisorRoView, t: TFunction, locale: string): string {
  if (m.kind === 'delay') {
    const { window_start: s, window_end: e } = ro.etd
    return s && e ? t('advisor.box.delay', { window: formatWindow(s, e, t('etd.to'), locale) }) : t('advisor.box.delayNoWindow')
  }
  if (m.kind === 'estimate') {
    const line = ro.all_lines.find((l) => l.id === m.estimate_line_id)
    return line ? t('advisor.box.estimate', { item: line.description, total: formatCents(line.total_cents, locale) }) : t('advisor.box.estimateNoLine')
  }
  return t(`advisor.box.${m.kind}`)
}
