import { useCallback } from 'react'
import { api } from '../api/client'
import { formatSlashDate } from '../lib/format'
import { usePolling } from '../lib/usePolling'
import { Shell } from './Shell'

function attachment(source: string) {
  return source === '글' ? '' : ` (첨부: ${source === '사진' ? '사진' : 'PDF'})`
}

export function BoardBefore() {
  const load = useCallback(() => api.listNotices(), [])
  const { data, error } = usePolling(load)
  const notices = (data?.items ?? [])
    .filter((notice) => notice.publishedAt)
    .sort((a, b) => Date.parse(a.publishedAt!) - Date.parse(b.publishedAt!))

  return (
    <Shell title="단지 게시판" subtitle={`이번 주 단지 공지 ${notices.length}건`}>
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      <ul className="card board-list">
        {notices.map((notice) => (
          <li key={notice.id} className="board-list__row">
            <span className="board-list__date">{formatSlashDate(notice.publishedAt!)}</span>
            <span className="board-list__title">
              {notice.title}
              {attachment(notice.source)}
            </span>
          </li>
        ))}
      </ul>
      <p className="note">모든 공지가 전 세대에 같은 순서로 쌓여요</p>
    </Shell>
  )
}
