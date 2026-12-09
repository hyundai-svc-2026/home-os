import { useCallback, useState } from 'react'
import { api } from '../api/client'
import type { Device, DeviceClass, Proposal } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { actionLabel } from './labels'

const ASK_CLASSES: DeviceClass[] = ['발열', '상시 가동', '일반']

const STATE_HEADER: Record<Proposal['state'], string> = {
  '승인 대기': '해 드릴까요?',
  승인됨: '처리하고 있어요',
  예약됨: '예약해 두었어요',
  '처리 완료': '처리했어요',
  '차단 실패': '끄지 못했어요',
  '다시 켜기 실패': '다시 켜지 못했어요',
  '실행 안 함': '그대로 두었어요',
}

function deviceName(devices: Device[] | undefined, id: string) {
  return devices?.find((device) => device.id === id)?.label ?? id
}

export function ProposalCard({ proposalId, at }: { proposalId: string; at: string }) {
  const loadProposal = useCallback(() => api.proposal(HOUSEHOLD, proposalId), [proposalId])
  const loadDevices = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data: proposal, error, refresh } = usePolling(loadProposal, 2000)
  const { data: devices } = usePolling(loadDevices, 10000)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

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
      announceChange()
    }
  }

  if (!proposal) {
    return (
      <article className="alert alert--제안" aria-busy={!error}>
        <p className="alert__message">{error ? '제안을 불러오지 못했습니다.' : '제안을 불러오는 중'}</p>
      </article>
    )
  }

  const pending = proposal.followUps.filter((offer) => !offer.answered)

  return (
    <article className="alert alert--제안 proposal">
      <p className="alert__kind">
        {STATE_HEADER[proposal.state]} <time dateTime={at}>{formatTime(at)}</time>
      </p>
      <p className="alert__message">{proposal.message}</p>

      {proposal.ask && (
        <div className="proposal__ask">
          {!proposal.message.includes(proposal.ask.message) && <p>{proposal.ask.message}</p>}
          <div className="proposal__buttons">
            {ASK_CLASSES.map((deviceClass) => (
              <button
                key={deviceClass}
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => act(() => api.classifyDevice(HOUSEHOLD, proposal.ask!.device, deviceClass))}
              >
                {deviceClass === '발열' ? '열이 나는 기기' : deviceClass === '상시 가동' ? '항상 켜 두는 기기' : '그 밖의 기기'}
              </button>
            ))}
          </div>
        </div>
      )}

      {proposal.actions.length > 0 && (
        <div className="proposal__buttons">
          {proposal.actions.map((action, index) => (
            <button
              key={action}
              type="button"
              className={index === 0 ? 'button button--primary' : 'button'}
              disabled={busy}
              onClick={() => act(() => api.decide(HOUSEHOLD, proposal.id, action))}
            >
              {actionLabel(proposal, action)}
            </button>
          ))}
        </div>
      )}

      {proposal.stepResults.length > 0 && (
        <ul className="proposal__results">
          {proposal.stepResults.map((step) => (
            <li key={`${step.device}-${step.command}`}>
              {deviceName(devices?.items, step.device)} {step.command === 'off' ? '꺼짐' : '켜짐'}
              {step.confirmed ? ` · ${formatTime(step.at)} 확인` : ` · 확인 실패${step.error ? ` (${step.error})` : ''}`}
            </li>
          ))}
        </ul>
      )}

      {pending.map((offer) => (
        <div key={`${offer.device}-${offer.kind}`} className="proposal__ask">
          <p>{offer.message}</p>
          <div className="proposal__buttons">
            <button type="button" className="button button--primary" disabled={busy} onClick={() => act(() => api.followUp(HOUSEHOLD, proposal.id, offer.device, offer.kind, true))}>
              네
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => act(() => api.followUp(HOUSEHOLD, proposal.id, offer.device, offer.kind, false))}>
              아니요
            </button>
          </div>
        </div>
      ))}

      {proposal.excluded.length > 0 && (
        <ul className="proposal__excluded" aria-label="제외한 기기">
          {proposal.excluded.map((item) => (
            <li key={item.device}>
              {deviceName(devices?.items, item.device)}: {item.reason}
            </li>
          ))}
        </ul>
      )}

      {failure && (
        <p role="alert" className="proposal__failure">
          {failure}
        </p>
      )}
    </article>
  )
}
