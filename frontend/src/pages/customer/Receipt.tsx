import { useTranslation } from 'react-i18next'
import type { EstimateLineView } from '../../api/types'
import { Card } from '../../components/Card'
import { formatCents } from '../../lib/format'

export function Receipt({ lines }: { lines: EstimateLineView[] }) {
  const { t, i18n } = useTranslation()
  if (lines.length === 0) return null
  return (
    <Card title={t('receipt.title')}>
      <ul className="divide-y divide-line">
        {lines.map((line) => (
          <li key={line.id} className="flex items-start justify-between gap-3 py-2">
            <div>
              <p className="text-sm font-medium text-ink">{line.description}</p>
              <p className="text-xs text-muted">{t(`receipt.status.${line.status}`)}</p>
            </div>
            <p className={`text-sm ${line.status === 'approved' || line.status === 'completed' ? 'font-semibold text-ink' : 'text-muted'}`}>
              {formatCents(line.total_cents, i18n.language)}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  )
}
