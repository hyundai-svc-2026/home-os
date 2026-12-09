import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Device } from '../api/types'
import { mockApi } from '../test/fetchMock'
import { Devices } from './Devices'

const setTopBox: Device = {
  id: 'plug-C',
  label: '셋톱박스',
  class: '일반',
  state: '매번 확인',
  muteUntil: null,
  lastPower: 15,
  onReturn: true,
  switch: 'on',
  power: 15,
  protected: false,
  onboardingPending: false,
}

const router: Device = { ...setTopBox, id: 'plug-B', label: '공유기', class: '상시 가동', state: '건드리지 않음', onReturn: false, protected: true, power: 12 }

function renderPage() {
  return render(
    <MemoryRouter>
      <Devices />
    </MemoryRouter>,
  )
}

describe('Devices', () => {
  it('shows each device with its power and state', async () => {
    mockApi([{ method: 'GET', path: '/households/103-804/devices', body: { items: [setTopBox, router] } }])

    renderPage()

    expect(await screen.findByText('셋톱박스')).toBeInTheDocument()
    expect(screen.getByText('켜짐 · 15W', { selector: '.device__switch' })).toBeInTheDocument()
    expect(screen.getByText(/보호 기기 · 건드리지 않음/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '귀가 전에 켜기' })).toBeChecked()
  })

  it('changes the device class', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/devices', body: { items: [setTopBox] } },
      { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: { ...setTopBox, class: '발열', state: '매번 확인', onReturn: false } },
    ])

    renderPage()
    await userEvent.selectOptions(await screen.findByLabelText('종류'), '열이 나는 기기')

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '분류', class: '발열' })
  })
})
