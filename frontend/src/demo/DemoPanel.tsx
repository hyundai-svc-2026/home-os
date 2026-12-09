import { useCallback, useState } from 'react'
import { api } from '../api/client'
import type { PresenceSignal } from '../api/types'
import { formatDate, formatTime } from '../lib/format'
import { announceChange } from '../lib/refreshChannel'
import { usePolling } from '../lib/usePolling'
import { CAPTURE_SCENES, HOUSEHOLD, prepareDemo, SCENARIO } from './scenario'
import './demo.css'

type LogEntry = { id: number; ok: boolean; text: string }

const PRESENCE_SIGNALS: PresenceSignal[] = ['엘리베이터 호출', '외출 버튼']

export function DemoPanel() {
  const loadClock = useCallback(() => api.getClock(), [])
  const { data: clock, refresh: refreshClock } = usePolling(loadClock, 1000)
  const [busy, setBusy] = useState<string | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [clockInput, setClockInput] = useState('2026-12-09T07:30')
  const loadDevices = useCallback(() => api.devices(HOUSEHOLD), [])
  const devices = usePolling(loadDevices, 3000)
  const [powerInput, setPowerInput] = useState<Record<string, string>>({})

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key)
    try {
      const text = await action()
      setLog((entries) => [{ id: Date.now(), ok: true, text }, ...entries])
    } catch (reason) {
      const text = reason instanceof Error ? reason.message : String(reason)
      setLog((entries) => [{ id: Date.now(), ok: false, text }, ...entries])
    } finally {
      setBusy(null)
      announceChange()
      refreshClock()
    }
  }

  return (
    <div className="demo">
      <header className="demo__header">
        <h1 className="demo__title">시연 조작</h1>
        <p className="demo__clock" aria-live="polite">
          {clock ? `${formatDate(clock.now)} ${formatTime(clock.now)}` : '시계를 불러오는 중'}
        </p>
      </header>

      <section className="demo__section" aria-labelledby="prepare-title">
        <h2 id="prepare-title">준비</h2>
        <p className="demo__hint">
          처음 시연할 때와 다시 시연할 때 누릅니다. 시연 데이터를 처음 상태로 되돌리고, 12월 8일 20:00에 공지 7건을 전달한 뒤 12월 9일 07:30으로 맞춥니다.
        </p>
        <button type="button" className="demo__primary" disabled={busy !== null} onClick={() => run('prepare', prepareDemo)}>
          시연 준비
        </button>
      </section>

      <section className="demo__section" aria-labelledby="scenario-title">
        <h2 id="scenario-title">시연 순서</h2>
        <ol className="demo__steps">
          {SCENARIO.map((step) => (
            <li key={step.id}>
              <button type="button" disabled={busy !== null} onClick={() => run(step.id, step.run)}>
                <span className="demo__step-clock">{step.clock}</span>
                <span>{step.label}</span>
                <span className="demo__step-scene">{step.scene}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="demo__section" aria-labelledby="capture-title">
        <h2 id="capture-title">장표 캡처용 장면</h2>
        <p className="demo__hint">영상 시연이 끝난 뒤에 누릅니다. 셋톱박스 분류와 전력을 바꾸므로 다시 시연하려면 시연 준비를 누르세요.</p>
        <ol className="demo__steps">
          {CAPTURE_SCENES.map((step) => (
            <li key={step.id}>
              <button type="button" disabled={busy !== null} onClick={() => run(step.id, step.run)}>
                <span className="demo__step-clock">{step.clock}</span>
                <span>{step.label}</span>
                <span className="demo__step-scene">{step.scene}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="demo__hint">
          화면 바로 열기: <a href="/before">적용 전 게시판</a> · <a href="/">입주민 알림</a> · <a href="/devices">우리 집 기기</a> ·{' '}
          <a href="/interests">내 관심 정보</a> · <a href="/admin?notice=N-009">관리사무소 공지</a> · <a href="/admin?tab=inquiries">입주민 문의</a>
        </p>
      </section>

      <section className="demo__section" aria-labelledby="signals-title">
        <h2 id="signals-title">신호와 시계</h2>
        <div className="demo__row">
          <button type="button" disabled={busy !== null} onClick={() => run('in', async () => (await api.vehicle(HOUSEHOLD, '입차'), '입차를 보냈습니다.'))}>
            입차
          </button>
          <button type="button" disabled={busy !== null} onClick={() => run('out', async () => (await api.vehicle(HOUSEHOLD, '출차'), '출차를 보냈습니다.'))}>
            출차
          </button>
          <button type="button" disabled={busy !== null} onClick={() => run('card', async () => (await api.access(HOUSEHOLD), '카드키를 보냈습니다.'))}>
            카드키
          </button>
          {PRESENCE_SIGNALS.map((signal) => (
            <button
              key={signal}
              type="button"
              disabled={busy !== null}
              onClick={() => run(signal, async () => (await api.presence(HOUSEHOLD, signal), `${signal}을 보냈습니다.`))}
            >
              {signal}
            </button>
          ))}
        </div>
        <div className="demo__row">
          <button type="button" disabled={busy !== null} onClick={() => run('parcel', async () => `택배 ${(await api.addParcel(HOUSEHOLD, 1)).id}를 등록했습니다.`)}>
            택배 등록
          </button>
          <button type="button" disabled={busy !== null} onClick={() => run('clear', async () => `알림 ${(await api.clearNotifications(HOUSEHOLD)).removed}건을 비웠습니다.`)}>
            알림 비우기
          </button>
        </div>
        <form
          className="demo__row"
          onSubmit={(event) => {
            event.preventDefault()
            run('clock', async () => `시계를 ${formatTime((await api.setClock(`${clockInput}:00+09:00`)).now)}로 맞췄습니다.`)
          }}
        >
          <label className="demo__field">
            <span>시계</span>
            <input type="datetime-local" value={clockInput} onChange={(event) => setClockInput(event.target.value)} required />
          </label>
          <button type="submit" disabled={busy !== null}>
            맞추기
          </button>
        </form>
      </section>

      <section className="demo__section" aria-labelledby="devices-title">
        <h2 id="devices-title">기기 관측값</h2>
        <p className="demo__hint">
          가짜 기기 모드에서 플러그의 전원과 사용 전력을 바꿉니다. 외출 중에 바꾸면 집 안 활동 신호로 처리됩니다(장면 7·8 화면 캡처용).
        </p>
        <ul className="demo__devices">
          {devices.data?.items.map((device) => (
            <li key={device.id} className="demo__row">
              <span className="demo__device-name">
                {device.label} ({device.id}) · {device.class} · {device.switch === 'on' ? '켜짐' : '꺼짐'} {Math.round(device.power ?? 0)}W
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  run(`switch-${device.id}`, async () => {
                    const next = device.switch === 'on' ? 'off' : 'on'
                    await api.simulateDevice(HOUSEHOLD, device.id, { switch: next })
                    return `${device.label} 전원을 ${next === 'on' ? '켰' : '껐'}습니다.`
                  })
                }
              >
                {device.switch === 'on' ? '끄기' : '켜기'}
              </button>
              <label className="demo__field">
                <span>전력(W)</span>
                <input
                  type="number"
                  min={0}
                  value={powerInput[device.id] ?? ''}
                  onChange={(event) => setPowerInput({ ...powerInput, [device.id]: event.target.value })}
                />
              </label>
              <button
                type="button"
                disabled={busy !== null || !powerInput[device.id]}
                onClick={() =>
                  run(`power-${device.id}`, async () => {
                    const watts = Number(powerInput[device.id])
                    await api.simulateDevice(HOUSEHOLD, device.id, { switch: 'on', power: watts })
                    return `${device.label} 사용 전력을 ${watts}W로 바꿨습니다.`
                  })
                }
              >
                전력 적용
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="demo__section" aria-labelledby="log-title">
        <h2 id="log-title">기록</h2>
        {log.length === 0 ? (
          <p className="demo__hint">아직 실행한 조작이 없습니다.</p>
        ) : (
          <ul className="demo__log" aria-live="polite">
            {log.map((entry) => (
              <li key={entry.id} className={entry.ok ? '' : 'demo__log--error'}>
                {entry.text}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
