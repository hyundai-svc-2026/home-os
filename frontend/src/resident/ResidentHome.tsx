import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { BriefingItem, Dashboard, NoticeAction, ResidentNotification, ScheduleItem } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { entranceOf, placeLabel } from '../demo/seed'
import { formatLongDate, formatTime, relativeDay, whenLabel } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { actionFeedback, withoutTitle } from './labels'
import { ProposalCard } from './ProposalCard'
import { SectionTitle, Shell } from './Shell'

const BOARD_PREVIEW = 2

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function NowItem({ item, data }: { item: ResidentNotification; data: Dashboard }) {
  if (item.kind === '제안') return <ProposalCard proposalId={item.sourceId} at={item.at} now={data.asOf} />
  const isNotice = data.board.some((entry) => entry.noticeId === item.sourceId)
  const target = item.kind === '결과' ? `/proposals/${item.sourceId}` : isNotice ? `/notices/${item.sourceId}` : null
  const body = (
    <>
      <p className="card__meta">
        <span className="tag">{item.kind === '결과' ? '처리 결과' : '알림'}</span>
        <time dateTime={item.at}>{whenLabel(item.at, data.asOf)}</time>
      </p>
      <p className="card__message">{item.message}</p>
    </>
  )
  return target ? (
    <Link to={target} className="card card--link">
      {body}
    </Link>
  ) : (
    <article className="card">{body}</article>
  )
}

