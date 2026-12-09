import { describe, expect, it } from 'vitest'
import type { Device, Proposal } from '../api/types'
import { deviceStateText, excludedText, proposedAt, resultTitle, whyText } from './deviceText'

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
    expect(excludedText('공유기', '상시 가동 또는 건드리지 않음')).toBe('공유기는 항상 켜 두는 기기라 건드리지 않아요')
    expect(excludedText('전기히터', '발열 기기는 원격으로 켜지 않음')).toBe('전기히터는 열이 나는 기기라 원격으로 켜지 않아요')
  })

  it('names what was done and why', () => {
    const devices = [
      { ...device, id: 'plug-A', label: '전기히터' },
      device,
    ]
    expect(resultTitle(proposal, devices)).toBe('전기히터와 셋톱박스를 껐습니다')
    expect(proposedAt(proposal)).toBe('2026-12-08T23:10:02.000Z')
    expect(whyText(proposal, proposedAt(proposal))).toBe('08:10에 차량이 주차장을 나갔고, 외출할 때마다 확인하기로 한 기기가 켜져 있었어요.')
  })
})
