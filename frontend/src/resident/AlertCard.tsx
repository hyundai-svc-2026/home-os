import type { ReactNode } from 'react'
import { Check, X, type LucideIcon } from 'lucide-react'

export type AlertTone = 'proposal' | 'done' | 'time' | 'place' | 'info'

type AlertCardProps = {
  tone: AlertTone
  icon: LucideIcon
  label: string
  title: ReactNode
  onClose?: () => void
  children?: ReactNode
}

export function AlertCard({ tone, icon: Icon, label, title, onClose, children }: AlertCardProps) {
  return (
    <article className={`alert alert--${tone}`}>
      <div className="alert__top">
        <span className="icon-tile icon-tile--small">
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <p className="alert__label">{label}</p>
        {onClose && (
          <button type="button" className="alert__close" aria-label="알림 닫기" onClick={onClose}>
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="alert__title">{title}</div>
      {children}
    </article>
  )
}

export function CheckedLines({ label, lines }: { label: string; lines: string[] }) {
  if (lines.length === 0) return null
  return (
    <ul className="alert__checks" aria-label={label}>
      {lines.map((line) => (
        <li key={line}>
          <Check size={16} strokeWidth={1.8} aria-hidden="true" />
          {line}
        </li>
      ))}
    </ul>
  )
}
