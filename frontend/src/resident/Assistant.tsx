import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api } from '../api/client'
import type { Chat, ChatGround, Dashboard } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatMonthDay, formatTime, relativeDay } from '../lib/format'
import { answerEntries } from './chatEntries'
import { ChatView, type ChatChip, type ChatEntry } from './ChatView'
import { Shell } from './Shell'

const INQUIRY_KINDS = ['시설 고장', '주차', '소음', '기타']

type Step = 'start' | 'inquiry' | 'notices' | 'devices' | 'asked'

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function groundName(ground: ChatGround): string {
  if (ground.kind === '관리사무소 답변') return `관리사무소 답변${ground.answeredOn ? ` ${formatMonthDay(ground.answeredOn)}` : ''}`
  return ground.id
}

function scheduleText(data: Dashboard): string {
  const { today, asOf } = data
  const lines = [
    ...today.ongoing.map((item) => `${item.title}${item.end ? ` (${formatTime(item.end)}까지)` : ''}`),
    ...today.parcels.filter((parcel) => !parcel.pickedUp).map((parcel) => `경비실 보관 택배 ${parcel.count}건`),
    ...today.upcoming.map((item) => `${item.title}${item.start ? ` (${relativeDay(item.start, asOf)} ${formatTime(item.start)})` : ''}`),
  ]
  return lines.length === 0 ? '오늘은 챙길 일정이 없어요.' : lines.join('\n')
}

let localId = 0
const nextId = () => `local-${++localId}`

export function Assistant() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [history, setHistory] = useState<Chat[]>([])
  const [askedIds, setAskedIds] = useState<string[]>([])
  const [step, setStep] = useState<Step>('start')
  const [busy, setBusy] = useState(false)
  const [placeholder, setPlaceholder] = useState('메시지를 입력하세요')
  const [board, setBoard] = useState<Dashboard['board']>([])
  const asked = useRef(false)

  useEffect(() => {
    let active = true
    api.chats(HOUSEHOLD).then(
      (result) => {
        if (active) setHistory(result.items.filter((chat) => chat.noticeId === null).reverse())
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [])

  const say = (from: ChatEntry['from'], body: ChatEntry['body']) => setEntries((items) => [...items, { id: nextId(), from, body }])

  const ask = useCallback(async (question: string) => {
    setBusy(true)
    setStep('asked')
    setPlaceholder('메시지를 입력하세요')
    const pending = { id: nextId(), from: 'bot' as const, body: '답변을 찾고 있어요', pending: true }
    setEntries((items) => [...items, { id: nextId(), from: 'me', body: question }, pending])
    try {
      const chat = await api.ask(HOUSEHOLD, question)
      setAskedIds((ids) => [...ids, chat.id])
      setEntries((items) => [...items.filter((item) => item.id !== pending.id), answerEntries(chat, groundName)[1]])
    } catch (reason) {
      setEntries((items) => [
        ...items.filter((item) => item.id !== pending.id),
        { id: nextId(), from: 'bot', body: reason instanceof Error ? reason.message : String(reason) },
      ])
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    const question = params.get('q')
    if (!question || asked.current) return
    asked.current = true
    setParams({}, { replace: true })
    ask(question)
  }, [params, setParams, ask])

  const showSchedule = async () => {
    say('me', '오늘 우리 집 일정')
    try {
      say('bot', <p className="bubble__lines">{scheduleText(await api.dashboard(HOUSEHOLD))}</p>)
    } catch (reason) {
      say('bot', reason instanceof Error ? reason.message : String(reason))
    }
    setStep('asked')
  }

  const showNotices = async () => {
    say('me', '공지 물어보기')
    say('bot', '어떤 공지가 궁금하세요?')
    try {
      setBoard((await api.dashboard(HOUSEHOLD)).board.slice(0, 4))
    } catch (reason) {
      say('bot', reason instanceof Error ? reason.message : String(reason))
    }
    setStep('notices')
  }

  const START: ChatChip[] = [
    { label: '오늘 우리 집 일정', onPick: showSchedule },
    { label: '공지 물어보기', onPick: showNotices },
    {
      label: '관리사무소 문의',
      onPick: () => {
        say('me', '관리사무소 문의')
        say('bot', '어떤 문의인가요?')
        setStep('inquiry')
      },
    },
    {
      label: '기기 끄고 켜기',
      onPick: () => {
        say('me', '기기 끄고 켜기')
        say('bot', '우리 집 기기 화면에서 켜진 기기와 분류별 자동 동작을 볼 수 있어요.')
        setStep('devices')
      },
    },
  ]

  const chipsFor: Record<Step, ChatChip[]> = {
    start: START,
    inquiry: INQUIRY_KINDS.map((kind) => ({
      label: kind,
      onPick: () => {
        say('me', kind)
        say('bot', '어떤 일인지 적어 주세요. 공지나 기존 답변에 없으면 관리사무소로 전달해요.')
        setPlaceholder(`${kind} 내용을 적어 주세요`)
        setStep('asked')
      },
    })),
    notices: board.map((item) => ({ label: item.title, onPick: () => navigate(`/notices/${item.noticeId}/chat`) })),
    devices: [{ label: '우리 집 기기 보기', onPick: () => navigate('/devices') }],
    asked: [
      {
        label: '처음으로',
        onPick: () => {
          say('bot', '무엇을 도와드릴까요?')
          setStep('start')
        },
      },
    ],
  }

  const all: ChatEntry[] = [
    { id: 'intro', from: 'bot', body: `${householdLabel(HOUSEHOLD)}님, 무엇을 도와드릴까요?` },
    ...history.filter((chat) => !askedIds.includes(chat.id)).flatMap((chat) => answerEntries(chat, groundName)),
    ...entries,
  ]

  return (
    <Shell title="AI 비서" back="/">
      <ChatView
        entries={all}
        chips={chipsFor[step]}
        busy={busy}
        placeholder={placeholder}
        inputLabel="메시지 입력"
        footnote="공지와 관리사무소 기존 답변을 근거로 답해요"
        onAsk={ask}
      />
    </Shell>
  )
}
