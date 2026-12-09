import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client'
import type { Chat, NoticeAction, ResidentNotice } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { actionFeedback } from './labels'
import './resident.css'

const ACTION_LABEL: Partial<Record<NoticeAction, string>> = {
  신청: '바로 신청',
  '관심 없음': '관심 없음',
  '계속 받기': '이런 소식 계속 받기',
}

function ScheduleLine({ notice }: { notice: ResidentNotice }) {
  const schedules = notice.judgment.mySchedules
  if (schedules.length === 0) return null
  return (
    <ul className="detail__schedules">
      {schedules.map((item) => (
        <li key={item.start}>
          {formatDate(item.start)} {formatTime(item.start)}–{formatTime(item.end)}
        </li>
      ))}
    </ul>
  )
}

function Original({ notice }: { notice: ResidentNotice }) {
  return (
    <section className="block" aria-labelledby="original-title">
      <h2 id="original-title" className="block__title">
        공지 원문 <span className="block__meta">{notice.source}</span>
      </h2>
      {notice.originalUrl && notice.source === '사진' && (
        <img className="detail__image" src={api.noticeOriginalUrl(notice.id)} alt={`${notice.title} 공고 사진`} />
      )}
      {notice.originalUrl && notice.source === 'PDF' && (
        <a className="detail__file" href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer">
          PDF 원본 열기
        </a>
      )}
      <p className="detail__original">{notice.original}</p>
    </section>
  )
}

function Reasons({ notice }: { notice: ResidentNotice }) {
  const { judgment } = notice
  return (
    <details className="block detail__reasons">
      <summary className="block__title">왜 이 알림이 왔나요?</summary>
      <ol className="steps">
        {judgment.steps.map((step) => (
          <li key={step.step} className="steps__item">
            <span className="steps__name">{step.name}</span>
            <span className="steps__result">{step.result}</span>
          </li>
        ))}
      </ol>
      {judgment.score !== null && <p className="detail__score">알림 점수 {judgment.score.toFixed(1)} · {judgment.delivery}</p>}
    </details>
  )
}

function ChatBox({ noticeId }: { noticeId: string }) {
  const [chats, setChats] = useState<Chat[]>([])
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    api.chats(HOUSEHOLD, noticeId).then(
      (result) => setChats([...result.items].reverse()),
      () => setChats([]),
    )
  }, [noticeId])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const text = question.trim()
    if (!text) return
    setQuestion('')
    setAsking(text)
    setFailure(null)
    try {
      const chat = await api.ask(HOUSEHOLD, text, noticeId)
      setChats((items) => [...items, chat])
    } catch (reason) {
      setQuestion(text)
      setFailure(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setAsking(null)
    }
  }

  return (
    <section className="block" aria-labelledby="chat-title">
      <h2 id="chat-title" className="block__title">
        이 공지에 대해 물어보기
      </h2>
      <ol className="chat" aria-live="polite">
        {chats.map((chat) => (
          <li key={chat.id} className="chat__pair">
            <p className="chat__question">{chat.question}</p>
            <div className="chat__answer">
              <p>{chat.answer}</p>
              {chat.grounds.map((ground) => (
                <p key={`${ground.kind}-${ground.id}`} className="chat__ground">
                  근거 · {ground.kind === '공지' ? '이 공지' : `관리사무소 답변 ${ground.answeredOn ?? ''}`.trim()}: {ground.excerpt}
                </p>
              ))}
              {chat.inquiryId && <p className="chat__ground">관리사무소에서 답변하면 알려 드릴게요.</p>}
            </div>
          </li>
        ))}
        {asking && (
          <li className="chat__pair">
            <p className="chat__question">{asking}</p>
            <p className="chat__answer chat__answer--pending">답변을 찾고 있어요</p>
          </li>
        )}
      </ol>
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
      <form className="chat__form" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="chat-input">
          질문
        </label>
        <input
          id="chat-input"
          className="chat__input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="예: 그 시간에 집에 없어요"
          disabled={asking !== null}
        />
        <button type="submit" className="button button--primary" disabled={asking !== null || !question.trim()}>
          보내기
        </button>
      </form>
    </section>
  )
}

export function NoticeDetail() {
  const { noticeId = '' } = useParams()
  const [notice, setNotice] = useState<ResidentNotice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Partial<Record<NoticeAction, string>>>({})
  const [busy, setBusy] = useState(false)
  const viewed = useRef<string | null>(null)

  const load = useCallback(() => {
    api.residentNotice(HOUSEHOLD, noticeId).then(
      (next) => {
        setNotice(next)
        setError(null)
      },
      (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)),
    )
  }, [noticeId])

  useEffect(() => {
    load()
    if (viewed.current === noticeId) return
    viewed.current = noticeId
    api.noticeAction(HOUSEHOLD, noticeId, '열람').then(announceChange, () => undefined)
  }, [load, noticeId])

  const act = async (action: NoticeAction) => {
    setBusy(true)
    try {
      const result = await api.noticeAction(HOUSEHOLD, noticeId, action)
      setDone((current) => ({ ...current, [action]: actionFeedback(result) }))
      announceChange()
    } catch (reason) {
      setDone((current) => ({ ...current, [action]: reason instanceof Error ? reason.message : String(reason) }))
    } finally {
      setBusy(false)
    }
  }

  const buttons = notice?.actions.filter((action) => ACTION_LABEL[action]) ?? []
  const feedback = Object.values(done)

  return (
    <div className="phone">
      <header className="topbar">
        <Link to="/" className="back">
          알림으로
        </Link>
      </header>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {notice && (
        <main className="feed">
          <section className="block detail__head">
            <p className="detail__type">{notice.type}</p>
            <h1 className="detail__title">{notice.title}</h1>
            <p className="detail__line">{notice.judgment.message}</p>
            <ScheduleLine notice={notice} />
            {buttons.length > 0 && (
              <div className="proposal__buttons">
                {buttons.map((action, index) => (
                  <button
                    key={action}
                    type="button"
                    className={index === 0 ? 'button button--primary' : 'button'}
                    disabled={busy || done[action] !== undefined}
                    onClick={() => act(action)}
                  >
                    {ACTION_LABEL[action]}
                  </button>
                ))}
              </div>
            )}
            {feedback.map((text) => (
              <p key={text} className="detail__done" role="status">
                {text}
              </p>
            ))}
          </section>
          <Reasons notice={notice} />
          <ChatBox noticeId={notice.id} />
          <Original notice={notice} />
        </main>
      )}
    </div>
  )
}
