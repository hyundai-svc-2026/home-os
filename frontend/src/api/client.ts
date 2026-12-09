import type {
  AdminNotice,
  AiAnswered,
  ApiErrorBody,
  Chat,
  Dashboard,
  DeliveryBreakdown,
  Device,
  DeviceClass,
  FollowUpKind,
  Inquiry,
  Interest,
  Notice,
  NoticeAction,
  NoticeActionResult,
  NoticePatch,
  NoticeSource,
  NoticeTemplate,
  Parcel,
  PresenceResult,
  PresenceSignal,
  Proposal,
  ProposalAction,
  PublishResult,
  ResidentNotice,
} from './types'

export const API_BASE = '/api'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method }
  if (body instanceof FormData) {
    init.body = body
  } else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json' }
  }
  const response = await fetch(`${API_BASE}${path}`, init)
  const text = await response.text()
  const data: unknown = text ? JSON.parse(text) : null
  if (!response.ok) {
    const error = (data as ApiErrorBody | null)?.error
    throw new ApiError(response.status, error?.code ?? 'HTTP_ERROR', error?.message ?? `요청이 실패했습니다 (${response.status}).`)
  }
  return data as T
}

const household = (id: string) => `/households/${encodeURIComponent(id)}`

export const api = {
  dashboard: (id: string) => request<Dashboard>('GET', `${household(id)}/dashboard`),
  dismissNotification: (id: string, notificationId: string) =>
    request<{ id: string; dismissed: boolean }>('DELETE', `${household(id)}/notifications/${encodeURIComponent(notificationId)}`),

  listNotices: () => request<{ items: Notice[] }>('GET', '/admin/notices'),
  registerNotice: (source: NoticeSource, content: string | File) => {
    const form = new FormData()
    form.append('source', source)
    if (typeof content === 'string') form.append('text', content)
    else form.append('file', content)
    return request<Notice>('POST', '/admin/notices', form)
  },
  adminNotice: (noticeId: string) => request<AdminNotice>('GET', `/admin/notices/${encodeURIComponent(noticeId)}`),
  editNotice: (noticeId: string, patch: NoticePatch) =>
    request<Notice>('PATCH', `/admin/notices/${encodeURIComponent(noticeId)}`, patch),
  inquiries: (state?: Inquiry['state']) =>
    request<{ items: Inquiry[] }>('GET', state ? `/admin/inquiries?state=${encodeURIComponent(state)}` : '/admin/inquiries'),
  answerInquiry: (inquiryId: string, answer: string) =>
    request<Inquiry>('PUT', `/admin/inquiries/${encodeURIComponent(inquiryId)}/answer`, { answer }),
  suggestContinuation: (template: NoticeTemplate, title: string, body: string) =>
    request<{ suggestion: string | null }>('POST', '/admin/notices/continuation', { template, title, body }),
  previewDelivery: (noticeId: string, revision: number, changes?: NoticePatch) =>
    request<{ noticeId: string; revision: number; breakdown: DeliveryBreakdown }>(
      'POST',
      `/admin/notices/${encodeURIComponent(noticeId)}/delivery-preview`,
      changes ? { revision, changes } : { revision },
    ),
  aiAnswered: () => request<AiAnswered>('GET', '/admin/inquiries/ai-answered'),
  publishNotice: (noticeId: string, revision: number) =>
    request<PublishResult>('POST', `/admin/notices/${encodeURIComponent(noticeId)}/publish`, { revision }),
  batchPublish: (notices: { noticeId: string; revision: number }[]) =>
    request<{ items: PublishResult[]; breakdown: PublishResult['breakdown'] }>('POST', '/admin/notices/batch-publish', { notices }),

  residentNotice: (id: string, noticeId: string) =>
    request<ResidentNotice>('GET', `${household(id)}/notices/${encodeURIComponent(noticeId)}`),
  noticeAction: (id: string, noticeId: string, action: NoticeAction) =>
    request<NoticeActionResult>('POST', `${household(id)}/notices/${encodeURIComponent(noticeId)}/actions`, { action }),
  noticeOriginalUrl: (noticeId: string) => `${API_BASE}/notices/${encodeURIComponent(noticeId)}/original`,

  chats: (id: string, noticeId?: string) =>
    request<{ items: Chat[] }>('GET', noticeId ? `${household(id)}/chat?noticeId=${encodeURIComponent(noticeId)}` : `${household(id)}/chat`),
  ask: (id: string, question: string, noticeId: string | null = null) =>
    request<Chat>('POST', `${household(id)}/chat`, noticeId ? { question, noticeId } : { question }),

  devices: (id: string) => request<{ items: Device[] }>('GET', `${household(id)}/devices`),
  classifyDevice: (id: string, deviceId: string, deviceClass: DeviceClass) =>
    request<Device>('PATCH', `${household(id)}/devices/${encodeURIComponent(deviceId)}`, { action: '분류', class: deviceClass }),
  skipOnboarding: (id: string, deviceId: string) =>
    request<Device>('PATCH', `${household(id)}/devices/${encodeURIComponent(deviceId)}`, { action: '온보딩 건너뛰기' }),
  setOnReturn: (id: string, deviceId: string, enabled: boolean) =>
    request<Device>('PATCH', `${household(id)}/devices/${encodeURIComponent(deviceId)}`, { action: '귀가 전 켜기', enabled }),
  simulateDevice: (id: string, deviceId: string, reading: { switch?: 'on' | 'off'; power?: number }) =>
    request<Device>('PATCH', `/demo${household(id)}/devices/${encodeURIComponent(deviceId)}`, reading),

  interests: (id: string) => request<{ items: Interest[]; mutedTopics: string[] }>('GET', `${household(id)}/interests`),
  addInterest: (id: string, text: string) => request<Interest>('POST', `${household(id)}/interests`, { text }),
  unmuteTopic: (id: string, topic: string) =>
    request<{ topic: string; applied: boolean; mutedTopics: string[] }>('DELETE', `${household(id)}/muted-topics/${encodeURIComponent(topic)}`),
  proposal: (id: string, proposalId: string) =>
    request<Proposal>('GET', `${household(id)}/proposals/${encodeURIComponent(proposalId)}`),
  decide: (id: string, proposalId: string, action: ProposalAction) =>
    request<Proposal>('POST', `${household(id)}/proposals/${encodeURIComponent(proposalId)}/decision`, { action }),
  followUp: (id: string, proposalId: string, device: string, kind: FollowUpKind, accepted: boolean) =>
    request<Proposal>('POST', `${household(id)}/proposals/${encodeURIComponent(proposalId)}/follow-ups`, { device, kind, accepted }),

  resetDemo: () => request<{ reset: boolean; now: string }>('POST', '/demo/reset'),
  getClock: () => request<{ now: string }>('GET', '/demo/clock'),
  setClock: (now: string) => request<{ now: string }>('PUT', '/demo/clock', { now }),
  clearNotifications: (id: string) => request<{ removed: number }>('DELETE', `/demo${household(id)}/notifications`),
  addParcel: (id: string, count: number) => request<Parcel>('POST', `/demo${household(id)}/parcels`, { count }),

  presence: (id: string, signal: PresenceSignal) =>
    request<PresenceResult>('POST', '/presence-events', { household: id, signal }),
  vehicle: (id: string, direction: '입차' | '출차') =>
    request<PresenceResult>('POST', '/vehicle-events', { place: 'G-PARK', household: id, direction }),
  access: (id: string) => request<PresenceResult>('POST', '/access-events', { place: 'G-103-ENT', household: id }),
}
