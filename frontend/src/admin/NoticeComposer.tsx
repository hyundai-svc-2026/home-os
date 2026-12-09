import { useEffect, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { api } from '../api/client'
import type { NoticeSource } from '../api/types'
import { sourceOf } from './draft'
import { CLOSING, GREETING, TEMPLATES, clearDraft, composeText, loadDraft, saveDraft, type ComposeDraft } from './templates'

const SOURCES: NoticeSource[] = ['글', '사진', 'PDF']

export const SUGGEST_DELAY_MS = 800

type Suggestion = { key: string; text: string }

const draftKey = (draft: ComposeDraft) => JSON.stringify([draft.template, draft.title, draft.body])

function useContinuation(draft: ComposeDraft, enabled: boolean) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const [failed, setFailed] = useState(false)
  const key = draftKey(draft)
  const empty = !draft.title.trim() && !draft.body.trim()

  useEffect(() => {
    if (!enabled || empty) return
    let active = true
    const timer = window.setTimeout(() => {
      api.suggestContinuation(draft.template, draft.title, draft.body).then(
        ({ suggestion: text }) => {
          if (!active) return
          setFailed(false)
          setSuggestion(text ? { key, text } : null)
        },
        () => {
          if (active) setFailed(true)
        },
      )
    }, SUGGEST_DELAY_MS)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [enabled, empty, key, draft.template, draft.title, draft.body])

  const current = enabled && suggestion?.key === key ? suggestion.text : null
  return { suggestion: current, failed: enabled && !empty && failed }
}

const ACCEPT: Record<Exclude<NoticeSource, '글'>, string> = {
  사진: 'image/jpeg,image/png',
  PDF: 'application/pdf',
}

function FileDrop({ source, file, onPick }: { source: Exclude<NoticeSource, '글'>; file: File | null; onPick: (file: File | undefined) => void }) {
  const [dragging, setDragging] = useState(false)
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    onPick(event.dataTransfer.files[0])
  }
  return (
    <label
      className={`dropzone${dragging ? ' dropzone--over' : ''}`}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <span className="dropzone__title">{file ? file.name : `공고 ${source === '사진' ? '사진' : 'PDF'}을 끌어다 놓으세요`}</span>
      <span className="admin__hint">{file ? '올릴 준비가 됐어요' : '하던 대로 올리면 AI가 읽어요'}</span>
      <span className="admin-button admin-button--secondary">파일 선택</span>
      <input className="visually-hidden" type="file" accept={ACCEPT[source]} aria-label="공고 파일" onChange={(event) => onPick(event.target.files?.[0])} />
    </label>
  )
}

export function NoticeComposer({ onRegistered }: { onRegistered: (id: string) => void }) {
  const [source, setSource] = useState<NoticeSource>('글')
  const [draft, setDraft] = useState<ComposeDraft>(() => loadDraft(localStorage))
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => saveDraft(localStorage, draft), [draft])
  const { suggestion, failed } = useContinuation(draft, source === '글' && !busy)

  const acceptSuggestion = () => {
    if (suggestion) setDraft({ ...draft, body: draft.body + suggestion })
  }

  const onBodyKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Tab' || event.shiftKey || !suggestion) return
    event.preventDefault()
    acceptSuggestion()
  }

  const template = TEMPLATES.find((item) => item.name === draft.template)!
  const ready = source === '글' ? draft.title.trim() !== '' && draft.body.trim() !== '' : file !== null

  const pick = (next: File | undefined) => {
    setError(null)
    if (next && sourceOf(next) !== source) {
      setFile(null)
      setError(source === '사진' ? 'JPEG·PNG 사진만 올릴 수 있어요.' : 'PDF만 올릴 수 있어요.')
      return
    }
    setFile(next ?? null)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const notice = await api.registerNotice(source, source === '글' ? composeText(draft) : file!)
      if (source === '글') {
        clearDraft(localStorage)
        setDraft({ ...draft, title: '', body: '' })
      }
      setFile(null)
      onRegistered(notice.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="panel composer" onSubmit={submit} aria-label="공지 쓰기">
      <div className="composer__sources" role="group" aria-label="공지 형식">
        {SOURCES.map((item) => (
          <button
            key={item}
            type="button"
            className="composer__source"
            aria-pressed={source === item}
            onClick={() => {
              setSource(item)
              setFile(null)
              setError(null)
            }}
          >
            {item}
          </button>
        ))}
      </div>

      {source === '글' ? (
        <div className="composer__paper">
          <div className="composer__templates" role="group" aria-label="템플릿">
            <span className="admin__hint">템플릿</span>
            {TEMPLATES.map((item) => (
              <button
                key={item.name}
                type="button"
                className="template-chip"
                aria-pressed={draft.template === item.name}
                onClick={() => setDraft({ ...draft, template: item.name })}
              >
                {item.name}
              </button>
            ))}
          </div>
          <label className="visually-hidden" htmlFor="notice-title">
            공지 제목
          </label>
          <input
            id="notice-title"
            className="composer__title"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="제목을 입력하세요"
          />
          <div className="composer__fixed">
            <span className="template-badge">템플릿</span>
            <p>{GREETING}</p>
          </div>
          <label className="visually-hidden" htmlFor="notice-body">
            공지 글
          </label>
          <textarea
            id="notice-body"
            className="composer__body"
            rows={6}
            value={draft.body}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
            onKeyDown={onBodyKey}
            placeholder={template.hint}
            aria-describedby="notice-suggestion"
          />
          <div id="notice-suggestion" className="composer__suggestion" aria-live="polite">
            {suggestion ? (
              <>
                <span className="composer__suggestion-text">{suggestion.trim()}</span>
                <button type="button" className="admin-button admin-button--secondary" onClick={acceptSuggestion}>
                  <kbd>Tab</kbd> 이어 쓰기
                </button>
              </>
            ) : (
              failed && <span className="admin__hint">AI 이어 쓰기 제안을 받지 못했어요. 그대로 계속 쓰셔도 돼요.</span>
            )}
          </div>
          <div className="composer__fixed">
            <span className="template-badge">템플릿</span>
            <p>{CLOSING}</p>
          </div>
        </div>
      ) : (
        <FileDrop source={source} file={file} onPick={pick} />
      )}

      <div className="composer__footer">
        <p className="admin__hint">{source === '글' ? '작성 중인 글은 자동으로 저장돼요' : '사진과 PDF는 AI가 읽고 정리해요'}</p>
        <button type="submit" className="admin-button admin-button--primary" disabled={busy || !ready}>
          {busy ? 'AI가 읽는 중' : 'AI로 정리하기'}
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
