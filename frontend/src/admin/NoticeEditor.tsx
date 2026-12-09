import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { NOTICE_TOPICS, NOTICE_TYPES, type AdminNotice, type PublishResult } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { draftChanges, toDraft, type Draft } from './draft'

function targetLabel(notice: AdminNotice) {
  const dong = notice.target.dong ? `${notice.target.dong}동` : '전체 동'
  const lines = notice.target.lines.length > 0 ? ` ${notice.target.lines.join('·')}라인` : ''
  return dong + lines
}

export function NoticeEditor({ noticeId, onChanged }: { noticeId: string; onChanged: () => void }) {
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [result, setResult] = useState<PublishResult | null>(null)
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

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)
    try {
      setMessage({ ok: true, text: await action() })
      await load()
      onChanged()
      announceChange()
    } catch (reason) {
      setMessage({ ok: false, text: reason instanceof Error ? reason.message : String(reason) })
    } finally {
      setBusy(false)
    }
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    run(async () => {
      const saved = await api.editNotice(notice.id, changes)
      return `정리본을 저장했습니다. 검토본 ${saved.revision}`
    })
  }

  const publish = () =>
    run(async () => {
      const published = await api.publishNotice(notice.id, notice.revision)
      setResult(published)
      return `${published.version}차 전달을 마쳤습니다.`
    })

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value })
  const deliveries = result?.deliveries ?? notice.deliveries

  return (
    <div className="editor">
      <div className="editor__head">
        <h2 className="editor__title">{notice.id}</h2>
        <p className={`status status--${notice.status === '전달됨' ? 'done' : 'review'}`}>
          {notice.status} · 검토본 {notice.revision}
          {notice.activeVersion ? ` · 전달 ${notice.activeVersion}차` : ''}
        </p>
      </div>

      <section className="editor__original">
        <h3>원본 ({notice.source})</h3>
        {notice.originalUrl && notice.source === '사진' && <img src={api.noticeOriginalUrl(notice.id)} alt={`${notice.title} 원본 사진`} />}
        {notice.originalUrl && notice.source === 'PDF' && (
          <a href={api.noticeOriginalUrl(notice.id)} target="_blank" rel="noreferrer">
            PDF 원본 열기
          </a>
        )}
        <p>{notice.original}</p>
      </section>

      <form className="editor__form" onSubmit={save}>
        <h3>AI 정리 결과</h3>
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
          <span>마감 안내</span>
          <input value={draft.deadlineNote} onChange={(event) => update('deadlineNote', event.target.value)} placeholder="예: 선착순 20명" />
        </label>
        <label className="field">
          <span>대안 안내</span>
          <input value={draft.alternative} onChange={(event) => update('alternative', event.target.value)} placeholder="예: B구역을 이용하세요." />
        </label>
        <label className="field field--check">
          <input type="checkbox" checked={draft.actionNeeded} onChange={(event) => update('actionNeeded', event.target.checked)} />
          <span>입주민이 준비할 일이 있음</span>
        </label>
        <div className="field field--wide">
          <span>대상</span>
          <p>{targetLabel(notice)}</p>
        </div>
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
        <div className="editor__actions">
          <button type="submit" className="button" disabled={busy || !dirty}>
            정리본 저장
          </button>
          <button type="button" className="button button--primary" disabled={busy || dirty} onClick={publish}>
            {notice.status === '전달됨' && notice.activeVersion === notice.revision ? '다시 전달' : '입주민에게 전달'}
          </button>
        </div>
        {dirty && <p className="admin__hint">저장한 뒤에 전달할 수 있습니다.</p>}
        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'admin__ok' : 'admin__error'}>
            {message.text}
          </p>
        )}
      </form>

      {deliveries.length > 0 && (
        <section className="editor__deliveries">
          <h3>세대별 전달 방식</h3>
          {result && (
            <p className="admin__hint">
              즉시 알림 {result.breakdown.immediate} · 아침 브리핑 {result.breakdown.briefing} · 게시판 {result.breakdown.board}
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th scope="col">세대</th>
                <th scope="col">대상</th>
                <th scope="col">분류</th>
                <th scope="col">점수</th>
                <th scope="col">전달</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((row) => (
                <tr key={row.household}>
                  <td>{row.household}</td>
                  <td>{row.isTarget ? '대상' : '아님'}</td>
                  <td>{row.category}</td>
                  <td>{row.score === null ? '–' : row.score.toFixed(2)}</td>
                  <td>{row.delivery}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
