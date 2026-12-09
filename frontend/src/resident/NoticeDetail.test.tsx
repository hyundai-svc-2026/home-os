import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ResidentNotice } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { NoticeDetail } from './NoticeDetail'

const notice: ResidentNotice = {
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

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '/notices/:noticeId', element: <NoticeDetail /> }], { initialEntries: [path] })
  return render(<RouterProvider router={router} />)
}

const baseRoutes = [
  { method: 'GET', path: '/households/103-804/notices/N-009', body: notice },
  { method: 'POST', path: '/households/103-804/notices/N-009/actions', body: { noticeId: 'N-009', action: '열람', applied: true, interest: null, mutedTopics: [] } },
  { method: 'GET', path: '/households/103-804/chat?noticeId=N-009', body: { items: [] } },
]

describe('NoticeDetail', () => {
  it('shows the line for this home, the sign-up button and the five judgment steps', async () => {
    const calls = mockApi(baseRoutes)

    renderAt('/notices/N-009')

    expect(await screen.findByText(notice.judgment.message)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '바로 신청' })).toBeInTheDocument()
    expect(screen.getByText('왜 이 알림이 왔나요?')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').filter((item) => item.classList.contains('steps__item'))).toHaveLength(5)
    expect(screen.getByText('알림 점수 0.8 · 즉시')).toBeInTheDocument()
    expect(calls.some((call) => call.method === 'POST' && JSON.parse(String(call.body)).action === '열람')).toBe(true)
  })

  it('answers a question with its grounds', async () => {
    mockApi([
      ...baseRoutes,
      {
        method: 'POST',
        path: '/households/103-804/chat',
        status: 201,
        body: {
          id: 'CH-001',
          household: '103-804',
          noticeId: 'N-009',
          question: '몇 살부터 돼요?',
          answer: '공지에는 대상 연령이 적혀 있지 않습니다.',
          grounds: [{ kind: '공지', id: 'N-009', excerpt: '선착순 20명을 모집합니다.', answeredOn: null }],
          inquiryId: null,
          at: '2026-12-09T12:31:00+09:00',
        },
      },
    ])

    renderAt('/notices/N-009')
    await userEvent.type(await screen.findByLabelText('질문'), '몇 살부터 돼요?')
    await userEvent.click(screen.getByRole('button', { name: '보내기' }))

    expect(await screen.findByText('공지에는 대상 연령이 적혀 있지 않습니다.')).toBeInTheDocument()
    expect(screen.getByText('근거 · 이 공지: 선착순 20명을 모집합니다.')).toBeInTheDocument()
  })
})
