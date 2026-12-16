---
# ─────────────────────────────────────────────────────────────
# 시공사례 원본 (복사해서 쓰는 틀)
#   1) 이 파일을 content/cases/2026-12-16-현장이름.md 로 복사 (파일명 앞 '_'는 빌드 제외)
#   2) 아래 값 채우고 사진은 assets/cases/<slug>/ 폴더에 넣기
#   3) python3 scripts/build-cases.py 실행 → cases/<slug>.html, cases/index.html, sitemap.xml 생성
#   4) 생성된 HTML은 직접 고치지 말 것. 이 md를 고치고 다시 실행하면 됩니다.
# 값은 사실만 씁니다. 확인되지 않은 내용·과장 표현·고객 연락처는 넣지 않습니다.
# ─────────────────────────────────────────────────────────────
title: "현장 이름과 작업 내용"          # 필수 · 페이지 큰 제목 (예: 송교교회 무선영상시스템 설치)
slug: example-case                    # 필수 · 주소가 됩니다 (cases/<slug>.html, 영문 소문자·숫자·하이픈)
date: 2026-01-01                      # 필수 · 시공일 YYYY-MM-DD
updated: 2026-01-02                   # 선택 · 내용을 고친 날 (없으면 date 사용)
client: 기관·상호명                    # 필수 · 화면에 공개되는 이름
region: 경기도 안산시                  # 선택 · 지역 (없으면 표시하지 않음)
category: 교회 · 음향                  # 필수 · 목록 카드·상단에 표시되는 분류
services: [음향, 영상]                  # 선택 · 분야 태그
summary: "한 줄 요약. 목록 카드와 검색 설명에 쓰입니다."   # 필수
equipment:                            # 선택 · 주요 장비 (모델명이 확인된 것만)
  - name: 스피커
    qty: 4대
    note: 천장 매립
  - name: 무선마이크
cover: assets/cases/example-case/01.jpg   # 선택 · 대표 사진 (없으면 첫 사진, 그것도 없으면 회사 로고)
photos:                               # 선택 · 사진 (없으면 '사진 준비 중' 자리가 표시됩니다)
  - src: assets/cases/example-case/01.jpg
    alt: 본당 스피커 설치 모습        # 화면 낭독기·검색엔진용 설명
    caption: 본당 천장에 매립한 스피커 # 사진 아래 설명 (없으면 alt 사용)
  - src: assets/cases/example-case/02.jpg
    alt: 방송실 랙
photo_note: "현장 사진은 정리 후 추가합니다."   # 선택 · 사진이 없을 때 자리에 표시할 문구
draft: false                          # true면 목록·사이트맵에서 빠지고 검색엔진에 noindex로 표시
---

## 현장

어떤 공간이었고 무엇을 요청받았는지 사실대로 적습니다.

## 설치 내용

- 작업한 범위를 항목으로 적습니다.
- 모델명을 적을 때는 실제 납품한 것만 적습니다.

## 참고

기존 장비를 살린 부분, 일정, 사용 안내 등 남길 내용을 적습니다.

<!-- 이 줄처럼 '<'로 시작하는 줄은 HTML로 그대로 들어갑니다. 표가 필요하면 아래처럼 쓰세요.
<div class="tbl-wrap"><table class="cmp"><thead><tr><th>항목</th><th>내용</th></tr></thead>
<tbody><tr><th>스피커</th><td>천장 매립 4대</td></tr></tbody></table></div>
-->
