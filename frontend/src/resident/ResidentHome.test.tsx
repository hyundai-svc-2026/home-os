import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Dashboard, ResidentNotification } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { calmDashboard, parkingWork, scienceClass } from '../test/fixtures'
import { ResidentHome } from './ResidentHome'

const disinfection = {
  ...scienceClass,
  id: 'N-001',
  title: '12월 세대 소독',
  judgment: { ...scienceClass.judgment, mySchedule: { start: '2026-12-10T10:30:00+09:00', end: '2026-12-10T12:00:00+09:00' } },
}

function notification(
  id: string,
  kind: ResidentNotification['kind'],
  sourceId: string,
  at: string,
  message: string,
  place: { id: string; label: string } | null = null,
): ResidentNotification {
  return { id, household: '103-804', sourceId, sourceIds: [sourceId], kind, at, message, shown: false, place: place?.id ?? null, placeLabel: place?.label ?? null }
}

const busy: Dashboard = {
  ...calmDashboard,
  asOf: '2026-12-09T19:05:30+09:00',
  notifications: [
    notification('AL-012', '장소', 'PC-001', '2026-12-09T19:05:02+09:00', '경비실에 택배가 보관되어 있습니다. 올라가기 전에 들르세요.', {
      id: 'G-103-ENT',
      label: '103동 공동현관',
    }),
    notification('AL-011', '장소', 'N-008', '2026-12-09T19:00:02+09:00', '오늘 지하 2층 C구역은 주차할 수 없습니다. B구역을 이용하세요.', {
      id: 'G-PARK',
      label: '주차장 입구',
    }),
  ],
  today: {
    ...calmDashboard.today,
    ongoing: [{ noticeId: 'N-008', title: '지하 2층 C구역 보수 공사', start: '2026-12-09T09:00:00+09:00', end: '2026-12-09T22:00:00+09:00' }],
    parcels: [{ id: 'PC-001', household: '103-804', count: 1, storedAt: '2026-12-09T14:20:02+09:00', pickedUp: false }],
  },
  board: [...calmDashboard.board, { noticeId: 'N-008', title: '지하 2층 C구역 보수 공사', category: '필요한 정보', delivery: '즉시', publishedAt: '2026-12-09T09:00:00+09:00' }],
}

const DISMISS = '/households/103-804/notifications/'

function renderHome(dashboard: Dashboard, dismissStatus = 200) {
  const dismiss = (id: string) => ({ method: 'DELETE', path: `${DISMISS}${id}`, status: dismissStatus, body: dismissStatus === 200 ? { id, dismissed: true } : { error: { code: 'NOT_FOUND', message: '없음' } } })
  const calls = mockApi([
    dismiss('AL-012'),
    dismiss('AL-011'),
    dismiss('briefing-2026-12-09'),
    { method: 'GET', path: '/households/103-804/dashboard', body: dashboard },
    { method: 'GET', path: '/households/103-804/notices/N-001', body: disinfection },
    { method: 'GET', path: '/households/103-804/notices/N-002', body: { ...scienceClass, id: 'N-002', start: '2026-12-14T10:00:00+09:00' } },
    { method: 'GET', path: '/households/103-804/notices/N-008', body: parkingWork },
  ])
  const router = createMemoryRouter(
    [
      { path: '/', element: <ResidentHome /> },
      { path: '/assistant', element: <p>assistant</p> },
    ],
    { initialEntries: ['/'] },
  )
  render(<RouterProvider router={router} />)
  return { router, calls }
}

