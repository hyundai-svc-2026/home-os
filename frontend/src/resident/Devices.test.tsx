import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { mockApi } from '../test/fetchMock'
import { devices, heater } from '../test/fixtures'
import { Devices } from './Devices'

function renderDevices(items = devices) {
  const calls = mockApi([
    { method: 'GET', path: '/households/103-804/devices', body: { items } },
    { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: items[2] },
    { method: 'PATCH', path: '/households/103-804/devices/plug-D', body: items[3] },
  ])
  render(
    <MemoryRouter>
      <Devices />
    </MemoryRouter>,
  )
  return calls
}

describe('Devices', () => {
  it('shows what is on now and what each class does automatically', async () => {
    renderDevices([...devices.slice(0, 2), { ...devices[2], switch: 'off' }])

    expect(await screen.findByText('스마트 플러그 3대가 월패드에 연결돼 있어요')).toBeInTheDocument()
    const now = screen.getByRole('region', { name: '지금 우리 집은' })
    expect(within(now).getByText('2대')).toBeInTheDocument()
    expect(within(now).getAllByText('켜짐', { selector: '.device-dot__state' })).toHaveLength(2)
    const rules = screen.getByRole('region', { name: '분류별 자동 동작' })
    const general = within(rules).getByRole('button', { name: /일반/ })
    expect(within(general).getByLabelText('끄기 함')).toBeInTheDocument()
    expect(within(general).getByLabelText('다시 켜기 함')).toBeInTheDocument()
    const always = within(rules).getByRole('button', { name: /상시 가동/ })
    expect(within(always).getByLabelText('끄기 안 함')).toBeInTheDocument()
  })

  it('changes the return setting from the class row', async () => {
    const calls = renderDevices()

    await userEvent.click(await screen.findByRole('button', { name: /일반/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: '귀가 전에 켜기' }))

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '귀가 전 켜기', enabled: false })
  })

  it('asks about a device it does not know yet', async () => {
    const lamp = { ...heater, id: 'plug-D', label: '거실 콘센트 2', class: '미분류' as const, power: 1200, onboardingPending: true }
    const calls = renderDevices([...devices, lamp])

    expect(await screen.findByRole('heading', { name: '거실 콘센트 2는 어떤 기기인가요?' })).toBeInTheDocument()
    expect(screen.getByText('지금 1,200W · 답하지 않아도 괜찮아요')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '히터나 난방기' }))

    const sent = calls.find((call) => call.method === 'PATCH')
    expect(sent && JSON.parse(String(sent.body))).toEqual({ action: '분류', class: '발열' })
  })
})
