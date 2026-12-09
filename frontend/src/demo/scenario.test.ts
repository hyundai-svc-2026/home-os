import { describe, expect, it } from 'vitest'
import { mockApi } from '../test/fetchMock'
import { PRE_DELIVERED, prepareDemo } from './scenario'

describe('prepareDemo', () => {
  it('refuses to run twice so notices are not registered again', async () => {
    const calls = mockApi([{ method: 'GET', path: '/admin/notices', body: { items: [{ id: 'N-001' }] } }])

    await expect(prepareDemo()).rejects.toThrow('백엔드를 다시 시작한 뒤')
    expect(calls.map((call) => call.method)).toEqual(['GET'])
  })

  it('delivers the pre-delivered notices at 12/8 20:00 and moves the clock to 07:30', async () => {
    const calls = mockApi([
      { method: 'GET', path: '/admin/notices', body: { items: [] } },
      { method: 'PUT', path: '/demo/clock', body: { now: '' } },
      { method: 'POST', path: '/admin/notices', status: 201, body: { id: 'N-00X', revision: 1 } },
      { method: 'POST', path: '/admin/notices/batch-publish', body: { items: [], breakdown: { immediate: 0, briefing: 0, board: 0 } } },
      { method: 'DELETE', path: '/demo/households/103-804/notifications', body: { removed: 0 } },
    ])

    await prepareDemo()

    const clocks = calls.filter((call) => call.path === '/demo/clock').map((call) => JSON.parse(String(call.body)).now)
    expect(clocks).toEqual(['2026-12-08T20:00:00+09:00', '2026-12-09T07:30:00+09:00'])
    expect(calls.filter((call) => call.path === '/admin/notices' && call.method === 'POST')).toHaveLength(PRE_DELIVERED.length)
    expect(calls.at(-1)?.path).toBe('/demo/clock')
  })
})
