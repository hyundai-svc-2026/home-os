import type { AdminNotice, NoticePatch } from '../api/types'
import { fromLocalInput, toLocalInput } from '../lib/format'

export type Draft = {
  title: string
  type: string
  topic: string
  start: string
  end: string
  actionNeeded: boolean
  alternative: string
  deadlineNote: string
}

export function toDraft(notice: AdminNotice): Draft {
  return {
    title: notice.title,
    type: notice.type,
    topic: notice.topic,
    start: toLocalInput(notice.start),
    end: toLocalInput(notice.end),
    actionNeeded: notice.actionNeeded,
    alternative: notice.alternative ?? '',
    deadlineNote: notice.deadline.note ?? '',
  }
}

export function draftChanges(notice: AdminNotice, draft: Draft): NoticePatch {
  const original = toDraft(notice)
  const patch: NoticePatch = {}
  if (draft.title !== original.title) patch.title = draft.title
  if (draft.type !== original.type) patch.type = draft.type
  if (draft.topic !== original.topic) patch.topic = draft.topic
  if (draft.start !== original.start) patch.start = fromLocalInput(draft.start)
  if (draft.end !== original.end) patch.end = fromLocalInput(draft.end)
  if (draft.actionNeeded !== original.actionNeeded) patch.actionNeeded = draft.actionNeeded
  if (draft.alternative !== original.alternative) patch.alternative = draft.alternative.trim() || null
  if (draft.deadlineNote !== original.deadlineNote) patch.deadline = { ...notice.deadline, note: draft.deadlineNote.trim() || null }
  return patch
}
