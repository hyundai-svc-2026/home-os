import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { mockApi } from '../test/fetchMock'
import { AdminPage } from './AdminPage'
import { CLOSING, GREETING } from './templates'

const inquiry = {
  id: 'Q-001',
  question: 'B2 주차장 조명이 꺼져 있습니다',
  households: ['103-804', '105-502'],
  count: 2,
  state: '답변 대기',
  answer: null,
  createdAt: '2026-12-09T15:00:00+09:00',
  answeredAt: null,
}

const aiAnswered = {
  count: 1,
  items: [
    {
      id: 'CH-001',
      household: '103-804',
      noticeId: null,
      question: '음식물 쓰레기 언제 버려요?',
      answer: '매일 오전 6시부터 밤 10시까지',
      grounds: [{ id: 'K-001', kind: '관리사무소 답변', excerpt: '매일 오전 6시부터 밤 10시까지', answeredOn: '2026-11-03' }],
      createdAt: '2026-12-09T07:32:00+09:00',
    },
  ],
}

const preview = (noticeId: string, breakdown = { immediate: 12, briefing: 30, board: 58 }) => ({
  method: 'POST',
  path: `/admin/notices/${noticeId}/delivery-preview`,
  body: { noticeId, revision: 1, breakdown },
})

const noSuggestion = { method: 'POST', path: '/admin/notices/continuation', body: { suggestion: null } }

const draftNotice = {
  id: 'N-002',
  source: '글',
  original: '부녀회 바자회 참가자 모집',
  originalUrl: null,
  revision: 1,
  activeVersion: null,
  publishedAt: null,
  status: '검토 중',
  title: '부녀회 바자회 참가자 모집',
  type: '모집',
  topic: '주민 행사',
  start: null,
  end: null,
  target: { dong: '', lines: [] },
  timetable: [],
  actionNeeded: false,
  deadline: { at: null, firstCome: false, note: null },
  place: null,
  alternative: null,
}

beforeEach(() => localStorage.clear())

