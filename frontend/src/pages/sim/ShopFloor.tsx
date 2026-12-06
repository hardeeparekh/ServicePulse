import { useTranslation } from 'react-i18next'
import type { CustomerStep, EtdStatus, SimRoSummary } from '../../api/types'
import { CUSTOMER_STEPS, STAGE_TO_STEP } from '../../lib/stages'
import { Car, StepIcon } from '../customer/Timeline'

const CAR_COLOR: Record<EtdStatus, string> = { on_track: '#009b8e', at_risk: '#f59e0b', late: '#ef4444' }
const MAX_PER_BAY = 6

/**
 * A garage-floor board: one bay per customer step, every active RO parked as a small car in its bay,
 * coloured by ETD status. Click a car to select that RO.
 */
export function ShopFloor({ ros, selectedId, onSelect }: { ros: SimRoSummary[]; selectedId: string | null; onSelect: (roId: string) => void }) {
  const { t } = useTranslation()
  const byStep = new Map<CustomerStep, SimRoSummary[]>(CUSTOMER_STEPS.map((s) => [s, []]))
  for (const ro of ros) byStep.get(STAGE_TO_STEP[ro.stage])?.push(ro)

  return (
    <section aria-label={t('sim.floor.title')} className="overflow-hidden rounded-2xl border border-line/70 bg-white shadow-card">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <span aria-hidden className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          {t('sim.floor.title')}
        </h2>
        <ul className="flex flex-wrap items-center gap-3 text-xs text-muted">
          {(Object.keys(CAR_COLOR) as EtdStatus[]).map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: CAR_COLOR[s] }} />
              {t(`etd.status.${s}`)}
            </li>
          ))}
        </ul>
      </header>

      {/* sky, bays and road */}
      <div className="relative mt-3 bg-gradient-to-b from-[#eaf7f4] via-[#f4fbf9] to-[#e6f4ef]">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-3 flex justify-around opacity-40">
          {[18, 28, 22, 34, 20, 30, 24, 26].map((h, i) => (
            <span key={i} className="w-6 rounded-t bg-[#c7e9e1]" style={{ height: h }} />
          ))}
        </div>

        <ol className="relative grid grid-cols-8 divide-x divide-dashed divide-[#bfe3da] px-2 pt-10">
          {CUSTOMER_STEPS.map((step) => {
            const cars = byStep.get(step) ?? []
            const shown = cars.slice(0, MAX_PER_BAY)
            return (
              <li key={step} className="flex min-h-36 flex-col items-center px-1 pb-3">
                <div className="flex flex-1 flex-wrap content-end items-end justify-center gap-x-1 gap-y-2">
                  {shown.map((ro) => {
                    const name = ro.customer_name || ro.customer_first_name || ''
                    const active = ro.ro_id === selectedId
                    return (
                      <button
                        key={ro.ro_id}
                        type="button"
                        onClick={() => onSelect(ro.ro_id)}
                        title={`${ro.ro_number}${name ? ` · ${name}` : ''} · ${t(`etd.status.${ro.etd_status}`)}`}
                        aria-label={`${ro.ro_number} ${name}`}
                        aria-current={active ? 'true' : undefined}
                        className={`group relative w-11 rounded-md p-0.5 transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 ${
                          active ? 'bg-brand-100 ring-2 ring-brand-500' : ''
                        }`}
                      >
                        <Car body={CAR_COLOR[ro.etd_status]} className="drop-shadow" />
                        <span className="pointer-events-none absolute -top-6 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-[#0f1f3a] px-1.5 py-0.5 text-[10px] font-semibold text-white shadow group-hover:block group-focus-visible:block">
                          {ro.ro_number}
                        </span>
                      </button>
                    )
                  })}
                  {cars.length > MAX_PER_BAY && (
                    <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary ring-1 ring-line">
                      +{cars.length - MAX_PER_BAY}
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ol>

        {/* road */}
        <div aria-hidden className="relative h-5 bg-[#5b6270]">
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-white/70" />
        </div>
      </div>

      {/* bay labels */}
      <ol className="grid grid-cols-8 px-2 py-3">
        {CUSTOMER_STEPS.map((step) => {
          const count = byStep.get(step)?.length ?? 0
          return (
            <li key={step} className="flex flex-col items-center gap-1 px-1 text-center">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full ${count ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200' : 'bg-surface-muted text-muted'}`}>
                <StepIcon step={step} className="h-3.5 w-3.5" />
              </span>
              <span className="text-[11px] font-medium leading-tight text-ink-secondary">{t(`timeline.${step}`)}</span>
              <span className={`text-[11px] font-bold tabular-nums ${count ? 'text-brand-700' : 'text-muted'}`}>{count}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
