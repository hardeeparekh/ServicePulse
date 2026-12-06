import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SimRoSummary } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { formatDateTime } from '../../lib/format'

export function RoCustomerCard({ ro }: { ro?: SimRoSummary }) {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState(false)

  if (!ro) {
    return (
      <Card title={t('sim.customerDetails')}>
        <p className="text-sm text-muted">{t('sim.selectRoForDetails')}</p>
      </Card>
    )
  }

  const copyLink = async () => {
    if (!ro.customer_link) return
    await navigator.clipboard.writeText(ro.customer_link)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Card title={t('sim.customerDetails')}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted">{t('sim.customerName')}</dt>
          <dd className="font-medium text-ink">{ro.customer_name || ro.customer_first_name || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('sim.vehicleNumber')}</dt>
          <dd className="font-medium text-ink">{ro.vehicle_number || ro.vehicle || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('sim.email')}</dt>
          <dd className="break-all font-medium text-ink">{ro.customer_email || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('sim.phoneLabel')}</dt>
          <dd className="font-medium text-ink">{ro.customer_phone || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('sim.advisor')}</dt>
          <dd className="font-medium text-ink">{ro.advisor_name || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('sim.promisedAt')}</dt>
          <dd className="font-medium text-ink">{ro.promise_at ? formatDateTime(ro.promise_at, i18n.language) : '—'}</dd>
        </div>
      </dl>

      {ro.booked_work && ro.booked_work.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-xs text-muted">{t('sim.bookedOps')}</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {ro.booked_work.map((item, idx) => (
              <li key={`${item}-${idx}`} className="rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {ro.customer_link && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-xs text-muted">{t('sim.customerLink')}</p>
          <p className="mt-1 break-all text-xs text-ink-secondary">{ro.customer_link}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copyLink()}>
              {copied ? t('sim.copied') : t('sim.copy')}
            </Button>
            <a
              href={ro.customer_link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 items-center rounded-lg border border-line-strong bg-surface-raised px-3 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              {t('sim.openCustomer')}
            </a>
          </div>
        </div>
      )}
    </Card>
  )
}
