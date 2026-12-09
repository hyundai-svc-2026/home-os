import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { api } from '../api/client'
import type { Chat, ChatGround, ResidentNotice } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatDate, formatMonthDay, formatTime } from '../lib/format'
import { answerEntries } from './chatEntries'
import { ChatView, type ChatEntry } from './ChatView'
import { chatSuggestions } from './labels'
import { Shell } from './Shell'
import { useResidentNotice } from './useResidentNotice'

const SOURCE_NAME = { 사진: '사진 공고', PDF: 'PDF 공고', 글: '글 공지' } as const

function groundLabel(ground: ChatGround, notice: ResidentNotice | null): string {
  if (ground.kind === '관리사무소 답변') return `관리사무소 답변${ground.answeredOn ? ` ${formatMonthDay(ground.answeredOn)}` : ''}`
  return ground.id === notice?.id ? notice.title : ground.id
}

function MySchedule({ notice }: { notice: ResidentNotice }) {
  const mine = notice.judgment.mySchedule
  const when = mine ?? (notice.start ? { start: notice.start, end: notice.end } : null)
  return (
    <section className="card schedule-card">
      <p className="schedule-card__label">{mine ? '우리 집 기준' : '일정'}</p>
      {when && (
        <p className="schedule-card__time">
          {formatDate(when.start)} {formatTime(when.start)}
          {when.end ? `–${formatTime(when.end)}` : ''}
        </p>
      )}
      <p className="card__meta">
        원문은 {notice.timetable.length > 0 ? '동별 시간표가 담긴 ' : ''}
        {SOURCE_NAME[notice.source]}예요
      </p>
    </section>
  )
}

export function NoticeChat() {
  const { noticeId = '' } = useParams()
  const { notice, error } = useResidentNotice(noticeId)
  const [chats, setChats] = useState<Chat[]>([])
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
    setAsking(text)
    setFailure(null)
    try {
      const chat = await api.ask(HOUSEHOLD, text, noticeId)
      setChats((items) => [...items, chat])
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setAsking(null)
    }
  }

  const entries: ChatEntry[] = [
    { id: 'intro', from: 'bot', body: '궁금한 점을 물어보세요' },
    ...chats.flatMap((chat) => answerEntries(chat, (ground) => groundLabel(ground, notice))),
    ...(asking
      ? [
          { id: 'asking-q', from: 'me' as const, body: asking },
          { id: 'asking-a', from: 'bot' as const, body: '답변을 찾고 있어요', pending: true },
        ]
      : []),
  ]
  const suggestions = notice ? chatSuggestions(notice).filter((text) => !chats.some((chat) => chat.question === text) && text !== asking) : []

  return (
    <Shell title={notice?.title ?? '공지 대화'} back={`/notices/${noticeId}`}>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <MySchedule notice={notice} />}
      <ChatView
        entries={entries}
        chips={suggestions.map((text) => ({ label: text, onPick: () => ask(text) }))}
        busy={asking !== null}
        placeholder="공지에 대해 물어보세요"
        inputLabel="질문 입력"
        footnote="공지 원문과 정리 결과에 있는 내용만 답해요"
        onAsk={ask}
      />
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
    </Shell>
  )
}
