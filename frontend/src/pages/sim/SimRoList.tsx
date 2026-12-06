import { useTranslation } from 'react-i18next'
import type { SimRoSummary } from '../../api/types'
import { StatusPill } from '../../components/StatusPill'

interface SimRoListProps {
  ros: SimRoSummary[]
  selectedId: string | null
  onSelect: (roId: string) => void
}

export function SimRoList({ ros, selectedId, onSelect }: SimRoListProps) {
  const { t } = useTranslation()
  if (ros.length === 0) return <p className="text-sm text-muted">{t('sim.noRos')}</p>
  return (
    <ul className="space-y-2">
      {ros.map((ro) => (
        <li key={ro.ro_id}>
          <button
            type="button"
            onClick={() => onSelect(ro.ro_id)}
            aria-current={ro.ro_id === selectedId ? 'true' : undefined}
            className={`flex w-full items-center justify-between gap-2 rounded-lg border p-2 text-left text-sm ${
              ro.ro_id === selectedId ? 'border-brand-500 bg-brand-500/10' : 'border-line bg-surface-raised hover:bg-surface'
            }`}
          >
            <span>
              <span className="font-semibold">{ro.ro_number}</span>
              {(ro.customer_name || ro.vehicle_number || ro.vehicle) && (
                <span className="ml-2 text-ink-secondary">
                  {[ro.customer_name || ro.customer_first_name, ro.vehicle_number || ro.vehicle].filter(Boolean).join(' · ')}
                </span>
              )}
              <span className="ml-2 text-muted">{t(`stage.${ro.stage}`)}</span>
            </span>
            <StatusPill status={ro.etd_status} />
          </button>
        </li>
      ))}
    </ul>
  )
}
