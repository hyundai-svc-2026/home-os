import type { Device, DeviceClass, Proposal } from '../api/types'
import { formatMonthDay, formatTime } from '../lib/format'
import { joinNames, withParticle } from '../lib/korean'
import { SETTINGS } from '../demo/seed'

export const ASK_OPTIONS: { label: string; deviceClass: DeviceClass }[] = [
  { label: '히터나 난방기', deviceClass: '발열' },
  { label: '고데기나 다리미', deviceClass: '발열' },
  { label: '항상 켜 두는 기기', deviceClass: '상시 가동' },
  { label: '기타', deviceClass: '일반' },
]

export function deviceName(devices: Device[] | undefined, id: string): string {
  return devices?.find((device) => device.id === id)?.label ?? id
}

export function watts(value: number | null): string {
  return value === null ? '–' : `${Math.round(value).toLocaleString('ko-KR')}W`
}

export function deviceStateText(device: Device): string {
  if (device.protected || device.class === '상시 가동' || device.state === '건드리지 않음') return '건드리지 않음'
  if (device.state === '묻지 않음') return device.muteUntil ? `묻지 않음 · ${formatMonthDay(device.muteUntil)}까지` : '묻지 않음'
  if (device.state === '매번 확인') return device.onReturn ? '매번 확인 · 귀가 전 켜기' : '외출할 때마다 확인'
  return '켜져 있으면 외출할 때 여쭤봐요'
}

export function excludedText(name: string, reason: string): string {
  const subject = withParticle(name, '은', '는')
  if (reason.startsWith('상시 가동')) return `${subject} 상시 가동 기기라 그대로 둬요`
  if (reason.startsWith('발열')) return `${subject} 발열 기기라 원격으로 켜지 않아요`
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

function onDevices(proposal: Proposal, devices: Device[], command: 'on' | 'off'): Device[] {
  return proposal.steps
    .filter((step) => step.command === command)
    .map((step) => devices.find((device) => device.id === step.device))
    .filter((device): device is Device => device !== undefined)
}

export function usageLine(proposal: Proposal, devices: Device[] | undefined): string | null {
  if (!devices || proposal.state !== '승인 대기') return null
  const using = onDevices(proposal, devices, 'off').filter((device) => device.switch === 'on')
  if (using.length === 0 || (!proposal.ask && proposal.trigger !== '장기 부재')) return null
  const total = using.reduce((sum, device) => sum + (device.power ?? 0), 0)
  return `지금 ${watts(total)}를 쓰고 있어요`
}

const PROPOSAL_LABEL: Record<string, string> = {
  출차: '출차를 확인했어요',
  '귀가 준비': '입차를 확인했어요',
  '외출 버튼': '외출 버튼을 누르셨어요',
  '엘리베이터 호출': '엘리베이터를 부르셨어요',
  '장기 부재': '집이 오래 비어 있어요',
  '정전 점검': '정전 점검이 있어요',
}

export function proposalLabel(proposal: Proposal): string {
  if (proposal.ask) return '처음 보는 기기예요'
  return PROPOSAL_LABEL[proposal.trigger] ?? '확인해 주세요'
}

export function proposalTitle(proposal: Proposal, devices: Device[] | undefined): string {
  if (!devices) return proposal.message
  const off = onDevices(proposal, devices, 'off').map((device) => device.label)
  const on = onDevices(proposal, devices, 'on').map((device) => device.label)
  if (on.length > 0 && off.length === 0) return `곧 도착하시네요.
${withParticle(joinNames(on), '을', '를')} 다시 켜 둘까요?`
  if (off.length === 0) return proposal.message
  const names = joinNames(off)
  if (proposal.trigger === '장기 부재') return `집을 비우신 지 하루가 지났어요.
${withParticle(names, '을', '를')} 꺼 둘까요?`
  return `${withParticle(names, '이', '가')} ${proposal.ask ? '아직 ' : ''}켜져 있어요.
꺼 드릴까요?`
}

export function resultTitle(proposal: Proposal, devices: Device[] | undefined): string {
  const done = proposal.stepResults.filter((step) => step.confirmed)
  const names = joinNames([...new Set(done.map((step) => deviceName(devices, step.device)))])
  if (done.length === 0) return proposal.state === '승인됨' ? '처리하고 있어요' : '처리하지 못했어요'
  const verb = done.every((step) => step.command === 'off') ? '껐어요' : done.every((step) => step.command === 'on') ? '켰어요' : '처리했어요'
  return `${withParticle(names, '을', '를')} ${verb}`
}

export function resultCheck(proposal: Proposal): string {
  if (proposal.stepResults.some((step) => !step.confirmed)) return '일부 기기를 처리하지 못했어요'
  return proposal.stepResults.every((step) => step.command === 'off') ? '꺼진 것을 다시 확인했어요' : '켜진 것을 다시 확인했어요'
}

export function keptText(name: string, reason: string): string {
  const subject = withParticle(name, '은', '는')
  if (reason.startsWith('발열')) return `${subject} 발열 기기라 원격으로 켜지 않았어요`
  return `${subject} 켜진 채로 두었어요`
}

export function proposedAt(proposal: Proposal): string {
  return new Date(Date.parse(proposal.expiresAt) - SETTINGS.proposal.decisionMinutes * 60_000).toISOString()
}
