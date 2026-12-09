import { describe, expect, it } from 'vitest'
import type { ResidentNotice } from '../api/types'
import { scienceClass } from '../test/fixtures'
import { reasonRows } from './reasonText'

function withSteps(results: string[], judgment: Partial<ResidentNotice['judgment']>, notice: Partial<ResidentNotice> = {}): ResidentNotice {
  const names = ['대상', '준비할 일', '그만 받는 주제', '관심 매칭', '점수와 전달']
  return {
    ...scienceClass,
    ...notice,
    judgment: { ...scienceClass.judgment, ...judgment, steps: names.map((name, index) => ({ step: index + 1, name, result: results[index] })) },
  }
}

describe('reasonRows', () => {
  it('explains a first-come notice sent right away', () => {
    expect(reasonRows(scienceClass)).toEqual([
      { label: '대상', text: '전체 세대라 우리 집도 포함돼요', highlight: false },
      { label: '관심', text: '아이 프로그램 소식을 받고 계세요', highlight: false },
      { label: '시점', text: '선착순이라 아침 브리핑까지 기다리지 않고 바로 보냈어요', highlight: true },
    ])
  })

  it('explains a notice that needs the household to prepare', () => {
    const disinfection = withSteps(['103동 대상', '있음', '해당 없음', '해당 없음', '즉시 알림 · 입주민 준비 필요'], { interest: null, delivery: '즉시' }, { actionNeeded: true })
    expect(reasonRows(disinfection).map((row) => row.text)).toEqual([
      '103동 대상이라 우리 집도 포함돼요',
      '우리 집이 준비할 일이 있는 공지예요',
      '준비할 일이 있어 바로 알려드렸어요',
    ])
  })

  it('explains briefing, first-seen and board-only notices', () => {
    const briefing = withSteps(['전체 세대 대상', '없음', '아님', '운동 · 보통 · 요가 강좌', '0.48 · 아침 브리핑'], { delivery: '아침 브리핑' })
    expect(reasonRows(briefing).at(-1)?.text).toBe('급하지 않아 아침 브리핑으로 모아 보냈어요')

    const firstSeen = withSteps(['전체 세대 대상', '없음', '아님', '해당 없음', '아침 브리핑 · 처음 보는 주제'], { interest: null, delivery: '아침 브리핑' })
    expect(reasonRows(firstSeen).map((row) => row.label)).toEqual(['대상', '시점'])
    expect(reasonRows(firstSeen).at(-1)?.text).toBe('처음 보는 주제라 아침 브리핑에서 먼저 여쭤봤어요')

    const muted = withSteps(['전체 세대 대상', '없음', '그만 받는 주제', '해당 없음', '해당 없음'], { interest: null, delivery: '게시판' })
    expect(reasonRows(muted).map((row) => row.text)).toEqual(['전체 세대라 우리 집도 포함돼요', '그만 받기로 한 주제예요', '알림 없이 게시판에만 올려 두었어요'])

    const other = withSteps(['대상 아님', '해당 없음', '해당 없음', '해당 없음', '해당 없음'], { isTarget: false, interest: null, delivery: '게시판' })
    expect(reasonRows(other)).toEqual([{ label: '대상', text: '우리 집은 대상이 아니에요', highlight: false }])
  })
})