function usePlaceLabel(item: ResidentNotification, data: Dashboard): string | null {
  const ids = item.sourceIds ?? [item.sourceId]
  const first = ids[0]
  const parcel = ids.some((id) => data.today.parcels.some((entry) => entry.id === id))
  const [noticePlace, setNoticePlace] = useState<string | null>(null)
  useEffect(() => {
    if (parcel) return
    let active = true
    api.residentNotice(HOUSEHOLD, first).then(
      (notice) => {
        if (active) setNoticePlace(placeLabel(notice.place))
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [parcel, first])
  return parcel ? (entranceOf(HOUSEHOLD.split('-')[0])?.label ?? null) : noticePlace
}

function PlaceItem({ item, data }: { item: ResidentNotification; data: Dashboard }) {
  const place = usePlaceLabel(item, data)
  return (
    <article className="card card--place">
      <p className="card__meta">
        <span className="tag tag--place">{place ?? '이 자리'}</span>
        <time dateTime={item.at}>{whenLabel(item.at, data.asOf)}</time>
      </p>
      <p className="card__message">{item.message}</p>
    </article>
  )
}

function Alerts({ data }: { data: Dashboard }) {
  const proposals = new Set(data.notifications.filter((item) => item.kind === '제안').map((item) => item.sourceId))
  const now = data.notifications.filter((item) => item.kind !== '장소' && !(item.kind === '결과' && proposals.has(item.sourceId)))
  const places = data.notifications.filter((item) => item.kind === '장소')
  return (
    <>
      {now.length > 0 && (
        <section className="section" aria-labelledby="now-title">
          <SectionTitle id="now-title">지금 확인할 것</SectionTitle>
          {now.map((item) => (
            <NowItem key={item.id} item={item} data={data} />
          ))}
        </section>
      )}
      {places.length > 0 && (
        <section className="section" aria-labelledby="place-title">
          <SectionTitle id="place-title">지금 이 자리에서</SectionTitle>
          {places.map((item) => (
            <PlaceItem key={item.id} item={item} data={data} />
          ))}
          <p className="section__note">카드키를 찍거나 차가 들어오는 순간에만 알아요. 출입 기록은 따로 남기지 않아요.</p>
        </section>
      )}
    </>
  )
}

function BriefingCard({ item, data }: { item: BriefingItem; data: Dashboard }) {
  const board = data.board.find((entry) => entry.noticeId === item.noticeId)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const act = async (action: NoticeAction) => {
    setBusy(true)
    try {
      setFeedback(actionFeedback(await api.noticeAction(HOUSEHOLD, item.noticeId, action)))
      announceChange()
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  if (!item.offerFollow) {
    return (
      <Link to={`/notices/${item.noticeId}/chat`} className="card card--link">
        <div className="card__head">
          <p className="card__title">{board?.title ?? item.message}</p>
          {board && <span className="tag">{board.category}</span>}
        </div>
        <p className="card__body">{withoutTitle(item.message, board?.title)}</p>
        <p className="card__sub">눌러서 자세히 보기 · 궁금한 점 묻기</p>
      </Link>
    )
  }

  return (
    <article className="card">
      <Link to={`/notices/${item.noticeId}`} className="card__title card__title--link">
        {board?.title ?? item.message}
      </Link>
      <p className="card__sub">{withoutTitle(item.message, board?.title)}</p>
      {feedback ? (
        <p className="card__done" role="status">
          {feedback}
        </p>
      ) : (
        <div className="button-row">
          <button type="button" className="button" disabled={busy} onClick={() => act('계속 받기')}>
            이런 소식 더 받기
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => act('관심 없음')}>
            관심 없음
          </button>
        </div>
      )}
    </article>
  )
}

function Briefing({ data }: { data: Dashboard }) {
  const { briefing } = data
  if (!briefing || briefing.items.length === 0) return null
  return (
    <section className="section" aria-labelledby="briefing-title">
      <SectionTitle id="briefing-title">
        아침 브리핑 · 오늘 {briefing.items.length}건 <span className="section-title__meta">{formatTime(briefing.at)}</span>
      </SectionTitle>
      {briefing.items.map((item) => (
        <BriefingCard key={item.noticeId} item={item} data={data} />
      ))}
    </section>
  )
}

function scheduleTag(item: ScheduleItem, ongoing: boolean, now: string) {
  if (!item.start) return ongoing ? '진행 중' : '예정'
  if (ongoing) return item.end ? `진행 중 · ${formatTime(item.end)}까지` : '진행 중'
  return `예정 · ${relativeDay(item.start, now)} ${formatTime(item.start)}`
}

type TodayRow = { key: string; label: string; tag: string; to: string | null }

function Today({ data }: { data: Dashboard }) {
  const { today, asOf } = data
  const rows: TodayRow[] = [
    ...today.ongoing.map((item) => ({
      key: `on-${item.noticeId}-${item.start}`,
      label: item.title,
      tag: scheduleTag(item, true, asOf),
      to: `/notices/${item.noticeId}`,
    })),
    ...today.parcels
      .filter((parcel) => !parcel.pickedUp)
      .map((parcel) => ({ key: parcel.id, label: `경비실 보관 택배 ${parcel.count}건`, tag: `보관 중 · ${formatTime(parcel.storedAt)}`, to: null })),
    ...today.upcoming.map((item) => ({
      key: `up-${item.noticeId}-${item.start}`,
      label: item.title,
      tag: scheduleTag(item, false, asOf),
      to: `/notices/${item.noticeId}`,
    })),
  ]
  if (rows.length === 0) return null
  return (
    <section className="section" aria-labelledby="today-title">
      <SectionTitle id="today-title">오늘 우리 집</SectionTitle>
      <ul className="card rows">
        {rows.map((row) => (
          <li key={row.key} className="rows__item">
            {row.to ? (
              <Link to={row.to} className="rows__name rows__link">
                {row.label}
              </Link>
            ) : (
              <span className="rows__name">{row.label}</span>
            )}
            <span className="tag">{row.tag}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Board({ data }: { data: Dashboard }) {
  const [open, setOpen] = useState(false)
  const { board } = data
  const shown = open ? board : board.slice(0, BOARD_PREVIEW)
  return (
    <section className="section" aria-labelledby="board-title">
      <SectionTitle id="board-title">게시판 · {board.length}건</SectionTitle>
      {board.length === 0 ? (
        <p className="empty">아직 올라온 공지가 없습니다.</p>
      ) : (
        <ul className="card rows">
          {shown.map((item) => (
            <li key={item.noticeId} className="rows__item">
              <Link to={`/notices/${item.noticeId}`} className="rows__name rows__link">
                {item.title}
              </Link>
            </li>
          ))}
          {board.length > BOARD_PREVIEW && (
            <li className="rows__item">
              <button type="button" className="rows__more" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? '접기' : `전체 보기 (${board.length})`}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

export function ResidentHome() {
  const load = useCallback(() => api.dashboard(HOUSEHOLD), [])
  const { data, error } = usePolling(load)

  return (
    <Shell
      title="알림"
      subtitle={`${householdLabel(HOUSEHOLD)}${data ? ` · ${formatLongDate(data.asOf)}` : ''}`}
      aside={data && <p className={`presence presence--${data.presence.state === '외출 중' ? 'out' : 'home'}`}>{data.presence.state}</p>}
    >
      {error && (
        <p role="alert" className="error">
          서버에 연결하지 못했습니다. 백엔드가 실행 중인지 확인하세요. ({error.message})
        </p>
      )}
      {data && (
        <>
          <Alerts data={data} />
          <Briefing data={data} />
          <Today data={data} />
          <Board data={data} />
        </>
      )}
    </Shell>
  )
}
