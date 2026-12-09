import { describe, expect, it } from 'vitest'
import { actionFeedback, actionLabel } from './labels'

describe('actionLabel', () => {
  it('names approval by what will happen to the devices', () => {
    expect(actionLabel({ steps: [{ device: 'plug-A', command: 'off' }, { device: 'plug-C', command: 'off' }] }, '승인')).toBe('꺼 주세요')
    expect(actionLabel({ steps: [{ device: 'plug-C', command: 'on' }] }, '승인')).toBe('켜 주세요')
    expect(actionLabel({ steps: [{ device: 'plug-A', command: 'off' }, { device: 'plug-A', command: 'on' }] }, '승인')).toBe('그렇게 해 주세요')
  })

  it('keeps the other actions as the backend names them', () => {
    expect(actionLabel({ steps: [] }, '집에 있어요')).toBe('집에 있어요')
  })
})

describe('actionFeedback', () => {
  it('shows the interest change caused by signing up', () => {
    const text = actionFeedback({
      noticeId: 'N-009',
      action: '신청',
      applied: true,
      mutedTopics: [],
      interest: {
        id: 'I-001',
        field: '어린이 프로그램',
        topic: '아이 프로그램',
        source: '대화',
        strength: 1,
        state: '활성',
        lastReactedAt: '2026-12-09T12:30:08+09:00',
        history: [{ event: '신청', delta: 0.2, strength: 1, noticeId: 'N-009', at: '2026-12-09T12:30:08+09:00' }],
      },
    })

    expect(text).toBe('신청했어요 · 아이 프로그램 관심도 +0.2 (1.0)')
  })

  it('omits the interest line when the action changed no interest', () => {
    expect(actionFeedback({ noticeId: 'N-002', action: '관심 없음', applied: true, mutedTopics: ['주민 행사'], interest: null })).toBe(
      '앞으로 비슷한 소식은 보내지 않을게요',
    )
  })
})
