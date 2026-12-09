import { useCallback, useState } from 'react'
import { api } from '../api/client'
import { DEVICE_CLASSES, type Device, type DeviceClass } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { ASK_OPTIONS, CLASS_LABEL, deviceStateText, watts } from './deviceText'
import { SectionTitle, Shell } from './Shell'

function useDeviceAction(onChanged: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onChanged()
      announceChange()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function powerNow(device: Device) {
  return device.switch === 'on' ? `지금 ${watts(device.power)}` : '지금 꺼짐'
}

function UnknownDevice({ device, onChanged }: { device: Device; onChanged: () => void }) {
  const { busy, error, run } = useDeviceAction(onChanged)
  return (
    <li className="card">
      <div className="card__head">
        <p className="card__title">{device.label}</p>
        <span className="tag">{powerNow(device)}</span>
      </div>
      <p className="card__sub">어떤 기기인가요?</p>
      <div className="chip-row">
        {ASK_OPTIONS.map((option) => (
          <button
            key={option.label}
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => run(() => api.classifyDevice(HOUSEHOLD, device.id, option.deviceClass))}
          >
            {option.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  )
}

function KnownDevice({ device, onChanged }: { device: Device; onChanged: () => void }) {
  const { busy, error, run } = useDeviceAction(onChanged)
  const [open, setOpen] = useState(false)
  return (
    <li className="rows__item rows__item--stack">
      <button type="button" className="rows__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <span className="rows__name">{device.label}</span>
          <span className="card__sub">{deviceStateText(device)}</span>
        </span>
        <span className="tag">{powerNow(device)}</span>
      </button>
      {open && (
        <div className="device__edit">
          <label className="form-field">
            <span>종류</span>
            <select
              value={device.class}
              disabled={busy || device.protected}
              onChange={(event) => run(() => api.classifyDevice(HOUSEHOLD, device.id, event.target.value as DeviceClass))}
            >
              {DEVICE_CLASSES.map((item) => (
                <option key={item} value={item}>
                  {CLASS_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          {device.protected && <p className="card__sub">보호 기기는 종류를 바꿀 수 없어요</p>}
          {device.class === '일반' && (
            <label className="check">
              <input
                type="checkbox"
                checked={device.onReturn}
                disabled={busy}
                onChange={(event) => run(() => api.setOnReturn(HOUSEHOLD, device.id, event.target.checked))}
              />
              귀가 전에 켜기
            </label>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

export function Devices() {
  const load = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data, error, refresh } = usePolling(load)
  const skip = useDeviceAction(refresh)
  const unknown = data?.items.filter((device) => device.class === '미분류') ?? []
  const known = data?.items.filter((device) => device.class !== '미분류') ?? []
  const pending = data?.items.filter((device) => device.onboardingPending) ?? []

  return (
    <Shell title="우리 집 기기" subtitle="알려 주시면 외출할 때 챙겨 드려요. 건너뛰어도 괜찮아요">
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      {unknown.length > 0 && (
        <section className="section" aria-labelledby="unknown-title">
          <SectionTitle id="unknown-title">아직 모르는 기기 · {unknown.length}개</SectionTitle>
          <ul className="section">
            {unknown.map((device) => (
              <UnknownDevice key={device.id} device={device} onChanged={refresh} />
            ))}
          </ul>
        </section>
      )}
      {known.length > 0 && (
        <section className="section" aria-labelledby="known-title">
          <SectionTitle id="known-title">알고 있는 기기</SectionTitle>
          <ul className="card rows">
            {known.map((device) => (
              <KnownDevice key={device.id} device={device} onChanged={refresh} />
            ))}
          </ul>
        </section>
      )}
      {unknown.length > 0 && <p className="section__note">지금 알려 주지 않아도, 외출하셨는데 켜져 있으면 그때 여쭤볼게요.</p>}
      {pending.length > 0 && (
        <button
          type="button"
          className="button button--block"
          disabled={skip.busy}
          onClick={() => skip.run(() => Promise.all(pending.map((device) => api.skipOnboarding(HOUSEHOLD, device.id))))}
        >
          나중에 할게요
        </button>
      )}
    </Shell>
  )
}
