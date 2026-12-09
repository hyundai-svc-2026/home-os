export type SplitMessage = { title: string; sub: string | null }

function polite(sentence: string): string {
  return sentence.replace(/(있|없)습니다\.?$/, '$1어요').replace(/\.$/, '')
}

export function splitPlaceMessage(message: string): SplitMessage {
  const [first, ...rest] = message.trim().split(/(?<=[.!?])\s+/)
  const sub = rest.join(' ').replace(/\.$/, '')
  return { title: polite(first), sub: sub || null }
}
