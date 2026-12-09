import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { api } from '../api/client'
import { NOTICE_TOPICS, NOTICE_TYPES, type AdminNotice, type DeliveryBreakdown, type NoticePatch } from '../api/types'
import { placeLabel } from '../demo/seed'
import { formatLongDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { deliveryCounts, draftChanges, toDraft, type Draft } from './draft'

export const PREVIEW_DELAY_MS = 500

type Estimate = { key: string; counts: DeliveryBreakdown | null; error: string | null }

function useDeliveryPreview(notice: AdminNotice, changes: NoticePatch, skip: boolean) {
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const key = JSON.stringify([notice.id, notice.revision, changes])

  useEffect(() => {
    if (skip) return
    let active = true
    const [noticeId, revision, patch] = JSON.parse(key) as [string, number, NoticePatch]
    const timer = window.setTimeout(() => {
      api.previewDelivery(noticeId, revision, Object.keys(patch).length > 0 ? patch : undefined).then(
        ({ breakdown }) => {
          if (active) setEstimate({ key, counts: breakdown, error: null })
        },
        (reason: unknown) => {
          if (active) setEstimate({ key, counts: null, error: reason instanceof Error ? reason.message : String(reason) })
        },
      )
    }, PREVIEW_DELAY_MS)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [skip, key])

  return estimate?.key === key ? estimate : null
}

function DeliveryEstimate({ notice, changes, actual }: { notice: AdminNotice; changes: NoticePatch; actual: boolean }) {
  const preview = useDeliveryPreview(notice, changes, actual)
  const counts = actual ? deliveryCounts(notice.deliveries) : preview?.counts
  const show = (value: number | undefined) => (value === undefined ? '–' : `${value}세대`)
  const hint = actual ? '실제 전달 결과' : preview?.error ? `예상을 계산하지 못했어요 · ${preview.error}` : preview ? '지금 내용으로 전달하면 이렇게 나뉘어요' : '전달 예상을 계산하는 중'
  return (
    <>
      <dl className="estimate" aria-label={actual ? '세대별 전달 결과' : '전달 예상'} aria-busy={!actual && !preview}>
        <div>
          <dt>즉시 알림</dt>
          <dd>{show(counts?.immediate)}</dd>
        </div>
        <div>
          <dt>아침 브리핑</dt>
          <dd>{show(counts?.briefing)}</dd>
        </div>
        <div>
          <dt>게시판에만</dt>
          <dd>{show(counts?.board)}</dd>
        </div>
      </dl>
      <p className={preview?.error && !actual ? 'admin__error' : 'admin__hint'}>{hint}</p>
    </>
  )
}

function targetLabel(notice: AdminNotice) {
  if (!notice.target.dong) return '전체 세대'
  const lines = notice.target.lines.length > 0 ? ` ${notice.target.lines.join('·')}라인` : ''
  return `${notice.target.dong}동${lines}`
}

function whenLabel(notice: AdminNotice) {
  if (!notice.start) return '없음'
  const end = notice.end ? `–${formatTime(notice.end)}` : ''
  return `${formatLongDate(notice.start)} ${formatTime(notice.start)}${end}`
}

function deadlineLabel(notice: AdminNotice) {
  if (notice.deadline.note) return notice.deadline.note
  return notice.deadline.at ? `${formatLongDate(notice.deadline.at)}까지` : '없음'
}

function Summary({ notice }: { notice: AdminNotice }) {
  const rows = [
    ['유형', notice.type],
    ['주제', notice.topic],
    ['일시', whenLabel(notice)],
    ['대상', targetLabel(notice)],
    ['준비할 일', notice.actionNeeded ? '있음' : '없음'],
    ['마감', deadlineLabel(notice)],
    ['장소 알림', placeLabel(notice.place) ?? '없음'],
  ]
  return (
    <dl className="summary">
      {rows.map(([label, value]) => (
        <div key={label} className="summary__row">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function EditFields({ draft, update }: { draft: Draft; update: <K extends keyof Draft>(key: K, value: Draft[K]) => void }) {
  return (
    <div className="edit-fields">
      <label className="field field--wide">
        <span>제목</span>
        <input value={draft.title} onChange={(event) => update('title', event.target.value)} required />
      </label>
      <label className="field">
        <span>유형</span>
        <select value={draft.type} onChange={(event) => update('type', event.target.value)}>
          {NOTICE_TYPES.map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>주제</span>
        <select value={draft.topic} onChange={(event) => update('topic', event.target.value)}>
          {NOTICE_TOPICS.map((topic) => (
            <option key={topic}>{topic}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>시작</span>
        <input type="datetime-local" value={draft.start} onChange={(event) => update('start', event.target.value)} />
      </label>
      <label className="field">
        <span>종료</span>
        <input type="datetime-local" value={draft.end} onChange={(event) => update('end', event.target.value)} />
      </label>
      <label className="field">
        <span>마감</span>
        <input value={draft.deadlineNote} onChange={(event) => update('deadlineNote', event.target.value)} placeholder="예: 선착순 20명" />
      </label>
      <label className="field">
        <span>대안 안내</span>
        <input value={draft.alternative} onChange={(event) => update('alternative', event.target.value)} placeholder="예: B구역을 이용하세요" />
      </label>
      <label className="field field--check field--wide">
        <input type="checkbox" checked={draft.actionNeeded} onChange={(event) => update('actionNeeded', event.target.checked)} />
        <span>입주민이 준비할 일이 있음</span>
      </label>
    </div>
  )
}

export function NoticeReview({ noticeId, onChanged }: { noticeId: string | null; onChanged: () => void }) {
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (id: string) => {
    const next = await api.adminNotice(id)
    setNotice(next)
    setDraft(toDraft(next))
  }, [])

  useEffect(() => {
    if (!noticeId) return
    let active = true
    api.adminNotice(noticeId).then(
      (next) => {
        if (!active) return
        setNotice(next)
        setDraft(toDraft(next))
      },
      (reason: unknown) => {
        if (active) setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) })
      },
    )
    return () => {
      active = false
    }
  }, [noticeId])

  if (!noticeId) {
    return (
      <section className="panel review review--empty">
        <p className="review__empty">글을 쓰거나 공고 파일을 올리고 'AI로 정리하기'를 누르면, 정리한 결과를 여기서 확인하고 전달해요.</p>
      </section>
    )
  }

  if (!notice || !draft || notice.id !== noticeId) {
    return (
      <section className="panel review">
        <p className="admin__hint">{message?.text ?? 'AI가 정리한 내용을 불러오는 중'}</p>
      </section>
    )
  }

  const changes = draftChanges(notice, draft)
  const dirty = Object.keys(changes).length > 0
  const delivered = notice.status === '전달됨' && notice.activeVersion === notice.revision && !dirty
  const published = notice.deliveries.length > 0

  const deliver = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const revision = dirty ? (await api.editNotice(notice.id, changes)).revision : notice.revision
      const result = await api.publishNotice(notice.id, revision)
      setMessage({ ok: true, text: `${result.version}차 전달을 마쳤어요` })
      setEditing(false)
      await load(notice.id)
      onChanged()
      announceChange()
    } catch (reason) {
      setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) })
    } finally {
      setBusy(false)
    }
  }

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value })

  return (
    <form className="panel review" onSubmit={deliver} aria-labelledby="review-title">
      <h2 id="review-title" className="review__title">
        <Check size={18} strokeWidth={2.2} aria-hidden="true" /> {delivered ? '전달한 공지예요' : '정리 결과를 확인해 주세요'}
      </h2>
      <p className="review__notice">
        {notice.title} <span className="admin__hint">· {notice.source} · {notice.id}</span>
      </p>
      {editing ? <EditFields draft={draft} update={update} /> : <Summary notice={notice} />}

      <details className="review__original">
        <summary>원문 보기</summary>
        {notice.originalUrl && notice.source === '사진' && <img src={api.noticeOriginalUrl(notice.id)} alt={`${notice.title} 원본 사진`} />}
        {notice.originalUrl && notice.source === 'PDF' && (
          <a href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer">
            PDF 원본 열기
          </a>
        )}
        <p>{notice.original}</p>
      </details>

      <div className="review__bottom">
        <DeliveryEstimate notice={notice} changes={changes} actual={published && !dirty} />
        <div className="review__actions">
          <button type="button" className="admin-button admin-button--secondary" onClick={() => setEditing(!editing)}>
            {editing ? '수정 닫기' : '수정'}
          </button>
          <button type="submit" className="admin-button admin-button--primary review__deliver" disabled={busy}>
            {busy ? '전달하는 중' : delivered ? '다시 전달' : '확인 후 전달'}
          </button>
        </div>
        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'admin__ok' : 'admin__error'}>
            {message.text}
          </p>
        )}
      </div>
    </form>
  )
}
