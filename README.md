# Home OS

Home OS는 공동주택 입주민에게 필요한 공지와 알림을 전달하고, 입주민의 승인을 받아 기기 제어를 돕는 AI 생활 비서 프로젝트입니다. 현재 저장소에서는 FastAPI 서버를 띄우고 상태를 확인할 수 있습니다.

## 저장소 구조

```text
home-os/
├── frontend/           # 프론트엔드 작업 공간 (.gitkeep)
├── backend/
│   └── app/
│       ├── main.py     # FastAPI 진입점
│       ├── services/   # 비즈니스 로직
│       ├── agent/      # AI Agent 실행 흐름
│       └── rag/        # 문서 수집, 인덱싱, 검색
├── docs/               # 명세 및 개발 가이드
├── docker-compose.yml  # 서비스 실행 설정
└── README.md
```

## Docker Compose로 실행

Docker 엔진이 실행 중인 상태에서 저장소 루트에서 실행합니다.

```sh
docker compose up --build
```

- 상태 확인 `http://localhost:8000/health`
- Swagger UI `http://localhost:8000/docs`

종료 후 컨테이너와 네트워크를 정리하려면 `docker compose down`을 실행합니다.

## Python으로 실행

Python 3.13을 준비하고 저장소 루트에서 실행합니다.

Windows PowerShell

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload
```

macOS 및 Linux

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m uvicorn app.main:app --app-dir backend --reload
```

## 개발 문서

- [기능 명세](docs/FUNCTIONAL_SPECIFICATION.md)
- [HTTP API 명세](docs/API_SPECIFICATION.md)
- [IoT·기기 연동 명세](docs/API_SPECIFICATION_IOT.md)
- [커밋 및 브랜치 규칙](docs/COMMIT_CONVENTIONS.md)
- [PR 및 코드 리뷰 규칙](docs/PR_CONVENTIONS.md)

개인별 AI 에이전트 설정과 추가 작업 지침은 저장소 루트의 로컬 `AGENTS.md` 등 별도의 하네스에 둡니다. 루트의 `AGENTS.md`는 Git에서 제외됩니다.
