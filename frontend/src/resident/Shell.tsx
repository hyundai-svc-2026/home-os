import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import './resident.css'

const TABS = [
  { to: '/', label: '알림' },
  { to: '/devices', label: '우리 집 기기' },
  { to: '/interests', label: '내 관심 정보' },
]

type ShellProps = {
  title: string
  subtitle?: ReactNode
  aside?: ReactNode
  back?: string
  children: ReactNode
}

export function Shell({ title, subtitle, aside, back, children }: ShellProps) {
  return (
    <div className={`phone${back ? '' : ' phone--tabs'}`}>
      <header className="topbar">
        {back && (
          <Link to={back} className="topbar__back" aria-label="뒤로">
            ←
          </Link>
        )}
        <div className="topbar__text">
          <h1 className="topbar__title">{title}</h1>
          {subtitle && <p className="topbar__subtitle">{subtitle}</p>}
        </div>
        {aside}
      </header>
      <main className="feed">{children}</main>
      {!back && (
        <nav className="tabbar" aria-label="입주민 화면">
          {TABS.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end className="tabbar__item">
              {tab.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  )
}

export function SectionTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="section-title">
      {children}
    </h2>
  )
}
