# Home OS 백엔드 API 명세

[기능 명세서](FUNCTIONAL_SPECIFICATION.md) 6장의 필수 기능과 11장의 완료 기준을 HTTP 계약으로 정의한다. P1–P5는 입주민, M1은 관리사무소, D1은 시연 조작 화면이다. 초기 상태와 시연 입력은 [목 데이터](MOCK_DATA.md)를 사용한다.

## 1. 공통 규약

- 개발 서버 기본 주소는 `http://localhost:8000`이다. 현재 기본 서버의 `GET /health`는 `200 {"status":"ok"}`를 반환한다.
- 데모 화면의 API는 로그인 없이 사용한다. 세대별 경로의 `household`는 `103-804` 같은 세대 번호이며, 세대에 종속된 리소스도 이 값과 함께 조회한다. M1은 `/admin`, D1 제어는 `/demo` 경로를 사용한다.
- JSON 키는 영문 camelCase, 도메인 열거값은 아래 명세에 적힌 한글을 사용한다. 시각은 `2026-12-09T07:30:00+09:00` 형식으로 반환한다. 날짜의 경계는 한국 시간 자정이다. 시각 구간은 시작 포함·종료 미포함이다.
- JSON 요청은 `Content-Type: application/json`을 사용한다. 공지 원본 업로드는 `multipart/form-data`를 사용한다. `?`를 붙인 입력 필드는 생략할 수 있고 `null`은 값이 없음을 나타낸다. 빈 목록은 `[]`를 반환한다.
- 생성은 `201`, 조회·갱신과 같은 요청의 재반영은 `200`, 즉시 실행 제안의 승인 접수는 `202`를 사용한다. 결과를 기다리는 화면은 5초마다 P1을 조회한다. 목록 응답은 별도 표기가 없으면 `{"items":[...]}`이다.
- [IoT·기기 연동 명세](API_SPECIFICATION_IOT.md)가 라즈베리 파이 송신 형식과 기기 어댑터의 인자·반환·오류를 정의한다. 이 문서에서는 해당 입력 이후의 세대 상태·장소·제안 처리와 화면용 응답을 정의한다.

### 현재 데모 구현

- Docker Compose에서는 PostgreSQL에 공지·첨부, 알림, 대화·문의, 기기 상태, 승인과 예약을 저장한다. 서버가 재시작하면 기존 데이터를 다시 불러오고 미완료 예약을 확인한다. PostgreSQL을 지정하지 않은 직접 실행은 가짜 기기 모드에서 프로세스 메모리를 사용한다.
- `ANTHROPIC_API_KEY`가 설정되면 같은 Claude 연결을 공지 분석·관심사 처리 Agent와 RAG 응답에 사용한다. Docker Compose는 저장소 루트의 로컬 `.env`에 설정된 값을 전달한다.
- Claude는 공지 글·사진·PDF를 정리하고, 운영자는 전달 전에 정리 결과를 편집할 수 있다. RAG는 대상 세대의 현행 공지·일정 또는 관리사무소 답변을 검색하고, 확인된 인용문과 근거 ID를 반환한다. 근거가 부족하면 문의로 등록한다.
- 키를 설정하지 않은 환경은 기존 목 데이터로 시연할 수 있다. 등록된 목 공지는 저장된 정리값을 사용하고, 새 원본은 운영자 검토용 초안으로 등록된다.
- 통합 테스트는 저장소 루트에서 `python -m pip install -r backend/requirements-dev.txt`, `python -m unittest discover -s backend/tests -v`로 실행한다. PostgreSQL 복구 테스트를 포함하려면 테스트용 DB의 DSN을 `HOME_OS_TEST_DSN`에 지정한다.

### HTTP 오류

```json
{"error":{"code":"VALIDATION_ERROR","message":"요청 값을 확인해 주세요.","fields":[{"path":"count","message":"1 이상의 정수여야 합니다."}]}}
```

