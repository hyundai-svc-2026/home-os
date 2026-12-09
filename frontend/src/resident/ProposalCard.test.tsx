import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Device, Proposal } from '../api/types'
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
  expiresAt: '2026-12-09T08:40:02+09:00',
  steps: [
    { device: 'plug-A', command: 'off' },
    { device: 'plug-C', command: 'off' },
  ],
  excluded: [{ device: 'plug-B', reason: '상시 가동 또는 건드리지 않음' }],
  ask: null,
  actions: ['승인', '그대로 두기', '집에 있어요'],
  followUps: [],
  result: null,
  resultAt: null,
  stepResults: [],
}

const base: Device = {
  id: 'plug-A',
  label: '전기히터',
  class: '발열',
  state: '매번 확인',
  muteUntil: null,
  lastPower: 850,
  onReturn: false,
  switch: 'on',
  power: 850,
  protected: false,
  onboardingPending: false,
}

const devices = {
  items: [
    base,
    { ...base, id: 'plug-B', label: '공유기', class: '상시 가동', state: '건드리지 않음', power: 12, protected: true },
    { ...base, id: 'plug-C', label: '셋톱박스', class: '일반', power: 15, onReturn: true },
  ],
}

function renderCard(routes: Parameters<typeof mockApi>[0]) {
  const calls = mockApi([
    { method: 'GET', path: '/households/103-804/devices', body: devices },
    ...routes,
  ])
  render(
    <MemoryRouter>
      <ProposalCard proposalId="PR-001" at="2026-12-09T08:10:02+09:00" now="2026-12-09T08:10:30+09:00" />
    </MemoryRouter>,
  )
  return calls
}

describe('ProposalCard', () => {
  it('shows what is on, what it will leave alone and how long it waits', async () => {
    renderCard([{ method: 'GET', path: '/households/103-804/proposals/PR-001', body: proposal }])

    expect(await screen.findByText(proposal.message)).toBeInTheDocument()
    expect(screen.getByText('방금')).toBeInTheDocument()
    expect(await screen.findByText('외출하시는 것 같아요 · 전기히터 850W, 셋톱박스 15W 사용 중')).toBeInTheDocument()
    expect(screen.getByText('공유기는 항상 켜 두는 기기라 건드리지 않아요')).toBeInTheDocument()
    expect(screen.getByText('30분 동안 답이 없으면 아무것도 하지 않아요')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '꺼 주세요' })).toBeInTheDocument()
  })

  it('sends the approval when the resident taps the main button', async () => {
    const calls = renderCard([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: proposal },
      { method: 'POST', path: '/households/103-804/proposals/PR-001/decision', status: 202, body: { ...proposal, state: '승인됨', actions: [] } },
    ])

    await userEvent.click(await screen.findByRole('button', { name: '꺼 주세요' }))

    const decision = calls.find((call) => call.path.endsWith('/decision'))
    expect(decision && JSON.parse(String(decision.body))).toEqual({ action: '승인' })
  })

  it('asks what an unknown device is with four choices', async () => {
    const unknown: Proposal = {
      ...proposal,
      message: '셋톱박스가 켜져 있습니다. 꺼 드릴까요? 어떤 기기인가요?',
      steps: [{ device: 'plug-C', command: 'off' }],
      ask: { device: 'plug-C', message: '어떤 기기인가요?' },
    }
    const calls = renderCard([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: unknown },
      { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: { ...base, id: 'plug-C', class: '발열' } },
    ])

    expect(await screen.findByText('이건 어떤 기기인가요?')).toBeInTheDocument()
    for (const name of ['히터·난방기', '고데기·다리미', '항상 켜 두는 기기', '기타']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    await userEvent.click(screen.getByRole('button', { name: '고데기·다리미' }))

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '분류', class: '발열' })
  })

  it('reports the result and offers the follow-up question after turning off', async () => {
    const done: Proposal = {
      ...proposal,
      state: '처리 완료',
      actions: [],
      steps: [{ device: 'plug-C', command: 'off' }],
      stepResults: [{ device: 'plug-C', command: 'off', confirmed: true, error: null, at: '2026-12-09T08:12:00+09:00' }],
      followUps: [{ device: 'plug-C', kind: '매번 확인', message: '앞으로 외출하실 때마다 확인해 드릴까요?', answered: false }],
    }
    const calls = renderCard([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: done },
      { method: 'POST', path: '/households/103-804/proposals/PR-001/follow-ups', body: done },
    ])

    expect(await screen.findByText('셋톱박스를 껐습니다')).toBeInTheDocument()
    expect(screen.getByText(/08:12 · 꺼진 것을 확인했어요/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '처리 결과 보기' })).toHaveAttribute('href', '/proposals/PR-001')
    await userEvent.click(screen.getByRole('button', { name: '이번만' }))

    const sent = calls.find((call) => call.path.endsWith('/follow-ups'))
    expect(sent && JSON.parse(String(sent.body))).toEqual({ device: 'plug-C', kind: '매번 확인', accepted: false })
  })
})
