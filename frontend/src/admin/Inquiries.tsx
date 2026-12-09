import { useCallback, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { AiAnswered, Inquiry } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'

const PRIORITY_FROM = 3

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

const stamp = (iso: string) => `${formatDate(iso)} ${formatTime(iso)}`

function who(inquiry: Inquiry) {
  const first = householdLabel(inquiry.households[0])
  const households = inquiry.count > 1 ? `${first} 외 ${inquiry.count - 1}세대 · 같은 문의 ${inquiry.count}건` : `${first} · 1세대`
  return inquiry.createdAt ? `${households} · ${stamp(inquiry.createdAt)} 접수` : households
}

function AiAnsweredList({ items }: { items: AiAnswered['items'] }) {
  return (
    <section className="panel" aria-labelledby="ai-answered-title">
      <h2 id="ai-answered-title" className="panel__title">
        AI 비서가 답한 문의
      </h2>
      {items.length === 0 ? (
        <p className="admin__hint">아직 AI 비서가 답한 문의가 없어요.</p>
      ) : (
        <ul className="inquiry-list">
          {items.map((item) => (
            <li key={item.id} className="inquiry-list__item">
              <p className="inquiry-list__question">{item.question}</p>
              <p className="inquiry-list__answer">{item.answer}</p>
              <p className="admin__hint">
                {householdLabel(item.household)} · {stamp(item.createdAt)} · 근거 {item.grounds.map((ground) => ground.kind).join(', ')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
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
      <label className="field field--wide">
        <span>답변</span>
        <textarea rows={3} value={answer} onChange={(event) => setAnswer(event.target.value)} required />
      </label>
      <div className="answer__footer">
        <p className="admin__hint">등록하면 문의한 {inquiry.count}세대에 바로 알림이 가고, 이후 같은 질문에는 AI 비서가 이 답변으로 답해요.</p>
        <button type="submit" className="admin-button admin-button--primary" disabled={busy || !answer.trim()}>
          답변 등록
        </button>
      </div>
      {error && (
        <p role="alert" className="admin__error">
          {error}
        </p>
      )}
    </form>
  )
}

export function Inquiries({ onChanged }: { onChanged: () => void }) {
  const load = useCallback(() => api.inquiries(), [])
  const { data, error, refresh } = usePolling(load)
  const loadAiAnswered = useCallback(() => api.aiAnswered(), [])
  const aiAnswered = usePolling(loadAiAnswered)
  const [open, setOpen] = useState<string | null>(null)
  const waiting = data?.items.filter((item) => item.state === '답변 대기') ?? []
  const answered = data?.items.filter((item) => item.state === '답변 완료') ?? []

  return (
    <>
      <dl className="stats">
        <div className="stats__card">
          <dt>AI 비서가 답한 문의</dt>
          <dd>{aiAnswered.data ? `${aiAnswered.data.count}건` : '–'}</dd>
          <p className="admin__hint">공지와 기존 답변을 근거로</p>
        </div>
        <div className="stats__card">
          <dt>관리사무소로 전달</dt>
          <dd>{waiting.length}건</dd>
          <p className="admin__hint">같은 내용끼리 묶음</p>
        </div>
        <div className="stats__card">
          <dt>평균 응답</dt>
          <dd>즉시</dd>
          <p className="admin__hint">근무 시간과 무관</p>
        </div>
      </dl>

      <section className="panel" aria-labelledby="grouped-title">
        <h2 id="grouped-title" className="panel__title">
          묶어서 전달된 문의
        </h2>
        {error && <p className="admin__error">{error.message}</p>}
        {waiting.length === 0 ? (
          <p className="admin__hint">답변을 기다리는 문의가 없어요.</p>
        ) : (
          <ul className="inquiry-list">
            {waiting.map((inquiry) => {
              const isOpen = open === inquiry.id
              return (
                <li key={inquiry.id} className="inquiry-list__item">
                  <div className="inquiry-list__row">
                    <div className="inquiry-list__text">
                      <p className="inquiry-list__question">{inquiry.question}</p>
                      <p className="admin__hint">{who(inquiry)}</p>
                    </div>
                    <span className={`admin-tag${inquiry.count >= PRIORITY_FROM ? ' admin-tag--priority' : ''}`}>
                      {inquiry.count >= PRIORITY_FROM ? '우선 처리' : '확인 필요'}
                    </span>
                    <button type="button" className="admin-button admin-button--secondary" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : inquiry.id)}>
                      {isOpen ? '닫기' : '답변하기'}
                    </button>
                  </div>
                  {isOpen && (
                    <AnswerForm
                      inquiry={inquiry}
                      onAnswered={() => {
                        setOpen(null)
                        refresh()
                        onChanged()
                      }}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {aiAnswered.error && <p className="admin__error">{aiAnswered.error.message}</p>}
      {aiAnswered.data && <AiAnsweredList items={aiAnswered.data.items} />}

      {answered.length > 0 && (
        <section className="panel" aria-labelledby="answered-title">
          <h2 id="answered-title" className="panel__title">
            답변한 문의
          </h2>
          <ul className="inquiry-list">
            {answered.map((inquiry) => (
              <li key={inquiry.id} className="inquiry-list__item">
                <p className="inquiry-list__question">{inquiry.question}</p>
                <p className="inquiry-list__answer">{inquiry.answer}</p>
                {inquiry.answeredAt && (
                  <p className="admin__hint">
                    {stamp(inquiry.answeredAt)} · {inquiry.count}세대에 알림 · 이후 같은 질문은 AI 비서가 이 답변으로 답해요
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
