import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import { QueryState } from '../../components/QueryState'
import { StaffShell } from '../../components/StaffShell'
import { queryKeys } from '../../lib/queryKeys'
import { ListIcon, Panel } from '../customer/Timeline'
import { CreateRoForm } from './CreateRoForm'
import { EventPanel } from './EventPanel'
import { ReplayForm } from './ReplayForm'
import { RoCustomerCard } from './RoCustomerCard'
import { MediaUploadPanel } from './MediaUploadPanel'
import { ShopFloor } from './ShopFloor'
import { SimRoList } from './SimRoList'

const POLL_MS = 8000

export default function SimPage() {
  const { t } = useTranslation()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const catalog = useQuery({ queryKey: queryKeys.simCatalog, queryFn: simApi.catalog })
  const ros = useQuery({ queryKey: queryKeys.simRos, queryFn: simApi.ros, refetchInterval: POLL_MS })

  const selected = ros.data?.find((r) => r.ro_id === selectedId)
  const list = ros.data ?? []
  const stats = [
    { label: t('sim.statActive'), value: list.length, icon: '🚗', tint: 'from-brand-50 to-white text-brand-700 ring-brand-100' },
    { label: t('sim.statDelayed'), value: list.filter((r) => r.etd_status === 'late').length, icon: '⏱️', tint: 'from-red-50 to-white text-red-600 ring-red-100' },
    { label: t('sim.statReady'), value: list.filter((r) => r.stage === 'staged').length, icon: '✅', tint: 'from-emerald-50 to-white text-emerald-700 ring-emerald-100' },
  ]

  return (
    <StaffShell title={t('sim.title')} theme="light">
      <QueryState query={catalog}>
        {(cat) => (
          <div className="mx-auto max-w-[1400px] p-6">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-extrabold tracking-tight text-[#0f1f3a]">{t('sim.title')}</h2>
                <p className="mt-1 text-sm text-muted">{t('sim.subtitle')}</p>
              </div>
              <ul className="flex gap-3">
                {stats.map((s) => (
                  <li key={s.label} className={`flex min-w-36 items-center gap-3 rounded-2xl bg-gradient-to-br px-4 py-2.5 shadow-card ring-1 ${s.tint}`}>
                    <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-lg shadow-sm">{s.icon}</span>
                    <span>
                      <span className="block text-2xl font-extrabold leading-none tabular-nums">{s.value}</span>
                      <span className="mt-1 block text-xs font-medium text-ink-secondary">{s.label}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </header>

            <div className="mb-6">
              <ShopFloor ros={list} selectedId={selectedId} onSelect={setSelectedId} />
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)]">
              <div className="space-y-6">
                <CreateRoForm catalog={cat} onCreated={setSelectedId} />
                <ReplayForm dealershipId={cat.dealerships[0].id} />
              </div>
              <div className="space-y-6">
                <Panel
                  title={t('sim.activeRos')}
                  icon={<ListIcon />}
                  actions={<span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">{list.length}</span>}
                >
                  <QueryState query={ros}>
                    {(items) => <SimRoList ros={items} selectedId={selectedId} onSelect={setSelectedId} />}
                  </QueryState>
                </Panel>
                {selected && <EventPanel ro={selected} catalog={cat} />}
              </div>
              <div className="space-y-6 lg:sticky lg:top-[5.5rem] lg:self-start">
                <RoCustomerCard ro={selected} />
                {selected && <MediaUploadPanel key={selected.ro_id} ro={selected} />}
              </div>
            </div>
          </div>
        )}
      </QueryState>
    </StaffShell>
  )
}
