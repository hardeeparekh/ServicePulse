import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorMessage } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'
import { currentStepIndex } from '../../lib/stages'
import { JourneyCard } from '../customer/Timeline'
import { MessageBox } from './MessageBox'
import { useAdvisorRefresh } from './useAdvisorRefresh'

/**
 * The customer's journey card, with a draggable car. Dropping the car on a later step asks
 * for confirmation, then moves the RO forward through the normal stage events.
 */
export function StagePanel({ ro }: { ro: AdvisorRoView }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const refresh = useAdvisorRefresh(ro.ro_id)
  const currentIndex = currentStepIndex(ro.timeline)
  const [pending, setPending] = useState<number | null>(null)

  const move = useMutation({
    mutationFn: (index: number) => advisorApi.setStage(ro.ro_id, ro.timeline[index].step),
    onSuccess: async (view) => {
      queryClient.setQueryData(queryKeys.advisorRo(ro.ro_id), view)
      setPending(null)
      await refresh()
    },
  })

  const pick = (index: number) => {
    move.reset()
    setPending(index > currentIndex ? index : null)
  }
  const pendingStep = pending !== null ? ro.timeline[pending]?.step : undefined
  const skipped = pending !== null ? pending - currentIndex - 1 : 0

  return (
    <section aria-label={t('advisor.stage.title')} className="space-y-2">
      <JourneyCard
        steps={ro.timeline}
        stage={ro.stage}
        editing={{ pendingIndex: pending, busy: move.isPending, onPick: pick }}
        overlay={<MessageBox ro={ro} />}
      />

      {pendingStep ? (
        <div role="alertdialog" aria-live="polite" className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-300 bg-brand-50 px-4 py-3 text-sm text-brand-800">
          <span className="flex-1">
            {t('advisor.stage.confirm', { step: t(`timeline.${pendingStep}`) })}
            {skipped > 0 && <span className="block text-xs text-brand-700">{t('advisor.stage.skips', { count: skipped })}</span>}
          </span>
          <Button variant="secondary" onClick={() => setPending(null)} disabled={move.isPending}>
            {t('advisor.stage.cancel')}
          </Button>
          <Button onClick={() => move.mutate(pending!)} disabled={move.isPending}>
            {move.isPending ? t('advisor.stage.moving') : t('advisor.stage.apply')}
          </Button>
        </div>
      ) : (
        <p className="px-1 text-xs text-muted">{t('advisor.stage.hint')}</p>
      )}
      {move.error && <ErrorMessage error={move.error} />}
    </section>
  )
}
