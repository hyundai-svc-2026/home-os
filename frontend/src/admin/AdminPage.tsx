import { useCallback, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Inquiry, NoticeSource } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { NoticeEditor } from './NoticeEditor'
import './admin.css'

const SOURCES: NoticeSource[] = ['글', '사진', 'PDF']
const ACCEPT: Record<NoticeSource, string> = { 글: '', 사진: 'image/jpeg,image/png', PDF: 'application/pdf' }

function NoticeComposer({ onRegistered }: { onRegistered: (id: string) => void }) {
  const [source, setSource] = useState<NoticeSource>('사진')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const content = source === '글' ? text.trim() : file
    if (!content) return
    setBusy(true)
    setError(null)
    try {
      const notice = await api.registerNotice(source, content)
      setText('')
      setFile(null)
      form.reset()
      onRegistered(notice.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <h2>새 공지</h2>
      <fieldset className="composer__sources">
        <legend>올리는 방법</legend>
        {SOURCES.map((item) => (
          <label key={item}>
            <input type="radio" name="source" value={item} checked={source === item} onChange={() => setSource(item)} />
            {item}
          </label>
        ))}
      </fieldset>
      {source === '글' ? (
        <label className="field field--wide">
          <span>공지 내용</span>
          <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} required />
        </label>
      ) : (
        <label className="field field--wide">
          <span>{source === '사진' ? '공고 사진 (JPEG·PNG)' : '공고 PDF'}</span>
          <input type="file" accept={ACCEPT[source]} onChange={(event) => setFile(event.target.files?.[0] ?? null)} required />
        </label>
      )}
      <button type="submit" className="button button--primary" disabled={busy}>
        {busy ? 'AI가 정리하는 중' : 'AI로 정리하기'}
      </button>
      {error && (
        <p role="alert" className="admin__error">
          {error}
        </p>
      )}
    </form>
  )
}

function InquiryItem({ inquiry, onAnswered }: { inquiry: Inquiry; onAnswered: () => void }) {
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!answer.trim()) return
    setBusy(true)
    setError(null)
    try {
      await api.answerInquiry(inquiry.id, answer.trim())
      onAnswered()
      announceChange()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="inquiry">
      <div className="inquiry__head">
        <p className="inquiry__question">{inquiry.question}</p>
        <p className="inquiry__count">{inquiry.count}세대 문의</p>
      </div>
      <p className="admin__hint">{inquiry.households.join(', ')}</p>
      {inquiry.state === '답변 완료' ? (
        <p className="inquiry__answer">
          {inquiry.answer}
          {inquiry.answeredAt && <span className="admin__hint"> · {formatDate(inquiry.answeredAt)} {formatTime(inquiry.answeredAt)}</span>}
        </p>
      ) : (
        <form className="inquiry__form" onSubmit={submit}>
          <label className="field field--wide">
            <span>답변</span>
            <input value={answer} onChange={(event) => setAnswer(event.target.value)} required />
          </label>
          <button type="submit" className="button button--primary" disabled={busy}>
            답변 보내기
          </button>
          {error && (
            <p role="alert" className="admin__error">
              {error}
            </p>
          )}
        </form>
      )}
    </li>
  )
}

export function AdminPage() {
  const [tab, setTab] = useState<'notices' | 'inquiries'>(() =>
    new URLSearchParams(window.location.search).get('tab') === 'inquiries' ? 'inquiries' : 'notices',
  )
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get('notice'))
  const loadNotices = useCallback(() => api.listNotices(), [])
  const loadInquiries = useCallback(() => api.inquiries(), [])
  const notices = usePolling(loadNotices)
  const inquiries = usePolling(loadInquiries)
  const waiting = inquiries.data?.items.filter((item) => item.state === '답변 대기').length ?? 0

  return (
    <div className="admin">
      <header className="admin__header">
        <h1>관리사무소</h1>
        <nav className="admin__tabs" aria-label="관리 화면">
          <button type="button" aria-pressed={tab === 'notices'} onClick={() => setTab('notices')}>
            공지
          </button>
          <button type="button" aria-pressed={tab === 'inquiries'} onClick={() => setTab('inquiries')}>
            입주민 문의{waiting > 0 ? ` ${waiting}` : ''}
          </button>
        </nav>
      </header>

      {tab === 'notices' ? (
        <div className="admin__notices">
          <aside className="admin__side">
            <NoticeComposer
              onRegistered={(id) => {
                setSelected(id)
                notices.refresh()
              }}
            />
            <section>
              <h2>공지 목록</h2>
              {notices.error && <p className="admin__error">{notices.error.message}</p>}
              <ul className="notice-list">
                {notices.data?.items.map((notice) => (
                  <li key={notice.id}>
                    <button type="button" aria-current={selected === notice.id} onClick={() => setSelected(notice.id)}>
                      <span className="notice-list__title">{notice.title}</span>
                      <span className="admin__hint">
                        {notice.id} · {notice.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {notices.data?.items.length === 0 && <p className="admin__hint">아직 등록한 공지가 없습니다.</p>}
            </section>
          </aside>
          <main className="admin__main">
            {selected ? (
              <NoticeEditor key={selected} noticeId={selected} onChanged={notices.refresh} />
            ) : (
              <p className="admin__hint">공지를 올리거나 목록에서 고르면 AI 정리 결과를 확인하고 전달할 수 있습니다.</p>
            )}
          </main>
        </div>
      ) : (
        <main className="admin__inquiries">
          {inquiries.data?.items.length === 0 && <p className="admin__hint">아직 들어온 문의가 없습니다.</p>}
          <ul>
            {inquiries.data?.items.map((inquiry) => (
              <InquiryItem key={inquiry.id} inquiry={inquiry} onAnswered={inquiries.refresh} />
            ))}
          </ul>
        </main>
      )}
    </div>
  )
}
