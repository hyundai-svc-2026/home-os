# Home OS 프론트엔드

Vite, React, TypeScript로 만든 시연 화면이다.

| 경로 | 화면 |
| --- | --- |
| `/` | P1 홈. 알림이 없으면 아침 브리핑·AI 비서 입력·오늘 우리 집·관리비·즐겨찾기·게시판, 알림이 있으면 알림 카드(3개 이상이면 겹쳐 쌓기)·우리 집 기기·오늘 우리 집. 5초마다 조회 |
| `/notices/:noticeId` | P2 왜 이 알림이 왔나요. 판단 근거, 관심 없음·더 받기·바로 신청, 원문 |
| `/notices/:noticeId/chat` | 공지 대화. 우리 집 기준 일정, 추천 질문과 근거 |
| `/assistant` | AI 비서. 오늘 일정, 공지 물어보기, 관리사무소 문의, 기기 바로가기. 홈 입력은 `?q=`로 넘어온다 |
| `/proposals/:proposalId` | P3 처리 결과. 무엇을 했나요, 그대로 둔 기기, 왜 제안했나요 |
| `/devices` | P5 우리 집 기기. 지금 켜진 기기, 처음 보는 기기 분류, 분류별 자동 동작 |
| `/interests` | P4 마이. 받고 있는 관심사, 처음 보는 소식, 말로 관심 등록, 그만 받는 주제 |
| `/before` | 적용 전 게시판 (영상 비교용) |
| `/admin` | M1 관리사무소. 공지 등록(템플릿, 임시 저장) → AI 정리 확인 → 전달, 전달 현황, 입주민 문의. `?notice=N-009`, `?tab=status`, `?tab=inquiries`로 바로 열 수 있다 |
| `/demo` | D1 시연 조작. 시연 순서(장면 2–6)와 장표 캡처용 장면(7 모르는 기기, 8 장기 부재) |

화면은 디자인 시안(Figma Home-OS, Screens 페이지)을 따른다. 색, 그림자, 모서리, 글자 크기는 `src/index.css` 맨 위 변수에 모여 있다. 글꼴은 Noto Sans KR(`@fontsource-variable/noto-sans-kr`), 아이콘은 `lucide-react`를 쓴다.

시안에만 있고 백엔드 데이터가 없는 값은 시안 그대로 고정했다: 날씨, 관리비, 즐겨찾기, 평균 응답. 전달 예상 세대 수(`delivery-preview`), AI가 답한 문의 수(`inquiries/ai-answered`), 공지 이어 쓰기 제안(`notices/continuation`, Tab으로 붙임)은 백엔드에서 받는다. 홈 알림을 닫으면 서버에 저장해 다른 기기에서도 숨는다.

## 실행

백엔드를 먼저 `http://localhost:8000`에 띄운 뒤 실행한다.

```sh
npm install
npm run dev
```

- 브라우저는 `http://localhost:5173`을 연다.
- API는 `/api`로 호출하고, Vite 프록시가 `/api`를 떼어 백엔드로 전달한다. 백엔드 주소는 `API_PROXY_TARGET` 환경 변수로 바꿀 수 있다 (기본값 `http://localhost:8000`).
- 시연 공지 원문과 첨부는 `backend/app/mock_data`를 그대로 불러온다.

## 시연 순서

1. 백엔드를 띄운다.
2. `/demo`에서 **시연 준비**를 누른다. 시연 데이터를 처음 상태로 되돌리고(`POST /demo/reset`), 12월 8일 20:00에 N-001–N-007을 전달한 뒤 시계를 12월 9일 07:30으로 맞춘다. 다시 시연할 때도 이 버튼만 누르면 된다.
3. **시연 순서**의 버튼을 위에서부터 누른다. 입주민 화면은 D1 조작 직후 바로 새로 고침된다 (같은 브라우저의 다른 탭).

## 시험

```sh
npm test
npx tsc -b
npx oxlint
```
