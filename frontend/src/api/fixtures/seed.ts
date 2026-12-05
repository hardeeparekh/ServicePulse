import { applyEvent, ask, createRo, decide, type MockRo } from '../mockEngine'
import type { DmsEvent, EventSource, EventType } from '../types'

const MINUTE = 60_000
const hoursFromNow = (h: number) => new Date(Date.now() + h * 60 * MINUTE).toISOString()

function fire(ro: MockRo, type: EventType, source: EventSource, payload: Record<string, unknown> = {}): void {
  const ev: DmsEvent = { ro_id: ro.view.ro_id, event_type: type, source, idempotency_key: crypto.randomUUID(), payload }
  applyEvent(ev)
}

function walkToInspection(ro: MockRo, findings: Record<string, unknown>[]): void {
  fire(ro, 'bay_assigned', 'dispatcher', { bay: 'B4' })
  fire(ro, 'tech_clock_on', 'technician')
  fire(ro, 'mpi_uploaded', 'technician', { findings })
}

/** RO that starts at check-in so the simulator can walk it through every stage. */
function seedFlow(): void {
  createRo({ customerId: 'cust-1', vehicleId: 'veh-1', promiseAt: hoursFromNow(4), bookedOpCodes: ['LOF'], token: 'demo-flow' })
}

/** RO with a part on order: ETD is behind, a decision has been waiting, and the customer is frustrated. */
function seedDelay(): void {
  const ro = createRo({ customerId: 'cust-2', vehicleId: 'veh-3', promiseAt: hoursFromNow(3), bookedOpCodes: ['LOF'], token: 'demo-delay' })
  walkToInspection(ro, [
    { op_code: 'BRK-PAD-FRT', tech_severity: 'safety', reading: 2.5, transcript: 'Front pads are almost gone.' },
    { op_code: 'BRK-RTR-FRT', tech_severity: 'red', reading: 25.4, transcript: 'Rotors are under minimum thickness.' },
  ])
  fire(ro, 'estimate_created', 'advisor', { lines: [{ op_code: 'BRK-PAD-FRT', menu: true }, { op_code: 'BRK-RTR-FRT', menu: true }] })
  const rotor = ro.view.all_lines.find((l) => l.op_code === 'BRK-RTR-FRT')
  const pad = ro.view.all_lines.find((l) => l.op_code === 'BRK-PAD-FRT')
  if (rotor) decide(ro, rotor.id, 'approved')
  if (pad) ro.sentAt[pad.id] = Date.now() - 25 * MINUTE
  fire(ro, 'parts_hold', 'parts', { op_code: 'BRK-RTR-FRT', eta: hoursFromNow(2) })
  ask(ro, 'I have been waiting a long time and this is unacceptable. Can I speak to someone?')
}

/** RO with a held estimate (over the review threshold) and a technician severity that disagrees with the spec. */
function seedHeld(): void {
  const ro = createRo({ customerId: 'cust-1', vehicleId: 'veh-2', promiseAt: hoursFromNow(5), bookedOpCodes: ['LOF'], token: 'demo-held' })
  walkToInspection(ro, [
    { op_code: 'BATT-CCA', tech_severity: 'green', reading: 58, transcript: 'Battery looks fine to me.' },
    { op_code: 'TIRE-TREAD', tech_severity: 'yellow', reading: 3, transcript: 'Tires are getting low.' },
  ])
  fire(ro, 'estimate_created', 'advisor', { lines: [{ op_code: 'BATT-CCA', menu: true }, { op_code: 'TIRE-TREAD', menu: true }] })
}

export function seedMock(): void {
  seedFlow()
  seedDelay()
  seedHeld()
}
