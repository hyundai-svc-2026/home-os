import type { Dashboard, Device, Proposal, ResidentNotice } from '../api/types'

export const scienceClass: ResidentNotice = {
  id: 'N-009',
  source: '사진',
  original: '어린이 겨울 과학 교실. 12월 20일 14:00. 선착순 20명을 모집합니다.',
  originalUrl: '/notices/N-009/original',
  revision: 1,
  activeVersion: 1,
  publishedAt: '2026-12-09T12:30:04+09:00',
  status: '전달됨',
  title: '어린이 겨울 과학 교실',
  type: '모집',
  topic: '어린이 프로그램',
  start: '2026-12-20T14:00:00+09:00',
  end: null,
  target: { dong: '', lines: [] },
  timetable: [],
  actionNeeded: false,
  deadline: { at: null, firstCome: true, note: '선착순 20명' },
  place: null,
  alternative: null,
  judgment: {
    noticeId: 'N-009',
    household: '103-804',
    isTarget: true,
    mySchedule: null,
    mySchedules: [],
    category: '원하는 정보',
    interest: { interestId: 'I-001', relevance: 1, reason: '어린이 대상 프로그램 모집임' },
    steps: [
      { step: 1, name: '대상', result: '전체 세대 대상' },
      { step: 2, name: '준비할 일', result: '없음' },
      { step: 3, name: '그만 받는 주제', result: '아님' },
      { step: 4, name: '관심 매칭', result: '아이 프로그램 · 높음 · 어린이 대상 프로그램 모집임' },
      { step: 5, name: '점수와 전달', result: '0.8 · 즉시 알림 · 선착순 20명' },
    ],
    score: 0.8,
    delivery: '즉시',
    message: '어린이 겨울 과학 교실 · 선착순 20명 · 말씀하신 아이 프로그램이에요',
  },
  actions: ['열람', '신청', '관심 없음'],
}

export const parkingWork: ResidentNotice = {
  ...scienceClass,
  id: 'N-008',
  source: '글',
  originalUrl: null,
  title: '지하 2층 C구역 보수 공사',
  type: '주차 구역 공사',
  topic: '시설·공사',
  start: '2026-12-09T09:00:00+09:00',
  end: '2026-12-09T22:00:00+09:00',
  deadline: { at: null, firstCome: false, note: null },
  place: 'G-PARK',
  alternative: 'B구역을 이용하세요.',
  judgment: { ...scienceClass.judgment, noticeId: 'N-008', interest: null, delivery: '즉시', message: '지하 2층 C구역 보수 공사' },
  actions: ['열람'],
}

export const heater: Device = {
  id: 'plug-A',
  label: '전기히터',
  class: '발열',
  state: '매번 확인',
  muteUntil: null,
  lastPower: 850,
  onReturn: false,
  switch: 'on',
  power: 850,
  protected: false,
  onboardingPending: false,
}

export const devices: Device[] = [
  heater,
  { ...heater, id: 'plug-B', label: '공유기', class: '상시 가동', state: '건드리지 않음', power: 12, protected: true },
  { ...heater, id: 'plug-C', label: '셋톱박스', class: '일반', power: 15, onReturn: true },
]

export const leaveProposal: Proposal = {
  id: 'PR-001',
  household: '103-804',
  trigger: '출차',
  noticeId: null,
  message: '전기히터와 셋톱박스가 켜져 있습니다. 꺼 드릴까요?',
  reason: '외출, 매번 확인 기기 켜짐',
  state: '승인 대기',
  expiresAt: '2026-12-09T08:40:02+09:00',
  steps: [
    { device: 'plug-A', command: 'off' },
    { device: 'plug-C', command: 'off' },
  ],
  excluded: [{ device: 'plug-B', reason: '상시 가동 또는 건드리지 않음' }],
  ask: null,
  actions: ['승인', '그대로 두기', '집에 있어요'],
  followUps: [],
  result: null,
  resultAt: null,
  stepResults: [],
}

export const calmDashboard: Dashboard = {
  household: '103-804',
  asOf: '2026-12-09T07:30:30+09:00',
  presence: { state: '집에 있음', since: '2026-12-08T20:00:00+09:00' },
  notifications: [],
  briefing: {
    id: 'briefing-2026-12-09',
    dismissed: false,
    date: '2026-12-09',
    at: '2026-12-09T07:30:00+09:00',
    items: [
      { noticeId: 'N-001', message: '12월 세대 소독 · 103동 12월 10일(목) 10:30–12:00', offerFollow: false },
      { noticeId: 'N-002', message: '부녀회 바자회 참가자 모집 · 이런 소식도 받아 보시겠어요?', offerFollow: true },
    ],
  },
  today: {
    upcoming: [{ noticeId: 'N-001', title: '12월 세대 소독', start: '2026-12-10T10:30:00+09:00', end: '2026-12-10T12:00:00+09:00' }],
    ongoing: [],
    ended: [],
    parcels: [],
  },
  board: [
    { noticeId: 'N-001', title: '12월 세대 소독', category: '필요한 정보', delivery: '아침 브리핑', publishedAt: '2026-12-08T20:00:01+09:00' },
    { noticeId: 'N-002', title: '부녀회 바자회 참가자 모집', category: '새로운 정보', delivery: '아침 브리핑', publishedAt: '2026-12-08T20:00:02+09:00' },
    { noticeId: 'N-003', title: '하반기 수질검사 결과', category: '기타 정보', delivery: '게시판', publishedAt: '2026-12-08T20:00:03+09:00' },
  ],
}
