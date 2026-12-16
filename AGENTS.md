# AGENTS.md

이 문서는 저장소를 수정하는 에이전트(AI)가 참고해야 할 규칙과 정보입니다.

## 1. 프로젝트 개요
아인소닉(Ainsonic)은 음향·영상·CCTV·네트워크·통합제어 설비 설계 및 시공을 전문으로 하는 B2B 회사 홈페이지입니다.
문의 폼을 통한 견적 및 현장 실사 신청, 공지사항 목록, 메인 배너 슬라이드를 지원하며, `news.ainsonic.com` (PRO AUDIO WIRE)의 업계 소식 데이터를 연동하여 보여줍니다.

## 2. 파일 구조와 역할
- `index.html`: 모든 화면과 로직, 스타일이 포함된 단일 페이지(Single Page) 구조입니다.
- `banners.json`: 홈페이지 최상단의 메인 배너 슬라이드 이미지 정보가 담긴 JSON입니다. `index.html`에서 주기적으로 불러와 표시합니다.
- `notices.json`: 공지사항 데이터(제목, 내용, 날짜 등)가 담긴 JSON입니다. `index.html` 하단 공지사항 목록에 보여집니다.
- `assets/`: 사이트 내 사용되는 이미지 에셋이 위치합니다. `assets/banners/` 에는 배너 이미지가, `assets/brands/` 에는 취급 브랜드 로고 이미지가 들어가 있습니다.

## 3. 로컬 확인 방법
별도의 빌드 과정이 없는 정적 사이트입니다.
로컬 정적 웹 서버를 띄워 확인합니다. 예:
```bash
python -m http.server 8000
```

## 4. 규칙
- JSON 스키마 임의 변경 금지: `banners.json`과 `notices.json`의 필드명 및 구조를 변경하지 마세요.
- 깨진 이미지 링크 금지: 이미지 경로는 정확해야 합니다.
- 문의 폼 유지: `index.html` 내 문의 폼 전송 주소(Google Apps Script 엔드포인트)는 절대 코드를 수정하지 말고 문서에도 값을 적지 마세요.
- 개인정보/전화번호 노출 금지: 새로운 연락처나 개인정보를 임의로 추가하지 마세요.
- 기존 디자인 톤 유지: 기존의 밝고 깔끔한 테마와 카드 높이 통일, 모바일 화면 레이아웃 등을 그대로 유지하세요.

## 5. PR 규칙
- PR 제목은 반드시 `[ainsonic-web] 요약` 형식으로 작성합니다.
- 코드를 변경하기 전, `index.html`에서 `banners.json`과 `notices.json` 두 개를 정상적으로 읽어오는지 확인하고, 그 결과를 PR 설명에 적습니다.
- 화면 디자인이나 배치가 바뀌는 경우 변경 전후의 상황을 설명합니다.

## 6. 공지 작성 규칙 (블로그 발행 소식)

- 네이버 블로그(blog.naver.com/einsaircon) 새 글을 발행하면 `notices.json`에 `[블로그] 글 제목` 형식으로 공지 1건을 추가한다.
- `content`는 2~3문장 요약 + ` 블로그에서 보기: <글 URL>`. `js/main.js`가 content의 첫 URL을 찾아 공지 제목을 클릭 링크로 만든다.
- `pinned`는 false. 상단 고정은 회사 서비스·행사 공지에만 쓴다. 블로그 공지는 사이트당 최대 2건 유지하고, 3건째가 되면 가장 오래된 블로그 공지를 지운다.
- 배열 순서가 곧 노출 순서다(pinned → 최신순). 화면에는 앞 5건만 나온다.
- 사이트관리센터 대시보드를 거치지 않고 이 파일을 직접 수정해 커밋한다(2026-11-22 지시).
- 절차·검증: Aside 스킬 `ainsonic-blog-notice`.

## 7. 시공사례 발행 (2026-12-16 추가)

- 원본은 `content/cases/<날짜>-<이름>.md` 파일 1개입니다. 형식은 `content/cases/_template.md`를 복사해 채웁니다. 값은 사실만 적고, 확인되지 않은 모델명·과장 표현·고객 개인 연락처는 넣지 않습니다.
- `cases/*.html`, `sitemap.xml`의 cases 구역, 사례 페이지의 헤더·푸터는 `scripts/build-cases.py`가 만듭니다. **생성된 HTML은 직접 수정하지 않고** 원본 md를 고친 뒤 다시 실행합니다.
- 발행: md 저장 → `python3 scripts/build-cases.py` → 커밋/푸시. 한 줄이면 끝입니다.
- 자동 발행(선택): `scripts/github-actions-build-cases.yml`을 `.github/workflows/build-cases.yml`로 옮겨 커밋하면, 이후에는 main에 md만 올려도 GitHub Actions가 같은 생성과 커밋을 자동으로 합니다. (Pickle의 GitHub 연결에는 워크플로 파일을 올릴 권한이 없어 이 위치에 둡니다)
- 검수: `python3 scripts/build-cases.py --check`가 통과해야 합니다(생성물이 원본과 최신으로 맞는지 확인). PR에서는 이 검사가 자동 실행됩니다.
- 사진은 `assets/cases/<slug>/`에 두고 md에서 `assets/cases/<slug>/01.jpg`처럼 씁니다. 사진이 없으면 페이지에 '사진 준비 중' 자리가 표시됩니다.
- 공개를 미루려면 md에 `draft: true`. 목록·사이트맵에서 빠지고 `noindex`가 붙습니다.
- `sitemap.xml`은 cases 구역(`<!-- cases:start -->` ~ `<!-- cases:end -->`)만 교체되므로 그 밖의 줄은 손대지 않습니다.
