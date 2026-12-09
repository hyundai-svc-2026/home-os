import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client'
import type { JudgmentStep, NoticeAction, ResidentNotice } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { placeLabel } from '../demo/seed'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { actionFeedback } from './labels'
import { Shell } from './Shell'
import { useResidentNotice } from './useResidentNotice'

const STEP_LABEL: Record<string, string> = {
  대상: '대상',
  '준비할 일': '준비',
  '그만 받는 주제': '주제',
  '관심 매칭': '관심',
  '점수와 전달': '시점',
}

const QUIET_RESULTS = new Set(['아님', '없음', '해당 없음', '-', '–'])

function shownSteps(steps: JudgmentStep[]): JudgmentStep[] {
  return steps.filter((step) => ['대상', '점수와 전달'].includes(step.name) || !QUIET_RESULTS.has(step.result))
}

function infoLine(notice: ResidentNotice): string {
  const parts = [
    notice.start ? `${formatDate(notice.start)} ${formatTime(notice.start)}` : null,
    placeLabel(notice.place),
    notice.deadline.note,
  ]
  return parts.filter(Boolean).join(', ')
}

function Original({ notice }: { notice: ResidentNotice }) {
  return (
    <details className="card original">
      <summary className="original__summary">공지 원문 보기 · {notice.source}</summary>
      {notice.originalUrl && notice.source === '사진' && (
        <a href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer" className="original__image">
          <img src={api.noticeOriginalUrl(notice.id)} alt={`${notice.title} 공고 사진`} />
        </a>
      )}
      {notice.originalUrl && notice.source === 'PDF' && (
        <a className="text-button text-button--blue" href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer">
          PDF 원본 열기
        </a>
      )}
      <p className="original__text">{notice.original}</p>
    </details>
  )
}

export function NoticeDetail() {
  const { noticeId = '' } = useParams()
  const { notice, error } = useResidentNotice(noticeId)
  const [done, setDone] = useState<Partial<Record<NoticeAction, string>>>({})
  const [busy, setBusy] = useState(false)
  const viewed = useRef<string | null>(null)

  useEffect(() => {
    if (viewed.current === noticeId) return
    viewed.current = noticeId
    api.noticeAction(HOUSEHOLD, noticeId, '열람').then(announceChange, () => undefined)
  }, [noticeId])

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

  const feedback = Object.values(done)
  const can = (action: NoticeAction) => notice?.actions.includes(action) ?? false

  return (
    <Shell title="왜 이 알림이 왔나요?" back="/">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <>
          <section className="card notice-head">
            <p className="card__meta card__meta--quiet">관리사무소 공지</p>
            <h2 className="notice-head__title">{notice.title}</h2>
            {infoLine(notice) && <p className="card__meta">{infoLine(notice)}</p>}
          </section>

          <section className="card reasons" aria-labelledby="reasons-title">
            <h3 id="reasons-title" className="card__title">
              이래서 알려드렸어요
            </h3>
            <dl className="reasons__rows">
              {shownSteps(notice.judgment.steps).map((step) => (
                <div key={step.step} className={`reasons__row${step.name === '점수와 전달' ? ' reasons__row--highlight' : ''}`}>
                  <dt>{STEP_LABEL[step.name] ?? step.name}</dt>
                  <dd>{step.result}</dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="button-row button-row--wide">
            {can('관심 없음') && (
              <button type="button" className="button button--secondary" disabled={busy || done['관심 없음'] !== undefined} onClick={() => act('관심 없음')}>
                관심 없음
              </button>
            )}
            {can('계속 받기') && (
              <button type="button" className="button button--secondary" disabled={busy || done['계속 받기'] !== undefined} onClick={() => act('계속 받기')}>
                더 받기
              </button>
            )}
            {can('신청') ? (
              <button type="button" className="button button--primary" disabled={busy || done.신청 !== undefined} onClick={() => act('신청')}>
                바로 신청
              </button>
            ) : (
              <Link to={`/notices/${notice.id}/chat`} className="button button--primary">
                이 공지 물어보기
              </Link>
            )}
          </div>
          {feedback.map((text) => (
            <p key={text} className="done" role="status">
              {text}
            </p>
          ))}
          <p className="note note--left">
            우리 집이 대상인 공지 중 관심 주제에 맞는 것만 보내요. 마감이 빠른 소식은 바로, 나머지는 아침 브리핑으로 모아서 보내요. 그만 받기로 한 주제는
            보내지 않아요.
          </p>
          <Original notice={notice} />
        </>
      )}
    </Shell>
  )
}
