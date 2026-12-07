import { ApiError } from './errors'
import { ADVISOR, CATALOG, DEALERSHIP, MENU, SPECS, TAX_RATE, explain, opName, urgencyFor } from './fixtures/catalog'
import type {
  AdvisorLineBody, AdvisorMe, CustomerStep, AdvisorMessage, AdvisorRoView, AttentionBadge, CustomerDecision, CustomerRoView,
  DmsEvent, Etd, EtdOverrideBody, EstimateLineView, EventResult, Finding, Language, MessageKind, MessageStatus,
  OpenQuestion, OutboxMessage, PickupChoice, QueueItem, Severity, SimReplayBody, SimRoBody, Stage,
} from './types'
import { CUSTOMER_STEPS, EVENT_RULES, STAGE_TO_STEP } from '../lib/stages'

interface LocalText { en: string; es: string }

export interface MockRo {
  token: string
  view: AdvisorRoView
  reached: Partial<Record<CustomerStep, string>>
  lineTexts: Record<string, LocalText>
  sentAt: Record<string, number>
  messageTexts: Record<string, LocalText>
}

const MINUTE = 60_000
const ros = new Map<string, MockRo>()
const seenKeys = new Map<string, EventResult>()
const outbox: OutboxMessage[] = []
let counter = 1000
let roSeq = 5000

const nextId = () => ++counter
const uuid = () => crypto.randomUUID()
const iso = (ms: number) => new Date(ms).toISOString()

const DELAY_TEXT: LocalText = {
  en: 'A part for your car is running late, so we need a little more time. Please choose how you would like to get back on the road.',
  es: 'Una pieza de su auto se está retrasando, así que necesitamos un poco más de tiempo. Elija cómo prefiere continuar.',
}

// ---------- payload readers ----------

type Payload = Record<string, unknown>
const str = (p: Payload, k: string): string | undefined => (typeof p[k] === 'string' ? p[k] : undefined)
const num = (p: Payload, k: string): number | undefined => (typeof p[k] === 'number' ? p[k] : undefined)
const bool = (p: Payload, k: string): boolean | undefined => (typeof p[k] === 'boolean' ? p[k] : undefined)
function objs(p: Payload, k: string): Payload[] {
  const v = p[k]
  return Array.isArray(v) ? v.filter((x): x is Payload => typeof x === 'object' && x !== null) : []
}
const SEVERITIES: Severity[] = ['green', 'yellow', 'red', 'safety']
const sev = (p: Payload, k: string): Severity | undefined => SEVERITIES.find((s) => s === p[k])

// ---------- registry ----------

export const listRos = (): MockRo[] => [...ros.values()]

export function findByToken(token: string): MockRo {
  const ro = listRos().find((r) => r.token === token)
  if (!ro) throw new ApiError(404, 'unknown or expired link')
  return ro
}

export function findById(roId: string): MockRo {
  const ro = ros.get(roId)
  if (!ro) throw new ApiError(404, 'unknown RO')
  return ro
}

// ---------- lines, messages, ETD ----------

function makeLine(opCode: string, p: Payload, asr: boolean, status: EstimateLineView['status']): EstimateLineView {
  const menu = MENU[opCode]
  const useMenu = p.menu === true || (p.parts_cents === undefined && p.labor_cents === undefined)
  const parts = useMenu ? (menu?.parts_cents ?? 0) : (num(p, 'parts_cents') ?? 0)
  const labor = useMenu ? (menu?.labor_cents ?? 0) : (num(p, 'labor_cents') ?? 0)
  const tax = Math.round((parts + labor) * TAX_RATE)
  return {
    id: uuid(), op_code: opCode,
    description: str(p, 'description') ?? menu?.description ?? opName(opCode, 'en'),
    severity: sev(p, 'severity') ?? 'yellow', urgency: null,
    total_cents: parts + labor + tax, parts_cents: parts, labor_cents: labor, tax_cents: tax,
    status, is_asr: asr, parts_in_stock: bool(p, 'parts_in_stock') ?? menu?.parts_in_stock ?? true,
    parts_eta: str(p, 'parts_eta') ?? null, explanation: null, clip_url: null,
    reading: null, reading_unit: null, spec_limit: null, approve_by_for_same_day: null,
  }
}

