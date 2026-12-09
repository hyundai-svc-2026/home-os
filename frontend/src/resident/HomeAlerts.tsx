import { useState, type ReactNode } from 'react'
import { Bell, Building2, CalendarDays, ChevronDown, MapPin, Package } from 'lucide-react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { Dashboard, ResidentNotification } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { entranceOf, placeLabel } from '../demo/seed'
import { announceChange } from '../lib/refreshChannel'
import { AlertCard } from './AlertCard'
import { splitPlaceMessage } from './alertText'
import { actionFeedback } from './labels'
import { ProposalCard } from './ProposalCard'
import { useResidentNotice } from './useResidentNotice'

const STACK_FROM = 3

type Close = () => void

function NoticeAlert({ item, onClose }: { item: ResidentNotification; onClose: Close }) {
  const { notice } = useResidentNotice(item.sourceId)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const apply = async () => {
    setBusy(true)
    try {
      setFeedback(actionFeedback(await api.noticeAction(HOUSEHOLD, item.sourceId, '신청')))
      announceChange()
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const canApply = notice?.actions.includes('신청') ?? false
  const [title, ...rest] = item.message.split(' · ')
  return (
    <AlertCard tone="time" icon={Bell} label="바로 알려드려요" title={title} onClose={onClose}>
      {rest.length > 0 && <p className="alert__sub">{rest.join(' · ')}</p>}
      {feedback ? (
        <p className="alert__sub alert__sub--done" role="status">
          {feedback}
        </p>
      ) : (
        <div className="button-row">
          <Link to={`/notices/${item.sourceId}`} className="button button--secondary">
            왜 이 알림이 왔나요?
          </Link>
          {canApply ? (
            <button type="button" className="button button--primary" disabled={busy} onClick={apply}>
              바로 신청
            </button>
          ) : (
            <Link to={`/notices/${item.sourceId}/chat`} className="button button--primary">
              물어보기
            </Link>
          )}
        </div>
      )}
    </AlertCard>
  )
}

function PlaceNoticeAlert({ item, onClose }: { item: ResidentNotification; onClose: Close }) {
  const { notice } = useResidentNotice(item.sourceIds?.[0] ?? item.sourceId)
  const place = notice ? placeLabel(notice.place) : null
  const { title, sub } = splitPlaceMessage(item.message)
  const alternative = notice?.alternative && !item.message.includes(notice.alternative) ? notice.alternative : null
  const detail = sub ?? alternative
  return (
    <AlertCard tone="place" icon={MapPin} label={place ? `${place}에서 알려드려요` : '지금 이 자리에서 알려드려요'} title={title} onClose={onClose}>
      {detail && <p className="alert__sub">{detail}</p>}
    </AlertCard>
  )
}

function isParcel(item: ResidentNotification, data: Dashboard) {
  const ids = item.sourceIds ?? [item.sourceId]
  return ids.some((id) => data.today.parcels.some((parcel) => parcel.id === id))
}

function PlaceAlert({ item, data, onClose }: { item: ResidentNotification; data: Dashboard; onClose: Close }) {
  if (!isParcel(item, data)) return <PlaceNoticeAlert item={item} onClose={onClose} />
  const entrance = entranceOf(HOUSEHOLD.split('-')[0])?.label
  const { title, sub } = splitPlaceMessage(item.message)
  return (
    <AlertCard tone="place" icon={Package} label={entrance ? `${entrance}에서 알려드려요` : '지금 이 자리에서 알려드려요'} title={title} onClose={onClose}>
      <p className="alert__sub">{sub ?? '경비실에 보관 중이에요'}</p>
    </AlertCard>
  )
}

function InstantAlert({ item, data, onClose }: { item: ResidentNotification; data: Dashboard; onClose: Close }) {
  if (data.board.some((entry) => entry.noticeId === item.sourceId)) return <NoticeAlert item={item} onClose={onClose} />
  if (isParcel(item, data)) return <PlaceAlert item={item} data={data} onClose={onClose} />
  return (
    <AlertCard tone="info" icon={Building2} label="관리사무소 답변" title={item.message} onClose={onClose}>
      <Link to="/assistant" className="alert__link">
        AI 비서에서 보기
      </Link>
    </AlertCard>
  )
}

export function BriefingAlert({ data, onClose }: { data: Dashboard; onClose: Close }) {
  const items = data.briefing?.items ?? []
  const first = items[0]
  const title = items.length === 1 ? first.message : `오늘 우리 집 소식 ${items.length}건`
  return (
    <AlertCard
      tone="info"
      icon={CalendarDays}
      label="아침 브리핑"
      title={items.length === 1 ? <Link to={`/notices/${first.noticeId}/chat`}>{title}</Link> : title}
      onClose={onClose}
    />
  )
}

export function HomeAlert({ item, data, onClose }: { item: ResidentNotification; data: Dashboard; onClose: Close }) {
  if (item.kind === '제안' || item.kind === '결과') return <ProposalCard proposalId={item.sourceId} onClose={onClose} />
  if (item.kind === '장소') return <PlaceAlert item={item} data={data} onClose={onClose} />
  return <InstantAlert item={item} data={data} onClose={onClose} />
}

type StackProps = { alerts: { key: string; node: ReactNode }[]; onClear: () => void }

export function AlertStack({ alerts, onClear }: StackProps) {
  const [open, setOpen] = useState(false)
  if (alerts.length < STACK_FROM) {
    return <div className="alert-list">{alerts.map((alert) => <div key={alert.key}>{alert.node}</div>)}</div>
  }
  if (!open) {
    return (
      <div className="alert-stack">
        <div className="alert-stack__deck">
          {alerts[0].node}
          <span className="alert-stack__behind alert-stack__behind--near" aria-hidden="true" />
          <span className="alert-stack__behind alert-stack__behind--far" aria-hidden="true" />
        </div>
        <button type="button" className="text-button alert-stack__expand" aria-expanded={false} onClick={() => setOpen(true)}>
          알림 {alerts.length}개 펼쳐 보기 <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    )
  }
  return (
    <section aria-labelledby="alerts-title">
      <div className="section-header">
        <h2 id="alerts-title" className="section-header__title">
          알림 {alerts.length}개
        </h2>
        <div className="section-header__actions">
          <button type="button" className="text-button" onClick={onClear}>
            모두 지우기
          </button>
          <button type="button" className="text-button text-button--blue" aria-expanded={true} onClick={() => setOpen(false)}>
            접기
          </button>
        </div>
      </div>
      <div className="alert-list">{alerts.map((alert) => <div key={alert.key}>{alert.node}</div>)}</div>
    </section>
  )
}
