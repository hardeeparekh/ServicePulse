import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView } from '../../api/types'
import { Disclosure } from '../../components/Disclosure'
import { QueryState } from '../../components/QueryState'
import { formatDateTime } from '../../lib/format'
import { queryKeys } from '../../lib/queryKeys'
import { useRoLive } from '../../lib/realtime'
import { EtdPanel } from './EtdPanel'
import { FindingsTable } from './FindingsTable'
import { LinesTable } from './LinesTable'
import { MessageCard } from './MessageCard'
import { QuestionCard } from './QuestionCard'

function RoBody({ ro }: { ro: AdvisorRoView }) {
  const { t, i18n } = useTranslation()
  const actionable = ro.messages.filter((m) => m.status === 'draft' || m.status === 'held')
  const vehicle = [ro.vehicle.year, ro.vehicle.make, ro.vehicle.model].filter(Boolean).join(' ')

  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-xl font-bold text-ink">
          {ro.ro_number} · {ro.customer.first_name} {ro.customer.last_name ?? ''}
        </h2>
        <p className="text-sm text-ink-secondary">
          {[vehicle, t(`stage.${ro.stage}`), ro.customer.email, ro.customer.phone_e164, ro.customer.language.toUpperCase()]
            .filter(Boolean)
            .join(' · ')}
        </p>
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

      <Disclosure title={t('advisor.auditLog')}>
        <ul className="space-y-1 text-sm">
          {ro.audit.map((a) => (
            <li key={a.id}>
              <span className="text-muted">{formatDateTime(a.created_at, i18n.language)}</span> · {a.actor_type} · {a.action}
            </li>
          ))}
        </ul>
      </Disclosure>

      <Disclosure title={t('advisor.rawEvents')}>
        <ul className="space-y-2">
          {ro.events.map((e) => (
            <li key={e.id} className="text-xs">
              <p className="font-medium">
                {e.event_type} · {e.source} · {formatDateTime(e.occurred_at, i18n.language)}
              </p>
              <pre className="overflow-x-auto rounded bg-surface-muted p-2">{JSON.stringify(e.payload, null, 2)}</pre>
            </li>
          ))}
        </ul>
      </Disclosure>
    </div>
  )
}

export function RoDetail({ roId }: { roId: string }) {
  const query = useQuery({ queryKey: queryKeys.advisorRo(roId), queryFn: () => advisorApi.ro(roId) })
  useRoLive(roId)
  return <QueryState query={query}>{(ro) => <RoBody ro={ro} />}</QueryState>
}
