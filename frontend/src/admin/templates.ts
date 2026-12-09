import type { NoticeTemplate } from '../api/types'

export const GREETING = '안녕하세요. 힐스테이트 ○○ 관리사무소입니다.'
export const CLOSING = '문의는 관리사무소(02-000-0000)로 연락 주세요. 감사합니다.'

export const TEMPLATES = [
  { name: '행사 모집', hint: '언제, 어디서, 누구를 대상으로 몇 명을 모집하는지 적어 주세요.' },
  { name: '공사 점검', hint: '어느 구역을 언제부터 언제까지 쓸 수 없는지, 대신 이용할 곳을 적어 주세요.' },
  { name: '단수 정전', hint: '대상 동과 시간, 미리 준비할 일을 적어 주세요.' },
  { name: '일반 안내', hint: '알릴 내용을 적어 주세요.' },
] as const satisfies readonly { name: NoticeTemplate; hint: string }[]

export type TemplateName = (typeof TEMPLATES)[number]['name']

export type ComposeDraft = { template: TemplateName; title: string; body: string }

export const EMPTY_DRAFT: ComposeDraft = { template: '행사 모집', title: '', body: '' }

const DRAFT_KEY = 'home-os.admin.draft'

export function loadDraft(storage: Storage): ComposeDraft {
  try {
    const stored: unknown = JSON.parse(storage.getItem(DRAFT_KEY) ?? 'null')
    if (stored && typeof stored === 'object' && 'title' in stored && 'body' in stored && 'template' in stored) {
      const { template, title, body } = stored as Record<string, unknown>
      const known = TEMPLATES.find((item) => item.name === template)
      if (known && typeof title === 'string' && typeof body === 'string') return { template: known.name, title, body }
    }
  } catch {
    return EMPTY_DRAFT
  }
  return EMPTY_DRAFT
}

export function saveDraft(storage: Storage, draft: ComposeDraft) {
  storage.setItem(DRAFT_KEY, JSON.stringify(draft))
}

export function clearDraft(storage: Storage) {
  storage.removeItem(DRAFT_KEY)
}

export function composeText(draft: ComposeDraft): string {
  return [draft.title.trim(), GREETING, draft.body.trim(), CLOSING].join('\n\n')
}