| HTTP | 코드 | 조건 |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | JSON 파싱 또는 multipart 구성 오류 |
| 404 | `NOT_FOUND` | 등록되지 않은 세대·공지·기기 등. 다른 세대의 공지 판단·제안·택배 조회 포함 |
| 405 | `METHOD_NOT_ALLOWED` | 지원하지 않는 메서드 |
| 409 | `STATE_CONFLICT` | 미전달 공지 행동, 이미 답변한 문의의 다른 답변 등록, 종결 제안의 다른 선택, 이미 시작한 예약의 취소 등 |
| 409 | `PROPOSAL_EXPIRED` | 응답 기한에 도달해 이미 실행 안 함으로 마감된 제안 |
| 409 | `MOCK_ONLY` | 실기기 모드에서 시연 관측값 변경 요청 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 지원하지 않는 요청 또는 첨부 형식 |
| 422 | `VALIDATION_ERROR` | 필수 필드, 열거값, 구간, 분류·옵션 조합 등 계약 위반. `fields`에 필드 경로와 메시지 포함 |
| 503 | `NOTICE_PARSE_UNAVAILABLE` | 공지 이해 결과를 한 번 재요청한 뒤에도 구조를 검증할 수 없음 |
| 503 | `AI_AGENT_UNAVAILABLE` | Claude 관심사 추출·매칭 또는 문의 비교 실패 |
| 503 | `RAG_UNAVAILABLE` | Claude 근거 답변 처리 실패 |
| 503 | `DEVICE_STATUS_UNAVAILABLE` | P5 기기 전원·전력 조회 실패 |
| 503 | `DATABASE_UNAVAILABLE` | PostgreSQL 연결 또는 데이터 저장 실패 |

HTTP 오류와 승인 후 제어 결과는 독립적이다. 접수된 제안의 실행 실패는 제안 상태와 결과 알림으로 조회한다. 기기 연동부의 내부 오류 목록과 형식은 IoT 명세를 따른다.

## 2. 엔드포인트와 필수 기능

