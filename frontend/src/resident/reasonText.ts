import type { JudgmentStep, ResidentNotice } from '../api/types'

export type ReasonRow = { label: string; text: string; highlight: boolean }

const resultOf = (steps: JudgmentStep[], name: string) => steps.find((step) => step.name === name)?.result ?? ''

function targetText(notice: ResidentNotice, result: string): string {
  if (!notice.judgment.isTarget) return '우리 집은 대상이 아니에요'
  if (result.startsWith('전체 세대')) return '전체 세대라 우리 집도 포함돼요'
  return `${result.replace(/ 대상$/, '')} 대상이라 우리 집도 포함돼요`
}

function timingText(notice: ResidentNotice, result: string): string {
  const { delivery } = notice.judgment
  if (delivery === '즉시') {
    if (notice.actionNeeded) return '준비할 일이 있어 바로 알려드렸어요'
    if (notice.deadline.firstCome) return '선착순이라 아침 브리핑까지 기다리지 않고 바로 보냈어요'
    return '마감이 가까워 아침 브리핑까지 기다리지 않고 바로 보냈어요'
  }
  if (delivery === '아침 브리핑') {
    if (result.includes('처음 보는 주제')) return '처음 보는 주제라 아침 브리핑에서 먼저 여쭤봤어요'
    return '급하지 않아 아침 브리핑으로 모아 보냈어요'
  }
  return '알림 없이 게시판에만 올려 두었어요'
}

export function reasonRows(notice: ResidentNotice): ReasonRow[] {
  const { steps } = notice.judgment
  const rows: ReasonRow[] = [{ label: '대상', text: targetText(notice, resultOf(steps, '대상')), highlight: false }]
  if (resultOf(steps, '준비할 일') === '있음') rows.push({ label: '준비', text: '우리 집이 준비할 일이 있는 공지예요', highlight: false })
  if (resultOf(steps, '그만 받는 주제') === '그만 받는 주제') rows.push({ label: '주제', text: '그만 받기로 한 주제예요', highlight: false })
  const interest = resultOf(steps, '관심 매칭')
  if (notice.judgment.interest && interest.includes(' · ')) {
    rows.push({ label: '관심', text: `${interest.split(' · ')[0]} 소식을 받고 계세요`, highlight: false })
  }
  if (notice.judgment.isTarget) rows.push({ label: '시점', text: timingText(notice, resultOf(steps, '점수와 전달')), highlight: true })
  return rows
}