function addMessage(ro: MockRo, kind: MessageKind, text: LocalText, status: MessageStatus, lineId: string | null, hold?: string): AdvisorMessage {
  const msg: AdvisorMessage = {
    id: uuid(), kind, status, draft_en: text.en, draft_es: text.es, final_text: null,
    hold_reason: hold ?? null, estimate_line_id: lineId, created_at: iso(Date.now()), sent_at: null,
  }
  ro.view.messages.unshift(msg)
  ro.messageTexts[msg.id] = text
  if (status === 'sent') deliver(ro, msg, text[ro.view.customer.language])
  return msg
}

function deliver(ro: MockRo, msg: AdvisorMessage, text: string): void {
  const v = ro.view
  msg.status = 'sent'
  msg.final_text = text
  msg.sent_at = iso(Date.now())
  if (msg.estimate_line_id) {
    const line = v.all_lines.find((l) => l.id === msg.estimate_line_id)
    if (line && line.status === 'draft') {
      line.status = 'sent'
      ro.sentAt[line.id] = Date.now()
    }
  }
  if (!v.customer.sms_opt_in) {
    msg.status = 'suppressed'
    return
  }
  outbox.unshift({ id: uuid(), ro_id: v.ro_id, to: v.customer.phone_e164 ?? v.customer.email ?? '', text, kind: msg.kind, status: 'sent', sent_at: msg.sent_at })
}

function audit(ro: MockRo, actorType: string, action: string, details: Payload = {}): void {
  ro.view.audit.unshift({ id: nextId(), actor_type: actorType, actor_id: null, action, details, created_at: iso(Date.now()) })
}

function recompute(ro: MockRo): void {
  const v = ro.view
  const active = v.all_lines.filter((l) => l.status === 'approved' || l.status === 'sent')
  const blocked = active.filter((l) => !l.parts_in_stock)
  const delayMin = blocked.length * 90
  const projected = Date.parse(v.promise_at) + delayMin * MINUTE
  const reasons = blocked.length > 0
    ? blocked.map((l) => `Waiting on a part for ${l.description.toLowerCase()}`)
    : ['On schedule so far']
  const status: Etd['status'] = delayMin === 0 ? 'on_track' : delayMin <= 90 ? 'at_risk' : 'late'
  v.etd = { status, window_start: iso(projected - 30 * MINUTE), window_end: iso(projected + 15 * MINUTE), reasons }
  const approveBy = projected - 2 * 60 * MINUTE
  for (const line of v.all_lines) {
    line.approve_by_for_same_day = line.status === 'sent' && line.parts_in_stock && approveBy > Date.now() ? iso(approveBy) : null
  }
  v.etd_detail = {
    status, projected_done: iso(projected), reasons,
    approve_by_for_same_day: approveBy > Date.now() ? iso(approveBy) : null,
    inputs: { promise_at: v.promise_at, blocked_lines: blocked.length, delay_minutes: delayMin },
  }
  v.delay.active = status !== 'on_track' && STAGE_TO_STEP[v.stage] !== 'ready' && STAGE_TO_STEP[v.stage] !== 'done'
  v.delay.message = v.delay.active ? DELAY_TEXT[v.customer.language] : null
  v.delay.options = v.delay.active ? ['new_slot', 'shuttle', 'loaner', 'overnight'] : []
}

function setStage(ro: MockRo, stage: Stage): void {
  const v = ro.view
  v.stage = stage
  v.customer_step = STAGE_TO_STEP[stage]
  v.is_ready = stage === 'staged'
  v.pay_url = stage === 'staged' ? `https://pay.example.com/mock/${ro.token}` : null
  if (stage === 'staged' && !v.payment) {
    const amountCents = v.all_lines
      .filter((l) => l.status === 'approved' || l.status === 'completed' || (!l.is_asr && l.status !== 'declined' && l.status !== 'deferred'))
      .reduce((sum, l) => sum + l.total_cents, 0)
    v.payment = {
      status: 'unpaid',
      amount_cents: amountCents,
      amount_paise: amountCents > 0 ? Math.max(100, amountCents * 85) : 0,
      currency: 'INR',
      razorpay_order_id: null,
      razorpay_payment_id: null,
      paid_at: null,
    }
  }
  const now = iso(Date.now())
  const idx = CUSTOMER_STEPS.indexOf(v.customer_step)
  CUSTOMER_STEPS.forEach((step, i) => {
    if (i <= idx && !ro.reached[step]) ro.reached[step] = now
  })
  v.timeline = CUSTOMER_STEPS.map((step, i) => ({ step, reached_at: ro.reached[step] ?? null, current: i === idx }))
}

