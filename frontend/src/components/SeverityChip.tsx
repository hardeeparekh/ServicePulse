import { useTranslation } from 'react-i18next'
import type { Severity } from '../api/types'

const STYLES: Record<Severity, string> = {
  green: 'tint-ok',
  yellow: 'tint-warn',
  red: 'tint-danger',
  safety: 'bg-danger-strong text-white',
}

export function SeverityChip({ severity }: { severity: Severity }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${STYLES[severity]}`}>
      {t(`severity.${severity}`)}
    </span>
  )
}
