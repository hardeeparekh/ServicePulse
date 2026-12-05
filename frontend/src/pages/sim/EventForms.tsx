import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Severity, SimCatalog } from '../../api/types'
import { Button } from '../../components/Button'

type Payload = Record<string, unknown>

interface FormProps {
  catalog: SimCatalog
  busy: boolean
  onSubmit: (payload: Payload) => void
}

const SEVERITIES: Severity[] = ['green', 'yellow', 'red', 'safety']
const field = 'mt-1 block w-full rounded-lg border border-line-strong p-2 text-sm'

interface NoteDraft {
  key: number
  op_code: string
  transcript: string
  reading: string
  tech_severity: Severity
}

export function MpiForm({ catalog, busy, onSubmit }: FormProps) {
  const { t } = useTranslation()
  const [notes, setNotes] = useState<NoteDraft[]>([])
  const [pick, setPick] = useState(0)
  const [nextKey, setNextKey] = useState(1)

  const add = () => {
    const sample = catalog.sample_notes[pick]
    if (!sample) return
    setNotes((n) => [...n, { key: nextKey, op_code: sample.op_code, transcript: sample.transcript, reading: sample.reading === null ? '' : String(sample.reading), tech_severity: sample.tech_severity }])
    setNextKey((k) => k + 1)
  }
  const update = (key: number, patch: Partial<NoteDraft>) => setNotes((n) => n.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  const submit = () =>
    onSubmit({
      findings: notes.map((n) => ({
        op_code: n.op_code, tech_severity: n.tech_severity, transcript: n.transcript,
        ...(n.reading === '' ? {} : { reading: Number(n.reading) }),
      })),
    })

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <label className="flex-1 text-sm text-ink-secondary">
          {t('sim.sampleNote')}
          <select value={pick} onChange={(e) => setPick(Number(e.target.value))} className={field}>
            {catalog.sample_notes.map((s, i) => (
              <option key={`${s.op_code}-${i}`} value={i}>{s.op_code}: {s.transcript}</option>
            ))}
          </select>
        </label>
        <Button variant="secondary" className="self-end" onClick={add}>{t('sim.addNote')}</Button>
      </div>
      {notes.map((n) => (
        <fieldset key={n.key} className="space-y-2 rounded-lg border border-line p-2">
          <legend className="px-1 font-mono text-xs">{n.op_code}</legend>
          <label className="block text-sm text-ink-secondary">
            {t('sim.transcript')}
            <textarea value={n.transcript} onChange={(e) => update(n.key, { transcript: e.target.value })} rows={2} className={field} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm text-ink-secondary">
              {t('sim.reading')}
              <input type="number" step="any" value={n.reading} onChange={(e) => update(n.key, { reading: e.target.value })} className={field} />
            </label>
            <label className="text-sm text-ink-secondary">
              {t('sim.techSeverity')}
              <select value={n.tech_severity} onChange={(e) => update(n.key, { tech_severity: e.target.value as Severity })} className={field}>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>{t(`severity.${s}`)}</option>
                ))}
              </select>
            </label>
          </div>
          <Button variant="ghost" onClick={() => setNotes((all) => all.filter((x) => x.key !== n.key))}>{t('sim.removeNote')}</Button>
        </fieldset>
      ))}
      <Button disabled={busy || notes.length === 0} onClick={submit}>{t('sim.uploadMpi')}</Button>
    </div>
  )
}

export function EstimateForm({ catalog, busy, onSubmit }: FormProps) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string[]>([])
  const [menu, setMenu] = useState(true)
  const toggle = (code: string) => setSelected((s) => (s.includes(code) ? s.filter((c) => c !== code) : [...s, code]))
  const submit = () =>
    onSubmit({
      lines: selected.map((code) => {
        const price = catalog.op_codes.find((o) => o.op_code === code)?.menu_price_cents ?? 0
        return menu ? { op_code: code, menu: true } : { op_code: code, menu: false, parts_cents: price, labor_cents: 0 }
      }),
    })

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1">
        {catalog.op_codes.map((o) => (
          <label key={o.op_code} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.includes(o.op_code)} onChange={() => toggle(o.op_code)} />
            {o.customer_name_en}
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={menu} onChange={(e) => setMenu(e.target.checked)} />
        {t('sim.menuPricing')}
      </label>
      <Button disabled={busy || selected.length === 0} onClick={submit}>{t('sim.createEstimate')}</Button>
    </div>
  )
}

interface PartsFormProps extends FormProps {
  withEta: boolean
}

export function PartsForm({ catalog, busy, onSubmit, withEta }: PartsFormProps) {
  const { t } = useTranslation()
  const [opCode, setOpCode] = useState(catalog.op_codes[0]?.op_code ?? '')
  const [minutes, setMinutes] = useState(90)
  const submit = () => onSubmit(withEta ? { op_code: opCode, eta: new Date(Date.now() + minutes * 60_000).toISOString() } : { op_code: opCode })

  return (
    <div className="space-y-3">
      <label className="block text-sm text-ink-secondary">
        {t('sim.opCode')}
        <select value={opCode} onChange={(e) => setOpCode(e.target.value)} className={field}>
          {catalog.op_codes.map((o) => (
            <option key={o.op_code} value={o.op_code}>{o.customer_name_en}</option>
          ))}
        </select>
      </label>
      {withEta && (
        <label className="block text-sm text-ink-secondary">
          {t('sim.etaMinutes')}
          <input type="number" min={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={field} />
        </label>
      )}
      <Button disabled={busy || !opCode} onClick={submit}>{withEta ? t('sim.sendPartsHold') : t('sim.sendPartsArrived')}</Button>
    </div>
  )
}