const STEP_STAGE: Record<CustomerStep, Stage> = {
  check_in: 'checked_in', in_bay: 'in_bay', inspection: 'inspection', decision: 'awaiting_decision',
  repair: 'repair', qc: 'qc', ready: 'staged', done: 'picked_up',
}

/** Advisor drags the car forward. Mirrors POST /advisor/ros/{id}/stage. */
export function setStep(ro: MockRo, step: CustomerStep): AdvisorRoView {
  if (CUSTOMER_STEPS.indexOf(step) < CUSTOMER_STEPS.indexOf(ro.view.customer_step)) {
    throw new ApiError(409, 'stages can only move forward')
  }
  setStage(ro, STEP_STAGE[step])
  return ro.view
}

// ---------- RO creation ----------

export interface NewRoParams {
  customerId?: string
  vehicleId?: string
  customerName?: string
  email?: string
  phone?: string
  vehicleNumber?: string
  promiseAt: string
  bookedOpCodes: string[]
  otherBookedWork?: string
  token?: string
}

export function createRo(params: NewRoParams): MockRo {
  let firstName = ''
  let lastName: string | null = null
  let phoneE164: string | null = null
  let email: string | null = null
  let language: 'en' | 'es' = 'en'
  let vehicleView: AdvisorRoView['vehicle']

  if (params.customerId && params.vehicleId) {
    const customer = CATALOG.customers.find((c) => c.id === params.customerId)
    const vehicle = customer?.vehicles.find((x) => x.id === params.vehicleId)
    if (!customer || !vehicle) throw new ApiError(422, 'unknown customer or vehicle')
    firstName = customer.first_name
    lastName = 'Demo'
    phoneE164 = customer.phone_e164
    email = customer.email ?? null
    language = customer.language
    vehicleView = { year: vehicle.year, make: vehicle.make, model: vehicle.model, trim: vehicle.trim, vehicle_number: vehicle.vehicle_number ?? null }
  } else {
    const name = params.customerName?.trim() ?? ''
    const vehicleNumber = params.vehicleNumber?.trim().toUpperCase() ?? ''
    const mail = params.email?.trim().toLowerCase() ?? ''
    if (!name || !vehicleNumber || !mail) throw new ApiError(422, 'customer name, vehicle number and email are required')
    const existing = listRos().find((r) => r.view.vehicle.vehicle_number?.toUpperCase() === vehicleNumber)
    if (existing && existing.view.customer.email?.toLowerCase() !== mail) {
      throw new ApiError(409, `Vehicle number ${vehicleNumber} is already registered to another customer`)
    }
    const [first, ...rest] = name.split(/\s+/)
    firstName = first
    lastName = rest.length ? rest.join(' ') : null
    email = mail
    phoneE164 = params.phone?.trim() || null
    vehicleView = { year: null, make: vehicleNumber, model: '', trim: null, vehicle_number: vehicleNumber }
  }

  const roId = uuid()
  const vehicleLabel = [vehicleView.year, vehicleView.make, vehicleView.model].filter(Boolean).join(' ')
  const view: AdvisorRoView = {
    ro_id: roId, ro_number: `RO-${++roSeq}`,
    vehicle: vehicleView,
    customer: { first_name: firstName, last_name: lastName, phone_e164: phoneE164, email, language, sms_opt_in: true },
    dealership: { name: DEALERSHIP.name, phone: '+15555550100' },
    advisor: { display_name: ADVISOR.display_name },
    stage: 'checked_in', customer_step: 'check_in', is_ready: false,
    promise_at: params.promiseAt,
    etd: { status: 'on_track', window_start: null, window_end: null, reasons: [] },
    timeline: [], lines: [], delay: { active: false, message: null, options: [], chosen: null },
    questions: [], wrapup: null, pay_url: null, payment: null,
    all_lines: [], findings: [], messages: [], open_questions: [],
    etd_detail: { status: 'on_track', projected_done: null, approve_by_for_same_day: null, reasons: [], inputs: {} },
    audit: [], events: [],
  }
  const ro: MockRo = { token: params.token ?? uuid().slice(0, 8), view, reached: {}, lineTexts: {}, sentAt: {}, messageTexts: {} }
  for (const code of params.bookedOpCodes) {
    const line = makeLine(code, { menu: true }, false, 'approved')
    line.severity = 'green'
    view.all_lines.push(line)
  }
  if (params.otherBookedWork?.trim()) {
    const otherLine = makeLine('OTHER', { menu: false, description: params.otherBookedWork.trim() }, false, 'approved')
    otherLine.severity = 'green'
    view.all_lines.push(otherLine)
  }
  ros.set(roId, ro)
  setStage(ro, 'checked_in')
  recompute(ro)
  addMessage(ro, 'checked_in', {
    en: `Hi ${firstName}, your ${vehicleLabel} is checked in at ${DEALERSHIP.name}. Track it here any time.`,
    es: `Hola ${firstName}, su ${vehicleLabel} ya está registrado en ${DEALERSHIP.name}. Sígalo aquí cuando quiera.`,
  }, 'sent', null)
  audit(ro, 'system', 'ro.opened')
  return ro
}

