#!/usr/bin/env python3
"""라즈베리 파이 입력 송신 (T07·T08). 버튼 3개(카드키, 입차, 출차)를 서버로 보낸다.

규격: docs/API_SPECIFICATION_IOT.md 4절. 표준 라이브러리만 쓰며, 버튼은 gpiozero 가 있을 때만 쓴다.

    python3 sender.py                 # 버튼 (gpiozero 없거나 핀을 못 열면 키보드)
    python3 sender.py --keyboard      # 키보드: 1/c 카드키, 2/i 입차, 3/o 출차, q 종료
    python3 sender.py --send exit     # 한 번만 보내고 종료 (cardkey|enter|exit)

설정: 같은 폴더의 config.json (config.example.json 을 복사해 서버 주소를 고친다. git 제외)
"""

import argparse
import json
import os
import signal
import sys
import threading
import time
import urllib.error
import urllib.request
from uuid import uuid4

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CONFIG = os.path.join(HERE, "config.json")

DEFAULTS = {
    "server_url": "http://127.0.0.1:8000",
    "household": "103-804",
    "pins": {"cardkey": 17, "enter": 27, "exit": 22},
    "timeout": 3.0,
    "retry_delay": 0.5,
    "bounce_time": 0.2,
}

LABELS = {"cardkey": "카드키", "enter": "입차", "exit": "출차"}
KEYS = {"1": "cardkey", "c": "cardkey", "2": "enter", "i": "enter", "3": "exit", "o": "exit"}


def load_config(path):
    cfg = json.loads(json.dumps(DEFAULTS))
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        pins = data.pop("pins", None) or {}
        cfg.update(data)
        cfg["pins"].update(pins)
    return cfg


def build_event(kind, cfg):
    """(경로, 본문). 시각은 보내지 않는다 (서버가 시연용 시계로 붙인다)."""
    hh = cfg["household"]
    if kind == "cardkey":
        return "/access-events", {"place": "G-103-ENT", "household": hh}
    if kind == "enter":
        return "/vehicle-events", {"place": "G-PARK", "household": hh, "direction": "입차"}
    if kind == "exit":
        return "/vehicle-events", {"place": "G-PARK", "household": hh, "direction": "출차"}
    return None


def _post(url, body, timeout, event_id):
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    try:
        req = urllib.request.Request(url, data=data, method="POST",
                                     headers={"Content-Type": "application/json", "Idempotency-Key": event_id})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:  # 연결 실패, 시간 초과, 잘못된 응답·주소 모두 실패로 보고 재전송
        return None


def send_event(kind, cfg):
    """보내고 상태 코드만 확인한다. 2xx 가 아니면(연결 실패 포함) 1회 재전송."""
    ev = build_event(kind, cfg)
    if ev is None:
        return {"ok": False, "kind": kind, "status": None, "attempts": 0}
    path, body = ev
    url = cfg["server_url"].rstrip("/") + path
    event_id = uuid4().hex
    status, attempts = None, 0
    for attempt in (1, 2):
        attempts = attempt
        status = _post(url, body, float(cfg["timeout"]), event_id)
        if status is not None and 200 <= status < 300:
            break
        if attempt == 1:
            time.sleep(float(cfg.get("retry_delay") or 0))
    ok = status is not None and 200 <= status < 300
    return {"ok": ok, "kind": kind, "status": status, "attempts": attempts}


def _report(r, out):
    label = LABELS.get(r["kind"], r["kind"])
    stamp = time.strftime("%H:%M:%S")
    if r["ok"]:
        out.write(f"{stamp} {label} 전송 완료 ({r['status']}, {r['attempts']}회)\n")
    else:
        out.write(f"{stamp} {label} 전송 실패 (응답 {r['status']}, {r['attempts']}회)\n")
    out.flush()


def run_keyboard(cfg, inp=sys.stdin, out=sys.stdout):
    out.write("키보드 입력: 1/c 카드키, 2/i 입차, 3/o 출차, q 종료\n")
    out.flush()
    for line in inp:
        key = line.strip().lower()
        if not key:
            continue
        if key == "q":
            break
        kind = KEYS.get(key)
        if kind is None:
            out.write(f"알 수 없는 입력: {key}\n")
            out.flush()
            continue
        _report(send_event(kind, cfg), out)


class _Buttons:
    def __init__(self, buttons):
        self.buttons = buttons

    def close(self):
        for b in self.buttons:
            b.close()


def setup_buttons(cfg, out=sys.stdout):
    """핀마다 gpiozero Button (내부 풀업, 버튼은 핀과 GND 사이). 누를 때 1회 전송."""
    from gpiozero import Button

    made = []
    busy = threading.Lock()

    def handler(kind):
        def on_press():
            # 버튼 처리 스레드를 막지 않도록 별도 스레드에서 전송
            def work():
                with busy:  # 연속 입력은 순서대로 보낸다
                    try:
                        _report(send_event(kind, cfg), out)
                    except Exception as e:  # 스레드가 조용히 죽지 않게 한다
                        out.write(f"{LABELS[kind]} 전송 오류: {e}\n")
                        out.flush()
            threading.Thread(target=work, daemon=True).start()
        return on_press

    try:
        for kind in ("cardkey", "enter", "exit"):
            b = Button(cfg["pins"][kind], pull_up=True, bounce_time=cfg.get("bounce_time"))
            b.when_pressed = handler(kind)
            made.append(b)
    except Exception:
        for b in made:
            b.close()
        raise
    return _Buttons(made)


def main(argv=None):
    ap = argparse.ArgumentParser(description="home-os 라즈베리 파이 입력 송신")
    ap.add_argument("--config", default=DEFAULT_CONFIG)
    ap.add_argument("--keyboard", action="store_true", help="버튼 대신 키보드 입력")
    ap.add_argument("--send", choices=sorted(LABELS), help="한 번만 보내고 종료")
    args = ap.parse_args(argv)
    cfg = load_config(args.config)
    print(f"서버: {cfg['server_url']}  세대: {cfg['household']}", flush=True)

    if args.send:
        r = send_event(args.send, cfg)
        _report(r, sys.stdout)
        return 0 if r["ok"] else 1
    if not args.keyboard:
        try:
            buttons = setup_buttons(cfg)
        except Exception as e:  # gpiozero 없음, 핀 사용 불가 등
            print(f"버튼을 쓸 수 없어 키보드 입력으로 전환합니다: {e}", flush=True)
        else:
            pins = cfg["pins"]
            print(f"버튼 대기: 카드키 GPIO{pins['cardkey']}, 입차 GPIO{pins['enter']}, "
                  f"출차 GPIO{pins['exit']} (Ctrl+C 종료)", flush=True)
            try:
                signal.pause()
            except KeyboardInterrupt:
                pass
            finally:
                buttons.close()
            return 0
    try:
        run_keyboard(cfg)
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
