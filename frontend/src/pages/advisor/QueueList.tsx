import { useTranslation } from 'react-i18next'
import type { AttentionBadge, QueueItem } from '../../api/types'
import { StatusPill } from '../../components/StatusPill'

const BADGE_STYLES: Record<AttentionBadge, string> = {
  held: 'tint-danger',
  question: 'tint-info',
  spec_mismatch: 'tint-warn',
  frustration: 'tint-danger',
  decision_wait: 'tint-warn',
  delay: 'bg-surface-muted text-ink',
}

interface QueueListProps {
  items: QueueItem[]
  selectedId: string | null
  onSelect: (roId: string) => void
}

export function QueueList({ items, selectedId, onSelect }: QueueListProps) {
  const { t } = useTranslation()
  if (items.length === 0) return <p className="p-4 text-sm text-muted">{t('advisor.queueEmpty')}</p>

  return (
    <ul className="space-y-2" aria-label={t('advisor.queue')}>
      {items.map((item) => (
        <li key={item.ro_id}>
          <button
            type="button"
            onClick={() => onSelect(item.ro_id)}
            aria-current={item.ro_id === selectedId ? 'true' : undefined}
            className={`w-full rounded-xl border p-3 text-left shadow-sm transition-colors ${
              item.ro_id === selectedId ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/15' : 'border-line/70 bg-white hover:border-brand-200 hover:bg-[#f7fcfa]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-ink">{item.ro_number}</span>
              <StatusPill status={item.etd.status} />
            </div>
            <p className="text-sm text-ink-secondary">
              {item.customer_first_name} · {item.vehicle}
            </p>
            <p className="text-xs text-muted">{t(`stage.${item.stage}`)}</p>
            {item.attention.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1">
                {item.attention.map((badge) => (
                  <li key={badge} className={`rounded-md px-2 py-0.5 text-xs font-medium ${BADGE_STYLES[badge]}`}>
                    {badge === 'decision_wait'
                      ? t('attention.decision_wait', { minutes: item.decision_waiting_minutes ?? 0 })
                      : t(`attention.${badge}`)}
                  </li>
                ))}
              </ul>
            )}
          </button>
        </li>
      ))}
    </ul>
  )
}
