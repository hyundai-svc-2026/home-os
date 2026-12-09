import { useCallback, useEffect, useState } from 'react'
import { Check, CircleCheck, Plug } from 'lucide-react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { Device, FollowUpKind, Proposal, ProposalAction } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatMonthDay } from '../lib/format'
import { withParticle } from '../lib/korean'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { AlertCard, CheckedLines } from './AlertCard'
import { ASK_OPTIONS, deviceName, excludedText, keptText, proposalLabel, proposalTitle, resultCheck, resultTitle, usageLine } from './deviceText'
import { actionLabel } from './labels'

const TOAST_MS = 4000

const FOLLOW_UP: Record<FollowUpKind, string> = {
  '매번 확인': '네, 매번 확인',
  '귀가 전 켜기': '네, 귀가 전에 켜기',
}

type Run = (action: () => Promise<unknown>) => void

function AskCard({ proposal, busy, run }: { proposal: Proposal; busy: boolean; run: Run }) {
  return (
    <section className="card ask-card" aria-labelledby={`ask-${proposal.id}`}>
      <h3 id={`ask-${proposal.id}`} className="card__title">
        이건 어떤 기기인가요?
      </h3>
      <p className="card__meta">답하지 않아도 괜찮아요</p>
      <div className="chip-row">
        {ASK_OPTIONS.map((option) => (
          <button
            key={option.label}
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => run(() => api.classifyDevice(HOUSEHOLD, proposal.ask!.device, option.deviceClass))}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  )
}

function Declined({ proposal, devices, busy, run }: { proposal: Proposal; devices: Device[] | undefined; busy: boolean; run: Run }) {
  const [closed, setClosed] = useState(false)
  const muted = proposal.steps
    .map((step) => devices?.find((device) => device.id === step.device))
    .filter((device): device is Device => device?.state === '묻지 않음')
  if (closed || muted.length === 0) return null
  const until = muted[0].muteUntil
  return (
    <div className="alert__more">
      <p className="alert__more-title">
        {withParticle(muted.map((device) => device.label).join(', '), '은', '는')} {until ? `${formatMonthDay(until)}까지` : '당분간'} 여쭤보지 않을게요
      </p>
      <div className="button-row">
        <button
          type="button"
          className="button button--secondary"
          disabled={busy}
          onClick={() => run(() => Promise.all(muted.map((device) => api.classifyDevice(HOUSEHOLD, device.id, '상시 가동'))))}
        >
          항상 켜 두는 기기예요
        </button>
        <button type="button" className="button button--primary" disabled={busy} onClick={() => setClosed(true)}>
          알겠어요
        </button>
      </div>
    </div>
  )
}

function Toast({ text }: { text: string }) {
  return (
    <div className="toast" role="status">
      <Check size={18} strokeWidth={2} aria-hidden="true" />
      <span className="toast__text">{text}</span>
      <Link to="/devices" className="toast__link">
        기기 보기
      </Link>
    </div>
  )
}

function ordered(actions: ProposalAction[]): ProposalAction[] {
  return [...actions.filter((action) => action !== '승인'), ...actions.filter((action) => action === '승인')]
}

type ProposalCardProps = { proposalId: string; onClose?: () => void }

export function ProposalCard({ proposalId, onClose }: ProposalCardProps) {
  const loadProposal = useCallback(() => api.proposal(HOUSEHOLD, proposalId), [proposalId])
  const loadDevices = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data: proposal, error, refresh } = usePolling(loadProposal, 2000)
  const { data: devices, refresh: refreshDevices } = usePolling(loadDevices, 5000)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [chosen, setChosen] = useState<ProposalAction | null>(null)
  const [toastDone, setToastDone] = useState(false)

  const items = devices?.items
  const finished = (proposal?.stepResults.length ?? 0) > 0
  const finishedTitle = proposal && finished ? resultTitle(proposal, items) : null
  const toast = chosen === '승인' && !toastDone ? finishedTitle : null

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToastDone(true), TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  const run: Run = async (action) => {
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
      <article className="alert alert--proposal" aria-busy={!error}>
        <p className="alert__title">{error ? '제안을 불러오지 못했어요' : '제안을 불러오는 중'}</p>
      </article>
    )
  }

  const waiting = proposal.state === '승인 대기'
  const usage = usageLine(proposal, items)
  const pending = proposal.followUps.filter((offer) => !offer.answered)

  if (finished) {
    return (
      <>
        <AlertCard
          tone="done"
          icon={CircleCheck}
          label="처리 완료"
          title={<Link to={`/proposals/${proposal.id}`}>{finishedTitle}</Link>}
          onClose={onClose}
        >
          <p className="alert__sub">{resultCheck(proposal)}</p>
          <CheckedLines label="건드리지 않은 기기" lines={proposal.excluded.map((item) => keptText(deviceName(items, item.device), item.reason))} />
          {pending.map((offer) => (
            <div key={`${offer.device}-${offer.kind}`} className="alert__more">
              <p className="alert__more-title">
                {withParticle(deviceName(items, offer.device), '은', '는')} {offer.message}
              </p>
              <div className="button-row">
                <button
                  type="button"
                  className="button button--secondary"
                  disabled={busy}
                  onClick={() => run(() => api.followUp(HOUSEHOLD, proposal.id, offer.device, offer.kind, false))}
                >
                  이번만
                </button>
                <button
                  type="button"
                  className="button button--primary"
                  disabled={busy}
                  onClick={() => run(() => api.followUp(HOUSEHOLD, proposal.id, offer.device, offer.kind, true))}
                >
                  {FOLLOW_UP[offer.kind]}
                </button>
              </div>
            </div>
          ))}
          {failure && (
            <p role="alert" className="alert__failure">
              {failure}
            </p>
          )}
        </AlertCard>
        {toast && <Toast text={toast} />}
      </>
    )
  }

  return (
    <>
      <AlertCard tone="proposal" icon={Plug} label={proposalLabel(proposal)} title={<p className="alert__lines">{proposalTitle(proposal, items)}</p>} onClose={onClose}>
        {usage && <p className="alert__sub">{usage}</p>}
        {waiting && (
          <CheckedLines label="건드리지 않는 기기" lines={proposal.excluded.map((item) => excludedText(deviceName(items, item.device), item.reason))} />
        )}
        {proposal.actions.length > 0 && (
          <div className="button-row">
            {ordered(proposal.actions).map((action) => (
              <button
                key={action}
                type="button"
                className={action === '승인' ? 'button button--primary' : 'button button--secondary'}
                disabled={busy}
                onClick={() =>
                  run(async () => {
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
        {proposal.state === '승인됨' && <p className="alert__sub">처리하고 있어요</p>}
        {proposal.state === '실행 안 함' && chosen === '그대로 두기' && <Declined proposal={proposal} devices={items} busy={busy} run={run} />}
        {proposal.state === '실행 안 함' && chosen === '집에 있어요' && <p className="alert__sub">집에 계신 것으로 바꿨어요. 기기는 그대로 둘게요</p>}
        {proposal.state === '실행 안 함' && chosen === null && <p className="alert__sub">그대로 두었어요</p>}
        {failure && (
          <p role="alert" className="alert__failure">
            {failure}
          </p>
        )}
      </AlertCard>
      {waiting && proposal.ask && <AskCard proposal={proposal} busy={busy} run={run} />}
    </>
  )
}
