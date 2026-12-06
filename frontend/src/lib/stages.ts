import type { CustomerStep, EventSource, EventType, Stage, TimelineStep } from '../api/types'

export const CUSTOMER_STEPS: CustomerStep[] = ['check_in', 'in_bay', 'inspection', 'decision', 'repair', 'qc', 'ready', 'done']

export const STAGE_TO_STEP: Record<Stage, CustomerStep> = {
  checked_in: 'check_in',
  dispatched: 'check_in',
  in_bay: 'in_bay',
  inspection: 'inspection',
  quote: 'inspection',
  awaiting_decision: 'decision',
  parts_hold: 'repair',
  repair: 'repair',
  qc: 'qc',
  staged: 'ready',
  picked_up: 'done',
  closed: 'done',
}

interface EventRule {
  source: EventSource
  /** Stages in which the event is valid. */
  from: Stage[]
  /** Stage after the event, or null when the stage does not change. */
  to: Stage | null
}

/** Client-side copy of the backend stage machine. The backend stays the authority and may still answer 409. */
export const EVENT_RULES: Record<Exclude<EventType, 'ro_opened'>, EventRule> = {
  bay_assigned: { source: 'dispatcher', from: ['checked_in'], to: 'dispatched' },
  tech_clock_on: { source: 'technician', from: ['dispatched'], to: 'in_bay' },
  tech_clock_off: { source: 'technician', from: ['in_bay', 'repair'], to: null },
  mpi_uploaded: { source: 'technician', from: ['in_bay'], to: 'inspection' },
  estimate_created: { source: 'advisor', from: ['inspection', 'quote'], to: 'awaiting_decision' },
  parts_hold: { source: 'parts', from: ['awaiting_decision', 'repair'], to: 'parts_hold' },
  parts_arrived: { source: 'parts', from: ['parts_hold'], to: 'repair' },
  repair_started: { source: 'technician', from: ['awaiting_decision', 'quote'], to: 'repair' },
  qc_passed: { source: 'technician', from: ['repair'], to: 'qc' },
  vehicle_staged: { source: 'porter', from: ['qc'], to: 'staged' },
  vehicle_picked_up: { source: 'porter', from: ['staged'], to: 'picked_up' },
  ro_closed: { source: 'advisor', from: ['picked_up'], to: 'closed' },
}

export function isEventValid(type: keyof typeof EVENT_RULES, stage: Stage): boolean {
  return EVENT_RULES[type].from.includes(stage)
}

/** Index of the step the car is at: the current one, else the last reached one. */
export function currentStepIndex(steps: TimelineStep[]): number {
  const cur = steps.findIndex((s) => s.current)
  if (cur !== -1) return cur
  return steps.reduce((last, s, i) => (s.reached_at !== null ? i : last), 0)
}

/** Percent complete, counting the current step as reached (1 of 8 = 13%). */
export function progressPercent(steps: TimelineStep[]): number {
  return steps.length ? Math.round(((currentStepIndex(steps) + 1) / steps.length) * 100) : 0
}
