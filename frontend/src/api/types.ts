export type Stage = 'checked_in'|'dispatched'|'in_bay'|'inspection'|'quote'|'awaiting_decision'|'parts_hold'|'repair'|'qc'|'staged'|'picked_up'|'closed'
export type CustomerStep = 'check_in'|'in_bay'|'inspection'|'decision'|'repair'|'qc'|'ready'|'done'
export type EtdStatus = 'on_track'|'at_risk'|'late'
export type Severity = 'green'|'yellow'|'red'|'safety'
export type Urgency = 'now'|'soon'|'monitor'
export type LineStatus = 'draft'|'sent'|'approved'|'deferred'|'declined'|'completed'
export type MessageKind = 'checked_in'|'in_bay'|'estimate'|'delay'|'ready'|'wrapup'|'answer'|'reminder'
export type MessageStatus = 'draft'|'held'|'approved'|'sent'|'failed'|'suppressed'
export type Language = 'en'|'es'
export type PickupChoice = 'new_slot'|'shuttle'|'loaner'|'overnight'

export interface TimelineStep { step: CustomerStep; reached_at: string | null; current: boolean }

export interface MediaView {
  id: string; kind: 'photo' | 'video'; content_type: string; url: string | null
  caption: string | null; estimate_line_id: string | null; shared: boolean; created_at: string
  customer_decision?: 'approved' | 'declined' | null; customer_note?: string | null; customer_decided_at?: string | null
}

export interface SimMedia {
  media: MediaView[]
  lines: { id: string; description: string }[]
}

export interface EstimateLineView {
  id: string; op_code: string; description: string; severity: Severity; urgency: Urgency | null
  total_cents: number; parts_cents: number; labor_cents: number; tax_cents: number
  status: LineStatus; is_asr: boolean; parts_in_stock: boolean; parts_eta: string | null
  explanation: string | null
  clip_url: string | null
  reading: number | null; reading_unit: string | null; spec_limit: number | null
  approve_by_for_same_day: string | null
}

export interface Etd { status: EtdStatus; window_start: string | null; window_end: string | null; reasons: string[] }

export interface CustomerQuestion {
  id: string; question: string; answer: string | null; handoff: boolean
  advisor_reply: string | null; created_at: string
}

