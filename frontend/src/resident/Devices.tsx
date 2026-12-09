import { useCallback, useState } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import { api } from '../api/client'
import { DEVICE_CLASSES, type Device, type DeviceClass } from '../api/types'
import { HOUSEHOLD } from '../demo/scenario'
import { withParticle } from '../lib/korean'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { DeviceOverview } from './DeviceOverview'
import { ASK_OPTIONS, deviceStateText, watts } from './deviceText'
import { SectionHeader, Shell } from './Shell'

const RULE_CLASSES = ['발열', '일반', '상시 가동'] as const satisfies readonly DeviceClass[]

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

function UnknownDevice({ device, onChanged }: { device: Device; onChanged: () => void }) {
  const { busy, error, run } = useDeviceAction(onChanged)
  return (
    <li className="card ask-card">
      <h3 className="card__title">{withParticle(device.label, '은', '는')} 어떤 기기인가요?</h3>
      <p className="card__meta">{device.switch === 'on' ? `지금 ${watts(device.power)} · ` : ''}답하지 않아도 괜찮아요</p>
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

function Mark({ on, label }: { on: boolean; label: string }) {
  return on ? (
    <Check size={18} strokeWidth={2} className="mark mark--on" aria-label={`${label} 함`} />
  ) : (
    <X size={18} strokeWidth={2} className="mark" aria-label={`${label} 안 함`} />
  )
}

function DeviceEditor({ device, onChanged }: { device: Device; onChanged: () => void }) {
  const { busy, error, run } = useDeviceAction(onChanged)
  return (
    <li className="device-edit">
      <div>
        <p className="list-card__title">{device.label}</p>
        <p className="list-card__meta">{deviceStateText(device)}</p>
      </div>
      <label className="device-edit__field">
        <span className="visually-hidden">{device.label} 분류</span>
        <select
          value={device.class}
          disabled={busy || device.protected}
          onChange={(event) => run(() => api.classifyDevice(HOUSEHOLD, device.id, event.target.value as DeviceClass))}
        >
          {DEVICE_CLASSES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      {device.class === '일반' && (
        <label className="device-edit__check">
          <input
            type="checkbox"
            checked={device.onReturn}
            disabled={busy}
            onChange={(event) => run(() => api.setOnReturn(HOUSEHOLD, device.id, event.target.checked))}
          />
          귀가 전에 켜기
        </label>
      )}
      {device.protected && <p className="list-card__meta">보호 기기는 분류를 바꿀 수 없어요</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  )
}

function RuleRow({ deviceClass, devices, open, onToggle, onChanged }: { deviceClass: (typeof RULE_CLASSES)[number]; devices: Device[]; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const turnsOff = deviceClass !== '상시 가동'
  const turnsOn = deviceClass === '일반' && devices.some((device) => device.onReturn)
  return (
    <li className="rules__item">
      <button type="button" className="rules__row" aria-expanded={open} onClick={onToggle}>
        <span className="rules__class">
          <span className="list-card__title">{deviceClass}</span>
          <span className="list-card__meta">{devices.length > 0 ? devices.map((device) => device.label).join(', ') : '해당 기기 없음'}</span>
        </span>
        <Mark on={turnsOff} label="끄기" />
        <Mark on={turnsOn} label="다시 켜기" />
        <ChevronRight size={18} strokeWidth={2} className={`rules__chevron${open ? ' rules__chevron--open' : ''}`} aria-hidden="true" />
      </button>
      {open && devices.length > 0 && (
        <ul className="rules__devices">
          {devices.map((device) => (
            <DeviceEditor key={device.id} device={device} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function Devices() {
  const load = useCallback(() => api.devices(HOUSEHOLD), [])
  const { data, error, refresh } = usePolling(load)
  const skip = useDeviceAction(refresh)
  const [open, setOpen] = useState<DeviceClass[]>([])
  const devices = data?.items ?? []
  const unknown = devices.filter((device) => device.class === '미분류')
  const pending = devices.filter((device) => device.onboardingPending)
  const allOpen = RULE_CLASSES.every((item) => open.includes(item))

  const toggle = (item: DeviceClass) => setOpen(open.includes(item) ? open.filter((value) => value !== item) : [...open, item])

  return (
    <Shell title="우리 집 기기" subtitle={data ? `스마트 플러그 ${devices.length}대가 월패드에 연결돼 있어요` : undefined}>
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      {data && <DeviceOverview devices={devices} />}

      {unknown.length > 0 && (
        <ul className="stack">
          {unknown.map((device) => (
            <UnknownDevice key={device.id} device={device} onChanged={refresh} />
          ))}
        </ul>
      )}
      {pending.length > 0 && (
        <button
          type="button"
          className="text-button text-button--center"
          disabled={skip.busy}
          onClick={() => skip.run(() => Promise.all(pending.map((device) => api.skipOnboarding(HOUSEHOLD, device.id))))}
        >
          나중에 할게요
        </button>
      )}

      {data && (
        <section className="section" aria-labelledby="rules-title">
          <SectionHeader
            id="rules-title"
            aside={
              <button type="button" className="text-button" onClick={() => setOpen(allOpen ? [] : [...RULE_CLASSES])}>
                {allOpen ? '접기' : '분류 바꾸기'}
              </button>
            }
          >
            분류별 자동 동작
          </SectionHeader>
          <div className="card rules">
            <div className="rules__head" aria-hidden="true">
              <span>분류</span>
              <span>끄기</span>
              <span>다시 켜기</span>
              <span />
            </div>
            <ul>
              {RULE_CLASSES.map((item) => (
                <RuleRow
                  key={item}
                  deviceClass={item}
                  devices={devices.filter((device) => device.class === item)}
                  open={open.includes(item)}
                  onToggle={() => toggle(item)}
                  onChanged={refresh}
                />
              ))}
            </ul>
          </div>
          <p className="note note--left">상시 가동 기기는 제안에 넣지 않고, 실행은 항상 승인한 뒤에만 해요</p>
        </section>
      )}
    </Shell>
  )
}
