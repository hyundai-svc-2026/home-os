import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client'
import type { Device, Proposal } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatTime } from '../lib/format'
import { usePolling } from '../lib/usePolling'
import { deviceName, keptText, proposedAt, resultCheck, resultTitle, whyText } from './deviceText'
import { SectionHeader, Shell } from './Shell'

type Row = { id: string; name: string; detail: string; state: string }

function doneRows(proposal: Proposal, devices: Device[]): Row[] {
  return proposal.stepResults.map((step) => {
    const device = devices.find((item) => item.id === step.device)
    const notes = [device?.class ?? null, device?.onReturn && step.command === 'off' ? '귀가 전 켜기 · 차가 들어오면 다시 켤지 여쭤볼게요' : null]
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
          <section className="card notice-head">
            <h2 className="notice-head__title">{resultTitle(proposal, items)}</h2>
            {confirmedAt && (
              <p className="card__meta">
                {formatTime(confirmedAt)} · {resultCheck(proposal)}
              </p>
            )}
          </section>

          <SectionHeader>무엇을 했나요</SectionHeader>
          <ul className="card list-card">
            {doneRows(proposal, items).map((row) => (
              <li key={row.id} className="list-card__row list-card__row--split">
                <div>
                  <p className="list-card__title">{row.name}</p>
                  {row.detail && <p className="list-card__meta">{row.detail}</p>}
                </div>
                <span className="pill">{row.state}</span>
              </li>
            ))}
            {proposal.stepResults.length === 0 && <li className="list-card__row">아직 처리하지 않았어요 · {proposal.state}</li>}
          </ul>

          {proposal.excluded.length > 0 && (
            <>
              <SectionHeader>건드리지 않은 기기</SectionHeader>
              <ul className="card list-card">
                {proposal.excluded.map((item) => {
                  const device = items.find((entry) => entry.id === item.device)
                  return (
                    <li key={item.device} className="list-card__row list-card__row--split">
                      <div>
                        <p className="list-card__title">{deviceName(items, item.device)}</p>
                        <p className="list-card__meta">{keptText(deviceName(items, item.device), item.reason)}</p>
                      </div>
                      <span className="pill">{device?.switch === 'on' ? '켜짐 유지' : '그대로'}</span>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          <SectionHeader>왜 제안했나요</SectionHeader>
          <section className="card">
            <p className="card__body">{whyText(proposal, proposedAt(proposal))}</p>
            {heaters && <p className="card__meta">열이 나는 기기는 안전을 위해 자동으로 다시 켜지 않아요. 필요하면 집에서 직접 켜 주세요.</p>}
          </section>

          <Link to="/" className="button button--secondary button--block">
            알림으로 돌아가기
          </Link>
        </>
      )}
    </Shell>
  )
}
