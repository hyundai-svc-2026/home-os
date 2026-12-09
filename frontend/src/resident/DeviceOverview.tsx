import { Plug } from 'lucide-react'
import type { Device } from '../api/types'

export function DeviceOverview({ devices }: { devices: Device[] }) {
  const on = devices.filter((device) => device.switch === 'on').length
  return (
    <section className="card devices-now" aria-labelledby="devices-now-title">
      <div className="card__head">
        <h3 id="devices-now-title" className="card__title">
          지금 우리 집은
        </h3>
        <p className="devices-now__count">
          <strong>{on}대</strong> 켜짐
        </p>
      </div>
      <ul className="devices-now__list">
        {devices.map((device) => {
          const isOn = device.switch === 'on'
          return (
            <li key={device.id} className={`device-dot${isOn ? ' device-dot--on' : ''}`}>
              <span className="device-dot__circle">
                <Plug size={26} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="device-dot__name">{device.label}</span>
              <span className="device-dot__state">{device.switch === null ? '연결 안 됨' : isOn ? '켜짐' : '꺼짐'}</span>
              <span className="pill">{device.class}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
