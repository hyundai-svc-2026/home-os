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

  it('encodes topic and notification ids in the path and sends only the revision when nothing changed', async () => {
    const topic = `/households/103-804/muted-topics/${encodeURIComponent('어린이 프로그램')}`
    const calls = mockApi([
      { method: 'DELETE', path: topic, body: { topic: '어린이 프로그램', applied: true, mutedTopics: [] } },
      { method: 'DELETE', path: '/households/103-804/notifications/briefing-2026-12-09', body: { id: 'briefing-2026-12-09', dismissed: true } },
      { method: 'POST', path: '/admin/notices/N-009/delivery-preview', body: { noticeId: 'N-009', revision: 1, breakdown: { immediate: 1, briefing: 1, board: 1 } } },
    ])

    await api.unmuteTopic('103-804', '어린이 프로그램')
    await api.dismissNotification('103-804', 'briefing-2026-12-09')
    await api.previewDelivery('N-009', 1)

    expect(calls.map((call) => call.path)).toEqual([topic, '/households/103-804/notifications/briefing-2026-12-09', '/admin/notices/N-009/delivery-preview'])
    expect(calls[2].body).toBe(JSON.stringify({ revision: 1 }))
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