export function createSimRo(body: SimRoBody): { ro_id: string; ro_number: string; customer_link: string } {
  const ro = createRo({
    customerId: body.customer_id,
    vehicleId: body.vehicle_id,
    customerName: body.customer_name,
    email: body.email,
    phone: body.phone_e164,
    vehicleNumber: body.vehicle_number,
    promiseAt: iso(Date.now() + body.promise_in_hours * 60 * MINUTE),
    bookedOpCodes: body.booked_op_codes,
    otherBookedWork: body.other_booked_work,
  })
  return { ro_id: ro.view.ro_id, ro_number: ro.view.ro_number, customer_link: customerLink(ro) }
}

export const customerLink = (ro: MockRo): string => `${window.location.origin}/c/${ro.token}`

// ---------- events ----------

function specSeverity(opCode: string, reading: number): Severity | null {
  const spec = SPECS[opCode]
  if (!spec) return null
  const margin = spec.direction === 'min' ? reading - spec.limit : spec.limit - reading
  if (margin <= 0) return 'red'
  return margin <= spec.limit * 0.5 + 1 ? 'yellow' : 'green'
}

const rank = (s: Severity): number => (s === 'green' ? 0 : s === 'yellow' ? 1 : 2)

function buildFinding(p: Payload): Finding {
  const opCode = str(p, 'op_code') ?? 'MPI'
  const tech = sev(p, 'tech_severity') ?? 'yellow'
  const reading = num(p, 'reading') ?? null
  const spec = SPECS[opCode]
  const computed = reading !== null ? specSeverity(opCode, reading) : null
  const check: Finding['spec_check'] = !spec || reading === null || !computed ? 'no_spec' : rank(computed) === rank(tech) ? 'pass' : 'mismatch'
  const finalSev = computed ?? tech
  return {
    id: uuid(), op_code: opCode, tech_severity: tech, reading, reading_unit: spec?.unit ?? null,
    spec_limit: spec?.limit ?? null, spec_check: check, transcript: str(p, 'transcript') ?? null,
    explanation_en: explain(opCode, finalSev, reading, 'en'), explanation_es: explain(opCode, finalSev, reading, 'es'),
    estimate_line_id: null,
  }
}

