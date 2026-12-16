import { useTranslation } from 'react-i18next'
import type { MediaView } from '../../api/types'

/** "2 waiting for your approval": tells the customer to open the gallery and decide. */
export function WaitingNote({ items }: { items: MediaView[] }) {
  const { t } = useTranslation()
  const count = items.filter((m) => !m.customer_decision).length
  if (count === 0) return null
  return <p className="mt-2 text-sm font-semibold text-warn-fg">{t('media.waiting', { count })}</p>
}
