import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { NOTICE_TOPICS, NOTICE_TYPES, type AdminNotice, type HouseholdDelivery } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { deliveryLabel } from '../resident/labels'
import { deliveryCounts, draftChanges, toDraft, type Draft } from './draft'

function targetLabel(notice: AdminNotice) {
  const dong = notice.target.dong ? `${notice.target.dong}동` : '전체 동'
  const lines = notice.target.lines.length > 0 ? ` ${notice.target.lines.join('·')}라인` : ''
  return dong + lines
}

function householdLabel(id: string) {
  const [dong, ho] = id.split('-')
  return `${dong}동 ${ho}호`
}

function Deliveries({ deliveries }: { deliveries: HouseholdDelivery[] }) {
  const counts = deliveryCounts(deliveries)
  return (
    <section className="step" aria-labelledby="step-3">
      <h2 id="step-3" className="step__title">
        <span className="step__number">3</span> 세대별 전달 결과
      </h2>
      <ul className="delivery-summary">
        <li>
          즉시 알림 <strong>{counts.immediate}</strong>
        </li>
        <li>
          아침 브리핑 <strong>{counts.briefing}</strong>
        </li>
        <li>
          게시판에만 <strong>{counts.board}</strong>
        </li>
      </ul>
      <table className="delivery-table">
        <thead>
          <tr>
            <th scope="col">세대</th>
            <th scope="col">전달</th>
            <th scope="col">분류</th>
            <th scope="col">점수</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.map((row) => (
            <tr key={row.household}>
              <td>{householdLabel(row.household)}</td>
              <td>
                <span className={`delivery delivery--${row.delivery === '즉시' ? 'now' : row.delivery === '게시판' ? 'board' : 'briefing'}`}>
                  {deliveryLabel(row.delivery)}
                </span>
              </td>
              <td>{row.isTarget ? row.category : '대상 아님'}</td>
              <td>{row.score === null ? '–' : row.score.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="admin__hint">세대마다 관심과 상황이 달라 같은 공지도 다르게 전달돼요.</p>
    </section>
  )
}

export function NoticeEditor({ noticeId, onChanged }: { noticeId: string; onChanged: () => void }) {
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deliveries, setDeliveries] = useState<HouseholdDelivery[] | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const next = await api.adminNotice(noticeId)
    setNotice(next)
    setDraft(toDraft(next))
  }, [noticeId])

  useEffect(() => {
    api.adminNotice(noticeId).then(
      (next) => {
        setNotice(next)
        setDraft(toDraft(next))
      },
      (reason: unknown) => setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) }),
    )
  }, [noticeId])

  if (!notice || !draft) return <p className="admin__hint">{message?.text ?? '공지를 불러오는 중'}</p>

  const changes = draftChanges(notice, draft)
  const dirty = Object.keys(changes).length > 0
  const delivered = notice.status === '전달됨' && notice.activeVersion === notice.revision && !dirty

  const deliver = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const revision = dirty ? (await api.editNotice(notice.id, changes)).revision : notice.revision
      const published = await api.publishNotice(notice.id, revision)
      setDeliveries(published.deliveries)
      setMessage({ ok: true, text: `${published.version}차 전달을 마쳤습니다.` })
      await load()
      onChanged()
      announceChange()
    } catch (reason) {
      setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) })
    } finally {
      setBusy(false)
    }
  }

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value })
  const shown = deliveries ?? notice.deliveries

  return (
    <div className="editor">
      <section className="step" aria-labelledby="step-2">
        <div className="step__head">
          <h2 id="step-2" className="step__title">
            <span className="step__number">2</span> AI가 정리한 내용 확인
          </h2>
          <p className={`status status--${notice.status === '전달됨' ? 'done' : 'review'}`}>
            {notice.id} · {notice.status}
            {notice.activeVersion ? ` · ${notice.activeVersion}차 전달` : ''}
          </p>
        </div>

        <div className="editor__body">
          <div className="editor__original">
            <p className="admin__hint">
              <span className="source-tag">{notice.source}</span> 읽기 완료
            </p>
            {notice.originalUrl && notice.source === '사진' && <img src={api.noticeOriginalUrl(notice.id)} alt={`${notice.title} 원본 사진`} />}
            {notice.originalUrl && notice.source === 'PDF' && (
              <a href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer">
                PDF 원본 열기
              </a>
            )}
            <p>{notice.original}</p>
          </div>

          <form className="editor__form" onSubmit={deliver}>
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
            <div className="field">
              <span>대상</span>
              <p className="field__value">{targetLabel(notice)}</p>
            </div>
            <label className="field">
              <span>마감</span>
              <input value={draft.deadlineNote} onChange={(event) => update('deadlineNote', event.target.value)} placeholder="예: 선착순 20명" />
            </label>
            <label className="field field--wide">
              <span>대안 안내</span>
              <input value={draft.alternative} onChange={(event) => update('alternative', event.target.value)} placeholder="예: B구역을 이용하세요." />
            </label>
            <label className="field field--check">
              <input type="checkbox" checked={draft.actionNeeded} onChange={(event) => update('actionNeeded', event.target.checked)} />
              <span>입주민이 준비할 일이 있음</span>
            </label>
            {notice.timetable.length > 0 && (
              <div className="field field--wide">
                <span>동별 일정</span>
                <ul>
                  {notice.timetable.map((row) => (
                    <li key={`${row.dong}-${row.start}`}>
                      {row.dong}동 · {formatDate(row.start)} {formatTime(row.start)}–{formatTime(row.end)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="admin__hint field--wide">잘못 읽은 곳은 바로 고칠 수 있어요. 고친 내용은 전달할 때 함께 저장됩니다.</p>
            <div className="editor__actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                {busy ? '전달하는 중' : delivered ? '다시 전달' : '확인하고 전달'}
              </button>
            </div>
            {message && (
              <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'admin__ok' : 'admin__error'}>
                {message.text}
              </p>
            )}
          </form>
        </div>
      </section>

      {shown.length > 0 && <Deliveries deliveries={shown} />}
    </div>
  )
}
