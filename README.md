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

## 백엔드 실행

```sh
docker compose up --build --wait backend
```

- 기본 개발 주소 [http://localhost:8000](http://localhost:8000)
- Swagger UI [http://localhost:8000/docs](http://localhost:8000/docs)
