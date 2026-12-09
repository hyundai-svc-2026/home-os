import type { NoticeAction, NoticeActionResult, Proposal, ProposalAction } from '../api/types'

export function approveLabel(proposal: Pick<Proposal, 'steps'>): string {
  const commands = new Set(proposal.steps.map((step) => step.command))
  if (commands.size === 1 && commands.has('off')) return '꺼 주세요'
  if (commands.size === 1 && commands.has('on')) return '켜 주세요'
  return '그렇게 해 주세요'
}

export function actionLabel(proposal: Pick<Proposal, 'steps'>, action: ProposalAction): string {
  return action === '승인' ? approveLabel(proposal) : action
}

const DONE_LABEL: Partial<Record<NoticeAction, string>> = {
  신청: '신청했어요',
  '관심 없음': '앞으로 비슷한 소식은 보내지 않을게요',
  '계속 받기': '앞으로 이런 소식도 알려 드릴게요',
}

export function actionFeedback(result: NoticeActionResult): string {
  const base = DONE_LABEL[result.action] ?? ''
  const change = result.interest?.history.at(-1)
  if (!result.interest || !change || change.noticeId !== result.noticeId) return base
  const sign = change.delta >= 0 ? '+' : ''
  return `${base} · ${result.interest.topic} 관심도 ${sign}${change.delta.toFixed(1)} (${change.strength.toFixed(1)})`
}
