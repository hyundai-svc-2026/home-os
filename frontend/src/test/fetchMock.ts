import { vi } from 'vitest'

type Route = { method: string; path: string; status?: number; body: unknown }

export type RecordedCall = { method: string; path: string; body: BodyInit | null | undefined }

export function mockApi(routes: Route[]) {
  const calls: RecordedCall[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
    const method = init?.method ?? 'GET'
    if (!url.startsWith('/api/')) return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
    const path = url.replace(/^\/api/, '')
    calls.push({ method, path, body: init?.body })
    const route = routes.find((candidate) => candidate.method === method && candidate.path === path)
    if (!route) return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: `no route ${method} ${path}` } }), { status: 404 })
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}
