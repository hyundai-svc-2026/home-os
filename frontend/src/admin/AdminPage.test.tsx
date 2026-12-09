import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { mockApi } from '../test/fetchMock'
import { AdminPage } from './AdminPage'

const inquiry = {
  id: 'Q-001',
  question: 'B2 주차장 조명이 꺼져 있습니다',
  households: ['103-804', '105-502'],
  count: 2,
  state: '답변 대기',
  answer: null,
  answeredAt: null,
}

describe('AdminPage', () => {
  it('registers a text notice and opens its AI draft', async () => {
    const draft = {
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
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [] } },
      { method: 'GET', path: '/admin/inquiries', body: { items: [] } },
      { method: 'POST', path: '/admin/notices', status: 201, body: draft },
      { method: 'GET', path: '/admin/notices/N-002', body: { ...draft, deliveries: [] } },
    ])

    render(<AdminPage />)
    await userEvent.click(screen.getByLabelText('글'))
    await userEvent.type(screen.getByLabelText('공지 내용'), '부녀회 바자회 참가자 모집')
    await userEvent.click(screen.getByRole('button', { name: 'AI로 정리하기' }))

    expect(await screen.findByDisplayValue('부녀회 바자회 참가자 모집')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '입주민에게 전달' })).toBeEnabled()
    const form = calls.find((call) => call.method === 'POST')?.body as FormData
    expect(form.get('source')).toBe('글')
  })

  it('lists grouped inquiries and sends an answer', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [] } },
      { method: 'GET', path: '/admin/inquiries', body: { items: [inquiry] } },
      { method: 'PUT', path: '/admin/inquiries/Q-001/answer', body: { ...inquiry, state: '답변 완료', answer: '오늘 교체하겠습니다.' } },
    ])

    render(<AdminPage />)
    await userEvent.click(await screen.findByRole('button', { name: '입주민 문의 1' }))

    expect(screen.getByText('2세대 문의')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('답변'), '오늘 교체하겠습니다.')
    await userEvent.click(screen.getByRole('button', { name: '답변 보내기' }))

    const sent = calls.find((call) => call.method === 'PUT')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ answer: '오늘 교체하겠습니다.' })
  })
})
