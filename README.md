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

기본 시연은 목 데이터와 가짜 기기로 동작합니다. `.env`에 `ANTHROPIC_API_KEY`를 설정하면 공지 정리와 대화에 실제 Claude를 사용합니다.

## 주요 기능

| 기능 | 시연에서 확인할 수 있는 것 |
| --- | --- |
| **세대별 공지 전달** | 관리사무소가 글·사진·PDF 공지를 정리하고 검토합니다. 같은 공지도 대상 세대, 준비할 일, 관심사, 마감에 따라 즉시 알림·아침 브리핑·게시판으로 나뉩니다. |
| **근거를 확인할 수 있는 대화** | “그 시간에 집에 없어요”라고 묻는 입주민에게 우리 동의 추가 소독 일정을 답하고, 답변에 사용한 공지를 표시합니다. 근거가 부족한 문의는 관리사무소로 전달합니다. |
| **외출·귀가에 맞춘 안내와 제안** | 입차하면 공사 중인 주차 구역을 안내하고, 외출할 때는 켜진 기기를 끌지 묻습니다. 입주민 승인과 기기 분류를 확인한 뒤 제어하고 결과를 알립니다. |

![관리사무소에서 같은 공지의 즉시 알림·아침 브리핑·게시판 전달 결과를 세대별로 확인하는 화면](docs/images/demo/admin-delivery.png)

## 기술 구성

- **React · TypeScript**로 입주민 홈, 관리사무소, 시연 조작 화면을 구현했습니다.
- **FastAPI · PostgreSQL**로 공지와 알림, 대화와 문의, 기기 제어 및 예약 상태를 저장하고 재시작 후 복구합니다.
- **Claude · RAG**로 공지와 관리사무소 답변에서 근거를 찾고, 원문에서 확인한 구절을 응답에 담습니다.
- **Raspberry Pi · SmartThings**를 연동해 출입 신호를 받고, 승인된 기기 명령의 결과를 확인합니다.

[기능 명세](docs/FUNCTIONAL_SPECIFICATION.md) · [API 명세](docs/API_SPECIFICATION.md) · [시연 데이터](docs/MOCK_DATA.md) · [IoT 연동](docs/API_SPECIFICATION_IOT.md)