function applyEstimate(ro: MockRo, p: Payload): number {
  const v = ro.view
  let created = 0
  for (const raw of objs(p, 'lines')) {
    const opCode = str(raw, 'op_code')
    if (!opCode) continue
    const finding = v.findings.find((f) => f.op_code === opCode)
    const line = makeLine(opCode, raw, true, 'draft')
    if (finding) {
      const computed = finding.reading !== null ? specSeverity(opCode, finding.reading) : null
      line.severity = sev(raw, 'severity') ?? computed ?? finding.tech_severity
      line.reading = finding.reading
      line.reading_unit = finding.reading_unit
      line.spec_limit = finding.spec_limit
      finding.estimate_line_id = line.id
    }
    line.urgency = urgencyFor(line.severity)
    ro.lineTexts[line.id] = {
      en: finding?.explanation_en ?? explain(opCode, line.severity, null, 'en'),
      es: finding?.explanation_es ?? explain(opCode, line.severity, null, 'es'),
    }
    v.all_lines.push(line)
    const held = line.total_cents > DEALERSHIP.advisor_hold_threshold_cents
    const name = (l: Language) => opName(opCode, l)
    addMessage(ro, 'estimate', {
      en: `We found something to review: ${name('en')}. Open your link to see the details and approve.`,
      es: `Encontramos algo para revisar: ${name('es')}. Abra su enlace para ver los detalles y aprobar.`,
    }, held ? 'held' : 'sent', line.id, held ? 'Total is over the advisor review threshold' : undefined)
    created++
  }
  return created
}

export function applyEvent(ev: DmsEvent): EventResult {
  const cached = seenKeys.get(ev.idempotency_key)
  if (cached) return { ...cached, duplicate: true }

  if (ev.event_type === 'ro_opened') {
    const p = ev.payload
    const ro = createRo({
      customerId: str(p, 'customer_id') ?? '', vehicleId: str(p, 'vehicle_id') ?? '',
      promiseAt: str(p, 'promise_at') ?? iso(Date.now() + 4 * 60 * MINUTE),
      bookedOpCodes: objs(p, 'booked_lines').flatMap((l) => str(l, 'op_code') ?? []),
    })
    return remember(ev, resultFor(ro, 1))
  }
  if (!ev.ro_id) throw new ApiError(422, 'ro_id is required')
  const ro = findById(ev.ro_id)
  const v = ro.view
  const rule = EVENT_RULES[ev.event_type]
  if (!rule.from.includes(v.stage)) {
    throw new ApiError(409, `event ${ev.event_type} is not valid in stage ${v.stage}`)
  }
  const p = ev.payload
  let created = 0
  switch (ev.event_type) {
    case 'tech_clock_on':
      created = 1
      addMessage(ro, 'in_bay', {
        en: `Your ${v.vehicle.model} is now in the bay and our technician has started.`,
        es: `Su ${v.vehicle.model} ya está en el área de servicio y el técnico comenzó.`,
      }, 'sent', null)
      break
    case 'mpi_uploaded':
      for (const f of objs(p, 'findings')) v.findings.push(buildFinding(f))
      break
    case 'estimate_created':
      created = applyEstimate(ro, p)
      break
    case 'parts_hold': {
      const code = str(p, 'op_code')
      const line = v.all_lines.find((l) => l.op_code === code)
      if (line) {
        line.parts_in_stock = false
        line.parts_eta = str(p, 'eta') ?? iso(Date.now() + 90 * MINUTE)
      }
      break
    }
    case 'parts_arrived': {
      for (const l of v.all_lines.filter((x) => x.op_code === str(p, 'op_code'))) {
        l.parts_in_stock = true
        l.parts_eta = null
      }
      break
    }
    case 'vehicle_staged':
      created = 1
      break
    default:
      break
  }
  if (rule.to) setStage(ro, rule.to)
  if (ev.event_type === 'qc_passed') for (const l of v.all_lines) if (l.status === 'approved') l.status = 'completed'
  recompute(ro)
  if (ev.event_type === 'parts_hold' && v.etd.status !== 'on_track') {
    addMessage(ro, 'delay', DELAY_TEXT, 'draft', null)
    created++
  }
  if (ev.event_type === 'vehicle_staged') {
    addMessage(ro, 'ready', {
      en: `Your ${v.vehicle.model} is washed and waiting at the front.`,
      es: `Su ${v.vehicle.model} está lavado y lo espera al frente.`,
    }, 'sent', null)
  }
  if (ev.event_type === 'vehicle_picked_up') {
    created++
    addMessage(ro, 'wrapup', {
      en: 'Thanks for visiting. Your service summary is ready in your link.',
      es: 'Gracias por su visita. El resumen de su servicio está en su enlace.',
    }, 'sent', null)
  }
  v.events.unshift({ id: nextId(), event_type: ev.event_type, source: ev.source, occurred_at: ev.occurred_at ?? iso(Date.now()), payload: p })
  return remember(ev, resultFor(ro, created))
}

