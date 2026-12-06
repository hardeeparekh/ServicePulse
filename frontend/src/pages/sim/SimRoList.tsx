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
  if (ros.length === 0) return <p className="py-6 text-center text-sm text-muted">{t('sim.noRos')}</p>
  return (
    <ul className="sp-scroll -mr-2 max-h-[22rem] space-y-2 overflow-y-auto overscroll-contain pr-2">
      {ros.map((ro) => {
        const name = ro.customer_name || ro.customer_first_name
        const active = ro.ro_id === selectedId
        return (
          <li key={ro.ro_id}>
            <button
              type="button"
              onClick={() => onSelect(ro.ro_id)}
              aria-current={active ? 'true' : undefined}
              className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                active ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/15' : 'border-line/70 bg-white hover:border-brand-200 hover:bg-[#f7fcfa]'
              }`}
            >
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700 ring-1 ring-brand-100">
                {(name || ro.ro_number).charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{ro.ro_number}</span>
                <span className="block truncate text-xs text-ink-secondary">
                  {[name, ro.vehicle_number || ro.vehicle].filter(Boolean).join(' · ') || '—'}
                </span>
                <span className="block text-[11px] text-muted">{t(`stage.${ro.stage}`)}</span>
              </span>
              <StatusPill status={ro.etd_status} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
