import { useCallback, useState } from 'react'
import { Bell, Building2, User, type LucideIcon } from 'lucide-react'
import { api } from '../api/client'
import { usePolling } from '../lib/usePolling'
import { DeliveryStatus } from './DeliveryStatus'
import { Inquiries } from './Inquiries'
import { NoticeComposer } from './NoticeComposer'
import { NoticeReview } from './NoticeReview'
import './admin.css'

type Page = 'compose' | 'status' | 'inquiries'

const PAGES: { id: Page; label: string; icon: LucideIcon; title: string; description: string }[] = [
  { id: 'compose', label: '공지 등록', icon: Bell, title: '공지 등록', description: '인사말과 마무리는 템플릿으로 채워지고, AI가 내용을 읽어 세대별 전달을 정리해요' },
  { id: 'status', label: '전달 현황', icon: Building2, title: '전달 현황', description: '공지마다 어느 세대에 어떻게 전달됐는지 확인해요' },
  { id: 'inquiries', label: '입주민 문의', icon: User, title: '입주민 문의', description: '공지에 있는 질문은 AI 비서가 답하고, 근거가 없는 문의만 묶어서 전달해요' },
]

function initialPage(params: URLSearchParams): Page {
  const tab = params.get('tab')
  if (tab === 'inquiries' || tab === 'status') return tab
  return 'compose'
}

export function AdminPage() {
  const [page, setPage] = useState<Page>(() => initialPage(new URLSearchParams(window.location.search)))
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get('notice'))
  const loadNotices = useCallback(() => api.listNotices(), [])
  const loadWaiting = useCallback(() => api.inquiries('답변 대기'), [])
  const notices = usePolling(loadNotices)
  const waiting = usePolling(loadWaiting)
  const waitingCount = waiting.data?.items.length ?? 0
  const current = PAGES.find((item) => item.id === page)!

  return (
    <div className="admin">
      <aside className="admin__side">
        <div className="admin__logo">
          <p className="admin__brand">HOS</p>
          <p className="admin__office">힐스테이트 ○○ 관리사무소</p>
        </div>
        <nav aria-label="관리 화면">
          <ul className="admin__nav">
            {PAGES.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <button type="button" className="admin__nav-item" aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>
                  <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                  {label}
                  {id === 'inquiries' && waitingCount > 0 && <span className="admin__badge">{waitingCount}</span>}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <main className="admin__main">
        <header className="admin__header">
          <h1 className="admin__title">{current.title}</h1>
          <p className="admin__description">{current.description}</p>
        </header>
        {notices.error && <p className="admin__error">{notices.error.message}</p>}

        {page === 'compose' && (
          <div className="admin__columns">
            <NoticeComposer
              onRegistered={(id) => {
                setSelected(id)
                notices.refresh()
              }}
            />
            <NoticeReview key={selected ?? 'none'} noticeId={selected} onChanged={notices.refresh} />
          </div>
        )}
        {page === 'status' && (
          <DeliveryStatus
            notices={notices.data?.items ?? []}
            onReview={(id) => {
              setSelected(id)
              setPage('compose')
            }}
          />
        )}
        {page === 'inquiries' && <Inquiries onChanged={waiting.refresh} />}
      </main>
    </div>
  )
}
