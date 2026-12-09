import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { Device, FollowUpKind, Proposal, ProposalAction } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatMonthDay, formatTime, whenLabel } from '../lib/format'
import { withParticle } from '../lib/korean'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { ASK_OPTIONS, deviceName, excludedText, expiryMinutes, resultTitle, usageLine, withoutAsk } from './deviceText'
import { actionLabel } from './labels'

const FOLLOW_UP: Record<FollowUpKind, { hint: string; yes: string }> = {
  '매번 확인': { hint: '켜져 있으면 그때마다 끌지 여쭤볼게요', yes: '네, 매번 확인' },
  '귀가 전 켜기': { hint: '차가 들어오면 다시 켤지 여쭤볼게요', yes: '네, 귀가 전에 켜기' },
}

function Excluded({ proposal, devices }: { proposal: Proposal; devices: Device[] | undefined }) {
  if (proposal.excluded.length === 0) return null
  return (
    <ul className="proposal__notes" aria-label="건드리지 않는 기기">
      {proposal.excluded.map((item) => (
        <li key={item.device}>{excludedText(deviceName(devices, item.device), item.reason)}</li>
      ))}
    </ul>
  )
}

type DeclinedProps = { proposal: Proposal; devices: Device[] | undefined; busy: boolean; onClassify: (ids: string[]) => void }

function Declined({ proposal, devices, busy, onClassify }: DeclinedProps) {
  const [closed, setClosed] = useState(false)
  const muted = proposal.steps
    .map((step) => devices?.find((device) => device.id === step.device))
    .filter((device): device is Device => device?.state === '묻지 않음')
  if (closed || muted.length === 0) return null
  const until = muted[0].muteUntil
  return (
    <div className="proposal__follow">
      <p className="proposal__follow-title">그대로 둘게요</p>
      <p className="proposal__hint">
        {withParticle(muted.map((device) => device.label).join(', '), '은', '는')} {until ? `${formatMonthDay(until)}까지` : '당분간'} 여쭤보지 않을게요
      </p>
      <div className="button-row">
        <button type="button" className="button button--inverse" disabled={busy} onClick={() => onClassify(muted.map((device) => device.id))}>
          항상 켜 두는 기기예요
        </button>
        <button type="button" className="button button--inverse" disabled={busy} onClick={() => setClosed(true)}>
          알겠어요
        </button>
      </div>
      <p className="proposal__hint">항상 켜 두는 기기로 알려 주시면 앞으로 건드리지 않아요</p>
    </div>
  )
}

function confirmedLine(proposal: Proposal): string {
  if (proposal.stepResults.some((step) => !step.confirmed)) return '일부 기기를 처리하지 못했어요'
  const last = proposal.stepResults.at(-1)!
  const state = proposal.stepResults.every((step) => step.command === 'off') ? '꺼진' : '켜진'
  return `${formatTime(last.at)} · ${state} 것을 확인했어요`
}

