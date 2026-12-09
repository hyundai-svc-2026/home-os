import type { Device, DeviceClass, Proposal } from '../api/types'
import { formatMonthDay, formatTime } from '../lib/format'
import { joinNames, withParticle } from '../lib/korean'
import { SETTINGS } from '../demo/seed'

export const CLASS_LABEL: Record<DeviceClass, string> = {
  발열: '열이 나는 기기',
  '상시 가동': '항상 켜 두는 기기',
  일반: '그 밖의 기기',
  미분류: '아직 모르는 기기',
}

export const ASK_OPTIONS: { label: string; deviceClass: DeviceClass }[] = [
  { label: '히터·난방기', deviceClass: '발열' },
  { label: '고데기·다리미', deviceClass: '발열' },
  { label: '항상 켜 두는 기기', deviceClass: '상시 가동' },
  { label: '기타', deviceClass: '일반' },
]

export function deviceName(devices: Device[] | undefined, id: string): string {
  return devices?.find((device) => device.id === id)?.label ?? id
}

export function watts(value: number | null): string {
  return value === null ? '–' : `${Math.round(value)}W`
}

export function deviceStateText(device: Device): string {
  if (device.protected || device.class === '상시 가동' || device.state === '건드리지 않음') return '건드리지 않음'
  if (device.state === '묻지 않음') return device.muteUntil ? `묻지 않음 · ${formatMonthDay(device.muteUntil)}까지` : '묻지 않음'
  if (device.state === '매번 확인') return device.onReturn ? '매번 확인 · 귀가 전 켜기' : '외출할 때마다 확인'
  return '켜져 있으면 외출할 때 여쭤봐요'
}

export function excludedText(name: string, reason: string): string {
  const subject = withParticle(name, '은', '는')
  if (reason.startsWith('상시 가동')) return `${subject} 항상 켜 두는 기기라 건드리지 않아요`
  if (reason.startsWith('발열')) return `${subject} 열이 나는 기기라 원격으로 켜지 않아요`
  if (reason.startsWith('묻지 않음')) return `${subject} 당분간 여쭤보지 않기로 해서 그대로 둬요`
  return `${name}: ${reason}`
}

const LEAVE_TEXT: Record<string, string> = {
  출차: '차량이 주차장을 나갔고',
  '외출 버튼': '외출 버튼을 누르셨고',
  '엘리베이터 호출': '엘리베이터를 부르셨고',
}

export function whyText(proposal: Proposal, at: string): string {
  if (proposal.trigger === '귀가 준비') return `${formatTime(at)}에 차량이 들어왔고, 귀가 전에 켜 두기로 한 기기가 꺼져 있었어요.`
  if (proposal.trigger === '장기 부재') return '외출하신 뒤 하루가 지나도록 귀가 신호가 없었어요.'
  const leave = LEAVE_TEXT[proposal.trigger] ?? '외출하셨고'
  if (proposal.ask) return `${formatTime(at)}에 ${leave}, 아직 모르는 기기가 높은 전력으로 켜져 있어요.`
  return `${formatTime(at)}에 ${leave}, 외출할 때마다 확인하기로 한 기기가 켜져 있었어요.`
}

export function usageLine(proposal: Proposal, devices: Device[] | undefined): string | null {
  if (!devices || proposal.state !== '승인 대기') return null
  const using = proposal.steps
    .filter((step) => step.command === 'off')
    .map((step) => devices.find((device) => device.id === step.device))
    .filter((device): device is Device => device !== undefined && device.switch === 'on')
  if (using.length === 0) return null
  const usage = using.map((device) => `${device.label} ${watts(device.power)}`).join(', ')
  if (proposal.trigger === '장기 부재') return `${usage}를 계속 쓰고 있어요`
  if (proposal.ask) return `${usage} 사용 중`
  return `외출하시는 것 같아요 · ${usage} 사용 중`
}

export function resultTitle(proposal: Proposal, devices: Device[] | undefined): string {
  const done = proposal.stepResults.filter((step) => step.confirmed)
  const names = joinNames([...new Set(done.map((step) => deviceName(devices, step.device)))])
  if (done.length === 0) return proposal.state === '승인됨' ? '처리하고 있어요' : '처리하지 못했어요'
  const verb = done.every((step) => step.command === 'off') ? '껐습니다' : done.every((step) => step.command === 'on') ? '켰습니다' : '처리했습니다'
  return `${withParticle(names, '을', '를')} ${verb}`
}

export function expiryMinutes(proposal: Proposal, at: string): number | null {
  const minutes = Math.round((Date.parse(proposal.expiresAt) - Date.parse(at)) / 60_000)
  return minutes > 0 && minutes <= 120 ? minutes : null
}

export function proposedAt(proposal: Proposal): string {
  return new Date(Date.parse(proposal.expiresAt) - SETTINGS.proposal.decisionMinutes * 60_000).toISOString()
}

export function withoutAsk(proposal: Proposal): string {
  if (!proposal.ask) return proposal.message
  const suffix = ` ${proposal.ask.message}`
  return proposal.message.endsWith(suffix) ? proposal.message.slice(0, -suffix.length) : proposal.message
}