describe('AdminPage', () => {
  it('writes a notice on the template and opens its AI summary', async () => {
    const draft = draftNotice
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [] } },
      { method: 'GET', path: '/admin/inquiries?state=%EB%8B%B5%EB%B3%80%20%EB%8C%80%EA%B8%B0', body: { items: [] } },
      { method: 'POST', path: '/admin/notices', status: 201, body: draft },
      { method: 'GET', path: '/admin/notices/N-002', body: { ...draft, deliveries: [] } },
      preview('N-002'),
      noSuggestion,
    ])

    render(<AdminPage />)
    await userEvent.type(screen.getByLabelText('공지 제목'), '부녀회 바자회 참가자 모집')
    await userEvent.type(screen.getByLabelText('공지 글'), '12월 14일 커뮤니티센터에서 바자회를 엽니다.')
    await userEvent.click(screen.getByRole('button', { name: 'AI로 정리하기' }))

    expect(await screen.findByRole('heading', { name: '정리 결과를 확인해 주세요' })).toBeInTheDocument()
    expect(screen.getByText('주민 행사')).toBeInTheDocument()
    expect(await screen.findByText('지금 내용으로 전달하면 이렇게 나뉘어요')).toBeInTheDocument()
    expect(screen.getByLabelText('전달 예상')).toHaveTextContent('즉시 알림12세대아침 브리핑30세대게시판에만58세대')
    expect(screen.getByRole('button', { name: '확인 후 전달' })).toBeEnabled()
    const form = calls.find((call) => call.method === 'POST' && call.path === '/admin/notices')?.body as FormData
    expect(form.get('source')).toBe('글')
    expect(form.get('text')).toBe(
      ['부녀회 바자회 참가자 모집', GREETING, '12월 14일 커뮤니티센터에서 바자회를 엽니다.', CLOSING].join('\n\n'),
    )
    expect(localStorage.getItem('home-os.admin.draft')).toContain('"title":""')
  })

  it('suggests how to continue the notice and adds it with Tab', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [] } },
      { method: 'GET', path: '/admin/inquiries?state=%EB%8B%B5%EB%B3%80%20%EB%8C%80%EA%B8%B0', body: { items: [] } },
      { method: 'POST', path: '/admin/notices/continuation', body: { suggestion: ' 작업 구역 주변은 통행에 주의해 주세요.' } },
    ])

    render(<AdminPage />)
    await userEvent.click(screen.getByRole('button', { name: '공사 점검' }))
    await userEvent.type(screen.getByLabelText('공지 제목'), '지하 주차장 보수 공사')
    await userEvent.type(screen.getByLabelText('공지 글'), '내일 오전에 공사를 진행합니다.')

    expect(await screen.findByText('작업 구역 주변은 통행에 주의해 주세요.', {}, { timeout: 3000 })).toBeInTheDocument()
    await userEvent.keyboard('{Tab}')

    expect(screen.getByLabelText('공지 글')).toHaveValue('내일 오전에 공사를 진행합니다. 작업 구역 주변은 통행에 주의해 주세요.')
    expect(screen.getByLabelText('공지 글')).toHaveFocus()
    const asked = calls.filter((call) => call.path === '/admin/notices/continuation').at(-1)
    expect(asked && JSON.parse(String(asked.body))).toEqual({ template: '공사 점검', title: '지하 주차장 보수 공사', body: '내일 오전에 공사를 진행합니다.' })
  })

  it('lists grouped inquiries and sends an answer', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [] } },
      { method: 'GET', path: '/admin/inquiries', body: { items: [inquiry] } },
      { method: 'GET', path: '/admin/inquiries/ai-answered', body: aiAnswered },
      { method: 'GET', path: '/admin/inquiries?state=%EB%8B%B5%EB%B3%80%20%EB%8C%80%EA%B8%B0', body: { items: [inquiry] } },
      { method: 'PUT', path: '/admin/inquiries/Q-001/answer', body: { ...inquiry, state: '답변 완료', answer: '오늘 교체하겠습니다.' } },
    ])

    render(<AdminPage />)
    await userEvent.click(await screen.findByRole('button', { name: /입주민 문의/ }))

    expect(await screen.findByText(/^103동 804호 외 1세대 · 같은 문의 2건 · .+ 15:00 접수$/)).toBeInTheDocument()
    expect(await screen.findByText('음식물 쓰레기 언제 버려요?')).toBeInTheDocument()
    expect(screen.getByText('AI 비서가 답한 문의', { selector: 'dt' }).nextElementSibling).toHaveTextContent('1건')
    expect(screen.getByText(/103동 804호 · .+ 07:32 · 근거 관리사무소 답변/)).toBeInTheDocument()
    expect(screen.getByText('확인 필요')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '답변하기' }))
    await userEvent.type(screen.getByLabelText('답변'), '오늘 교체하겠습니다.')
    await userEvent.click(screen.getByRole('button', { name: '답변 등록' }))

    const sent = calls.find((call) => call.method === 'PUT')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ answer: '오늘 교체하겠습니다.' })
  })

  it('saves edits and delivers in one step, then shows the delivery counts', async () => {
    const notice = {
      id: 'N-009',
      source: '사진',
      original: '어린이 겨울 과학 교실',
      originalUrl: null,
      revision: 1,
      activeVersion: null,
      publishedAt: null,
      status: '검토 중',
      title: '어린이 겨울 과학 교실',
      type: '모집',
      topic: '어린이 프로그램',
      start: null,
      end: null,
      target: { dong: '', lines: [] },
      timetable: [],
      actionNeeded: false,
      deadline: { at: null, firstCome: true, note: '선착순 20명' },
      place: null,
      alternative: null,
      deliveries: [],
    }
    const deliveries = [
      { household: '103-804', isTarget: true, category: '원하는 정보', score: 0.8, delivery: '즉시' },
      { household: '105-502', isTarget: true, category: '새로운 정보', score: 0.5, delivery: '아침 브리핑' },
      { household: '103-1203', isTarget: true, category: '그 밖', score: null, delivery: '게시판' },
    ]
    window.history.replaceState(null, '', '/admin?notice=N-009')
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [notice] } },
      { method: 'GET', path: '/admin/inquiries?state=%EB%8B%B5%EB%B3%80%20%EB%8C%80%EA%B8%B0', body: { items: [] } },
      {
        method: 'GET',
        path: '/admin/notices/N-009',
        body: notice,
        respond: (sent) => (sent.some((call) => call.path.endsWith('/publish')) ? { ...notice, status: '전달됨', activeVersion: 2, revision: 2, deliveries } : notice),
      },
      { method: 'PATCH', path: '/admin/notices/N-009', body: { ...notice, revision: 2, title: '어린이 겨울 과학 교실 (12월)' } },
      {
        method: 'POST',
        path: '/admin/notices/N-009/publish',
        body: { noticeId: 'N-009', version: 1, publishedAt: '2026-12-09T12:30:00+09:00', deliveries, breakdown: { immediate: 1, briefing: 1, board: 1 } },
      },
      preview('N-009'),
    ])

    render(<AdminPage />)
    await userEvent.click(await screen.findByRole('button', { name: '수정' }))
    await userEvent.type(screen.getByLabelText('제목'), ' (12월)')
    expect(await screen.findByText('지금 내용으로 전달하면 이렇게 나뉘어요')).toBeInTheDocument()
    const previewed = calls.filter((call) => call.path.endsWith('/delivery-preview')).at(-1)
    expect(previewed && JSON.parse(String(previewed.body))).toEqual({ revision: 1, changes: { title: '어린이 겨울 과학 교실 (12월)' } })
    await userEvent.click(screen.getByRole('button', { name: '확인 후 전달' }))

    expect(await screen.findByText('1차 전달을 마쳤어요')).toBeInTheDocument()
    expect(await screen.findByText('실제 전달 결과')).toBeInTheDocument()
    const estimate = screen.getByLabelText('세대별 전달 결과')
    expect(estimate).toHaveTextContent('즉시 알림1세대아침 브리핑1세대게시판에만1세대')
    const publish = calls.find((call) => call.path.endsWith('/publish'))
    expect(publish && JSON.parse(String(publish.body))).toEqual({ revision: 2 })
    expect(calls.findIndex((call) => call.method === 'PATCH')).toBeLessThan(calls.findIndex((call) => call.path.endsWith('/publish')))
    window.history.replaceState(null, '', '/')
  })

  it('lists delivered notices and opens the households for one', async () => {
    const delivered = {
      ...draftNotice,
      id: 'N-001',
      title: '12월 세대 소독',
      status: '전달됨',
      publishedAt: '2026-12-08T20:00:00+09:00',
      activeVersion: 1,
    }
    mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [delivered] } },
      { method: 'GET', path: '/admin/inquiries?state=%EB%8B%B5%EB%B3%80%20%EB%8C%80%EA%B8%B0', body: { items: [] } },
      {
        method: 'GET',
        path: '/admin/notices/N-001',
        body: { ...delivered, deliveries: [{ household: '103-804', isTarget: true, category: '필요한 정보', score: null, delivery: '아침 브리핑' }] },
      },
    ])

    render(<AdminPage />)
    await userEvent.click(screen.getByRole('button', { name: '전달 현황' }))
    await userEvent.click(await screen.findByRole('button', { name: '세대별 보기' }))

    expect(await screen.findByText('103동 804호')).toBeInTheDocument()
    expect(screen.getByText('아침 브리핑', { selector: 'span' })).toBeInTheDocument()
  })
})
