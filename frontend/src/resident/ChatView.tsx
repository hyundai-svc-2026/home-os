import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp } from 'lucide-react'

export type ChatEntry = { id: string; from: 'bot' | 'me'; body: ReactNode; pending?: boolean }

export type ChatChip = { label: string; onPick: () => void }

type ChatViewProps = {
  entries: ChatEntry[]
  chips: ChatChip[]
  busy: boolean
  placeholder: string
  footnote: string
  inputLabel: string
  onAsk: (text: string) => void
}

export function ChatView({ entries, chips, busy, placeholder, footnote, inputLabel, onAsk }: ChatViewProps) {
  const [text, setText] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const question = text.trim()
    if (!question) return
    setText('')
    onAsk(question)
  }

  return (
    <>
      <ol className="chat" aria-live="polite">
        {entries.map((entry) => (
          <li key={entry.id} className={`bubble bubble--${entry.from}${entry.pending ? ' bubble--pending' : ''}`}>
            {entry.body}
          </li>
        ))}
      </ol>
      {chips.length > 0 && (
        <div className="chip-row chip-row--outline">
          {chips.map((chip) => (
            <button key={chip.label} type="button" className="chip chip--outline" disabled={busy} onClick={chip.onPick}>
              {chip.label}
            </button>
          ))}
        </div>
      )}
      <form className="chat-input" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="chat-input">
          {inputLabel}
        </label>
        <input id="chat-input" className="chat-input__field" value={text} onChange={(event) => setText(event.target.value)} placeholder={placeholder} disabled={busy} />
        <button type="submit" className="send-button" aria-label="보내기" disabled={busy || !text.trim()}>
          <ArrowUp size={20} strokeWidth={2.2} aria-hidden="true" />
        </button>
        <p className="chat-input__note">{footnote}</p>
      </form>
    </>
  )
}
