/**
 * Runs the frontend's real API client against a live backend and checks the
 * fields each screen reads. Usage: VITE_API_BASE=http://localhost:8000/api/v1 npx tsx scripts/contract-check.ts
 */
import { randomUUID } from 'node:crypto'

const BASE = process.env.VITE_API_BASE ?? 'http://localhost:8000/api/v1'

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

function expectKeys(label: string, obj: Record<string, unknown>, keys: string[]): void {
  const missing = keys.filter((k) => !(k in obj))
  if (missing.length) throw new Error(`${label}: missing ${missing.join(', ')}`)
  console.log(`ok  ${label}`)
}

async function main(): Promise<void> {
  const cat = await call<Record<string, unknown>>('GET', '/sim/catalog')
  expectKeys('sim/catalog', cat, ['dealerships', 'customers', 'advisors', 'op_codes', 'sample_notes'])
  const customers = cat.customers as { id: string; dealership_id: string; vehicles: { id: string }[] }[]
  const advisors = cat.advisors as { id: string }[]
  const c = customers[1]

  const created = await call<Record<string, string>>('POST', '/sim/ro', {
    dealership_id: c.dealership_id, customer_id: c.id, vehicle_id: c.vehicles[0].id, advisor_id: advisors[0].id,
    promise_in_hours: 4, booked_op_codes: ['LOF', 'MPI'],
  })
  expectKeys('sim/ro', created, ['ro_id', 'ro_number', 'customer_link'])
  const token = created.customer_link.split('/').pop()!

  const ros = await call<Record<string, unknown>[]>('GET', '/sim/ros')
  expectKeys('sim/ros[0]', ros[0], ['ro_id', 'ro_number', 'stage', 'etd_status', 'customer_link'])

  const ev = (type: string, source: string, payload: object = {}) =>
    call<Record<string, unknown>>('POST', '/events', { ro_id: created.ro_id, event_type: type, source, idempotency_key: randomUUID(), payload })
  const e1 = await ev('bay_assigned', 'dispatcher', { bay: '2' })
  expectKeys('events', e1, ['ro_id', 'stage', 'customer_step', 'etd', 'messages_created', 'duplicate'])
  await ev('tech_clock_on', 'technician')
  await ev('mpi_uploaded', 'technician', { findings: [{ op_code: 'BRK-PAD-FRT', tech_severity: 'red', transcript: 'Front pads at 3 millimeters.' }] })
  await ev('estimate_created', 'advisor', { lines: [{ op_code: 'BRK-PAD-FRT', menu: true }] })

  const view = await call<Record<string, unknown>>('GET', `/c/${token}`)
  expectKeys('c/{token}', view, ['ro_id', 'vehicle', 'customer', 'dealership', 'advisor', 'stage', 'customer_step', 'is_ready',
    'promise_at', 'etd', 'timeline', 'lines', 'delay', 'questions', 'wrapup', 'pay_url'])
  expectKeys('timeline[0]', (view.timeline as Record<string, unknown>[])[0], ['step', 'reached_at', 'current'])

  const me = await call<Record<string, unknown>>('GET', '/advisor/me')
  expectKeys('advisor/me', me, ['advisor_id', 'display_name', 'dealership'])
  const queue = await call<Record<string, unknown>[]>('GET', '/advisor/queue')
  const item = queue.find((q) => q.ro_id === created.ro_id)!
  expectKeys('advisor/queue item', item, ['ro_id', 'ro_number', 'customer_first_name', 'vehicle', 'stage', 'etd', 'frustration_flag',
    'pending_messages', 'held_messages', 'open_questions', 'spec_mismatches', 'decision_waiting_minutes', 'promise_at', 'attention'])

  const detail = await call<Record<string, unknown>>('GET', `/advisor/ros/${created.ro_id}`)
  expectKeys('advisor/ros', detail, ['all_lines', 'findings', 'messages', 'open_questions', 'etd_detail', 'audit', 'events'])
  const msgs = detail.messages as Record<string, unknown>[]
  const est = msgs.find((m) => m.kind === 'estimate')!
  expectKeys('message', est, ['id', 'kind', 'status', 'draft_en', 'draft_es', 'final_text', 'hold_reason', 'estimate_line_id', 'created_at', 'sent_at'])
  const sent = await call<Record<string, unknown>>('POST', `/advisor/messages/${est.id}/send`, {})
  if (sent.status !== 'sent') throw new Error(`send -> ${sent.status}`)
  console.log('ok  advisor send')

  const after = await call<Record<string, unknown>>('GET', `/c/${token}`)
  const line = (after.lines as Record<string, unknown>[]).find((l) => l.is_asr)!
  expectKeys('line', line, ['id', 'op_code', 'description', 'severity', 'urgency', 'total_cents', 'status', 'explanation',
    'reading', 'reading_unit', 'spec_limit', 'approve_by_for_same_day'])
  await call('POST', `/c/${token}/lines/${line.id}/decision`, { decision: 'approved' })
  const q = await call<Record<string, unknown>>('POST', `/c/${token}/questions`, { question: 'When will it be ready?' })
  expectKeys('questions', q, ['id', 'answer', 'handoff'])
  const outbox = await call<Record<string, unknown>>('GET', '/sim/outbox?limit=5')
  expectKeys('outbox', outbox, ['messages'])
  console.log('\nAll frontend contract checks passed against', BASE)
}

main().catch((e) => { console.error('FAIL', e.message); process.exit(1) })
