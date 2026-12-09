# API 명세: IoT·기기 연동
 
| 항목 | 내용 |
| --- | --- |
| 문서 상태 | 확정 (2026-12-08) |
| 작성 | 김채원 (기기 연동부) |
| 근거 문서 | `FUNCTIONAL_SPECIFICATION.md` |
| 위치 | `API_SPECIFICATION.md`의 IoT 절. 서버 핵심 API는 상연 작성 |
 
이 문서의 모든 항목은 기능 명세서의 기능 번호를 근거로 한다. 기능 명세서에 없는 동작은 정의하지 않는다.
 
## 1. 범위와 기능 대응
 
| 구분 | 항목 | 기능 번호 | 구현 | 호출 |
| --- | --- | --- | --- | --- |
| 함수 | `devices.list_devices()` | A01 | 채원 | 서버 |
| 함수 | `devices.get_status(device_id)` | A01 | 채원 | 서버 |
| 함수 | `devices.set_switch(device_id, command)` | A07, A08, A17 | 채원 | 서버 |
| 함수 | `devices.mock_set()`, `devices.mock_reset()` | A18 | 채원 | 서버 (개발 중) |
| 송신 | `POST /access-events` | T07, T12 | 수신: 상연 / 송신: 채원 | 라즈베리 파이 |
| 송신 | `POST /vehicle-events` | T08, T12 | 수신: 상연 / 송신: 채원 | 라즈베리 파이 |
 
기기 연동부의 책임은 기기와의 통신까지이다. 어떤 기기를 언제 끌지(A02–A06), 기기 분류와 상태, 금지 규칙, 제안, 결과 알림은 서버의 책임이며 이 문서의 범위가 아니다.
 
## 2. 공통 사항
 
### 2.1 모듈
 
- 위치: `backend/` 안의 Python 모듈 `devices.py`. 서버가 `from devices import list_devices, get_status, set_switch`로 호출한다. 별도 서버를 실행하지 않는다
- Python 3.10 이상, 표준 라이브러리만 사용한다
- 모든 함수는 예외를 던지지 않고 `ok`와 `error`가 포함된 dict를 반환한다
 
### 2.2 환경 변수
 
| 이름 | 값 | 설명 |
| --- | --- | --- |
| `DEVICE_MODE` | `mock` \| `real` | 기본값 `mock`. `real`이면 실기기 |
| `SMARTTHINGS_TOKEN` | 개인용 토큰 | `real`에서만 필요. 코드와 저장소에 포함하지 않는다. 24시간 뒤 만료되므로 촬영 당일 재발급 |
| `DEVICE_MOCK_FAIL` | 기기 번호 | `mock`에서 해당 기기의 `set_switch`를 `NOT_CONFIRMED`로 실패 처리 |
 
### 2.3 기기 번호
 
| 기기 번호 | 이름 | 실제 기기 | 보호 기기 |
| --- | --- | --- | --- |
| `plug-A` | 전기히터 | 스마트 플러그 1 | 아니오 |
| `plug-B` | 공유기 | 스마트 플러그 2 | 예 |
| `plug-C` | 셋톱박스 | 셋톱박스용 플러그 | 아니오 |
 
- 서버는 기기 번호만 사용한다. 스마트싱스 기기 번호와의 대응표는 `devices.py`가 가진다
- 대응표 값 `virtual`은 플러그 없이 상태만 메모리에 두는 가상(목업) 기기이다. 모든 기기에 쓸 수 있다. 시작 상태는 가짜 모드와 같고(켜짐, 시작 전력), 켜고 끄면 상태가 바뀐다. 보호 기기의 끄기는 가상이어도 `PROTECTED`이다. 서버를 다시 시작하면 시작 상태로 돌아간다
- 대응표에 없는 기기가 스마트싱스에 있으면 `new-` + 스마트싱스 기기 번호 앞 8자리로 반환한다 (A16 설계용)
- `label`은 표시용 이름이다. 기기 분류와 상태는 서버의 세대 데이터가 가진다
 
### 2.4 오류 코드
 
