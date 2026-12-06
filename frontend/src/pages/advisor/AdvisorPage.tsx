import { useState } from 'react'
import { Car } from '../customer/Timeline'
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
      theme="light"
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
        {/* The queue keeps its own scroll and stays in view while the detail panel scrolls. */}
        <nav
          aria-label={t('advisor.queue')}
          className="sticky top-[5.5rem] flex max-h-[calc(100vh-7.5rem)] flex-col self-start overflow-hidden rounded-2xl border border-line/70 bg-white/80 shadow-card backdrop-blur"
        >
          <h2 className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 text-sm font-semibold uppercase tracking-wide text-muted">
            {t('advisor.queue')}
            {queue.data && (
              <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium normal-case tracking-normal text-ink-secondary">
                {queue.data.length}
              </span>
            )}
          </h2>
          <div className="sp-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            <QueryState query={queue}>
              {(items) => <QueueList items={items} selectedId={selected} onSelect={setSelected} />}
            </QueryState>
          </div>
        </nav>
        {/* bottom padding keeps the last row clear of the floating chat button */}
        <section aria-label={t('advisor.detail')} className="pb-20">
          {selected ? <RoDetail key={selected} roId={selected} /> : <EmptyDetail />}
        </section>
      </div>
    </StaffShell>
  )
}

/** Shown until an RO is picked: a small idling car on a road, centred in the empty panel. */
function EmptyDetail() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-[calc(100vh-7.5rem)] flex-col items-center justify-center rounded-2xl border border-dashed border-brand-200 bg-white/50 px-6 text-center">
      <div aria-hidden className="relative w-56">
        <div className="mx-auto w-36 drop-shadow-lg">
          <Car />
        </div>
        <div className="mt-1 h-2 rounded-full bg-slate-300/70" />
        <div className="absolute inset-x-6 bottom-[3px] border-t-2 border-dashed border-white/90" />
      </div>
      <h2 className="mt-6 text-lg font-semibold text-[#0f1f3a]">{t('advisor.emptyTitle')}</h2>
      <p className="mt-1 max-w-xs text-sm text-muted">{t('advisor.selectRo')}</p>
    </div>
  )
}

export default function AdvisorPage() {
  const auth = useAuth()
  if (auth.state.status === 'loading') return <Loading />
  if (auth.state.status === 'signed_out') return <LoginForm onSignIn={auth.signIn} />
  return <Workspace devMode={auth.state.status === 'dev'} onSignOut={() => void auth.signOut()} />
}
