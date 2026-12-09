import { describe, expect, it } from 'vitest'
import { mockApi } from '../test/fetchMock'
import { api, ApiError } from './client'

describe('api client', () => {
  it('prefixes requests with the proxy path and sends JSON bodies', async () => {
    const calls = mockApi([{ method: 'PUT', path: '/demo/clock', body: { now: '2026-12-09T08:10:00+09:00' } }])

    const result = await api.setClock('2026-12-09T08:10:00+09:00')

    expect(result.now).toBe('2026-12-09T08:10:00+09:00')
    expect(calls).toEqual([{ method: 'PUT', path: '/demo/clock', body: JSON.stringify({ now: '2026-12-09T08:10:00+09:00' }) }])
  })

  it('sends text notices as multipart form data', async () => {
    const calls = mockApi([{ method: 'POST', path: '/admin/notices', status: 201, body: { id: 'N-002', revision: 1 } }])

    await api.registerNotice('글', '부녀회 바자회 참가자 모집')

    const form = calls[0].body as FormData
    expect(form.get('source')).toBe('글')
    expect(form.get('text')).toBe('부녀회 바자회 참가자 모집')
  })

  it('turns the backend error format into an ApiError', async () => {
    mockApi([
      {
        method: 'POST',
        path: '/vehicle-events',
        status: 422,
        body: { error: { code: 'VALIDATION_ERROR', message: '요청 값을 확인해 주세요.' } },
      },
    ])

    const failure = api.vehicle('103-804', '입차')

    await expect(failure).rejects.toBeInstanceOf(ApiError)
    await expect(failure).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', message: '요청 값을 확인해 주세요.' })
  })
})
