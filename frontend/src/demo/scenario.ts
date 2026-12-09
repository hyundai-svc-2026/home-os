import { api } from '../api/client'
import { fixtureContent } from './fixtures'

export const HOUSEHOLD = '103-804'

const at = (date: string, time: string) => `2026-12-${date}T${time}:00+09:00`

async function registerFixture(id: string) {
  const { source, content } = await fixtureContent(id)
  return api.registerNotice(source, content)
}

async function publishFixture(id: string) {
  const notice = await registerFixture(id)
  return api.publishNotice(notice.id, notice.revision)
}

export type ScenarioStep = {
  id: string
  scene: string
  clock: string
  label: string
  run: () => Promise<string>
}

export const PRE_DELIVERED = ['N-001', 'N-002', 'N-003', 'N-004', 'N-005', 'N-006', 'N-007']

export async function prepareDemo(): Promise<string> {
  const { items } = await api.listNotices()
  if (items.length > 0) {
    throw new Error('이미 공지가 등록되어 있습니다. 백엔드를 다시 시작한 뒤 준비를 누르세요.')
  }
  await api.setClock(at('08', '20:00'))
  const registered = []
  for (const id of PRE_DELIVERED) registered.push(await registerFixture(id))
  await api.batchPublish(registered.map((notice) => ({ noticeId: notice.id, revision: notice.revision })))
  await api.clearNotifications(HOUSEHOLD)
  await api.setClock(at('09', '07:30'))
  return `공지 ${registered.length}건을 전달하고 12월 9일 07:30으로 맞췄습니다.`
}

export const SCENARIO: ScenarioStep[] = [
  {
    id: 'exit',
    scene: '장면 2',
    clock: '08:10',
    label: '출차',
    run: async () => {
      await api.setClock(at('09', '08:10'))
      const result = await api.vehicle(HOUSEHOLD, '출차')
      return result.proposalId ? `끄기 제안 ${result.proposalId}를 만들었습니다.` : '새 제안이 없습니다.'
    },
  },
  {
    id: 'parking-notice',
    scene: '장면 4 준비',
    clock: '09:00',
    label: '주차 공사 공지 전달',
    run: async () => {
      await api.setClock(at('09', '09:00'))
      const result = await publishFixture('N-008')
      return `${result.noticeId}를 전달했습니다.`
    },
  },
  {
    id: 'science-class',
    scene: '장면 3',
    clock: '12:30',
    label: '과학 교실 사진 공지 전달',
    run: async () => {
      await api.setClock(at('09', '12:30'))
      const result = await publishFixture('N-009')
      return `${result.noticeId}를 전달했습니다. 즉시 ${result.breakdown.immediate}세대.`
    },
  },
  {
    id: 'parcel',
    scene: '장면 5 준비',
    clock: '14:20',
    label: '택배 보관 등록',
    run: async () => {
      await api.setClock(at('09', '14:20'))
      const parcel = await api.addParcel(HOUSEHOLD, 1)
      return `택배 ${parcel.id}를 등록했습니다.`
    },
  },
  {
    id: 'entry',
    scene: '장면 4·6',
    clock: '19:00',
    label: '입차',
    run: async () => {
      await api.clearNotifications(HOUSEHOLD)
      await api.setClock(at('09', '19:00'))
      const result = await api.vehicle(HOUSEHOLD, '입차')
      return result.proposalId ? `주차 안내와 귀가 준비 제안 ${result.proposalId}를 보냈습니다.` : '주차 안내를 보냈습니다.'
    },
  },
  {
    id: 'card-key',
    scene: '장면 5',
    clock: '19:05',
    label: '공동현관 카드키',
    run: async () => {
      await api.setClock(at('09', '19:05'))
      await api.access(HOUSEHOLD)
      return '귀가 처리했습니다.'
    },
  },
]

export const CAPTURE_SCENES: ScenarioStep[] = [
  {
    id: 'unknown-device',
    scene: '장면 7',
    clock: '12/10 08:10',
    label: '처음 보는 기기를 켠 채 출차',
    run: async () => {
      await api.setClock(at('10', '08:00'))
      await api.classifyDevice(HOUSEHOLD, 'plug-C', '미분류')
      await api.simulateDevice(HOUSEHOLD, 'plug-C', { switch: 'on', power: 850 })
      await api.clearNotifications(HOUSEHOLD)
      await api.setClock(at('10', '08:10'))
      const result = await api.vehicle(HOUSEHOLD, '출차')
      return result.proposalId ? `모르는 기기 제안 ${result.proposalId}를 만들었습니다.` : '새 제안이 없습니다. 기기 상태를 확인하세요.'
    },
  },
  {
    id: 'long-absence',
    scene: '장면 8',
    clock: '12/13 08:30',
    label: '24시간 넘게 집을 비움',
    run: async () => {
      await api.setClock(at('12', '08:30'))
      await api.classifyDevice(HOUSEHOLD, 'plug-C', '일반')
      await api.simulateDevice(HOUSEHOLD, 'plug-C', { switch: 'on', power: 15 })
      await api.vehicle(HOUSEHOLD, '출차')
      await api.clearNotifications(HOUSEHOLD)
      await api.setClock(at('13', '08:31'))
      const { notifications } = await api.dashboard(HOUSEHOLD)
      const proposal = notifications.find((item) => item.kind === '제안')
      return proposal ? `장기 부재 제안 ${proposal.sourceId}를 만들었습니다.` : '장기 부재 제안이 아직 없습니다. 켜진 기기가 있는지 확인하세요.'
    },
  },
]
