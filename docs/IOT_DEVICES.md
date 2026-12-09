# 기기 연동부 사용 안내

형식과 오류 코드의 기준은 `docs/API_SPECIFICATION_IOT`이다. 이 문서는 사용 방법만 적는다.

| 파일 | 내용 |
| --- | --- |
| `backend/devices.py` | 기기 목록·상태 조회, 켜기·끄기와 확인, 보호 기기 차단, 가짜 기기 모드 (A01, A07, A08, A17, A18) |
| `backend/tests/` | `devices.py` 시험. real 경로는 가짜 SmartThings 서버(`fake_smartthings.py`)로 검증 |
| `raspberry/sender.py` | 라즈베리 파이 버튼 3개(카드키, 입차, 출차) 송신 (T07·T08) |
| `raspberry/tests/` | 송신 코드 시험. 가짜 수신 서버와 gpiozero 가짜 핀 사용 |

Python 3.10 이상, 표준 라이브러리만 사용한다(버튼은 라즈베리 파이 OS에 기본 설치된 `gpiozero`).

## 1. 서버에서 쓰기 (상연)

```python
# backend/ 안에서 실행하거나 backend/ 를 sys.path 에 넣는다
from devices import list_devices, get_status, set_switch, mock_set, mock_reset

list_devices()                 # {"ok": True, "devices": [plug-A, plug-B, plug-C], "error": None}
get_status("plug-C")           # {"ok": True, "id": "plug-C", "switch": "on", "power": 15.0, ...}
set_switch("plug-A", "off")    # 최대 약 20초 대기. confirmed 가 True 이면 처리 완료
set_switch("plug-B", "off")    # 항상 PROTECTED (공유기)
mock_set("plug-C", "on", 1200.0)   # 장면 7: 높은 전력
mock_set("plug-C", "off")          # 장면 8-1: D1 에서 전원을 직접 바꾼 상황
mock_reset()
```

- 기본은 가짜 모드(`DEVICE_MODE` 없음 또는 `mock`). 시작 상태: A on 850W, B on 12W, C on 15W
- 실패 화면 확인: `DEVICE_MOCK_FAIL=plug-A` (여러 대는 `plug-A,plug-C`). 즉시 `NOT_CONFIRMED`
- 모든 함수는 예외를 던지지 않는다. `ok`, `error`만 보면 된다. `list_devices`, `get_status`, `set_switch`는 실패해도 성공과 같은 키를 반환한다(값은 null 또는 빈 목록). `mock_set`, `mock_reset`의 실패는 `ok`, `error`(와 `id`)만 있다
- `set_switch`는 실기기에서 최대 약 20초 걸린다. FastAPI에서는 `def` 경로 함수 또는 `run_in_threadpool`로 호출한다
- 가짜 기기 상태는 프로세스 메모리에 있다. 서버를 다시 시작하면 시작 상태로 돌아간다. 작업자(worker)를 여러 개 띄우면 서로 다른 상태를 가지므로 1개로 실행한다
- 실기기 연결: 환경 변수만 바꾼다(2절)
- 라즈베리 파이는 응답을 받지 못하면 1회 재전송하므로, 첫 요청이 실제로는 도착했다면 같은 입력이 두 번 올 수 있다. 외출 제안 1회(7.8), 장소 알림 하루 1회(7.10) 규칙으로 중복 처리되는지 확인이 필요하다

## 2. 실기기 연결 (채원)

1. SmartThings 개인 토큰을 발급한다(24시간 유효, 촬영 당일 재발급). 파일에 두고 실행할 때 환경 변수로만 넘긴다. 저장소에 넣지 않는다
2. 대응표를 만든다. 기기 번호는 SmartThings 앱 또는 `GET /v1/devices`로 확인하고, 이름(label)이 맞는지 반드시 확인한다

   ```sh
   cp backend/device_map.example.json backend/device_map.json   # git 제외 파일
   # 값을 실제 스마트싱스 기기 번호로 바꾼다
   ```

   또는 환경 변수 `SMARTTHINGS_DEVICE_MAP="plug-A=<번호>,plug-B=virtual,plug-C=<번호>"`

   실물 플러그는 2대(A, C)이며 공유기(B)는 `virtual`로 둔다. 플러그에 컴퓨터(pi-station, pi-guard)가 꽂혀 있으면 먼저 벽 콘센트로 옮긴다. 옮기지 않고 끄면 컴퓨터 전원이 끊긴다

3. 실행 (맥은 기본 `python3`가 3.8이므로 `python3.14`처럼 3.10 이상을 지정한다)

   ```sh
   cd backend
   read -r SMARTTHINGS_TOKEN < ~/.config/home-os/smartthings.token; export SMARTTHINGS_TOKEN
   DEVICE_MODE=real python3 -c "from devices import *; print(list_devices())"
   DEVICE_MODE=real python3 -c "from devices import *; print(set_switch('plug-A','off'))"
   ```

- 연결하지 않은 기기 번호는 `UNKNOWN_DEVICE`이다. 대응표에 없는 SmartThings 기기는 목록에 `new-xxxxxxxx`로만 나오며 조작할 수 없다
- 시험 중 다른 기기를 건드리지 않으려면 `SMARTTHINGS_COMMAND_ALLOW=<허용할 기기 번호>`를 함께 준다. 그 밖의 기기에 대한 명령은 보내지 않고 `PROTECTED`
- 촬영 전 확인: 인수 기준 2(A 끄기 `confirmed: true`, 실제로 꺼짐), 3(B 끄기 `PROTECTED`. 가상 기기이므로 반환값으로 확인)

## 3. 라즈베리 파이 송신 (채원)

```sh
cd raspberry
cp config.example.json config.json     # server_url 을 서버 PC 주소로 (서버는 0.0.0.0 으로 실행)
python3 sender.py                      # 버튼. gpiozero 나 핀을 못 쓰면 키보드로 전환
python3 sender.py --keyboard           # 키보드: 1/c 카드키, 2/i 입차, 3/o 출차, q 종료
python3 sender.py --send exit          # 한 번만 보내기 (연결 확인용)
```

- 배선: 버튼마다 한쪽은 GPIO 핀, 다른 쪽은 GND. 내부 풀업 사용. 기본 핀은 카드키 GPIO17, 입차 GPIO27, 출차 GPIO22 (`config.json`의 `pins`로 변경)
- 송신 규격: API 명세 4절. 시각은 보내지 않는다. 2xx가 아니거나 연결에 실패하면 1회 재전송
- 화면에 "전송 완료 (200, 1회)" 또는 "전송 실패"가 표시된다

## 4. 시험

```sh
cd backend && python3 -m unittest discover -s tests -v      # 약 45초 (명세대로 20초 대기 시험 포함)
cd raspberry && python3 -m unittest discover -s tests -v    # gpiozero 가 없으면 가짜 핀 시험은 건너뜀
```

실물 버튼을 누르는 시험과 실기기 시험은 사람이 확인해야 한다.

휴대폰에서 눌러 보려면 `python3 remote_test.py`(시험용 웹 화면, 환경 변수는 위와 같음)를 실행한다. plug-A 에 컴퓨터가 꽂혀 있으면 `--safe-host <ssh 이름>`을 반드시 준다.
