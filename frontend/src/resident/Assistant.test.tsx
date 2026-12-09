import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Chat } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { calmDashboard } from '../test/fixtures'
import { Assistant } from './Assistant'

const forwarded: Chat = {
  id: 'CH-003',
  household: '103-804',
  noticeId: null,
  question: 'B2 주차장 조명이 꺼졌어요',
  answer: '관리사무소에 문의를 전달했습니다',
  grounds: [],
  inquiryId: 'Q-001',
  createdAt: '2026-12-09T19:09:58+09:00',
  at: '2026-12-09T19:10:00+09:00',
}

function renderAssistant(path = '/assistant') {
  const calls = mockApi([
    { method: 'GET', path: '/households/103-804/chat', body: { items: [] } },
    { method: 'GET', path: '/households/103-804/dashboard', body: calmDashboard },
    { method: 'POST', path: '/households/103-804/chat', status: 201, body: forwarded },
  ])
  const router = createMemoryRouter(
    [
      { path: '/assistant', element: <Assistant /> },
      { path: '/devices', element: <p>devices</p> },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
  return { calls, router }
}

describe('Assistant', () => {
  it('walks an office inquiry from category to forwarded question', async () => {
    const { calls } = renderAssistant()

    expect(await screen.findByText('103동 804호님, 무엇을 도와드릴까요?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '관리사무소 문의' }))
    expect(await screen.findByText('어떤 문의인가요?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '시설 고장' }))
    await userEvent.type(screen.getByLabelText('메시지 입력'), 'B2 주차장 조명이 꺼졌어요')
    await userEvent.click(screen.getByRole('button', { name: '보내기' }))

    expect(await screen.findByText('답변이 오면 알려드릴게요.')).toBeInTheDocument()
    const sent = calls.find((call) => call.method === 'POST')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ question: 'B2 주차장 조명이 꺼졌어요' })
  })

  it('answers today’s schedule from the dashboard without asking the office', async () => {
    const { calls } = renderAssistant()

    await userEvent.click(await screen.findByRole('button', { name: '오늘 우리 집 일정' }))

    expect(await screen.findByText('12월 세대 소독 (내일 10:30)')).toBeInTheDocument()
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })

  it('asks the question passed from the home screen once', async () => {
    const { calls } = renderAssistant(`/assistant?q=${encodeURIComponent('B2 주차장 조명이 꺼졌어요')}`)

    expect(await screen.findByText('관리사무소에 문의를 전달했습니다')).toBeInTheDocument()
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('shows the home question once when the history loads after it was sent', async () => {
    mockApi([
      {
        method: 'GET',
        path: '/households/103-804/chat',
        body: { items: [] },
        respond: async (sent) => {
          await vi.waitFor(() => expect(sent.some((call) => call.method === 'POST')).toBe(true))
          return { items: [forwarded] }
        },
      },
      { method: 'POST', path: '/households/103-804/chat', status: 201, body: forwarded },
    ])
    const router = createMemoryRouter([{ path: '/assistant', element: <Assistant /> }], {
      initialEntries: [`/assistant?q=${encodeURIComponent(forwarded.question)}`],
    })
    render(<RouterProvider router={router} />)

    expect(await screen.findByText('관리사무소에 문의를 전달했습니다')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText(forwarded.question)).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(screen.getAllByText(forwarded.question)).toHaveLength(1)
  })
})