export function ProposalCard({ proposalId, at, now }: { proposalId: string; at: string; now: string }) {
  const loadProposal = useCallback(() => api.proposal(HOUSEHOLD, proposalId), [proposalId])
  const loadDevices = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data: proposal, error, refresh } = usePolling(loadProposal, 2000)
  const { data: devices, refresh: refreshDevices } = usePolling(loadDevices, 5000)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [chosen, setChosen] = useState<ProposalAction | null>(null)

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setFailure(null)
    try {
      await action()
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
      refresh()
      refreshDevices()
      announceChange()
    }
  }

  if (!proposal) {
    return (
      <article className="card card--proposal" aria-busy={!error}>
        <p className="card__message">{error ? '제안을 불러오지 못했습니다.' : '제안을 불러오는 중'}</p>
      </article>
    )
  }

  const items = devices?.items
  const waiting = proposal.state === '승인 대기'
  const usage = usageLine(proposal, items)
  const minutes = waiting ? expiryMinutes(proposal, at) : null
  const pending = proposal.followUps.filter((offer) => !offer.answered)
  const finished = proposal.stepResults.length > 0

  return (
    <article className="card card--proposal">
      <p className="card__meta">
        <span className="tag tag--inverse">제안</span>
        <time dateTime={at}>{whenLabel(at, now)}</time>
      </p>
      <p className="card__message">{finished ? resultTitle(proposal, items) : withoutAsk(proposal)}</p>
      {usage && <p className="proposal__hint">{usage}</p>}

      {waiting && proposal.ask && (
        <div className="proposal__follow">
          <p className="proposal__follow-title">이건 어떤 기기인가요?</p>
          <p className="proposal__hint">알려 주시면 외출할 때 알맞게 챙겨 드려요 · 건너뛰어도 돼요</p>
          <div className="chip-row">
            {ASK_OPTIONS.map((option) => (
              <button
                key={option.label}
                type="button"
                className="chip chip--inverse"
                disabled={busy}
                onClick={() => act(() => api.classifyDevice(HOUSEHOLD, proposal.ask!.device, option.deviceClass))}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {proposal.actions.length > 0 && (
        <div className="button-row">
          {proposal.actions.map((action, index) => (
            <button
              key={action}
              type="button"
              className={index === 0 ? 'button button--primary' : 'button button--inverse'}
              disabled={busy}
              onClick={() =>
                act(async () => {
                  setChosen(action)
                  await api.decide(HOUSEHOLD, proposal.id, action)
                })
              }
            >
              {actionLabel(proposal, action)}
            </button>
          ))}
        </div>
      )}

      {proposal.state === '승인됨' && !finished && <p className="proposal__hint">처리하고 있어요</p>}
      {finished && (
        <p className="proposal__hint">
          {confirmedLine(proposal)} ·{' '}
          <Link to={`/proposals/${proposal.id}`} className="proposal__link">
            처리 결과 보기
          </Link>
        </p>
      )}

      {pending.map((offer) => (
        <div key={`${offer.device}-${offer.kind}`} className="proposal__follow">
          <p className="proposal__follow-title">
            {withParticle(deviceName(items, offer.device), '은', '는')} {offer.message}
          </p>
          <p className="proposal__hint">{FOLLOW_UP[offer.kind].hint}</p>
          <div className="button-row">
            <button
              type="button"
              className="button button--primary"
              disabled={busy}
              onClick={() => act(() => api.followUp(HOUSEHOLD, proposal.id, offer.device, offer.kind, true))}
            >
              {FOLLOW_UP[offer.kind].yes}
            </button>
            <button
              type="button"
              className="button button--inverse"
              disabled={busy}
              onClick={() => act(() => api.followUp(HOUSEHOLD, proposal.id, offer.device, offer.kind, false))}
            >
              이번만
            </button>
          </div>
        </div>
      ))}

      {proposal.state === '실행 안 함' && chosen === '그대로 두기' && (
        <Declined
          proposal={proposal}
          devices={items}
          busy={busy}
          onClassify={(ids) => act(() => Promise.all(ids.map((id) => api.classifyDevice(HOUSEHOLD, id, '상시 가동'))))}
        />
      )}
      {proposal.state === '실행 안 함' && chosen === '집에 있어요' && (
        <div className="proposal__follow">
          <p className="proposal__follow-title">집에 계신 것으로 바꿨어요</p>
          <p className="proposal__hint">기기는 그대로 두고, 다음 외출부터 다시 확인할게요.</p>
        </div>
      )}
      {proposal.state === '실행 안 함' && chosen === null && <p className="proposal__hint">그대로 두었어요</p>}

      <Excluded proposal={proposal} devices={items} />
      {minutes && <p className="proposal__hint proposal__hint--quiet">{minutes}분 동안 답이 없으면 아무것도 하지 않아요</p>}

      {failure && (
        <p role="alert" className="proposal__failure">
          {failure}
        </p>
      )}
    </article>
  )
}
