import { useCallback, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { Interest } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatDate } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import './resident.css'

const SOURCE_LABEL: Record<string, string> = {
  대화: '대화로 등록',
  '계속 받기': '알림에서 계속 받기',
}

function InterestItem({ interest }: { interest: Interest }) {
  const percent = Math.round(interest.strength * 100)
  return (
    <li className={`interest interest--${interest.state === '활성' ? 'active' : 'dormant'}`}>
      <div className="interest__head">
        <p className="interest__topic">{interest.topic}</p>
        <p className="interest__state">{interest.state}</p>
      </div>
      <p className="interest__meta">
        {interest.field} · {SOURCE_LABEL[interest.source] ?? interest.source} · 마지막 반응 {formatDate(interest.lastReactedAt)}
      </p>
      <div
        className="meter"
        role="meter"
        aria-label={`${interest.topic} 관심도`}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={interest.strength}
      >
        <span className="meter__fill" style={{ width: `${percent}%` }} />
        <span className="meter__line" aria-hidden="true" />
      </div>
      <p className="interest__strength">관심도 {interest.strength.toFixed(1)}</p>
      {interest.history.length > 0 && (
        <ul className="interest__history">
          {[...interest.history].reverse().map((item) => (
            <li key={`${item.at}-${item.event}`}>
              {formatDate(item.at)} {item.event} {item.delta >= 0 ? '+' : ''}
              {item.delta.toFixed(1)} → {item.strength.toFixed(1)}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

export function Interests() {
  const load = useCallback(() => api.interests(HOUSEHOLD), [])
  const { data, error, refresh } = usePolling(load)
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
      setMessage({ ok: true, text: `'${interest.topic}' 소식을 알려 드릴게요.` })
      refresh()
      announceChange()
    } catch (reason) {
      setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="phone">
      <header className="topbar">
        <Link to="/" className="back">
          알림으로
        </Link>
      </header>
      <main className="feed">
        <section className="block">
          <h1 className="detail__title">내 관심 정보</h1>
          <p className="detail__original">
            알림에 반응할수록 관심도가 오르고, 관심도가 주황 선(0.4) 아래로 내려가면 알림을 멈춥니다. 마지막 반응 뒤 6개월 동안 반응이 없으면 목록에서 지웁니다.
          </p>
          <form className="chat__form" onSubmit={submit}>
            <label className="visually-hidden" htmlFor="interest-input">
              받고 싶은 소식
            </label>
            <input
              id="interest-input"
              className="chat__input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="예: 아이 프로그램 알려줘"
              disabled={busy}
            />
            <button type="submit" className="button button--primary" disabled={busy || !text.trim()}>
              등록
            </button>
          </form>
          {message && (
            <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'detail__done' : 'error'}>
              {message.text}
            </p>
          )}
        </section>

        {error && (
          <p role="alert" className="error">
            {error.message}
          </p>
        )}

        {data && (
          <>
            <section className="block" aria-labelledby="interest-list-title">
              <h2 id="interest-list-title" className="block__title">
                관심사 <span className="block__meta">{data.items.length}개</span>
              </h2>
              {data.items.length === 0 ? (
                <p className="empty">아직 등록한 관심사가 없습니다. 받고 싶은 소식을 문장으로 적어 보세요.</p>
              ) : (
                <ul className="interest-list">
                  {data.items.map((interest) => (
                    <InterestItem key={interest.id} interest={interest} />
                  ))}
                </ul>
              )}
            </section>
            <section className="block" aria-labelledby="muted-title">
              <h2 id="muted-title" className="block__title">
                그만 받는 주제
              </h2>
              {data.mutedTopics.length === 0 ? (
                <p className="empty">'관심 없음'을 누른 주제가 여기에 모입니다.</p>
              ) : (
                <ul className="list">
                  {data.mutedTopics.map((topic) => (
                    <li key={topic} className="list__item">
                      {topic}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  )
}
