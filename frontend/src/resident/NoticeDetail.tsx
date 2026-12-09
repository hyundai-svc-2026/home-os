import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client'
import type { NoticeAction, ResidentNotice } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { placeLabel } from '../demo/seed'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { actionFeedback, deliveryLabel, withoutTitle } from './labels'
import { SectionTitle, Shell } from './Shell'
import { useResidentNotice } from './useResidentNotice'

function infoLine(notice: ResidentNotice): string {
  const parts = [
    notice.start ? `${formatDate(notice.start)} ${formatTime(notice.start)}` : null,
    placeLabel(notice.place),
    notice.deadline.note,
  ]
  return parts.filter(Boolean).join(' · ')
}

function Original({ notice }: { notice: ResidentNotice }) {
  return (
    <section className="section" aria-labelledby="original-title">
      <SectionTitle id="original-title">원문</SectionTitle>
      <div className="card">
        <span className="tag">{notice.source}</span>
        {notice.originalUrl && notice.source === '사진' && (
          <a href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer" className="original__image">
            <img src={api.noticeOriginalUrl(notice.id)} alt={`${notice.title} 공고 사진`} />
            <span className="card__sub">눌러서 크게 보기</span>
          </a>
        )}
        {notice.originalUrl && notice.source === 'PDF' && (
          <a className="button button--block" href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer">
            PDF 원본 열기
          </a>
        )}
        <p className="card__body">{notice.original}</p>
      </div>
    </section>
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
    <Shell title="공지" back="/">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <>
          <section className="card">
            <span className="tag">
              {notice.judgment.category} · {deliveryLabel(notice.judgment.delivery)}
            </span>
            <p className="card__title card__title--large">{notice.title}</p>
            {infoLine(notice) && <p className="card__body">{infoLine(notice)}</p>}
            <p className="card__sub">{withoutTitle(notice.judgment.message, notice.title)}</p>
            {notice.judgment.mySchedules.length > 1 && (
              <ul className="card__list">
                {notice.judgment.mySchedules.map((item) => (
                  <li key={item.start}>
                    {formatDate(item.start)} {formatTime(item.start)}–{formatTime(item.end)}
                  </li>
                ))}
              </ul>
            )}
            {can('신청') && (
              <button type="button" className="button button--primary button--block" disabled={busy || done.신청 !== undefined} onClick={() => act('신청')}>
                바로 신청
              </button>
            )}
            {feedback.map((text) => (
              <p key={text} className="card__done" role="status">
                {text}
              </p>
            ))}
          </section>

          <section className="section" aria-labelledby="reasons-title">
            <SectionTitle id="reasons-title">왜 이 알림이 왔나요</SectionTitle>
            <ol className="card rows">
              {notice.judgment.steps.map((step) => (
                <li key={step.step} className="rows__item rows__item--top">
                  <span className="rows__name">
                    {step.step} {step.name}
                  </span>
                  <span className="rows__value">{step.result}</span>
                </li>
              ))}
            </ol>
            <div className="button-row">
              {can('계속 받기') && (
                <button type="button" className="button" disabled={busy || done['계속 받기'] !== undefined} onClick={() => act('계속 받기')}>
                  이런 소식 더 받기
                </button>
              )}
              {can('관심 없음') && (
                <button type="button" className="button" disabled={busy || done['관심 없음'] !== undefined} onClick={() => act('관심 없음')}>
                  관심 없음
                </button>
              )}
            </div>
          </section>

          <Link to={`/notices/${notice.id}/chat`} className="button button--block">
            이 공지에 대해 묻기
          </Link>

          <Original notice={notice} />
        </>
      )}
    </Shell>
  )
}
