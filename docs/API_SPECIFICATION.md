# Home OS HTTP API 명세

개발 서버의 기본 주소는 `http://localhost:8000`입니다. `/docs`에서 Swagger UI를 열 수 있으며 `/openapi.json`에서 OpenAPI 스키마를 조회할 수 있습니다.

## 서버 상태 확인

`GET /health`는 FastAPI 서버가 요청을 처리할 수 있는지 확인합니다. 인증, 쿼리 파라미터, 요청 본문은 필요하지 않습니다.

응답은 `200 OK`이며 `Content-Type`은 `application/json`입니다. `status`는 값이 `ok`인 문자열입니다.

```json
{"status":"ok"}
```

## HTTP 오류

초기 서버는 FastAPI 기본 JSON 오류 응답을 사용합니다. 아래 오류의 `detail`은 문자열이며, 클라이언트는 HTTP 상태 코드로 오류를 구분합니다.

| HTTP 상태 | 발생 조건 | 응답 예시 |
| --- | --- | --- |
| `404 Not Found` | 등록되지 않은 경로 요청 | `{"detail":"Not Found"}` |
| `405 Method Not Allowed` | 경로가 지원하지 않는 HTTP 메서드 사용 | `{"detail":"Method Not Allowed"}` |

## 기능 API

입주민 기능은 [기능 명세서](FUNCTIONAL_SPECIFICATION.md)의 기능 번호를 기준으로 정의합니다. 기능 API를 추가할 때는 메서드와 경로, 인증, 요청 필드, 성공 응답, 오류 응답을 이 문서에 함께 기록합니다. 라즈베리 파이 이벤트 송신 규격과 기기 연동부의 함수 및 오류 코드는 [IoT·기기 연동 명세](API_SPECIFICATION_IOT.md)를 따릅니다.
