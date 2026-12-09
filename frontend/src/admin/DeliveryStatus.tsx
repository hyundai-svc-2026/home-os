import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { AdminNotice, Notice } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { deliveryLabel } from '../resident/labels'
import { deliveryCounts } from './draft'

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function Households({ noticeId }: { noticeId: string }) {
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    api.adminNotice(noticeId).then(
      (next) => {
        if (active) setNotice(next)
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      },
    )
    return () => {
      active = false
    }
  }, [noticeId])

  if (error) return <p className="admin__error">{error}</p>
  if (!notice) return <p className="admin__hint">세대별 결과를 불러오는 중</p>
  const counts = deliveryCounts(notice.deliveries)
  return (
    <div className="households">
      <dl className="estimate">
        <div>
          <dt>즉시 알림</dt>
          <dd>{counts.immediate}세대</dd>
        </div>
        <div>
          <dt>아침 브리핑</dt>
          <dd>{counts.briefing}세대</dd>
        </div>
        <div>
          <dt>게시판에만</dt>
          <dd>{counts.board}세대</dd>
        </div>
      </dl>
      <table className="delivery-table">
        <caption className="visually-hidden">{notice.title} 세대별 전달</caption>
        <thead>
          <tr>
            <th scope="col">세대</th>
            <th scope="col">전달</th>
            <th scope="col">분류</th>
            <th scope="col">점수</th>
          </tr>
        </thead>
        <tbody>
          {notice.deliveries.map((row) => (
            <tr key={row.household}>
              <td>{householdLabel(row.household)}</td>
              <td>
                <span className={`delivery delivery--${row.delivery === '즉시' ? 'now' : row.delivery === '게시판' ? 'board' : 'briefing'}`}>
                  {deliveryLabel(row.delivery)}
                </span>
              </td>
              <td>{row.isTarget ? row.category : '대상 아님'}</td>
              <td>{row.score === null ? '–' : row.score.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function DeliveryStatus({ notices, onReview }: { notices: Notice[]; onReview: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  if (notices.length === 0) return <p className="panel admin__hint">아직 올린 공지가 없어요.</p>
  return (
    <section className="panel" aria-labelledby="status-title">
      <h2 id="status-title" className="panel__title">
        올린 공지 {notices.length}건
      </h2>
      <ul className="status-list">
        {notices.map((notice) => {
          const isOpen = open === notice.id
          const delivered = notice.status === '전달됨'
          return (
            <li key={notice.id} className="status-list__item">
              <div className="status-list__row">
                <div className="status-list__text">
                  <p className="status-list__title">{notice.title}</p>
                  <p className="admin__hint">
                    {notice.source} · {notice.publishedAt ? `${formatDate(notice.publishedAt)} ${formatTime(notice.publishedAt)} 전달` : '아직 전달 전'}
                  </p>
                </div>
                <span className={`admin-tag${delivered ? ' admin-tag--done' : ''}`}>{delivered ? '전달됨' : '확인 필요'}</span>
                <div className="status-list__actions">
                  {notice.publishedAt && (
                    <button type="button" className="admin-button admin-button--secondary" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : notice.id)}>
                      {isOpen ? '접기' : '세대별 보기'}
                    </button>
                  )}
                  <button type="button" className="admin-button admin-button--secondary" onClick={() => onReview(notice.id)}>
                    {delivered ? '수정' : '확인하기'}
                  </button>
                </div>
              </div>
              {isOpen && <Households noticeId={notice.id} />}
            </li>
          )
        })}
      </ul>
      <p className="admin__hint">세대마다 관심과 상황이 달라 같은 공지도 다르게 전달돼요.</p>
    </section>
  )
}
