import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'

export function ReplayForm({ dealershipId }: { dealershipId: string }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [count, setCount] = useState(5)
  const [speed, setSpeed] = useState(10)

  const replay = useMutation({
    mutationFn: () => simApi.replayDay({ dealership_id: dealershipId, ro_count: count, speed }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.simRos }),
  })

  const field = 'mt-1 block w-full rounded-lg border border-line-strong p-2 text-sm'

  return (
    <Card title={t('sim.replay')}>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm text-ink-secondary">
          {t('sim.roCount')}
          <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Number(e.target.value))} className={field} />
        </label>
        <label className="text-sm text-ink-secondary">
          {t('sim.speed')}
          <input type="number" min={1} max={100} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className={field} />
        </label>
      </div>
      <Button className="mt-3" block disabled={replay.isPending} onClick={() => replay.mutate()}>
        {t('sim.replayStart')}
      </Button>
      {replay.isSuccess && <p role="status" className="mt-2 text-sm text-brand-700">{t('sim.replayStarted', { count: replay.data.ro_ids.length })}</p>}
      {replay.isError && <div className="mt-2"><ErrorMessage error={replay.error} /></div>}
    </Card>
  )
}
