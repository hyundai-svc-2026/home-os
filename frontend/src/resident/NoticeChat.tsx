import { useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import { api } from '../api/client'
import type { Chat, ChatGround, ResidentNotice } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatDate, formatMonthDay, formatTime } from '../lib/format'
import { chatSuggestions, withoutTitle } from './labels'
import { Shell } from './Shell'
import { useResidentNotice } from './useResidentNotice'

function groundLabel(ground: ChatGround, notice: ResidentNotice | null): string {
  if (ground.kind === '관리사무소 답변') return `관리사무소 답변${ground.answeredOn ? ` ${formatMonthDay(ground.answeredOn)}` : ''}`
  return ground.id === notice?.id ? notice.title : ground.id
}

function scheduleLine(notice: ResidentNotice): string | null {
  const mine = notice.judgment.mySchedule
  if (!mine) return null
  return `우리 집은 ${formatDate(mine.start)} ${formatTime(mine.start)}–${formatTime(mine.end)}`
}

export function NoticeChat() {
  const { noticeId = '' } = useParams()
  const { notice, error } = useResidentNotice(noticeId)
  const [chats, setChats] = useState<Chat[]>([])
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    api.chats(HOUSEHOLD, noticeId).then(
      (result) => {
        if (active) setChats([...result.items].reverse())
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [noticeId])

  const ask = async (text: string) => {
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

  const remaining = notice ? chatSuggestions(notice).filter((text) => !chats.some((chat) => chat.question === text) && text !== asking) : []

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = question.trim()
    if (text) ask(text)
  }

  return (
    <Shell title={notice?.title ?? '공지 대화'} subtitle={notice ? [notice.judgment.category, scheduleLine(notice)].filter(Boolean).join(' · ') : undefined} back={`/notices/${noticeId}`}>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <ol className="chat" aria-live="polite">
        {notice && (
          <li className="chat__bubble chat__bubble--answer">
            <p>{withoutTitle(notice.judgment.message, notice.title)}. 궁금한 점이 있으신가요?</p>
          </li>
        )}
        {chats.map((chat) => (
          <li key={chat.id} className="chat__pair">
            <p className="chat__bubble chat__bubble--question">{chat.question}</p>
            <div className="chat__bubble chat__bubble--answer">
              <p>{chat.answer}</p>
              {chat.inquiryId && <p>답변이 오면 알려 드릴게요.</p>}
              {chat.grounds.map((ground) => (
                <p key={`${ground.kind}-${ground.id}`} className="chat__ground">
                  근거 · {groundLabel(ground, notice)}
                </p>
              ))}
            </div>
          </li>
        ))}
        {asking && (
          <li className="chat__pair">
            <p className="chat__bubble chat__bubble--question">{asking}</p>
            <p className="chat__bubble chat__bubble--answer chat__bubble--pending">답변을 찾고 있어요</p>
          </li>
        )}
      </ol>
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
      {remaining.length > 0 && (
        <div className="chip-row chat__suggestions">
          {remaining.map((text) => (
            <button key={text} type="button" className="chip" disabled={asking !== null} onClick={() => ask(text)}>
              {text}
            </button>
          ))}
        </div>
      )}
      <form className="chat__form" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="chat-input">
          질문 입력
        </label>
        <input
          id="chat-input"
          className="input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="이 공지에 대해 물어보세요"
          disabled={asking !== null}
        />
        <button type="submit" className="button button--primary" disabled={asking !== null || !question.trim()}>
          보내기
        </button>
      </form>
    </Shell>
  )
}
