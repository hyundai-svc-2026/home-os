import { useCallback, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Interest } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { SETTINGS } from '../demo/seed'
import { formatMonthDay } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { SectionTitle, Shell } from './Shell'

const SOURCE_LABEL: Record<string, string> = {
  대화: '대화로 등록',
  '계속 받기': '알림에서 더 받기로 등록',
}

const LIFECYCLE = ['생성', '활성', '휴면', '종료']

function expiresOn(interest: Interest): string {
  const date = new Date(interest.lastReactedAt)
  date.setMonth(date.getMonth() + SETTINGS.interest.expireAfterMonths)
  return formatMonthDay(date.toISOString())
}

function interestLine(interest: Interest): string {
  const strength = `관심도 ${interest.strength.toFixed(1)}`
  if (interest.state === '휴면') return `${strength} · 알림이 가지 않아요 · 반응이 없으면 ${expiresOn(interest)}에 사라져요`
  const last = interest.history.findLast((item) => item.delta !== 0)
  const change = last ? `${formatMonthDay(last.at)} ${last.event} ${last.delta >= 0 ? '+' : ''}${last.delta.toFixed(1)}` : null
  return [SOURCE_LABEL[interest.source] ?? interest.source, strength, change].filter(Boolean).join(' · ')
}

function InterestItem({ interest }: { interest: Interest }) {
  return (
    <li className={`rows__item rows__item--stack interest interest--${interest.state === '활성' ? 'active' : 'dormant'}`}>
      <div className="card__head">
        <p className="rows__name">{interest.topic}</p>
        <span className="tag">{interest.state}</span>
      </div>
      <div className="meter" role="meter" aria-label={`${interest.topic} 관심도`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={interest.strength}>
        <span className="meter__fill" style={{ width: `${Math.round(interest.strength * 100)}%` }} />
        <span className="meter__line" style={{ left: `${SETTINGS.interest.activeStrength * 100}%` }} aria-hidden="true" />
      </div>
      <p className="card__sub">{interestLine(interest)}</p>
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
    <Shell title="내 관심 정보" subtitle="쓸수록 우리 집에 맞춰져요">
      <form className="card" onSubmit={submit}>
        <label className="form-field__label" htmlFor="interest-input">
          관심사 말하기
        </label>
        <div className="chat__form">
          <input
            id="interest-input"
            className="input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="예: 아이 프로그램이 생기면 알려 줘"
            disabled={busy}
          />
          <button type="submit" className="button button--primary" disabled={busy || !text.trim()}>
            등록
          </button>
        </div>
        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'card__done' : 'error'}>
            {message.text}
          </p>
        )}
      </form>

      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}

      {data && (
        <>
          <section className="section" aria-labelledby="interest-list-title">
            <SectionTitle id="interest-list-title">관심사</SectionTitle>
            {data.items.length === 0 ? (
              <p className="empty">아직 등록한 관심사가 없습니다. 받고 싶은 소식을 문장으로 적어 보세요.</p>
            ) : (
              <ul className="card rows">
                {data.items.map((interest) => (
                  <InterestItem key={interest.id} interest={interest} />
                ))}
              </ul>
            )}
          </section>

          <section className="section" aria-labelledby="lifecycle-title">
            <SectionTitle id="lifecycle-title">관심사가 바뀌는 방식</SectionTitle>
            <div className="card">
              <ol className="lifecycle">
                {LIFECYCLE.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="card__sub">
                신청하면 오르고, 열어 보지 않으면 내려가요. 관심도가 주황 선({SETTINGS.interest.activeStrength.toFixed(1)}) 아래로 내려가면 알림을
                멈추고, 마지막 반응 후 {SETTINGS.interest.expireAfterMonths}개월 동안 반응이 없으면 끝나요.
              </p>
            </div>
          </section>

          <section className="section" aria-labelledby="muted-title">
            <SectionTitle id="muted-title">그만 받는 주제</SectionTitle>
            {data.mutedTopics.length === 0 ? (
              <p className="empty">'관심 없음'을 누른 주제가 여기에 모입니다.</p>
            ) : (
              <ul className="card rows">
                {data.mutedTopics.map((topic) => (
                  <li key={topic} className="rows__item">
                    <span className="rows__name">{topic}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </Shell>
  )
}
