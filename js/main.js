/* 아인소닉 홈페이지 — 화면 동작 전체. DOM은 createElement/textContent로만 만든다(innerHTML 미사용). */
(function () {
  'use strict';

  var NOTICE_JSON = '/notices.json';
  var BANNER_JSON = '/banners.json';
  var CLIENTS_JSON = '/data/clients.json';
  var PARTNERS_JSON = '/data/partners.json';
  var NEWS_RSS = 'https://news.ainsonic.com/rss.xml';
  var NEWS_JSON = 'https://news.ainsonic.com/news.json';
  var NEWS_HOME = 'https://news.ainsonic.com/';
  var MIN_BANNER_WIDTH = 1000; // 이보다 작은 배너 이미지는 전체화면에서 흐려지므로 건너뛴다
  // 카카오톡 채널 상담 주소. 비워 두면 카카오톡 버튼은 모두 숨겨집니다.
  // 채널을 만든 뒤 아래 따옴표 안에 주소만 넣으세요. 예: 'https://pf.kakao.com/_xxxxxx/chat'
  var KAKAO_URL = '';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function el(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null) continue;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function emptyBox(msg, linkText, linkHref) {
    var d = el('div', { class: 'empty' }, msg);
    if (linkText) { d.appendChild(document.createTextNode(' ')); d.appendChild(el('a', { href: linkHref, target: '_blank', rel: 'noopener', text: linkText })); }
    return d;
  }
  function safeUrl(u, fallback) { return /^https?:\/\//i.test(u || '') ? u : fallback; }
  function firstUrl(s) { var m = String(s || '').match(/https?:\/\/[^\s]+/); return m ? m[0] : ''; }
  function textWithLinks(text) {
    var frag = document.createDocumentFragment();
    String(text || '').split(/(https?:\/\/[^\s]+)/).forEach(function (part) {
      if (/^https?:\/\//.test(part)) frag.appendChild(el('a', { href: part, target: '_blank', rel: 'noopener nofollow', text: part }));
      else if (part) frag.appendChild(document.createTextNode(part));
    });
    return frag;
  }
  function ymd(d) { var p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()); }
  function fetchJSON(url) {
    return fetch(url + (url.indexOf('?') < 0 ? '?_=' : '&_=') + Date.now()).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }

  /* ---------- 상단 메뉴 · 테마 ---------- */
  (function () {
    var nav = $('#nav'), btn = $('#menuBtn');
    function set(o) { nav.classList.toggle('open', o); btn.setAttribute('aria-expanded', String(o)); btn.setAttribute('aria-label', o ? '메뉴 닫기' : '메뉴 열기'); }
    btn.addEventListener('click', function (e) { e.stopPropagation(); set(!nav.classList.contains('open')); });
    $$('#menu a').forEach(function (a) { a.addEventListener('click', function () { set(false); }); });
    document.addEventListener('click', function (e) { if (nav.classList.contains('open') && !nav.contains(e.target)) set(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); btn.focus(); } });

    $('#themeBtn').addEventListener('click', function () {
      var r = document.documentElement;
      var cur = r.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      var next = cur === 'dark' ? 'light' : 'dark';
      r.setAttribute('data-theme', next);
      try { localStorage.setItem('ains_theme', next); } catch (e) { /* 저장 불가 환경은 무시 */ }
    });

    // 현재 위치 메뉴 표시 + 문의 영역에서는 하단 고정 버튼 숨김
    if ('IntersectionObserver' in window) {
      var links = {};
      $$('#menu a').forEach(function (a) { links[a.getAttribute('href').slice(1)] = a; });
      var spy = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          var a = links[e.target.id]; if (!a) return;
          if (e.isIntersecting) { $$('#menu a').forEach(function (x) { x.removeAttribute('aria-current'); }); a.setAttribute('aria-current', 'true'); }
        });
      }, { rootMargin: '-40% 0px -55% 0px' });
      Object.keys(links).forEach(function (id) { var s = document.getElementById(id); if (s) spy.observe(s); });
      var dock = $('#dock'), contact = $('#contact');
      if (dock && contact) new IntersectionObserver(function (es) { dock.classList.toggle('gone', es[0].isIntersecting); }, { threshold: 0.15 }).observe(contact);
      /* 디자인 전용: 첫 화면(히어로) 위에서는 헤더를 히어로와 같은 어두운 톤으로 이어 붙인다 */
      var navEl = $('#nav'), heroEl = $('.hero');
      if (navEl && heroEl) new IntersectionObserver(function (es) { navEl.classList.toggle('on-hero', es[0].isIntersecting); }, { rootMargin: '-68px 0px 0px 0px', threshold: 0 }).observe(heroEl);
    }
  })();

  /* ---------- 메인 배너 자동 슬라이드 & 움직이는 배경 ---------- */
  (function () {
    var bg = $('#heroBg'), dots = $('#heroDots'), prev = $('#heroPrev'), next = $('#heroNext');
    if (!bg) return;

    var DEFAULT_ITEMS = [
      { image: 'assets/banners/kkq2yasao6ypw6z102gd.jpg' },
      { image: 'assets/banners/gtnhvms2bttka4rouwzd.jpg' },
      { image: 'assets/banners/9g07g8u229f2t700mshh.jpg' }
    ];

    var timer = null, hovering = false, idx = 0;

    function setupSlider(items, interval) {
      if (timer) { clearInterval(timer); timer = null; }
      var count = items.length;
      if (count === 0) return;

      clear(bg);
      items.forEach(function (b, i) {
        var s = el('div', {
          class: 'sl' + (i === 0 ? ' on' : ''),
          style: "background-image:url('" + b.image + "')"
        });
        bg.appendChild(s);
      });
      var slides = $$('.sl', bg);

      function show(n) {
        idx = (n + count) % count;
        slides.forEach(function (s, i) { s.classList.toggle('on', i === idx); });
        if (dots) $$('button', dots).forEach(function (d, i) { d.classList.toggle('on', i === idx); });
      }

      function stop() { if (timer) { clearInterval(timer); timer = null; } }
      function start() {
        stop();
        if (count > 1 && !hovering) {
          timer = setInterval(function () { show(idx + 1); }, interval * 1000);
        }
      }

      if (count > 1) {
        if (dots) {
          dots.hidden = false;
          clear(dots);
          items.forEach(function (_, i) {
            var btn = el('button', { type: 'button', 'aria-label': (i + 1) + '번째 배너', class: i === 0 ? 'on' : '' });
            btn.addEventListener('click', function () { show(i); start(); });
            dots.appendChild(btn);
          });
        }
        if (prev) {
          prev.hidden = false;
          prev.onclick = function () { show(idx - 1); start(); };
        }
        if (next) {
          next.hidden = false;
          next.onclick = function () { show(idx + 1); start(); };
        }
        var hero = $('.hero');
        if (hero) {
          hero.onmouseenter = function () { hovering = true; stop(); };
          hero.onmouseleave = function () { hovering = false; start(); };
          var touchX = null;
          hero.ontouchstart = function (e) { touchX = e.touches[0].clientX; };
          hero.ontouchend = function (e) {
            if (touchX == null) return;
            var dx = e.changedTouches[0].clientX - touchX;
            if (Math.abs(dx) > 40) { show(idx + (dx < 0 ? 1 : -1)); start(); }
            touchX = null;
          };
        }
        start();
      }
    }

    // 1) 기본 배너로 즉시 시작 (지연 및 fetch 실패 방지)
    setupSlider(DEFAULT_ITEMS, 6);

    // 2) banners.json 비동기 fetch 시도 (서버 환경에서 최신 데이터가 있으면 반영)
    fetchJSON(BANNER_JSON).then(function (data) {
      var items = (Array.isArray(data.items) ? data.items : []).filter(function (b) { return b && b.image; });
      if (items.length > 0) {
        var interval = Math.min(20, Math.max(3, Number(data.interval) || 6));
        setupSlider(items, interval);
      }
    }).catch(function () {});
  })();

  /* ---------- 카카오톡 상담 버튼: KAKAO_URL이 있을 때만 보이기 ---------- */
  (function () {
    if (!/^https:\/\//i.test(KAKAO_URL)) return; // 주소가 없으면 숨김 상태 그대로(죽은 버튼 방지)
    $$('[data-kakao]').forEach(function (a) { a.setAttribute('href', KAKAO_URL); a.hidden = false; });
    $$('[data-kakao-wrap]').forEach(function (w) { w.hidden = false; });
    var dock = $('#dock'); if (dock) dock.classList.add('has-kakao');
  })();

  /* ---------- 복사 버튼 ---------- */
  $$('.copy[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var done = function (t) { b.textContent = t; setTimeout(function () { b.textContent = '복사'; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(b.dataset.copy).then(function () { done('복사됨'); }, function () { done('실패'); });
      else done('실패');
    });
  });

  /* ---------- 소개 이미지 공유 ---------- */
  (function () {
    var btn = $('#shareFlyer'), card = $('#share'), msg = $('#shareMsg');
    if (!btn || !card) return;
    var IMG = 'assets/ainsonic-flyer.jpg', SITE = 'https://www.ainsonic.com/';
    var TITLE = '아인소닉 | 음향·영상·CCTV·네트워크 통합 설계시공';
    var TEXT = '소리, 영상, 보안, 네트워크를 하나의 시스템으로 설계합니다. 견적·현장실사 010-3599-6733';
    var file = null;
    function say(t) { if (!msg) return; msg.textContent = t; clearTimeout(say.t); say.t = setTimeout(function () { msg.textContent = ''; }, 3000); }
    function save() { var a = document.createElement('a'); a.href = IMG; a.download = '아인소닉-소개.jpg'; document.body.appendChild(a); a.click(); a.remove(); say('소개 이미지를 저장했습니다.'); }
    // 공유 창은 클릭 직후에만 열 수 있어서, 카드가 보이면 이미지를 미리 받아 둔다
    function prefetch() {
      if (file || !window.fetch || !window.File) return;
      fetch(IMG).then(function (r) { return r.blob(); }).then(function (b) { file = new File([b], 'ainsonic.jpg', { type: 'image/jpeg' }); }).catch(function () {});
    }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { prefetch(); io.disconnect(); } }, { rootMargin: '400px' });
      io.observe(card);
    } else prefetch();
    btn.addEventListener('click', function () {
      if (!navigator.share) { save(); return; }
      var data = (file && navigator.canShare && navigator.canShare({ files: [file] }))
        ? { files: [file], title: TITLE, text: TEXT + ' ' + SITE }
        : { title: TITLE, text: TEXT, url: SITE };
      navigator.share(data).catch(function (e) { if (!e || e.name !== 'AbortError') save(); });
    });
    var copy = $('#copySite');
    if (copy) copy.addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(SITE).then(function () { say('홈페이지 주소를 복사했습니다.'); }, function () { say('복사하지 못했습니다. 주소: ' + SITE); });
      else say('주소: ' + SITE);
    });
  })();

  /* ---------- 공지사항 ---------- */
  (function () {
    var box = $('#noticeList');
    if (!box) return;

    var FALLBACK_NOTICES = [
      { date: '2026-10-19', title: '스마트 회의실 590 패키지 및 교회 세이프가드 서비스 개시', content: '8~12인 규모 스마트 화상회의실 590 패키지와 교회 방송실 무중단 운영을 위한 월 10만 원 세이프가드 정기 케어 서비스를 시작합니다. 선착순 10개 교회는 첫 달 무료입니다. 상세 견적 및 실사 신청은 상단 문의 양식을 이용해 주세요.', pinned: true },
      { date: '2026-09-27', title: '아인소닉 홈페이지를 새로 열었습니다', content: '음향·영상·CCTV·네트워크·통합제어 설계 시공 문의를 홈페이지에서 바로 남기실 수 있습니다. 급한 문의는 010-3599-6733으로 전화 주세요.', pinned: true },
      { date: '2026-09-27', title: '업계 소식 코너를 열었습니다', content: '프로오디오 업계 소식 큐레이션 서비스 PRO AUDIO WIRE(news.ainsonic.com)의 최신 소식을 홈페이지에서 바로 보실 수 있습니다. 주요 브랜드의 신제품, 펌웨어 업데이트, 행사 소식을 한글 요약으로 전해드립니다.', pinned: true },
      { date: '2026-09-27', title: '온라인 견적·현장실사 신청을 시작합니다', content: '홈페이지 하단 문의 양식으로 견적과 현장실사를 신청하실 수 있습니다. 공간 종류와 필요한 분야를 선택해 남겨주시면 확인 후 직접 연락드립니다.', pinned: false },
      { date: '2026-09-27', title: '시공 고객 정기 점검 안내 서비스', content: '아인소닉에서 시공하신 고객께는 시공 완료 후 6개월, 1년, 2년째에 점검 시기를 안내해 드립니다. 음향 장비 상태, CCTV 녹화 저장장치 상태 등을 확인해 오래 안정적으로 쓰실 수 있도록 돕겠습니다.', pinned: false }
    ];

    var heroBox = $('#heroNoticeList');
    function renderHero(items) {
      if (!heroBox) return;
      clear(heroBox);
      items.slice(0, 4).forEach(function (n) {
        var a = el('a', { class: 'hnc-item', href: '#board' },
          el('span', { class: 'hnc-badge', text: n.pinned ? '공지' : '안내' }),
          el('span', { class: 'hnc-text', text: String(n.title || '') }),
          el('span', { class: 'hnc-date', text: String(n.date || '').replace(/-/g, '.') })
        );
        heroBox.appendChild(a);
      });
    }

    function render(items) {
      clear(box);
      if (!items.length) { box.appendChild(emptyBox('등록된 공지사항이 없습니다.')); return; }
      items.forEach(function (n) {
        var title = el('span', { class: 't' });
        if (n.pinned) { title.appendChild(el('span', { class: 'pin', text: '공지' })); title.appendChild(document.createTextNode(' ')); }
        var noticeUrl = firstUrl(n.content);
        if (noticeUrl) title.appendChild(el('a', { href: noticeUrl, target: '_blank', rel: 'noopener nofollow', text: String(n.title || '') }));
        else title.appendChild(document.createTextNode(String(n.title || '')));
        var sum = el('summary', null, title, el('span', { class: 'd', text: String(n.date || '').replace(/-/g, '.') }));
        var d = el('details', null, sum);
        if (n.content) d.appendChild(el('div', { class: 'body' }, textWithLinks(n.content)));
        box.appendChild(d);
      });
      renderHero(items);
    }

    render(FALLBACK_NOTICES);

    fetchJSON(NOTICE_JSON).then(function (data) {
      var items = (Array.isArray(data) ? data : []).slice(0, 5);
      if (items.length) render(items);
    }).catch(function () {});
  })();

  /* ---------- 업계 소식(RSS) ---------- */
  (function () {
    var box = $('#newsList');
    if (!box) return;

    var FALLBACK_NEWS = [
      { cat: '행사', title: 'Sennheiser - Spectera', date: '2026.10.17', link: NEWS_HOME },
      { cat: '신제품', title: 'Extron - FOX3 302 Series', date: '2026.10.17', link: NEWS_HOME },
      { cat: '신제품', title: 'Roland - TD-07DMK2, TD-07KV2', date: '2026.10.17', link: NEWS_HOME },
      { cat: '신제품', title: 'Articulign - GridVista', date: '2026.10.16', link: NEWS_HOME },
      { cat: '신제품', title: 'IK Multimedia - ARC Studio+', date: '2026.10.16', link: NEWS_HOME }
    ];

    function renderNews(items) {
      clear(box);
      items.forEach(function (it) {
        var a = el('a', { class: 'row', href: safeUrl(it.link, NEWS_HOME), target: '_blank', rel: 'noopener' },
          el('span', { class: 't' }, (it.cat ? el('span', { class: 'pin', text: it.cat }) : null), it.cat ? ' ' : null, it.title),
          el('span', { class: 'd', text: it.date }));
        box.appendChild(a);
      });
    }

    renderNews(FALLBACK_NEWS);

    fetch(NEWS_RSS).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (txt) {
      var x = new DOMParser().parseFromString(txt, 'text/xml');
      var all = $$('item', x).slice(0, 5);
      if (!all.length) return;
      var parsed = [];
      all.forEach(function (it) {
        var g = function (t) { var n = it.querySelector(t); return n ? n.textContent.trim() : ''; };
        var cat = g('category'), title = g('title');
        if (cat && title.indexOf('[' + cat + ']') === 0) title = title.slice(cat.length + 2).trim();
        var d = new Date(g('pubDate'));
        parsed.push({ cat: cat, title: title, date: isNaN(d) ? '' : ymd(d), link: g('link') });
      });
      if (parsed.length) renderNews(parsed);
    }).catch(function () {});
  })();

  /* ---------- 주요 신제품 6선: news.ainsonic.com과 같은 날짜 시드 추첨 ---------- */
  (function () {
    var box = $('#newsTopList');
    function seeded(seed) {
      var h = 1779033703 ^ seed.length;
      for (var i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
      return function () { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    }
    function todayKST() { var d = new Date(Date.now() + 9 * 3600e3), p = function (n) { return String(n).padStart(2, '0'); }; return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()); }
    function pick(data) {
      var pool = data.filter(function (i) { return (i.category || '프로오디오') === '프로오디오'; }).slice(0, 40);
      if (pool.length <= 6) return pool;
      var rand = seeded('featured-' + todayKST());
      var rem = pool.map(function (item) { return { item: item, w: (item.imageUrl ? 2 : 0) + (item.isDomestic ? 4 : 0) + 1 }; });
      var out = [];
      for (var k = 0; k < 6 && rem.length; k++) {
        var total = rem.reduce(function (s, x) { return s + x.w; }, 0), r = rand() * total, idx = 0;
        for (; idx < rem.length - 1; idx++) { r -= rem[idx].w; if (r <= 0) break; }
        out.push(rem[idx].item); rem.splice(idx, 1);
      }
      return out;
    }
    fetchJSON(NEWS_JSON).then(function (data) {
      if (!Array.isArray(data) || !data.length) throw new Error('empty');
      clear(box);
      pick(data).forEach(function (n) {
        var brand = String(n.brand || n.company || ''), name = String(n.productName || brand);
        var th = el('div', { class: 'nb-th' });
        if (n.isDomestic) th.appendChild(el('span', { class: 'nb-flag', text: '🇰🇷 국내' }));
        var fb = function () { return el('span', { class: 'fb', text: brand }); };
        if (/^https:\/\//i.test(n.imageUrl || '')) {
          var img = el('img', { src: n.imageUrl, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
          img.addEventListener('error', function () { img.replaceWith(fb()); });
          th.appendChild(img);
        } else th.appendChild(fb());
        box.appendChild(el('a', { class: 'nb-card', href: safeUrl(n.link, NEWS_HOME), target: '_blank', rel: 'noopener' }, th,
          el('div', { class: 'nb-b' }, el('span', { class: 'c', text: String(n.type || '소식') }), el('h3', { text: name }), el('span', { class: 'b', text: brand }))));
      });
    }).catch(function () { clear(box); box.appendChild(emptyBox('업계 소식을 불러오지 못했습니다.', 'PRO AUDIO WIRE에서 보기', NEWS_HOME)); });
  })();

  /* ---------- 히어로 배너: 해상도 기준 통과분만 사용 ---------- */
  (function () {
    var bg = $('#heroBg'), dots = $('#heroDots'), prev = $('#heroPrev'), next = $('#heroNext'), hero = $('#top');
    function probe(src) {
      return new Promise(function (res) {
        var i = new Image();
        i.onload = function () { res(i.naturalWidth >= MIN_BANNER_WIDTH ? src : null); };
        i.onerror = function () { res(null); };
        i.src = src;
      });
    }
    fetchJSON(BANNER_JSON).then(function (data) {
      var interval = Math.min(20, Math.max(3, Number(data.interval) || 5));
      var imgs = (Array.isArray(data.items) ? data.items : []).map(function (b) { return b && b.image; }).filter(function (s) { return /^(\/|https:\/\/)/.test(s || ''); });
      return Promise.all(imgs.map(probe)).then(function (ok) { return { ok: ok.filter(Boolean), interval: interval }; });
    }).then(function (r) {
      if (!r.ok.length) return; // 기본 이미지를 그대로 둔다
      clear(bg);
      var slides = r.ok.map(function (src, i) {
        var s = el('div', { class: 'sl' + (i === 0 ? ' on' : '') });
        s.style.backgroundImage = 'url("' + encodeURI(src) + '")';
        bg.appendChild(s); return s;
      });
      if (slides.length < 2) return;
      var idx = 0, timer = null, held = false;
      var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      function show(n) {
        idx = (n + slides.length) % slides.length;
        slides.forEach(function (s, i) { s.classList.toggle('on', i === idx); });
        $$('button', dots).forEach(function (d, i) { d.classList.toggle('on', i === idx); d.setAttribute('aria-current', String(i === idx)); });
      }
      function stop() { if (timer) { clearInterval(timer); timer = null; } }
      function start() { stop(); if (!held && !reduce && !document.hidden) timer = setInterval(function () { show(idx + 1); }, r.interval * 1000); }
      clear(dots);
      slides.forEach(function (_, i) { var b = el('button', { type: 'button', 'aria-label': (i + 1) + '번째 배너' }); b.addEventListener('click', function () { show(i); start(); }); dots.appendChild(b); });
      dots.hidden = false; prev.hidden = false; next.hidden = false;
      prev.addEventListener('click', function () { show(idx - 1); start(); });
      next.addEventListener('click', function () { show(idx + 1); start(); });
      hero.addEventListener('mouseenter', function () { held = true; stop(); });
      hero.addEventListener('mouseleave', function () { held = false; start(); });
      hero.addEventListener('focusin', function () { held = true; stop(); });
      hero.addEventListener('focusout', function () { held = false; start(); });
      document.addEventListener('visibilitychange', function () { document.hidden ? stop() : start(); });
      var x0 = null;
      hero.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      hero.addEventListener('touchend', function (e) { if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) { show(idx + (dx < 0 ? 1 : -1)); start(); } x0 = null; }, { passive: true });
      show(0); start();
    }).catch(function () { /* 배너 설정을 못 읽으면 기본 이미지 유지 */ });
  })();

  /* ---------- 고객사 ---------- */
  (function () {
    var box = $('#clientGroups'); if (!box) return;
    fetchJSON(CLIENTS_JSON).then(function (data) {
      var groups = (Array.isArray(data) ? data : []).filter(function (g) {
        return g && g.group && ((Array.isArray(g.items) && g.items.length) || (Array.isArray(g.names) && g.names.length));
      });
      clear(box);
      if (!groups.length) { box.appendChild(emptyBox('고객사 정보를 준비 중입니다.')); return; }
      groups.forEach(function (g) {
        var ul = el('ul');
        var items = Array.isArray(g.items) ? g.items : g.names.map(function (n) { return { name: n }; });
        items.forEach(function (it) {
          var li = el('li', null, el('b', { text: String(it.name || '') }));
          if (it.work) li.appendChild(el('span', { class: 'client-work', text: String(it.work) }));
          if (it.year) li.appendChild(el('span', { class: 'client-year', text: String(it.year) }));
          ul.appendChild(li);
        });
        box.appendChild(el('div', { class: 'client-group' },
          el('h3', { text: String(g.group) + ' ' + items.length + '곳' }), ul));
      });
    }).catch(function () { clear(box); box.appendChild(emptyBox('고객사를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.')); });
  })();
  /* ---------- 협력사 ---------- */
  (function () {
    var box = $('#partnerGrid'); if (!box) return;
    fetchJSON(PARTNERS_JSON).then(function (data) {
      var list = (Array.isArray(data) ? data : []).filter(function (x) { return x && x.name; });
      clear(box);
      if (!list.length) { box.appendChild(emptyBox('협력사 정보를 준비 중입니다.')); return; }
      list.forEach(function (x) {
        var card = el('article', { class: 'partner-card' },
          el('p', { class: 'partner-role', text: String(x.role || '협력사') }),
          el('h3', { text: String(x.name) }),
          el('p', { class: 'partner-field', text: String(x.field || '') }),
          el('p', { class: 'partner-brands', text: String(x.brands || '') }));
        var url = safeUrl(x.url, '');
        if (url) card.appendChild(el('a', { class: 'partner-link', href: url, target: '_blank', rel: 'noopener noreferrer', text: '공식 홈페이지 →' }));
        box.appendChild(card);
      });
    }).catch(function () { clear(box); box.appendChild(emptyBox('협력사를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.')); });
  })();
  /* ---------- 유입 출처(UTM) ---------- */
  // 링크 꼬리표(?utm_source=...)를 sessionStorage에 남겨 폼 제출 때 함께 보낸다.
  // 꼬리표가 없으면 들어온 경로(referrer) 종류만 보고 source를 정한다. 주소 전체는 저장하지 않는다.
  function utmCapture() {
    var KEY = 'ains_utm';
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    var q = {};
    try { new URLSearchParams(location.search).forEach(function (v, k) { q[k] = v; }); } catch (e) { q = {}; }
    var out = saved && typeof saved === 'object' ? saved : {};
    ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) { if (q[k]) out[k] = String(q[k]).slice(0, 80); });
    if (!out.utm_source) {
      var host = '';
      try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { host = ''; }
      if (/blog\.naver\.com|naver\.me/.test(host)) out.utm_source = 'blog';
      else if (/instagram\.com|facebook\.com|threads\.net|x\.com|twitter\.com/.test(host)) out.utm_source = 'sns4';
      else if (/youtube\.com|youtu\.be/.test(host)) out.utm_source = 'shorts';
      else if (/(^|\.)ainsonic\.com$/.test(host)) out.utm_source = host.indexOf('bid.') === 0 ? 'bid' : host.indexOf('news.') === 0 ? 'news' : 'direct';
      else out.utm_source = 'direct';
    }
    if (!out.utm_medium) out.utm_medium = 'inquiry';
    try { sessionStorage.setItem(KEY, JSON.stringify(out)); } catch (e) { /* 저장 불가 환경은 무시 */ }
    return out;
  }
  var UTM = utmCapture();

  /* ---------- 문의 폼 ---------- */
  (function () {
    var form = $('#inq'); if (!form) return;
    var endpoint = form.getAttribute('data-endpoint') || '';
    var msg = $('#msg'), btn = $('#send'), sending = false;

    function phoneFmt(v) {
      var d = v.replace(/\D/g, '');
      if (d.length === 11) return d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3');
      if (d.length === 10) return d.replace(/(\d{2,3})(\d{3,4})(\d{4})/, '$1-$2-$3');
      return v.trim();
    }
    function setErr(id, text, input) {
      var p = $('#' + id); if (!p) return;
      p.hidden = !text; p.textContent = text || '';
      if (input) { if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
      var wrap = p.closest('.fld'); if (wrap) wrap.classList.toggle('bad', !!text);
    }
    function validate(d) {
      var first = null, bad = function (el0) { if (!first) first = el0; };
      setErr('e-org', d.org ? '' : '기관·상호명을 입력해 주세요.', $('#org')); if (!d.org) bad($('#org'));
      var digits = d.phone.replace(/\D/g, '');
      var phoneOk = digits.length >= 9 && digits.length <= 11;
      setErr('e-phone', phoneOk ? '' : '연락처를 확인해 주세요. 숫자 9~11자리입니다.', $('#phone')); if (!phoneOk) bad($('#phone'));
      setErr('e-space', d.space ? '' : '공간 종류를 골라 주세요.', $('#space')); if (!d.space) bad($('#space'));
      setErr('e-types', d.types.length ? '' : '필요한 것을 하나 이상 골라 주세요.'); if (!d.types.length) bad($('#types input'));
      setErr('e-agree', $('#agree').checked ? '' : '개인정보 수집에 동의해 주세요.'); if (!$('#agree').checked) bad($('#agree'));
      return first;
    }
    function onEdit(e) { var t = e.target; if (t.id === 'org') setErr('e-org', '', t); if (t.id === 'phone') setErr('e-phone', '', t); if (t.id === 'space' && t.value) setErr('e-space', '', t); if (t.name === 'types') setErr('e-types', ''); if (t.id === 'agree') setErr('e-agree', ''); }
    form.addEventListener('input', onEdit);
    form.addEventListener('change', onEdit);

    // 서버 응답 판정 (예전 접수 스크립트와도 호환)
    //  - JSON에 ok/result/status가 있으면 그 값으로 판단
    //  - JSON이 아닌 응답(예전 스크립트)은 정상(2xx)이면 접수된 것으로 본다. 단, Apps Script 오류 화면은 실패.
    function receiptOk(res) {
      var j = null;
      try { j = JSON.parse(res.text); } catch (e) { j = null; }
      if (j && typeof j === 'object') {
        if ('ok' in j) return j.ok === true;
        if ('result' in j) return /^(success|ok)$/i.test(String(j.result));
        if ('status' in j) return /^(success|ok)$/i.test(String(j.status));
        return res.ok;
      }
      if (!res.ok) return false;
      return !/<title>\s*(Error|오류)|Script function not found|TypeError:|ReferenceError:/i.test(res.text || '');
    }
    // 실패: 입력 내용은 그대로 두고, 전화·이메일 안내와 함께 메일로 바로 보낼 수 있는 링크를 보여준다.
    function fail(d) {
      clear(msg); msg.className = 'msg err';
      var body = ['기관·상호명: ' + d.org, '담당자: ' + d.contact_name, '연락처: ' + d.phone, '이메일: ' + d.email,
        '공간 종류: ' + d.space, '현장 지역: ' + d.region, '필요한 것: ' + d.types, '', d.message].join('\n');
      var mail = 'mailto:ainsonicav@gmail.com?subject=' + encodeURIComponent('[아인소닉 문의] ' + d.org + ' / ' + d.space) + '&body=' + encodeURIComponent(body);
      msg.appendChild(document.createTextNode('문의가 접수되지 않았습니다. 입력하신 내용은 그대로 있으니 잠시 후 다시 보내 주시거나, '));
      msg.appendChild(el('a', { href: 'tel:01035996733', text: '010-3599-6733' }));
      msg.appendChild(document.createTextNode('으로 전화 또는 '));
      msg.appendChild(el('a', { href: mail, text: 'ainsonicav@gmail.com' }));
      msg.appendChild(document.createTextNode('으로 메일 주세요.'));
    }
    function done(phone, silent) {
      if (!silent && window.ainTrack) window.ainTrack('generate_lead', { method: 'form' });
      clear(form);
      form.appendChild(el('div', { class: 'done', role: 'status' }, el('b', { text: '문의가 접수되었습니다.' }), '확인 후 ' + phone + '로 직접 연락드리겠습니다. 급한 일은 010-3599-6733으로 전화 주세요.'));
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending) return;
      msg.className = 'msg err'; msg.textContent = '';
      var types = $$('input[name=types]:checked', form).map(function (i) { return i.value; });
      var data = {
        org: $('#org').value.trim(), contact_name: $('#cname').value.trim(), phone: phoneFmt($('#phone').value), email: $('#email').value.trim(),
        space: $('#space').value, region: $('#region').value.trim(), types: types.join(','), message: '[유입] ' + UTM.utm_source + '/' + UTM.utm_medium + (UTM.utm_campaign ? '/' + UTM.utm_campaign : '') + '\n' + $('#message').value.trim(),
        website: $('#website').value, utm_source: UTM.utm_source, utm_medium: UTM.utm_medium, utm_campaign: UTM.utm_campaign || '', submitted_at: new Date().toISOString()
      };
      var firstBad = validate({ org: data.org, phone: data.phone, space: data.space, types: types });
      if (firstBad) { firstBad.focus(); return; }
      if (data.website) { done(data.phone, 1); return; } // 스팸 봇: 보낸 척만 한다
      if (!endpoint) { msg.textContent = '지금은 온라인 접수를 준비 중입니다. 010-3599-6733으로 전화 주시거나 ainsonicav@gmail.com으로 메일 주세요.'; return; }
      sending = true; btn.disabled = true; btn.textContent = '보내는 중…';
      var ctl = ('AbortController' in window) ? new AbortController() : null;
      var t = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
      // 응답을 읽을 수 있게 보낸다(no-cors 미사용). text/plain 본문이라 사전 요청(preflight) 없이 Apps Script로 바로 간다.
      fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data), redirect: 'follow', signal: ctl ? ctl.signal : undefined })
        .then(function (r) { return r.text().then(function (txt) { return { ok: r.ok, text: txt }; }); })
        .then(function (res) {
          if (receiptOk(res)) done(data.phone);
          else fail(data);
        })
        .catch(function () { fail(data); })
        .then(function () { clearTimeout(t); sending = false; if (btn.isConnected) { btn.disabled = false; btn.textContent = '문의 보내기'; } });
    });
  })();

  /* ---------- 비대면 음향 컨설팅·B2B 교육 6항목 신청 폼 (2026-12-28 프리뷰) ---------- */
  (function () {
    var form = $('#remoteForm'); if (!form) return;
    var endpoint = form.getAttribute('data-endpoint') || '';
    var msg = $('#r-msg'), btn = $('#r-send'), sending = false;

    function phoneFmt(v) {
      var d = v.replace(/\D/g, '');
      if (d.length === 11) return d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3');
      if (d.length === 10) return d.replace(/(\d{2,3})(\d{3,4})(\d{4})/, '$1-$2-$3');
      return v.trim();
    }
    function setErr(id, text, input) {
      var p = $('#' + id); if (!p) return;
      p.hidden = !text; p.textContent = text || '';
      if (input) { if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
      var wrap = p.closest('.fld'); if (wrap) wrap.classList.toggle('bad', !!text);
    }
    function validate(d) {
      var first = null, bad = function (n) { if (!first) first = n; };
      setErr('e-r-service', d.service ? '' : '희망 서비스를 골라 주세요.', $('#r-service')); if (!d.service) bad($('#r-service'));
      setErr('e-r-name', d.contact_name ? '' : '담당자 성함을 입력해 주세요.', $('#r-name')); if (!d.contact_name) bad($('#r-name'));
      var digits = d.phone.replace(/\D/g, '');
      var phoneOk = digits.length >= 9 && digits.length <= 11;
      setErr('e-r-phone', phoneOk ? '' : '연락처를 확인해 주세요. 숫자 9~11자리입니다.', $('#r-phone')); if (!phoneOk) bad($('#r-phone'));
      setErr('e-r-agree', $('#r-agree').checked ? '' : '개인정보 수집에 동의해 주세요.'); if (!$('#r-agree').checked) bad($('#r-agree'));
      return first;
    }
    function onEdit(e) {
      var t = e.target;
      if (t.id === 'r-service' && t.value) setErr('e-r-service', '', t);
      if (t.id === 'r-name') setErr('e-r-name', '', t);
      if (t.id === 'r-phone') setErr('e-r-phone', '', t);
      if (t.id === 'r-agree') setErr('e-r-agree', '');
    }
    form.addEventListener('input', onEdit);
    form.addEventListener('change', onEdit);

    // 신청 카드의 버튼(data-remote-service)을 누르면 희망 서비스를 미리 골라 둔다.
    $$('a[data-remote-service]').forEach(function (a) {
      a.addEventListener('click', function () {
        var sel = $('#r-service'); if (sel) sel.value = a.getAttribute('data-remote-service');
      });
    });

    // 서버 응답 판정 (기존 문의 폼과 같은 기준)
    function receiptOk(res) {
      var j = null;
      try { j = JSON.parse(res.text); } catch (e) { j = null; }
      if (j && typeof j === 'object') {
        if ('ok' in j) return j.ok === true;
        if ('result' in j) return /^(success|ok)$/i.test(String(j.result));
        if ('status' in j) return /^(success|ok)$/i.test(String(j.status));
        return res.ok;
      }
      if (!res.ok) return false;
      return !/<title>\s*(Error|오류)|Script function not found|TypeError:|ReferenceError:/i.test(res.text || '');
    }
    function fail(d) {
      clear(msg); msg.className = 'msg err';
      var body = ['[비대면 컨설팅·B2B 교육 신청]', '희망 서비스: ' + d.service, '공간 유형 및 규모: ' + d.space_size,
        '주요 고민 또는 목적: ' + d.concern, '보유 장비: ' + d.gear, '희망 일정: ' + d.schedule,
        '담당자: ' + d.contact_name, '연락처: ' + d.phone].join('\n');
      var mail = 'mailto:ainsonicav@gmail.com?subject=' + encodeURIComponent('[아인소닉 비대면 신청] ' + d.service + ' / ' + d.contact_name) + '&body=' + encodeURIComponent(body);
      msg.appendChild(document.createTextNode('신청이 접수되지 않았습니다. 입력하신 내용은 그대로 있으니 잠시 후 다시 보내 주시거나, '));
      msg.appendChild(el('a', { href: 'tel:01035996733', text: '010-3599-6733' }));
      msg.appendChild(document.createTextNode('으로 전화 또는 '));
      msg.appendChild(el('a', { href: mail, text: 'ainsonicav@gmail.com' }));
      msg.appendChild(document.createTextNode('으로 메일 주세요.'));
    }
    function done(phone, silent) {
      if (!silent && window.ainTrack) window.ainTrack('generate_lead', { method: 'form', form_type: 'remote' });
      clear(form);
      form.appendChild(el('div', { class: 'done', role: 'status' }, el('b', { text: '신청이 접수되었습니다.' }), '확인 후 ' + phone + '로 직접 연락드리겠습니다. 급한 일은 010-3599-6733으로 전화 주세요.'));
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending) return;
      msg.className = 'msg err'; msg.textContent = '';
      var data = {
        form_type: ($('input[name=form_type]', form) || {}).value || 'remote',
        service: $('#r-service').value, space_size: $('#r-space').value.trim(), concern: $('#r-concern').value.trim(),
        gear: $('#r-gear').value.trim(), schedule: $('#r-schedule').value.trim(),
        contact_name: $('#r-name').value.trim(), phone: phoneFmt($('#r-phone').value),
        website: $('#r-website').value, utm_source: UTM.utm_source, utm_medium: UTM.utm_medium, utm_campaign: UTM.utm_campaign || '', submitted_at: new Date().toISOString()
      };
      var firstBad = validate({ service: data.service, contact_name: data.contact_name, phone: data.phone });
      if (firstBad) { firstBad.focus(); return; }
      if (data.website) { done(data.phone, 1); return; } // 스팸 봇: 보낸 척만 한다
      if (!endpoint) { msg.textContent = '지금은 온라인 접수를 준비 중입니다. 010-3599-6733으로 전화 주시거나 ainsonicav@gmail.com으로 메일 주세요.'; return; }
      data.message = ['[비대면 컨설팅·B2B 교육 신청]', '[유입] ' + UTM.utm_source + '/' + UTM.utm_medium + (UTM.utm_campaign ? '/' + UTM.utm_campaign : ''), '희망 서비스: ' + data.service, '공간 유형 및 규모: ' + data.space_size,
        '주요 고민 또는 목적: ' + data.concern, '보유 장비: ' + data.gear, '희망 일정: ' + data.schedule,
        '담당자: ' + data.contact_name, '연락처: ' + data.phone].join('\n');
      sending = true; btn.disabled = true; btn.textContent = '보내는 중…';
      var ctl = ('AbortController' in window) ? new AbortController() : null;
      var t = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
      fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data), redirect: 'follow', signal: ctl ? ctl.signal : undefined })
        .then(function (r) { return r.text().then(function (txt) { return { ok: r.ok, text: txt }; }); })
        .then(function (res) {
          if (receiptOk(res)) done(data.phone);
          else fail(data);
        })
        .catch(function () { fail(data); })
        .then(function () { clearTimeout(t); sending = false; if (btn.isConnected) { btn.disabled = false; btn.textContent = '신청 보내기'; } });
    });
  })();

  /* 2대 킬러 섹션 빠른 문의 폼 스마트 연동 */
  (function () {
    $$('a[href="#contact"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var hostSec = btn.closest('section');
        if (!hostSec) return;
        var spaceSelect = $('#space');
        var msgArea = $('#message');
        if (hostSec.id === 'meeting-590' && spaceSelect) {
          spaceSelect.value = '사무실·회의실';
          $$('input[name=types]').forEach(function (chk) {
            if (['음향', '영상', '회의실'].indexOf(chk.value) >= 0) chk.checked = true;
          });
          if (msgArea && !msgArea.value) {
            msgArea.value = '[스마트 화상회의실 590 패키지] 1일 턴키 시공 견적 문의합니다.';
          }
        } else if (hostSec.id === 'church-safeguard' && spaceSelect) {
          spaceSelect.value = '교회·종교시설';
          $$('input[name=types]').forEach(function (chk) {
            if (['음향', '영상'].indexOf(chk.value) >= 0) chk.checked = true;
          });
          if (msgArea && !msgArea.value) {
            msgArea.value = '[교회 방송실 1회 무료 건강검진] 현장 무료 점검 신청합니다.';
          }
        }
      });
    });
  })();
})();
