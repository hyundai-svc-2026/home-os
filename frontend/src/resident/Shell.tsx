import type { ReactNode } from 'react'
import { ChevronLeft, CloudSun, House, Menu, MessageCircle, User } from 'lucide-react'
import { Link, NavLink } from 'react-router'
import logo from './assets/h-logo.svg'
import './resident.css'

const TABS = [
  { to: '/devices', label: '우리집', icon: House },
  { to: '/before', label: '단지생활', icon: MessageCircle },
  { to: '/interests', label: '마이', icon: User },
]

function TabBar() {
  return (
    <nav className="tabbar" aria-label="마이 힐스">
      <NavLink to="/" end className="tabbar__item">
        <img src={logo} alt="" width={11} height={16} className="tabbar__logo" />
        HILLSTATE
      </NavLink>
      {TABS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className="tabbar__item">
          <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
      <span className="tabbar__item" aria-disabled="true">
        <Menu size={22} strokeWidth={1.8} aria-hidden="true" />
        전체메뉴
      </span>
    </nav>
  )
}

function AssistantButton() {
  return (
    <Link to="/assistant" className="fab" aria-label="AI 비서">
      <MessageCircle size={26} strokeWidth={1.8} aria-hidden="true" />
    </Link>
  )
}

export function HomeHeader({ date, household }: { date: string; household: string }) {
  return (
    <header className="home-header">
      <div>
        <h1 className="home-header__date">{date}</h1>
        <p className="home-header__household">{household}</p>
      </div>
      <p className="weather">
        <CloudSun size={20} strokeWidth={1.8} aria-hidden="true" />
        <span>
          <span className="visually-hidden">기온 </span>2°
        </span>
      </p>
    </header>
  )
}

type ShellProps = {
  title?: string
  subtitle?: ReactNode
  header?: ReactNode
  back?: string
  children: ReactNode
}

export function Shell({ title, subtitle, header, back, children }: ShellProps) {
  return (
    <div className={`phone${back ? ' phone--back' : ''}`}>
      {back ? (
        <header className="back-header">
          <Link to={back} className="back-header__button" aria-label="뒤로">
            <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
          </Link>
          <h1 className="back-header__title">{title}</h1>
        </header>
      ) : (
        (header ?? (
          <header className="page-header">
            <h1 className="page-header__title">{title}</h1>
            {subtitle && <p className="page-header__subtitle">{subtitle}</p>}
          </header>
        ))
      )}
      <main className="feed">{children}</main>
      {!back && (
        <>
          <AssistantButton />
          <TabBar />
        </>
      )}
    </div>
  )
}

export function SectionHeader({ id, children, aside }: { id?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-header">
      <h2 id={id} className="section-header__title">
        {children}
      </h2>
      {aside}
    </div>
  )
}
