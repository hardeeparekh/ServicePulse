import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView } from '../../api/types'
import { QueryState } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'
import { useRoLive } from '../../lib/realtime'
import { EtdPanel } from './EtdPanel'
import { FindingsTable } from './FindingsTable'
import { LinesTable } from './LinesTable'
import { MessageCard } from './MessageCard'
import { QuestionCard } from './QuestionCard'

function RoBody({ ro }: { ro: AdvisorRoView }) {
  const { t } = useTranslation()
  const actionable = ro.messages.filter((m) => m.status === 'draft' || m.status === 'held')
  const vehicle = [ro.vehicle.year, ro.vehicle.make, ro.vehicle.model].filter(Boolean).join(' ')

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold text-ink">
            {ro.ro_number} · {ro.customer.first_name} {ro.customer.last_name ?? ''}
          </h2>
          <span className="text-sm font-medium text-ink-secondary">
            {t(`stage.${ro.stage}`)} · {ro.customer.language.toUpperCase()}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-line bg-surface-raised p-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted">{t('sim.vehicleNumber')}</dt>
            <dd className="font-medium text-ink">{ro.vehicle.vehicle_number || vehicle || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('sim.email')}</dt>
            <dd className="break-all font-medium text-ink">{ro.customer.email || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('sim.phoneLabel')}</dt>
            <dd className="font-medium text-ink">{ro.customer.phone_e164 || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('sim.vehicle')}</dt>
            <dd className="font-medium text-ink">{vehicle || '—'}</dd>
          </div>
        </dl>
      </header>

      {actionable.length > 0 && (
        <section aria-label={t('advisor.messages')} className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('advisor.messages')}</h3>
          {actionable.map((m) => (
            <MessageCard key={m.id} message={m} language={ro.customer.language} roId={ro.ro_id} />
          ))}
        </section>
      )}

      {ro.open_questions.length > 0 && (
        <section aria-label={t('advisor.questions')} className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('advisor.questions')}</h3>
          {ro.open_questions.map((q) => (
            <QuestionCard key={q.id} question={q} roId={ro.ro_id} />
          ))}
        </section>
      )}

      <FindingsTable findings={ro.findings} />
      <EtdPanel ro={ro} />
      <LinesTable lines={ro.all_lines} />
    </div>
  )
}

export function RoDetail({ roId }: { roId: string }) {
  const query = useQuery({ queryKey: queryKeys.advisorRo(roId), queryFn: () => advisorApi.ro(roId) })
  useRoLive(roId)
  return <QueryState query={query}>{(ro) => <RoBody ro={ro} />}</QueryState>
}
