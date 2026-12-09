import { useCallback } from 'react'
import { api } from '../api/client'
import type { Notice } from '../api/types'
import { formatMonthDay, formatTime } from '../lib/format'
import { usePolling } from '../lib/usePolling'
import './resident.css'

function attachment(notice: Notice) {
  return notice.source === '글' ? null : `${notice.source} 첨부`
}

export function BoardBefore() {
  const load = useCallback(() => api.listNotices(), [])
  const { data, error } = usePolling(load)
  const notices = (data?.items ?? [])
    .filter((notice) => notice.publishedAt)
    .sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!))

  return (
    <div className="phone phone--tabs before">
      <header className="topbar">
        <div className="topbar__text">
          <h1 className="topbar__title">단지 공지</h1>
          <p className="topbar__subtitle">새 글 {notices.length}건 · 이번 주</p>
        </div>
      </header>
      <p className="before__label">적용 전 화면 · 시연용 데이터</p>
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      <ul className="before__list">
        {notices.map((notice) => (
          <li key={notice.id} className="before__item">
            <p className="before__title">{notice.title}</p>
            <p className="before__meta">
              {[attachment(notice), formatMonthDay(notice.publishedAt!), formatTime(notice.publishedAt!)].filter(Boolean).join(' · ')}
              <span className="before__new">새 글</span>
            </p>
          </li>
        ))}
      </ul>
      <p className="section__note">우리 집에 해당하는지, 해야 할 일이 있는지는 하나씩 열어 봐야 알 수 있어요.</p>
      <nav className="tabbar before__tabbar" aria-label="기존 앱 메뉴">
        <span className="tabbar__item tabbar__item--current">공지</span>
        <span className="tabbar__item">관리비</span>
        <span className="tabbar__item">더보기</span>
      </nav>
    </div>
  )
}
