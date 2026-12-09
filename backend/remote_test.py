"""휴대폰에서 devices.py 를 눌러 보는 시험용 웹 화면. 정식 서버가 아니다.

    cd backend
    DEVICE_MODE=real SMARTTHINGS_TOKEN=... python3 remote_test.py --safe-host pi-station

실행하면 접속 주소를 출력한다. 주소의 임의 문자열을 아는 같은 와이파이 기기만 쓸 수 있다.
--safe-host: plug-A 에 컴퓨터가 꽂혀 있을 때 지정한다. 끄기 전에 ssh 로 정상 종료하고,
접속이 끊긴 것을 확인한 경우에만 전원을 끈다. 접속할 수 없으면 끄지 않는다.
"""

import argparse
import json
import secrets
import socket
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import devices

PAGE = """<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>기기 시험</title>
<style>
body{font-family:system-ui;margin:0;padding:20px;background:#f4f5f7;color:#111}
.card{background:#fff;border-radius:14px;padding:16px;margin-bottom:12px}
button{font-size:18px;padding:14px 0;width:48%;border:0;border-radius:10px;background:#1f6feb;color:#fff}
button.off{background:#555;margin-left:4%}button:disabled{opacity:.4}
#msg{min-height:3em;white-space:pre-wrap}
</style>
<h2>기기 시험</h2><div id="list"></div><p id="msg"></p>
<script>
const $=id=>document.getElementById(id);
async function refresh(){
  const r=await (await fetch('status')).json();
  if(!r.ok){$('msg').textContent='조회 실패: '+r.error;return}
  $('list').replaceChildren(...r.devices.map(d=>{
    const c=document.createElement('div');c.className='card';
    const t=document.createElement('p');
    t.textContent=d.label+' · '+(d.switch=='on'?'켜짐':'꺼짐')+(d.protected?' · 보호 기기':'');
    c.append(t);
    for(const cmd of ['on','off']){
      const b=document.createElement('button');b.textContent=cmd=='on'?'켜기':'끄기';b.className=cmd;
      b.onclick=()=>send(d,cmd);c.append(b);
    }
    return c;
  }));
}
async function send(d,cmd){
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  $('msg').textContent=d.label+' 처리 중… (컴퓨터 종료는 약 1분)';
  try{
    const r=await (await fetch('switch',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:d.id,command:cmd})})).json();
    $('msg').textContent=r.confirmed?d.label+(cmd=='on'?' 켰습니다':' 껐습니다'):(r.message||'실패: '+r.error);
  }catch(e){$('msg').textContent='연결 실패'}
  await refresh();
}
refresh();
</script></html>"""

_busy = threading.Lock()


def _ssh(host, command):
    try:
        return subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=6", host, command],
                              capture_output=True, timeout=20).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def shut_down(host, ssh=_ssh, sleep=time.sleep):
    """정상 종료하고 접속이 끊긴 것까지 확인하면 True. 확신할 수 없으면 False."""
    if not ssh(host, "sudo -n shutdown -h now"):
        return False
    for _ in range(12):
        sleep(10)
        if not ssh(host, "true"):
            sleep(30)  # 접속이 끊긴 뒤 저장 장치 쓰기가 끝나기를 기다린다
            return True
    return False


def switch(device_id, command, safe_host=None):
    with _busy:  # 두 번 눌러도 한 번에 하나씩
        if safe_host and device_id == "plug-A" and command == "off":
            status = devices.get_status(device_id)
            if status.get("switch") == "on" and not shut_down(safe_host):
                return {"ok": False, "confirmed": False, "error": "NOT_CONFIRMED",
                        "message": "컴퓨터를 정상 종료하지 못해 끄지 않았습니다. 켠 지 얼마 안 됐으면 1분 뒤 다시 누르세요."}
        return devices.set_switch(device_id, command)


def make_handler(key, safe_host):
    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, body, kind="application/json"):
            data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == f"/{key}/":
                return self._send(200, PAGE, "text/html")
            if self.path == f"/{key}/status":
                r = devices.list_devices()
                r["devices"] = [d for d in r["devices"] if d["id"].startswith("plug-")]
                return self._send(200, r)
            self._send(404, {"ok": False})

        def do_POST(self):
            # JSON 만 받는다: 다른 웹 페이지의 단순 폼 전송을 막는다
            if self.path != f"/{key}/switch" or self.headers.get("Content-Type") != "application/json":
                return self._send(404, {"ok": False})
            try:
                body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 1000)))
                device_id, command = body["id"], body["command"]
            except (ValueError, KeyError, TypeError):
                return self._send(400, {"ok": False, "error": "BAD_COMMAND"})
            self._send(200, switch(device_id, command, safe_host))

        def log_message(self, *args):  # 주소의 임의 문자열을 기록에 남기지 않는다
            pass

    return Handler


def _lan_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))  # 실제로 보내지 않는다. 사용할 인터페이스만 알아낸다
            return s.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def main():
    ap = argparse.ArgumentParser(description="휴대폰 시험용 웹 화면")
    ap.add_argument("--port", type=int, default=8808)
    ap.add_argument("--safe-host", help="plug-A 에 꽂힌 컴퓨터의 ssh 이름")
    args = ap.parse_args()
    key = secrets.token_urlsafe(6)
    server = ThreadingHTTPServer(("0.0.0.0", args.port), make_handler(key, args.safe_host))
    print(f"휴대폰에서 열기: http://{_lan_ip()}:{args.port}/{key}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