const resultFor = (ro: MockRo, created: number): EventResult => ({
  ro_id: ro.view.ro_id, stage: ro.view.stage, customer_step: ro.view.customer_step, etd: ro.view.etd,
  messages_created: created, duplicate: false,
})

function remember(ev: DmsEvent, result: EventResult): EventResult {
  seenKeys.set(ev.idempotency_key, result)
  return result
}

// ---------- customer projection and actions ----------

export function projectCustomer(ro: MockRo): CustomerRoView {
  const v = ro.view
  const lang = v.customer.language
  const lines = v.all_lines
    .filter((l) => l.status !== 'draft')
    .map((l) => ({ ...l, explanation: ro.lineTexts[l.id]?.[lang] ?? null }))
  const done = STAGE_TO_STEP[v.stage] === 'ready' || STAGE_TO_STEP[v.stage] === 'done'
  const wrapup = done
    ? {
        completed: v.all_lines.filter((l) => l.status === 'approved' || l.status === 'completed').map((l) => l.description),
        deferred: v.all_lines.filter((l) => l.status === 'deferred').map((l) => l.description),
        next_service_due: iso(Date.now() + 180 * 24 * 60 * MINUTE).slice(0, 10),
        rated: v.wrapup?.rated ?? false,
      }
    : null
  v.wrapup = wrapup
  return {
    ro_id: v.ro_id, ro_number: v.ro_number, vehicle: v.vehicle,
    customer: { first_name: v.customer.first_name, language: lang, sms_opt_in: v.customer.sms_opt_in },
    dealership: v.dealership, advisor: v.advisor, stage: v.stage, customer_step: v.customer_step, is_ready: v.is_ready,
    promise_at: v.promise_at, etd: v.etd, timeline: v.timeline, lines, delay: v.delay, questions: v.questions,
    wrapup, pay_url: v.pay_url, payment: v.payment ?? null,
  }
}

function openQuestion(ro: MockRo, text: string, answer: string | null, handoff: boolean): string {
  const id = uuid()
  ro.view.questions.push({ id, question: text, answer, handoff, advisor_reply: null, created_at: iso(Date.now()) })
  if (handoff) {
    ro.view.open_questions.push({ id, question: text, advisor_draft: 'Happy to help. Let me check on that and get right back to you.', created_at: iso(Date.now()) })
  }
  return id
}

export function decide(ro: MockRo, lineId: string, decision: CustomerDecision, question?: string): CustomerRoView {
  const line = ro.view.all_lines.find((l) => l.id === lineId)
  if (!line) throw new ApiError(404, 'unknown line')
  if (decision === 'ask_advisor') {
    openQuestion(ro, question || `Question about ${line.description}`, null, true)
  } else {
    line.status = decision === 'approved' ? 'approved' : 'deferred'
  }
  audit(ro, 'customer', `customer.${decision}`, { line_id: lineId })
  recompute(ro)
  return projectCustomer(ro)
}

export function ask(ro: MockRo, question: string): { id: string; answer: string | null; handoff: boolean } {
  const handoff = /call|speak|talk|human|person|discount|cheaper|refund|why/i.test(question)
  const lang = ro.view.customer.language
  const answer = handoff
    ? (lang === 'en' ? 'I have sent your question to your advisor, who will reply shortly.' : 'Envié su pregunta a su asesor, quien responderá pronto.')
    : (lang === 'en'
        ? `Your car is currently at the "${ro.view.stage.replace('_', ' ')}" step. Check the timeline above for the latest.`
        : `Su auto está en la etapa "${ro.view.stage.replace('_', ' ')}". Consulte la línea de tiempo para lo más reciente.`)
  const id = openQuestion(ro, question, answer, handoff)
  return { id, answer, handoff }
}

export function resolveQuestion(ro: MockRo, questionId: string): void {
  if (!ro.view.questions.some((q) => q.id === questionId)) throw new ApiError(404, 'unknown question')
  ro.view.questions = ro.view.questions.filter((q) => q.id !== questionId)
  ro.view.open_questions = ro.view.open_questions.filter((q) => q.id !== questionId)
  audit(ro, 'customer', 'question.resolved', { question_id: questionId, deleted: true })
}

