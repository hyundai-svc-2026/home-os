import { useCallback, useState, type DragEvent, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Inquiry } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { sourceOf } from './draft'
import { NoticeEditor } from './NoticeEditor'
import './admin.css'

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function NoticeComposer({ onRegistered }: { onRegistered: (id: string) => void }) {
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pick = (next: File | undefined) => {
    setError(null)
    if (next && !sourceOf(next)) {
      setFile(null)
      setError('JPEG·PNG 사진이나 PDF만 올릴 수 있어요.')
      return
    }
    setFile(next ?? null)
  }

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    pick(event.dataTransfer.files[0])
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const source = file ? sourceOf(file) : '글'
    const content = file ?? text.trim()
    if (!content || !source) return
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
    <form className="step composer" onSubmit={submit} aria-labelledby="step-1">
      <h2 id="step-1" className="step__title">
        <span className="step__number">1</span> 공지 올리기
      </h2>
      <label
        className={`dropzone${dragging ? ' dropzone--over' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <span className="dropzone__title">{file ? file.name : '공고 사진이나 PDF를 끌어다 놓으세요'}</span>
        <span className="admin__hint">{file ? `${sourceOf(file)} · 올릴 준비 완료` : '하던 대로 올리면 AI가 읽어요'}</span>
        <span className="button">파일 선택</span>
        <input
          className="visually-hidden"
          type="file"
          accept="image/jpeg,image/png,application/pdf"
          aria-label="공고 파일"
          onChange={(event) => pick(event.target.files?.[0])}
        />
      </label>
      <p className="composer__or">또는</p>
      <textarea
        aria-label="공지 글"
        rows={4}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="공지 내용을 글로 입력"
        disabled={file !== null}
      />
      <button type="submit" className="button button--primary" disabled={busy || (!file && !text.trim())}>
        {busy ? 'AI가 읽는 중' : 'AI로 정리하기'}
      </button>
      {error && (
        <p role="alert" className="admin__error">
          {error}
        </p>
      )}
    </form>
  )
}

function inquiryWho(inquiry: Inquiry) {
  const first = householdLabel(inquiry.households[0])
  return inquiry.count > 1 ? `${first} 외 ${inquiry.count - 1}세대 · 같은 문의 ${inquiry.count}건` : first
}

function AnswerForm({ inquiry, onAnswered }: { inquiry: Inquiry; onAnswered: () => void }) {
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
      setAnswer('')
      onAnswered()
      announceChange()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="answer" onSubmit={submit}>
      <p className="inquiry__question">{inquiry.question}</p>
      <p className="admin__hint">
        문의한 세대 {inquiry.count}곳 · {inquiry.households.map(householdLabel).join(', ')}
      </p>
      <label className="field field--wide">
        <span>답변</span>
        <textarea rows={4} value={answer} onChange={(event) => setAnswer(event.target.value)} required />
      </label>
      <button type="submit" className="button button--primary" disabled={busy || !answer.trim()}>
        답변 등록
      </button>
      <p className="admin__hint">등록하면 문의한 {inquiry.count}세대에 바로 알림이 가고, 이후 같은 질문에는 AI가 이 답변으로 응답해요.</p>
      {error && (
        <p role="alert" className="admin__error">
          {error}
        </p>
      )}
    </form>
  )
}

function Inquiries({ onChanged }: { onChanged: () => void }) {
  const load = useCallback(() => api.inquiries(), [])
  const { data, error, refresh } = usePolling(load)
  const [selected, setSelected] = useState<string | null>(null)
  const waiting = data?.items.filter((item) => item.state === '답변 대기') ?? []
  const answered = data?.items.filter((item) => item.state === '답변 완료') ?? []
  const current = waiting.find((item) => item.id === selected) ?? waiting[0]

  return (
    <div className="admin__columns">
      <section className="step" aria-labelledby="inquiry-step-1">
        <h2 id="inquiry-step-1" className="step__title">
          <span className="step__number">1</span> 답변 대기
        </h2>
        {error && <p className="admin__error">{error.message}</p>}
        {waiting.length === 0 ? (
          <p className="admin__hint">답변을 기다리는 문의가 없습니다.</p>
        ) : (
          <ul className="pick-list">
            {waiting.map((inquiry) => (
              <li key={inquiry.id}>
                <button type="button" aria-current={current?.id === inquiry.id} onClick={() => setSelected(inquiry.id)}>
                  <span className="pick-list__title">{inquiry.question}</span>
                  <span className="admin__hint">{inquiryWho(inquiry)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="admin__hint">AI가 같은 내용의 문의를 하나로 묶어요. 답변할 근거가 없는 문의만 이곳으로 와요.</p>
      </section>

      <div className="admin__stack">
        <section className="step" aria-labelledby="inquiry-step-2">
          <h2 id="inquiry-step-2" className="step__title">
            <span className="step__number">2</span> 답변 등록
          </h2>
          {current ? (
            <AnswerForm
              key={current.id}
              inquiry={current}
              onAnswered={() => {
                refresh()
                onChanged()
              }}
            />
          ) : (
            <p className="admin__hint">답변할 문의가 없습니다.</p>
          )}
        </section>

        <section className="step" aria-labelledby="inquiry-step-3">
          <h2 id="inquiry-step-3" className="step__title">
            <span className="step__number">3</span> 답변한 문의
          </h2>
          {answered.length === 0 ? (
            <p className="admin__hint">아직 답변한 문의가 없습니다.</p>
          ) : (
            <ul className="answered">
              {answered.map((inquiry) => (
                <li key={inquiry.id}>
                  <p className="inquiry__question">{inquiry.question}</p>
                  <p>{inquiry.answer}</p>
                  {inquiry.answeredAt && (
                    <p className="admin__hint">
                      {formatDate(inquiry.answeredAt)} {formatTime(inquiry.answeredAt)} · {inquiry.count}세대에 알림 · 이후 같은 질문은 AI가 이 답변으로 응답
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

export function AdminPage() {
  const [tab, setTab] = useState<'notices' | 'inquiries'>(() =>
    new URLSearchParams(window.location.search).get('tab') === 'inquiries' ? 'inquiries' : 'notices',
  )
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get('notice'))
  const loadNotices = useCallback(() => api.listNotices(), [])
  const loadWaiting = useCallback(() => api.inquiries('답변 대기'), [])
  const notices = usePolling(loadNotices)
  const waiting = usePolling(loadWaiting)
  const waitingCount = waiting.data?.items.length ?? 0

  return (
    <div className="admin">
      <header className="admin__header">
        <h1>관리사무소 · {tab === 'notices' ? '공지' : '입주민 문의'}</h1>
        <nav className="admin__tabs" aria-label="관리 화면">
          <button type="button" aria-pressed={tab === 'notices'} onClick={() => setTab('notices')}>
            공지
          </button>
          <button type="button" aria-pressed={tab === 'inquiries'} onClick={() => setTab('inquiries')}>
            입주민 문의{waitingCount > 0 ? ` ${waitingCount}` : ''}
          </button>
        </nav>
      </header>

      {tab === 'notices' ? (
        <div className="admin__columns">
          <aside className="admin__stack">
            <NoticeComposer
              onRegistered={(id) => {
                setSelected(id)
                notices.refresh()
              }}
            />
            <section className="step" aria-labelledby="notice-list-title">
              <h2 id="notice-list-title" className="step__title">
                올린 공지
              </h2>
              {notices.error && <p className="admin__error">{notices.error.message}</p>}
              <ul className="pick-list">
                {notices.data?.items.map((notice) => (
                  <li key={notice.id}>
                    <button type="button" aria-current={selected === notice.id} onClick={() => setSelected(notice.id)}>
                      <span className="pick-list__title">{notice.title}</span>
                      <span className="admin__hint">
                        {notice.source} · {notice.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {notices.data?.items.length === 0 && <p className="admin__hint">아직 올린 공지가 없습니다.</p>}
            </section>
          </aside>
          <main>
            {selected ? (
              <NoticeEditor key={selected} noticeId={selected} onChanged={notices.refresh} />
            ) : (
              <p className="admin__hint">공지를 올리거나 목록에서 고르면 AI가 정리한 내용을 확인하고 전달할 수 있습니다.</p>
            )}
          </main>
        </div>
      ) : (
        <Inquiries onChanged={waiting.refresh} />
      )}
    </div>
  )
}