각 API에서 사용하는 경로 파라미터는 모두 문자열이며 필수다. 본문과 쿼리는 명시된 API에만 보낸다. 전달 판단, 기기 제어 조건과 RAG 근거 범위는 [기능 명세서 7장](FUNCTIONAL_SPECIFICATION.md#7-처리-규칙)을 따른다.

| 경로 파라미터 | 예시 | 의미 |
| --- | --- | --- |
| `household` | `103-804` | 세대 번호 |
| `noticeId` | `N-009` | 공지 번호 |
| `parcelId` | `PC-001` | 택배 번호 |
| `deviceId` | `plug-C` | 기기 번호 |
| `proposalId` | `PR-001` | 제안 번호 |
| `inquiryId` | `Q-001` | 관리사무소 문의 번호 |

### 공지 관리 · M1

<details>
<summary><code>POST /admin/notices</code> · 공지 원본을 등록하고 정리 초안을 만든다</summary>

**관련 기능** · S01–S02

| Multipart 필드 | 타입 | 필수 조건 |
| --- | --- | --- |
| `source` | 문자열 | 항상 필수. `글`, `사진`, `PDF` |
| `text` | 문자열 | `source=글`일 때 필수 |
| `file` | 파일 | `source=사진`이면 JPEG·PNG, `source=PDF`이면 PDF 한 개 |

**응답 `201 Created`** · 정리된 공지. 등록·목록·상세·수정 응답에서 아래 공지 필드를 공통으로 사용한다.

```json
{
  "id": "N-009",
  "source": "사진",
  "original": "어린이 겨울 과학 교실. 12월 20일 14:00. 선착순 20명을 모집합니다.",
  "originalUrl": "/notices/N-009/original",
  "revision": 1,
  "activeVersion": null,
  "publishedAt": null,
  "status": "검토 중",
  "title": "어린이 겨울 과학 교실",
  "type": "모집",
  "topic": "어린이 프로그램",
  "start": "2026-12-20T14:00:00+09:00",
  "end": null,
  "target": {"dong": "", "lines": []},
  "timetable": [],
  "actionNeeded": false,
  "deadline": {"at": null, "firstCome": true, "note": "선착순 20명"},
  "place": null,
  "alternative": null
}
```

`target.dong`의 빈 문자열은 전체 동, `lines:[]`는 전체 라인이다. `timetable` 항목은 `{dong, lines, start, end}`다. `originalUrl`은 글 공지에서 `null`이다. `type`과 `topic`의 허용값은 [기능 명세서의 공지 데이터와 주제 목록](FUNCTIONAL_SPECIFICATION.md)을 따른다.

**오류** · `415` 첨부 형식 오류, `422` 필드 오류, `503` 공지 정리 실패.

</details>

<details>
<summary><code>GET /admin/notices</code> · 공지 목록을 조회한다</summary>

**관련 기능** · S03

- **쿼리** · `status` 선택. `검토 중` 또는 `전달됨`.
- **응답 `200 OK`** · `items`에 공지 객체 배열을 최신 등록순으로 반환한다. 결과가 없으면 `{"items":[]}`.
- **오류** · `422` 잘못된 상태 필터.

</details>

<details>
<summary><code>GET /admin/notices/{noticeId}</code> · 정리본과 세대별 전달 결과를 조회한다</summary>

**관련 기능** · S03

- **응답 `200 OK`** · 공지 객체에 `deliveries` 배열을 포함한다. 항목은 `{household, isTarget, category, score, delivery}`이며 최초 전달 전에는 빈 배열이다.
- **오류** · `404` 공지 없음.

</details>

<details>
<summary><code>GET /notices/{noticeId}/original</code> · M1 또는 P2에서 첨부 원본을 연다</summary>

**관련 기능** · S01, S03, P2

- **응답 `200 OK`** · 원본 파일 바이트. `Content-Type`은 `image/jpeg`, `image/png`, `application/pdf` 중 하나.
- **오류** · `404` 공지 또는 첨부 없음.

</details>

<details>
<summary><code>PATCH /admin/notices/{noticeId}</code> · 정리본을 수정한다</summary>

**관련 기능** · S03, T05

- **요청 본문** · 바꿀 필드 하나 이상. `title`, `type`, `topic`, `start`, `end`, `target`, `timetable`, `actionNeeded`, `deadline`, `place`, `alternative`를 수정할 수 있다. 배열과 객체는 제출한 값으로 교체한다.
- **예시** · `{"end":"2026-12-09T21:00:00+09:00"}`
- **응답 `200 OK`** · 변경된 공지 객체. 전달 이후 처음 수정하면 다음 `revision`의 검토본을 만든다.
- **오류** · `404` 공지 없음, `422` 수정 필드·구간 오류.

</details>

<details>
<summary><code>POST /admin/notices/{noticeId}/publish</code> · 검토본을 전달하고 재전달 시 변경 사항을 반영한다</summary>

**관련 기능** · S03–S07, T01–T03, T05, T09, A11

**요청 본문** · `revision` 필수, 양의 정수. 예시 `{"revision":1}`.

**응답 `200 OK`** · `deliveries`에는 판단한 모든 세대가 들어간다. 아래는 `N-009` 전달 예시다. `breakdown`은 세대별 기본 전달 방식 건수다.

```json
{
  "noticeId": "N-009",
  "version": 1,
  "publishedAt": "2026-12-09T12:30:00+09:00",
  "deliveries": [
    {"household": "103-804", "isTarget": true, "category": "원하는 정보", "score": 0.8, "delivery": "즉시"},
    {"household": "103-1203", "isTarget": true, "category": "그 밖", "score": null, "delivery": "게시판"},
    {"household": "105-502", "isTarget": true, "category": "그 밖", "score": 0.12, "delivery": "아침 브리핑"}
  ],
  "breakdown": {"immediate": 1, "briefing": 1, "board": 1}
}
```

**오류** · `404` 공지 없음, `409` 전달할 수 없는 버전 또는 매칭 중 공지·관심사 변경, `422` 버전 값 오류, `503` 관심사 매칭 실패.

</details>

<details>
<summary><code>POST /admin/notices/batch-publish</code> · 여러 검토본을 전달하고 전달 방식별 건수를 집계한다</summary>

**관련 기능** · S12

- **요청 본문** · `notices` 필수, 비어 있지 않은 배열. 항목마다 `noticeId`, `revision` 필수. 예시 `{"notices":[{"noticeId":"N-001","revision":1},{"noticeId":"N-002","revision":1}]}`.
- **응답 `200 OK`** · `items`는 위 단건 전달 응답의 배열이다. `breakdown`은 `{"immediate":3,"briefing":3,"board":0}`처럼 전체 합계를 반환한다.
- **오류** · `404` 공지 없음, `409` 전달할 수 없는 버전 또는 매칭 중 공지·관심사 변경, `422` 빈 목록·공지 번호 중복 등, `503` 관심사 매칭 실패.

</details>

### 알림·공지 상세·관심사 · P1, P2, P4

<details>
<summary><code>GET /households/{household}/dashboard</code> · 입주민 화면을 5초마다 조회한다</summary>

**관련 기능** · T02–T04, T09–T11, A09

**응답 `200 OK`**

| 필드 | 응답 형식 |
| --- | --- |
| `household`, `asOf`, `presence` | 세대 번호, 시연 시각, `{state, since}`. 상태는 `집에 있음` 또는 `외출 중` |
| `notifications` | `{id, household, sourceId, kind, at, message, shown}` 배열. `kind`는 즉시·장소·제안·결과. 묶음 장소 알림에는 `sourceIds` 배열도 포함 |
| `briefing` | 시각 도달 전 `null`. 표시할 때 `{date, at, items}`. 항목은 `{noticeId, message, offerFollow}` |
| `today` | `{upcoming, ongoing, ended, parcels}`. 일정 항목은 `{noticeId, title, start, end}`. 택배는 D1 택배 등록 응답과 같은 객체 |
| `board` | `{noticeId, title, category, delivery, publishedAt}` 배열 |

**오류** · `404` 세대 없음.

</details>

<details>
<summary><code>GET /households/{household}/notices/{noticeId}</code> · 전달된 공지 원문과 판단 근거를 조회한다</summary>

**관련 기능** · S04–S08, T04

**응답 `200 OK`** · 공지 객체에 `judgment`와 `actions`를 포함한다. `actions`는 현재 사용할 수 있는 공지 행동 문자열 배열이다. 아래는 과학 교실 공지의 `judgment`다.

```json
{
  "noticeId": "N-009",
  "household": "103-804",
  "isTarget": true,
  "mySchedule": null,
  "mySchedules": [],
  "category": "원하는 정보",
  "interest": {"interestId": "I-001", "relevance": 1.0, "reason": "어린이 대상 프로그램 모집임"},
  "steps": [
    {"step": 1, "name": "대상", "result": "전체 세대 대상"},
    {"step": 2, "name": "준비할 일", "result": "없음"},
    {"step": 3, "name": "그만 받는 주제", "result": "아님"},
    {"step": 4, "name": "관심 매칭", "result": "아이 프로그램 · 높음 · 어린이 대상 프로그램 모집임"},
    {"step": 5, "name": "점수와 전달", "result": "0.8 · 즉시 알림 · 선착순 20명"}
  ],
  "score": 0.8,
  "delivery": "즉시",
  "message": "어린이 겨울 과학 교실 · 선착순 20명 · 말씀하신 아이 프로그램이에요"
}
```

`mySchedule`은 해당 세대의 첫 동별 일정 또는 `null`이고, `mySchedules`는 해당 세대의 `{start,end}` 일정 전체다. `steps`는 항상 5개이며 확인하지 않은 단계는 `해당 없음`을 반환한다.

**오류** · `404` 세대 또는 전달된 공지 없음.

</details>

<details>
<summary><code>POST /households/{household}/notices/{noticeId}/actions</code> · 공지 열람·신청·관심 피드백을 기록한다</summary>

**관련 기능** · S09, S11

- **요청 본문** · `action` 필수. `열람`, `신청`, `관심 없음`, `계속 받기` 중 하나. 예시 `{"action":"열람"}`.
- **응답 `200 OK`** · `{noticeId, action, applied, interest, mutedTopics}`. `interest`는 갱신된 관심사 객체 또는 `null`. 같은 행동을 재전송하면 `applied:false`.
- **오류** · `404` 세대 또는 공지 없음, `409` 현재 공지에 적용할 수 없는 행동, `422` 행동 값 오류.

</details>

<details>
<summary><code>GET /households/{household}/interests</code> · 관심사, 조정 이력, 그만 받는 주제를 조회한다</summary>

**관련 기능** · S09–S11

- **응답 `200 OK`** · `{items, mutedTopics}`. 관심사 항목은 `{id, field, topic, source, strength, state, lastReactedAt, history}`. `state`는 활성·휴면. `history` 항목은 `{at, event, delta, strength, noticeId}`.
- **오류** · `404` 세대 없음.

</details>

<details>
<summary><code>POST /households/{household}/interests</code> · 대화 문장에서 관심사를 추출해 등록한다</summary>

**관련 기능** · S10, S11

- **요청 본문** · `text` 필수, 비어 있지 않은 문자열. 예시 `{"text":"아이 프로그램 알려줘"}`.
- **응답 `201 Created`** · 위 조회 응답의 관심사 객체 한 건. 새 관심사는 `source:"대화"`, `strength:0.8`, `state:"활성"`으로 등록한다. 기존 관심사 재언급은 `200 OK`.
- **오류** · `404` 세대 없음, `422` 입력 오류 또는 관심사 추출 결과 없음, `503` 관심사 추출 실패.

</details>

### 시연 조작·택배 · D1, P1

<details>
<summary><code>GET /demo/clock</code> · 시연용 시각을 조회한다</summary>

**관련 기능** · 기능 명세 7.9, T03, T10, A11, A19

- **응답 `200 OK`** · `{"now":"2026-12-09T07:30:00+09:00"}`.

</details>

<details>
<summary><code>PUT /demo/clock</code> · 시연용 시각을 설정한다</summary>

**관련 기능** · 기능 명세 7.9, T03, T10, A11, A19

- **요청 본문** · `now` 필수, 시각 문자열. 예시 `{"now":"2026-12-09T08:10:00+09:00"}`.
- **응답 `200 OK`** · 설정한 `{now}`. 설정 후에는 실제 시간과 같은 속도로 흐른다.
- **오류** · `422` 시각 형식 오류.

</details>

<details>
<summary><code>POST /presence-events</code> · D1의 외출 신호를 처리한다</summary>

**관련 기능** · T12, A04

- **요청 본문** · `household`과 `signal` 필수. 신호는 `엘리베이터 호출` 또는 `외출 버튼`. 예시 `{"household":"103-804","signal":"외출 버튼"}`.
- **응답 `200 OK`** · `{"presence":{"state":"외출 중","since":"2026-12-09T08:10:00+09:00"},"proposalId":"PR-001"}`. 새 제안이 없으면 `proposalId:null`.
- **오류** · `404` 세대 없음, `422` 신호 값 오류.

</details>

<details>
<summary><code>DELETE /demo/households/{household}/notifications</code> · 시연 화면 상단의 알림을 비운다</summary>

**관련 기능** · 기능 명세 D1

- **응답 `200 OK`** · `{"removed":3}`. 제거한 즉시·장소·제안·결과 알림 건수.
- **오류** · `404` 세대 없음.

</details>

<details>
<summary><code>POST /demo/households/{household}/parcels</code> · 보관 택배를 등록한다</summary>

**관련 기능** · T09–T11

- **요청 본문** · `count` 필수, 양의 정수. 예시 `{"count":1}`.
- **응답 `201 Created`** · `{"id":"PC-001","household":"103-804","count":1,"storedAt":"2026-12-09T14:20:00+09:00","pickedUp":false}`.
- **오류** · `404` 세대 없음, `422` 수량 오류.

</details>

<details>
<summary><code>POST /households/{household}/parcels/{parcelId}/pickup</code> · 보관 택배를 수령 처리한다</summary>

**관련 기능** · T11

- **응답 `200 OK`** · 위 택배 객체에서 `pickedUp:true`. 재호출도 동일한 택배 객체를 반환한다.
- **오류** · `404` 세대 또는 해당 세대의 택배 없음.

</details>

### 기기·제안 · P3, P5

<details>
<summary><code>GET /households/{household}/devices</code> · 기기 프로필과 전원·전력 관측값을 조회한다</summary>

**관련 기능** · A01–A02, A13, A18

**응답 `200 OK`** · `items` 배열에 기기 객체를 담는다. `lastPower`와 `power`는 W 단위 숫자 또는 `null`. `muteUntil`은 묻지 않음 기한 또는 `null`.

```json
{
  "items": [
    {
      "id": "plug-C", "label": "셋톱박스", "class": "일반", "state": "매번 확인",
      "muteUntil": null, "lastPower": 15.0, "onReturn": true,
      "switch": "off", "power": 0.0, "protected": false, "onboardingPending": false
    }
  ]
}
```

**오류** · `404` 세대 없음, `503` 기기 상태 조회 실패.

</details>

<details>
<summary><code>PATCH /households/{household}/devices/{deviceId}</code> · 기기 분류나 귀가 전 켜기 설정을 변경한다</summary>

**관련 기능** · A02, A13–A14, A21

| 요청 본문 | 필수 값 |
| --- | --- |
| `{"action":"분류","class":"발열"}` | `action`, `class`. 분류는 발열·상시 가동·일반·미분류 |
| `{"action":"온보딩 건너뛰기"}` | `action` |
| `{"action":"귀가 전 켜기","enabled":true}` | `action`, `enabled` 불리언 |

**응답 `200 OK`** · 갱신된 기기 객체. **오류** · `404` 세대 또는 기기 없음, `422` 분류·설정 조합 오류.

</details>

<details>
<summary><code>GET /households/{household}/proposals/{proposalId}</code> · 제안 내용, 제외한 기기, 현재 선택지와 처리 결과를 조회한다</summary>

**관련 기능** · A03–A06, A09, A11, A14, A19–A21

**응답 `200 OK`**

```json
{
  "id": "PR-001", "household": "103-804", "trigger": "출차", "noticeId": null,
  "message": "전기히터와 셋톱박스가 켜져 있습니다. 꺼 드릴까요?",
  "reason": "외출, 매번 확인 기기 켜짐", "state": "승인 대기",
  "expiresAt": "2026-12-09T08:40:00+09:00",
  "steps": [{"device": "plug-A", "command": "off"}, {"device": "plug-C", "command": "off"}],
  "excluded": [{"device": "plug-B", "reason": "상시 가동 기기"}],
  "ask": null, "actions": ["승인", "그대로 두기", "집에 있어요"], "followUps": [],
  "result": null, "resultAt": null, "stepResults": []
}
```

- `state` · 승인 대기, 승인됨, 예약됨, 처리 완료, 차단 실패, 다시 켜기 실패, 실행 안 함.
- `steps[].at` · 예약 단계에서만 실행 시각을 포함한다. `ask`는 미분류 질문 `{device, message}` 또는 `null`.
- `result` · 실패 코드 또는 `null`. `stepResults` 항목은 `{device, command, confirmed, error, at}`.
- **오류** · `404` 세대 또는 해당 세대의 제안 없음.

</details>

<details>
<summary><code>POST /households/{household}/proposals/{proposalId}/decision</code> · 제안에 응답하고 기기 처리 상태를 조회한다</summary>

**관련 기능** · A05–A09, A11, A15, A17, A19–A21

**요청 본문** · `action` 필수. 예시 `{"action":"승인"}`. 응답 본문은 위와 같은 최신 제안 객체다.

| `action` | 성공 상태 코드 | 응답의 제안 상태 |
| --- | --- | --- |
| 승인 · 즉시 실행 | `202 Accepted` | 승인됨. 확인 결과는 제안 상세 또는 P1 결과 알림으로 조회 |
| 승인 · 정전 예약 | `200 OK` | 예약됨 |
| 그대로 두기 | `200 OK` | 실행 안 함 |
| 집에 있어요 | `200 OK` | 실행 안 함. 해당 세대를 집에 있음으로 변경 |
| 예약 취소 | `200 OK` | 실행 안 함. 첫 끄기 단계 시작 전만 가능 |

**오류** · `404` 세대 또는 제안 없음, `409` 만료·상태 충돌, `422` 행동 값 오류.

</details>

<details>
<summary><code>POST /households/{household}/proposals/{proposalId}/follow-ups</code> · 기기를 끈 뒤 화면에 나온 설정 질문에 답한다</summary>

**관련 기능** · A15, A21

- **요청 본문** · `device`, `kind`, `accepted` 필수. `kind`는 `매번 확인` 또는 `귀가 전 켜기`, `accepted`는 불리언. 예시 `{"device":"plug-C","kind":"매번 확인","accepted":true}`.
- **응답 `200 OK`** · 최신 제안 객체. `followUps` 항목은 `{device, kind, message, answered}`.
- **오류** · `404` 세대 또는 제안 없음, `409` 답할 수 없는 질문, `422` 필드 오류.

</details>

### 대화·관리사무소 문의 · P1, P2, M1

<details>
<summary><code>POST /households/{household}/chat</code> · 공지에 대해 질문하거나 관리사무소 문답을 조회한다</summary>

**관련 기능** · C01–C04

**요청 본문** · `question` 필수, 비어 있지 않은 문자열. `noticeId`는 공지 질문일 때 입력한다. 예시 `{"question":"그 시간에 집에 없어요","noticeId":"N-001"}`.

**응답 `201 Created`**

```json
{
  "id": "CH-001", "household": "103-804", "noticeId": "N-001",
  "question": "그 시간에 집에 없어요",
  "answer": "추가 소독이 12월 11일(금) 13:00–14:30에 있습니다.",
  "grounds": [{"kind": "공지", "id": "N-001", "excerpt": "103동 추가 소독: 12월 11일 13:00–14:30", "answeredOn": null}],
  "inquiryId": null, "at": "2026-12-09T07:32:00+09:00"
}
```

기존 문답은 근거에 `kind:"관리사무소 답변"`과 `answeredOn` 날짜를 반환한다. 근거가 없으면 `answer:"관리사무소에 문의를 전달했습니다"`, `grounds:[]`, 연결된 `inquiryId`를 반환한다.

**오류** · `404` 세대 또는 전달된 공지 없음, `409` 답변 생성 중 공지 변경, `422` 질문 값 오류, `503` Claude 답변 또는 문의 비교 실패.

</details>

<details>
<summary><code>GET /households/{household}/chat</code> · 해당 세대의 대화 이력을 조회한다</summary>

**관련 기능** · C01–C04

- **쿼리** · `noticeId` 선택. 입력하면 해당 공지 문맥으로 한정한다.
- **응답 `200 OK`** · `items` 배열에 대화 객체를 최신순으로 반환한다.
- **오류** · `404` 세대 또는 지정한 전달 공지 없음.

</details>

<details>
<summary><code>GET /admin/inquiries</code> · 같은 내용으로 묶인 입주민 문의를 조회한다</summary>

**관련 기능** · C04

- **쿼리** · `state` 선택. `답변 대기` 또는 `답변 완료`.
- **응답 `200 OK`** · `items` 배열. 문의 항목 예시 `{"id":"Q-001","question":"B2 주차장 조명이 꺼져 있습니다","households":["103-804","105-502"],"count":2,"state":"답변 대기","answer":null,"answeredAt":null}`.
- **오류** · `422` 잘못된 상태 필터.

</details>

<details>
<summary><code>PUT /admin/inquiries/{inquiryId}/answer</code> · 문의 답변을 등록하고 문의 세대에 알린다</summary>

**관련 기능** · C03–C04

- **요청 본문** · `answer` 필수, 비어 있지 않은 문자열. 예시 `{"answer":"관리실에서 확인 후 교체하겠습니다."}`.
- **응답 `200 OK`** · 위 문의 객체의 `state`를 `답변 완료`로 바꾸고 `answer`와 `answeredAt`을 반환한다.
- **오류** · `404` 문의 없음, `409` 해당 문의에 다른 답변이 이미 등록됨, `422` 답변 값 오류.

</details>

### IoT 연동과 시연 데이터

카드키·입차·출차의 수신 형식과 기기 어댑터는 [IoT·기기 연동 명세](API_SPECIFICATION_IOT.md)를 따른다. 수신 후 세대 상태, 장소 알림, 제안에 반영되는 값은 위의 P1·P3 응답에서 확인한다. **T06–T10, T12, A07–A08, A17–A18**

<details>
<summary><code>PATCH /demo/households/{household}/devices/{deviceId}</code> · 시연용 기기 관측값을 바꾼다</summary>

- **요청 본문** · `switch`(`on` 또는 `off`)나 `power`(0 이상의 W 값) 중 하나 이상. 예시 `{"switch":"on","power":600}`.
- **응답 `200 OK`** · 갱신된 기기 객체. 외출 중에는 변경을 외부 활동 신호로 평가한다.
- **오류** · `404` 세대 또는 기기 없음, `409 MOCK_ONLY` 실기기 모드, `422` 필드 값 오류.

</details>

요청 예시의 세대·공지·기기 ID와 기대 결과는 [목 데이터](MOCK_DATA.md)에 정리되어 있다.
