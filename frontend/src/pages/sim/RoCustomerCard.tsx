import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import type { SimRoSummary } from '../../api/types'
import { Button } from '../../components/Button'
import { Car, Panel, UserIcon } from '../customer/Timeline'
import { formatDateTime } from '../../lib/format'
import { linkButton } from './simStyles'

export function RoCustomerCard({ ro }: { ro?: SimRoSummary }) {
  const { t, i18n } = useTranslation()
  const [copied, setCopied] = useState(false)
  const email = useMutation({ mutationFn: (roId: string) => simApi.emailLink(roId) })
  const [emailedRo, setEmailedRo] = useState<string | null>(null)
  if (ro && emailedRo !== ro.ro_id) {
    // a different RO was selected: forget the previous send result
    setEmailedRo(ro.ro_id)
    email.reset()
  }

  if (!ro) {
    return (
      <Panel title={t('sim.customerDetails')} icon={<UserIcon />}>
        <div className="flex flex-col items-center py-8 text-center">
          <div aria-hidden className="w-28 drop-shadow-md"><Car /></div>
          <div aria-hidden className="mt-1 h-1.5 w-40 rounded-full bg-slate-200" />
          <p className="mt-4 max-w-56 text-sm text-muted">{t('sim.selectRoForDetails')}</p>
        </div>
      </Panel>
    )
  }

  const copyLink = async () => {
    if (!ro.customer_link) return
    await navigator.clipboard.writeText(ro.customer_link)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Panel title={t('sim.customerDetails')} icon={<UserIcon />}>
      <div className="mb-4 flex items-center gap-3 rounded-xl bg-gradient-to-r from-brand-50 to-[#f2fbf7] p-3">
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-600 text-base font-bold text-white">
          {(ro.customer_name || ro.customer_first_name || ro.ro_number).charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{ro.customer_name || ro.customer_first_name || '—'}</p>
          <p className="text-xs text-muted">{ro.ro_number} · {t(`stage.${ro.stage}`)}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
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
              <li key={`${item}-${idx}`} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800 ring-1 ring-brand-100">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {ro.customer_link && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-xs text-muted">{t('sim.customerLink')}</p>
          <p className="mt-1 break-all rounded-lg bg-surface-muted px-2 py-1.5 font-mono text-[11px] text-ink-secondary">{ro.customer_link}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copyLink()}>
              {copied ? t('sim.copied') : t('sim.copy')}
            </Button>
            <a
              href={ro.customer_link}
              target="_blank"
              rel="noreferrer"
              className={linkButton}
            >
              {t('sim.openCustomer')}
            </a>
          </div>
          <Button
            className="mt-2 w-full gap-2"
            onClick={() => email.mutate(ro.ro_id)}
            disabled={!ro.customer_email || email.isPending}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M3 7l9 6 9-6" />
            </svg>
            {email.isPending ? t('sim.emailSending') : t('sim.emailLink')}
          </Button>
          <p aria-live="polite" className="mt-1.5 text-xs">
            {!ro.customer_email && <span className="text-muted">{t('sim.noEmail')}</span>}
            {email.isSuccess && <span className="font-medium text-ok-fg">✓ {t('sim.emailSent', { email: email.data.sent_to })}</span>}
            {email.isError && (
              <span role="alert" className="text-danger-fg">{email.error instanceof Error ? email.error.message : t('common.error')}</span>
            )}
          </p>
        </div>
      )}
    </Panel>
  )
}
