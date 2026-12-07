import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView } from '../../api/types'
import { QueryState } from '../../components/QueryState'
<<<<<<< Updated upstream
<<<<<<< Updated upstream
=======
import { formatDateTime, formatInrPaise } from '../../lib/format'
>>>>>>> Stashed changes
=======
import { formatDateTime, formatInrPaise } from '../../lib/format'
>>>>>>> Stashed changes
import { queryKeys } from '../../lib/queryKeys'
import { useRoLive } from '../../lib/realtime'
import { EtdPanel } from './EtdPanel'
import { FindingsTable } from './FindingsTable'
import { LinesTable } from './LinesTable'
import { QuestionChat } from './QuestionChat'
import { StagePanel } from './StagePanel'

function RoBody({ ro }: { ro: AdvisorRoView }) {
  const { t } = useTranslation()
  const vehicle = [ro.vehicle.year, ro.vehicle.make, ro.vehicle.model].filter(Boolean).join(' ')

  return (
    <div className="space-y-4">
<<<<<<< Updated upstream
      <header className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold text-ink">
            {ro.ro_number} · {ro.customer.first_name} {ro.customer.last_name ?? ''}
          </h2>
          <span className="text-sm font-medium text-ink-secondary">
            {t(`stage.${ro.stage}`)} · {ro.customer.language.toUpperCase()}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-line bg-surface-raised p-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted">{t('sim.vehicleNumber')}</dt>
            <dd className="font-medium text-ink">{ro.vehicle.vehicle_number || vehicle || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('sim.email')}</dt>
            <dd className="break-all font-medium text-ink">{ro.customer.email || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('sim.phoneLabel')}</dt>
            <dd className="font-medium text-ink">{ro.customer.phone_e164 || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{t('sim.vehicle')}</dt>
            <dd className="font-medium text-ink">{vehicle || '—'}</dd>
          </div>
        </dl>
=======
      <header>
        <h2 className="text-xl font-bold text-ink">
          {ro.ro_number} · {ro.customer.first_name} {ro.customer.last_name ?? ''}
        </h2>
        <p className="text-sm text-ink-secondary">
          {vehicle} · {t(`stage.${ro.stage}`)} · {ro.customer.phone_e164} · {ro.customer.language.toUpperCase()}
          {ro.payment && (
            <>
              {' · '}
              <span className={ro.payment.status === 'paid' ? 'font-semibold text-brand-700' : 'text-ink-secondary'}>
                {t('advisor.payment')}:{' '}
                {ro.payment.status === 'paid' ? t('advisor.paid') : t('advisor.unpaid')}{' '}
                ({formatInrPaise(ro.payment.amount_paise)})
              </span>
            </>
          )}
        </p>
>>>>>>> Stashed changes
      </header>

      <StagePanel ro={ro} />

      <div className="grid gap-4 md:grid-cols-2">
        <EtdPanel ro={ro} />
        <FindingsTable findings={ro.findings} />
      </div>
      <LinesTable lines={ro.all_lines} />
      <QuestionChat ro={ro} />
    </div>
  )
}

export function RoDetail({ roId }: { roId: string }) {
  const query = useQuery({ queryKey: queryKeys.advisorRo(roId), queryFn: () => advisorApi.ro(roId) })
  useRoLive(roId)
  return <QueryState query={query}>{(ro) => <RoBody ro={ro} />}</QueryState>
}
