import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import { Card } from '../../components/Card'
import { QueryState } from '../../components/QueryState'
import { formatDateTime } from '../../lib/format'
import { queryKeys } from '../../lib/queryKeys'

const POLL_MS = 3000

export function OutboxPanel() {
  const { t, i18n } = useTranslation()
  const query = useQuery({ queryKey: queryKeys.simOutbox, queryFn: () => simApi.outbox(50), refetchInterval: POLL_MS })
  return (
    <Card title={t('sim.outbox')}>
      <QueryState query={query}>
        {({ messages }) =>
          messages.length === 0 ? (
            <p className="text-sm text-muted">{t('sim.outboxEmpty')}</p>
          ) : (
            <ul aria-live="polite" className="space-y-2">
              {messages.map((m) => (
                <li key={m.id} className="rounded-lg bg-surface p-2 text-sm">
                  <p className="text-xs text-muted">
                    {m.to} · {m.kind} · {m.status}
                    {m.sent_at && ` · ${formatDateTime(m.sent_at, i18n.language)}`}
                  </p>
                  <p className="text-ink">{m.text}</p>
                </li>
              ))}
            </ul>
          )
        }
      </QueryState>
    </Card>
  )
}