| 코드 | 의미 | 서버 처리 | 입주민 알림 문구 |
| --- | --- | --- | --- |
| `TOKEN_EXPIRED` | 토큰 만료 또는 오류 | 제안을 차단 실패로 처리. 채원에게 전달해 재발급 | 기기에 연결할 수 없습니다. |
| `NO_RESPONSE` | 스마트싱스 또는 기기 무응답 | 제안을 차단 실패로 처리 | 기기가 응답하지 않습니다. |
| `NOT_CONFIRMED` | 명령은 전달되었으나 20초 안에 상태가 바뀌지 않음 | 제안을 차단 실패로 처리 | 꺼지지 않았습니다. 직접 확인해 주세요. |
| `PROTECTED` | 보호 기기에 대한 끄기 명령 | 결함으로 보고 로그 기록 | 보내지 않음 |
| `UNKNOWN_DEVICE` | 없는 기기 번호 | 결함. 기기 번호 확인 | 보내지 않음 |
| `BAD_COMMAND` | `on`, `off` 외의 명령 | 결함 | 보내지 않음 |
| `MOCK_ONLY` | `real` 모드에서 테스트 함수 호출 | 무시 | 보내지 않음 |
 
제안 상태와의 대응(기능 명세서 7.12): `set_switch`가 `ok: true, confirmed: true`이면 처리 완료, 그 밖은 모두 차단 실패이다.
 
## 3. 함수
 
### 3.1 `list_devices()` — 기기 목록 조회 (A01)
 
연결된 기기 전체의 목록과 현재 상태를 반환한다. 서버는 외출 신호를 받았을 때 이 함수로 켜져 있는 기기를 확인한다.
 
- 인자: 없음
- 처리 시간: 기기 수 × 약 0.5초
 
처리
 
1. 스마트싱스 기기 목록을 조회한다 (`GET /v1/devices`)
2. 기기별 상태를 조회한다 (`GET /v1/devices/{id}/status`, switch·powerMeter)
3. 스마트싱스 기기 번호를 기기 번호로 변환하고 보호 기기 여부를 붙인다
 
반환
 
```json
{
  "ok": true,
  "devices": [
    { "id": "plug-A", "label": "전기히터", "switch": "on", "power": 850.0, "protected": false },
    { "id": "plug-B", "label": "공유기", "switch": "on", "power": 12.0, "protected": true }
  ],
  "error": null
}
```
 
실패 시 `{ "ok": false, "devices": [], "error": "TOKEN_EXPIRED" }` 형식이다. 가능한 오류: `TOKEN_EXPIRED`, `NO_RESPONSE`. `ok`가 false이면 서버는 제안을 생성하지 않는다.
 
### 3.2 `get_status(device_id)` — 기기 상태 조회 (A01)
 
기기 한 대의 전원 상태와 사용 전력을 반환한다.
 
| 인자 | 형식 | 설명 |
| --- | --- | --- |
| `device_id` | str | 기기 번호. 예: `plug-A` |
 
- 처리 시간: 약 0.5초
 
반환
 
```json
{
  "ok": true,
  "id": "plug-A",
  "switch": "on",
  "power": 850.0,
  "readAt": "2026-12-09T08:10:05+09:00",
  "error": null
}
```
 
- `switch`: `"on"` \| `"off"`
- `power`: 사용 전력(W). 측정을 지원하지 않는 기기는 null
- `readAt`: 실제 시각이며 기록용이다. 판단에는 서버의 시연용 시계를 사용한다 (기능 명세서 7.9)
 
실패 시 `{ "ok": false, "id": "plug-A", "error": "NO_RESPONSE" }` 형식이다. 가능한 오류: `UNKNOWN_DEVICE`, `TOKEN_EXPIRED`, `NO_RESPONSE`.
 
### 3.3 `set_switch(device_id, command)` — 켜기·끄기와 확인 (A07, A08, A17)
 
기기에 명령을 전송하고, 실제 상태가 바뀐 것을 확인한 뒤 반환한다.
 
| 인자 | 형식 | 설명 |
| --- | --- | --- |
| `device_id` | str | 기기 번호 |
| `command` | str | `"on"` \| `"off"` |
 
