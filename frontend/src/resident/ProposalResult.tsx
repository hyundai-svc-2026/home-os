import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client'
import type { Device, Proposal } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatTime } from '../lib/format'
import { usePolling } from '../lib/usePolling'
import { CLASS_LABEL, deviceName, excludedText, proposedAt, resultTitle, whyText } from './deviceText'
import { SectionTitle, Shell } from './Shell'

type Row = { id: string; name: string; detail: string; state: string }

function doneRows(proposal: Proposal, devices: Device[]): Row[] {
  return proposal.stepResults.map((step) => {
    const device = devices.find((item) => item.id === step.device)
    const notes = [device ? CLASS_LABEL[device.class] : null, device?.onReturn && step.command === 'off' ? '귀가 전 켜기 · 차가 들어오면 다시 켤지 여쭤볼게요' : null]
    return {
      id: `${step.device}-${step.command}`,
      name: deviceName(devices, step.device),
      detail: notes.filter(Boolean).join(' · '),
      state: step.confirmed ? (step.command === 'off' ? '꺼짐' : '켜짐') : '확인 실패',
    }
  })
}

export function ProposalResult() {
  const { proposalId = '' } = useParams()
  const loadProposal = useCallback(() => api.proposal(HOUSEHOLD, proposalId), [proposalId])
  const loadDevices = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data: proposal, error } = usePolling(loadProposal, 2000)
  const { data: devices } = usePolling(loadDevices)
  const items = devices?.items ?? []
  const heaters = proposal?.steps.some((step) => step.command === 'off' && items.find((device) => device.id === step.device)?.class === '발열')
  const confirmedAt = proposal?.stepResults.filter((step) => step.confirmed).at(-1)?.at

  return (
    <Shell title="처리 결과" back="/">
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      {proposal && (
        <>
          <section className="card">
            <p className="card__title">{resultTitle(proposal, items)}</p>
            {confirmedAt && (
              <p className="card__sub">
                {formatTime(confirmedAt)} · {proposal.stepResults.every((step) => step.command === 'off') ? '꺼진' : '켜진'} 것을 확인했어요
              </p>
            )}
          </section>

          <SectionTitle>무엇을 했나요</SectionTitle>
          <ul className="card rows">
            {doneRows(proposal, items).map((row) => (
              <li key={row.id} className="rows__item">
                <div>
                  <p className="rows__name">{row.name}</p>
                  {row.detail && <p className="card__sub">{row.detail}</p>}
                </div>
                <span className="tag">{row.state}</span>
              </li>
            ))}
            {proposal.stepResults.length === 0 && <li className="rows__item">아직 처리하지 않았어요 · {proposal.state}</li>}
          </ul>

          {proposal.excluded.length > 0 && (
            <>
              <SectionTitle>건드리지 않은 기기</SectionTitle>
              <ul className="card rows">
                {proposal.excluded.map((item) => {
                  const device = items.find((entry) => entry.id === item.device)
                  return (
                    <li key={item.device} className="rows__item">
                      <div>
                        <p className="rows__name">{deviceName(items, item.device)}</p>
                        <p className="card__sub">{excludedText(deviceName(items, item.device), item.reason)}</p>
                      </div>
                      <span className="tag">{device?.switch === 'on' ? '켜짐 유지' : '그대로'}</span>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          <SectionTitle>왜 제안했나요</SectionTitle>
          <section className="card">
            <p className="card__body">{whyText(proposal, proposedAt(proposal))}</p>
            {heaters && <p className="card__sub">열이 나는 기기는 안전을 위해 자동으로 다시 켜지 않아요. 필요하면 집에서 직접 켜 주세요.</p>}
          </section>

          <Link to="/" className="button button--block">
            알림으로 돌아가기
          </Link>
        </>
      )}
    </Shell>
  )
}
