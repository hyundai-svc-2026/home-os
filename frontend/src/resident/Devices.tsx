import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client'
import { DEVICE_CLASSES, type Device, type DeviceClass } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { formatDate } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import './resident.css'

const CLASS_LABEL: Record<DeviceClass, string> = {
  발열: '열이 나는 기기',
  '상시 가동': '항상 켜 두는 기기',
  일반: '그 밖의 기기',
  미분류: '아직 모름',
}

function power(value: number | null) {
  return value === null ? '–' : `${Math.round(value)}W`
}

function DeviceItem({ device, onChanged }: { device: Device; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (action: () => Promise<unknown>) => {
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

  return (
    <li className="device">
      <div className="device__head">
        <p className="device__name">{device.label}</p>
        <p className={`device__switch device__switch--${device.switch ?? 'unknown'}`}>
          {device.switch === 'on' ? '켜짐' : device.switch === 'off' ? '꺼짐' : '확인 안 됨'} · {power(device.power)}
        </p>
      </div>
      <p className="interest__meta">
        {device.protected ? '보호 기기 · ' : ''}
        {device.state}
        {device.muteUntil ? ` (${formatDate(device.muteUntil)}까지)` : ''}
        {device.onReturn ? ' · 귀가 전 켜기' : ''}
      </p>

      {device.onboardingPending && (
        <p className="device__ask">새로 연결된 기기입니다. 어떤 기기인지 알려 주시면 외출할 때 알맞게 확인해 드립니다.</p>
      )}

      <div className="device__controls">
        <label className="device__field">
          <span>종류</span>
          <select
            value={device.class}
            disabled={busy || device.protected}
            onChange={(event) => act(() => api.classifyDevice(HOUSEHOLD, device.id, event.target.value as DeviceClass))}
          >
            {DEVICE_CLASSES.map((item) => (
              <option key={item} value={item}>
                {CLASS_LABEL[item]}
              </option>
            ))}
          </select>
        </label>
        {device.class === '일반' && (
          <label className="device__toggle">
            <input
              type="checkbox"
              checked={device.onReturn}
              disabled={busy}
              onChange={(event) => act(() => api.setOnReturn(HOUSEHOLD, device.id, event.target.checked))}
            />
            귀가 전에 켜기
          </label>
        )}
        {device.onboardingPending && (
          <button type="button" className="button" disabled={busy} onClick={() => act(() => api.skipOnboarding(HOUSEHOLD, device.id))}>
            나중에 알려 주기
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  )
}

export function Devices() {
  const load = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data, error, refresh } = usePolling(load)

  return (
    <div className="phone">
      <header className="topbar">
        <Link to="/" className="back">
          알림으로
        </Link>
      </header>
      <main className="feed">
        <section className="block">
          <h1 className="detail__title">우리 집 기기</h1>
          <p className="detail__original">
            외출하면 '매번 확인' 기기가 켜져 있는지 확인해 끄기를 제안합니다. 항상 켜 두는 기기는 건드리지 않고, 열이 나는 기기는 원격으로 켜지 않습니다.
          </p>
        </section>
        {error && (
          <p role="alert" className="error">
            {error.message}
          </p>
        )}
        {data && (
          <section className="block" aria-label="기기 목록">
            <ul className="device-list">
              {data.items.map((device) => (
                <DeviceItem key={device.id} device={device} onChanged={refresh} />
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  )
}
