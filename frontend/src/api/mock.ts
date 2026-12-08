import { ApiError } from './errors'
import { CATALOG } from './fixtures/catalog'
import { seedMock } from './fixtures/seed'
import * as engine from './mockEngine'
import type {
  AdvisorLineBody, CustomerStep, DecisionBody, DmsEvent, EtdOverrideBody, Language, PickupBody, SimReplayBody, SimRoBody,
} from './types'

const LATENCY_MS = 120
let seeded = false

type Body = unknown
type Handler = (params: string[], body: Body, query: URLSearchParams) => unknown

const asBody = <T>(body: Body): T => body as T

interface Route { method: string; pattern: RegExp; handler: Handler }

const route = (method: string, pattern: string, handler: Handler): Route => ({
  method,
  pattern: new RegExp(`^${pattern}$`),
  handler,
})

const ROUTES: Route[] = [
  route('GET', '/c/([^/]+)', ([t]) => engine.projectCustomer(engine.findByToken(t))),
  route('POST', '/c/([^/]+)/lines/([^/]+)/decision', ([t, l], b) => {
    const body = asBody<DecisionBody>(b)
    return engine.decide(engine.findByToken(t), l, body.decision, body.question)
  }),
  route('DELETE', '/c/([^/]+)/questions/([^/]+)', ([t, q]) => engine.resolveQuestion(engine.findByToken(t), q)),
  route('POST', '/c/([^/]+)/questions', ([t], b) => engine.ask(engine.findByToken(t), asBody<{ question: string }>(b).question)),
  route('POST', '/c/([^/]+)/pickup', ([t], b) => {
    const body = asBody<PickupBody>(b)
    return engine.pickup(engine.findByToken(t), body.choice, body.slot_at)
  }),
  route('POST', '/c/([^/]+)/rating', ([t]) => {
    engine.rate(engine.findByToken(t))
    return { ok: true }
  }),
  route('POST', '/c/([^/]+)/language', ([t], b) => {
    engine.findByToken(t).view.customer.language = asBody<{ language: Language }>(b).language
    return { ok: true }
  }),
  route('POST', '/c/([^/]+)/opt-out', ([t]) => {
    engine.findByToken(t).view.customer.sms_opt_in = false
    return { ok: true }
  }),

  route('GET', '/advisor/me', () => engine.me()),
  route('GET', '/advisor/queue', () => engine.queue()),
  route('GET', '/advisor/ros/([^/]+)', ([id]) => engine.findById(id).view),
  route('POST', '/advisor/messages/([^/]+)/send', ([id], b) => engine.sendMessage(id, asBody<{ text?: string }>(b).text)),
  route('POST', '/advisor/messages/([^/]+)/hold', ([id], b) => engine.holdMessage(id, asBody<{ reason?: string }>(b).reason)),
  route('POST', '/advisor/messages/([^/]+)/call-instead', ([id]) => engine.callInstead(id)),
  route('POST', '/advisor/questions/([^/]+)/reply', ([id], b) => engine.replyQuestion(id, asBody<{ text: string }>(b).text)),
  route('POST', '/advisor/ros/([^/]+)/etd/override', ([id], b) => engine.overrideEtd(engine.findById(id), asBody<EtdOverrideBody>(b))),
  route('POST', '/advisor/ros/([^/]+)/stage', ([id], b) => engine.setStep(engine.findById(id), asBody<{ step: CustomerStep }>(b).step)),
  route('POST', '/advisor/ros/([^/]+)/lines', ([id], b) => engine.addLine(engine.findById(id), asBody<AdvisorLineBody>(b))),

  route('POST', '/events', (_p, b) => engine.applyEvent(asBody<DmsEvent>(b))),

  route('GET', '/sim/catalog', () => CATALOG),
  route('POST', '/sim/ro', (_p, b) => engine.createSimRo(asBody<SimRoBody>(b))),
  route('POST', '/sim/replay-day', (_p, b) => ({ started: true, ro_ids: engine.replayDay(asBody<SimReplayBody>(b)) })),
  route('POST', '/sim/ros/([^/]+)/email-link', ([id]) => ({ sent_to: engine.findById(id).view.customer.email ?? '' })),
  route('GET', '/sim/outbox', (_p, _b, q) => ({ messages: engine.outboxList(Number(q.get('limit') ?? 50)) })),
  route('GET', '/sim/ros', () =>
    engine.listRos()
      .filter((r) => r.view.stage !== 'closed')
      .map((r) => {
        const c = r.view.customer
        const v = r.view.vehicle
        const fullName = [c.first_name, c.last_name].filter(Boolean).join(' ')
        const vehicleLabel = [v.year, v.make, v.model].filter(Boolean).join(' ')
        return {
          ro_id: r.view.ro_id,
          ro_number: r.view.ro_number,
          stage: r.view.stage,
          etd_status: r.view.etd.status,
          customer_first_name: c.first_name,
          customer_name: fullName,
          customer_email: c.email ?? null,
          customer_phone: c.phone_e164,
          vehicle: vehicleLabel,
          vehicle_number: v.vehicle_number ?? null,
          advisor_name: r.view.advisor?.display_name ?? null,
          promise_at: r.view.promise_at,
          booked_work: r.view.all_lines.filter((l) => !l.is_asr).map((l) => l.description),
          customer_link: engine.customerLink(r),
        }
      })),
]

/** In-memory stand-in for the backend. Same paths, shapes and errors as docs/api-contract.md. */
export async function mockRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!seeded) {
    seeded = true
    seedMock()
  }
  await new Promise((resolve) => setTimeout(resolve, LATENCY_MS))
  const [pathname, search = ''] = path.split('?')
  for (const r of ROUTES) {
    if (r.method !== method) continue
    const match = r.pattern.exec(pathname)
    if (!match) continue
    const result = r.handler(match.slice(1).map(decodeURIComponent), body, new URLSearchParams(search))
    return structuredClone(result) as T
  }
  throw new ApiError(404, `no mock route for ${method} ${pathname}`)
}
