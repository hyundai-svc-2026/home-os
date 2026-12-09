import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router'

export type InfoStatus = '진행 중' | '보관 중' | '예정' | '완료' | '조치 필요'

const STATUS_CLASS: Record<InfoStatus, string> = {
  '진행 중': 'status--progress',
  '보관 중': 'status--stored',
  예정: 'status--planned',
  완료: 'status--planned',
  '조치 필요': 'status--action',
}

type InfoRowProps = { title: string; meta: string; status: InfoStatus; icon: LucideIcon; to: string | null }

export function InfoRow({ title, meta, status, icon: Icon, to }: InfoRowProps) {
  const body = (
    <>
      <span className="icon-tile">
        <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className="info-row__text">
        <span className="info-row__title">{title}</span>
        <span className="info-row__meta">{meta}</span>
      </span>
      <span className={`status ${STATUS_CLASS[status]}`}>{status}</span>
    </>
  )
  return to ? (
    <Link to={to} className="info-row">
      {body}
    </Link>
  ) : (
    <div className="info-row">{body}</div>
  )
}