export interface WrapupView { completed: string[]; deferred: string[]; next_service_due: string | null; rated: boolean }
export type PaymentStatus = 'unpaid' | 'created' | 'paid' | 'failed'
export interface PaymentView {
  status: PaymentStatus
  amount_cents: number
  amount_paise: number
  currency: string
  razorpay_order_id: string | null
  razorpay_payment_id: string | null
  paid_at: string | null
}
export interface PaymentOrderResponse {
  key_id: string
  order_id: string
  amount_paise: number
  amount_cents: number
  currency: string
  ro_number: string
  customer_name: string
  dealership_name: string
  description: string
}
export interface PaymentVerifyBody {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface CustomerRoView {
  ro_id: string; ro_number: string
  vehicle: { year: number | null; make: string; model: string; trim: string | null; vehicle_number?: string | null }
  customer: { first_name: string; language: Language; sms_opt_in: boolean }
  dealership: { name: string; phone: string | null }
  advisor: { display_name: string } | null
  stage: Stage; customer_step: CustomerStep; is_ready: boolean
  promise_at: string; etd: Etd
  timeline: TimelineStep[]
  lines: EstimateLineView[]
  delay: { active: boolean; message: string | null; options: PickupChoice[]; chosen: string | null }
  questions: CustomerQuestion[]
  wrapup: WrapupView | null
  pay_url: string | null
  payment?: PaymentView | null
  media?: MediaView[]
}

export type CustomerDecision = 'approved' | 'deferred' | 'ask_advisor'

export interface DecisionBody { decision: CustomerDecision; question?: string }
export interface PickupBody { choice: PickupChoice; slot_at?: string; note?: string }
export interface RatingBody { clarity_score: number; comment?: string }
export interface QuestionResult { id: string; answer: string | null; handoff: boolean }
export interface OkResult { ok: true }

export interface Dealership {
  id: string; name: string; timezone: string; auto_send_status_updates: boolean
  auto_send_estimates: boolean; advisor_hold_threshold_cents: number
}

export interface AdvisorMe { advisor_id: string; display_name: string; dealership: Dealership }

export type AttentionBadge = 'held'|'question'|'spec_mismatch'|'frustration'|'decision_wait'|'delay'

export interface QueueItem {
  ro_id: string; ro_number: string; customer_first_name: string; vehicle: string
  stage: Stage; etd: Etd; frustration_flag: boolean
  pending_messages: number; held_messages: number; open_questions: number; spec_mismatches: number
  decision_waiting_minutes: number | null
  promise_at: string
  attention: AttentionBadge[]
}

export interface Finding {
  id: string; op_code: string; tech_severity: Severity; reading: number | null; reading_unit: string | null
  spec_limit: number | null; spec_check: 'pass'|'mismatch'|'no_spec'; transcript: string | null
  explanation_en: string | null; explanation_es: string | null; estimate_line_id: string | null
}

export interface AdvisorMessage {
  id: string; kind: MessageKind; status: MessageStatus; draft_en: string; draft_es: string | null
  final_text: string | null; hold_reason: string | null; estimate_line_id: string | null
  created_at: string; sent_at: string | null
}

export interface OpenQuestion { id: string; question: string; advisor_draft: string | null; created_at: string }

export interface EtdDetail {
  status: EtdStatus; projected_done: string | null; approve_by_for_same_day: string | null
  reasons: string[]; inputs: Record<string, unknown>
}

export interface AuditEntry {
  id: number; actor_type: string; actor_id: string | null; action: string
  details: Record<string, unknown>; created_at: string
}

export interface RoEvent {
  id: number; event_type: string; source: string; occurred_at: string; payload: Record<string, unknown>
}

export interface AdvisorRoView extends CustomerRoView {
  customer: { first_name: string; last_name: string | null; phone_e164: string | null; email?: string | null; language: Language; sms_opt_in: boolean }
  all_lines: EstimateLineView[]
  findings: Finding[]
  messages: AdvisorMessage[]
  open_questions: OpenQuestion[]
  etd_detail: EtdDetail
  audit: AuditEntry[]
  events: RoEvent[]
}

export interface EtdOverrideBody { window_start: string; window_end: string; note?: string }

export interface AdvisorLineBody {
  op_code: string; description?: string; severity?: Severity; parts_cents?: number; labor_cents?: number
  labor_hours?: number; parts_in_stock?: boolean; parts_eta?: string; menu: boolean
}

export type EventType = 'ro_opened'|'bay_assigned'|'tech_clock_on'|'tech_clock_off'|'mpi_uploaded'|'estimate_created'|'parts_hold'|'parts_arrived'|'repair_started'|'qc_passed'|'vehicle_staged'|'vehicle_picked_up'|'ro_closed'
export type EventSource = 'system'|'advisor'|'technician'|'parts'|'dispatcher'|'porter'

export interface DmsEvent {
  ro_id?: string
  event_type: EventType
  source: EventSource
  idempotency_key: string
  occurred_at?: string
  payload: Record<string, unknown>
}

export interface EventResult {
  ro_id: string; stage: Stage; customer_step: CustomerStep; etd: Etd; messages_created: number; duplicate: boolean
}

export interface SimVehicle { id: string; year: number | null; make: string; model: string; trim: string | null; vehicle_number?: string | null }
export interface SimCustomer { id: string; first_name: string; email?: string | null; phone_e164: string | null; language: Language; vehicles: SimVehicle[] }
export interface SimAdvisor { id: string; display_name: string }
export interface SimOpCode { op_code: string; dms_label: string; customer_name_en: string; menu_price_cents: number; has_spec: boolean }
export interface SimSampleNote { op_code: string; transcript: string; reading: number | null; tech_severity: Severity }

export interface SimCatalog {
  dealerships: { id: string; name: string }[]
  customers: SimCustomer[]
  advisors: SimAdvisor[]
  op_codes: SimOpCode[]
  sample_notes: SimSampleNote[]
}

export interface SimRoBody {
  dealership_id: string
  customer_id?: string
  vehicle_id?: string
  customer_name?: string
  email?: string
  phone_e164?: string
  vehicle_number?: string
  advisor_id?: string
  promise_in_hours: number
  booked_op_codes: string[]
  other_booked_work?: string
}
export interface SimRoResult { ro_id: string; ro_number: string; customer_link: string }
export interface SimReplayBody { dealership_id: string; ro_count: number; speed: number }
export interface SimReplayResult { started: boolean; ro_ids: string[] }
export interface SimRoSummary {
  ro_id: string
  ro_number: string
  stage: Stage
  etd_status: EtdStatus
  customer_first_name?: string
  customer_name?: string
  customer_email?: string | null
  customer_phone?: string | null
  vehicle?: string
  vehicle_number?: string | null
  advisor_name?: string | null
  promise_at?: string
  booked_work?: string[]
  customer_link: string | null
}

export interface OutboxMessage {
  id: string; ro_id: string; to: string; text: string; kind: MessageKind; status: MessageStatus; sent_at: string | null
}
export interface Outbox { messages: OutboxMessage[] }
