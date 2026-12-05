import { useTranslation } from 'react-i18next'
import type { EtdStatus } from '../api/types'

const STYLES: Record<EtdStatus, string> = {
  on_track: 'tint-ok',
  at_risk: 'tint-warn',
  late: 'tint-danger',
}

export function StatusPill({ status }: { status: EtdStatus }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${STYLES[status]}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {t(`etd.status.${status}`)}
    </span>
  )
}
