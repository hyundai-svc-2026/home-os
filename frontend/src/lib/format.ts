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
