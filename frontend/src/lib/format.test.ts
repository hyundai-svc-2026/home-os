import { describe, expect, it } from 'vitest'
import { formatTime, fromLocalInput, toLocalInput } from './format'

describe('format', () => {
  it('shows times in Korean time whatever the offset', () => {
    expect(formatTime('2026-12-08T23:10:00Z')).toBe('08:10')
  })

  it('round-trips datetime-local values in Korean time', () => {
    expect(toLocalInput('2026-12-09T07:30:00+09:00')).toBe('2026-12-09T07:30')
    expect(fromLocalInput('2026-12-09T07:30')).toBe('2026-12-09T07:30:00+09:00')
    expect(toLocalInput(null)).toBe('')
    expect(fromLocalInput('')).toBeNull()
  })
})
