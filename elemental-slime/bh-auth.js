/*!
 * bh-auth.js — BH 게임즈 공용 클라우드 세이브·로그인 클라이언트 (v1.0.0, 2026-12-30)
 *
 *  · 외부 CDN·라이브러리 없이 순수 fetch + WebCrypto(PKCE S256)만 사용
 *  · Supabase Auth REST(/auth/v1) + PostgREST(/rest/v1/game_saves, RLS) 연동
 *  · Pickle 미니앱처럼 네트워크가 막힌 환경 / 오프라인에서는 자동 비활성화 →
 *    모든 함수가 throw 없이 {ok:false, offline:true}를 돌려주므로 게임은 그대로 게스트/로컬 저장으로 동작
 *
 *  사용 예 (자세한 규격은 README.md):
 *    const cloud = BhAuth.create({ gameId: 'popomong' });
 *    const st = await cloud.init();          // 리다이렉트 콜백(?code=...) 자동 교환 포함
 *    cloud.signIn('google');                  // 'google' | 'kakao'
 *    await cloud.save(stateObj, '3');         // upsert (user_id, game_id)
 *    const r = await cloud.load();            // {ok, exists, data, version, updatedAt}
 *
 *  포함된 값은 공개용 publishable(anon) 키뿐 — 비밀(service_role/secret, DB 비밀번호, 클라이언트 시크릿)은 절대 넣지 않는다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.BhAuth = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 전역 객체(브라우저 window / WebView / Node). UMD 래퍼 인자와 별개로 팩토리 안에서도 접근한다.
  var root = (typeof globalThis !== 'undefined') ? globalThis
    : (typeof self !== 'undefined') ? self
    : (typeof window !== 'undefined') ? window : {};

  var VERSION = '1.0.0';

  // 공개 값 (work/bh-games-auth/config.md 참고). 프로젝트: bh-games (ap-northeast-2)
  var DEFAULTS = {
    url: 'https://ruwnhpgzscoodijvvukj.supabase.co',
    key: 'sb_publishable_Kuu9p_Zd9vlgLwX7OoMKrw__x_RizQu'
  };

  var GAME_IDS = ['popomong', 'elemental-slime', 'joyagdol'];
  var PROVIDERS = ['google', 'kakao'];
  var TOKEN_REFRESH_MARGIN_SEC = 90;   // 만료 90초 전에 미리 갱신
  var PROBE_TIMEOUT_MS = 4000;         // 네트워크 가용성 확인 타임아웃
  var REQUEST_TIMEOUT_MS = 12000;      // 일반 요청 타임아웃

  // ---------- 작은 유틸 ----------
  function isFn(v) { return typeof v === 'function'; }
  function nowSec() { return Math.floor(Date.now() / 1000); }

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) { s += String.fromCharCode(bytes[i]); }
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function randomToken(byteLen) {
    var arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    return b64url(arr);
  }

  function sha256B64url(text) {
    var data = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', data).then(function (buf) {
      return b64url(new Uint8Array(buf));
    });
  }

  function safeParse(s) {
    if (!s) { return null; }
    try { return JSON.parse(s); } catch (e) { return null; }
  }

  function makeStorage(getter) {
    // localStorage/sessionStorage가 막힌 환경(프라이빗 모드 등)에서도 터지지 않게 감싼다
    var mem = {};
    return {
      get: function (k) {
        try { var st = getter(); if (st) { return st.getItem(k); } } catch (e) {}
        return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
      },
      set: function (k, v) {
        mem[k] = v;
        try { var st = getter(); if (st) { st.setItem(k, v); } } catch (e) {}
      },
      remove: function (k) {
        delete mem[k];
        try { var st = getter(); if (st) { st.removeItem(k); } } catch (e) {}
      }
    };
  }

  function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
    options = options || {};
    var ctrl = null, timer = null;
    if (typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      options.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs || REQUEST_TIMEOUT_MS);
    }
    return fetchImpl(url, options).then(function (res) {
      if (timer) { clearTimeout(timer); }
      return res;
    }, function (err) {
      if (timer) { clearTimeout(timer); }
      throw err;
    });
  }

  function readJson(res) {
    return res.text().then(function (t) {
      if (!t) { return null; }
      try { return JSON.parse(t); } catch (e) { return { raw: t }; }
    });
  }

  // ---------- 팩토리 ----------
  function create(options) {
    options = options || {};
    var cfg = {
      url: String(options.url || DEFAULTS.url).replace(/\/+$/, ''),
      key: String(options.key || DEFAULTS.key),
      gameId: options.gameId,
      redirectTo: options.redirectTo || null,     // 기본: 현재 페이지(location.origin + pathname)
      prefix: options.storagePrefix || 'bhgames',
      fetch: options.fetch || (typeof fetch !== 'undefined' ? fetch.bind(root) : null),
      onChange: options.onAuthChange || null,
      autoProbe: options.autoProbe !== false
    };

    if (GAME_IDS.indexOf(cfg.gameId) === -1) {
      throw new Error('BhAuth: gameId must be one of ' + GAME_IDS.join(', '));
    }

    var local = makeStorage(function () { return root.localStorage; });
    var sess = makeStorage(function () { return root.sessionStorage; });

    var sessionKey = cfg.prefix + ':' + cfg.gameId + ':session';
    var pkceKey = cfg.prefix + ':' + cfg.gameId + ':pkce';

    var listeners = [];
    var state = {
      enabled: true,
      reason: null,       // 'no-fetch' | 'offline-environment' | 'config' | null
      cloudReady: null,   // null=아직 모름, true/false
      lastProbeAt: 0,
      session: safeParse(local.get(sessionKey)) || null
    };

    // ----- 환경 판정 -----
    function envCheck() {
      if (!isFn(cfg.fetch)) { state.enabled = false; state.reason = 'no-fetch'; return false; }
      if (typeof root.location !== 'undefined' && root.location) {
        var proto = root.location.protocol || '';
        // Pickle 미니앱·file:// 처럼 http(s)가 아닌 화면: 네트워크가 막혀 있으므로 즉시 비활성화(로컬 저장만)
        if (proto && proto !== 'http:' && proto !== 'https:') {
          state.enabled = false; state.reason = 'offline-environment'; return false;
        }
      }
      if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) {
        state.cloudReady = false;     // 오프라인: 지금은 못 쓰지만 온라인 복귀 시 재시도
      }
      if (typeof root.crypto === 'undefined' || !root.crypto || !root.crypto.subtle) {
        state.enabled = false; state.reason = 'no-webcrypto'; return false;
      }
      state.enabled = true;
      return true;
    }
    envCheck();

    if (typeof root.addEventListener === 'function') {
      root.addEventListener('online', function () { state.cloudReady = null; state.lastProbeAt = 0; });
      root.addEventListener('offline', function () { state.cloudReady = false; });
    }

    function emit() {
      var snap = snapshot();
      for (var i = 0; i < listeners.length; i++) { try { listeners[i](snap); } catch (e) {} }
      if (isFn(cfg.onChange)) { try { cfg.onChange(snap); } catch (e) {} }
    }

    function snapshot() {
      var s = state.session;
      return {
        enabled: state.enabled,
        reason: state.reason,
        cloudReady: state.cloudReady,
        signedIn: !!(s && s.access_token && s.user),
        user: s && s.user ? { id: s.user.id, email: s.user.email || null, nickname: nicknameOf(s.user) } : null
      };
    }

    function nicknameOf(u) {
      var m = (u && u.user_metadata) || {};
      return m.nickname || m.preferred_username || m.name || m.full_name || m.user_name || null;
    }

    function authHeaders(extra) {
      var h = { 'apikey': cfg.key, 'Content-Type': 'application/json' };
      if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { h[k] = extra[k]; } } }
      return h;
    }

    function api(path, opts) {
      opts = opts || {};
      var headers = authHeaders(opts.headers);
      if (opts.token) { headers['Authorization'] = 'Bearer ' + opts.token; }
      return fetchWithTimeout(cfg.fetch, cfg.url + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
      }, opts.timeoutMs || REQUEST_TIMEOUT_MS);
    }

    function setSession(data) {
      if (!data || !data.access_token) { return null; }
      var s = {
        access_token: data.access_token,
        refresh_token: data.refresh_token || (state.session && state.session.refresh_token) || null,
        token_type: data.token_type || 'bearer',
        expires_at: data.expires_at || (nowSec() + (data.expires_in || 3600)),
        user: data.user || (state.session && state.session.user) || null
      };
      state.session = s;
      local.set(sessionKey, JSON.stringify(s));
      emit();
      return s;
    }

    function clearSession() {
      state.session = null;
      local.remove(sessionKey);
      emit();
    }

    // ----- 네트워크 가용성(프로브) -----
    function probe(force) {
      if (!state.enabled) { return Promise.resolve(false); }
      var t = Date.now();
      if (!force && state.cloudReady !== null && (t - state.lastProbeAt) < 15000) {
        return Promise.resolve(state.cloudReady);
      }
      state.lastProbeAt = t;
      return api('/auth/v1/settings', { timeoutMs: PROBE_TIMEOUT_MS }).then(function (res) {
        state.cloudReady = res.ok;
        return state.cloudReady;
      }, function () {
        state.cloudReady = false;
        return false;
      });
    }

    // ----- PKCE 흐름 -----
    function currentRedirectTo() {
      if (cfg.redirectTo) { return cfg.redirectTo; }
      if (typeof root.location === 'undefined' || !root.location) { return null; }
      return root.location.origin + root.location.pathname;
    }

    function signIn(provider, signInOpts) {
      signInOpts = signInOpts || {};
      if (!state.enabled) { return Promise.resolve({ ok: false, offline: true, reason: state.reason }); }
      if (PROVIDERS.indexOf(provider) === -1) {
        return Promise.resolve({ ok: false, error: 'unsupported_provider' });
      }
      var redirectTo = signInOpts.redirectTo || currentRedirectTo();
      if (!redirectTo) { return Promise.resolve({ ok: false, error: 'no_redirect_to' }); }

      var verifier = randomToken(48);          // 64자 base64url
      var stateVal = randomToken(16);
      return sha256B64url(verifier).then(function (challenge) {
        sess.set(pkceKey, JSON.stringify({
          verifier: verifier, state: stateVal, provider: provider,
          redirectTo: redirectTo, ts: Date.now()
        }));
        var q = 'provider=' + encodeURIComponent(provider)
          + '&redirect_to=' + encodeURIComponent(redirectTo)
          + '&code_challenge=' + encodeURIComponent(challenge)
          + '&code_challenge_method=s256';
        var url = cfg.url + '/auth/v1/authorize?' + q;
        if (signInOpts.returnUrl) { return { ok: true, url: url }; }
        root.location.assign(url);
        return { ok: true, url: url };
      }, function () {
        return { ok: false, error: 'crypto_unavailable' };
      });
    }

    // 리다이렉트로 돌아온 ?code=... / #access_token=... 를 세션으로 교환
    function handleRedirect() {
      if (!state.enabled || typeof root.location === 'undefined' || !root.location) {
        return Promise.resolve({ ok: false, offline: !state.enabled, handled: false });
      }
      var loc = root.location;
      var search = loc.search || '';
      var hash = loc.hash || '';
      var qp = new URLSearchParams(search);
      var hp = new URLSearchParams(hash.replace(/^#/, ''));

      // 제공자/서버가 오류로 돌려보낸 경우
      var err = qp.get('error_description') || hp.get('error_description') || qp.get('error') || hp.get('error');
      if (err && !qp.get('code') && !hp.get('access_token')) {
        cleanUrl();
        return Promise.resolve({ ok: false, handled: false, error: String(err) });
      }

      // 1) PKCE: ?code=...
      if (qp.get('code')) {
        var saved = safeParse(sess.get(pkceKey));
        var code = qp.get('code');
        cleanUrl();
        if (!saved || !saved.verifier) {
          return Promise.resolve({ ok: false, handled: true, error: 'missing_code_verifier' });
        }
        sess.remove(pkceKey);
        return api('/auth/v1/token?grant_type=pkce', {
          method: 'POST',
          body: { auth_code: code, code_verifier: saved.verifier }
        }).then(function (res) {
          return readJson(res).then(function (data) {
            if (!res.ok || !data || !data.access_token) {
              return { ok: false, handled: true, error: (data && (data.error_description || data.msg || data.error)) || ('http_' + res.status) };
            }
            setSession(data);
            return { ok: true, handled: true, user: snapshot().user };
          });
        }, function () {
          state.cloudReady = false;
          return { ok: false, handled: true, offline: true, error: 'network' };
        });
      }

      // 2) 레거시 implicit: #access_token=...
      if (hp.get('access_token')) {
        var tok = hp.get('access_token');
        var expIn = parseInt(hp.get('expires_in') || '3600', 10);
        var data2 = {
          access_token: tok,
          refresh_token: hp.get('refresh_token'),
          token_type: hp.get('token_type') || 'bearer',
          expires_at: nowSec() + expIn,
          user: null
        };
        cleanUrl();
        setSession(data2);
        return fetchUser(data2.access_token).then(function (u) {
          if (u) { data2.user = u; setSession(data2); }
          return { ok: true, handled: true, user: snapshot().user };
        });
      }
      return Promise.resolve({ ok: false, handled: false });
    }

    function cleanUrl() {
      try {
        var loc = root.location;
        var keep = loc.pathname;
        if (root.history && isFn(root.history.replaceState)) {
          root.history.replaceState(null, '', keep);
        }
      } catch (e) {}
    }

    function fetchUser(accessToken) {
      return api('/auth/v1/user', { token: accessToken }).then(function (res) {
        if (!res.ok) { return null; }
        return readJson(res).then(function (u) { return u && u.id ? u : null; });
      }, function () { return null; });
    }

    // ----- 세션 -----
    function refreshSession() {
      var s = state.session;
      if (!s) { return Promise.resolve(null); }
      if (!s.refresh_token) { clearSession(); return Promise.resolve(null); }
      return api('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', body: { refresh_token: s.refresh_token }
      }).then(function (res) {
        return readJson(res).then(function (data) {
          if (!res.ok || !data || !data.access_token) {
            if (res.status === 400 || res.status === 401) { clearSession(); }
            return state.session;
          }
          return setSession(data);
        });
      }, function () { return state.session; });
    }

    function getSession() {
      var s = state.session;
      if (!s) { return Promise.resolve(null); }
      if (s.expires_at && s.expires_at - TOKEN_REFRESH_MARGIN_SEC > nowSec()) { return Promise.resolve(s); }
      return refreshSession();
    }

    function signOut() {
      var s = state.session;
      if (!s) { return Promise.resolve({ ok: true }); }
      var done = function () { clearSession(); return { ok: true }; };
      if (!state.enabled) { return Promise.resolve(done()); }
      return api('/auth/v1/logout', { method: 'POST', token: s.access_token }).then(done, function () {
        return done();   // 서버가 안 받아도 로컬 세션은 지운다
      });
    }

    // ----- game_saves (RLS: auth.uid() = user_id) -----
    function authedRest(method, path, opts) {
      opts = opts || {};
      return getSession().then(function (s) {
        if (!s || !s.user || !s.user.id) { return { ok: false, error: 'not_signed_in' }; }
        if (!s.access_token) { return { ok: false, error: 'not_signed_in' }; }
        return api(path, {
          method: method, token: s.access_token,
          headers: opts.headers, body: opts.body, timeoutMs: opts.timeoutMs
        }).then(function (res) {
          return readJson(res).then(function (data) {
            if (res.status === 401) {   // 토큰 만료 등 → 한 번만 갱신 후 재시도
              return refreshSession().then(function (s2) {
                if (!s2 || !s2.access_token) { clearSession(); return { ok: false, error: 'not_signed_in' }; }
                return api(path, { method: method, token: s2.access_token, headers: opts.headers, body: opts.body })
                  .then(function (r2) { return readJson(r2).then(function (d2) { return { status: r2.status, ok: r2.ok, data: d2 }; }); });
              });
            }
            return { status: res.status, ok: res.ok, data: data };
          });
        }, function () {
          state.cloudReady = false;
          return { ok: false, offline: true, error: 'network' };
        });
      });
    }

    function load() {
      if (!state.enabled) { return Promise.resolve({ ok: false, offline: true, reason: state.reason }); }
      var s = state.session;
      if (!s || !s.user || !s.user.id) { return Promise.resolve({ ok: false, error: 'not_signed_in' }); }
      var q = '/rest/v1/game_saves?select=save_data,save_version,updated_at'
        + '&user_id=eq.' + encodeURIComponent(s.user.id)
        + '&game_id=eq.' + encodeURIComponent(cfg.gameId) + '&limit=1';
      return authedRest('GET', q).then(function (r) {
        if (r.offline) { return r; }
        if (!r.ok) { return { ok: false, error: errText(r), status: r.status }; }
        var rows = Array.isArray(r.data) ? r.data : [];
        if (!rows.length) { return { ok: true, exists: false, data: null, version: null, updatedAt: null }; }
        var row = rows[0];
        return { ok: true, exists: true, data: row.save_data, version: row.save_version, updatedAt: row.updated_at };
      });
    }

    function save(saveData, saveVersion) {
      if (!state.enabled) { return Promise.resolve({ ok: false, offline: true, reason: state.reason }); }
      var s = state.session;
      if (!s || !s.user || !s.user.id) { return Promise.resolve({ ok: false, error: 'not_signed_in' }); }
      var body = [{
        user_id: s.user.id,
        game_id: cfg.gameId,
        save_data: saveData === undefined ? {} : saveData,
        save_version: String(saveVersion === undefined || saveVersion === null ? '1' : saveVersion)
      }];
      var q = '/rest/v1/game_saves?on_conflict=user_id,game_id';
      return authedRest('POST', q, {
        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
        body: body
      }).then(function (r) {
        if (r.offline) { return r; }
        if (!r.ok) { return { ok: false, error: errText(r), status: r.status }; }
        var row = Array.isArray(r.data) && r.data.length ? r.data[0] : null;
        return { ok: true, updatedAt: row ? row.updated_at : null, version: row ? row.save_version : body[0].save_version };
      });
    }

    function deleteSave() {
      if (!state.enabled) { return Promise.resolve({ ok: false, offline: true, reason: state.reason }); }
      var s = state.session;
      if (!s || !s.user || !s.user.id) { return Promise.resolve({ ok: false, error: 'not_signed_in' }); }
      var q = '/rest/v1/game_saves?user_id=eq.' + encodeURIComponent(s.user.id)
        + '&game_id=eq.' + encodeURIComponent(cfg.gameId);
      return authedRest('DELETE', q).then(function (r) {
        if (r.offline) { return r; }
        if (!r.ok) { return { ok: false, error: errText(r), status: r.status }; }
        return { ok: true };
      });
    }

    function errText(r) {
      var d = r && r.data;
      if (d && typeof d === 'object') { return d.message || d.error_description || d.error_code || d.msg || ('http_' + r.status); }
      return 'http_' + r.status;
    }

    // ----- 초기화 -----
    function init(initOpts) {
      initOpts = initOpts || {};
      if (!state.enabled) {
        return Promise.resolve({ ok: false, offline: true, reason: state.reason, signedIn: false, user: null, callbackHandled: false });
      }
      var p = initOpts.probe === false ? Promise.resolve(state.cloudReady) : probe(true);
      return p.then(function () {
        return handleRedirect();
      }).then(function (cb) {
        return {
          ok: true,
          cloudReady: state.cloudReady,
          signedIn: !!(state.session && state.session.user),
          user: snapshot().user,
          callbackHandled: !!(cb && cb.handled),
          callbackOk: cb ? !!cb.ok : false,
          callbackError: cb && cb.error ? cb.error : null
        };
      });
    }

    return {
      version: VERSION,
      config: { url: cfg.url, key: cfg.key, gameId: cfg.gameId, redirectTo: currentRedirectTo() },
      init: init,
      probe: probe,
      signIn: signIn,
      signOut: signOut,
      handleRedirect: handleRedirect,
      getSession: getSession,
      refreshSession: refreshSession,
      load: load,
      save: save,
      deleteSave: deleteSave,
      state: snapshot,
      onChange: function (cb) { if (isFn(cb)) { listeners.push(cb); } return function () { listeners = listeners.filter(function (f) { return f !== cb; }); }; }
    };
  }

  return {
    version: VERSION,
    DEFAULTS: DEFAULTS,
    GAME_IDS: GAME_IDS,
    PROVIDERS: PROVIDERS,
    create: create
  };
});