- 처리 시간: 최대 20초. 반환할 때까지 호출한 쪽이 대기한다. FastAPI에서는 경로 함수를 `def`로 선언하거나 `run_in_threadpool`로 호출한다. 승인 요청에는 "승인됨"을 먼저 응답하고 결과는 알림 조회로 전달하는 방식을 권장한다
 
처리
 
1. `command`가 `on`, `off`가 아니면 `BAD_COMMAND`
2. 보호 기기에 `off`가 요청되면 명령을 전송하지 않고 `PROTECTED` (A17). 보호 기기에 `on`은 허용한다
3. 현재 상태가 요청 상태와 같으면 명령을 전송하지 않고 성공을 반환한다
4. 명령을 전송한다 (`POST /v1/devices/{id}/commands`, component `main`, capability `switch`) (A07)
5. 2초 간격으로 상태를 다시 조회한다. 요청 상태가 되면 `confirmed: true` (A08)
6. 20초 안에 바뀌지 않으면 `NOT_CONFIRMED`
 
반환
 
```json
{
  "ok": true,
  "id": "plug-A",
  "command": "off",
  "confirmed": true,
  "switch": "off",
  "tookSeconds": 4.1,
  "error": null
}
```
 
| 항목 | 설명 |
| --- | --- |
| `ok` | 명령이 기기까지 전달되었는가 |
| `confirmed` | 다시 조회한 상태가 요청 상태인가 |
| `switch` | 마지막으로 조회한 상태. 조회하지 못했으면 null |
| `tookSeconds` | 소요 시간 |
 
실패 예
 
```json
{ "ok": true,  "id": "plug-A", "command": "off", "confirmed": false, "switch": "on", "tookSeconds": 20.0, "error": "NOT_CONFIRMED" }
{ "ok": false, "id": "plug-B", "command": "off", "confirmed": false, "switch": "on", "tookSeconds": 0.0, "error": "PROTECTED" }
{ "ok": false, "id": "plug-A", "command": "off", "confirmed": false, "switch": null, "tookSeconds": 0.3, "error": "TOKEN_EXPIRED" }
```
 
가능한 오류: 2.4의 `MOCK_ONLY`를 제외한 전부.
 
### 3.4 `mock_set()`, `mock_reset()` — 가짜 기기 조작 (A18)
 
`DEVICE_MODE=mock`에서 가짜 기기의 상태를 바꾼다. `real`에서는 동작하지 않고 `MOCK_ONLY`를 반환한다.
 
```python
mock_set(device_id: str, switch: str = None, power: float = None) -> dict   # 지정한 값만 변경
mock_reset() -> dict                                                        # 시작 상태로 복원
```
 
가짜 모드의 동작
 
| 항목 | 동작 |
| --- | --- |
| 시작 상태 | `plug-A` on 850W, `plug-B` on 12W |
| 끄기 | 즉시 off, 0W. `tookSeconds` 1초 이내 |
| 켜기 | 즉시 on, 시작 상태의 전력값 |
| 보호 기기 | 실기기와 동일하게 `PROTECTED` |
| 실패 재현 | `DEVICE_MOCK_FAIL=plug-A`이면 `plug-A`의 `set_switch`가 `NOT_CONFIRMED` |
 
반환과 형식은 실기기 모드와 같다. 서버는 가짜 모드로 개발하고, 통합할 때 환경 변수만 바꾼다.
 
```python
mock_set("plug-A", "on", 1200.0)   # 미분류 기기가 높은 전력으로 켜진 상황 (기능 명세서 7.11의 4번)
mock_set("plug-A", "off")          # 대상 기기가 꺼져 있어 제안이 생기지 않는 상황
```
 
## 4. 라즈베리 파이 송신 규격
 
라즈베리 파이는 버튼 입력을 서버로 전송한다. 수신 API의 처리와 응답은 서버 핵심 API 절(상연 작성)에 정의하며, 아래는 라즈베리 파이가 지키는 송신 규격이다.
 
