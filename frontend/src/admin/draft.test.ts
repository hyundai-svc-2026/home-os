import { describe, expect, it } from 'vitest'
import type { AdminNotice } from '../api/types'
import { draftChanges, toDraft } from './draft'

const notice: AdminNotice = {
  id: 'N-008',
  source: '글',
  original: '12월 9일 09:00–22:00 지하 2층 C구역 보수 공사로 해당 구역에 주차할 수 없습니다. B구역을 이용하세요.',
  originalUrl: null,
  revision: 1,
  activeVersion: null,
  publishedAt: null,
  status: '검토 중',
  title: '지하 2층 C구역 보수 공사',
  type: '주차 구역 공사',
  topic: '시설·공사',
  start: '2026-12-09T09:00:00+09:00',
  end: '2026-12-09T22:00:00+09:00',
  target: { dong: '', lines: [] },
  timetable: [],
  actionNeeded: true,
  deadline: { at: null, firstCome: false, note: null },
  place: 'G-PARK',
  alternative: 'B구역을 이용하세요.',
  deliveries: [],
}

describe('draftChanges', () => {
  it('sends nothing when the draft is untouched', () => {
    expect(draftChanges(notice, toDraft(notice))).toEqual({})
  })

  it('sends only the edited fields in the API format', () => {
    const draft = { ...toDraft(notice), end: '2026-12-09T21:00', alternative: '  ', deadlineNote: '선착순 20명' }

    expect(draftChanges(notice, draft)).toEqual({
      end: '2026-12-09T21:00:00+09:00',
      alternative: null,
      deadline: { at: null, firstCome: false, note: '선착순 20명' },
    })
  })
})
