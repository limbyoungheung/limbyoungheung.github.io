/* ============================================================
 *  포포몽 · 원소 슬라임 디펜스 — 하단 광고 자리 컨트롤러 (ads.js)
 * ------------------------------------------------------------
 *  · 기본값은 "꺼짐": 외부 스크립트를 불러오지 않습니다 (광고 요청 0건).
 *  · 켜는 방법
 *      1) 주소 끝에 ?ads=1        → 실제 광고(slot ID가 있을 때) / 없으면 플레이스홀더
 *         주소 끝에 ?ads=preview  → 플레이스홀더만 표시 (외부 요청 없음)
 *         주소 끝에 ?ads=0        → 강제 끄기
 *      2) 이 파일의 CONFIG.enabled = true  (상시 노출)
 *      3) CONFIG.slot 에 AdSense "디스플레이 광고" 단위 ID(숫자)를 넣으면 실제 광고가 뜹니다.
 *         (AdSense → 광고 → 광고 단위별 → 디스플레이 광고 → 새 광고 단위에서 생성)
 *  · 노출 정책: titleOnly=true 이면 시작(타이틀) 화면에서만 하단 56px 배너를 띄우고,
 *    게임을 시작하면 자리를 완전히 접습니다 → 조작부 가림·오터치 없음.
 *  · 광고 자리가 보이는 동안에는 게임 영역이 그만큼 줄어들어 겹치지 않습니다 (pwa.css).
 * ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    enabled: false,                        // true 로 바꾸면 배포 후 상시 노출
    client: 'ca-pub-8891008381559704',     // 비에이치 애드센스 게시자 ID (limbyoungheung.github.io와 동일)
    slot: '',                              // AdSense 디스플레이 광고 단위 ID (숫자 문자열). 비어 있으면 플레이스홀더만
    titleOnly: true,                       // true: 시작(타이틀) 화면에서만 / false: 게임 중에도 고정 하단
    height: 56                             // 배너 높이(px)
  };

  var slotEl = document.getElementById('adSlot');
  var docEl = document.documentElement;

  function off() {
    if (slotEl) slotEl.hidden = true;
    docEl.classList.remove('ads-live');
  }

  // ── 1. 켤지 말지 결정 (URL 파라미터 > CONFIG) ──
  var p = '';
  try { p = (new URLSearchParams(location.search).get('ads') || '').toLowerCase(); } catch (e) { p = ''; }
  var mode = 'off';
  if (p === '0' || p === 'off' || p === 'false') mode = 'off';
  else if (p === 'preview' || p === 'test') mode = 'preview';
  else if (p === '1' || p === 'on' || p === 'true') mode = CONFIG.slot ? 'live' : 'preview';
  else if (CONFIG.enabled) mode = CONFIG.slot ? 'live' : 'preview';

  if (mode === 'off' || !slotEl) { off(); return; }

  try { docEl.style.setProperty('--ad-h', CONFIG.height + 'px'); } catch (e) {}

  var game = (document.body && document.body.getAttribute('data-game')) || '';

  function titleVisible() {
    if (!CONFIG.titleOnly) return true;
    if (game === 'popomong') {
      var s = document.getElementById('startScreen');
      return !!s && !s.hidden;
    }
    if (game === 'elemental-slime') {
      var t = document.getElementById('titleScreen');
      return !!t && t.classList.contains('show');
    }
    return true;
  }

  var filled = false;
  function fill() {
    if (filled) return;
    filled = true;
    if (mode === 'live') {
      // 실제 AdSense 광고 요청 (adsbygoogle 로더 + ins)
      var sc = document.createElement('script');
      sc.async = true;
      sc.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(CONFIG.client);
      sc.crossOrigin = 'anonymous';
      document.head.appendChild(sc);
      var ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.setAttribute('data-ad-client', CONFIG.client);
      ins.setAttribute('data-ad-slot', CONFIG.slot);
      ins.setAttribute('data-ad-format', 'auto');
      ins.setAttribute('data-full-width-responsive', 'true');
      slotEl.appendChild(ins);
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } else {
      // 플레이스홀더 (외부 요청 없음)
      var ph = document.createElement('div');
      ph.className = 'ad-ph';
      ph.innerHTML = '<b>AD</b><span>광고 자리 · AdSense 슬롯 연결 준비됨</span>';
      slotEl.appendChild(ph);
    }
  }

  function sync() {
    if (titleVisible()) {
      fill();
      slotEl.hidden = false;
      docEl.classList.add('ads-live');
    } else {
      slotEl.hidden = true;
      docEl.classList.remove('ads-live');
    }
  }

  sync();

  // ── 2. 시작/타이틀 화면 전환 감시 ──
  if ('MutationObserver' in window) {
    var mo = new MutationObserver(sync);
    ['startScreen', 'titleScreen'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
    });
  }
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', sync);

  // 검증용 훅
  window.__GAME_ADS = {
    mode: mode,
    config: CONFIG,
    isTitleVisible: titleVisible
  };
})();
