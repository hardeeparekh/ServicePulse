import { rawRequest, request } from './client'
import type {
  AdvisorLineBody, AdvisorMe, AdvisorMessage, AdvisorRoView, CustomerRoView, CustomerStep, DecisionBody, DmsEvent, Etd,
  EtdOverrideBody, EstimateLineView, EventResult, Language, OkResult, OpenQuestion, Outbox, PaymentOrderResponse,
  PaymentVerifyBody, MediaView, PickupBody, QueueItem, QuestionResult, RatingBody, SimCatalog, SimReplayBody, SimReplayResult,
  SimMedia, SimRoBody, SimRoResult, SimRoSummary,
} from './types'

const enc = encodeURIComponent

export const customerApi = {
  get: (token: string) => request<CustomerRoView>('GET', `/c/${enc(token)}`),
  decide: (token: string, lineId: string, body: DecisionBody) =>
    request<CustomerRoView>('POST', `/c/${enc(token)}/lines/${enc(lineId)}/decision`, { body }),
  decideMedia: (token: string, mediaId: string, decision: 'approved' | 'declined', note?: string) =>
    request<CustomerRoView>('POST', `/c/${enc(token)}/media/${enc(mediaId)}/decision`, { body: { decision, note } }),
  ask: (token: string, question: string) =>
    request<QuestionResult>('POST', `/c/${enc(token)}/questions`, { body: { question } }),
  /** Permanently deletes the question and its answers. */
  resolveQuestion: (token: string, questionId: string) =>
    request<void>('DELETE', `/c/${enc(token)}/questions/${enc(questionId)}`),
  pickup: (token: string, body: PickupBody) =>
    request<CustomerRoView>('POST', `/c/${enc(token)}/pickup`, { body }),
  rate: (token: string, body: RatingBody) => request<OkResult>('POST', `/c/${enc(token)}/rating`, { body }),
  setLanguage: (token: string, language: Language) =>
    request<OkResult>('POST', `/c/${enc(token)}/language`, { body: { language } }),
  optOut: (token: string) => request<OkResult>('POST', `/c/${enc(token)}/opt-out`),
  createPayOrder: (token: string) => request<PaymentOrderResponse>('POST', `/c/${enc(token)}/pay/order`),
  verifyPayment: (token: string, body: PaymentVerifyBody) =>
    request<CustomerRoView>('POST', `/c/${enc(token)}/pay/verify`, { body }),
}

export const advisorApi = {
  me: () => request<AdvisorMe>('GET', '/advisor/me', { advisor: true }),
  queue: () => request<QueueItem[]>('GET', '/advisor/queue', { advisor: true }),
  ro: (roId: string) => request<AdvisorRoView>('GET', `/advisor/ros/${enc(roId)}`, { advisor: true }),
  send: (messageId: string, text?: string) =>
    request<AdvisorMessage>('POST', `/advisor/messages/${enc(messageId)}/send`, { advisor: true, body: { text } }),
  hold: (messageId: string, reason?: string) =>
    request<AdvisorMessage>('POST', `/advisor/messages/${enc(messageId)}/hold`, { advisor: true, body: { reason } }),
  callInstead: (messageId: string) =>
    request<AdvisorMessage>('POST', `/advisor/messages/${enc(messageId)}/call-instead`, { advisor: true }),
  reply: (questionId: string, text: string) =>
    request<OpenQuestion>('POST', `/advisor/questions/${enc(questionId)}/reply`, { advisor: true, body: { text } }),
  overrideEtd: (roId: string, body: EtdOverrideBody) =>
    request<Etd>('POST', `/advisor/ros/${enc(roId)}/etd/override`, { advisor: true, body }),
  addLine: (roId: string, body: AdvisorLineBody) =>
    request<EstimateLineView>('POST', `/advisor/ros/${enc(roId)}/lines`, { advisor: true, body }),
  setStage: (roId: string, step: CustomerStep) =>
    request<AdvisorRoView>('POST', `/advisor/ros/${enc(roId)}/stage`, { advisor: true, body: { step } }),
  shareMedia: (roId: string, mediaId: string) =>
    request<MediaView>('POST', `/advisor/ros/${enc(roId)}/media/${enc(mediaId)}/share`, { advisor: true }),
  deleteMedia: (roId: string, mediaId: string) =>
    request<void>('DELETE', `/advisor/ros/${enc(roId)}/media/${enc(mediaId)}`, { advisor: true }),
}

export const simApi = {
  catalog: () => request<SimCatalog>('GET', '/sim/catalog'),
  createRo: (body: SimRoBody) => request<SimRoResult>('POST', '/sim/ro', { body }),
  replayDay: (body: SimReplayBody) => request<SimReplayResult>('POST', '/sim/replay-day', { body }),
  outbox: (limit = 50) => request<Outbox>('GET', '/sim/outbox', { query: { limit } }),
  ros: () => request<SimRoSummary[]>('GET', '/sim/ros'),
  emailLink: (roId: string) => request<{ sent_to: string }>('POST', `/sim/ros/${roId}/email-link`),
  event: (body: DmsEvent) => request<EventResult>('POST', '/events', { body }),
  media: (roId: string) => request<SimMedia>('GET', `/sim/ros/${enc(roId)}/media`),
  uploadMedia: async (roId: string, file: File, caption: string, lineId: string): Promise<MediaView> => {
    const form = new FormData()
    form.append('file', file)
    if (caption) form.append('caption', caption)
    if (lineId) form.append('estimate_line_id', lineId)
    return (await rawRequest('POST', `/sim/ros/${enc(roId)}/media`, form)).json() as Promise<MediaView>
  },
  deleteMedia: (roId: string, mediaId: string) => request<void>('DELETE', `/sim/ros/${enc(roId)}/media/${enc(mediaId)}`),
}
