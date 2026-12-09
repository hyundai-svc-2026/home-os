const KST = 'Asia/Seoul'

const timeFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, hour: '2-digit', minute: '2-digit', hour12: false })
const dateFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, month: 'long', day: 'numeric', weekday: 'short' })

export const formatTime = (iso: string) => timeFormat.format(new Date(iso))

export const formatDate = (iso: string) => dateFormat.format(new Date(iso))

const inputFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: KST,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export const toLocalInput = (iso: string | null) => (iso ? inputFormat.format(new Date(iso)).replace(' ', 'T') : '')

export const fromLocalInput = (value: string) => (value ? `${value}:00+09:00` : null)

const longDateFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, month: 'long', day: 'numeric', weekday: 'long' })
const monthDayFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, month: 'long', day: 'numeric' })
const dayKeyFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: KST, year: 'numeric', month: '2-digit', day: '2-digit' })

export const formatLongDate = (iso: string) => longDateFormat.format(new Date(iso))

export const formatMonthDay = (iso: string) => monthDayFormat.format(new Date(iso))

const dayKey = (iso: string) => dayKeyFormat.format(new Date(iso))

export function relativeDay(iso: string, nowIso: string): string {
  const days = Math.round((Date.parse(dayKey(iso)) - Date.parse(dayKey(nowIso))) / 86_400_000)
  if (days === 0) return '오늘'
  if (days === 1) return '내일'
  if (days === -1) return '어제'
  return formatMonthDay(iso)
}

export function whenLabel(iso: string, nowIso: string): string {
  const seconds = (Date.parse(nowIso) - Date.parse(iso)) / 1000
  return seconds >= 0 && seconds < 120 ? '방금' : formatTime(iso)
}

const slashFormat = new Intl.DateTimeFormat('en-US', { timeZone: KST, month: 'numeric', day: '2-digit' })

export const formatSlashDate = (iso: string) => {
  const parts = slashFormat.formatToParts(new Date(iso))
  const month = parts.find((part) => part.type === 'month')!.value
  const day = parts.find((part) => part.type === 'day')!.value
  return `${month}/${day}`
}

export function dayTag(iso: string, nowIso: string): string {
  const relative = relativeDay(iso, nowIso)
  return relative === formatMonthDay(iso) ? formatSlashDate(iso) : relative
}

const spokenTimeFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })

export function formatSpokenDateTime(iso: string): string {
  const parts = spokenTimeFormat.formatToParts(new Date(iso))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  const minute = Number(part('minute'))
  return `${formatLongDate(iso)} ${part('dayPeriod')} ${part('hour')}시${minute ? ` ${minute}분` : ''}`
}
