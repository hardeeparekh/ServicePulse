import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import type { EventResult, SimCatalog, SimRoSummary } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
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
    <Card title={t('sim.events', { ro: ro.ro_number })}>
      <p className="mb-3 text-sm text-ink-secondary">{t('sim.currentStage', { stage: t(`stage.${ro.stage}`) })}</p>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
        {ACTIONS.map((action) => (
          <Button
            key={action.type}
            variant={openForm === action.form && action.form ? 'primary' : 'secondary'}
            disabled={post.isPending || !isEventValid(action.type, ro.stage)}
            onClick={() => (action.form ? setOpenForm(action.form) : run(action, action.payload ?? {}))}
          >
            {t(`sim.action.${action.type}`)}
            <span className="ml-1 text-xs opacity-70">({t(`sim.source.${EVENT_RULES[action.type].source}`)})</span>
          </Button>
        ))}
      </div>

      {openForm && (
        <div className="mt-4 rounded-lg border border-line p-3">
          {openForm === 'mpi' && <MpiForm catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
          {openForm === 'estimate' && <EstimateForm catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
          {openForm === 'parts_hold' && <PartsForm withEta catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
          {openForm === 'parts_arrived' && <PartsForm withEta={false} catalog={catalog} busy={post.isPending} onSubmit={submitForm} />}
        </div>
      )}

      {post.isError && <div className="mt-3"><ErrorMessage error={post.error} /></div>}
      {last && !post.isError && (
        <p role="status" className="mt-3 rounded-lg bg-brand-500/10 p-2 text-sm text-brand-700">
          {t('sim.result', { stage: t(`stage.${last.stage}`), etd: t(`etd.status.${last.etd.status}`), count: last.messages_created })}
          {last.duplicate && ` ${t('sim.duplicate')}`}
        </p>
      )}
    </Card>
  )
}
