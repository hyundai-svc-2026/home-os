import { useCallback, useEffect, useState } from 'react'
import { onChange } from './refreshChannel'

export const POLL_INTERVAL_MS = 5000

type PollingState<T> = { data: T | null; error: Error | null; refresh: () => void }

/** `load` must be stable across renders (define it at module level or wrap it in useCallback). */
export function usePolling<T>(load: () => Promise<T>, intervalMs = POLL_INTERVAL_MS): PollingState<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)

  const refresh = useCallback(() => {
    load().then(
      (next) => {
        setData(next)
        setError(null)
      },
      (reason: unknown) => setError(reason instanceof Error ? reason : new Error(String(reason))),
    )
  }, [load])

  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, intervalMs)
    const stopListening = onChange(refresh)
    return () => {
      window.clearInterval(timer)
      stopListening()
    }
  }, [refresh, intervalMs])

  return { data, error, refresh }
}
