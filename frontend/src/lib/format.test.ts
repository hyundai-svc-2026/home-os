import { describe, expect, it } from 'vitest'
import { formatLongDate, formatTime, fromLocalInput, relativeDay, toLocalInput, whenLabel } from './format'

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

describe('relative labels', () => {
  it('names the day relative to now in Korea time', () => {
    expect(relativeDay('2026-12-10T10:30:00+09:00', '2026-12-09T23:50:00+09:00')).toBe('내일')
    expect(relativeDay('2026-12-09T22:00:00+09:00', '2026-12-09T07:30:00+09:00')).toBe('오늘')
    expect(relativeDay('2026-12-20T14:00:00+09:00', '2026-12-09T07:30:00+09:00')).toBe('12월 20일')
  })

  it('says 방금 for the last two minutes', () => {
    expect(whenLabel('2026-12-09T19:05:00+09:00', '2026-12-09T19:05:40+09:00')).toBe('방금')
    expect(whenLabel('2026-12-09T19:00:00+09:00', '2026-12-09T19:05:40+09:00')).toBe('19:00')
  })

  it('formats the long date with the weekday', () => {
    expect(formatLongDate('2026-12-09T07:30:00+09:00')).toBe('12월 9일 수요일')
  })
})
