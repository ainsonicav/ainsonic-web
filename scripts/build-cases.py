#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""시공사례 발행 파이프라인 — build-cases.py

content/cases/*.md 1개를 추가하고 이 스크립트를 실행하면
  · cases/<slug>.html   (시공사례 상세 페이지)
  · cases/index.html    (시공사례 목록)
  · sitemap.xml         (cases 구역 자동 갱신)
을 만들고 갱신한다. 생성된 HTML은 직접 고치지 말고 원본 md를 고친 뒤 다시 실행한다.

사용법
  python3 scripts/build-cases.py            # 생성·갱신
  python3 scripts/build-cases.py --check    # 생성 결과가 저장본과 다른지만 확인 (CI 검수용)
  python3 scripts/build-cases.py --verbose  # 처리 내역 자세히

의존성 없음(파이썬 3.9+ 표준 라이브러리만 사용). PyYAML 없이도 돌아가도록
front matter는 아래 지원 범위의 단순 YAML만 읽는다.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT_DIR = ROOT / "content" / "cases"
OUT_DIR = ROOT / "cases"
SITEMAP = ROOT / "sitemap.xml"

SITE = "https://www.ainsonic.com"
SITE_NAME = "아인소닉"
COMPANY = "아인소닉 (Ainsonic)"
PHONE = "010-3599-6733"
PHONE_LINK = "tel:01035996733"
EMAIL = "ainsonicav@gmail.com"
ADDRESS = "경기도 안산시 상록구 예술광장1로 115, 상가동 106호"
OG_FALLBACK = SITE + "/assets/logo-og.jpg"

REQUIRED = ("title", "date", "client", "category", "summary")
VALID_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")

# ──────────────────────────────────────────────────────────────
# front matter (단순 YAML 부분집합)
#   key: 값
#   key: [값, 값]
#   key:
#     - 값
#     - name: 값
#       qty: 값
# ──────────────────────────────────────────────────────────────


class BuildError(Exception):
    pass


def _scalar(value: str):
    v = value.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    low = v.lower()
    if low in ("true", "yes"):
        return True
    if low in ("false", "no"):
        return False
    if low in ("null", "~", ""):
        return None
    return v


def _split_key(line: str):
    if ":" not in line:
        raise BuildError(f"콜론(:)이 없는 줄입니다 → {line!r}")
    key, _, value = line.partition(":")
    key = key.strip()
    if not re.match(r"^[A-Za-z_][A-Za-z0-9_-]*$", key):
        raise BuildError(f"키 이름을 읽을 수 없습니다 → {line!r}")
    return key, value.strip()


def parse_front_matter(lines, where):
    data = {}
    pending = None  # 마지막으로 'key:' 만 쓴 키 (리스트 대기)
    last_map = None  # 리스트 안에서 마지막 dict 항목
    for raw in lines:
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        if "\t" in raw:
            raise BuildError(f"{where}: 탭 문자는 쓰지 마세요(공백 2칸) → {raw!r}")
        indent = len(raw) - len(raw.lstrip(" "))
        line = raw.strip()

        if indent == 0:
            key, value = _split_key(line)
            last_map = None
            if value == "":
                data[key] = []
                pending = key
            elif value.startswith("[") and value.endswith("]"):
                inner = value[1:-1].strip()
                data[key] = [_scalar(p) for p in inner.split(",")] if inner else []
                pending = None
            else:
                data[key] = _scalar(value)
                pending = None
            continue

        if pending is None:
            raise BuildError(f"{where}: 들여쓴 줄이 붙을 키가 없습니다 → {raw!r}")
        if not isinstance(data.get(pending), list):
            raise BuildError(f"{where}: {pending}: 아래 목록 형식만 지원합니다 → {raw!r}")

        if line.startswith("- "):
            item = line[2:].strip()
            if re.match(r"^[A-Za-z_][A-Za-z0-9_-]*:", item):
                key2, value2 = _split_key(item)
                last_map = {key2: _scalar(value2)}
                data[pending].append(last_map)
            else:
                last_map = None
                data[pending].append(_scalar(item))
        else:
            if last_map is None:
                raise BuildError(f"{where}: 목록 항목 안에서만 '키: 값'을 쓸 수 있습니다 → {raw!r}")
            key2, value2 = _split_key(line)
            last_map[key2] = _scalar(value2)
    return data


# ──────────────────────────────────────────────────────────────
# 마크다운(지원 범위) → HTML
#   ## 제목 / ### 제목 / - 목록 / 1. 목록 / > 인용 / --- 구분선
#   ![대체텍스트](경로 "설명")  → 사진 + 설명
#   **굵게** / *기울임* / `코드` / [링크](주소)
#   '<'로 시작하는 줄은 이미지·표 등 원본 HTML로 그대로 통과
# ──────────────────────────────────────────────────────────────

SAFE_HREF = re.compile(r"^(https?://|mailto:|tel:|/|\./|\.\./|#)")


def _inline(text: str) -> str:
    out = html.escape(text, quote=False)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"<em>\1</em>", out)

    def link(m):
        label, href = m.group(1), html.unescape(m.group(2))
        if not SAFE_HREF.match(href):
            return label
        return f'<a href="{html.escape(href, quote=True)}">{label}</a>'

    out = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, out)
    return out


def render_body(md: str, asset_path) -> str:
    blocks = []
    para = []
    lst = None  # ("ul"|"ol", [items])
    quote = []
    raw_html = []

    def flush_para():
        nonlocal para
        if para:
            blocks.append("<p>" + _inline(" ".join(para)) + "</p>")
            para = []

    def flush_list():
        nonlocal lst
        if lst:
            tag, items = lst
            blocks.append(f"<{tag}>" + "".join(f"<li>{_inline(i)}</li>" for i in items) + f"</{tag}>")
            lst = None

    def flush_quote():
        nonlocal quote
        if quote:
            blocks.append("<blockquote><p>" + _inline(" ".join(quote)) + "</p></blockquote>")
            quote = []

    def flush_raw():
        nonlocal raw_html
        if raw_html:
            blocks.append("\n".join(raw_html))
            raw_html = []

    for raw in md.splitlines():
        line = raw.rstrip()
        stripped = line.strip()

        if raw_html and (stripped == "" or not raw.startswith("<")):
            flush_raw()
        if not stripped:
            flush_para()
            flush_list()
            flush_quote()
            continue

        if re.match(r"^<script", raw, re.I):  # 스크립트 태그는 넣지 않는다
            flush_para(); flush_list(); flush_quote()
            print("  ! 본문의 <script> 블록은 제외했습니다.", file=sys.stderr)
            continue
        if raw.startswith("<"):  # 원본 HTML 블록
            flush_para()
            flush_list()
            flush_quote()
            raw_html.append(line)
            continue
        if raw_html:
            raw_html.append(line)
            continue

        m = re.match(r"^(#{1,4})\s+(.*)$", stripped)
        if m:
            flush_para()
            flush_list()
            flush_quote()
            level = max(2, min(len(m.group(1)), 4))  # '# '·'## '는 h2 (h1은 페이지 제목)
            blocks.append(f"<h{level}>{_inline(m.group(2))}</h{level}>")
            continue

        m = re.match(r"^!\[([^\]]*)\]\(([^)\s]+)(?:\s+\"([^\"]*)\")?\)$", stripped)
        if m:
            flush_para()
            flush_list()
            flush_quote()
            alt, src, caption = m.group(1), m.group(2), m.group(3)
            fig = f'<figure><img src="{html.escape(asset_path(src), quote=True)}" alt="{html.escape(alt, quote=True)}" loading="lazy">'
            if caption:
                fig += f"<figcaption>{_inline(caption)}</figcaption>"
            elif alt:
                fig += f"<figcaption>{_inline(alt)}</figcaption>"
            blocks.append(fig + "</figure>")
            continue

        if re.match(r"^(---|\*\*\*)$", stripped):
            flush_para()
            flush_list()
            flush_quote()
            blocks.append("<hr>")
            continue

        if stripped.startswith(">"):
            flush_para()
            flush_list()
            quote.append(stripped[1:].strip())
            continue

        if re.match(r"^[-*+]\s+", stripped):
            flush_para()
            flush_quote()
            if not lst or lst[0] != "ul":
                flush_list()
                lst = ("ul", [])
            lst[1].append(re.sub(r"^[-*+]\s+", "", stripped))
            continue

        if re.match(r"^\d+\.\s+", stripped):
            flush_para()
            flush_quote()
            if not lst or lst[0] != "ol":
                flush_list()
                lst = ("ol", [])
            lst[1].append(re.sub(r"^\d+\.\s+", "", stripped))
            continue

        flush_list()
        para.append(stripped)

    flush_para()
    flush_list()
    flush_quote()
    flush_raw()
    return "\n      ".join(blocks)


# ──────────────────────────────────────────────────────────────
# 페이지 조각
# ──────────────────────────────────────────────────────────────

def nav_menu(current: bool) -> str:
    mark = ' aria-current="page"' if current else ""
    return f"""<a href="../#services">사업영역</a>
        <a href="../#trust-spec">기술력·실적</a>
        <a href="../#board">공지·뉴스</a>
        <a href="./"{mark}>시공사례</a>
        <a href="../blog/">블로그</a>
        <a href="../library.html">자료실</a>
        <a href="../#contact">견적·문의</a>"""


def head_common(prefix: str) -> str:
    return f"""<link rel="icon" href="{prefix}assets/favicon.svg" type="image/svg+xml">
<link rel="icon" href="{prefix}assets/favicon.png" type="image/png" sizes="64x64">
<link rel="apple-touch-icon" href="{prefix}assets/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="아인소닉 블로그" href="{SITE}/blog/feed.xml">
<meta name="theme-color" content="#102A4D">
<script src="{prefix}js/theme.js"></script>
<script src="{prefix}js/analytics.js" defer></script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Montserrat:wght@600;700&display=swap">
<link rel="stylesheet" href="{prefix}css/site.css">
<link rel="stylesheet" href="{prefix}css/blog.css">
<link rel="stylesheet" href="{prefix}css/cases.css">"""


def header_html(current: bool = False) -> str:
    return f"""<a class="skip" href="#main">본문으로 건너뛰기</a>

<header class="nav" id="nav">
  <div class="wrap">
    <a class="brand" href="../" aria-label="아인소닉 AINSONIC 홈">
      <img src="../assets/mark.svg" alt="아인소닉 로고 마크" class="brand-mark" width="34" height="34">
      <span class="brand-text">
        <b class="brand-name">AINSONIC</b>
        <small class="brand-sub">AV · CCTV · NETWORK</small>
      </span>
    </a>
    <nav aria-label="주 메뉴">
      <div class="menu" id="menu">
        {nav_menu(current)}
      </div>
    </nav>
    <div class="nav-r">
      <a class="tel" href="{PHONE_LINK}">{PHONE}</a>
      <a class="btn btn-main nav-cta" href="../#contact">견적·현장실사</a>
      <button class="icon-btn menu-btn" id="menuBtn" type="button" aria-expanded="false" aria-controls="menu" aria-label="메뉴 열기">
        <svg class="bars" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        <svg class="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
  </div>
</header>"""


def footer_html() -> str:
    return f"""<footer class="foot">
  <div class="wrap">
    <div>
      <a class="brand" href="../" aria-label="아인소닉 홈"><img src="../assets/logo.svg" alt="아인소닉 AINSONIC" class="logo" style="height:34px;width:auto;"></a>
      <div class="tagline">SOUND · VISION · SECURITY · NETWORK</div>
      <div class="fmeta">아인소닉 · <span class="keep">사업자등록번호 750-11-00912</span><br><span class="keep">경기도 안산시 상록구</span> <span class="keep">예술광장1로 115, 상가동 106호</span><br><span class="keep"><a href="{PHONE_LINK}">{PHONE}</a></span> · <a href="mailto:{EMAIL}">{EMAIL}</a></div>
    </div>
    <div class="fmeta r">삼아사운드 공식 대리점 · 협력사 디엠시정보<br><a href="../cases/">시공사례</a> · <a href="../blog/">아인소닉 블로그</a> · <a href="../privacy.html">개인정보처리방침</a><br>www.ainsonic.com<br>© 2026 Ainsonic</div>
  </div>
</footer>"""


MENU_SCRIPT = """<script>
document.getElementById('menuBtn').addEventListener('click',function(){
  var nav=document.getElementById('nav'),open=nav.classList.toggle('open');
  this.setAttribute('aria-expanded',open?'true':'false');
});
</script>"""


def gen_banner(source: str) -> str:
    return (
        "<!-- 자동 생성 파일: scripts/build-cases.py — 직접 수정하지 마세요. "
        f"원본: {source} -->\n"
    )


def jsonld(obj) -> str:
    payload = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return f'<script type="application/ld+json">{payload}</script>'


def local_business_node() -> dict:
    return {
        "@type": "LocalBusiness",
        "@id": SITE + "/#localbusiness",
        "name": COMPANY,
        "url": SITE + "/",
        "telephone": "+82-10-3599-6733",
        "email": EMAIL,
        "address": {
            "@type": "PostalAddress",
            "streetAddress": "예술광장1로 115 상가동 106호",
            "addressLocality": "안산시 상록구",
            "addressRegion": "경기도",
            "addressCountry": "KR",
        },
    }


def asset_path(prefix: str):
    def resolve(src: str) -> str:
        src = src.strip()
        if re.match(r"^(https?://|/)", src):
            return src
        if src.startswith("../"):
            return src
        return prefix + src

    return resolve


# ──────────────────────────────────────────────────────────────
# 사례 읽기
# ──────────────────────────────────────────────────────────────


class Case:
    def __init__(self, path: Path, meta: dict, body: str):
        self.path = path
        self.meta = meta
        self.body = body

    @property
    def slug(self) -> str:
        return self.meta["slug"]

    @property
    def url(self) -> str:
        return f"{SITE}/cases/{self.slug}.html"

    @property
    def title(self) -> str:
        return self.meta["title"]

    @property
    def date(self) -> str:
        return self.meta["date"]

    @property
    def updated(self) -> str:
        return self.meta.get("updated") or self.meta["date"]

    @property
    def category(self) -> str:
        return self.meta["category"]

    @property
    def summary(self) -> str:
        return self.meta["summary"]

    @property
    def client(self) -> str:
        return self.meta["client"]

    @property
    def draft(self) -> bool:
        return bool(self.meta.get("draft") is True)

    @property
    def services(self) -> list:
        v = self.meta.get("services") or []
        return [str(x) for x in v if x]

    @property
    def photos(self) -> list:
        out = []
        for item in self.meta.get("photos") or []:
            if isinstance(item, str) and item.strip():
                out.append({"src": item.strip(), "alt": "", "caption": ""})
            elif isinstance(item, dict) and item.get("src"):
                out.append(
                    {
                        "src": str(item["src"]).strip(),
                        "alt": str(item.get("alt") or "").strip(),
                        "caption": str(item.get("caption") or "").strip(),
                    }
                )
        return out

    @property
    def equipment(self) -> list:
        out = []
        for item in self.meta.get("equipment") or []:
            if isinstance(item, dict):
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                qty = str(item.get("qty") or "").strip()
                note = str(item.get("note") or "").strip()
                out.append({"name": name, "qty": qty, "note": note})
            elif item:
                out.append({"name": str(item).strip(), "qty": "", "note": ""})
        return out

    @property
    def cover(self):
        if self.meta.get("cover"):
            return str(self.meta["cover"]).strip()
        photos = self.photos
        return photos[0]["src"] if photos else None

    @property
    def photo_note(self):
        v = self.meta.get("photo_note")
        return str(v).strip() if v else ""


def read_cases() -> list:
    if not CONTENT_DIR.is_dir():
        raise BuildError(f"사례 폴더가 없습니다: {CONTENT_DIR.relative_to(ROOT)}")
    cases = []
    problems = []
    warnings = []
    for path in sorted(CONTENT_DIR.glob("*.md")):
        if path.name.startswith("_"):
            continue
        where = f"content/cases/{path.name}"
        text = path.read_text(encoding="utf-8")
        if not text.startswith("---"):
            problems.append(f"{where}: 파일이 '---' front matter로 시작하지 않습니다.")
            continue
        parts = text.split("---", 2)
        if len(parts) < 3:
            problems.append(f"{where}: front matter가 '---'로 닫히지 않았습니다.")
            continue
        try:
            meta = parse_front_matter(parts[1].splitlines(), where)
        except BuildError as e:
            problems.append(str(e))
            continue
        body = parts[2].lstrip("\n")

        meta.setdefault("slug", path.stem)
        meta["slug"] = str(meta["slug"]).strip()
        if not SLUG_RE.match(meta["slug"]):
            problems.append(f"{where}: slug는 영문 소문자·숫자·하이픈만 씁니다 → {meta['slug']!r}")
        for key in REQUIRED:
            if not meta.get(key):
                problems.append(f"{where}: '{key}' 값이 필요합니다.")
        if meta.get("date") and not VALID_DATE.match(str(meta["date"])):
            problems.append(f"{where}: date는 YYYY-MM-DD 형식이어야 합니다 → {meta['date']!r}")
        if meta.get("updated") and not VALID_DATE.match(str(meta["updated"])):
            problems.append(f"{where}: updated는 YYYY-MM-DD 형식이어야 합니다 → {meta['updated']!r}")

        case = Case(path, meta, body)
        for photo in case.photos:
            target = photo["src"]
            if re.match(r"^(https?://|/)", target):
                continue
            if not (ROOT / target).is_file():
                problems.append(f"{where}: 사진 파일이 없습니다 → {target}")
            if re.search(r"[^\x00-\x7F]", target) or " " in target:
                warnings.append(f"{where}: 사진 파일명에 한글·공백이 있습니다. 영문·숫자 파일명을 권합니다 → {target}")
        if case.cover and not re.match(r"^(https?://|/)", case.cover):
            if not (ROOT / case.cover).is_file():
                problems.append(f"{where}: 대표 사진(cover) 파일이 없습니다 → {case.cover}")
        if not body.strip():
            problems.append(f"{where}: 본문이 비어 있습니다.")
        cases.append(case)

    slugs = {}
    for case in cases:
        if case.slug in slugs:
            problems.append(
                f"slug 중복: {case.slug} "
                f"(content/cases/{slugs[case.slug].name}, content/cases/{case.path.name})"
            )
        slugs[case.slug] = case.path

    for w in warnings:
        print(f"  ! {w}", file=sys.stderr)
    if problems:
        raise BuildError("사례 파일에 문제가 있습니다:\n  - " + "\n  - ".join(problems))

    cases.sort(key=lambda c: (c.date, c.slug), reverse=True)
    return cases


# ──────────────────────────────────────────────────────────────
# 페이지 생성
# ──────────────────────────────────────────────────────────────


def render_detail(case: Case) -> str:
    resolve = asset_path("../")
    title = f"{case.title} | 아인소닉 시공사례"
    description = case.summary
    if case.client and case.client not in description:
        description = f"{case.client} · {description}"
    if case.meta.get("region"):
        description = f"{description} ({case.meta['region']})"
    description = re.sub(r"\s+", " ", description)[:180]
    cover = resolve(case.cover) if case.cover else OG_FALLBACK
    cover_abs = cover if cover.startswith("http") else SITE + "/" + case.cover.lstrip("./")

    article = {
        "@type": "Article",
        "@id": case.url + "#article",
        "headline": case.title,
        "description": case.summary,
        "datePublished": case.date,
        "dateModified": case.updated,
        "inLanguage": "ko-KR",
        "articleSection": case.category,
        "mainEntityOfPage": {"@type": "WebPage", "@id": case.url},
        "image": [cover_abs],
        "author": {"@id": SITE + "/#localbusiness"},
        "publisher": {"@id": SITE + "/#localbusiness"},
        "isPartOf": {"@type": "WebSite", "name": "아인소닉 홈페이지", "url": SITE + "/"},
    }
    if case.services:
        article["keywords"] = ", ".join(case.services)
    article["about"] = {"@type": "Thing", "name": case.category}
    breadcrumb = {
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "아인소닉", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": "시공사례", "item": SITE + "/cases/"},
            {"@type": "ListItem", "position": 3, "name": case.title, "item": case.url},
        ],
    }
    ld = {"@context": "https://schema.org", "@graph": [article, breadcrumb, local_business_node()]}

    robots = '  <meta name="robots" content="noindex,follow">\n' if case.draft else ""

    spec_rows = [("현장", html.escape(case.client))]
    spec_rows.append(("시공일", html.escape(case.date)))
    if case.meta.get("region"):
        spec_rows.append(("지역", html.escape(str(case.meta["region"]))))
    if case.services:
        spec_rows.append(("분야", html.escape(" · ".join(case.services))))
    spec_html = ""
    if case.equipment:
        items = []
        for eq in case.equipment:
            label = html.escape(eq["name"])
            if eq["qty"]:
                label += f' <span class="case-qty">{html.escape(eq["qty"])}</span>'
            if eq["note"]:
                label += f' <span class="case-eq-note">{html.escape(eq["note"])}</span>'
            items.append(f"<li>{label}</li>")
        spec_rows.append(("주요 장비", "<ul>" + "".join(items) + "</ul>"))
    spec_cells = []
    for k, v in spec_rows:
        cls = ' class="case-spec-wide"' if k == "주요 장비" else ""
        spec_cells.append(f"<div{cls}><dt>{k}</dt><dd>{v}</dd></div>")
    spec_html = "\n        ".join(spec_cells)

    photos = case.photos
    if photos:
        figs = []
        for photo in photos:
            caption = photo["caption"] or photo["alt"]
            src = html.escape(resolve(photo["src"]), quote=True)
            fig = (
                f'<figure><a href="{src}" target="_blank" rel="noopener">'
                f'<img src="{src}" alt="{html.escape(photo["alt"] or case.title, quote=True)}" loading="lazy"></a>'
            )
            if caption:
                fig += f"<figcaption>{html.escape(caption)}</figcaption>"
            figs.append(fig + "</figure>")
        cls = "case-gallery single" if len(figs) == 1 else "case-gallery"
        gallery = f'<div class="{cls}">\n          ' + "\n          ".join(figs) + "\n        </div>"
    else:
        note = case.photo_note or "현장 사진은 준비되는 대로 이 페이지에 추가합니다."
        gallery = (
            '<div class="case-photo-empty" role="note">\n'
            '        <img src="../assets/mark.svg" alt="" width="40" height="40" class="case-photo-mark">\n'
            f'        <span>{html.escape(note)}</span>\n'
            "      </div>"
        )

    body_html = render_body(case.body, resolve)

    banner = gen_banner(f"content/cases/{case.path.name}")
    return f"""<!doctype html>
{banner}<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(description, quote=True)}">
<link rel="canonical" href="{case.url}">
{head_common('../')}
{robots}<meta property="og:type" content="article">
<meta property="og:site_name" content="아인소닉 홈페이지">
<meta property="og:title" content="{html.escape(case.title, quote=True)}">
<meta property="og:description" content="{html.escape(case.summary, quote=True)}">
<meta property="og:url" content="{case.url}">
<meta property="og:image" content="{html.escape(cover_abs, quote=True)}">
<meta property="article:published_time" content="{case.date}">
{jsonld(ld)}
</head>
<body>
{header_html()}

<main id="main">
<section class="blog-hero case-hero">
  <div class="wrap">
    <div class="case-hero-inner">
    <p class="eyebrow">Ainsonic Field Record</p>
    <h1>{html.escape(case.title)}</h1>
    <p class="lead">{html.escape(case.summary)}</p>
    <ul class="case-facts">
      <li class="case-fact-cat">{html.escape(case.category)}</li>
      <li><b>{html.escape(case.client)}</b></li>
      <li>{html.escape(case.date)}</li>{('<li>' + html.escape(str(case.meta['region'])) + '</li>') if case.meta.get('region') else ''}
    </ul>
    </div>
  </div>
</section>

<section class="blog-main">
  <div class="wrap">
    <article class="article">
      <a class="back-link" href="./">← 시공사례 목록</a>

      {gallery}

      <dl class="case-spec">
        {spec_html}
      </dl>

      {body_html}

      <div class="cta-box">
        <h2>비슷한 현장을 생각하고 계신가요?</h2>
        <p>공간 사진과 필요한 것만 알려주시면 현장 실사 일정과 대략의 범위를 안내드립니다.</p>
        <div class="row">
          <a class="btn btn-teal" href="../#contact">견적·현장실사 신청</a>
          <a class="btn btn-onhero" href="{PHONE_LINK}">전화 {PHONE}</a>
        </div>
      </div>

      <p class="case-back"><a class="back-link" href="./">← 시공사례 목록</a></p>
    </article>
  </div>
</section>
</main>

{footer_html()}

{MENU_SCRIPT}
</body>
</html>
"""


def render_list(cases: list) -> str:
    published = [c for c in cases if not c.draft]
    url = SITE + "/cases/"
    description = (
        "아인소닉이 시공한 음향·영상·CCTV·네트워크 현장을 하나씩 정리합니다. "
        "교회·회의실·교육시설 현장마다 실제 설치한 내용과 사용 장비를 적습니다."
    )
    def thumb_block(case, cls, mark_size):
        if case.cover:
            return (
                f'<img class="{cls}" src="{html.escape(asset_path("../")(case.cover), quote=True)}"'
                f' alt="{html.escape(case.client + " 현장 사진", quote=True)}" loading="lazy">'
            )
        return (
            f'<div class="{cls} thumb-empty" aria-hidden="true">'
            f'<img src="../assets/mark.svg" alt="" width="{mark_size}" height="{mark_size}" class="thumb-mark">'
            "<span>사진 준비 중</span></div>"
        )

    if published:
        # 가장 최근 사례 1건은 크게, 나머지는 카드 목록으로 보여준다.
        lead, rest = published[0], published[1:]
        meta = f"{lead.date} · {lead.client}"
        featured_cls = "case-featured" if lead.cover else "case-featured no-cover"
        blocks = [
            f'<a class="{featured_cls}" href="{lead.slug}.html">\n'
            f'        {thumb_block(lead, "case-featured-thumb", 36)}\n'
            '        <div class="case-featured-body">\n'
            f'          <span class="cat">{html.escape(lead.category)}</span>\n'
            f"          <h2>{html.escape(lead.title)}</h2>\n"
            f"          <p>{html.escape(lead.summary)}</p>\n"
            f'          <span class="meta">{html.escape(meta)}</span>\n'
            '          <span class="case-more">현장 보기 →</span>\n'
            "        </div>\n"
            "      </a>"
        ]
        if rest:
            cards = []
            for case in rest:
                cards.append(
                    f'<a class="post-card case-card" href="{case.slug}.html">\n'
                    f'        {thumb_block(case, "post-thumb", 30)}\n'
                    f'        <span class="cat">{html.escape(case.category)}</span>\n'
                    f"        <h2>{html.escape(case.title)}</h2>\n"
                    f"        <p>{html.escape(case.summary)}</p>\n"
                    f'        <span class="meta">{html.escape(case.date)} · {html.escape(case.client)}</span>\n'
                    "      </a>"
                )
            blocks.append('<div class="post-grid case-rest">\n      ' + "\n      ".join(cards) + "\n    </div>")
        grid = "\n    ".join(blocks)
    else:
        grid = (
            '<p class="empty case-empty">아직 등록된 시공사례가 없습니다. '
            '현장이 마무리되는 대로 하나씩 정리해 올리겠습니다.</p>'
        )

    items = [
        {"@type": "ListItem", "position": i + 1, "url": f"{SITE}/cases/{c.slug}.html", "name": c.title}
        for i, c in enumerate(published)
    ]
    collection = {
        "@type": "CollectionPage",
        "@id": url,
        "name": "시공사례 | 아인소닉",
        "description": description,
        "url": url,
        "inLanguage": "ko-KR",
        "isPartOf": {"@type": "WebSite", "name": "아인소닉 홈페이지", "url": SITE + "/"},
        "mainEntity": {"@type": "ItemList", "itemListElement": items},
    }
    breadcrumb = {
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "아인소닉", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": "시공사례", "item": url},
        ],
    }
    ld = {"@context": "https://schema.org", "@graph": [collection, breadcrumb, local_business_node()]}

    banner = gen_banner("content/cases/*.md")
    return f"""<!doctype html>
{banner}<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>시공사례 | 아인소닉 음향·영상·CCTV 설치 현장</title>
<meta name="description" content="{html.escape(description, quote=True)}">
<link rel="canonical" href="{url}">
{head_common('../')}
<meta property="og:type" content="website">
<meta property="og:site_name" content="아인소닉 홈페이지">
<meta property="og:title" content="시공사례 | 아인소닉">
<meta property="og:description" content="{html.escape(description, quote=True)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{OG_FALLBACK}">
{jsonld(ld)}
</head>
<body>
{header_html(True)}

<main id="main">
<section class="blog-hero">
  <div class="wrap">
    <p class="eyebrow">Case Studies</p>
    <h1>시공사례</h1>
    <p class="lead">{html.escape(description)}</p>
  </div>
</section>

<section class="blog-main">
  <div class="wrap">
    {grid}

    <div class="cta-box case-cta">
      <h2>우리 현장은 어떻게 될까요?</h2>
      <p>공간 사진과 필요한 것만 알려주시면 현장 실사 일정과 대략의 범위를 안내드립니다. 끝난 현장은 이곳에 하나씩 정리해 올립니다.</p>
      <div class="row">
        <a class="btn btn-teal" href="../#contact">견적·현장실사 신청</a>
        <a class="btn btn-onhero" href="{PHONE_LINK}">전화 {PHONE}</a>
      </div>
    </div>
  </div>
</section>
</main>

{footer_html()}

{MENU_SCRIPT}
</body>
</html>
"""


# ──────────────────────────────────────────────────────────────
# sitemap.xml
# ──────────────────────────────────────────────────────────────

BLOCK_START = "  <!-- cases:start (scripts/build-cases.py 자동 생성 · 직접 수정하지 마세요) -->"
BLOCK_END = "  <!-- cases:end -->"


def sitemap_entries(cases: list) -> str:
    published = [c for c in cases if not c.draft]
    lastmod = max((c.updated for c in published), default="")
    rows = []
    rows.append(
        f"  <url><loc>{SITE}/cases/</loc>" + (f"<lastmod>{lastmod}</lastmod>" if lastmod else "") + "</url>"
    )
    for case in published:
        rows.append(f"  <url><loc>{case.url}</loc><lastmod>{case.updated}</lastmod></url>")
    return "\n".join(rows)


def update_sitemap(text: str, cases: list) -> str:
    block = BLOCK_START + "\n" + sitemap_entries(cases) + "\n" + BLOCK_END
    pattern = re.compile(re.escape(BLOCK_START) + r".*?" + re.escape(BLOCK_END), re.S)
    if pattern.search(text):
        return pattern.sub(lambda _m: block, text, count=1)
    if "</urlset>" not in text:
        raise BuildError("sitemap.xml에 </urlset>이 없습니다.")
    head, sep, tail = text.partition("</urlset>")
    return head.rstrip("\n") + "\n" + block + "\n" + sep + tail


# ──────────────────────────────────────────────────────────────
# 실행
# ──────────────────────────────────────────────────────────────


def build() -> dict:
    cases = read_cases()
    outputs = {
        OUT_DIR / "index.html": render_list(cases),
    }
    for case in cases:
        outputs[OUT_DIR / f"{case.slug}.html"] = render_detail(case)

    sitemap_text = SITEMAP.read_text(encoding="utf-8")
    outputs[SITEMAP] = update_sitemap(sitemap_text, cases)

    manifest = {"cases": cases, "outputs": outputs}
    return manifest


def write_outputs(outputs: dict, verbose: bool) -> list:
    changed = []
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for path, content in outputs.items():
        old = path.read_text(encoding="utf-8") if path.is_file() else None
        if old == content:
            if verbose:
                print(f"  = {path.relative_to(ROOT)} (변경 없음)")
            continue
        path.write_text(content, encoding="utf-8")
        changed.append(path)
        print(f"  + {path.relative_to(ROOT)}")
    return changed


def stale_check(outputs: dict) -> list:
    stale = []
    for path, content in outputs.items():
        old = path.read_text(encoding="utf-8") if path.is_file() else None
        if old != content:
            stale.append(path)
    return stale


def main() -> int:
    ap = argparse.ArgumentParser(description="시공사례 정적 페이지를 생성합니다.")
    ap.add_argument("--check", action="store_true", help="생성 결과가 저장본과 다른지만 확인하고 실패로 끝냅니다.")
    ap.add_argument("--verbose", action="store_true", help="처리 내역을 자세히 출력합니다.")
    args = ap.parse_args()

    try:
        manifest = build()
    except BuildError as e:
        print(f"[실패] {e}", file=sys.stderr)
        return 2

    cases = manifest["cases"]
    outputs = manifest["outputs"]
    published = [c for c in cases if not c.draft]

    if args.check:
        stale = stale_check(outputs)
        if stale:
            print("[실패] 생성 결과가 저장본과 다릅니다. 'python3 scripts/build-cases.py'를 실행해 커밋하세요:", file=sys.stderr)
            for path in stale:
                print(f"  - {path.relative_to(ROOT)}", file=sys.stderr)
            return 1
        print(f"확인 완료: 사례 {len(published)}건 발행 / 생성 파일 {len(outputs)}개 모두 최신")
        return 0

    changed = write_outputs(outputs, args.verbose)
    print(f"사례 {len(published)}건 발행" + (f", 초안 {len(cases) - len(published)}건 제외" if len(cases) != len(published) else ""))
    print(f"갱신 파일 {len(changed)}개 (cases/index.html, cases/<slug>.html, sitemap.xml)")

    known = {f"{c.slug}.html" for c in cases} | {"index.html"}
    if OUT_DIR.is_dir():
        orphans = sorted(p.name for p in OUT_DIR.glob("*.html") if p.name not in known)
        if orphans:
            print("참고: 원본 md가 없는 HTML이 남아 있습니다(자동 삭제하지 않음): " + ", ".join(orphans))
    return 0


if __name__ == "__main__":
    sys.exit(main())
