import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import type { SimCatalog, SimRoResult } from '../../api/types'
import { Button } from '../../components/Button'
import { Panel, UserIcon } from '../customer/Timeline'
import { ErrorMessage } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'
import { chip, field, labelText, linkButton } from './simStyles'

export function CreateRoForm({ catalog, onCreated }: { catalog: SimCatalog; onCreated: (roId: string) => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [customerName, setCustomerName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [vehicleNumber, setVehicleNumber] = useState('')
  const [advisorId, setAdvisorId] = useState(catalog.advisors[0]?.id ?? '')
  const [hours, setHours] = useState(4)
  const [booked, setBooked] = useState<string[]>(['LOF'])
  const [otherChecked, setOtherChecked] = useState(false)
  const [otherWork, setOtherWork] = useState('')
  const [result, setResult] = useState<SimRoResult | null>(null)
  const [copied, setCopied] = useState(false)

  const trimmedOther = otherChecked ? otherWork.trim() : ''
  const canSubmit =
    !createDisabled(customerName, email, vehicleNumber, otherChecked, trimmedOther)

  const create = useMutation({
    mutationFn: () =>
      simApi.createRo({
        dealership_id: catalog.dealerships[0].id,
        customer_name: customerName.trim(),
        email: email.trim(),
        phone_e164: phone.trim() || undefined,
        vehicle_number: vehicleNumber.trim(),
        advisor_id: advisorId || undefined,
        promise_in_hours: hours,
        booked_op_codes: booked,
        other_booked_work: trimmedOther || undefined,
      }),
    onSuccess: async (res) => {
      setResult(res)
      setCopied(false)
      onCreated(res.ro_id)
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.simRos }),
        client.invalidateQueries({ queryKey: queryKeys.simCatalog }),
      ])
    },
  })

  const toggle = (code: string) => setBooked((b) => (b.includes(code) ? b.filter((c) => c !== code) : [...b, code]))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate()
  }
  const copy = async () => {
    if (!result) return
    await navigator.clipboard.writeText(result.customer_link)
    setCopied(true)
  }

  return (
    <Panel title={t('sim.createRo')} icon={<UserIcon />}>
      <form onSubmit={submit} className="space-y-3">
        <label className={labelText}>
          {t('sim.customerName')}
          <input
            type="text"
            required
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder={t('sim.customerNamePlaceholder')}
            className={field}
          />
        </label>
        <label className={labelText}>
          {t('sim.vehicleNumber')}
          <input
            type="text"
            required
            value={vehicleNumber}
            onChange={(e) => setVehicleNumber(e.target.value)}
            placeholder={t('sim.vehicleNumberPlaceholder')}
            className={field}
          />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={labelText}>
          {t('sim.email')}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('sim.emailPlaceholder')}
            className={field}
          />
        </label>
        <label className={labelText}>
          {t('sim.phoneOptional')}
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={t('sim.phonePlaceholder')}
            className={field}
          />
        </label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={labelText}>
          {t('sim.advisor')}
          <select value={advisorId} onChange={(e) => setAdvisorId(e.target.value)} className={field}>
            {catalog.advisors.map((a) => (
              <option key={a.id} value={a.id}>{a.display_name}</option>
            ))}
          </select>
        </label>
        <label className={labelText}>
          {t('sim.promiseHours')}
          <input type="number" min={1} max={72} value={hours} onChange={(e) => setHours(Number(e.target.value))} className={field} />
        </label>
        </div>
        <fieldset>
          <legend className={labelText}>{t('sim.bookedOps')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {catalog.op_codes.map((o) => (
              <label key={o.op_code} className={chip}>
                <input type="checkbox" className="sr-only" checked={booked.includes(o.op_code)} onChange={() => toggle(o.op_code)} />
                {booked.includes(o.op_code) && <Tick />}
                {o.customer_name_en}
              </label>
            ))}
            <label className={chip}>
              <input type="checkbox" className="sr-only" checked={otherChecked} onChange={(e) => setOtherChecked(e.target.checked)} />
              {otherChecked ? <Tick /> : <span aria-hidden>+</span>}
              {t('sim.otherWork')}
            </label>
          </div>
          {otherChecked && (
            <input
              type="text"
              required
              value={otherWork}
              onChange={(e) => setOtherWork(e.target.value)}
              placeholder={t('sim.otherWorkPlaceholder')}
              className={`${field} mt-2`}
            />
          )}
        </fieldset>
        <Button type="submit" size="lg" block disabled={create.isPending || !canSubmit} className="!rounded-xl bg-gradient-to-r from-brand-500 to-brand-700 shadow-md shadow-brand-500/20 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none">
          {t('sim.create')}
        </Button>
      </form>
      {create.isError && <div className="mt-3"><ErrorMessage error={create.error} /></div>}
      {result && (
        <div role="status" className="mt-4 rounded-xl border border-ok-fg/20 bg-ok-bg p-3 text-sm">
          <p className="font-semibold text-ok-fg">✓ {t('sim.created', { ro: result.ro_number })}</p>
          <p className="mt-1 break-all rounded-lg bg-white/70 px-2 py-1 font-mono text-[11px] text-ink-secondary">{result.customer_link}</p>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" onClick={() => void copy()}>{copied ? t('sim.copied') : t('sim.copy')}</Button>
            <a href={result.customer_link} target="_blank" rel="noreferrer" className={linkButton}>
              {t('sim.openCustomer')}
            </a>
          </div>
        </div>
      )}
    </Panel>
  )
}

function createDisabled(
  customerName: string,
  email: string,
  vehicleNumber: string,
  otherChecked: boolean,
  trimmedOther: string,
): boolean {
  if (!customerName.trim() || !email.trim() || !vehicleNumber.trim()) return true
  if (otherChecked && !trimmedOther) return true
  return false
}

const Tick = () => (
  <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
    <path d="M2.5 6.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
