/*!
 * bh-cloud.js — BH 게임즈 클라우드 세이브 UI 브리지 (v1.0.0, 2026-12-30)
 *
 *  포포몽(popomong) · 원소 슬라임 디펜스(elemental-slime) 공용.
 *  - bh-auth.js(공용 인증 모듈) 위에서 '타이틀 화면 구석의 ☁ 칩 → 바텀시트' UI와
 *    저장/불러오기/자동 저장을 담당한다.
 *  - 기존 localStorage 저장(platypusQuestSave_v1 / pd.*)은 그대로 두고, 그 스냅샷을 통째로
 *    클라우드(game_saves.save_data)에 넣는다. localStorage 키 이름·구조는 바꾸지 않는다.
 *  - 웹(GitHub Pages·localhost 검증)에서만 동작한다. Pickle 미니앱(pickle: 등)·file://·
 *    Capacitor 앱 래퍼에서는 아무 것도 만들지 않는다(버튼 0 · 요청 0 · 오류 0).
 *  - 오프라인이거나 서버에 닿지 않으면 칩을 숨기고 게임은 기존처럼 로컬 저장만 사용한다.
 *    모든 실패는 조용히 처리하며 게임 진행을 절대 막지 않는다.
 *
 *  붙이는 법 (index.html):
 *    <link rel="stylesheet" href="bh-cloud.css">
 *    <script src="bh-auth.js" defer></script>
 *    <script src="bh-cloud.js" data-game="popomong" defer></script>
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') { return; }

  var VERSION = '1.0.0';
  var SAVE_VERSION = '1';
  var AUTOSAVE_DEBOUNCE_MS = 6000;    // 로컬 저장 후 클라우드로 올리기까지 조용히 기다리는 시간
  var AUTOSAVE_MIN_GAP_MS = 20000;    // 자동 저장 최소 간격
  var AUTOSAVE_MAX_WAIT_MS = 25000;   // 저장이 계속 이어져도 이 시간이 지나면 한 번은 올린다
  var NEWER_TOLERANCE_MS = 2000;      // '다른 기기의 최신 기록' 판정 여유

  // ---------- 게임 판별 ----------
  function detectGame() {
    var cs = document.currentScript;
    var g = cs && cs.dataset ? cs.dataset.game : null;
    if (g === 'popomong' || g === 'elemental-slime') { return g; }
    if (document.getElementById('titleScreen')) { return 'elemental-slime'; }
    if (document.getElementById('startScreen')) { return 'popomong'; }
    return null;
  }
  var GAME = detectGame();
  if (!GAME) { return; }

  var root = document.documentElement;
  var API = { version: VERSION, gameId: GAME, active: false, reason: 'boot', cloud: null };
  window.BHCloud = API;

  // ---------- 실행 환경 판정: 웹에서만 켠다 ----------
  function isWebOrigin() {
    try {
      if (window.Capacitor) { return false; }                    // 앱(Capacitor) 래퍼: 오프라인 로컬 저장만
      var p = location.protocol;
      if (p !== 'http:' && p !== 'https:') { return false; }     // Pickle 미니앱(pickle:) · file:// 등
      var h = String(location.hostname || '').toLowerCase();
      return h === 'limbyoungheung.github.io' || h === 'localhost' || h === '127.0.0.1';
    } catch (e) { return false; }
  }
  if (!isWebOrigin()) { API.reason = 'offline-environment'; return; }
  if (typeof window.BhAuth === 'undefined' || typeof window.BhAuth.create !== 'function') { API.reason = 'no-bh-auth'; return; }

  // ---------- 저장 어댑터 (게임별) ----------
  var POPO_KEY = 'platypusQuestSave_v1';
  var SLIME_META = 'bhgames:meta:elemental-slime:touched';

  var origSet = null;
  var hooked = false;
  var applying = false;

  function rawSet(k, v) { try { origSet.call(localStorage, k, String(v)); } catch (e) {} }
  function rawGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  var ADAPTERS = {
    popomong: {
      privacy: 'privacy.html',
      matches: function (k) { return k === POPO_KEY; },
      snapshot: function () {
        var raw = rawGet(POPO_KEY);
        if (!raw) { return null; }
        try {
          var d = JSON.parse(raw);
          return (d && typeof d === 'object' && Array.isArray(d.party) && d.party.length) ? d : null;
        } catch (e) { return null; }
      },
      apply: function (data) {
        if (!data || typeof data !== 'object' || !Array.isArray(data.party) || !data.party.length) { return false; }
        rawSet(POPO_KEY, JSON.stringify(data));
        return true;
      },
      localAt: function () {
        var d = this.snapshot();
        return (d && typeof d.savedAt === 'number' && isFinite(d.savedAt)) ? d.savedAt : 0;
      },
      markLocal: function () { /* savedAt 이 세이브 안에 이미 있다 */ },
      summary: function (data) {
        try {
          var p = data && data.party && data.party[0];
          return p ? ('Lv.' + p.level + (p.name ? ' ' + p.name : '')) : '';
        } catch (e) { return ''; }
      }
    },
    'elemental-slime': {
      privacy: 'privacy.html',
      matches: function (k) { return typeof k === 'string' && k.indexOf('pd.') === 0; },
      snapshot: function () {
        try {
          var keys = {}, n = 0;
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf('pd.') === 0) { keys[k] = localStorage.getItem(k); n++; }
          }
          return n ? { keys: keys } : null;
        } catch (e) { return null; }
      },
      apply: function (data) {
        if (!data || typeof data !== 'object' || !data.keys || typeof data.keys !== 'object') { return false; }
        try {
          var del = [];
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf('pd.') === 0) { del.push(k); }
          }
          for (var j = 0; j < del.length; j++) { try { localStorage.removeItem(del[j]); } catch (e) {} }
          Object.keys(data.keys).forEach(function (kk) {
            if (kk.indexOf('pd.') === 0 && typeof data.keys[kk] === 'string') { rawSet(kk, data.keys[kk]); }
          });
          return true;
        } catch (e) { return false; }
      },
      localAt: function () {
        var v = parseInt(rawGet(SLIME_META) || '0', 10);
        return isFinite(v) && v > 0 ? v : 0;
      },
      markLocal: function (t) { rawSet(SLIME_META, String(Math.floor(Number(t) || 0))); },
      summary: function (data) {
        try {
          var g = data && data.keys ? data.keys['pd.gravel'] : null;
          return g != null ? ('마나석 ' + g) : '';
        } catch (e) { return ''; }
      }
    }
  };
  var SAVE = ADAPTERS[GAME];

  // ---------- 상태 ----------
  var cloud = null;
  var st = { cloudReady: null, signedIn: false, user: null };
  var sessionActive = false;                 // init 성공(서버 도달) → UI 허용
  var cloudInfo = { loading: false, loaded: false, exists: false, savedAt: 0, updatedAt: 0, data: null, error: null };
  var cloudNewer = false;
  var pendingSave = false;
  var pendingSince = 0;
  var saveTimer = null;
  var lastCloudAt = 0;
  var saving = false;
  var view = 'home';                         // home | confirm-load | confirm-delete
  var msg = null;                            // { kind, text }
  var loginError = null;
  var firstLogin = false;                    // 방금 로그인 직후 첫 화면 강조
  var flash = null;
  var flashTimer = null;

  var pillEl = null, pillTxt = null, pillDot = null;
  var sheetEl = null, bodyEl = null, panelEl = null;

  // ---------- 아이콘 ----------
  var ICON_CLOUD = '<svg class="bhc-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.3a4.3 4.3 0 0 0 .5-8.57A6.2 6.2 0 0 0 6.2 9.6 4.55 4.55 0 0 0 7 18.5z"/></svg>';
  var ICON_DOWN = '<svg class="bhc-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/></svg>';
  var ICON_GOOGLE = '<svg class="bhc-ic" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  var ICON_KAKAO = '<svg class="bhc-ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="#191600" d="M12 3.2c-5.2 0-9.4 3.3-9.4 7.4 0 2.6 1.7 4.9 4.3 6.2l-1 3.7c-.1.4.3.7.6.4l4.2-2.8c.4.1.9.1 1.3.1 5.2 0 9.4-3.3 9.4-7.5S17.2 3.2 12 3.2z"/></svg>';

  // ---------- 작은 유틸 ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtWhen(ms) {
    if (!ms) { return '—'; }
    var d = new Date(ms);
    if (isNaN(d.getTime())) { return '—'; }
    var now = new Date();
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) { return '오늘 ' + hm; }
    var y = new Date(now.getTime() - 86400000);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) { return '어제 ' + hm; }
    if (d.getFullYear() === now.getFullYear()) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm; }
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm;
  }
  function truncName(s, max) {
    s = String(s || '');
    return s.length > max ? s.slice(0, max) + '…' : s;
  }
  function friendlyAuthError(code) {
    var s = String(code || '');
    if (/access_denied/i.test(s)) { return '로그인을 취소했어요. 다시 시도하려면 아래 버튼을 눌러 주세요.'; }
    if (s === 'missing_code_verifier') { return '로그인을 시작한 창과 다른 창에서 돌아왔어요. 이 화면에서 다시 시도해 주세요.'; }
    if (/network|offline/i.test(s)) { return '네트워크 연결 문제로 로그인을 마치지 못했어요. 연결을 확인하고 다시 시도해 주세요.'; }
    if (/expired|flow_state|code/i.test(s)) { return '로그인 요청이 만료됐어요. 다시 시도해 주세요.'; }
    return '로그인하지 못했어요 (' + s.slice(0, 60) + ')';
  }
  function curSessionRaw() {
    var raw = rawGet('bhgames:' + GAME + ':session');
    if (!raw) { return null; }
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function providerOf() {
    var s = curSessionRaw();
    var p = s && s.user && s.user.app_metadata ? s.user.app_metadata.provider : null;
    return (p === 'kakao' || p === 'google') ? p : '';
  }
  function displayName() {
    var u = st.user || {};
    if (u.nickname) { return String(u.nickname); }
    if (u.email) { return String(u.email).split('@')[0]; }
    return '내 기록';
  }

  // ---------- localStorage 쓰기 훅 (게임 코드는 그대로) ----------
  function installHook() {
    if (hooked || !window.Storage || !Storage.prototype) { return; }
    origSet = Storage.prototype.setItem;
    var wrapped = function (k, v) {
      var r = origSet.apply(this, arguments);
      try {
        if (!applying && this === window.localStorage && SAVE.matches(String(k))) {
          if (GAME === 'elemental-slime') { SAVE.markLocal(Date.now()); }
          onLocalSaveWrite();
        }
      } catch (e) {}
      return r;
    };
    Storage.prototype.setItem = wrapped;
    hooked = true;
  }
  function onLocalSaveWrite() {
    if (!sessionActive || !st.signedIn) { return; }
    if (!pendingSave) { pendingSince = Date.now(); }
    pendingSave = true;
    scheduleSave();
  }

  // ---------- 클라우드 저장 ----------
  function buildPayload() {
    var snap = SAVE.snapshot();
    if (!snap) { return null; }
    var savedAt = 0;
    if (GAME === 'popomong') { savedAt = (typeof snap.savedAt === 'number' && isFinite(snap.savedAt)) ? snap.savedAt : 0; }
    else { savedAt = SAVE.localAt(); }
    if (!savedAt) { savedAt = Date.now(); }
    return { app: 'bh-cloud', v: 1, gameId: GAME, savedAt: savedAt, data: snap };
  }
  function normalizePayload(raw) {
    if (!raw || typeof raw !== 'object') { return null; }
    if (raw.app !== 'bh-cloud' || !raw.data || typeof raw.data !== 'object') { return null; }
    return { savedAt: (typeof raw.savedAt === 'number' && isFinite(raw.savedAt)) ? raw.savedAt : 0, data: raw.data };
  }
  function scheduleSave(delay) {
    if (!sessionActive || !st.signedIn) { return; }
    var now = Date.now();
    var wait = (delay != null) ? delay : AUTOSAVE_DEBOUNCE_MS;
    var sinceLast = now - lastCloudAt;
    if (sinceLast < AUTOSAVE_MIN_GAP_MS) { wait = Math.max(wait, AUTOSAVE_MIN_GAP_MS - sinceLast); }
    if (pendingSince) { wait = Math.min(wait, Math.max(1500, pendingSince + AUTOSAVE_MAX_WAIT_MS - now)); }
    if (saveTimer) { clearTimeout(saveTimer); }
    saveTimer = setTimeout(function () { saveTimer = null; flushSave('auto'); }, wait);
  }
  function flushSave(trigger) {
    if (saving) { return Promise.resolve({ ok: false, error: 'busy' }); }
    if (!sessionActive || !st.signedIn) { return Promise.resolve({ ok: false, error: 'not_signed_in' }); }
    var payload = buildPayload();
    if (!payload) { pendingSave = false; return Promise.resolve({ ok: false, error: 'no_local_save' }); }
    saving = true;
    if (!sheetEl || sheetEl.hidden) { /* 시트 닫힘: 조용히 */ }
    render();
    return cloud.save(payload, SAVE_VERSION).then(function (r) {
      saving = false;
      if (r && r.ok) {
        pendingSave = false;
        pendingSince = 0;
        lastCloudAt = Date.now();
        cloudInfo = { loading: false, loaded: true, exists: true, savedAt: payload.savedAt, updatedAt: r.updatedAt ? Date.parse(r.updatedAt) || lastCloudAt : lastCloudAt, data: payload.data, error: null };
        if (GAME === 'elemental-slime') { SAVE.markLocal(payload.savedAt); }
        cloudNewer = false;
        flashPill('저장됨');
        if (trigger === 'auto') { msg = null; }
        render(); updatePill();
        return r;
      }
      /* 실패: 게임 진행은 그대로. 다음 기회(다음 로컬 저장·online 이벤트·수동 저장)에 다시 시도 */
      if (!r || !r.offline) { pendingSave = false; }
      render();
      return r || { ok: false, error: 'save_failed' };
    }, function () {
      saving = false; render();
      return { ok: false, error: 'network' };
    });
  }
  function refreshCloudInfo() {
    if (!sessionActive || !st.signedIn) { return Promise.resolve(); }
    cloudInfo.loading = true; cloudInfo.error = null;
    if (!sheetEl.hidden) { render(); }
    return cloud.load().then(function (r) {
      cloudInfo.loading = false;
      if (r && r.ok) {
        cloudInfo.loaded = true;
        if (r.exists) {
          var p = normalizePayload(r.data);
          cloudInfo.exists = true;
          cloudInfo.savedAt = p ? p.savedAt : 0;
          cloudInfo.data = p ? p.data : null;
          cloudInfo.bad = !p;
          cloudInfo.updatedAt = r.updatedAt ? Date.parse(r.updatedAt) || 0 : 0;
        } else {
          cloudInfo.exists = false; cloudInfo.savedAt = 0; cloudInfo.data = null; cloudInfo.bad = false;
        }
        cloudInfo.error = null;
        cloudNewer = computeNewer();
      } else {
        cloudInfo.error = (r && (r.offline ? '오프라인' : r.error)) || '불러오기 실패';
      }
      updatePill();
      if (!sheetEl.hidden) { render(); }
    }, function () {
      cloudInfo.loading = false; cloudInfo.error = 'network';
      if (!sheetEl.hidden) { render(); }
    });
  }
  function computeNewer() {
    if (!cloudInfo.exists || !cloudInfo.data) { return false; }
    if (!SAVE.snapshot()) { return true; }               // 이 기기에 기록이 없으면 클라우드가 유일한 기록
    var localAt = SAVE.localAt();
    if (!localAt) { return false; }
    return cloudInfo.savedAt > localAt + NEWER_TOLERANCE_MS;
  }

  // ---------- 칩(진입 버튼) ----------
  function buildPill() {
    var host = document.getElementById(GAME === 'popomong' ? 'startScreen' : 'titleScreen');
    if (!host) { return; }
    var b = document.createElement('button');
    b.id = 'bhCloudPill';
    b.type = 'button';
    b.className = 'bhc-pill';
    b.hidden = true;
    b.setAttribute('aria-label', '클라우드 저장 · Google 또는 Kakao 로그인');
    b.innerHTML = ICON_CLOUD + '<span class="bhc-pill-txt"></span><i class="bhc-dot" hidden></i>';
    b.addEventListener('click', function () { openSheet(); });
    host.appendChild(b);
    pillEl = b; pillTxt = b.querySelector('.bhc-pill-txt'); pillDot = b.querySelector('.bhc-dot');
  }
  function updatePill() {
    if (!pillEl) { return; }
    if (!sessionActive) { pillEl.hidden = true; return; }
    pillEl.hidden = false;
    var label;
    if (flash) { label = flash; }
    else if (!st.signedIn) { label = '로그인'; }
    else if (cloudNewer) { label = '불러오기'; }
    else { label = truncName(displayName(), GAME === 'elemental-slime' ? 4 : 6) || '내 기록'; }
    pillTxt.textContent = label;
    pillDot.hidden = !(st.signedIn && cloudNewer && !flash);
    pillEl.setAttribute('data-signed', st.signedIn ? '1' : '0');
    pillEl.setAttribute('aria-label', st.signedIn ? ('클라우드 저장 · ' + displayName()) : '클라우드 저장 · Google 또는 Kakao 로그인');
  }
  function flashPill(text) {
    flash = text;
    updatePill();
    if (flashTimer) { clearTimeout(flashTimer); }
    flashTimer = setTimeout(function () { flash = null; flashTimer = null; updatePill(); }, 2600);
  }

  // ---------- 시트 ----------
  function buildSheet() {
    var s = document.createElement('div');
    s.id = 'bhCloudSheet';
    s.className = 'bhc-sheet';
    s.hidden = true;
    s.innerHTML = '<div class="bhc-back" data-bhc="close"></div>'
      + '<div class="bhc-panel" role="dialog" aria-modal="true" aria-labelledby="bhcTitle">'
      + '<div class="bhc-grab" aria-hidden="true"></div>'
      + '<div class="bhc-head"><h2 id="bhcTitle">' + ICON_CLOUD + '<span>클라우드 저장</span></h2>'
      + '<button type="button" class="bhc-x" data-bhc="close" aria-label="닫기">✕</button></div>'
      + '<div class="bhc-body"></div>'
      + '</div>';
    document.body.appendChild(s);
    sheetEl = s;
    panelEl = s.querySelector('.bhc-panel');
    bodyEl = s.querySelector('.bhc-body');
    s.addEventListener('click', onSheetClick);
  }
  function openSheet() {
    if (!sessionActive || !sheetEl) { return; }
    view = 'home';
    msg = loginError ? { kind: 'err', text: loginError } : null;
    loginError = null;
    sheetEl.hidden = false;
    if (document.body) { document.body.classList.add('bhc-open'); }
    render();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { if (sheetEl && !sheetEl.hidden) { sheetEl.classList.add('on'); } });
    } else { sheetEl.classList.add('on'); }
    if (st.signedIn) { refreshCloudInfo(); }
    API.open = true;
  }
  function closeSheet() {
    if (!sheetEl || sheetEl.hidden) { return; }
    sheetEl.classList.remove('on');
    sheetEl.hidden = true;
    if (document.body) { document.body.classList.remove('bhc-open'); }
    view = 'home'; msg = null; loginError = null; firstLogin = false;
    API.open = false;
  }
  function onSheetClick(ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-bhc]') : null;
    if (!t) { return; }
    var act = t.getAttribute('data-bhc');
    if (act === 'close') { closeSheet(); return; }
    if (act === 'google') { doSignIn('google'); return; }
    if (act === 'kakao') { doSignIn('kakao'); return; }
    if (act === 'signout') { doSignOut(); return; }
    if (act === 'upload') { doUpload(); return; }
    if (act === 'download') { if (cloudInfo.exists && cloudInfo.data) { view = 'confirm-load'; msg = null; render(); } return; }
    if (act === 'download-yes') { doLoad(); return; }
    if (act === 'delete') { view = 'confirm-delete'; msg = null; render(); return; }
    if (act === 'delete-yes') { doDelete(); return; }
    if (act === 'cancel') { view = 'home'; render(); return; }
    if (act === 'refresh') { refreshCloudInfo(); return; }
  }
  function doSignIn(provider) {
    msg = null; render();
    cloud.signIn(provider).then(function (r) {
      if (r && r.ok) { return; }          // 페이지가 제공자 동의 화면으로 이동한다
      if (r && r.offline) { msg = { kind: 'err', text: '인터넷에 연결할 수 없어요. 연결된 상태에서 다시 시도해 주세요.' }; }
      else { msg = { kind: 'err', text: '로그인을 시작할 수 없어요 (' + ((r && r.error) || 'unknown') + ')' }; }
      render();
    }, function () { msg = { kind: 'err', text: '로그인을 시작할 수 없어요. 잠시 후 다시 시도해 주세요.' }; render(); });
  }
  function doSignOut() {
    var done = function () {
      st.signedIn = false; st.user = null;
      cloudInfo = { loading: false, loaded: false, exists: false, savedAt: 0, updatedAt: 0, data: null, error: null };
      cloudNewer = false; pendingSave = false; pendingSince = 0;
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      msg = { kind: 'info', text: '로그아웃했어요. 게임 기록은 이 기기에 그대로 남아 있어요.' };
      render(); updatePill();
    };
    cloud.signOut().then(done, done);
  }
  function doUpload() {
    if (saving) { return; }
    if (!SAVE.snapshot()) { msg = { kind: 'err', text: '아직 클라우드에 저장할 진행 기록이 없어요. 게임을 시작하면 자동으로 기록돼요.' }; firstLogin = false; render(); return; }
    pendingSave = false;
    msg = { kind: 'info', text: '클라우드에 저장하는 중…' }; render();
    flushSave('manual').then(function (r) {
      if (r && r.ok) { msg = { kind: 'ok', text: '클라우드에 저장했어요 ✓' }; firstLogin = false; }
      else if (r && r.offline) { msg = { kind: 'err', text: '오프라인 상태예요. 연결되면 다시 시도해 주세요.' }; }
      else if (r && r.error === 'no_local_save') { msg = { kind: 'err', text: '아직 클라우드에 저장할 진행 기록이 없어요.' }; }
      else { msg = { kind: 'err', text: '저장하지 못했어요 (' + ((r && r.error) || 'error') + ')' }; }
      render();
    });
  }
  function doLoad() {
    if (!cloudInfo.exists || !cloudInfo.data) { view = 'home'; msg = { kind: 'err', text: '클라우드에 저장된 기록이 없어요.' }; render(); return; }
    msg = { kind: 'info', text: '클라우드 기록을 확인하는 중…' }; render();
    cloud.load().then(function (r) {
      if (!r || !r.ok) {
        msg = { kind: 'err', text: (r && r.offline) ? '오프라인 상태예요. 연결되면 다시 시도해 주세요.' : ('클라우드 기록을 불러오지 못했어요 (' + ((r && r.error) || 'error') + ')') };
        view = 'home'; render(); return;
      }
      var p = (r.exists) ? normalizePayload(r.data) : null;
      if (!p) { msg = { kind: 'err', text: '클라우드에 저장된 기록이 없어요.' }; view = 'home'; render(); return; }
      var ok = false;
      applying = true;
      try { ok = SAVE.apply(p.data); } catch (e) { ok = false; } finally { applying = false; }
      if (!ok) { msg = { kind: 'err', text: '클라우드 기록을 이 게임에서 읽을 수 없어요.' }; view = 'home'; render(); return; }
      if (GAME === 'elemental-slime') { SAVE.markLocal(p.savedAt || Date.now()); }
      pendingSave = false; pendingSince = 0;
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      msg = { kind: 'ok', text: '불러오기 완료! 게임을 다시 여는 중…' };
      view = 'home'; render();
      setTimeout(function () { try { location.reload(); } catch (e) {} }, 700);
    }, function () {
      msg = { kind: 'err', text: '클라우드 기록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' }; view = 'home'; render();
    });
  }
  function doDelete() {
    msg = { kind: 'info', text: '클라우드 기록을 지우는 중…' }; view = 'home'; render();
    cloud.deleteSave().then(function (r) {
      if (r && r.ok) {
        cloudInfo.exists = false; cloudInfo.data = null; cloudInfo.savedAt = 0; cloudInfo.updatedAt = 0;
        cloudNewer = false;
        msg = { kind: 'ok', text: '클라우드 기록을 삭제했어요. 이 기기의 기록은 그대로 남아 있어요.' };
      } else if (r && r.offline) { msg = { kind: 'err', text: '오프라인 상태예요. 연결되면 다시 시도해 주세요.' }; }
      else { msg = { kind: 'err', text: '삭제하지 못했어요 (' + ((r && r.error) || 'error') + ')' }; }
      render(); updatePill();
    }, function () { msg = { kind: 'err', text: '삭제하지 못했어요. 잠시 후 다시 시도해 주세요.' }; render(); });
  }

  // ---------- 렌더 ----------
  function bannerHtml(m) {
    if (!m) { return ''; }
    return '<div class="bhc-banner ' + esc(m.kind || 'info') + '" role="status">' + esc(m.text) + '</div>';
  }
  function cloudMetaText() {
    if (cloudInfo.loading) { return '확인 중…'; }
    if (cloudInfo.error) { return '확인 실패'; }
    if (!cloudInfo.exists) { return '아직 없음'; }
    var s = fmtWhen(cloudInfo.savedAt || cloudInfo.updatedAt);
    var sum = cloudInfo.data ? SAVE.summary(cloudInfo.data) : '';
    return s + (sum ? ' · ' + sum : '');
  }
  function localMetaText() {
    var snap = SAVE.snapshot();
    if (!snap) { return '기록 없음'; }
    var t = SAVE.localAt();
    var sum = SAVE.summary(snap);
    return (t ? fmtWhen(t) : '이 기기에 있음') + (sum ? ' · ' + sum : '');
  }
  function viewSignedOut() {
    var h = '';
    if (msg) { h += bannerHtml(msg); }
    h += '<p class="bhc-lead">Google 또는 Kakao 계정으로 로그인하면<br>게임 진행을 다른 기기에서도 이어서 할 수 있어요.</p>';
    h += '<div class="bhc-login-btns">'
      + '<button type="button" class="bhc-btn bhc-google" data-bhc="google">' + ICON_GOOGLE + '<span>Google로 로그인</span></button>'
      + '<button type="button" class="bhc-btn bhc-kakao" data-bhc="kakao">' + ICON_KAKAO + '<span>카카오로 로그인</span></button>'
      + '</div>';
    h += '<p class="bhc-note">로그인하지 않아도 게임은 지금처럼 이 기기에 저장돼요.<br>로그인하면 이메일·닉네임과 게임 진행 데이터가 클라우드(BH 게임즈 · 서울 리전)에 저장돼요.</p>';
    h += '<div class="bhc-foot"><span></span><a class="bhc-link" href="' + esc(SAVE.privacy) + '">개인정보처리방침</a></div>';
    return h;
  }
  function viewSignedIn() {
    var u = st.user || {};
    var prov = providerOf();
    var isK = prov === 'kakao';
    var nm = displayName();
    var h = '';
    h += '<div class="bhc-who"><span class="bhc-avatar' + (isK ? ' kakao' : '') + '" aria-hidden="true">' + (isK ? 'K' : 'G') + '</span>'
      + '<div class="bhc-who-txt"><b>' + esc(nm) + '</b><span>' + esc(u.email || '이메일 비공개') + ' · ' + (isK ? '카카오' : 'Google') + ' 로그인</span></div>'
      + '<button type="button" class="bhc-linkbtn" data-bhc="signout">로그아웃</button></div>';
    h += '<div class="bhc-status">'
      + '<div class="bhc-row"><span>클라우드 기록</span><b>' + esc(cloudMetaText()) + '</b></div>'
      + '<div class="bhc-row"><span>이 기기 기록</span><b>' + esc(localMetaText()) + '</b></div>'
      + '</div>';
    if (msg) { h += bannerHtml(msg); }
    if (cloudInfo.error) {
      h += '<div class="bhc-banner err" role="status">클라우드 기록을 확인하지 못했어요 (' + esc(cloudInfo.error) + ') <button type="button" class="bhc-linkbtn" data-bhc="refresh">다시 시도</button></div>';
    }
    if (cloudNewer) {
      h += '<div class="bhc-banner info">☁ 다른 기기의 더 최신 기록이 클라우드에 있어요. <b>불러오기</b>를 누르면 이 기기에 적용돼요.</div>';
    }
    if (firstLogin && !cloudInfo.exists && !cloudInfo.loading) {
      h += '<div class="bhc-banner info">로그인됐어요! 이 기기의 기록을 클라우드에 올려 둘까요?</div>';
    }
    h += '<button type="button" class="bhc-btn bhc-primary' + ((firstLogin && !cloudInfo.exists) ? ' bhc-hot' : '') + '" data-bhc="upload"' + (saving ? ' disabled' : '') + '>' + ICON_CLOUD + '<span>' + (saving ? '클라우드에 저장하는 중…' : '지금 클라우드에 저장') + '</span></button>';
    h += '<button type="button" class="bhc-btn bhc-ghost' + (cloudNewer ? ' bhc-hot' : '') + '" data-bhc="download"' + ((!cloudInfo.exists || cloudInfo.loading) ? ' disabled' : '') + '>' + ICON_DOWN + '<span>클라우드에서 불러오기</span></button>';
    h += '<p class="bhc-note">로그인한 동안 게임이 저장될 때마다 자동으로 클라우드에도 저장돼요 (최대 20초 간격).<br>불러오기를 하면 이 기기의 진행이 클라우드 기록으로 덮어써져요.</p>';
    h += '<div class="bhc-foot"><button type="button" class="bhc-linkbtn bhc-danger" data-bhc="delete">클라우드 기록 삭제</button><a class="bhc-link" href="' + esc(SAVE.privacy) + '">개인정보처리방침</a></div>';
    return h;
  }
  function viewConfirmLoad() {
    return '<div class="bhc-confirm"><p>이 기기의 진행을 클라우드 기록으로 덮어쓸까요?<small>클라우드 기록: ' + esc(cloudMetaText()) + '</small></p>'
      + '<div class="bhc-2btn"><button type="button" class="bhc-btn bhc-ghost" data-bhc="cancel">취소</button><button type="button" class="bhc-btn bhc-primary" data-bhc="download-yes">불러오기</button></div></div>';
  }
  function viewConfirmDelete() {
    return '<div class="bhc-confirm"><p>클라우드에 저장된 기록을 삭제할까요?<small>이 기기의 기록은 그대로 남아 있어요.</small></p>'
      + '<div class="bhc-2btn"><button type="button" class="bhc-btn bhc-ghost" data-bhc="cancel">취소</button><button type="button" class="bhc-btn bhc-primary" data-bhc="delete-yes">삭제</button></div></div>';
  }
  function render() {
    updatePill();
    if (!sheetEl || sheetEl.hidden || !bodyEl) { return; }
    if (!st.signedIn) { bodyEl.innerHTML = viewSignedOut(); return; }
    if (view === 'confirm-load') { bodyEl.innerHTML = viewConfirmLoad(); return; }
    if (view === 'confirm-delete') { bodyEl.innerHTML = viewConfirmDelete(); return; }
    bodyEl.innerHTML = viewSignedIn();
  }

  // ---------- 인증 초기화 ----------
  function onAuthChange(snap) {
    if (!snap) { return; }
    st.cloudReady = snap.cloudReady;
    st.signedIn = !!snap.signedIn;
    st.user = snap.user || null;
    updatePill();
    if (sheetEl && !sheetEl.hidden && view === 'home') { render(); }
  }
  function runInit() {
    cloud.init().then(function (r) {
      if (!r || !r.ok) {
        sessionActive = false; API.reason = (r && r.reason) || 'offline'; updatePill(); return;
      }
      st.cloudReady = !!r.cloudReady;
      st.signedIn = !!r.signedIn;
      st.user = r.user || (cloud.state ? cloud.state().user : null);
      if (!r.cloudReady) { sessionActive = false; API.reason = 'offline'; updatePill(); return; }
      sessionActive = true; API.reason = 'ready';
      updatePill();
      if (r.callbackError) {
        loginError = friendlyAuthError(r.callbackError);
        openSheet();
      } else if (r.callbackHandled && r.callbackOk) {
        firstLogin = true; loginError = null;
        openSheet();                        // openSheet → refreshCloudInfo
      } else if (st.signedIn) {
        refreshCloudInfo();
      }
    }, function () {
      sessionActive = false; API.reason = 'offline'; updatePill();
    });
  }

  // ---------- 부팅 ----------
  function boot() {
    root.setAttribute('data-bh-game', GAME);
    installHook();
    buildPill();
    buildSheet();
    API.active = true;

    var redirect = null;
    try {
      if (String(location.hostname || '').toLowerCase() === 'limbyoungheung.github.io') {
        redirect = 'https://limbyoungheung.github.io/' + GAME + '/';
      }
    } catch (e) {}
    var opts = { gameId: GAME };
    if (redirect) { opts.redirectTo = redirect; }
    cloud = BhAuth.create(opts);
    API.cloud = cloud;
    cloud.onChange(onAuthChange);

    document.addEventListener('keydown', function (ev) {
      if (sheetEl && !sheetEl.hidden && (ev.key === 'Escape' || ev.key === 'Esc')) { closeSheet(); }
    });
    window.addEventListener('online', function () {
      if (!API.active) { return; }
      if (!sessionActive) { runInit(); return; }
      if (st.signedIn && pendingSave) { scheduleSave(300); }
      if (sheetEl && !sheetEl.hidden && st.signedIn) { refreshCloudInfo(); }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && sessionActive && st.signedIn && pendingSave && !saving) {
        flushSave('hidden');
      }
    });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      API.reason = 'offline'; updatePill(); return;   // 오프라인: 요청도 하지 않고 칩 숨김
    }
    runInit();
  }

  API.setState = function () {
    return {
      active: API.active, reason: API.reason, sessionActive: sessionActive,
      signedIn: st.signedIn, cloudReady: st.cloudReady, cloudNewer: cloudNewer,
      pendingSave: pendingSave, saving: saving,
      cloudInfo: { loading: cloudInfo.loading, exists: cloudInfo.exists, savedAt: cloudInfo.savedAt, error: cloudInfo.error, bad: !!cloudInfo.bad },
      view: view, open: !!(sheetEl && !sheetEl.hidden)
    };
  };
  API.syncNow = function () { pendingSave = false; return flushSave('manual'); };
  API.openSheet = openSheet;
  API.closeSheet = closeSheet;
  API.refresh = refreshCloudInfo;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
