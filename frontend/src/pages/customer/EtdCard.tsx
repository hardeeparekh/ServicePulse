import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerRoView, PickupChoice } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorMessage } from '../../components/QueryState'
import { StatusPill } from '../../components/StatusPill'
import { formatTime, formatWindow, todayAt } from '../../lib/format'
import { ClockIcon, InfoIcon, Panel } from './Timeline'
import { useCustomerCache } from './useCustomerCache'

export function EtdCard({ view, token }: { view: CustomerRoView; token: string }) {
  const { t, i18n } = useTranslation()
  const setView = useCustomerCache(token)
  const [pickingSlot, setPickingSlot] = useState(false)
  const [slot, setSlot] = useState('17:00')
  const locale = i18n.language
  const { etd, delay } = view

  const pickup = useMutation({
    mutationFn: (vars: { choice: PickupChoice; slot_at?: string }) => customerApi.pickup(token, vars),
    onSuccess: (next) => {
      setView(next)
      setPickingSlot(false)
    },
  })

  const windowText = etd.window_start && etd.window_end
    ? t('etd.pickup', { window: formatWindow(etd.window_start, etd.window_end, t('etd.to'), locale) })
    : t('etd.pickupPending')

  return (
    <Panel title={t('track.pickupTitle')} icon={<ClockIcon className="h-5 w-5" />} className="bg-gradient-to-br from-white to-[#effaf6]">
      <div className="flex items-end justify-between gap-2">
        <p className="text-3xl font-bold tracking-tight text-ink">
          {formatTime(etd.window_end ?? view.promise_at, locale)}
          <span className="ml-2 text-sm font-medium text-muted">{t('track.today')}</span>
        </p>
        <StatusPill status={etd.status} />
      </div>
      <p className="mt-2 text-sm font-medium text-ink-secondary">{windowText}</p>
      <p className="text-xs text-muted">{t('etd.promised', { time: formatTime(view.promise_at, locale) })}</p>
      <p className="mt-3 flex items-start gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">
        <InfoIcon />
        {t('track.pickupNote')}
      </p>

      {delay.active && (
        <div className="mt-4 rounded-lg bg-warn-bg p-3">
          {delay.message && <p className="text-sm text-warn-fg">{delay.message}</p>}
          {delay.chosen ? (
            <p role="status" className="mt-3 rounded-md bg-surface-raised p-2 text-sm font-medium text-brand-700">
              {t('etd.confirmed', { choice: t(`pickup.${delay.chosen}`, { defaultValue: delay.chosen }) })}
            </p>
          ) : (
            <>
              <p className="mt-3 text-sm font-medium text-ink">{t('etd.chooseOption')}</p>
              <div className="mt-2 grid gap-2">
                {delay.options.map((choice) => (
                  <Button
                    key={choice}
                    variant="secondary"
                    size="lg"
                    disabled={pickup.isPending}
                    onClick={() => (choice === 'new_slot' ? setPickingSlot(true) : pickup.mutate({ choice }))}
                  >
                    {t(`pickup.${choice}`)}
                  </Button>
                ))}
              </div>
              {pickingSlot && (
                <div className="mt-3 flex items-end gap-2">
                  <label className="flex-1 text-sm text-ink-secondary">
                    {t('etd.slotLabel')}
                    <input
                      type="time"
                      value={slot}
                      onChange={(e) => setSlot(e.target.value)}
                      className="mt-1 block min-h-12 w-full rounded-lg border border-line-strong px-3"
                    />
                  </label>
                  <Button size="lg" disabled={!slot || pickup.isPending} onClick={() => pickup.mutate({ choice: 'new_slot', slot_at: todayAt(slot) })}>
                    {t('etd.slotConfirm')}
                  </Button>
                </div>
              )}
            </>
          )}
          {pickup.isError && <div className="mt-2"><ErrorMessage error={pickup.error} /></div>}
        </div>
      )}
    </Panel>
  )
}
