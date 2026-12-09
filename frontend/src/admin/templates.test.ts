import { beforeEach, describe, expect, it } from 'vitest'
import { CLOSING, EMPTY_DRAFT, GREETING, clearDraft, composeText, loadDraft, saveDraft } from './templates'

beforeEach(() => localStorage.clear())

describe('templates', () => {
  it('wraps the written body with the office greeting and closing', () => {
    expect(composeText({ template: '공사 점검', title: ' B2 공사 ', body: '\n12일 하루 막힙니다.\n' })).toBe(
      ['B2 공사', GREETING, '12일 하루 막힙니다.', CLOSING].join('\n\n'),
    )
  })

  it('keeps the draft between visits and ignores broken storage', () => {
    saveDraft(localStorage, { template: '단수 정전', title: '단수', body: '오전 10시' })
    expect(loadDraft(localStorage)).toEqual({ template: '단수 정전', title: '단수', body: '오전 10시' })

    localStorage.setItem('home-os.admin.draft', '{"template":"없는 템플릿","title":"","body":""}')
    expect(loadDraft(localStorage)).toEqual(EMPTY_DRAFT)
    localStorage.setItem('home-os.admin.draft', 'not json')
    expect(loadDraft(localStorage)).toEqual(EMPTY_DRAFT)

    clearDraft(localStorage)
    expect(localStorage.getItem('home-os.admin.draft')).toBeNull()
  })
})
