import { describe, expect, it } from 'vitest'
import { mockApi } from '../test/fetchMock'
import { CAPTURE_SCENES, PRE_DELIVERED, prepareDemo } from './scenario'

describe('prepareDemo', () => {
  it('resets the demo, delivers the pre-delivered notices at 12/8 20:00 and moves the clock to 07:30', async () => {
    const calls = mockApi([
      { method: 'POST', path: '/demo/reset', body: { reset: true, now: '2026-12-08T20:00:00+09:00' } },
      { method: 'PUT', path: '/demo/clock', body: { now: '' } },
      { method: 'POST', path: '/admin/notices', status: 201, body: { id: 'N-00X', revision: 1 } },
      { method: 'POST', path: '/admin/notices/batch-publish', body: { items: [], breakdown: { immediate: 0, briefing: 0, board: 0 } } },
      { method: 'DELETE', path: '/demo/households/103-804/notifications', body: { removed: 0 } },
    ])

    await prepareDemo()

    expect(calls[0]).toMatchObject({ method: 'POST', path: '/demo/reset' })
    const clocks = calls.filter((call) => call.path === '/demo/clock').map((call) => JSON.parse(String(call.body)).now)
    expect(clocks).toEqual(['2026-12-08T20:00:00+09:00', '2026-12-09T07:30:00+09:00'])
    expect(calls.filter((call) => call.path === '/admin/notices' && call.method === 'POST')).toHaveLength(PRE_DELIVERED.length)
    expect(calls.at(-1)?.path).toBe('/demo/clock')
  })
})

describe('CAPTURE_SCENES', () => {
  it('puts the set-top box back to a known device before the long absence', async () => {
    const calls = mockApi([
      { method: 'PUT', path: '/demo/clock', body: { now: '2026-12-12T08:30:00+09:00' } },
      { method: 'PATCH', path: '/households/103-804/devices/plug-C', body: {} },
      { method: 'PATCH', path: '/demo/households/103-804/devices/plug-C', body: {} },
      { method: 'POST', path: '/vehicle-events', body: { presence: { state: '외출 중', since: '' }, proposalId: null } },
      { method: 'DELETE', path: '/demo/households/103-804/notifications', body: null },
      {
        method: 'GET',
        path: '/households/103-804/dashboard',
        body: { notifications: [{ kind: '제안', sourceId: 'PR-004' }] },
      },
    ])

    const message = await CAPTURE_SCENES.find((step) => step.id === 'long-absence')!.run()

    expect(message).toBe('장기 부재 제안 PR-004를 만들었습니다.')
    const classify = calls.find((call) => call.path === '/households/103-804/devices/plug-C')
    expect(classify && JSON.parse(String(classify.body))).toEqual({ action: '분류', class: '일반' })
    const clocks = calls.filter((call) => call.path === '/demo/clock').map((call) => JSON.parse(String(call.body)).now)
    expect(clocks).toEqual(['2026-12-12T08:30:00+09:00', '2026-12-13T08:31:00+09:00'])
  })
})
