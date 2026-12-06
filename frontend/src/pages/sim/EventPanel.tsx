import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import type { EventResult, SimCatalog, SimRoSummary } from '../../api/types'
import { FlagIcon, Panel } from '../customer/Timeline'
import { ErrorMessage } from '../../components/QueryState'
import { EVENT_RULES, isEventValid } from '../../lib/stages'
import { queryKeys } from '../../lib/queryKeys'
import { EstimateForm, MpiForm, PartsForm } from './EventForms'

type EventKey = keyof typeof EVENT_RULES
type FormKind = 'mpi' | 'estimate' | 'parts_hold' | 'parts_arrived'

interface ActionDef {
  type: EventKey
  form?: FormKind
  payload?: Record<string, unknown>
}

/** Realistic order of a visit. */
const ACTIONS: ActionDef[] = [
  { type: 'bay_assigned', payload: { bay: 'B3' } },
  { type: 'tech_clock_on', payload: {} },
  { type: 'tech_clock_off', payload: {} },
  { type: 'mpi_uploaded', form: 'mpi' },
  { type: 'estimate_created', form: 'estimate' },
  { type: 'parts_hold', form: 'parts_hold' },
  { type: 'parts_arrived', form: 'parts_arrived' },
  { type: 'repair_started', payload: {} },
  { type: 'qc_passed', payload: {} },
  { type: 'vehicle_staged', payload: {} },
  { type: 'vehicle_picked_up', payload: {} },
  { type: 'ro_closed', payload: {} },
]

export function EventPanel({ ro, catalog }: { ro: SimRoSummary; catalog: SimCatalog }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [openForm, setOpenForm] = useState<FormKind | null>(null)
  const [last, setLast] = useState<EventResult | null>(null)

  const post = useMutation({
    mutationFn: (vars: { type: EventKey; payload: Record<string, unknown> }) =>
      simApi.event({
        ro_id: ro.ro_id, event_type: vars.type, source: EVENT_RULES[vars.type].source,
        idempotency_key: crypto.randomUUID(), payload: vars.payload,
      }),
    onSuccess: async (result) => {
      setLast(result)
      setOpenForm(null)
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.simRos }),
        client.invalidateQueries({ queryKey: queryKeys.simOutbox }),
      ])
    },
  })

  const run = (action: ActionDef, payload: Record<string, unknown>) => post.mutate({ type: action.type, payload })
  const formAction = ACTIONS.find((a) => a.form === openForm)
  const submitForm = (payload: Record<string, unknown>) => {
    if (formAction) run(formAction, payload)
  }

  return (
    <Panel
      title={t('sim.events', { ro: ro.ro_number })}
      icon={<FlagIcon />}
      actions={
        <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
          {t('sim.currentStage', { stage: t(`stage.${ro.stage}`) })}
        </span>
      }
    >
      <p className="-mt-2 mb-3 text-xs text-muted">{t('sim.eventsHint')}</p>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
        {ACTIONS.map((action) => {
          const valid = isEventValid(action.type, ro.stage)
          const active = !!action.form && openForm === action.form
          return (
            <button
              key={action.type}
              type="button"
              disabled={post.isPending || !valid}
              onClick={() => (action.form ? setOpenForm(action.form) : run(action, action.payload ?? {}))}
              className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed ${
                active
                  ? 'border-brand-600 bg-brand-600 text-white shadow-md shadow-brand-500/20'
                  : valid
                    ? 'border-brand-300 bg-white text-ink hover:border-brand-500 hover:bg-brand-50'
                    : 'border-line/60 bg-surface-muted/60 text-muted opacity-60'
              }`}
            >
              <span className="text-sm font-semibold leading-tight">{t(`sim.action.${action.type}`)}</span>
              <span className={`text-[11px] ${active ? 'text-white/80' : 'text-muted'}`}>{t(`sim.source.${EVENT_RULES[action.type].source}`)}</span>
            </button>
          )
        })}
      </div>

      {openForm && (
        <div className="mt-4 rounded-xl border border-brand-200 bg-[#f7fcfa] p-4">
          {openForm === 'mpi' && <MpiForm catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
          {openForm === 'estimate' && <EstimateForm catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
          {openForm === 'parts_hold' && <PartsForm withEta catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
          {openForm === 'parts_arrived' && <PartsForm withEta={false} catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
        </div>
      )}

      {post.isError && <div className="mt-3"><ErrorMessage error={post.error} /></div>}
      {last && !post.isError && (
        <p role="status" className="mt-3 rounded-xl bg-ok-bg px-3 py-2 text-sm text-ok-fg">
          {t('sim.result', { stage: t(`stage.${last.stage}`), etd: t(`etd.status.${last.etd.status}`), count: last.messages_created })}
          {last.duplicate && ` ${t('sim.duplicate')}`}
        </p>
      )}
    </Panel>
  )
}