| 버튼 | 요청 | 본문 | 기능 |
| --- | --- | --- | --- |
| 카드키 | `POST /access-events` | `{"place": "G-103-ENT", "household": "103-804"}` | T07, T12 (귀가) |
| 입차 | `POST /vehicle-events` | `{"place": "G-PARK", "household": "103-804", "direction": "입차"}` | T08 |
| 출차 | `POST /vehicle-events` | `{"place": "G-PARK", "household": "103-804", "direction": "출차"}` | T08, T12 (외출) |
 
- 헤더: `Content-Type: application/json`. 인증 없음 (동일 와이파이 내 시연용)
- 송신기는 같은 버튼 입력의 재시도에 같은 `Idempotency-Key`를 사용한다. 서버는 최근 재시도 키와 응답을 저장하며, 같은 요청은 재시작 이후에도 다시 처리하지 않는다.
- 시각은 전송하지 않는다. 서버가 시연용 시계로 붙인다
- 세대는 데모에서 `103-804`로 고정한다
- 응답은 상태 코드만 확인한다. 2xx가 아니면 1회 재전송한다
- 서버 주소는 라즈베리 파이의 설정 파일에 둔다. 서버는 `0.0.0.0`으로 실행해야 한다
- 라즈베리 파이는 기기를 직접 제어하지 않는다. 출차를 받은 서버가 `list_devices()`를 호출한다
- 엘리베이터 호출과 외출 버튼(`POST /presence-events`, T12)은 라즈베리 파이가 아니라 D1 화면이 전송하며 서버 핵심 API 절에서 정의한다
 
## 5. 인수 기준
 
| 단계 | 채원이 전달하는 것 | 확인 방법 |
| --- | --- | --- |
| 1 | 가짜 모드가 동작하는 `devices.py` | `python -c "from devices import *; print(list_devices())"`가 두 기기를 반환 |
| 2 | 실기기 동작 (함수 형식 동일) | `DEVICE_MODE=real`에서 `set_switch("plug-A", "off")`가 `confirmed: true`, 플러그가 실제로 꺼짐 |
| 3 | 보호 기기 차단 | `set_switch("plug-B", "off")`가 `PROTECTED`, 플러그가 켜진 채 유지 |
| 4 | 라즈베리 파이 코드 | 버튼을 누르면 서버가 4절 규격의 요청을 수신 |
| 5 | 통합 | 기능 명세서 11절의 장면 2, 2-1, 2-2가 실기기로 통과 |
 
## 6. 변경 규칙
 
- 함수 이름, 인자, 반환 항목을 바꿀 때는 기능 명세서의 해당 기능을 먼저 확인하고, 상연과 합의한 뒤 이 문서를 고친다
- 반환 항목의 추가는 사전 합의 없이 가능하다. 삭제와 이름 변경은 합의가 필요하다

## 7. 로컬 연동 확인

기본 `mock` 모드는 `docker compose up --build --wait backend`로 실행한다. 실기기 시험은 저장소 루트의 로컬 `.env`에서 `DEVICE_MODE=real`, `SMARTTHINGS_TOKEN`, `SMARTTHINGS_DEVICE_MAP`을 설정하고 같은 명령을 사용한다. 대응표는 `plug-A=<기기 ID>,plug-B=virtual,plug-C=virtual` 형식이다. 서버는 세 기기가 모두 대응돼야 상태를 읽는다. 실물 플러그가 없는 기기는 `virtual`로 두고, 플러그를 연결한 기기는 `virtual` 대신 해당 ID를 지정한다. 실물 플러그에는 컴퓨터를 연결하지 않는다(서버는 승인 즉시 전원을 차단한다).

라즈베리 파이에서는 `raspberry/config.example.json`을 `raspberry/config.json`으로 복사하고 `server_url`에 같은 네트워크의 백엔드 주소를 지정한다. `python3 raspberry/sender.py`는 GPIO 버튼을 대기하며 `--keyboard`는 키보드 시험 모드다.

서버는 실제 스위치 상태를 확인한 결과만 완료로 기록한다. 명령 확인 중 재시작하면 SmartThings에서 상태를 다시 읽고, 확인되지 않은 명령은 실패로 남긴다. 정전 시작 시각이 지난 미실행 차단 예약은 종료하고, 확인된 복구 단계는 저장된 예약으로 이어서 처리한다.
 
