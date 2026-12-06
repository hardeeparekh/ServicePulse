import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import { Card } from '../../components/Card'
import { QueryState } from '../../components/QueryState'
import { StaffShell } from '../../components/StaffShell'
import { queryKeys } from '../../lib/queryKeys'
import { CreateRoForm } from './CreateRoForm'
import { EventPanel } from './EventPanel'
import { ReplayForm } from './ReplayForm'
import { RoCustomerCard } from './RoCustomerCard'
import { SimRoList } from './SimRoList'

const POLL_MS = 3000

export default function SimPage() {
  const { t } = useTranslation()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const catalog = useQuery({ queryKey: queryKeys.simCatalog, queryFn: simApi.catalog })
  const ros = useQuery({ queryKey: queryKeys.simRos, queryFn: simApi.ros, refetchInterval: POLL_MS })

  const selected = ros.data?.find((r) => r.ro_id === selectedId)

  return (
    <StaffShell title={t('sim.title')}>
      <QueryState query={catalog}>
        {(cat) => (
          <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-3">
            <div className="space-y-4">
              <CreateRoForm catalog={cat} onCreated={setSelectedId} />
              <ReplayForm dealershipId={cat.dealerships[0].id} />
            </div>
            <div className="space-y-4">
              <Card title={t('sim.activeRos')}>
                <QueryState query={ros}>
                  {(list) => <SimRoList ros={list} selectedId={selectedId} onSelect={setSelectedId} />}
                </QueryState>
              </Card>
              {selected && <EventPanel ro={selected} catalog={cat} />}
            </div>
            <div className="space-y-4">
              <RoCustomerCard ro={selected} />
            </div>
          </div>
        )}
      </QueryState>
    </StaffShell>
  )
}
