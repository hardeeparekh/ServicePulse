import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import { Button } from '../../components/Button'
import { StaffShell } from '../../components/StaffShell'
import { Loading, QueryState } from '../../components/QueryState'
import { useAuth } from '../../lib/auth'
import { queryKeys } from '../../lib/queryKeys'
import { useQueueLive } from '../../lib/realtime'
import { LoginForm } from './LoginForm'
import { QueueList } from './QueueList'
import { RoDetail } from './RoDetail'

function Workspace({ devMode, onSignOut }: { devMode: boolean; onSignOut: () => void }) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)
  const me = useQuery({ queryKey: queryKeys.advisorMe, queryFn: advisorApi.me })
  const queue = useQuery({ queryKey: queryKeys.queue, queryFn: advisorApi.queue })
  useQueueLive(me.data?.dealership.id)

  return (
    <StaffShell
      title={t('advisor.title')}
      banner={
        devMode && (
          <p role="note" className="tint-warn px-4 py-1 text-center text-xs">
            {t('advisor.devBanner')}
          </p>
        )
      }
      right={
        <div className="flex items-center gap-3 text-sm text-ink-secondary">
          {me.data && <span>{me.data.display_name} · {me.data.dealership.name}</span>}
          {!devMode && <Button variant="secondary" onClick={onSignOut}>{t('advisor.signOut')}</Button>}
        </div>
      }
    >
      <div className="grid grid-cols-[22rem_1fr] gap-6 p-6">
        <nav aria-label={t('advisor.queue')} className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('advisor.queue')}</h2>
          <QueryState query={queue}>
            {(items) => <QueueList items={items} selectedId={selected} onSelect={setSelected} />}
          </QueryState>
        </nav>
        <section aria-label={t('advisor.detail')}>
          {selected ? <RoDetail key={selected} roId={selected} /> : <p className="p-6 text-sm text-muted">{t('advisor.selectRo')}</p>}
        </section>
      </div>
    </StaffShell>
  )
}

export default function AdvisorPage() {
  const auth = useAuth()
  if (auth.state.status === 'loading') return <Loading />
  if (auth.state.status === 'signed_out') return <LoginForm onSignIn={auth.signIn} />
  return <Workspace devMode={auth.state.status === 'dev'} onSignOut={() => void auth.signOut()} />
}
