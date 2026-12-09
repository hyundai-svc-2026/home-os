import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Interest } from '../api/types'
import { mockApi } from '../test/fetchMock'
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
  it('shows each interest with its strength, history and the muted topics', async () => {
    mockApi([{ method: 'GET', path: '/households/103-804/interests', body: { items: [interest], mutedTopics: ['주민 행사'] } }])

    renderPage()

    expect(await screen.findByText('아이 프로그램')).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: '아이 프로그램 관심도' })).toHaveAttribute('aria-valuenow', '1')
    expect(screen.getByText(/신청 \+0\.2 → 1\.0/)).toBeInTheDocument()
    expect(screen.getByText('주민 행사')).toBeInTheDocument()
  })

  it('registers an interest from a sentence', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/interests', body: { items: [], mutedTopics: [] } },
      { method: 'POST', path: '/households/103-804/interests', status: 201, body: { ...interest, strength: 0.8, history: [] } },
    ])

    renderPage()
    await userEvent.type(await screen.findByLabelText('받고 싶은 소식'), '아이 프로그램 알려줘')
    await userEvent.click(screen.getByRole('button', { name: '등록' }))

    expect(await screen.findByText("'아이 프로그램' 소식을 알려 드릴게요.")).toBeInTheDocument()
    const sent = calls.find((call) => call.method === 'POST')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ text: '아이 프로그램 알려줘' })
  })
})
