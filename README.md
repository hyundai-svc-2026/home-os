# Home OS

**우리 집에 해당하는 공지를 골라주고, 필요한 순간에 알려주는 공동주택 AI 생활 비서**

관리사무소가 올린 공지를 세대별 일정과 관심사에 맞춰 전달합니다. 입주민은 자기 세대에 해당하는 일정을 공지 원문과 함께 확인하고, 외출·귀가 상황에 맞는 기기 제안을 승인할 수 있습니다.

| 입주민 홈 | 근거가 표시된 공지 대화 |
| :---: | :---: |
| <img src="docs/images/demo/resident-home.png" alt="관심사에 맞는 어린이 과학 교실 즉시 알림을 받은 입주민 홈" width="300"> | <img src="docs/images/demo/notice-chat.png" alt="세대 소독 공지에서 추가 방문 일정과 답변 근거를 보여주는 대화" width="300"> |

## 로컬에서 시연하기

```sh
docker compose up --build --wait
```

| 화면 | 주소 |
| --- | --- |
| 입주민 홈 | [localhost:5173](http://localhost:5173) |
| 관리사무소 | [localhost:5173/admin](http://localhost:5173/admin) |
| 시연 조작 | [localhost:5173/demo](http://localhost:5173/demo) |
| Swagger UI | [localhost:8000/docs](http://localhost:8000/docs) |

첫 실행 후 **시연 조작 → 시연 준비**를 누르면 사전 공지 7건이 전달됩니다. 시연을 처음부터 다시 하려면 Swagger의 `POST /demo/reset`을 호출한 뒤 **시연 준비**를 누릅니다. 종료 명령은 `docker compose down`입니다.

기본 시연은 목 데이터와 가짜 기기로 동작합니다. `.env`에 `ANTHROPIC_API_KEY`를 설정하면 공지 정리와 대화에 실제 Claude를 사용합니다. 아래 화면은 Docker에서 기본 시연을 실행해 캡처했습니다.

## 장면별 시연

### 과학 교실 공지가 세대마다 다르게 도착하는 과정

관리사무소는 글·사진·PDF로 받은 공지를 정리하고 검토한 뒤 전달합니다. 시연 조작에서 **과학 교실 사진 공지 전달**을 누른 다음 입주민 홈에서 **왜 이 알림이 왔나요?**를 열면, 우리 집이 공지 대상이고 아이 프로그램을 받고 있으며 선착순 모집이라 바로 알렸다는 설명이 나옵니다. 관리사무소 **전달 현황 → 세대별 보기**에서는 같은 공지가 즉시 알림·아침 브리핑·게시판으로 한 세대씩 나뉜 결과를 확인할 수 있습니다.

| 관리사무소 전달 현황 | 입주민 알림 근거 |
| :---: | :---: |
| [<img src="docs/images/demo/admin-delivery.png" alt="과학 교실 공지의 세대별 알림 채널과 관심 점수" width="560">](docs/images/demo/admin-delivery.png) | [<img src="docs/images/demo/notice-reasons.png" alt="과학 교실 알림의 대상, 관심사, 선착순 근거와 원문 보기" width="225">](docs/images/demo/notice-reasons.png) |

### 공지 답변에 근거를 붙이고, 답할 수 없는 질문은 관리실로 연결

사전 전달된 **12월 세대 소독** 공지에서 “그 시간에 집에 없어요”라고 물으면, 103동의 추가 소독 일정인 **12월 11일 13:00~14:30**을 공지 근거와 함께 표시합니다. 위 대표 대화 화면에서 이 흐름을 확인할 수 있습니다.

기존 공지나 FAQ에 답이 없는 B2 주차장 조명 고장을 두 세대가 서로 다른 표현으로 신고하면, 관리사무소 **입주민 문의**에 한 묶음으로 들어옵니다. 아래 화면에서 답변을 등록하면 문의한 두 세대에 알림이 갑니다.

재현하려면 Swagger의 `POST /households/{household}/chat`에서 `103-804`는 `B2 주차장 조명이 꺼져 있습니다`, `105-502`는 `지하 2층 주차장 불이 안 켜져요`를 각각 `question`에 입력합니다.

![두 세대의 주차장 조명 문의가 하나로 묶이고 관리사무소가 답변을 입력한 화면](docs/images/demo/office-inquiry.png)

### 출차 후 기기를 끄기 전 확인하고, 승인 결과를 표시

시연 조작에서 **08:10 출차**를 누르면 입주민 홈에 전기히터와 셋톱박스 끄기 제안이 나옵니다. **꺼 주세요**를 누른 뒤 처리 결과를 열면 두 기기의 전원이 꺼졌고, 상시 가동 기기인 공유기는 켜진 채 유지된 것을 볼 수 있습니다.

| 외출 중 끄기 제안 | 승인 후 처리 결과 |
| :---: | :---: |
| [<img src="docs/images/demo/departure-proposal.png" alt="전기히터와 셋톱박스를 끌지 묻고 공유기는 켜 두는 출차 알림" width="280">](docs/images/demo/departure-proposal.png) | [<img src="docs/images/demo/departure-result.png" alt="승인 후 전기히터와 셋톱박스가 꺼지고 공유기는 켜짐을 유지한 결과" width="280">](docs/images/demo/departure-result.png) |

### 입차·카드키 신호에 맞춰 주차 안내와 택배 알림을 표시

**주차 공사 공지 전달**과 **택배 보관 등록**을 실행한 뒤 **19:00 입차**를 누릅니다. 주차장 C구역 공사로 B구역을 이용하라는 안내가 표시됩니다. 앞서 출차 때 셋톱박스를 껐다면 귀가 준비 제안도 함께 표시됩니다. **켜 주세요**를 선택하면 셋톱박스만 켜지고 전기히터는 꺼진 상태를 유지합니다. **19:05 공동현관 카드키**를 누르면 경비실 택배 알림을 확인할 수 있습니다. 아래 공동현관 화면은 시연 조작에서 이전 알림을 비운 뒤 캡처했습니다.

| 주차장 입구 안내와 귀가 준비 제안 | 공동현관 택배 알림 |
| :---: | :---: |
| [<img src="docs/images/demo/parking-arrival.png" alt="입차 때 주차 대체 구역을 안내하고 셋톱박스 켜기를 제안하는 화면" width="280">](docs/images/demo/parking-arrival.png) | [<img src="docs/images/demo/entrance-parcel.png" alt="103동 공동현관 카드키를 찍었을 때 보이는 경비실 택배 알림" width="280">](docs/images/demo/entrance-parcel.png) |

### 여러 시간대의 장면을 다시 실행

[시연 조작 화면](http://localhost:5173/demo)에서 사전 공지를 준비하고, 출차·입차·카드키 등의 이벤트를 지정된 시연 시각으로 재현할 수 있습니다. 시계와 가짜 기기의 전원·전력을 직접 바꾸는 조작도 제공합니다.

[<img src="docs/images/demo/demo-controls.png" alt="시연 준비와 출차, 공지 전달, 택배 등록, 입차, 카드키 버튼이 있는 시연 조작 화면" width="700">](docs/images/demo/demo-controls.png)

## 기술 구성

- **React · TypeScript**로 입주민 홈, 관리사무소, 시연 조작 화면을 구현했습니다.
- **FastAPI · PostgreSQL**로 공지와 알림, 대화와 문의, 기기 제어 및 예약 상태를 저장하고 재시작 후 복구합니다.
- **Claude · RAG**로 공지와 관리사무소 답변에서 근거를 찾고, 원문에서 확인한 구절을 응답에 담습니다.
- **Raspberry Pi · SmartThings**를 연동해 출입 신호를 받고, 승인된 기기 명령의 결과를 확인합니다.

[기능 명세](docs/FUNCTIONAL_SPECIFICATION.md) · [API 명세](docs/API_SPECIFICATION.md) · [시연 데이터](docs/MOCK_DATA.md) · [IoT 연동](docs/API_SPECIFICATION_IOT.md)
