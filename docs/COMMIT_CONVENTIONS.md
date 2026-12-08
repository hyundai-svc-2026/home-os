# 커밋 및 브랜치 규칙

## 커밋 메시지

[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) 형식을 사용합니다.

```text
<type>(<scope>): <description>
```

`scope`는 선택 항목이며 `backend`, `frontend`, `iot`처럼 변경 영역을 표시합니다. 제목은 한 줄로 작성하고 마침표를 생략합니다. 변경 배경을 남겨야 하면 빈 줄을 두고 본문을 작성합니다. 호환성을 깨는 변경은 유형 또는 범위 뒤에 `!`를 붙이고 `BREAKING CHANGE:` 푸터에 영향과 전환 방법을 적습니다.

| 유형 | 용도 |
| --- | --- |
| `feat` | 기능 추가 또는 동작 확장 |
| `fix` | 결함 수정 |
| `test` | 테스트 추가 또는 수정 |
| `docs` | 문서 변경 |
| `refactor` | 동작을 유지하는 코드 구조 변경 |
| `perf` | 성능 개선 |
| `style` | 코드 서식 변경 |
| `build` | 빌드 또는 의존성 변경 |
| `ci` | CI 설정 또는 스크립트 변경 |
| `chore` | 그 외 저장소 관리 작업 |
| `revert` | 이전 커밋 되돌리기 |

```text
feat(backend): 서버 상태 확인 API 추가
test(backend): 상태 확인 응답 검증
chore: 로컬 에이전트 설정을 Git에서 제외
docs: API 명세와 실행 방법 정리
```

## 작업 단위와 브랜치

1. 새 기능이나 수정은 최신 `main`에서 작업 브랜치를 만듭니다. 이름은 `<type>/<짧은-영문-설명>` 형식으로 작성합니다. 예시는 `feat/device-events`, `fix/health-response`, `docs/api-guide`입니다.
2. 하나의 목적을 가진 변경을 독립적으로 검증하고 작업 단위가 끝날 때마다 자동으로 커밋합니다. 해당 작업에서 변경한 파일만 스테이징합니다.
3. 기능 단위의 변경이 모이면 [PR 규칙](PR_CONVENTIONS.md)에 따라 푸시하고 리뷰를 요청합니다. `main` 변경은 PR로 반영합니다.
