import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ResidentNotice } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { scienceClass } from '../test/fixtures'
import { NoticeChat } from './NoticeChat'
import { NoticeDetail } from './NoticeDetail'

const notice = scienceClass

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/notices/:noticeId', element: <NoticeDetail /> },
      { path: '/notices/:noticeId/chat', element: <NoticeChat /> },
    ],
    { initialEntries: [path] },
  )
  return render(<RouterProvider router={router} />)
}

const baseRoutes = [
  { method: 'GET', path: '/households/103-804/notices/N-009', body: notice },
  { method: 'POST', path: '/households/103-804/notices/N-009/actions', body: { noticeId: 'N-009', action: '열람', applied: true, interest: null, mutedTopics: [] } },
  { method: 'GET', path: '/households/103-804/chat?noticeId=N-009', body: { items: [] } },
]

describe('NoticeDetail', () => {
  it('explains why it arrived and offers the sign-up button', async () => {
    const calls = mockApi(baseRoutes)

    renderAt('/notices/N-009')

    expect(await screen.findByRole('heading', { name: '어린이 겨울 과학 교실' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '왜 이 알림이 왔나요?' })).toBeInTheDocument()
    expect(screen.getByText('12월 20일 일요일 오후 2시, 선착순 20명')).toBeInTheDocument()
    const reasons = screen.getByRole('region', { name: '이래서 알려드렸어요' })
    expect(within(reasons).getAllByRole('term').map((term) => term.textContent)).toEqual(['대상', '관심', '시점'])
    expect(within(reasons).getAllByRole('definition').map((text) => text.textContent)).toEqual([
      '전체 세대라 우리 집도 포함돼요',
      '아이 프로그램 소식을 받고 계세요',
      '선착순이라 아침 브리핑까지 기다리지 않고 바로 보냈어요',
    ])
    expect(screen.getByRole('button', { name: '관심 없음' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '바로 신청' })).toBeInTheDocument()
    expect(calls.some((call) => call.method === 'POST' && JSON.parse(String(call.body)).action === '열람')).toBe(true)
  })

  it('links to the notice chat when there is nothing to sign up for', async () => {
    mockApi([{ ...baseRoutes[0], body: { ...notice, actions: ['열람'] } }, ...baseRoutes.slice(1)])

    renderAt('/notices/N-009')

    expect(await screen.findByRole('link', { name: '이 공지 물어보기' })).toHaveAttribute('href', '/notices/N-009/chat')
  })

  it('shows the interest change after signing up', async () => {
    mockApi([
      ...baseRoutes.filter((route) => route.method !== 'POST'),
      {
        method: 'POST',
        path: '/households/103-804/notices/N-009/actions',
        body: {
          noticeId: 'N-009',
          action: '신청',
          applied: true,
          interest: {
            id: 'I-001',
            field: '어린이 프로그램',
            topic: '아이 프로그램',
            source: '대화',
            strength: 1,
            state: '활성',
            lastReactedAt: '2026-12-09T12:31:00+09:00',
            history: [{ at: '2026-12-09T12:31:00+09:00', event: '신청', delta: 0.2, strength: 1, noticeId: 'N-009' }],
          },
          mutedTopics: [],
        },
      },
    ])

    renderAt('/notices/N-009')
    await userEvent.click(await screen.findByRole('button', { name: '바로 신청' }))

    expect(await screen.findByText('신청했어요 · 아이 프로그램 관심도 +0.2 (1.0)')).toBeInTheDocument()
  })
})

describe('NoticeChat', () => {
  it('offers suggested questions and shows the answer with its grounds', async () => {
    const disinfection: ResidentNotice = {
      ...notice,
      id: 'N-001',
      title: '12월 세대 소독',
      actionNeeded: true,
      judgment: {
        ...notice.judgment,
        noticeId: 'N-001',
        category: '필요한 정보',
        mySchedule: { start: '2026-12-10T10:30:00+09:00', end: '2026-12-10T12:00:00+09:00' },
        message: '12월 세대 소독 · 103동 12월 10일(목) 10:30–12:00',
      },
    }
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/notices/N-001', body: disinfection },
      { method: 'GET', path: '/households/103-804/chat?noticeId=N-001', body: { items: [] } },
      {
        method: 'POST',
        path: '/households/103-804/chat',
        status: 201,
        body: {
          id: 'CH-001',
          household: '103-804',
          noticeId: 'N-001',
          question: '그 시간에 집에 없어요',
          answer: '추가 소독이 12월 11일(금) 13:00–14:30에 있습니다.',
          grounds: [{ kind: '공지', id: 'N-001', excerpt: '103동 추가 소독', answeredOn: null }],
          inquiryId: null,
          at: '2026-12-09T07:40:00+09:00',
        },
      },
    ])

    renderAt('/notices/N-001/chat')

    expect(await screen.findByText('우리 집 기준')).toBeInTheDocument()
    expect(screen.getByText('12월 10일 (목) 10:30–12:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '무엇을 준비하나요' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '그 시간에 집에 없어요' }))
    expect(await screen.findByText('그 시간에 집에 없어요')).toBeInTheDocument()

    expect(await screen.findByText('추가 소독이 12월 11일(금) 13:00–14:30에 있습니다.')).toBeInTheDocument()
    expect(screen.getByText('근거 · 12월 세대 소독')).toBeInTheDocument()
    const sent = calls.find((call) => call.method === 'POST')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ question: '그 시간에 집에 없어요', noticeId: 'N-001' })
  })

  it('tells the resident when the question went to the office', async () => {
    mockApi([
      ...baseRoutes,
      {
        method: 'POST',
        path: '/households/103-804/chat',
        status: 201,
        body: {
          id: 'CH-002',
          household: '103-804',
          noticeId: 'N-009',
          question: 'B2 주차장 조명이 꺼져 있어요',
          answer: '관리사무소에 문의를 전달했습니다',
          grounds: [],
          inquiryId: 'Q-001',
          at: '2026-12-09T12:31:00+09:00',
        },
      },
    ])

    renderAt('/notices/N-009/chat')
    await userEvent.type(await screen.findByLabelText('질문 입력'), 'B2 주차장 조명이 꺼져 있어요')
    await userEvent.click(screen.getByRole('button', { name: '보내기' }))

    expect(await screen.findByText('답변이 오면 알려드릴게요.')).toBeInTheDocument()
  })
})
