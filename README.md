# 이음 상세스튜디오

상품 사진과 한 줄 설명으로 쇼핑몰 상세페이지·썸네일·쇼츠를 만들고, AI 채팅이나 직접 편집으로 고친 뒤 마켓 규격으로 내보내는 React 웹앱입니다.

## 구성

- `src/` React(Vite) 앱 — 홈, 기획서, 편집기(왼쪽 메뉴 / 페이지 / AI 채팅), 이미지 스튜디오, 내보내기, 썸네일, 쇼츠
- `server.js` Express 서버 — 정적 파일, AI 중계(`/api/ai/*`, `/api/tts`), 웹 게시(`/p/:id`), 이미지 호스팅(`/h/:id/*`)
- 프로젝트 데이터는 사용자의 브라우저(IndexedDB)에 저장됩니다. 서버에는 게시한 페이지와 호스팅 이미지만 남습니다.

## 실행

```
npm install
npm run build
npm start        # http://localhost:3000
```

## 환경 변수

| 이름 | 설명 |
| --- | --- |
| `PORT` | 포트(기본 3000) |
| `DATA_DIR` | 게시 페이지·호스팅 이미지 저장 폴더. 호스팅 시 영구 디스크 경로로 지정 |
| `GEMINI_API_KEY`, `OPENAI_API_KEY` | 선택. 넣어 두면 모든 방문자가 이 키로 AI를 씁니다. 비우면 각자 앱의 AI 설정에 넣은 키를 씁니다 |
| `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`, `GEMINI_TTS_MODEL`, `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`, `OPENAI_TTS_MODEL` | 선택. 모델 이름 바꾸기 |
| `RATE_PER_HOUR` | 서버 키를 쓸 때 IP당 시간당 요청 한도(기본 120) |

키와 비밀번호는 저장소에 넣지 않습니다.
