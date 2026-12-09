import { useCallback, useState, type FormEvent } from 'react'
import { ArrowUp, CalendarDays, Lightbulb, MapPin, MessageCircle, Package, SunMedium, CarFront, CalendarCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { api } from '../api/client'
import type { Dashboard, ResidentNotification } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { dayTag, formatLongDate, formatSlashDate, formatTime, relativeDay } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { DeviceOverview } from './DeviceOverview'
import { AlertStack, BriefingAlert, HomeAlert } from './HomeAlerts'
import { InfoRow, type InfoStatus } from './InfoRow'
import { SectionHeader, HomeHeader, Shell } from './Shell'
import { useResidentNotice } from './useResidentNotice'

const KIND_ORDER: ResidentNotification['kind'][] = ['제안', '결과', '즉시', '장소']
const DONG = HOUSEHOLD.split('-')[0]

const FAVORITES = [
  { label: '일괄소등 스위치', icon: Lightbulb },
  { label: '기상모드', icon: SunMedium },
  { label: '방문차량 등록', icon: CarFront },
  { label: '커뮤니티 예약', icon: CalendarCheck },
]

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function useDismiss(refresh: () => void) {
  const [hidden, setHidden] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const dismiss = async (ids: string[]) => {
    setFailed(false)
    setHidden((current) => [...new Set([...current, ...ids])])
    const results = await Promise.allSettled(ids.map((id) => api.dismissNotification(HOUSEHOLD, id)))
    const kept = ids.filter((_, index) => results[index].status === 'rejected')
    if (kept.length > 0) {
      setHidden((current) => current.filter((id) => !kept.includes(id)))
      setFailed(true)
    }
    refresh()
    announceChange()
  }
  return { hidden, failed, dismiss }
}

function visibleNotifications(data: Dashboard, hidden: string[]): ResidentNotification[] {
  const seen = new Set<string>()
  const ordered = [...data.notifications].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
  return ordered.filter((item) => {
    if (hidden.includes(item.id)) return false
    const key = item.kind === '제안' || item.kind === '결과' ? `proposal-${item.sourceId}` : item.id
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function BriefingRow({ noticeId, offerFollow, title, now }: { noticeId: string; offerFollow: boolean; title: string; now: string }) {
  const { notice } = useResidentNotice(noticeId)
  const mine = notice?.judgment.mySchedule
  const when = mine?.start ?? notice?.start ?? null
  return (
    <li>
      <Link to={offerFollow ? `/notices/${noticeId}` : `/notices/${noticeId}/chat`} className="briefing__row">
        <span className="briefing__when">{when ? dayTag(when, now) : ''}</span>
        <span className="briefing__title">{title}</span>
        {offerFollow ? (
          <span className="briefing__meta">처음 보는 소식</span>
        ) : (
          mine && (
            <span className="briefing__meta briefing__meta--mine">
              {DONG}동 {formatTime(mine.start)}–{formatTime(mine.end)}
            </span>
          )
        )}
      </Link>
    </li>
  )
}

function BriefingHero({ data }: { data: Dashboard }) {
  const items = data.briefing?.items ?? []
  if (items.length === 0) return null
  return (
    <section className="briefing" aria-labelledby="briefing-title">
      <p className="briefing__label">아침 브리핑</p>
      <h2 id="briefing-title" className="briefing__headline">
        오늘 우리 집 소식 {items.length}건
      </h2>
      <ul className="briefing__rows">
        {items.map((item) => (
          <BriefingRow
            key={item.noticeId}
            noticeId={item.noticeId}
            offerFollow={item.offerFollow}
            title={data.board.find((entry) => entry.noticeId === item.noticeId)?.title ?? item.message}
            now={data.asOf}
          />
        ))}
      </ul>
    </section>
  )
}

function AskBar() {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const question = text.trim()
    navigate(question ? `/assistant?q=${encodeURIComponent(question)}` : '/assistant')
  }
  return (
    <form className="ask-bar" onSubmit={submit}>
      <MessageCircle size={18} strokeWidth={1.8} aria-hidden="true" className="ask-bar__icon" />
      <label htmlFor="home-ask" className="visually-hidden">
        AI 비서에게 묻기
      </label>
      <input id="home-ask" className="ask-bar__input" value={text} onChange={(event) => setText(event.target.value)} placeholder="단지 생활, 궁금한 걸 물어보세요" />
      <button type="submit" className="send-button" aria-label="보내기">
        <ArrowUp size={20} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </form>
  )
}

type TodayItem = { key: string; title: string; meta: string; status: InfoStatus; icon: typeof CalendarDays; to: string | null }

function todayItems(data: Dashboard): TodayItem[] {
  const { today, asOf } = data
  return [
    ...today.ongoing.map((item) => ({
      key: `on-${item.noticeId}-${item.start}`,
      title: item.title,
      meta: item.end ? `${relativeDay(item.end, asOf)} ${formatTime(item.end)}까지` : '진행 중',
      status: '진행 중' as const,
      icon: MapPin,
      to: `/notices/${item.noticeId}`,
    })),
    ...today.parcels
      .filter((parcel) => !parcel.pickedUp)
      .map((parcel) => ({
        key: parcel.id,
        title: `경비실 보관 택배 ${parcel.count}건`,
        meta: `${relativeDay(parcel.storedAt, asOf)} ${formatTime(parcel.storedAt)} 도착`,
        status: '보관 중' as const,
        icon: Package,
        to: null,
      })),
    ...today.upcoming.map((item) => ({
      key: `up-${item.noticeId}-${item.start}`,
      title: item.title,
      meta: item.start ? `${DONG}동 ${relativeDay(item.start, asOf)} ${formatTime(item.start)}${item.end ? `–${formatTime(item.end)}` : ''}` : '예정',
      status: '예정' as const,
      icon: CalendarDays,
      to: `/notices/${item.noticeId}`,
    })),
  ]
}

function Today({ data }: { data: Dashboard }) {
  const items = todayItems(data)
  if (items.length === 0) return null
  return (
    <section className="section" aria-labelledby="today-title">
      <SectionHeader id="today-title">오늘 우리 집</SectionHeader>
      <ul className="info-list">
        {items.map(({ key, ...item }) => (
          <li key={key}>
            <InfoRow {...item} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Bills() {
  return (
    <section className="section" aria-labelledby="bills-title">
      <SectionHeader id="bills-title" aside={<span className="section-header__link">편집</span>}>
        최신정보
      </SectionHeader>
      <div className="card bills">
        <p className="card__meta">관리비</p>
        <dl className="bills__months">
          <div>
            <dt>10월</dt>
            <dd className="bills__past">230,500원</dd>
          </div>
          <div>
            <dt>11월</dt>
            <dd className="bills__now">210,500원</dd>
          </div>
        </dl>
        <p className="bills__change">▼ 20,000원 줄었어요</p>
      </div>
    </section>
  )
}

function Favorites() {
  return (
    <section className="section" aria-labelledby="favorites-title">
      <SectionHeader id="favorites-title">즐겨찾기</SectionHeader>
      <ul className="favorites">
        {FAVORITES.map(({ label, icon: Icon }) => (
          <li key={label} className="favorites__item">
            <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
    </section>
  )
}

function BoardRest({ data }: { data: Dashboard }) {
  const rest = data.board.filter((item) => item.delivery === '게시판')
  if (rest.length === 0) return null
  return (
    <section className="section" aria-labelledby="board-rest-title">
      <h2 id="board-rest-title" className="visually-hidden">
        게시판에만 있는 공지
      </h2>
      <ul className="card board-list">
        {rest.map((item) => (
          <li key={item.noticeId}>
            <Link to={`/notices/${item.noticeId}`} className="board-list__row">
              <span className="board-list__date">{formatSlashDate(item.publishedAt)}</span>
              <span className="board-list__title">{item.title}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="note">나머지 {rest.length}건은 알림 없이 게시판에만 있어요</p>
    </section>
  )
}

function DevicesNow() {
  const load = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data } = usePolling(load, 5000)
  if (!data) return null
  return (
    <section className="section" aria-labelledby="home-devices-title">
      <SectionHeader id="home-devices-title">우리 집 기기</SectionHeader>
      <DeviceOverview devices={data.items} />
    </section>
  )
}

export function ResidentHome() {
  const load = useCallback(() => api.dashboard(HOUSEHOLD), [])
  const { data, error, refresh } = usePolling(load)
  const { hidden, failed, dismiss } = useDismiss(refresh)

  const header = <HomeHeader date={data ? formatLongDate(data.asOf) : ''} household={householdLabel(HOUSEHOLD)} />
  if (!data) {
    return (
      <Shell header={header}>
        {error && (
          <p role="alert" className="error">
            서버에 연결하지 못했어요. 백엔드가 실행 중인지 확인하세요. ({error.message})
          </p>
        )}
      </Shell>
    )
  }

  const notifications = visibleNotifications(data, hidden)
  const briefing = data.briefing
  const showBriefingAlert = notifications.length > 0 && briefing !== null && briefing.items.length > 0 && !briefing.dismissed && !hidden.includes(briefing.id)
  const alerts = notifications.map((item) => ({ key: item.id, node: <HomeAlert item={item} data={data} onClose={() => dismiss([item.id])} /> }))
  if (showBriefingAlert) alerts.push({ key: briefing.id, node: <BriefingAlert data={data} onClose={() => dismiss([briefing.id])} /> })
  const hasPlace = notifications.some((item) => item.kind === '장소')
  const hasProposal = notifications.some((item) => item.kind === '제안' || item.kind === '결과')

  return (
    <Shell header={header}>
      {alerts.length > 0 ? (
        <>
          <AlertStack alerts={alerts} onClear={() => dismiss(alerts.map((alert) => alert.key))} />
          {failed && (
            <p role="alert" className="error">
              알림을 닫지 못했어요. 잠시 뒤 다시 눌러 주세요.
            </p>
          )}
          {hasPlace && <p className="note">출입 기록은 알림 판단에만 쓰고 저장하지 않아요</p>}
          {hasProposal && <DevicesNow />}
          <Today data={data} />
        </>
      ) : (
        <>
          <BriefingHero data={data} />
          <AskBar />
          <Today data={data} />
          <Bills />
          <Favorites />
          <BoardRest data={data} />
        </>
      )}
    </Shell>
  )
}
