import { describe, expect, it } from 'vitest'
import type { Device, Proposal } from '../api/types'
import { deviceStateText, excludedText, keptText, proposalLabel, proposalTitle, proposedAt, resultCheck, resultTitle, usageLine, whyText } from './deviceText'

const device: Device = {
  id: 'plug-C',
  label: '셋톱박스',
  class: '일반',
  state: '매번 확인',
  muteUntil: null,
  lastPower: 15,
  onReturn: false,
  switch: 'on',
  power: 15,
  protected: false,
  onboardingPending: false,
}

const proposal: Proposal = {
  id: 'PR-001',
  household: '103-804',
  trigger: '출차',
  noticeId: null,
  message: '',
  reason: '',
  state: '처리 완료',
  expiresAt: '2026-12-09T08:40:02+09:00',
  steps: [],
  excluded: [],
  ask: null,
  actions: [],
  followUps: [],
  result: null,
  resultAt: null,
  stepResults: [
    { device: 'plug-A', command: 'off', confirmed: true, error: null, at: '2026-12-09T08:12:00+09:00' },
    { device: 'plug-C', command: 'off', confirmed: true, error: null, at: '2026-12-09T08:12:00+09:00' },
  ],
}

describe('deviceText', () => {
  it('describes how each device is handled', () => {
    expect(deviceStateText(device)).toBe('외출할 때마다 확인')
    expect(deviceStateText({ ...device, onReturn: true })).toBe('매번 확인 · 귀가 전 켜기')
    expect(deviceStateText({ ...device, state: '묻지 않음', muteUntil: '2027-01-07T08:10:00+09:00' })).toBe('묻지 않음 · 1월 7일까지')
    expect(deviceStateText({ ...device, class: '상시 가동', protected: true })).toBe('건드리지 않음')
  })

  it('turns the backend reasons into sentences', () => {
    expect(excludedText('공유기', '상시 가동 또는 건드리지 않음')).toBe('공유기는 상시 가동 기기라 그대로 둬요')
    expect(excludedText('전기히터', '발열 기기는 원격으로 켜지 않음')).toBe('전기히터는 발열 기기라 원격으로 켜지 않아요')
    expect(keptText('공유기', '상시 가동 또는 건드리지 않음')).toBe('공유기는 켜진 채로 두었어요')
    expect(keptText('전기히터', '발열 기기는 원격으로 켜지 않음')).toBe('전기히터는 발열 기기라 원격으로 켜지 않았어요')
  })

  it('names what was done and why', () => {
    const devices = [
      { ...device, id: 'plug-A', label: '전기히터' },
      device,
    ]
    expect(resultTitle(proposal, devices)).toBe('전기히터와 셋톱박스를 껐어요')
    expect(resultCheck(proposal)).toBe('꺼진 것을 다시 확인했어요')
    expect(proposedAt(proposal)).toBe('2026-12-08T23:10:02.000Z')
    expect(whyText(proposal, proposedAt(proposal))).toBe('08:10에 차량이 주차장을 나갔고, 외출할 때마다 확인하기로 한 기기가 켜져 있었어요.')
  })

  it('writes the proposal title from the devices it will touch', () => {
    const devices = [{ ...device, id: 'plug-A', label: '전기히터' }, device, { ...device, id: 'plug-D', label: '거실 콘센트 2', power: 1200 }]
    const waiting: Proposal = { ...proposal, state: '승인 대기', stepResults: [], steps: [{ device: 'plug-A', command: 'off' }, { device: 'plug-C', command: 'off' }] }

    expect(proposalLabel(waiting)).toBe('출차를 확인했어요')
    expect(proposalTitle(waiting, devices)).toBe('전기히터와 셋톱박스가 켜져 있어요.\n꺼 드릴까요?')
    expect(proposalTitle(waiting, undefined)).toBe(waiting.message)
    expect(usageLine(waiting, devices)).toBeNull()

    const unknown = { ...waiting, steps: [{ device: 'plug-D', command: 'off' as const }], ask: { device: 'plug-D', message: '어떤 기기인가요?' } }
    expect(proposalLabel(unknown)).toBe('처음 보는 기기예요')
    expect(proposalTitle(unknown, devices)).toBe('거실 콘센트 2가 아직 켜져 있어요.\n꺼 드릴까요?')
    expect(usageLine(unknown, devices)).toBe('지금 1,200W를 쓰고 있어요')

    const coming = { ...waiting, trigger: '귀가 준비', steps: [{ device: 'plug-C', command: 'on' as const }] }
    expect(proposalLabel(coming)).toBe('입차를 확인했어요')
    expect(proposalTitle(coming, devices)).toBe('곧 도착하시네요.\n셋톱박스를 다시 켜 둘까요?')

    const away = { ...waiting, trigger: '장기 부재', steps: [{ device: 'plug-C', command: 'off' as const }] }
    expect(proposalTitle(away, devices)).toBe('집을 비우신 지 하루가 지났어요.\n셋톱박스를 꺼 둘까요?')
    expect(usageLine(away, devices)).toBe('지금 15W를 쓰고 있어요')
  })
})
