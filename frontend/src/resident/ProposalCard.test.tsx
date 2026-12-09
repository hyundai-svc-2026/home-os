import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Proposal } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { ProposalCard } from './ProposalCard'

const proposal: Proposal = {
  id: 'PR-001',
  household: '103-804',
  trigger: '출차',
  noticeId: null,
  message: '전기히터와 셋톱박스가 켜져 있습니다. 꺼 드릴까요?',
  reason: '외출, 매번 확인 기기 켜짐',
  state: '승인 대기',
  expiresAt: '2026-12-09T08:40:00+09:00',
  steps: [
    { device: 'plug-A', command: 'off' },
    { device: 'plug-C', command: 'off' },
  ],
  excluded: [{ device: 'plug-B', reason: '상시 가동 또는 건드리지 않음' }],
  ask: null,
  actions: ['승인', '그대로 두기'],
  followUps: [],
  result: null,
  resultAt: null,
  stepResults: [],
}

const devices = {
  items: [
    { id: 'plug-A', label: '전기히터' },
    { id: 'plug-B', label: '공유기' },
    { id: 'plug-C', label: '셋톱박스' },
  ],
}

describe('ProposalCard', () => {
  it('shows the proposal with its buttons and the excluded device by name', async () => {
    mockApi([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: proposal },
      { method: 'GET', path: '/households/103-804/devices', body: devices },
    ])

    render(<ProposalCard proposalId="PR-001" at="2026-12-09T08:10:02+09:00" />)

    expect(await screen.findByText(proposal.message)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '꺼 주세요' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '그대로 두기' })).toBeInTheDocument()
    expect(await screen.findByText('공유기: 상시 가동 또는 건드리지 않음')).toBeInTheDocument()
  })

  it('sends the approval when the resident taps the main button', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: proposal },
      { method: 'GET', path: '/households/103-804/devices', body: devices },
      { method: 'POST', path: '/households/103-804/proposals/PR-001/decision', status: 202, body: { ...proposal, state: '승인됨', actions: [] } },
    ])

    render(<ProposalCard proposalId="PR-001" at="2026-12-09T08:10:02+09:00" />)
    await userEvent.click(await screen.findByRole('button', { name: '꺼 주세요' }))

    const decision = calls.find((call) => call.path.endsWith('/decision'))
    expect(decision && JSON.parse(String(decision.body))).toEqual({ action: '승인' })
  })
})
