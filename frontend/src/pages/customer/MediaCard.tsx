import { useTranslation } from 'react-i18next'
import type { CustomerRoView } from '../../api/types'
import { Card } from '../../components/Card'
import { MediaGallery } from '../../components/MediaGallery'
import { MediaApproval } from './MediaApproval'
import { WaitingNote } from './WaitingNote'

/** Photos and videos of parts the advisor shared: old part, new part or damage found.
 * Items for a repair still awaiting the customer's decision are shown inside that repair's decision card instead. */
export function MediaCard({ view, token }: { view: CustomerRoView; token: string }) {
  const { t } = useTranslation()
  const lineById = new Map(view.lines.map((l) => [l.id, l]))
  const items = (view.media ?? []).filter((m) => !m.estimate_line_id || lineById.get(m.estimate_line_id)?.status !== 'sent')
  if (items.length === 0) return null

  return (
    <Card title={t('media.title')}>
      <p className="text-sm text-ink-secondary">{t('media.subtitle')}</p>
      <WaitingNote items={items} />
      <div className="mt-3">
        <MediaGallery
          items={items}
          title={t('media.title')}
          details={(m) => {
            const line = m.estimate_line_id ? lineById.get(m.estimate_line_id) : undefined
            return <MediaApproval item={m} token={token} subtitle={line?.description} />
          }}
        />
      </div>
    </Card>
  )
}
