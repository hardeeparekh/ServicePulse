import { useTranslation } from 'react-i18next'
import type { CustomerRoView } from '../../api/types'
import { Card } from '../../components/Card'
import { MediaThumb } from '../../components/MediaThumb'

/** Photos and videos of parts the advisor shared: old part, new part or damage found. */
export function MediaCard({ view }: { view: CustomerRoView }) {
  const { t } = useTranslation()
  const items = view.media ?? []
  if (items.length === 0) return null
  const lineById = new Map(view.lines.map((l) => [l.id, l]))

  return (
    <Card title={t('media.title')}>
      <p className="text-sm text-ink-secondary">{t('media.subtitle')}</p>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((m) => {
          const line = m.estimate_line_id ? lineById.get(m.estimate_line_id) : undefined
          return (
            <li key={m.id} className="space-y-1">
              <MediaThumb item={m} alt={m.caption ?? line?.description ?? ''} openLabel={t('media.open')} />
              {m.caption && <p className="text-sm font-medium text-ink">{m.caption}</p>}
              {line && <p className="text-xs text-muted">{line.description}</p>}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
