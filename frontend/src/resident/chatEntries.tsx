import type { Chat, ChatGround } from '../api/types'
import type { ChatEntry } from './ChatView'

export function answerEntries(chat: Chat, groundName: (ground: ChatGround) => string): ChatEntry[] {
  return [
    { id: `${chat.id}-q`, from: 'me', body: chat.question },
    {
      id: `${chat.id}-a`,
      from: 'bot',
      body: (
        <>
          <p>{chat.answer}</p>
          {chat.inquiryId && <p>답변이 오면 알려드릴게요.</p>}
          {chat.grounds.map((ground) => (
            <p key={`${ground.kind}-${ground.id}`} className="bubble__ground">
              근거 · {groundName(ground)}
            </p>
          ))}
        </>
      ),
    },
  ]
}
