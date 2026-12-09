import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Proposal } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { devices, leaveProposal as proposal } from '../test/fixtures'
import { ProposalCard } from './ProposalCard'

function renderCard(routes: Parameters<typeof mockApi>[0]) {
  const calls = mockApi([{ method: 'GET', path: '/households/103-804/devices', body: { items: devices } }, ...routes])
  render(
    <MemoryRouter>
      <ProposalCard proposalId="PR-001" />
    </MemoryRouter>,
  )
  return calls
}

describe('ProposalCard', () => {
  it('names what is on and what it leaves alone, with the main action last', async () => {
    renderCard([{ method: 'GET', path: '/households/103-804/proposals/PR-001', body: proposal }])

    expect(await screen.findByText(/전기히터와 셋톱박스가 켜져 있어요\.\s*꺼 드릴까요\?/)).toBeInTheDocument()
    expect(screen.getByText('출차를 확인했어요')).toBeInTheDocument()
    expect(screen.getByText('공유기는 상시 가동 기기라 그대로 둬요')).toBeInTheDocument()
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['그대로 두기', '집에 있어요', '꺼 주세요'])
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

  it('asks what an unknown device is in a card of its own', async () => {
    const unknown: Proposal = {
      ...proposal,
      message: '셋톱박스가 켜져 있습니다. 꺼 드릴까요? 어떤 기기인가요?',
      steps: [{ device: 'plug-C', command: 'off' }],
      ask: { device: 'plug-C', message: '어떤 기기인가요?' },
    }
    const calls = renderCard([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: unknown },
      { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: devices[2] },
    ])

    expect(await screen.findByRole('heading', { name: '이건 어떤 기기인가요?' })).toBeInTheDocument()
    expect(screen.getByText('처음 보는 기기예요')).toBeInTheDocument()
    expect(await screen.findByText('지금 15W를 쓰고 있어요')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '고데기나 다리미' }))

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '분류', class: '발열' })
  })

  it('turns into a done card and offers the follow-up question', async () => {
    const done: Proposal = {
      ...proposal,
      state: '처리 완료',
      actions: [],
      stepResults: [
        { device: 'plug-A', command: 'off', confirmed: true, error: null, at: '2026-12-09T08:12:00+09:00' },
        { device: 'plug-C', command: 'off', confirmed: true, error: null, at: '2026-12-09T08:12:00+09:00' },
      ],
      followUps: [{ device: 'plug-C', kind: '매번 확인', message: '앞으로 외출하실 때마다 확인해 드릴까요?', answered: false }],
    }
    const calls = renderCard([
      { method: 'GET', path: '/households/103-804/proposals/PR-001', body: done },
      { method: 'POST', path: '/households/103-804/proposals/PR-001/follow-ups', body: done },
    ])

    expect(await screen.findByRole('link', { name: '전기히터와 셋톱박스를 껐어요' })).toHaveAttribute('href', '/proposals/PR-001')
    expect(screen.getByText('처리 완료')).toBeInTheDocument()
    expect(screen.getByText('꺼진 것을 다시 확인했어요')).toBeInTheDocument()
    expect(screen.getByText('공유기는 켜진 채로 두었어요')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '이번만' }))

    const sent = calls.find((call) => call.path.endsWith('/follow-ups'))
    expect(sent && JSON.parse(String(sent.body))).toEqual({ device: 'plug-C', kind: '매번 확인', accepted: false })
  })

  it('offers to mark kept devices as always on after 그대로 두기', async () => {
    const declined: Proposal = { ...proposal, state: '실행 안 함', actions: [] }
    const muted = devices.map((device) => (device.id === 'plug-B' ? device : { ...device, state: '묻지 않음', muteUntil: '2027-01-09T08:11:00+09:00' }))
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/devices', body: { items: muted } },
      {
        method: 'GET',
        path: '/households/103-804/proposals/PR-001',
        body: proposal,
        respond: (sent) => (sent.some((call) => call.path.endsWith('/decision')) ? declined : proposal),
      },
      { method: 'POST', path: '/households/103-804/proposals/PR-001/decision', body: declined },
      { method: 'PATCH', path: '/households/103-804/devices/plug-A', body: muted[0] },
      { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: muted[2] },
    ])
    render(
      <MemoryRouter>
        <ProposalCard proposalId="PR-001" />
      </MemoryRouter>,
    )

    await userEvent.click(await screen.findByRole('button', { name: '그대로 두기' }))
    expect(await screen.findByText('전기히터, 셋톱박스는 1월 9일까지 여쭤보지 않을게요')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '항상 켜 두는 기기예요' }))

    const classified = calls.filter((call) => call.method === 'PATCH').map((call) => JSON.parse(String(call.body)))
    expect(classified).toEqual([
      { action: '분류', class: '상시 가동' },
      { action: '분류', class: '상시 가동' },
    ])
  })
})