export function pickup(ro: MockRo, choice: PickupChoice, slotAt?: string): CustomerRoView {
  ro.view.delay.chosen = choice
  audit(ro, 'customer', 'customer.pickup_choice', { choice, slot_at: slotAt ?? null })
  return projectCustomer(ro)
}

export function rate(ro: MockRo): void {
  if (ro.view.wrapup) ro.view.wrapup.rated = true
  else ro.view.wrapup = { completed: [], deferred: [], next_service_due: null, rated: true }
}

// ---------- advisor ----------

export function me(): AdvisorMe {
  return { advisor_id: ADVISOR.id, display_name: ADVISOR.display_name, dealership: DEALERSHIP }
}

const PRIORITY: AttentionBadge[] = ['held', 'question', 'spec_mismatch', 'frustration', 'decision_wait', 'delay']

export function queue(): QueueItem[] {
  const items = listRos().filter((r) => r.view.stage !== 'closed').map((ro): QueueItem => {
    const v = ro.view
    const sent = v.all_lines.filter((l) => l.status === 'sent')
    const oldest = sent.length > 0 ? Math.min(...sent.map((l) => ro.sentAt[l.id] ?? Date.now())) : null
    const waiting = oldest === null ? null : Math.floor((Date.now() - oldest) / MINUTE)
    const held = v.messages.filter((m) => m.status === 'held').length
    const mismatches = v.findings.filter((f) => f.spec_check === 'mismatch').length
    const frustration = v.questions.some((q) => /angry|frustrat|unacceptable|still waiting/i.test(q.question))
    const attention: AttentionBadge[] = []
    if (held > 0) attention.push('held')
    if (v.open_questions.length > 0) attention.push('question')
    if (mismatches > 0) attention.push('spec_mismatch')
    if (frustration) attention.push('frustration')
    if (waiting !== null && waiting >= 10) attention.push('decision_wait')
    if (v.etd.status !== 'on_track') attention.push('delay')
    return {
      ro_id: v.ro_id, ro_number: v.ro_number, customer_first_name: v.customer.first_name,
      vehicle: `${v.vehicle.year ?? ''} ${v.vehicle.make} ${v.vehicle.model}`.trim(), stage: v.stage, etd: v.etd,
      frustration_flag: frustration, pending_messages: v.messages.filter((m) => m.status === 'draft' || m.status === 'held').length,
      held_messages: held, open_questions: v.open_questions.length, spec_mismatches: mismatches,
      decision_waiting_minutes: waiting, promise_at: v.promise_at, attention,
    }
  })
  const score = (i: QueueItem) => {
    const first = PRIORITY.findIndex((p) => i.attention.includes(p))
    return first === -1 ? PRIORITY.length : first
  }
  return items.sort((a, b) => score(a) - score(b))
}

function findMessage(messageId: string): { ro: MockRo; msg: AdvisorMessage } {
  for (const ro of listRos()) {
    const msg = ro.view.messages.find((m) => m.id === messageId)
    if (msg) return { ro, msg }
  }
  throw new ApiError(404, 'unknown message')
}

export function sendMessage(messageId: string, text?: string): AdvisorMessage {
  const { ro, msg } = findMessage(messageId)
  if (msg.status === 'sent') return msg
  const body = text?.trim() || msg.draft_en
  deliver(ro, msg, text?.trim() ? body : (ro.messageTexts[msg.id]?.[ro.view.customer.language] ?? body))
  recompute(ro)
  audit(ro, 'advisor', 'advisor.sent_message', { message_id: msg.id })
  return msg
}

export function holdMessage(messageId: string, reason?: string): AdvisorMessage {
  const { ro, msg } = findMessage(messageId)
  msg.status = 'held'
  msg.hold_reason = reason ?? 'Held by advisor'
  audit(ro, 'advisor', 'advisor.held_message', { message_id: msg.id })
  return msg
}

