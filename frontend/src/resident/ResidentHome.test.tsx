import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Dashboard } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { ResidentHome } from './ResidentHome'

const dashboard: Dashboard = {
  household: '103-804',
  asOf: '2026-12-09T19:00:02+09:00',
  presence: { state: '외출 중', since: '2026-12-09T08:10:02+09:00' },
  notifications: [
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
    upcoming: [],
    ongoing: [],
    ended: [],
    parcels: [{ id: 'PC-001', household: '103-804', count: 1, storedAt: '2026-12-09T14:20:02+09:00', pickedUp: false }],
  },
  board: [
    { noticeId: 'N-007', title: '재활용품 분리배출 홍보', category: '그 밖', delivery: '게시판', publishedAt: '2026-12-08T20:00:16+09:00' },
  ],
}

describe('ResidentHome', () => {
  it('shows alerts, the morning briefing, parcels and the board from the dashboard', async () => {
    mockApi([{ method: 'GET', path: '/households/103-804/dashboard', body: dashboard }])

    render(
      <MemoryRouter>
        <ResidentHome />
      </MemoryRouter>,
    )

    expect(await screen.findByText('오늘 지하 2층 C구역은 주차할 수 없습니다. B구역을 이용하세요.')).toBeInTheDocument()
    expect(screen.getByText('외출 중')).toBeInTheDocument()
    expect(screen.getByText('오늘 우리 집 소식 2건')).toBeInTheDocument()
    expect(screen.getByText('12월 세대 소독 · 103동 12월 10일(목) 10:30–12:00')).toBeInTheDocument()
    expect(screen.getByText('경비실 보관 택배 1개')).toBeInTheDocument()
    expect(screen.getByText('재활용품 분리배출 홍보')).toBeInTheDocument()
  })

  it('explains what to check when the backend is unreachable', async () => {
    mockApi([])

    render(
      <MemoryRouter>
        <ResidentHome />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('백엔드가 실행 중인지 확인하세요')
  })
})
