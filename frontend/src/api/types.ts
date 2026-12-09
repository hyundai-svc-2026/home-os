export type Presence = { state: '집에 있음' | '외출 중'; since: string }

export type NotificationKind = '즉시' | '장소' | '제안' | '결과'

export type ResidentNotification = {
  id: string
  household: string
  sourceId: string
  sourceIds?: string[]
  kind: NotificationKind
  at: string
  message: string
  shown: boolean
  place: string | null
  placeLabel: string | null
}

export type BriefingItem = { noticeId: string; message: string; offerFollow: boolean }

export type Briefing = { id: string; date: string; at: string; items: BriefingItem[]; dismissed: boolean }

export type ScheduleItem = { noticeId: string; title: string; start: string | null; end: string | null }

export type Parcel = { id: string; household: string; count: number; storedAt: string; pickedUp: boolean }

export type Delivery = '즉시' | '아침 브리핑' | '게시판'

export type BoardItem = {
  noticeId: string
  title: string
  category: string
  delivery: Delivery
  publishedAt: string
}

export type Dashboard = {
  household: string
  asOf: string
  presence: Presence
  notifications: ResidentNotification[]
  briefing: Briefing | null
  today: { upcoming: ScheduleItem[]; ongoing: ScheduleItem[]; ended: ScheduleItem[]; parcels: Parcel[] }
  board: BoardItem[]
}

export type NoticeSource = '글' | '사진' | 'PDF'

export const NOTICE_TYPES = ['정전 점검', '단수', '세대 소독', '승강기 점검', '주차 구역 공사', '시설 이용 중단', '모집', '행사', '홍보', '결과 안내', '기타'] as const

export const NOTICE_TOPICS = ['어린이 프로그램', '주민 행사', '운동·건강', '문화·강좌', '생활 점검', '시설·공사', '관리비·회의', '안전·질서', '환경·분리배출', '기타'] as const

export type Notice = {
  id: string
  source: NoticeSource
  original: string
  originalUrl: string | null
  revision: number
  activeVersion: number | null
  publishedAt: string | null
  status: '검토 중' | '전달됨'
  title: string
  type: string
  topic: string
  start: string | null
  end: string | null
  target: { dong: string; lines: string[] }
  timetable: { dong: string; lines: string[]; start: string; end: string }[]
  actionNeeded: boolean
  deadline: { at: string | null; firstCome: boolean; note: string | null }
  place: string | null
  alternative: string | null
}

export type PublishResult = {
  noticeId: string
  version: number
  publishedAt: string
  deliveries: { household: string; isTarget: boolean; category: string; score: number | null; delivery: Delivery }[]
  breakdown: { immediate: number; briefing: number; board: number }
}

export type HouseholdDelivery = PublishResult['deliveries'][number]

export type AdminNotice = Notice & { deliveries: HouseholdDelivery[] }

export type NoticePatch = Partial<
  Pick<Notice, 'title' | 'type' | 'topic' | 'start' | 'end' | 'target' | 'timetable' | 'actionNeeded' | 'deadline' | 'place' | 'alternative'>
>

export type Inquiry = {
  id: string
  question: string
  households: string[]
  count: number
  state: '답변 대기' | '답변 완료'
  answer: string | null
  createdAt: string | null
  answeredAt: string | null
}

export type AiAnswered = {
  count: number
  items: { id: string; household: string; noticeId: string | null; question: string; answer: string; grounds: ChatGround[]; createdAt: string }[]
}

export type DeliveryBreakdown = PublishResult['breakdown']

export type NoticeTemplate = '행사 모집' | '공사 점검' | '단수 정전' | '일반 안내'

export type PresenceSignal = '엘리베이터 호출' | '외출 버튼'

export type PresenceResult = { presence: Presence; proposalId: string | null }

export type JudgmentStep = { step: number; name: string; result: string }

export type Judgment = {
  noticeId: string
  household: string
  isTarget: boolean
  mySchedule: { start: string; end: string } | null
  mySchedules: { start: string; end: string }[]
  category: string
  interest: { interestId: string; relevance: number; reason: string } | null
  steps: JudgmentStep[]
  score: number | null
  delivery: Delivery
  message: string
}

export type NoticeAction = '열람' | '신청' | '관심 없음' | '계속 받기'

export type ResidentNotice = Notice & { judgment: Judgment; actions: NoticeAction[] }

export type Interest = {
  id: string
  field: string
  topic: string
  source: string
  strength: number
  state: '활성' | '휴면'
  lastReactedAt: string
  history: { at: string; event: string; delta: number; strength: number; noticeId: string | null }[]
}

export type NoticeActionResult = {
  noticeId: string
  action: NoticeAction
  applied: boolean
  interest: Interest | null
  mutedTopics: string[]
}

export type ChatGround = { kind: '공지' | '관리사무소 답변'; id: string; excerpt: string; answeredOn: string | null }

export type Chat = {
  id: string
  household: string
  noticeId: string | null
  question: string
  answer: string
  grounds: ChatGround[]
  inquiryId: string | null
  createdAt: string
  at: string
}

export type ProposalState = '승인 대기' | '승인됨' | '예약됨' | '처리 완료' | '차단 실패' | '다시 켜기 실패' | '실행 안 함'

export type ProposalAction = '승인' | '그대로 두기' | '집에 있어요' | '예약 취소'

export type FollowUpKind = '매번 확인' | '귀가 전 켜기'

export type Proposal = {
  id: string
  household: string
  trigger: string
  noticeId: string | null
  message: string
  reason: string
  state: ProposalState
  expiresAt: string
  steps: { device: string; command: 'on' | 'off'; at?: string }[]
  excluded: { device: string; reason: string }[]
  ask: { device: string; message: string } | null
  actions: ProposalAction[]
  followUps: { device: string; kind: FollowUpKind; message: string; answered: boolean }[]
  result: string | null
  resultAt: string | null
  stepResults: { device: string; command: 'on' | 'off'; confirmed: boolean; error: string | null; at: string }[]
}

export const DEVICE_CLASSES = ['발열', '상시 가동', '일반', '미분류'] as const

export type DeviceClass = (typeof DEVICE_CLASSES)[number]

export type Device = {
  id: string
  label: string
  class: DeviceClass
  state: string
  muteUntil: string | null
  lastPower: number | null
  onReturn: boolean
  switch: 'on' | 'off' | null
  power: number | null
  protected: boolean
  onboardingPending: boolean
}

export type ApiErrorBody = {
  error: { code: string; message: string; fields?: { path: string; message: string }[] }
}
