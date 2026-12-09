import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Dashboard } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { ResidentHome } from './ResidentHome'

const dashboard: Dashboard = {
  household: '103-804',
  asOf: '2026-12-09T19:05:30+09:00',
  presence: { state: '집에 있음', since: '2026-12-09T19:05:02+09:00' },
  notifications: [
    {
      id: 'AL-012',
      household: '103-804',
      sourceId: 'PC-001',
      sourceIds: ['PC-001'],
      kind: '장소',
      at: '2026-12-09T19:05:02+09:00',
      message: '경비실에 택배가 보관되어 있습니다. 올라가기 전에 들르세요.',
      shown: false,
    },
    {
      id: 'AL-011',
      household: '103-804',
      sourceId: 'N-008',
      sourceIds: ['N-008'],
      kind: '장소',
      at: '2026-12-09T19:00:02+09:00',
      message: '오늘 지하 2층 C구역은 주차할 수 없습니다. B구역을 이용하세요.',
      shown: false,
    },
  ],
  briefing: {
    date: '2026-12-09',
    at: '2026-12-09T07:30:00+09:00',
    items: [
      { noticeId: 'N-001', message: '12월 세대 소독 · 103동 12월 10일(목) 10:30–12:00', offerFollow: false },
      { noticeId: 'N-002', message: '부녀회 바자회 참가자 모집 · 이런 소식도 받아 보시겠어요?', offerFollow: true },
    ],
  },
  today: {
    upcoming: [{ noticeId: 'N-001', title: '12월 세대 소독', start: '2026-12-10T10:30:00+09:00', end: '2026-12-10T12:00:00+09:00' }],
    ongoing: [{ noticeId: 'N-008', title: '지하 2층 C구역 보수 공사', start: '2026-12-09T09:00:00+09:00', end: '2026-12-09T22:00:00+09:00' }],
    ended: [],
    parcels: [{ id: 'PC-001', household: '103-804', count: 1, storedAt: '2026-12-09T14:20:02+09:00', pickedUp: false }],
  },
  board: [
    { noticeId: 'N-008', title: '지하 2층 C구역 보수 공사', category: '필요한 정보', delivery: '즉시', publishedAt: '2026-12-09T09:00:00+09:00' },
    { noticeId: 'N-001', title: '12월 세대 소독', category: '필요한 정보', delivery: '아침 브리핑', publishedAt: '2026-12-08T20:00:01+09:00' },
    { noticeId: 'N-002', title: '부녀회 바자회 참가자 모집', category: '새로운 정보', delivery: '아침 브리핑', publishedAt: '2026-12-08T20:00:02+09:00' },
  ],
}

function renderHome() {
  return render(
    <MemoryRouter>
      <ResidentHome />
    </MemoryRouter>,
  )
}

describe('ResidentHome', () => {
  it('groups place alerts under the place where they fired', async () => {
    mockApi([
      { method: 'GET', path: '/households/103-804/dashboard', body: dashboard },
      { method: 'GET', path: '/households/103-804/notices/N-008', body: { id: 'N-008', place: 'G-PARK' } },
    ])

    renderHome()

    const places = await screen.findByRole('region', { name: '지금 이 자리에서' })
    expect(within(places).getByText('103동 공동현관')).toBeInTheDocument()
    expect(await within(places).findByText('주차장 입구')).toBeInTheDocument()
    expect(within(places).getByText('방금')).toBeInTheDocument()
    expect(within(places).getByText('경비실에 택배가 보관되어 있습니다. 올라가기 전에 들르세요.')).toBeInTheDocument()
    expect(screen.getByText('103동 804호 · 12월 9일 수요일')).toBeInTheDocument()
  })

  it('shows the briefing as cards, today with tags and a short board', async () => {
    mockApi([
      { method: 'GET', path: '/households/103-804/dashboard', body: dashboard },
      { method: 'GET', path: '/households/103-804/notices/N-008', body: { id: 'N-008', place: 'G-PARK' } },
    ])

    renderHome()

    const briefing = await screen.findByRole('region', { name: /아침 브리핑 · 오늘 2건/ })
    expect(within(briefing).getByText('103동 12월 10일(목) 10:30–12:00')).toBeInTheDocument()
    expect(within(briefing).getByRole('link', { name: /12월 세대 소독/ })).toHaveAttribute('href', '/notices/N-001/chat')
    expect(within(briefing).getByRole('button', { name: '이런 소식 더 받기' })).toBeInTheDocument()

    const today = screen.getByRole('region', { name: '오늘 우리 집' })
    expect(within(today).getByText('진행 중 · 22:00까지')).toBeInTheDocument()
    expect(within(today).getByText('경비실 보관 택배 1건')).toBeInTheDocument()
    expect(within(today).getByText('예정 · 내일 10:30')).toBeInTheDocument()

    const board = screen.getByRole('region', { name: '게시판 · 3건' })
    expect(within(board).getAllByRole('link')).toHaveLength(2)
    await userEvent.click(within(board).getByRole('button', { name: '전체 보기 (3)' }))
    expect(within(board).getAllByRole('link')).toHaveLength(3)

    expect(screen.getByRole('link', { name: '우리 집 기기' })).toHaveAttribute('href', '/devices')
  })

  it('records the follow choice from the briefing', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/dashboard', body: dashboard },
      { method: 'GET', path: '/households/103-804/notices/N-008', body: { id: 'N-008', place: 'G-PARK' } },
      {
        method: 'POST',
        path: '/households/103-804/notices/N-002/actions',
        body: { noticeId: 'N-002', action: '계속 받기', applied: true, interest: null, mutedTopics: [] },
      },
    ])

    renderHome()
    await userEvent.click(await screen.findByRole('button', { name: '이런 소식 더 받기' }))

    expect(await screen.findByText('앞으로 이런 소식도 알려 드릴게요')).toBeInTheDocument()
    const sent = calls.find((call) => call.method === 'POST')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '계속 받기' })
  })

  it('explains what to check when the backend is unreachable', async () => {
    mockApi([])

    renderHome()

    expect(await screen.findByRole('alert')).toHaveTextContent('백엔드가 실행 중인지 확인하세요')
  })
})
