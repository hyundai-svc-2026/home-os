const HANGUL_START = 0xac00
const HANGUL_END = 0xd7a3

function hasFinalConsonant(word: string): boolean {
  const code = word.trim().codePointAt(word.trim().length - 1) ?? 0
  if (code < HANGUL_START || code > HANGUL_END) return false
  return (code - HANGUL_START) % 28 !== 0
}

export function withParticle(word: string, withFinal: string, withoutFinal: string): string {
  return word + (hasFinalConsonant(word) ? withFinal : withoutFinal)
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).map((name) => withParticle(name, '과', '와')).join(' ')} ${names.at(-1)}`
}
