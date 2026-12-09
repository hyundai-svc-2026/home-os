import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Interest } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { calmDashboard } from '../test/fixtures'
import { Interests } from './Interests'

const interest: Interest = {
  id: 'I-001',
  field: '어린이 프로그램',
  topic: '아이 프로그램',
  source: '대화',
  strength: 1,
  state: '활성',
  lastReactedAt: '2026-12-09T12:30:08+09:00',
  history: [{ event: '신청', delta: 0.2, strength: 1, noticeId: 'N-009', at: '2026-12-09T12:30:08+09:00' }],
}

function renderPage() {
  return render(
    <MemoryRouter>
      <Interests />
    </MemoryRouter>,
  )
}

describe('Interests', () => {
  it('lists the interests being followed and the muted topics', async () => {
    mockApi([
      {
        method: 'GET',
        path: '/households/103-804/interests',
        body: { items: [interest, { ...interest, id: 'I-002', topic: '요가 강좌', strength: 0.3, state: '휴면', history: [] }], mutedTopics: ['주민 행사'] },
      },
      { method: 'GET', path: '/households/103-804/dashboard', body: { ...calmDashboard, briefing: null } },
    ])

    renderPage()

    expect(await screen.findByText('아이 프로그램')).toBeInTheDocument()
    expect(screen.getByText('대화에서 등록했어요')).toBeInTheDocument()
    expect(screen.getByText('요즘 열어 보지 않아서 알림을 잠시 멈췄어요')).toBeInTheDocument()
    const muted = screen.getByRole('region', { name: '그만 받는 주제' })
    expect(within(muted).getByText('주민 행사')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '처음 보는 소식' })).not.toBeInTheDocument()
  })

  it('starts sending a muted topic again', async () => {
    let muted = ['주민 행사']
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/interests', body: null, respond: () => ({ items: [], mutedTopics: muted }) },
      { method: 'GET', path: '/households/103-804/dashboard', body: { ...calmDashboard, briefing: null } },
      {
        method: 'DELETE',
        path: `/households/103-804/muted-topics/${encodeURIComponent('주민 행사')}`,
        body: null,
        respond: () => {
          muted = []
          return { topic: '주민 행사', applied: true, mutedTopics: [] }
        },
      },
    ])

    renderPage()
    const section = await screen.findByRole('region', { name: '그만 받는 주제' })
    await userEvent.click(await within(section).findByRole('button', { name: '다시 받기' }))

    expect(await screen.findByRole('status')).toHaveTextContent("'주민 행사' 소식을 다시 알려드릴게요")
    expect(await within(section).findByText('그만 받는 주제가 없어요')).toBeInTheDocument()
    expect(calls.some((call) => call.method === 'DELETE')).toBe(true)
  })

  it('offers a first-seen topic from the briefing', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/interests', body: { items: [], mutedTopics: [] } },
      { method: 'GET', path: '/households/103-804/dashboard', body: calmDashboard },
      {
        method: 'POST',
        path: '/households/103-804/notices/N-002/actions',
        body: { noticeId: 'N-002', action: '계속 받기', applied: true, interest: null, mutedTopics: [] },
      },
    ])

    renderPage()
    const offer = await screen.findByRole('region', { name: '처음 보는 소식' })
    expect(within(offer).getByText('부녀회 바자회 참가자 모집')).toBeInTheDocument()
    await userEvent.click(within(offer).getByRole('button', { name: '더 받기' }))

    expect(await screen.findByText('앞으로 이런 소식도 알려 드릴게요')).toBeInTheDocument()
    const sent = calls.find((call) => call.method === 'POST')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '계속 받기' })
  })

  it('registers an interest from a sentence', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/interests', body: { items: [], mutedTopics: [] } },
      { method: 'GET', path: '/households/103-804/dashboard', body: calmDashboard },
      { method: 'POST', path: '/households/103-804/interests', status: 201, body: { ...interest, strength: 0.8, history: [] } },
    ])

    renderPage()
    await userEvent.type(await screen.findByLabelText('관심사 말하기'), '아이 프로그램 알려줘{Enter}')

    expect(await screen.findByText("'아이 프로그램' 소식을 알려드릴게요")).toBeInTheDocument()
    const sent = calls.find((call) => call.method === 'POST')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ text: '아이 프로그램 알려줘' })
  })
})
