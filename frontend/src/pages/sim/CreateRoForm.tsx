import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import type { SimCatalog, SimRoResult } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'

export function CreateRoForm({ catalog, onCreated }: { catalog: SimCatalog; onCreated: (roId: string) => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [customerId, setCustomerId] = useState(catalog.customers[0]?.id ?? '')
  const customer = catalog.customers.find((c) => c.id === customerId)
  const [vehicleId, setVehicleId] = useState(customer?.vehicles[0]?.id ?? '')
  const [advisorId, setAdvisorId] = useState(catalog.advisors[0]?.id ?? '')
  const [hours, setHours] = useState(4)
  const [booked, setBooked] = useState<string[]>(['LOF'])
  const [result, setResult] = useState<SimRoResult | null>(null)
  const [copied, setCopied] = useState(false)

  const create = useMutation({
    mutationFn: () =>
      simApi.createRo({
        dealership_id: catalog.dealerships[0].id, customer_id: customerId, vehicle_id: vehicleId,
        advisor_id: advisorId || undefined, promise_in_hours: hours, booked_op_codes: booked,
      }),
    onSuccess: async (res) => {
      setResult(res)
      setCopied(false)
      onCreated(res.ro_id)
      await client.invalidateQueries({ queryKey: queryKeys.simRos })
    },
  })

  const changeCustomer = (id: string) => {
    setCustomerId(id)
    setVehicleId(catalog.customers.find((c) => c.id === id)?.vehicles[0]?.id ?? '')
  }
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

  const field = 'mt-1 block w-full rounded-lg border border-line-strong p-2 text-sm'

  return (
    <Card title={t('sim.createRo')}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm text-ink-secondary">
          {t('sim.customer')}
          <select value={customerId} onChange={(e) => changeCustomer(e.target.value)} className={field}>
            {catalog.customers.map((c) => (
              <option key={c.id} value={c.id}>{c.first_name} ({c.language.toUpperCase()})</option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-ink-secondary">
          {t('sim.vehicle')}
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className={field}>
            {customer?.vehicles.map((v) => (
              <option key={v.id} value={v.id}>{[v.year, v.make, v.model].filter(Boolean).join(' ')}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-ink-secondary">
          {t('sim.advisor')}
          <select value={advisorId} onChange={(e) => setAdvisorId(e.target.value)} className={field}>
            {catalog.advisors.map((a) => (
              <option key={a.id} value={a.id}>{a.display_name}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm text-ink-secondary">
          {t('sim.promiseHours')}
          <input type="number" min={1} max={72} value={hours} onChange={(e) => setHours(Number(e.target.value))} className={field} />
        </label>
        <fieldset>
          <legend className="text-sm text-ink-secondary">{t('sim.bookedOps')}</legend>
          <div className="mt-1 grid grid-cols-2 gap-1">
            {catalog.op_codes.map((o) => (
              <label key={o.op_code} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={booked.includes(o.op_code)} onChange={() => toggle(o.op_code)} />
                {o.customer_name_en}
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" block disabled={create.isPending || !vehicleId}>
          {t('sim.create')}
        </Button>
      </form>
      {create.isError && <div className="mt-3"><ErrorMessage error={create.error} /></div>}
      {result && (
        <div role="status" className="mt-4 rounded-lg bg-brand-500/10 p-3 text-sm">
          <p className="font-semibold text-brand-700">{result.ro_number}</p>
          <p className="mt-1 break-all text-ink-secondary">{result.customer_link}</p>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" onClick={() => void copy()}>{copied ? t('sim.copied') : t('sim.copy')}</Button>
            <a href={result.customer_link} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg border border-line-strong bg-surface-raised px-3 text-sm font-medium text-ink hover:bg-surface-muted">
              {t('sim.openCustomer')}
            </a>
          </div>
        </div>
      )}
    </Card>
  )
}