describe('ResidentHome', () => {
  it('opens a calm morning with the briefing, today and the rest of the board', async () => {
    renderHome(calmDashboard)

    expect(await screen.findByRole('heading', { name: '12월 9일 수요일' })).toBeInTheDocument()
    const briefing = screen.getByRole('region', { name: '오늘 우리 집 소식 2건' })
    expect(within(briefing).getByRole('link', { name: /12월 세대 소독/ })).toHaveAttribute('href', '/notices/N-001/chat')
    expect(within(briefing).getByText('처음 보는 소식')).toBeInTheDocument()
    expect(await within(briefing).findByText('103동 10:30–12:00')).toBeInTheDocument()
    expect(within(briefing).getByText('내일')).toBeInTheDocument()
    const today = screen.getByRole('region', { name: '오늘 우리 집' })
    expect(within(today).getByText('103동 내일 10:30–12:00')).toBeInTheDocument()
    expect(within(today).getByText('예정')).toBeInTheDocument()
    expect(screen.getByText('나머지 1건은 알림 없이 게시판에만 있어요')).toBeInTheDocument()
  })

  it('sends the home question to the assistant', async () => {
    const { router } = renderHome(calmDashboard)

    await userEvent.type(await screen.findByLabelText('AI 비서에게 묻기'), '분리수거 요일')
    await userEvent.click(screen.getByRole('button', { name: '보내기' }))

    expect(router.state.location.pathname).toBe('/assistant')
    expect(router.state.location.search).toBe(`?q=${encodeURIComponent('분리수거 요일')}`)
  })

  it('stacks three or more alerts and names where each place alert came from', async () => {
    renderHome(busy)

    expect(await screen.findByText('103동 공동현관에서 알려드려요')).toBeInTheDocument()
    expect(screen.queryByText('주차장 입구에서 알려드려요')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /알림 3개 펼쳐 보기/ }))

    expect(await screen.findByText('주차장 입구에서 알려드려요')).toBeInTheDocument()
    expect(screen.getByText('오늘 지하 2층 C구역은 주차할 수 없어요')).toBeInTheDocument()
    expect(screen.getByText('B구역을 이용하세요')).toBeInTheDocument()
    expect(screen.getByText('경비실에 택배가 보관되어 있어요')).toBeInTheDocument()
    expect(screen.getByText('올라가기 전에 들르세요')).toBeInTheDocument()
    expect(screen.getByText('아침 브리핑')).toBeInTheDocument()
    expect(screen.getByText('출입 기록은 알림 판단에만 쓰고 저장하지 않아요')).toBeInTheDocument()
    const today = screen.getByRole('region', { name: '오늘 우리 집' })
    expect(within(today).getByText('진행 중')).toBeInTheDocument()
    expect(within(today).getByText('보관 중')).toBeInTheDocument()
  })

  it('clears every alert and goes back to the calm home', async () => {
    const { calls } = renderHome(busy)

    await userEvent.click(await screen.findByRole('button', { name: /알림 3개 펼쳐 보기/ }))
    await userEvent.click(screen.getByRole('button', { name: '모두 지우기' }))

    expect(await screen.findByRole('region', { name: '오늘 우리 집 소식 2건' })).toBeInTheDocument()
    const dismissed = calls.filter((call) => call.method === 'DELETE').map((call) => call.path.replace(DISMISS, ''))
    expect(dismissed).toEqual(['AL-012', 'AL-011', 'briefing-2026-12-09'])
  })

  it('hides the briefing alert the server says was already closed', async () => {
    renderHome({ ...busy, briefing: { ...busy.briefing!, dismissed: true } })

    expect(await screen.findByText('103동 공동현관에서 알려드려요')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /펼쳐 보기/ })).not.toBeInTheDocument()
    expect(screen.queryByText('아침 브리핑')).not.toBeInTheDocument()
  })

  it('brings an alert back when the server could not close it', async () => {
    renderHome({ ...busy, notifications: busy.notifications.slice(0, 1), briefing: null }, 404)

    await userEvent.click(await screen.findByRole('button', { name: '알림 닫기' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('알림을 닫지 못했어요')
    expect(screen.getByText('103동 공동현관에서 알려드려요')).toBeInTheDocument()
  })

  it('closes one alert at a time', async () => {
    renderHome({ ...busy, notifications: busy.notifications.slice(0, 1), briefing: null })

    await userEvent.click(await screen.findByRole('button', { name: '알림 닫기' }))

    expect(screen.queryByText('103동 공동현관에서 알려드려요')).not.toBeInTheDocument()
  })
})
