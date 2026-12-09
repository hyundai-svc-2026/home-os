import { render, screen, within } from '@testing-library/react'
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
  it('asks about unknown devices and lists the known ones with their rule', async () => {
    const heater: Device = { ...setTopBox, id: 'plug-D', label: '거실 콘센트 2', class: '미분류', state: '모름', onReturn: false, power: 850, onboardingPending: true }
    mockApi([{ method: 'GET', path: '/households/103-804/devices', body: { items: [setTopBox, router, heater] } }])

    renderPage()

    const unknown = await screen.findByRole('region', { name: '아직 모르는 기기 · 1개' })
    expect(within(unknown).getByText('거실 콘센트 2')).toBeInTheDocument()
    expect(within(unknown).getByText('지금 850W')).toBeInTheDocument()
    expect(within(unknown).getByRole('button', { name: '히터·난방기' })).toBeInTheDocument()

    const known = screen.getByRole('region', { name: '알고 있는 기기' })
    expect(within(known).getByText('매번 확인 · 귀가 전 켜기')).toBeInTheDocument()
    expect(within(known).getByText('건드리지 않음')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '나중에 할게요' })).toBeInTheDocument()
  })

  it('classifies an unknown device with one tap', async () => {
    const unknownDevice: Device = { ...setTopBox, id: 'plug-D', label: '거실 콘센트 2', class: '미분류', state: '모름' }
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/devices', body: { items: [unknownDevice] } },
      { method: 'PATCH', path: '/households/103-804/devices/plug-D', body: { ...unknownDevice, class: '상시 가동' } },
    ])

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: '항상 켜 두는 기기' }))

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '분류', class: '상시 가동' })
  })

  it('changes a known device after opening it', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/households/103-804/devices', body: { items: [setTopBox] } },
      { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: { ...setTopBox, onReturn: false } },
    ])

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: /셋톱박스/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: '귀가 전에 켜기' }))

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '귀가 전 켜기', enabled: false })
  })
})
