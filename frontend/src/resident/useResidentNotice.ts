import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { ResidentNotice } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'

export function useResidentNotice(noticeId: string) {
  const [state, setState] = useState<{ id: string; notice: ResidentNotice | null; error: string | null }>({ id: '', notice: null, error: null })

  useEffect(() => {
    let active = true
    api.residentNotice(HOUSEHOLD, noticeId).then(
      (notice) => {
        if (active) setState({ id: noticeId, notice, error: null })
      },
      (reason: unknown) => {
        if (active) setState({ id: noticeId, notice: null, error: reason instanceof Error ? reason.message : String(reason) })
      },
    )
    return () => {
      active = false
    }
  }, [noticeId])

  return state.id === noticeId ? { notice: state.notice, error: state.error } : { notice: null, error: null }
}
