import { useCallback } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { Dashboard, ResidentNotification, ScheduleItem } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatDate, formatTime } from '../lib/format'
import { usePolling } from '../lib/usePolling'
import { ProposalCard } from './ProposalCard'
import './resident.css'

const KIND_LABEL: Record<ResidentNotification['kind'], string> = {
  즉시: '지금 알려 드려요',
  장소: '여기서 알려 드려요',
  제안: '해 드릴까요?',
  결과: '처리했어요',
}

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function Alerts({ items }: { items: ResidentNotification[] }) {
  if (items.length === 0) return null
  return (
    <section className="alerts" aria-label="새 알림">
      {items.map((item) => {
        if (item.kind === '제안') return <ProposalCard key={item.id} proposalId={item.sourceId} at={item.at} />
        const body = (
          <>
            <p className="alert__kind">
              {KIND_LABEL[item.kind]} <time dateTime={item.at}>{formatTime(item.at)}</time>
            </p>
            <p className="alert__message">{item.message}</p>
          </>
        )
        return item.kind === '즉시' ? (
          <Link key={item.id} to={`/notices/${item.sourceId}`} className={`alert alert--${item.kind} alert--link`}>
            {body}
          </Link>
        ) : (
          <article key={item.id} className={`alert alert--${item.kind}`}>
            {body}
          </article>
        )
      })}
    </section>
  )
}

function Briefing({ briefing }: { briefing: Dashboard['briefing'] }) {
  if (!briefing || briefing.items.length === 0) return null
  return (
    <section className="block" aria-labelledby="briefing-title">
      <h2 id="briefing-title" className="block__title">
        아침 브리핑 <span className="block__meta">{formatTime(briefing.at)}</span>
      </h2>
      <p className="briefing__lead">오늘 우리 집 소식 {briefing.items.length}건</p>
      <ul className="list">
        {briefing.items.map((item) => (
          <li key={item.noticeId} className="list__item">
            <Link to={`/notices/${item.noticeId}`} className="list__link">
              {item.message}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function scheduleRange(item: ScheduleItem) {
  if (!item.start) return ''
  return item.end ? `${formatTime(item.start)}–${formatTime(item.end)}` : formatTime(item.start)
}

function Today({ today }: { today: Dashboard['today'] }) {
  const schedules = [...today.ongoing, ...today.upcoming]
  const parcels = today.parcels.filter((parcel) => !parcel.pickedUp)
  if (schedules.length === 0 && parcels.length === 0) return null
  return (
    <section className="block" aria-labelledby="today-title">
      <h2 id="today-title" className="block__title">
        오늘 우리 집
      </h2>
      <ul className="list">
        {schedules.map((item) => (
          <li key={`${item.noticeId}-${item.start}`} className="list__item list__item--row">
            <span>{item.title}</span>
            <span className="list__aside">{scheduleRange(item)}</span>
          </li>
        ))}
        {parcels.map((parcel) => (
          <li key={parcel.id} className="list__item list__item--row">
            <span>경비실 보관 택배 {parcel.count}개</span>
            <span className="list__aside">{formatTime(parcel.storedAt)} 도착</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Board({ board }: { board: Dashboard['board'] }) {
  return (
    <section className="block" aria-labelledby="board-title">
      <h2 id="board-title" className="block__title">
        게시판 <span className="block__meta">{board.length}건</span>
      </h2>
      {board.length === 0 ? (
        <p className="empty">아직 올라온 공지가 없습니다.</p>
      ) : (
        <ul className="list">
          {board.map((item) => (
            <li key={item.noticeId} className="list__item">
              <Link to={`/notices/${item.noticeId}`} className="list__link list__item--row">
                <span>{item.title}</span>
                <span className="list__aside">{item.delivery === '게시판' ? '' : item.delivery}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ResidentHome() {
  const load = useCallback(() => api.dashboard(HOUSEHOLD), [])
  const { data, error } = usePolling(load)

  return (
    <div className="phone">
      <header className="topbar">
        <div>
          <p className="topbar__home">{householdLabel(HOUSEHOLD)}</p>
          {data && <p className="topbar__date">{formatDate(data.asOf)}</p>}
          <nav className="topbar__links" aria-label="우리 집 설정">
            <Link to="/interests">내 관심 정보</Link>
            <Link to="/devices">우리 집 기기</Link>
          </nav>
        </div>
        {data && (
          <p className={`presence presence--${data.presence.state === '외출 중' ? 'out' : 'home'}`}>
            {data.presence.state}
          </p>
        )}
      </header>

      {error && (
        <p role="alert" className="error">
          서버에 연결하지 못했습니다. 백엔드가 실행 중인지 확인하세요. ({error.message})
        </p>
      )}

      {data && (
        <main className="feed">
          <Alerts items={data.notifications} />
          <Briefing briefing={data.briefing} />
          <Today today={data.today} />
          <Board board={data.board} />
        </main>
      )}
    </div>
  )
}