export function callInstead(messageId: string): AdvisorMessage {
  const { ro, msg } = findMessage(messageId)
  msg.status = 'suppressed'
  msg.hold_reason = 'advisor will call'
  audit(ro, 'advisor', 'advisor.call_instead', { message_id: msg.id })
  return msg
}

export function replyQuestion(questionId: string, text: string): OpenQuestion {
  for (const ro of listRos()) {
    const open = ro.view.open_questions.find((q) => q.id === questionId)
    if (!open) continue
    const q = ro.view.questions.find((x) => x.id === questionId)
    if (q) q.advisor_reply = text
    ro.view.open_questions = ro.view.open_questions.filter((x) => x.id !== questionId)
    const msg = addMessage(ro, 'answer', { en: text, es: text }, 'draft', null)
    deliver(ro, msg, text)
    audit(ro, 'advisor', 'advisor.replied', { question_id: questionId })
    return open
  }
  throw new ApiError(404, 'unknown question')
}

export function overrideEtd(ro: MockRo, body: EtdOverrideBody): Etd {
  const before = ro.view.etd
  ro.view.etd = { ...before, window_start: body.window_start, window_end: body.window_end, reasons: [body.note ?? 'Advisor set this window', ...before.reasons] }
  ro.view.etd_detail.projected_done = body.window_end
  audit(ro, 'advisor', 'advisor.etd_override', { before: before.window_end, after: body.window_end })
  return ro.view.etd
}

export function addLine(ro: MockRo, body: AdvisorLineBody): EstimateLineView {
  const line = makeLine(body.op_code, { ...body }, true, 'draft')
  line.severity = body.severity ?? 'yellow'
  line.urgency = urgencyFor(line.severity)
  ro.lineTexts[line.id] = { en: explain(body.op_code, line.severity, null, 'en'), es: explain(body.op_code, line.severity, null, 'es') }
  ro.view.all_lines.push(line)
  addMessage(ro, 'estimate', {
    en: `We added a recommendation: ${opName(body.op_code, 'en')}. Open your link to review.`,
    es: `Agregamos una recomendación: ${opName(body.op_code, 'es')}. Abra su enlace para revisar.`,
  }, 'draft', line.id)
  recompute(ro)
  return line
}

// ---------- simulator ----------

export function outboxList(limit: number): OutboxMessage[] {
  return outbox.slice(0, limit)
}

export function replayDay(body: SimReplayBody): string[] {
  const created: string[] = []
  const steps: ((ro: MockRo) => DmsEvent)[] = [
    (ro) => event(ro, 'bay_assigned', 'dispatcher', { bay: 'B3' }),
    (ro) => event(ro, 'tech_clock_on', 'technician', {}),
    (ro) => event(ro, 'mpi_uploaded', 'technician', { findings: [pickNote()] }),
    (ro) => event(ro, 'estimate_created', 'advisor', { lines: [{ op_code: ro.view.findings[0]?.op_code ?? 'LOF', menu: true }] }),
    (ro) => event(ro, 'repair_started', 'technician', {}),
    (ro) => event(ro, 'qc_passed', 'technician', {}),
    (ro) => event(ro, 'vehicle_staged', 'porter', {}),
  ]
  for (let i = 0; i < body.ro_count; i++) {
    const customer = CATALOG.customers[i % CATALOG.customers.length]
    const ro = createRo({
      customerId: customer.id, vehicleId: customer.vehicles[0].id,
      promiseAt: iso(Date.now() + 4 * 60 * MINUTE), bookedOpCodes: ['LOF'],
    })
    created.push(ro.view.ro_id)
    steps.forEach((step, n) => {
      setTimeout(() => {
        try {
          applyEvent(step(ro))
        } catch {
          // A replayed step can be invalid if the demo moved the RO; skip it.
        }
      }, ((n + 1) * 6000 + i * 1500) / Math.max(body.speed, 1))
    })
  }
  return created
}

const event = (ro: MockRo, type: DmsEvent['event_type'], source: DmsEvent['source'], payload: Payload): DmsEvent =>
  ({ ro_id: ro.view.ro_id, event_type: type, source, idempotency_key: uuid(), payload })

function pickNote(): Payload {
  const note = CATALOG.sample_notes[Math.floor(Math.random() * CATALOG.sample_notes.length)]
  return { ...note }
}
