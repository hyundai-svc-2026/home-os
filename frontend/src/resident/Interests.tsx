import { useCallback, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { BriefingItem, Dashboard, Interest, NoticeAction } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { actionFeedback } from './labels'
import { SectionHeader, Shell } from './Shell'

const SOURCE_TEXT: Record<string, string> = {
  대화: '대화에서 등록했어요',
  '계속 받기': '제안을 받아 추가했어요',
}

function interestLine(interest: Interest): string {
  if (interest.state === '휴면') return '요즘 열어 보지 않아서 알림을 잠시 멈췄어요'
  return SOURCE_TEXT[interest.source] ?? `${interest.source}로 등록했어요`
}

function Offer({ item, title, onChanged }: { item: BriefingItem; title: string; onChanged: () => void }) {
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const act = async (action: NoticeAction) => {
    setBusy(true)
    try {
      setFeedback(actionFeedback(await api.noticeAction(HOUSEHOLD, item.noticeId, action)))
      onChanged()
      announceChange()
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="card offer">
      <p className="card__title">{title}</p>
      {feedback ? (
        <p className="done" role="status">
          {feedback}
        </p>
      ) : (
        <>
          <p className="card__meta">이런 소식도 받아 보시겠어요?</p>
          <div className="chip-row">
            <button type="button" className="chip chip--dark" disabled={busy} onClick={() => act('계속 받기')}>
              더 받기
            </button>
            <button type="button" className="chip" disabled={busy} onClick={() => act('관심 없음')}>
              관심 없음
            </button>
          </div>
        </>
      )}
    </li>
  )
}

function offers(dashboard: Dashboard | null) {
  return (dashboard?.briefing?.items ?? [])
    .filter((item) => item.offerFollow)
    .map((item) => ({ item, title: dashboard!.board.find((entry) => entry.noticeId === item.noticeId)?.title ?? item.message }))
}

export function Interests() {
  const loadInterests = useCallback(() => api.interests(HOUSEHOLD), [])
  const loadDashboard = useCallback(() => api.dashboard(HOUSEHOLD), [])
  const { data, error, refresh } = usePolling(loadInterests)
  const dashboard = usePolling(loadDashboard)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    setMessage(null)
    try {
      const interest = await api.addInterest(HOUSEHOLD, text.trim())
      setText('')
      setMessage({ ok: true, text: `'${interest.topic}' 소식을 알려드릴게요` })
      refresh()
      announceChange()
    } catch (reason) {
      setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) })
    } finally {
      setBusy(false)
    }
  }

  const newOffers = offers(dashboard.data)

  return (
    <Shell title="내 관심 정보" subtitle="쓸수록 우리 집에 맞춰져요">
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      {data && (
        <section className="section" aria-labelledby="interest-list-title">
          <SectionHeader id="interest-list-title">받고 있는 관심사</SectionHeader>
          {data.items.length === 0 ? (
            <p className="note note--left">아직 등록한 관심사가 없어요. 받고 싶은 소식을 아래에 말해 주세요.</p>
          ) : (
            <ul className="card list-card">
              {data.items.map((interest) => (
                <li key={interest.id} className={`list-card__row${interest.state === '휴면' ? ' list-card__row--quiet' : ''}`}>
                  <p className="list-card__title">{interest.topic}</p>
                  <p className="list-card__meta">{interestLine(interest)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {newOffers.length > 0 && (
        <section className="section" aria-labelledby="offer-title">
          <SectionHeader id="offer-title">처음 보는 소식</SectionHeader>
          <ul className="stack">
            {newOffers.map(({ item, title }) => (
              <Offer key={item.noticeId} item={item} title={title} onChanged={refresh} />
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="speak-title">
        <SectionHeader id="speak-title">말로 관심 등록</SectionHeader>
        <form onSubmit={submit}>
          <label className="visually-hidden" htmlFor="interest-input">
            관심사 말하기
          </label>
          <input
            id="interest-input"
            className="pill-input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="예: 슈톨렌 클래스 생기면 알려줘"
            disabled={busy}
            enterKeyHint="send"
          />
        </form>
        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'done' : 'error'}>
            {message.text}
          </p>
        )}
        <p className="note note--left">'관심 없음'을 누른 주제는 다시 보내지 않아요</p>
        {data && data.mutedTopics.length > 0 && <p className="note note--left">그만 받는 주제 · {data.mutedTopics.join(', ')}</p>}
      </section>
    </Shell>
  )
}
