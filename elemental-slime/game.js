/* =========================================================================
 * 원소 슬라임 디펜스 — game.js  (v3)
 * 2D 머지 + 랜덤 디펜스 (모바일 세로 390×844 최적화, 터치/마우스 지원)
 * 4×6 보드 · 원소 슬라임 7종 · 6단계 진화(일반·희귀·특별·영웅·전설·EX) · EX 융합 · 증강 카드
 * 운빨 룰렛 · 원소 공명 · 메타 성장 · 협동(AI 파트너 루나AI)
 * 외부 API 없음 · 결제 없음(상점/RV는 체험용 시뮬레이션)
 * ========================================================================= */
(function () {
  'use strict';

  /* ───────────────────────── 0. 공통 유틸 ───────────────────────── */
  const $ = (id) => document.getElementById(id);
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fmt(n) {
    n = Math.floor(n);
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return n.toLocaleString('ko-KR');
  }
  function fmtTime(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function hexA(hex, a) {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function mix(a, b, t) {
    const pa = parseInt(a.replace('#', ''), 16), pb = parseInt(b.replace('#', ''), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }
  function ic(name) {
    return '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }

  /* ───────────────────────── 1. 로컬 저장 ───────────────────────── */
  const LS = {
    get(key, def) {
      try { const v = localStorage.getItem(key); return v === null ? def : v; } catch (e) { return def; }
    },
    set(key, val) {
      try { localStorage.setItem(key, String(val)); } catch (e) { /* 저장 불가 환경 무시 */ }
    },
    num(key, def) {
      const n = parseFloat(this.get(key, ''));
      return Number.isFinite(n) ? n : def;
    },
    bool(key, def) {
      const v = this.get(key, null);
      return v === null ? def : (v === '1' || v === 'true');
    }
  };

  /* ───────────────────────── 2. 설정값 (4×6 보드 · 맵별 레이아웃) ───────────────────────── */
  const W = 390;                       // 논리 가로 고정
  let H = 700;                         // 논리 세로 = 캔버스 영역 비율에 맞춰 계산
  const COLS = 4, ROWS = 6;            // 24칸
  let TILE = 56, GAP = 6;
  let BOARD_X = 74, BOARD_Y = 88, BOARD_W = 242, BOARD_H = 366;
  let TOP_Y = 54, BOTTOM_Y = 484;
  const BASE = { x: 246, y: 560 };
  let PATH = [];
  let pathSegs = [];
  let pathLen = 0;
  let BOSS_Y = 30, BANNER_Y = 60;
  const STRIP_H = 6;
  const TRACK_HALF = 19;               // 트랙 두께 38의 절반
  let coopOn = false;                  // 협동 모드 여부(레이아웃: 기지 위치·AI 독 공간 확보)
  let GEO_BASE_RANGE = 240;            // 모든 타일이 최소 트랙을 닿도록 계산한 기본 사거리
  let GEO_MAX_NEAR = 180;              // 타일 중심 → 가장 가까운 트랙까지의 최대 거리

  /* ── v4: 맵 3종 (클래식 루프 · 뱀길 S자 · 미로 계단) ── */
  const MAPS = {
    classic: { key: 'classic', name: '클래식 루프', sub: '사각 루프', bands: [[0, 1, 2, 3, 4, 5]], entry: 'left' },
    serpent: { key: 'serpent', name: '뱀길 S자', sub: '3차선 지그재그', bands: [[0, 1, 2], [3, 4, 5]], entry: 'right' },
    maze:    { key: 'maze',    name: '미로 계단', sub: '4차선 미로', bands: [[0, 1], [2, 3], [4, 5]], entry: 'left' }
  };
  const MAP_KEYS = ['classic', 'serpent', 'maze'];
  const STAGE_MAPS = ['classic', 'serpent', 'maze'];   // 탄 → 기본 테마 맵
  const STAGE_LEN = 50;                                 // 탄당 50웨이브
  const STAGE_NAMES = ['들판의 성채', '뱀길 협곡', '미로 유적'];
  function stageOf(wave) { return Math.floor((Math.max(1, wave) - 1) / STAGE_LEN) + 1; }
  function localWave(wave) { return ((Math.max(1, wave) - 1) % STAGE_LEN) + 1; }
  function stageMap(stage) { return STAGE_MAPS[(Math.max(1, stage) - 1) % STAGE_MAPS.length]; }
  function stageTitle(stage) { return stage + '탄 · ' + (STAGE_NAMES[(stage - 1) % STAGE_NAMES.length] || '무한 회랑'); }

  let CUR_MAP = 'classic';
  let TILE_POS = [];                   // 24칸 각각의 좌상단 좌표
  let ADJ = [];                        // 같은 밴드 안 상하좌우 인접 타일 인덱스
  let BOARD_RECTS = [];                // 밴드별 보드 구덩이 사각형
  let ENTRY_SIDE = 'left';             // 출입구 화살표 방향
  let CUR_TRACK_HALF = 19;             // 맵별 트랙 두께 절반 (클래식 19 · 지그재그 차선 15)

  /* 캔버스 영역 비율에 맞춰 논리 높이(H)·타일 크기·경로를 다시 계산한다. */
  function computeLayout() {
    const host = $('canvasWrap') || $('stage');
    const sw = Math.max(240, host ? host.clientWidth : 390);
    const sh = Math.max(240, host ? host.clientHeight : 680);
    H = clamp(Math.round(W * sh / sw), 480, 980);
    const def = MAPS[CUR_MAP] || MAPS.classic;
    const strip = STRIP_H, half = TRACK_HALF;
    const baseAbove = 45, baseBelow = 40, capBottom = 2, minTop = 26;
    let laneYs = [];
    let bandTop = [];
    TILE_POS = [];

    if (def.bands.length === 1) {
      /* ── 클래식: 4×6 연속 보드 + 외곽 사각 루프 ── */
      const budget = (H - strip - half - 3 - baseAbove - baseBelow - capBottom) - minTop - 64;
      let tile = 72;
      while (tile > 36) {
        const g = Math.max(3, Math.round(tile * 0.09));
        if (ROWS * tile + (ROWS - 1) * g <= budget) break;
        tile--;
      }
      TILE = tile;
      GAP = Math.max(3, Math.round(TILE * 0.09));
      BOARD_W = COLS * TILE + (COLS - 1) * GAP;
      BOARD_H = ROWS * TILE + (ROWS - 1) * GAP;
      BOARD_X = Math.round((W - BOARD_W) / 2);
      CUR_TRACK_HALF = TRACK_HALF;
      TOP_Y = minTop;
      BOARD_Y = TOP_Y + half + 4 + 9;
      BOTTOM_Y = BOARD_Y + BOARD_H + 9 + 4 + half;
      let by = BOTTOM_Y + half + 3 + baseAbove;
      const slack = (H - strip - capBottom) - (by + baseBelow);
      if (slack > 0) {
        const addTop = Math.min(Math.floor(slack * 0.4), 28);
        TOP_Y += addTop; BOARD_Y += addTop; BOTTOM_Y += addTop;
        by = BOTTOM_Y + half + 3 + baseAbove + (slack - addTop);
      }
      BASE.x = Math.round(W / 2) + (coopOn ? -8 : 54);
      BASE.y = Math.round(by);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        TILE_POS[r * COLS + c] = { x: BOARD_X + c * (TILE + GAP), y: BOARD_Y + r * (TILE + GAP) };
      }
      BOARD_RECTS = [{ x: BOARD_X - 9, y: BOARD_Y - 9, w: BOARD_W + 18, h: BOARD_H + 18 }];
      const rx = W - 22;
      PATH = [
        { x: 22, y: -30 }, { x: 22, y: TOP_Y }, { x: rx, y: TOP_Y }, { x: rx, y: BOTTOM_Y },
        { x: 22, y: BOTTOM_Y }, { x: 22, y: BOTTOM_Y + 22 },
        { x: BASE.x - 154, y: BASE.y + 6 }, { x: BASE.x - 74, y: BASE.y + 6 }, { x: BASE.x - 46, y: BASE.y + 6 }
      ];
      ENTRY_SIDE = 'left';
    } else {
      /* ── 뱀길(3차선)/미로(4차선): 밴드 사이로 꼬불꼬불 지그재그 경로 ── */
      const lanes = def.bands.length + 1;
      const bandRows = def.bands[0].length;
      const gapLane = 3;
      const lh = 15;                       // 지그재그 맵은 차선을 조금 슬림하게(30px) → 타일 크기 확보
      const lTop = 18;
      const vert = function (tile, gap) {
        const bandH = bandRows * tile + (bandRows - 1) * gap;
        let y = lTop;
        const ys = [y]; const bts = [];
        for (let b = 0; b < lanes - 1; b++) {
          const bt = y + lh + gapLane;
          bts.push(bt);
          y = bt + bandH + gapLane + lh;
          ys.push(y);
        }
        const baseY = y + lh + 3 + baseAbove;
        return { need: baseY + baseBelow + strip, ys: ys, bts: bts, bandH: bandH, baseY: baseY };
      };
      let tile = 70;
      let V = null;
      while (tile > 36) {
        const g = Math.max(3, Math.round(tile * 0.09));
        const v = vert(tile, g);
        const w = COLS * tile + (COLS - 1) * g;
        if (v.need <= H && w <= W - 16) { V = v; break; }
        tile--;
      }
      if (!V) { const g = Math.max(3, Math.round(tile * 0.09)); V = vert(tile, g); }
      TILE = tile;
      GAP = Math.max(3, Math.round(TILE * 0.09));
      BOARD_W = COLS * TILE + (COLS - 1) * GAP;
      BOARD_H = ROWS * TILE + (ROWS - 1) * GAP;
      BOARD_X = Math.round((W - BOARD_W) / 2);
      const slack = Math.max(0, H - strip - capBottom - V.need);
      const addTop = Math.min(26, Math.floor(slack * 0.35));
      const bottomSlack = Math.max(0, slack - addTop);
      TOP_Y = lTop + addTop;
      laneYs = V.ys.map(function (y) { return y + addTop; });
      bandTop = V.bts.map(function (y) { return y + addTop; });
      BOARD_Y = bandTop[0];
      BOTTOM_Y = laneYs[lanes - 1];
      BASE.x = Math.round(W / 2) + (coopOn ? -8 : 54);
      BASE.y = Math.round(V.baseY + addTop + bottomSlack);
      CUR_TRACK_HALF = lh;
      for (let b = 0; b < def.bands.length; b++) {
        def.bands[b].forEach(function (r, k) {
          for (let c = 0; c < COLS; c++) {
            TILE_POS[r * COLS + c] = { x: BOARD_X + c * (TILE + GAP), y: bandTop[b] + k * (TILE + GAP) };
          }
        });
      }
      BOARD_RECTS = bandTop.map(function (bt) { return { x: BOARD_X - 9, y: bt - 9, w: BOARD_W + 18, h: V.bandH + 18 }; });
      const xL = 24, xR = W - 24;
      if (CUR_MAP === 'serpent') {
        PATH = [
          { x: xR, y: -30 }, { x: xR, y: laneYs[0] }, { x: xL, y: laneYs[0] },
          { x: xL, y: laneYs[1] }, { x: xR, y: laneYs[1] },
          { x: xR, y: laneYs[2] }, { x: BASE.x - 110, y: laneYs[2] },
          { x: BASE.x - 110, y: BASE.y + 6 }, { x: BASE.x - 46, y: BASE.y + 6 }
        ];
        ENTRY_SIDE = 'right';
      } else {
        PATH = [
          { x: xL, y: -30 }, { x: xL, y: laneYs[0] }, { x: xR, y: laneYs[0] },
          { x: xR, y: laneYs[1] }, { x: xL, y: laneYs[1] },
          { x: xL, y: laneYs[2] }, { x: xR, y: laneYs[2] },
          { x: xR, y: laneYs[3] }, { x: xL, y: laneYs[3] },
          { x: xL, y: BASE.y + 6 }, { x: BASE.x - 46, y: BASE.y + 6 }
        ];
        ENTRY_SIDE = 'left';
      }
    }
    pathSegs = [];
    pathLen = 0;
    for (let i = 1; i < PATH.length; i++) {
      const a = PATH[i - 1], b = PATH[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      pathSegs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, len: len, start: pathLen });
      pathLen += len;
    }
    /* 인접 타일(같은 밴드 안 상하좌우) — 원소 공명/시너지 링크 */
    ADJ = [];
    for (let i = 0; i < COLS * ROWS; i++) ADJ.push([]);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        let band = -1;
        def.bands.forEach(function (rows, bi) { if (rows.indexOf(r) >= 0) band = bi; });
        if (c < COLS - 1) { ADJ[i].push(i + 1); ADJ[i + 1].push(i); }
        if (def.bands[band] && def.bands[band].indexOf(r + 1) >= 0) { ADJ[i].push(i + COLS); ADJ[i + COLS].push(i); }
      }
    }
    BOSS_Y = STRIP_H + 2;
    BANNER_Y = TOP_Y + 6;
    /* 사거리 기준: 모든 타일 중심에서 ‘가장 가까운 트랙’까지의 최대 거리 */
    let maxNear = 0;
    for (let i = 0; i < COLS * ROWS; i++) {
      const tp = TILE_POS[i];
      const cx = tp.x + TILE / 2, cy = tp.y + TILE / 2;
      let near = 1e9;
      for (const s of pathSegs) {
        const dx = s.bx - s.ax, dy = s.by - s.ay;
        const l2 = dx * dx + dy * dy || 1;
        const tt = clamp(((cx - s.ax) * dx + (cy - s.ay) * dy) / l2, 0, 1);
        const dd = Math.hypot(cx - (s.ax + dx * tt), cy - (s.ay + dy * tt));
        if (dd < near) near = dd;
      }
      if (near > maxNear) maxNear = near;
    }
    GEO_MAX_NEAR = maxNear;
    /* 불(가장 짧은 원소)도 가장 먼 타일에서 트랙을 충분히 커버하도록: 최대 근접거리 + 타일 1개 + 12 */
    GEO_BASE_RANGE = maxNear + TILE * 1.0 + 12;
  }
  function posAt(d) {
    if (!pathSegs.length) return { x: PATH.length ? PATH[0].x : 22, y: -30 };
    if (d <= 0) return { x: pathSegs[0].ax, y: pathSegs[0].ay };
    for (const s of pathSegs) {
      if (d <= s.start + s.len) {
        const t = (d - s.start) / s.len;
        return { x: s.ax + (s.bx - s.ax) * t, y: s.ay + (s.by - s.ay) * t };
      }
    }
    const last = pathSegs[pathSegs.length - 1];
    return { x: last.bx, y: last.by };
  }

  /* 원소 슬라임 7종 타입 — v4: 원소별 특성(개성) + 사거리 차별화 */
  const TYPES = {
    fire: {
      name: '불 슬라임', el: '불', role: '근접 · 스플래시 폭발',
      color: '#EF4444', hi: '#FCA5A5', dark: '#B91C1C', proj: 'fireball',
      dmg: 14, cd: 1.40, range: 100, aoe: 58,
      desc: '짧은 사거리 대신 넓은 스플래시로 주변 적을 한꺼번에 태워요.'
    },
    water: {
      name: '물 슬라임', el: '물', role: '초장거리 저격 연사',
      color: '#2563EB', hi: '#93C5FD', dark: '#1D4ED8', proj: 'droplet',
      dmg: 5.2, cd: 0.26, range: 110,
      desc: '가장 긴 사거리에서 물방울을 연사하고 둔화를 묻혀요.'
    },
    grass: {
      name: '풀 슬라임', el: '풀', role: '다중 · 강한 둔화',
      color: '#16A34A', hi: '#86EFAC', dark: '#15803D', proj: 'leaf',
      dmg: 7.5, cd: 1.20, range: 120, aoe: 30, slow: 0.42, slowDur: 1.8,
      desc: '잎사귀를 흩뿌려 여러 적을 강하게 둔화시켜요.'
    },
    lightning: {
      name: '번개 슬라임', el: '번개', role: '장거리 연쇄 번개',
      color: '#EAB308', hi: '#FEF08A', dark: '#CA8A04', proj: 'bolt',
      dmg: 20, cd: 1.05, range: 175,
      desc: '긴 사거리의 번개가 적들 사이를 연쇄로 때려요.'
    },
    ice: {
      name: '얼음 슬라임', el: '얼음', role: '치명타 · 빙결',
      color: '#7C3AED', hi: '#C4B5FD', dark: '#5B21B6', proj: 'shard',
      dmg: 15, cd: 0.9, range: 86,
      desc: '치명타 확률 +10%, 얼음 결정으로 적을 얼려 느리게 해요.'
    },
    /* ↓ 잠긴 특별 원소 — 해금 이벤트로 소환 풀에 합류 (일반보다 조금 낮은 확률) */
    light: {
      name: '빛 슬라임', el: '빛', role: '오라 버프 · 광선 관통', special: true,
      color: '#FACC15', hi: '#FEF9C3', dark: '#D97706', proj: 'ray',
      dmg: 24, cd: 1.05, range: 150,
      desc: '주변 아군 슬라임의 공격력을 높이는 빛의 오라 + 관통 광선!'
    },
    dark: {
      name: '어둠 슬라임', el: '어둠', role: '황금 약탈 · 처형 참격', special: true,
      color: '#1E1B4B', hi: '#C026D3', dark: '#0B0920', proj: 'void',
      dmg: 26, cd: 1.05, range: 130,
      desc: '타격할 때마다 확률로 골드를 훔치고, 약해진 적을 소멸시켜요.'
    }
  };
  const BASE_TYPE_KEYS = ['fire', 'water', 'grass', 'lightning', 'ice'];
  const TYPE_KEYS = BASE_TYPE_KEYS.concat(['light', 'dark']);
  const SPECIAL_KEYS = ['light', 'dark'];

  /* ── v4: 원소별 특성표 (타일 정보·도감·시너지와 연동) ── */
  const TRAITS = {
    fire:      { icon: '🔥', name: '화염 폭발',   short: '스플래시 + 화상',     desc: '짧은 사거리 대신 넓은 범위 스플래시! 맞은 적에게 화상을 입혀 지속 피해' },
    water:     { icon: '💧', name: '원거리 저격', short: '최장 사거리 + 둔화',  desc: '모든 원소 중 가장 긴 사거리에서 빠른 물방울을 연사하고 둔화를 묻혀요' },
    grass:     { icon: '🌿', name: '속박의 덩굴', short: '다중 대상 + 강한 둔화', desc: '여러 적에게 잎사귀를 날려 강하게 둔화 (특별+ 3~4갈래)' },
    lightning: { icon: '⚡', name: '연쇄 번개',   short: '장거리 + 연쇄 타격',   desc: '긴 사거리에서 번개가 적들 사이를 연쇄로 타격 (랭크·레벨업 시 연쇄 증가)' },
    ice:       { icon: '❄️', name: '빙결',        short: '치명타 +10% · 냉기',   desc: '치명타 확률 +10%. 얼음 결정으로 적을 얼려 느리게 (고등급은 광역 빙결)' },
    light:     { icon: '☀️', name: '빛의 오라',   short: '주변 8칸 아군 공격력 ↑', desc: '인접 8칸 아군 슬라임의 공격력을 +(8+3×등급+2×레벨)% 높여요' },
    dark:      { icon: '🌑', name: '황금 약탈',   short: '타격 시 확률 골드',    desc: '타격할 때마다 (14+3.5×등급+2.5×레벨)% 확률로 골드를 훔쳐요 (웨이브가 높을수록 획득량 ↑)' }
  };

  const SPECIAL = {
    light: {
      glyph: '☀️', name: '빛의 정령', cost: 120, wave: 10, alt: '', color: '#FACC15',
      desc: '백색 금빛 광선으로 일직선의 적을 꿰뚫어요. 특별 ★ 성광 가호 · 영웅 ✦ 광선 폭사 · 전설 👑 성광 심판(공격속도 가호)',
      kingTitle: '빛의 정령왕 · 아스트라'
    },
    dark: {
      glyph: '🌑', name: '어둠의 정령', cost: 150, wave: 15, alt: '정령왕 1회 각성', color: '#C026D3',
      desc: '심연의 참격으로 약해진 적을 소멸시켜요. 특별 ★ 심연 참격 · 영웅 ✦ 심연 참격 강화 · 전설 👑 심연 소멸(처형 폭발)',
      kingTitle: '어둠의 정령왕 · 녹티스'
    }
  };

  /* 등급별 원소 스킬: 특별(grade 2) = 소형 AoE/다중 대상 → 영웅(grade 3) = 액티브 스킬 → 전설(grade 4 = 정령왕 각성, 궁극기) → EX(grade 5) = 전체 맵 초궁극기 */
  const SKILLS = {
    fire: {
      epic: { name: '화염 확산', desc: '폭발 범위가 넓어지고 적이 불타요' },
      legend: { name: '메테오 폭발', desc: '5번째 공격마다 거대 운석이 떨어져요' }
    },
    water: {
      epic: { name: '수류 관통', desc: '물방울이 빠르게 적 2마리를 관통해요' },
      legend: { name: '해일 관통', desc: '5번째 공격마다 거대한 파도를 일으켜요' }
    },
    grass: {
      epic: { name: '덩굴 강화', desc: '둔화가 강해지고 잎사귀가 3갈래로 퍼져요' },
      legend: { name: '덩굴 속박', desc: '6번째 공격마다 적들을 덩굴로 묶어요' }
    },
    lightning: {
      epic: { name: '체인 번개', desc: '번개가 적 2마리에게 연쇄돼요' },
      legend: { name: '연쇄 낙뢰', desc: '5번째 공격마다 최대 5마리 연쇄 낙뢰!' }
    },
    ice: {
      epic: { name: '서리 폭발', desc: '얼음 파편이 퍼지며 주변을 얼려요' },
      legend: { name: '절대영도', desc: '6번째 공격마다 주변 적을 꽁꽁 얼려요' }
    },
    light: {
      epic: { name: '성광 가호', desc: '광선이 적을 꿰뚫고 아군 공격속도 +20%' },
      legend: { name: '성광 심판', desc: '6번째 공격마다 황금 광선 폭사 + 공격속도 +50%' }
    },
    dark: {
      epic: { name: '심연 참격', desc: '주변 2마리까지 베고 약한 적에게 추가 피해' },
      legend: { name: '심연 소멸', desc: '6번째 공격마다 약한 적과 보스를 소멸시켜요' }
    }
  };
  /* 궁극기가 나가는 공격 주기 (구 v2 값 · 호환용) */
  const ULT_EVERY = { fire: 5, water: 5, grass: 6, lightning: 5, ice: 6, light: 6, dark: 6 };
  /* 6단계 스킬 쿨다운(초): 영웅(4랭크) 액티브 6.0~6.8초 / 전설(5랭크) 궁극 4.6~5.4초 / EX(6랭크) 초궁극 3.6~4.0초 */
  const RANK_CD = {
    3: { fire: 6.5, water: 6.0, grass: 6.8, lightning: 6.0, ice: 6.6, light: 6.2, dark: 6.4 },
    4: { fire: 5.2, water: 4.8, grass: 5.4, lightning: 4.6, ice: 5.2, light: 5.0, dark: 5.2 }
  };
  const ACTIVE_DESC = {
    fire: '미니 메테오 폭발', water: '미니 해일 관통', grass: '덩굴 함정', lightning: '번개 폭풍',
    ice: '서리 폭풍', light: '성광 폭사', dark: '심연 참격 강화'
  };
  function activeCdOf(u) {
    if (u.mythic) return MYTHICS[u.mythic].exCd;
    if (u.grade >= 4) return RANK_CD[4][u.type] || 5.0;
    if (u.grade === 3) return RANK_CD[3][u.type] || 6.5;
    return 0;
  }

  /* 전설(grade 4) = 각성한 원소 정령왕. 슬라임 실루엣과 완전히 다른 모습으로 변한다. */
  const KINGS = {
    fire:      { title: '불의 정령왕 · 이그니르', short: '이그니르', element: '불의 정령왕' },
    water:     { title: '물의 정령왕 · 네레이드', short: '네레이드', element: '물의 정령왕' },
    grass:     { title: '숲의 정령왕 · 실바나',   short: '실바나',   element: '숲의 정령왕' },
    lightning: { title: '번개의 정령왕 · 라이진', short: '라이진',   element: '번개의 정령왕' },
    ice:       { title: '서리의 정령왕 · 글라시아', short: '글라시아', element: '서리의 정령왕' },
    light:     { title: '빛의 정령왕 · 아스트라', short: '아스트라', element: '빛의 정령왕' },
    dark:      { title: '어둠의 정령왕 · 녹티스', short: '녹티스',   element: '어둠의 정령왕' }
  };

  /* ── v3: EX 융합 (5단계 전설 정령왕 2체 → 6단계 EX 유닛) ── */
  const MYTHICS = {
    solaris: {
      name: '증기신룡', title: '솔라리스', req: ['fire', 'water'], baseType: 'fire', dmgMul: 1.0, exCd: 3.8,
      colors: ['#FB923C', '#38BDF8'], short: '[EX] 전체 사거리 · 초궁극기 + 자동 증기 반응',
      desc: '[EX] 불과 물의 전설이 하나로! 전체 맵 메테오 폭풍이 불·물을 동시에 때려 자동 증기 폭발을 일으켜요.'
    },
    valkyr: {
      name: '뇌빙군주', title: '발키르', req: ['lightning', 'ice'], baseType: 'lightning', dmgMul: 1.0, exCd: 3.6,
      colors: ['#FDE047', '#C4B5FD'], short: '[EX] 전체 사거리 · 초궁극기 + 자동 초전도 반응',
      desc: '[EX] 번개와 얼음의 전설이 하나로! 전체 맵 뇌빙 폭풍이 번개·얼음을 동시에 때려 자동 초전도를 일으켜요.'
    },
    eclipse: {
      name: '일식황제', title: '에클립스', req: ['light', 'dark'], baseType: 'dark', dmgMul: 1.0, exCd: 4.0,
      colors: ['#FACC15', '#C026D3'], short: '[EX] 전체 사거리 · 초궁극기 + 자동 일식 반응',
      desc: '[EX] 빛과 어둠의 전설이 하나로! 전체 맵 일식 종말이 빛·어둠을 동시에 때려 자동 일식 폭주를 일으켜요.'
    }
  };
  const MYTHIC_KEYS = ['solaris', 'valkyr', 'eclipse'];

  /* ── v4: 원소별 사거리 차별화 (타일 중심→트랙 최대 거리 기준 GEO_BASE_RANGE = 불 사거리) ──
     불 = 가장 짧음(1.00, 대신 넓은 스플래시) · 얼음 1.10 · 어둠 1.15 · 풀 1.22 · 빛 1.36 · 번개 1.48 · 물 1.70 (초장거리 저격)
     모든 원소가 랭크 1에서도 24칸 전부 트랙에 닿도록 GEO_BASE_RANGE = 최대근접거리 × 1.12 + 6 으로 잡는다 → 죽은 칸 없음 */
  const ARCH_RANGE = { fire: 1.00, ice: 1.10, dark: 1.15, grass: 1.22, light: 1.36, lightning: 1.48, water: 1.70 };
  /* 6단계 사거리 배율: 일반 1.00 → 희귀 1.07 → 특별 1.14 → 영웅 1.24 → 전설 1.42 (거의 전 트랙) / EX = 전체 맵 */
  const RANK_RANGE = [1.00, 1.07, 1.14, 1.24, 1.42];
  function unitRange(type, grade, mythic) {
    if (mythic) return Math.hypot(W, H) + 400;     // EX = 전체 맵 사거리
    const gm = RANK_RANGE[clamp(grade | 0, 0, 4)];
    return GEO_BASE_RANGE * (ARCH_RANGE[type] || 1) * gm;
  }
  function rangeOf(u) { return unitRange(u.type, u.grade, !!u.mythic); }

  /* ── v4: 보스 격파 보상 등급 (일반/희귀/영웅/전설) ──
     같은 증강이라도 등급에 따라 수치가 차등 지급된다 (예: EX 피해 일반 +5% ~ 전설 +35%) */
  const AUG_TIERS = [
    { key: 'common', name: '일반', color: '#94A3B8', badge: '#475569', rank: 1 },
    { key: 'rare',   name: '희귀', color: '#38BDF8', badge: '#0369A1', rank: 2 },
    { key: 'hero',   name: '영웅', color: '#FB7185', badge: '#9F1239', rank: 3 },
    { key: 'legend', name: '전설', color: '#FBBF24', badge: '#B45309', rank: 4 }
  ];
  const AUG_TIER_MAP = { common: AUG_TIERS[0], rare: AUG_TIERS[1], hero: AUG_TIERS[2], legend: AUG_TIERS[3] };
  const AUGMENTS = {
    aspd:     { name: '전체 공속', short: '공속', color: '#0284C7', max: 4, vals: { common: 6, rare: 10, hero: 16, legend: 25 },
      desc: function (v) { return '모든 슬라임의 공격 속도 +' + v + '%'; } },
    reaction: { name: '원소 반응 피해', short: '반응', color: '#DB2777', max: 4, vals: { common: 12, rare: 20, hero: 32, legend: 50 },
      desc: function (v) { return '증기 폭발·초전도·일식 폭주 등 원소 반응 피해 +' + v + '%'; } },
    crit:     { name: '치명타 확률', short: '치명', color: '#B45309', max: 3, vals: { common: 3, rare: 5, hero: 8, legend: 12 },
      desc: function (v) { return '모든 공격의 치명타 확률 +' + v + '%p'; } },
    gold:     { name: '웨이브 골드', short: '골드', color: '#92700A', max: 4, vals: { common: 10, rare: 16, hero: 26, legend: 40 },
      desc: function (v) { return '적 처치·웨이브 클리어 골드 +' + v + '%'; } },
    discount: { name: '소환 할인', short: '할인', color: '#15803D', max: 3, vals: { common: 4, rare: 6, hero: 10, legend: 15 },
      desc: function (v) { return '슬라임 소환 비용 -' + v + '%'; } },
    mythic:   { name: 'EX 피해', short: 'EX', color: '#7C3AED', max: 4, vals: { common: 5, rare: 10, hero: 20, legend: 35 },
      desc: function (v) { return '[EX] 유닛의 공격력 +' + v + '%'; } }
  };
  const AUG_KEYS = Object.keys(AUGMENTS);
  /* 보스 웨이브(전역 웨이브 n)에 따른 등급 확률 가중치 — 웨이브가 높을수록 고등급 확률 ↑ */
  function augTierWeights(n) {
    const t = Math.min(48, Math.max(1, n));
    return [
      { key: 'common', w: Math.max(8, 60 - t * 1.15) },
      { key: 'rare',   w: 30 },
      { key: 'hero',   w: 4 + t * 0.55 },
      { key: 'legend', w: 1 + t * 0.25 }
    ];
  }
  function rollAugTier(n) {
    const ws = augTierWeights(n);
    let tot = 0; for (const w of ws) tot += w.w;
    let r = Math.random() * tot;
    for (const w of ws) { r -= w.w; if (r < 0) return w.key; }
    return 'common';
  }

  /* ───────────────────────── v8: 유물(Relic) 시스템 ─────────────────────────
     · 탄별 10W·20W·30W·40W 클리어마다 아직 없는 유물 중 중복 없는 3장 후보 → 1개 선택.
     · 유물은 해당 판(run) 안에서 누적 적용된다. 상태는 메모리(S.relics)에만 두고
       새 게임 · [다시 하기] · [처음 화면] 시 초기화한다 (새 localStorage 키 0).
     · 일일 도전 10W 돌파는 첫 클리어 보상(dailyClear)이 우선이라 유물 모달을 띄우지 않는다. */
  const RELIC_STEP = 10;
  const RELICS = {
    flame_ring:     { key: 'flame_ring',     icon: '🔥', name: '불꽃의 반지', short: '불꽃', color: '#F97316',
      summary: '불 원소 슬라임 공격력 +20%', desc: '불 원소 슬라임의 공격 피해가 20% 강해져요.' },
    frost_shard:    { key: 'frost_shard',    icon: '❄️', name: '서리의 조각', short: '서리', color: '#60A5FA',
      summary: '얼음·물 둔화 효과 +20%', desc: '얼음·물 원소의 둔화(이동 속도 감소) 효과가 20% 강해져요.' },
    thunder_feather:{ key: 'thunder_feather',icon: '⚡', name: '천둥의 깃털', short: '천둥', color: '#FACC15',
      summary: '모든 슬라임 공격 속도 +12%', desc: '모든 슬라임의 공격 속도가 12% 빨라져요.' },
    golden_scale:   { key: 'golden_scale',   icon: '⚖️', name: '황금 저울',   short: '저울', color: '#F59E0B',
      summary: '적 처치·웨이브 골드 +20%', desc: '적 처치와 웨이브 클리어로 얻는 골드가 20% 늘어요.' },
    guardian_charm: { key: 'guardian_charm', icon: '🛡️', name: '수호의 부적', short: '수호', color: '#38BDF8',
      summary: '기지 최대 체력 +5 · 즉시 +5 회복', desc: '기지 최대 체력이 5 늘고 지금 체력도 5 회복해요.' },
    hunter_eye:     { key: 'hunter_eye',     icon: '🎯', name: '사냥꾼의 눈', short: '사냥', color: '#34D399',
      summary: '치명타 확률 +12%p', desc: '모든 공격의 치명타 확률이 12%p 올라가요.' },
    mana_crystal:   { key: 'mana_crystal',   icon: '💠', name: '마나의 결정', short: '마나', color: '#22D3EE',
      summary: '매 웨이브 시작 시 골드 +12', desc: '새 웨이브가 시작될 때마다 골드를 12 더 받아요.' },
    element_amp:    { key: 'element_amp',    icon: '🔮', name: '원소 증폭기', short: '증폭', color: '#A78BFA',
      summary: '원소 시너지 공격력 보너스 +20%', desc: '원소 시너지로 얻는 공격력 보너스가 20% 커져요.' },
    life_spring:    { key: 'life_spring',    icon: '🌿', name: '생명의 샘',   short: '생명', color: '#4ADE80',
      summary: '웨이브 클리어마다 기지 체력 +1', desc: '웨이브를 클리어할 때마다 기지 체력이 1 회복돼요(최대 체력까지).' },
    giant_fang:     { key: 'giant_fang',     icon: '🦷', name: '거인의 송곳니', short: '송곳', color: '#FB7185',
      summary: '치명타 피해 +40%', desc: '치명타 공격의 피해량이 40% 커져요.' }
  };
  const RELIC_KEYS = Object.keys(RELICS);
  const RELIC_MAP = RELICS;
  function hasRelic(id) { return S.relics.indexOf(id) >= 0; }
  function resetRelics() {
    S.relics = []; S.relicOffer = null; S.relicWave = 0; S.relicPending = false;
  }
  function rollRelicOffer() {
    const pool = RELIC_KEYS.filter(function (k) { return S.relics.indexOf(k) < 0; });
    if (!pool.length) { S.relicOffer = null; return null; }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    S.relicOffer = pool.slice(0, Math.min(3, pool.length));
    return S.relicOffer;
  }
  function offerRelic(n) {
    if (S.relicWave === n) return false;
    S.relicWave = n;
    S.relicPending = false;
    rollRelicOffer();
    if (!S.relicOffer || !S.relicOffer.length) return false;
    /* 보스 격파 증강 모달이 먼저 열려 있으면 그 선택이 끝난 뒤 applyAugment에서 이어서 연다 */
    if (modal && modal.kind === 'augment') { S.relicPending = true; return true; }
    openRelicModal();
    return true;
  }
  function openRelicModal() {
    if (!S.relicOffer || !S.relicOffer.length) return;
    openModal({
      kind: 'relic', closable: false, cls: 'relic',
      html: function () {
        const cards = S.relicOffer.map(function (id) {
          const r = RELICS[id];
          if (!r) return '';
          return '<button class="relic-card" data-act="relic" data-arg="' + r.key + '" style="--rc:' + r.color + '" aria-label="' + r.name + ' — ' + r.summary + '">' +
            '<span class="relic-ic" aria-hidden="true">' + r.icon + '</span>' +
            '<span class="relic-body"><span class="relic-name">' + r.name + '</span>' +
            '<span class="relic-sum">' + r.summary + '</span>' +
            '<span class="relic-desc">' + r.desc + '</span></span>' +
            '<span class="relic-pick">획득</span></button>';
        }).join('');
        return '<div id="relicModal" class="relic-modal">' +
          '<div class="sheet-head"><h2>💎 유물 선택</h2></div>' +
          '<p class="relic-sub">웨이브 ' + localWave(S.wave) + ' 클리어 보상! 이번 판에서 계속 적용되는 <b>유물 1개</b>를 골라요.</p>' +
          '<div class="relic-list">' + cards + '</div>' +
          '<p class="fine">이미 가진 유물은 다시 나오지 않아요 · 유물은 이번 판에서만 유지되고 새 게임·다시 하기·처음 화면에서 초기화돼요.</p>' +
          '</div>';
      },
      onAction: function (act, arg) {
        if (act === 'relic') applyRelic(arg);
      }
    });
  }
  function applyRelic(id) {
    const r = RELICS[id];
    if (!r || hasRelic(id)) return false;
    S.relics.push(id);
    S.relicOffer = null;
    S.relicPending = false;
    if (id === 'guardian_charm') {
      S.maxLives = maxLives();
      S.lives = Math.min(S.maxLives, S.lives + 5);
    }
    SFX.power();
    celebrate(20, [r.color, '#FFE27A', '#FFFFFF']);
    toast('유물 획득: ' + r.icon + ' ' + r.name + ' — ' + r.summary, 2800);
    if (modal && modal.kind === 'relic') closeModal({ silent: true });
    renderRelicBar();
    syncHUD();
    return true;
  }
  function openRelicInfo() {
    if (!S.relics.length) return;
    openModal({
      kind: 'relicinfo', closable: true, cls: 'relicinfo-sheet',
      html: function () {
        let rows = '';
        for (const id of S.relics) {
          const r = RELICS[id];
          if (!r) continue;
          rows += '<div class="relic-info-row" style="--rc:' + r.color + '">' +
            '<span class="relic-ic" aria-hidden="true">' + r.icon + '</span>' +
            '<div class="relic-info-body"><div class="relic-info-name">' + r.name + '</div>' +
            '<div class="relic-info-desc">' + r.summary + ' — ' + r.desc + '</div></div></div>';
        }
        return '<div class="sheet-head"><h2>💎 보유 유물</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<p class="muted">이번 판에서 적용 중인 유물 ' + S.relics.length + '개 · 새 게임·다시 하기·처음 화면에서 초기화돼요.</p>' +
          '<div class="relic-info-list">' + rows + '</div>' +
          '<p class="fine">유물은 10웨이브를 클리어할 때마다 아직 없는 것 중 3장 중 1개를 고를 수 있어요.</p>';
      }
    });
  }
  let relicBarSig = '';
  function renderRelicBar() {
    const bar = $('relicBar');
    if (!bar) return;
    const inRun = S.phase === 'playing' || S.phase === 'intermission';
    const show = inRun && S.relics.length > 0;
    if (bar.hidden !== !show) { bar.hidden = !show; relicBarSig = ''; if (!show) bar.innerHTML = ''; fitCanvas(); }
    if (!show) return;
    const sig = S.relics.join(',');
    if (sig === relicBarSig) return;
    relicBarSig = sig;
    let html = '<span class="relic-bar-lbl">유물</span>';
    for (const id of S.relics) {
      const r = RELICS[id];
      if (!r) continue;
      html += '<button class="relic-chip" data-relic="' + id + '" style="--rc:' + r.color + '" aria-label="' + r.name + ' — ' + r.summary + ' (탭해서 보유 유물 목록 보기)">' +
        '<span class="relic-chip-ic" aria-hidden="true">' + r.icon + '</span><b>' + r.short + '</b></button>';
    }
    html += '<span class="relic-bar-cnt">' + S.relics.length + '</span>';
    bar.innerHTML = html;
  }

  /* 영구 메타 성장 (황금 젬 · localStorage 저장) */
  const META_UPG = {
    startGold: {
      name: '시작 골드', max: 10, base: 6, growth: 1.5,
      cur: (lv) => '시작 골드 ' + (30 + lv * 15),
      next: (lv) => '시작 골드 ' + (30 + (lv + 1) * 15)
    },
    atk: {
      name: '기본 공격력', max: 12, base: 8, growth: 1.5,
      cur: (lv) => '공격력 +' + (lv * 5) + '%',
      next: (lv) => '공격력 +' + ((lv + 1) * 5) + '%'
    },
    critDmg: {
      name: '치명타 피해', max: 10, base: 8, growth: 1.5,
      cur: (lv) => '치명타 피해 ' + Math.round((2 + lv * 0.15) * 100) + '%',
      next: (lv) => '치명타 피해 ' + Math.round((2 + (lv + 1) * 0.15) * 100) + '%'
    },
    reaction: {
      name: '원소 반응 배율', max: 10, base: 8, growth: 1.55,
      cur: (lv) => '반응 피해 +' + (lv * 10) + '%',
      next: (lv) => '반응 피해 +' + ((lv + 1) * 10) + '%'
    }
  };
  const META_KEYS = ['startGold', 'atk', 'critDmg', 'reaction'];

  /* 운빨 룰렛 (골드 50 or RV 체험 1회) */
  /* v4: EX 희소성 상향 — 룰렛 비용 50→60, 즉시 영웅 6%→4% */
  const WHEEL_COST = 60;
  const WHEEL_SEGS = [
    { key: 'miss', label: '꽝', color: '#64748B', dark: '#475569', weight: 26 },
    { key: 'gold', label: '골드 대박', color: '#F59E0B', dark: '#B45309', weight: 20 },
    { key: 'rare', label: '즉시 희귀', color: '#38BDF8', dark: '#0369A1', weight: 22 },
    { key: 'special', label: '즉시 특별', color: '#A855F7', dark: '#6B21A8', weight: 14 },
    { key: 'hero', label: '즉시 영웅', color: '#F43F5E', dark: '#9F1239', weight: 4 },
    { key: 'gem',  label: '젬 +3', color: '#22C55E', dark: '#15803D', weight: 14 }
  ];

  /* 협동 모드: 플레이어 1탭 신호 */
  const SIGNALS = [
    { key: 'fire',  label: '불 필요!',  reply: '불 조달 중!',  tip: '루나AI가 불 원소를 우선 소환해요' },
    { key: 'water', label: '물 쏴줘!',  reply: '물 준비 완료!', tip: '루나AI가 물 원소를 우선 소환해요' },
    { key: 'cheer', label: '파이팅!',   reply: '파이팅!',       tip: '루나AI가 잠시 더 빠르게 움직여요' }
  ];
  const AI_SLOTS = 8, AI_COLS = 4;

  /* 등급 6단계: 일반(0) → 희귀(1) → 특별(2) → 영웅(3) → 전설(4·정령왕) → EX(5·융합)
     목표 DPS 배율: 1.0× → 2.2× → 4.6× → 9.5× → 21× → 52×  (mult = dps × cdMul) */
  const GRADES = [
    { name: '일반', short: '일', mark: '●', dps: 1.0,  cdMul: 1.00, mult: 1.00,  color: '#94A3B8', badge: '#475569', rim: '#A9B8CE' },
    { name: '희귀', short: '희', mark: '●●', dps: 2.2,  cdMul: 0.98, mult: 2.156, color: '#38BDF8', badge: '#0369A1', rim: '#38BDF8' },
    { name: '특별', short: '특', mark: '★', dps: 4.6,  cdMul: 0.96, mult: 4.416, color: '#C084FC', badge: '#7E22CE', rim: '#C084FC' },
    { name: '영웅', short: '영', mark: '✦', dps: 9.5,  cdMul: 0.94, mult: 8.93, color: '#FB7185', badge: '#9F1239', rim: '#FB7185' },
    { name: '전설', short: '전', mark: 'crown', dps: 21.0, cdMul: 0.92, mult: 19.32, color: '#FBBF24', badge: '#B45309', rim: '#FBBF24' },
    { name: 'EX',  short: 'EX', mark: '✦', dps: 52.0, cdMul: 0.90, mult: 46.8, color: '#F0ABFC', badge: '#7C3AED', rim: '#F0ABFC' }
  ];
  const MAX_GRADE = 5;   // 0..5 = 일반·희귀·특별·영웅·전설·EX (랭크 1..6)
  const LUCKY_CHANCE = 0.06; // v4: 0.12 → 0.06 (희소성 상향). 두 단계 점프는 일반(0)·희귀(1)에서만, 그 위는 1단계
  /* ── v4: EX 각성·전설 각성 난이도 상향 ── */
  const LEGEND_COST = 120;     // 영웅(3) 2체 → 전설(4) 각성 비용 (골드)
  const EX_COST = 500;         // EX 융합 골드 제물
  const EX_SOULS = 1;          // EX 융합 정령핵 (보스 격파로 획득)
  const MAX_UNIT_LV = 5;       // 개별 유닛 업그레이드 최대 레벨
  const UNIT_LV_ATK = 0.20;    // 레벨당 공격력 +20%
  const UNIT_LV_ASPD = 0.05;   // 레벨당 공격속도 +5%
  function unitUpgCost(u) {
    const base = 40 + 35 * (u.grade || 0);
    return Math.round((base * Math.pow(1.55, u.lv || 0)) / 5) * 5;
  }
  function legendMergeCost() { return LEGEND_COST; }

  /* ── v4: 몬스터 도감 (일반 · 특수 패턴 · 원소 상성 · 보스) ──
     kind 필드: r(반지름) speed(속도) hpMul(체력 배율) lives(기지 피해) reward(골드) burst(파편색)
     armor(피해 감소 0~1) · regen(초당 최대HP 회복 비율) · shield(최대HP 대비 보호막) · split(처치 시 분열 수)
     weak/resist(약점/저항 원소) · boss(보스 여부) · soul(격파 시 정령핵) */
  const KIND = {
    rock:     { name: '바위',       r: 13, speed: 44,  hpMul: 1.00, lives: 1, burst: '#B9BEC8', reward: function (n) { return 2 + Math.floor(n / 3); } },
    slime:    { name: '그림자 젤리', r: 11, speed: 62,  hpMul: 0.65, lives: 1, burst: '#8A94A8', reward: function (n) { return 2 + Math.floor(n / 4); } },
    dust:     { name: '먼지',       r: 8,  speed: 86,  hpMul: 0.42, lives: 1, burst: '#E2C18B', reward: function (n) { return 1 + Math.floor(n / 5); } },
    runner:   { name: '질풍 늑대',   r: 11, speed: 112, hpMul: 0.58, lives: 1, burst: '#F59E0B', reward: function (n) { return 2 + Math.floor(n / 4); } },
    tanker:   { name: '장갑 거북',   r: 17, speed: 30,  hpMul: 2.40, lives: 1, burst: '#64748B', armor: 0.35, reward: function (n) { return 4 + Math.floor(n / 2); } },
    splitter: { name: '분열 젤리',   r: 14, speed: 46,  hpMul: 1.50, lives: 1, burst: '#22C55E', split: 2, reward: function (n) { return 3 + Math.floor(n / 3); } },
    mini:     { name: '미니 젤리',   r: 7,  speed: 94,  hpMul: 0.30, lives: 1, burst: '#86EFAC', reward: function () { return 1; } },
    regen:    { name: '재생 수정',   r: 13, speed: 38,  hpMul: 1.90, lives: 1, burst: '#34D399', regen: 0.035, reward: function (n) { return 3 + Math.floor(n / 3); } },
    shield:   { name: '실드 골렘',   r: 15, speed: 34,  hpMul: 1.40, lives: 1, burst: '#38BDF8', shield: 0.6, reward: function (n) { return 4 + Math.floor(n / 3); } },
    ember:    { name: '불꽃 정령',   r: 11, speed: 52,  hpMul: 0.90, lives: 1, burst: '#EF4444', weak: 'water',     resist: 'fire',      reward: function (n) { return 3 + Math.floor(n / 4); } },
    tide:     { name: '물결 정령',   r: 11, speed: 52,  hpMul: 0.90, lives: 1, burst: '#3B82F6', weak: 'lightning', resist: 'water',     reward: function (n) { return 3 + Math.floor(n / 4); } },
    frost:    { name: '서리 정령',   r: 11, speed: 52,  hpMul: 0.90, lives: 1, burst: '#93C5FD', weak: 'fire',      resist: 'ice',       reward: function (n) { return 3 + Math.floor(n / 4); } },
    volt:     { name: '번개 정령',   r: 11, speed: 52,  hpMul: 0.90, lives: 1, burst: '#FDE047', weak: 'ice',       resist: 'lightning', reward: function (n) { return 3 + Math.floor(n / 4); } },
    shade:    { name: '그림자 정령', r: 11, speed: 52,  hpMul: 1.00, lives: 1, burst: '#A855F7', weak: 'light',     resist: 'dark',      reward: function (n) { return 4 + Math.floor(n / 4); } },
    boss:     { name: '거대 바위',   r: 25, speed: 28,  hpMul: 11,   lives: 3, burst: '#FF8A5B', boss: true, soul: 1, reward: function (n) { return 24 + n * 3; } },
    midboss1: { name: '바위 골렘',   r: 26, speed: 25,  hpMul: 15,   lives: 2, burst: '#94A3B8', boss: true, soul: 1, armor: 0.30, shield: 0.25, reward: function (n) { return 34 + n * 4; } },
    midboss2: { name: '수정 히드라', r: 26, speed: 25,  hpMul: 15,   lives: 2, burst: '#34D399', boss: true, soul: 1, regen: 0.03, split: 2, reward: function (n) { return 34 + n * 4; } },
    midboss3: { name: '미로 수호자', r: 26, speed: 25,  hpMul: 16,   lives: 2, burst: '#38BDF8', boss: true, soul: 1, shield: 0.5, weak: 'lightning', reward: function (n) { return 36 + n * 4; } },
    king:     { name: '대왕 슬라임', r: 32, speed: 21,  hpMul: 22,   lives: 5, burst: '#FF6B6B', boss: true, soul: 2, shield: 0.35, reward: function (n) { return 60 + n * 5; } },
    king2:    { name: '심연 대왕',   r: 32, speed: 21,  hpMul: 22,   lives: 5, burst: '#A855F7', boss: true, soul: 2, regen: 0.025, weak: 'light', reward: function (n) { return 60 + n * 5; } },
    king3:    { name: '미로 대왕',   r: 32, speed: 21,  hpMul: 23,   lives: 5, burst: '#0EA5E9', boss: true, soul: 2, armor: 0.25, shield: 0.4, reward: function (n) { return 64 + n * 5; } }
  };
  const BOSS_KINDS = ['boss', 'midboss1', 'midboss2', 'midboss3', 'king', 'king2', 'king3'];
  const ELEM_MOB_KEYS = ['ember', 'tide', 'frost', 'volt', 'shade'];

  /* ── v6: 보스 기믹 3종 — 보스 웨이브(5W→쉴드, 10W→소환, 15W→강인함 …)마다 순서대로 순환 ──
     shield  : 최대 체력의 18% 에너지 쉴드 전개, 파괴 후 9초마다 재전개 (쉴드 바 별도 표시 · 파괴 연출)
     summon  : 7초마다 보스 주변에 미니 젤리 소환 (보스 위치 기준 뒤쪽 트랙에 스폰 + 소환 고리 이펙트)
     slowres : 둔화·속박의 강도와 지속 시간을 75% 경감 (강인함 배지 표시) */
  const GIM_SHIELD_FRAC = 0.18;
  const GIM_SHIELD_CD = 9;
  const GIM_SUMMON_CD = 7;
  const GIM_SUMMON_FIRST = 4;
  const GIM_SLOW_RES = 0.75;
  const BOSS_GIM = {
    shield:  { key: 'shield',  icon: '🛡️', short: '쉴드', name: '에너지 쉴드', color: '#38BDF8',
               desc: '최대 체력의 18% 쉴드를 두르고, 부순 뒤 9초마다 다시 전개해요' },
    summon:  { key: 'summon',  icon: '👥', short: '소환', name: '미니 소환', color: '#C084FC',
               desc: '7초마다 보스 주변에 미니 젤리를 소환해요' },
    slowres: { key: 'slowres', icon: '🧊', short: '강인', name: '강인함', color: '#60A5FA',
               desc: '둔화·속박의 강도와 지속 시간을 75% 경감해요' }
  };
  const GIM_ROT = ['shield', 'summon', 'slowres'];
  function bossGimmick(kind, wave) {
    const k = KIND[kind];
    if (!k || !k.boss) return null;
    /* 탄(스테이지)마다 지역 웨이브 기준으로 순환: 5W=쉴드 · 10W=소환 · 15W=강인함 … */
    const lw = ((Math.max(1, wave) - 1) % STAGE_LEN) + 1;
    const idx = Math.floor(lw / 5) - 1;
    return GIM_ROT[idx % 3];
  }

  /* ───────────────────────── v9: 몬스터·보스 도감 & 상성 가이드 ─────────────────────────
     · 실제 게임에 등장하는 모든 일반·특수 몬스터 14종 + 보스 7종 + 보스 기믹 3종 = 24종.
     · 조우(seen)와 처치 횟수(kills)는 단일 키 JSON(pd.enemyCodex)에 누적한다:
         { kills: { id: count }, seen: { id: 1 }, claimed: [보상 id] }
       값이 깨져 있어도 안전한 빈 도감으로 폴백하고, 기존 세이브 키는 건드리지 않는다.
     · 진입: 타이틀 [📘 도감](#btnTitleCodex) · 인게임 상단 [조합·원소 도감] 모달의 [몬스터·보스 도감] 버튼.
     · 첫 도감 5종 발견 💎+30 · 전체 24종 발견 💎+100 — 각 1회 수령(claimed 배열). */
  const CODEX_SAVE_KEY = 'pd.enemyCodex';
  const CODEX_TABS = [
    { key: 'mon', label: '일반·특수 몬스터' },
    { key: 'boss', label: '보스·기믹' }
  ];
  const CODEX_MON = [
    { id: 'rock',     icon: '🪨', color: '#94A3B8', traits: ['기본형'],
      rec: ['fire', 'lightning'], desc: '가장 흔한 기본 몬스터예요. 1웨이브부터 무리 지어 와요.',
      hint: '1웨이브부터 무리 지어 오는 기본 몬스터' },
    { id: 'slime',    icon: '🟣', color: '#8A94A8', traits: ['무리형'],
      rec: ['fire', 'lightning'], desc: '작고 약하지만 숫자로 밀려와요. 광역 스플래시·연쇄 번개가 잘 통해요.',
      hint: '작고 약한 몸으로 숫자로 밀려오는 젤리' },
    { id: 'dust',     icon: '🌫️', color: '#E2C18B', traits: ['매우 빠름'],
      rec: ['water', 'grass'], desc: '가장 빠르게 달려요. 물·풀의 둔화로 발을 묶어 두면 잡기 쉬워요.',
      hint: '바람처럼 스쳐 가는 아주 빠른 먼지' },
    { id: 'runner',   icon: '🐺', color: '#F59E0B', traits: ['빠름'],
      rec: ['water', 'grass', 'ice'], desc: '빠른 속도로 달려와요. 둔화(물·풀·얼음)로 발을 묶어요.',
      hint: '질풍처럼 달려오는 빠른 늑대' },
    { id: 'splitter', icon: '🟢', color: '#22C55E', traits: ['분열 ×2'],
      rec: ['fire', 'lightning'], desc: '잡으면 미니 젤리 2마리로 갈라져요. 스플래시·연쇄로 함께 정리해요.',
      hint: '잡으면 둘로 갈라지는 젤리' },
    { id: 'tanker',   icon: '🐢', color: '#64748B', traits: ['장갑 35%'],
      rec: ['fire', 'ice'], desc: '장갑으로 받는 피해를 35% 줄여요. 불+얼음(융해)으로 장갑을 무시하세요.',
      hint: '단단한 등껍질로 피해를 줄여 받는 거북' },
    { id: 'regen',    icon: '💠', color: '#34D399', traits: ['재생 3.5%/초'],
      rec: ['lightning', 'dark'], desc: '가만두면 체력을 스스로 회복해요. 높은 단일 화력으로 빨리 녹이세요.',
      hint: '스스로 체력을 회복하는 수정' },
    { id: 'shield',   icon: '🔷', color: '#38BDF8', traits: ['보호막 60%'],
      rec: ['fire', 'ice'], desc: '체력보다 먼저 보호막(최대 HP의 60%)이 공격을 흡수해요. 융해(불+얼음)가 보호막에 추가 피해를 줘요.',
      hint: '보호막을 두른 돌 골렘' },
    { id: 'ember',    icon: '🔥', color: '#EF4444', traits: ['불 저항'],
      rec: ['water'], desc: '불 공격은 ×0.5로 줄어들어요. 물이 약점(×1.6)!',
      hint: '불꽃을 두르고 불을 견디는 정령' },
    { id: 'tide',     icon: '💧', color: '#3B82F6', traits: ['물 저항'],
      rec: ['lightning'], desc: '물 공격은 ×0.5로 줄어들어요. 번개가 약점(×1.6)!',
      hint: '물결을 두르고 물을 견디는 정령' },
    { id: 'frost',    icon: '❄️', color: '#93C5FD', traits: ['얼음 저항'],
      rec: ['fire'], desc: '얼음 공격은 ×0.5로 줄어들어요. 불이 약점(×1.6)!',
      hint: '서리로 몸을 감싼 정령' },
    { id: 'volt',     icon: '⚡', color: '#FDE047', traits: ['번개 저항'],
      rec: ['ice'], desc: '번개 공격은 ×0.5로 줄어들어요. 얼음이 약점(×1.6)!',
      hint: '스파크를 튀기며 번개를 견디는 정령' },
    { id: 'shade',    icon: '🌑', color: '#A855F7', traits: ['어둠 저항'],
      rec: ['light'], desc: '어둠 공격은 ×0.5로 줄어들어요. 빛이 약점(×1.6)!',
      hint: '그림자 속에 숨어드는 정령' },
    { id: 'mini',     icon: '🔹', color: '#86EFAC', traits: ['초고속', '분열·소환'],
      rec: ['fire', 'lightning'], desc: '분열하거나 소환된 아주 작은 젤리. 체력이 낮아 스플래시·연쇄에 잘 쓸려요.',
      hint: '분열이나 소환으로 태어나는 아주 작은 젤리' }
  ];
  const CODEX_BOSS = [
    { id: 'boss',     icon: '⛰️', color: '#FF8A5B', traits: ['보스', '기지 피해 3'],
      rec: ['fire', 'lightning'], desc: '탄의 5·15·25·35·45W 보스 웨이브에 등장해요. 기지에 닿으면 체력 3을 잃어요.',
      hint: '5웨이브마다 찾아오는 첫 번째 보스' },
    { id: 'midboss1', icon: '🗿', color: '#94A3B8', traits: ['중간 보스', '장갑 30%', '보호막 25%'],
      rec: ['fire', 'ice'], desc: '1탄 10·20·30·40W 중간 보스. 장갑과 보호막을 함께 두르고 있어 융해(불+얼음)가 잘 통해요.',
      hint: '1탄 중간 보스 — 장갑과 보호막을 두른 골렘' },
    { id: 'midboss2', icon: '🐉', color: '#34D399', traits: ['중간 보스', '재생 3%/초', '분열 ×2'],
      rec: ['lightning', 'dark'], desc: '2탄 10·20·30·40W 중간 보스. 초당 체력 3%를 회복하고, 잡으면 미니 젤리로 갈라져요.',
      hint: '2탄 중간 보스 — 스스로 회복하고 갈라지는 히드라' },
    { id: 'midboss3', icon: '🧿', color: '#38BDF8', traits: ['중간 보스', '보호막 50%', '번개 약점'],
      rec: ['lightning'], desc: '3탄 10·20·30·40W 중간 보스. 보호막이 두껍지만 번개가 약점(×1.6)!',
      hint: '3탄 중간 보스 — 두꺼운 보호막을 두른 수호자' },
    { id: 'king',     icon: '👑', color: '#FF6B6B', traits: ['최종 보스', '보호막 35%', '정령핵 2'],
      rec: ['fire', 'ice'], desc: '1탄 50W 최종 대왕 보스. 보호막 35%, 기지 피해 5. 융해(불+얼음)로 보호막을 뚫어요.',
      hint: '1탄 50W 최종 대왕 보스' },
    { id: 'king2',    icon: '🐙', color: '#A855F7', traits: ['최종 보스', '재생 2.5%/초', '빛 약점'],
      rec: ['light'], desc: '2탄 50W 최종 대왕 보스. 초당 2.5% 재생하고 빛이 약점(×1.6)!',
      hint: '2탄 50W 최종 대왕 보스' },
    { id: 'king3',    icon: '🌀', color: '#0EA5E9', traits: ['최종 보스', '장갑 25%', '보호막 40%'],
      rec: ['fire', 'ice'], desc: '3탄 50W 최종 대왕 보스. 장갑 25%와 보호막 40%를 함께 두르고 있어요.',
      hint: '3탄 50W 최종 대왕 보스' }
  ];
  /* 보스 기믹 3종(쉴드·소환·강인함) — 처치 수 = 그 기믹을 단 보스를 잡은 횟수 */
  const CODEX_GIM = [
    { id: 'gim_shield', gim: 'shield', icon: '🛡️', color: '#38BDF8', name: '에너지 쉴드', tag: '쉴드',
      traits: ['5·20·35W 보스', '쉴드 18%'], rec: ['fire', 'ice'],
      desc: '최대 체력의 18% 쉴드를 두르고, 부순 뒤 9초마다 다시 전개해요. 융해(불+얼음)는 보호막에 +25~50% 추가 피해!',
      hint: '5웨이브마다 번갈아 찾아오는 보스 기믹' },
    { id: 'gim_summon', gim: 'summon', icon: '👥', color: '#C084FC', name: '미니 소환', tag: '소환',
      traits: ['10·25·40W 보스', '7초마다 소환'], rec: ['fire', 'lightning'],
      desc: '4초 뒤 첫 소환, 그다음 7초마다 보스 주변에 미니 젤리 2~4마리를 불러내요. 화염 스플래시·번개 연쇄로 함께 정리하세요.',
      hint: '보스가 미니 젤리를 불러내는 기믹' },
    { id: 'gim_slowres', gim: 'slowres', icon: '🧊', color: '#60A5FA', name: '강인함', tag: '강인',
      traits: ['15·30·45W 보스', '둔화 75% 경감'], rec: ['lightning', 'dark'],
      desc: '둔화·속박의 강도와 지속 시간이 75% 줄어요. 둔화 대신 높은 단일 화력(번개·어둠)으로 잡으세요.',
      hint: '둔화와 속박을 거의 견뎌내는 기믹' }
  ];
  const CODEX_ALL = CODEX_MON.concat(CODEX_BOSS, CODEX_GIM);
  const CODEX_MAP = {};
  CODEX_ALL.forEach(function (e) {
    if (!e.name && KIND[e.id]) e.name = KIND[e.id].name;
    CODEX_MAP[e.id] = e;
  });
  const CODEX_REWARDS = [
    { id: 'found5', need: 5, gems: 30, icon: '🎁', short: '5종 발견', label: '첫 도감 5종 발견' },
    { id: 'all', need: CODEX_ALL.length, gems: 100, icon: '🏆', short: '전체 발견', label: '전체 도감 완성' }
  ];
  const CODEX_REWARD_MAP = {};
  CODEX_REWARDS.forEach(function (r) { CODEX_REWARD_MAP[r.id] = r; });
  /* 원소 상성·시너지 요약 카드 (폭풍·융해·장갑·보호막·둔화·약점 한눈에) */
  const CODEX_GUIDE = [
    { icon: '🌩️', name: '폭풍', need: '번개+물', tip: '둔화된 적을 번개로 치면 연쇄 폭발', color: '#0284C7' },
    { icon: '🌋', name: '융해', need: '불+얼음', tip: '장갑 무시 · 보호막에 추가 피해', color: '#F97316' },
    { icon: '🛡️', name: '장갑', need: '피해 감소', tip: '융해(불+얼음)나 약점 원소로 공략', color: '#64748B' },
    { icon: '🔵', name: '보호막', need: '먼저 흡수', tip: '융해(불+얼음) 공격이 +25~50%', color: '#0EA5E9' },
    { icon: '🐌', name: '둔화', need: '물·풀·얼음', tip: '느려진 적에게 폭풍 연쇄 폭발', color: '#16A34A' },
    { icon: '🎯', name: '약점 원소', need: '×1.6 피해', tip: '저항 원소는 ×0.5로 줄어요', color: '#D97706' }
  ];

  /* 도감 기록 상태 — 단일 키 JSON. 손상·타입 오류는 빈 도감으로 안전 폴백 */
  let codexMem = null, codexDirty = false, codexTimer = 0;
  function codexEmpty() { return { kills: {}, seen: {}, claimed: [] }; }
  function codexLoad() {
    const out = codexEmpty();
    let raw = '';
    try { raw = LS.get(CODEX_SAVE_KEY, ''); } catch (e) { return out; }
    if (!raw) return out;
    let o = null;
    try { o = JSON.parse(raw); } catch (e) { return out; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    if (o.kills && typeof o.kills === 'object' && !Array.isArray(o.kills)) {
      for (const k in o.kills) {
        if (!CODEX_MAP[k]) continue;
        const n = Math.floor(Number(o.kills[k]));
        if (Number.isFinite(n) && n > 0) out.kills[k] = Math.min(999999999, n);
      }
    }
    if (o.seen && typeof o.seen === 'object' && !Array.isArray(o.seen)) {
      for (const k in o.seen) if (CODEX_MAP[k] && o.seen[k]) out.seen[k] = 1;
    }
    if (Array.isArray(o.claimed)) {
      for (const c of o.claimed) if (typeof c === 'string' && CODEX_REWARD_MAP[c] && out.claimed.indexOf(c) < 0) out.claimed.push(c);
    }
    return out;
  }
  function codexState() { if (!codexMem) codexMem = codexLoad(); return codexMem; }
  function codexFlush() {
    if (codexTimer) { clearTimeout(codexTimer); codexTimer = 0; }
    if (!codexDirty || !codexMem) return false;
    codexDirty = false;
    LS.set(CODEX_SAVE_KEY, JSON.stringify({ kills: codexMem.kills, seen: codexMem.seen, claimed: codexMem.claimed }));
    return true;
  }
  function codexSchedule() {
    codexDirty = true;
    if (codexTimer) return;
    codexTimer = setTimeout(function () { codexTimer = 0; codexFlush(); }, 450);
  }
  /* 조우 기록 (처음 본 순간에만 저장 예약 — 적이 스폰될 때 호출) */
  function codexSeen(id) {
    if (!CODEX_MAP[id]) return false;
    const st = codexState();
    if (st.seen[id]) return false;
    st.seen[id] = 1;
    codexSchedule();
    return true;
  }
  /* 처치 기록 (+1) */
  function codexKill(id) {
    if (!CODEX_MAP[id]) return false;
    const st = codexState();
    st.kills[id] = Math.min(999999999, (st.kills[id] || 0) + 1);
    if (!st.seen[id]) st.seen[id] = 1;
    codexSchedule();
    return true;
  }
  function codexFoundCount(st) {
    const s = st || codexState();
    let n = 0;
    for (const e of CODEX_ALL) if (s.seen[e.id]) n++;
    return n;
  }
  function codexTotalKills(st) {
    const s = st || codexState();
    let n = 0;
    for (const k in s.kills) n += s.kills[k] || 0;
    return n;
  }
  function codexElBadge(elKey) {
    const t = TYPES[elKey], tr = TRAITS[elKey];
    if (!t) return '';
    return '<span class="cdx-el" style="--elc:' + t.color + '"><span class="cdx-el-ic" aria-hidden="true">' + (tr ? tr.icon : '') + '</span>' + t.el + '</span>';
  }
  function codexCardHtml(e, st) {
    const nm = e.name || (KIND[e.id] && KIND[e.id].name) || e.id;
    if (!st.seen[e.id]) {
      return '<div class="cdx-card unknown" data-eid="' + e.id + '" style="--ec:' + e.color + '" aria-label="미조우 몬스터 — ' + e.hint + '">' +
        '<div class="cdx-top"><span class="cdx-ic sil" aria-hidden="true">' + e.icon + '</span><span class="cdx-name">???</span><span class="cdx-kill none">미조우</span></div>' +
        '<div class="cdx-hint">힌트 · ' + e.hint + '</div></div>';
    }
    const kills = st.kills[e.id] || 0;
    const traits = (e.traits || []).map(function (t) { return '<span class="cdx-trait">' + t + '</span>'; }).join('');
    const recs = (e.rec || []).map(codexElBadge).join('');
    return '<div class="cdx-card found" data-eid="' + e.id + '" style="--ec:' + e.color + '" aria-label="' + nm + ' — 처치 ' + kills + '회">' +
      '<div class="cdx-top"><span class="cdx-ic" aria-hidden="true">' + e.icon + '</span><span class="cdx-name">' + nm + '</span>' +
      '<span class="cdx-kill">처치 <b>' + fmt(kills) + '</b></span></div>' +
      '<div class="cdx-traits">' + traits + '</div>' +
      '<div class="cdx-rec"><span class="cdx-rec-lbl">추천</span>' + recs + '</div>' +
      '<div class="cdx-desc">' + e.desc + '</div></div>';
  }
  let codexTab = 'mon';
  function codexTabEntries(tab) {
    return tab === 'boss' ? CODEX_GIM.concat(CODEX_BOSS) : CODEX_MON;
  }
  /* 보상 수령 (각 1회) — 조건 미달·중복 수령은 지급 0 */
  function codexClaim(id) {
    const r = CODEX_REWARD_MAP[id];
    if (!r) return false;
    const st = codexState();
    if (st.claimed.indexOf(r.id) >= 0) return false;
    if (codexFoundCount(st) < r.need) return false;
    st.claimed.push(r.id);
    codexDirty = true;
    codexFlush();
    addGems(r.gems);
    SFX.fanfare();
    celebrate(28, ['#FFD84D', '#7DD3FC', '#FFFFFF']);
    toast('📘 ' + r.label + ' 보상! 💎 황금 젬 +' + r.gems, 3000);
    syncHUD();
    return true;
  }
  function openCodex(tab) {
    if (tab === 'mon' || tab === 'boss') codexTab = tab;
    codexFlush();
    openModal({
      kind: 'codex', closable: true, cls: 'codex-sheet',
      html: function () {
        const st = codexState();
        const found = codexFoundCount(st);
        const total = CODEX_ALL.length;
        const pct = Math.round((found / total) * 100);
        const rewards = CODEX_REWARDS.map(function (r) {
          const got = st.claimed.indexOf(r.id) >= 0;
          const can = found >= r.need && !got;
          const cls = got ? 'done' : (can ? 'ready' : 'locked');
          const lbl = got ? '받음 ✓' : (can ? '받기 💎+' + r.gems : r.need + '종 발견 시');
          return '<button class="cdx-reward ' + cls + '" data-act="cdxclaim" data-arg="' + r.id + '" ' + (can ? '' : 'disabled') +
            ' aria-label="' + r.label + ' 보상 — 황금 젬 ' + r.gems + '">' +
            '<span class="cdx-rw-ic" aria-hidden="true">' + r.icon + '</span>' +
            '<span class="cdx-rw-txt"><b>' + r.short + '</b><i>' + lbl + '</i></span></button>';
        }).join('');
        const tabs = '<div class="tab-seg codex-tabs" role="tablist" aria-label="도감 분류">' + CODEX_TABS.map(function (t) {
          const on = codexTab === t.key;
          const cnt = codexTabEntries(t.key).length;
          return '<button class="seg-btn' + (on ? ' on' : '') + '" data-act="cdxtab" data-arg="' + t.key + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' +
            t.label + ' <span class="cdx-tab-cnt">' + cnt + '</span></button>';
        }).join('') + '</div>';
        const guide = '<div class="cdx-guide" role="group" aria-label="원소 상성 · 시너지 요약">' +
          '<div class="cdx-guide-head"><b>원소 상성 · 시너지 요약</b><span>카드의 추천 원소를 확인!</span></div>' +
          '<div class="cdx-guide-grid">' + CODEX_GUIDE.map(function (g) {
            return '<div class="cdx-guide-item" style="--gc:' + g.color + '">' +
              '<div class="cdx-gi-top"><span aria-hidden="true">' + g.icon + '</span><b>' + g.name + '</b><i>' + g.need + '</i></div>' +
              '<span class="cdx-gi-tip">' + g.tip + '</span></div>';
          }).join('') + '</div></div>';
        const list = codexTabEntries(codexTab).map(function (e) { return codexCardHtml(e, st); }).join('');
        return '<div class="sheet-head"><h2>📘 몬스터·보스 도감</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<div class="cdx-prog"><div class="cdx-prog-row"><span class="cdx-found">발견 <b>' + found + '</b> / ' + total + '종</span>' +
          '<span class="cdx-totkill">누적 처치 <b>' + fmt(codexTotalKills(st)) + '</b></span></div>' +
          '<div class="pbar' + (found >= total ? ' done' : '') + '"><i style="width:' + pct + '%"></i></div></div>' +
          '<div class="cdx-rewards">' + rewards + '</div>' +
          tabs + guide +
          '<div class="cdx-list" data-tab="' + codexTab + '">' + list + '</div>' +
          '<p class="fine">조우·처치 기록은 자동 저장돼요 · 아직 만나지 못한 몬스터는 실루엣과 힌트 1줄만 보여요.</p>';
      },
      onAction: function (act, arg) {
        if (act === 'cdxtab') {
          if (arg !== codexTab && (arg === 'mon' || arg === 'boss')) {
            codexTab = arg;
            refreshModal();
            sheet.scrollTop = 0;
          }
        } else if (act === 'cdxclaim') {
          if (codexClaim(arg)) refreshModal();
          else SFX.err();
        }
      }
    });
  }

  /* ── v4: 웨이브 체력 곡선 — 초반 긴장감 ↑, 후반 급상승(×1.11 가속) 제거 → 매끄러운 단일 지수 곡선 ──
     hpScale(n) = HP_BASE × HP_GROWTH^(n−1) × (1 + 0.025n + 0.0004n²)   (n = 전역 웨이브: 1탄 1~50, 2탄 51~100 …)
     연속 웨이브 배율은 1.21~1.22 사이에서 완만하게 변한다 (뜬금없는 점프 없음) */
  const HP_BASE = 30;
  const HP_GROWTH = 1.19;
  function hpScale(n) {
    const k = Math.max(1, n);
    return HP_BASE * Math.pow(HP_GROWTH, k - 1) * (1 + 0.025 * k + 0.0004 * k * k);
  }

  /* 영구 강화 (마나석) */
  const UPGRADES = {
    atk: {
      name: '공격력 강화', max: 20, base: 40, growth: 1.28,
      cur: (lv) => '공격력 +' + (lv * 8) + '%',
      next: (lv) => '공격력 +' + ((lv + 1) * 8) + '%'
    },
    discount: {
      name: '소환 할인', max: 10, base: 50, growth: 1.45,
      cur: (lv) => '소환 비용 -' + (lv * 4) + '%',
      next: (lv) => '소환 비용 -' + ((lv + 1) * 4) + '%'
    },
    crit: {
      name: '치명타', max: 10, base: 60, growth: 1.4,
      cur: (lv) => '치명타 ' + Math.round((0.05 + lv * 0.03) * 100) + '%',
      next: (lv) => '치명타 ' + Math.round((0.05 + (lv + 1) * 0.03) * 100) + '%'
    }
  };
  function upgLv(k) {
    return clamp(LS.num('pd.upg.' + k, 0), 0, UPGRADES[k].max);
  }
  function upgCost(u, lv) {
    return Math.round((u.base * Math.pow(u.growth, lv)) / 5) * 5;
  }
  function fieldCost(lv) {
    return Math.round((50 * Math.pow(1.55, lv)) / 5) * 5;
  }

  /* ── v4: 원소별 개별 강화 (영구 = 마나석 / 현장 = 판 전용 골드) ── */
  const ELEM_UPG = { max: 15, base: 60, growth: 1.36, atk: 0.07, aspd: 0.02 };
  const ELEM_FIELD = { max: 20, base: 40, growth: 1.5, atk: 0.10, aspd: 0.03 };
  function elemLv(type) { return clamp(Math.floor(LS.num('pd.elem.' + type, 0)), 0, ELEM_UPG.max); }
  function elemCost(lv) { return Math.round((ELEM_UPG.base * Math.pow(ELEM_UPG.growth, lv)) / 5) * 5; }
  function elemFieldLv(type) { return clamp(Math.floor((S.fieldElem && S.fieldElem[type]) || 0), 0, ELEM_FIELD.max); }
  function elemFieldCost(lv) { return Math.round((ELEM_FIELD.base * Math.pow(ELEM_FIELD.growth, lv)) / 5) * 5; }
  function elemAtkMul(type) { return 1 + ELEM_UPG.atk * elemLv(type) + ELEM_FIELD.atk * elemFieldLv(type); }
  function elemAspdMul(type) { return 1 + ELEM_UPG.aspd * elemLv(type) + ELEM_FIELD.aspd * elemFieldLv(type); }

  /* ── v4: 원소 시너지 — 보드 위 원소 수에 따라 자동 발동 ── */
  const SYNERGIES = [
    { key: 'fire', name: '화염', icon: '🔥', color: '#EF4444', tiers: [2, 4],
      desc: ['불 슬라임 공격력 +15% · 화상 피해 +25%', '불 슬라임 공격력 +35% · 화상 피해 +60%'] },
    { key: 'water', name: '파도', icon: '💧', color: '#2563EB', tiers: [2, 4],
      desc: ['물 슬라임 공격속도 +12% · 둔화 지속 +0.4초', '물 슬라임 공격속도 +30% · 둔화 지속 +1.0초'] },
    { key: 'grass', name: '숲', icon: '🌿', color: '#16A34A', tiers: [2, 4],
      desc: ['풀 슬라임 공격력 +12% · 둔화 효과 +0.08', '풀 슬라임 공격력 +30% · 둔화 효과 +0.20'] },
    { key: 'lightning', name: '천둥', icon: '⚡', color: '#EAB308', tiers: [2, 4],
      desc: ['번개 슬라임 공격력 +15% · 연쇄 범위 +20%', '번개 슬라임 공격력 +32% · 연쇄 범위 +45%'] },
    { key: 'ice', name: '서리', icon: '❄️', color: '#7C3AED', tiers: [2, 4],
      desc: ['얼음 슬라임 치명타 +10%p · 냉기 지속 +30%', '얼음 슬라임 치명타 +22%p · 냉기 지속 +70%'] },
    { key: 'light', name: '성광', icon: '☀️', color: '#D97706', tiers: [2, 3],
      desc: ['빛 오라 효과 ×1.25 · 빛 공격력 +10%', '빛 오라 효과 ×1.6 · 빛 공격력 +25%'] },
    { key: 'dark', name: '심연', icon: '🌑', color: '#C026D3', tiers: [2, 3],
      desc: ['어둠 골드 확률 ×1.5 · 공격력 +12%', '어둠 골드 확률 ×2.2 · 공격력 +30%'] },
    /* ── v6: 조합 시너지 2종 — 서로 다른 두 원소가 같은 수 이상 있을 때 발동 ── */
    { key: 'storm', name: '폭풍', icon: '🌩️', color: '#0284C7', combo: ['lightning', 'water'], tiers: [2, 3],
      desc: ['번개 2 + 물 2: 번개 연쇄 +1 · 물 슬라임 공격속도 +10% · 둔화된 적을 번개로 치면 연쇄 폭발(피해의 25%)',
             '번개 3 + 물 3: 번개 연쇄 +2 · 물 슬라임 공격속도 +18% · 연쇄 폭발(피해의 50%)'] },
    { key: 'melt', name: '융해', icon: '🌋', color: '#F97316', combo: ['fire', 'ice'], tiers: [2, 3],
      desc: ['불 2 + 얼음 2: 불·얼음 공격이 적 장갑 25% 무시 · 보호막(쉴드)에 +25% 추가 피해',
             '불 3 + 얼음 3: 불·얼음 공격이 적 장갑 50% 무시 · 보호막(쉴드)에 +50% 추가 피해'] },
    { key: 'harmony', name: '원소 조화', icon: '🌈', color: '#0EA5E9', tiers: [3, 5], distinct: true,
      desc: ['서로 다른 원소 3종 이상: 전체 공격력 +8%', '서로 다른 원소 5종 이상: 전체 공격력 +20%'] },
    { key: 'prism', name: '태초의 융합', icon: '💎', color: '#F0ABFC', tiers: [1], exOnly: true,
      desc: ['EX 유닛 보유: EX 유닛 공격력 +20%'] }
  ];
  const SYN_MAP = {};
  SYNERGIES.forEach(function (sg) { SYN_MAP[sg.key] = sg; });
  /* v6: 시너지 조건 라벨 — 조합 시너지는 ‘번개 2 + 물 2’처럼 표시 */
  function synTierTag(sg, i) {
    if (sg.combo) return sg.combo.map(function (t) { return TYPES[t].el + ' ' + sg.tiers[i]; }).join(' + ');
    return sg.tiers[i] + '개';
  }
  /* 조합 시너지 설명은 배너·토스트용으로 조건이 앞에 붙어 있어, 조건을 이미 따로 보여주는 패널에서는 조건 머리말을 뗀다 */
  function synDescClean(sg, i) {
    const d = (sg.desc && sg.desc[i]) || '';
    return sg.combo ? d.replace(/^[^:]+:\s*/, '') : d;
  }

  /* ── v4: 도전과제 (영구 저장 · 클릭 수령) ── */
  function seenCnt(types, grade) {
    let n = 0;
    for (const t of types) if (LS.bool('pd.seen.' + t + '.' + grade, false)) n++;
    return n;
  }
  function elemUpgTotal() {
    let n = 0;
    for (const t of TYPE_KEYS) n += elemLv(t);
    return n;
  }
  const ACHIEVEMENTS = [
    { id: 'collect_normal5', icon: '🔵', name: '일반 원소 5종 수집', desc: '일반 등급 원소 5종(불·물·풀·번개·얼음)을 모두 모아 보기', target: 5, reward: { gems: 30 }, prog: function () { return seenCnt(BASE_TYPE_KEYS, 0); } },
    { id: 'collect_normal7', icon: '🌈', name: '일반 원소 7종 수집', desc: '빛·어둠까지 일반 등급 원소 7종 모두 수집', target: 7, reward: { gems: 60 }, prog: function () { return seenCnt(TYPE_KEYS, 0); } },
    { id: 'collect_rare5', icon: '💧', name: '희귀 원소 5종 수집', desc: '희귀 등급 원소 5종 모두 수집', target: 5, reward: { gems: 40 }, prog: function () { return seenCnt(BASE_TYPE_KEYS, 1); } },
    { id: 'collect_rare7', icon: '✨', name: '희귀 원소 7종 수집', desc: '희귀 등급 원소 7종 모두 수집', target: 7, reward: { gems: 80 }, prog: function () { return seenCnt(TYPE_KEYS, 1); } },
    { id: 'collect_special7', icon: '★', name: '특별 ★ 7종 수집', desc: '특별 등급 원소 7종 모두 수집', target: 7, reward: { gems: 100 }, prog: function () { return seenCnt(TYPE_KEYS, 2); } },
    { id: 'collect_hero7', icon: '✦', name: '영웅 ✦ 7종 수집', desc: '영웅 등급 원소 7종 모두 수집', target: 7, reward: { gems: 150 }, prog: function () { return seenCnt(TYPE_KEYS, 3); } },
    { id: 'collect_legend7', icon: '👑', name: '전설 정령왕 7종 각성', desc: '전설 정령왕 7종 모두 각성', target: 7, reward: { gems: 250 }, prog: function () { return seenCnt(TYPE_KEYS, 4); } },
    { id: 'first_synergy', icon: '🔗', name: '첫 시너지 발동', desc: '원소 시너지를 처음으로 발동', target: 1, reward: { gems: 20 }, prog: function () { return LS.num('pd.stat.synergyMax', 0) > 0 ? 1 : 0; } },
    { id: 'synergy_combo3', icon: '🎼', name: '시너지 3종 동시 발동', desc: '한 보드에서 시너지 3종을 동시에 발동', target: 3, reward: { gems: 60 }, prog: function () { return Math.min(3, LS.num('pd.stat.synActiveMax', 0)); } },
    { id: 'synergy_combo5', icon: '💠', name: '시너지 5종 동시 발동', desc: '한 보드에서 시너지 5종을 동시에 발동', target: 5, reward: { gems: 120 }, prog: function () { return Math.min(5, LS.num('pd.stat.synActiveMax', 0)); } },
    { id: 'first_ex', icon: '💎', name: '첫 EX 각성', desc: '[EX] 융합으로 신룡·발키르·에클립스를 처음 각성', target: 1, reward: { gems: 100 }, prog: function () { return Math.min(1, LS.num('pd.stat.exCount', 0)); } },
    { id: 'wave_10', icon: '🛡️', name: '웨이브 10 돌파', desc: '웨이브 10을 방어', target: 10, reward: { gravel: 100 }, prog: function () { return Math.min(10, LS.num('pd.stat.maxClear', 0)); } },
    { id: 'wave_20', icon: '🛡️', name: '웨이브 20 돌파', desc: '웨이브 20을 방어', target: 20, reward: { gravel: 200 }, prog: function () { return Math.min(20, LS.num('pd.stat.maxClear', 0)); } },
    { id: 'wave_30', icon: '🛡️', name: '웨이브 30 돌파', desc: '웨이브 30을 방어', target: 30, reward: { gems: 50, gravel: 300 }, prog: function () { return Math.min(30, LS.num('pd.stat.maxClear', 0)); } },
    { id: 'boss_5', icon: '👹', name: '보스 5회 격파', desc: '보스(중간·최종 포함)를 5회 격파', target: 5, reward: { gems: 30 }, prog: function () { return Math.min(5, LS.num('pd.stat.bossKills', 0)); } },
    { id: 'legend_drop', icon: '🏅', name: '전설 등급 보스 보상', desc: '보스 격파 보상 카드에서 전설 등급 뽑기', target: 1, reward: { gems: 40 }, prog: function () { return Math.min(1, LS.num('pd.stat.legendDrops', 0)); } },
    { id: 'unit_lv5', icon: '⭐', name: '유닛 개별 강화 Lv.5', desc: '보드 위 유닛 하나를 골드로 Lv.5까지 강화', target: 1, reward: { gravel: 80 }, prog: function () { return Math.min(1, LS.num('pd.stat.unitMaxLv', 0) >= 5 ? 1 : 0); } },
    { id: 'elem_upg5', icon: '🧪', name: '원소별 강화 5레벨', desc: '원소별 영구 강화를 합계 5레벨 올리기', target: 5, reward: { gravel: 80 }, prog: function () { return Math.min(5, elemUpgTotal()); } },
    { id: 'serpent_10', icon: '🐍', name: '뱀길 맵 10웨이브 방어', desc: '뱀길 S자 맵에서 웨이브 10 돌파', target: 10, reward: { gravel: 120 }, prog: function () { return Math.min(10, LS.num('pd.stat.serpentMax', 0)); } },
    { id: 'stage_clear1', icon: '🏆', name: '1탄 클리어', desc: '50웨이브 최종 대왕 보스를 격파해 1탄 클리어', target: 1, reward: { gems: 200 }, prog: function () { return Math.min(1, LS.num('pd.maxStage', 0)); } },
    { id: 'stage2_enter', icon: '🚩', name: '2탄 진입', desc: '1탄을 깨고 2탄(웨이브 51~)에 진입', target: 1, reward: { gems: 100 }, prog: function () { return LS.num('pd.stat.stageMax', 1) >= 2 ? 1 : 0; } }
  ];
  function achUnlocked(id) { return LS.bool('pd.ach.' + id, false); }
  function achClaimed(id) { return LS.bool('pd.achc.' + id, false); }
  function achProgress(a) { try { return clamp(Math.floor(a.prog()), 0, a.target); } catch (e) { return 0; } }
  function achClaimableCount() {
    let n = 0;
    for (const a of ACHIEVEMENTS) if (achUnlocked(a.id) && !achClaimed(a.id)) n++;
    return n;
  }
  function updateAchDot() {
    const d = $('achDot');
    if (!d) return;
    const show = achClaimableCount() > 0;
    if (d.hidden === show) d.hidden = !show;
  }
  let achToastBusy = false;
  function checkAchievements() {
    const newly = [];
    for (const a of ACHIEVEMENTS) {
      if (achUnlocked(a.id)) continue;
      if (achProgress(a) >= a.target) { LS.set('pd.ach.' + a.id, '1'); newly.push(a); }
    }
    if (newly.length) {
      SFX.mission(); celebrate(16, ['#FDE68A', '#F59E0B', '#FFFFFF']);
      const a = newly[0];
      toast('🏆 도전과제 달성: ' + a.name + (newly.length > 1 ? ' 외 ' + (newly.length - 1) + '개' : '') + ' — 도전과제에서 보상 받기!', 3000);
    }
    updateAchDot();
    if (modal && modal.kind === 'ach') refreshModal();
    return newly;
  }
  function claimAchievement(id) {
    let a = null;
    for (const x of ACHIEVEMENTS) if (x.id === id) a = x;
    if (!a || !achUnlocked(id) || achClaimed(id)) return false;
    LS.set('pd.achc.' + id, '1');
    if (a.reward.gems) addGems(a.reward.gems);
    if (a.reward.gravel) addGravel(a.reward.gravel);
    SFX.buy(); celebrate(18, ['#FDE68A', '#F59E0B', '#FFFFFF']);
    toast('도전과제 보상 수령: ' + rewardLabel(a.reward), 2200);
    updateAchDot(); syncHUD();
    return true;
  }
  function noteCollect(u) {
    if (!u) return;
    LS.set('pd.seen.' + u.type + '.' + u.grade, '1');
    if (u.mythic) LS.set('pd.seen.ex.' + u.mythic, '1');
    checkAchievements();
  }

  /* 슬라임 꾸밈 스킨 (황금 젬 가챠) — 원소 색을 바꾸지 않는 장식만 입힌다 */
  const SKINS = {
    default: { name: '기본',   rarity: '기본', weight: 0 },
    sparkle: { name: '반짝이', rarity: '커먼', weight: 28 },
    bow:     { name: '리본',   rarity: '커먼', weight: 26 },
    stars:   { name: '별빛',   rarity: '레어', weight: 22 },
    hearts:  { name: '하트',   rarity: '레어', weight: 16 },
    rainbow: { name: '무지개', rarity: '전설', weight: 8 }
  };
  const SKIN_KEYS = Object.keys(SKINS);

  /* 상점 (IAP 자리 — 체험용 시뮬레이션) */
  const SHOP = {
    noAds: {
      name: '광고 제거', price: 4900, tag: '가장 인기',
      perks: ['보상형 광고 대기 없이 즉시 보상', '보너스 황금 젬 100개', '한 번 구매로 계속 유지']
    },
    starter: {
      name: '스타터 팩', price: 2900, tag: '1회 한정',
      perks: ['황금 젬 300개', '마나석 400개', '전용 꾸밈 "무지개"']
    },
    pass: {
      name: '웨이브 패스', price: 6900, tag: '시즌 혜택',
      perks: ['구매 즉시 황금 젬 120개', '웨이브 클리어 골드 +20%', '5웨이브 보스 격파 시 황금 젬 +15', '기지 생명 +2']
    }
  };

  /* 일일 미션 풀 (날짜 시드로 3개 선택) */
  const MISSION_POOL = [
    { id: 'summon', text: '슬라임 10회 소환하기', target: 10, reward: { gravel: 40 } },
    { id: 'merge',  text: '슬라임 5회 합성하기', target: 5, reward: { gems: 10 } },
    { id: 'wave',   text: '웨이브 5 달성하기', target: 5, reward: { gravel: 60 } },
    { id: 'kill',   text: '적 60마리 쓰러뜨리기', target: 60, reward: { gems: 8 } },
    { id: 'boss',   text: '보스 1마리 격파하기', target: 1, reward: { gravel: 80 } },
    { id: 'rv',     text: '보상형 광고 1회 이용하기', target: 1, reward: { gems: 5 } }
  ];

  /* ───────────────────────── 3. 재화 · 메타 헬퍼 ───────────────────────── */
  function gravelCur() { return Math.max(0, Math.floor(LS.num('pd.gravel', 0))); }
  function gemsCur() { return Math.max(0, Math.floor(LS.num('pd.gems', 0))); }
  function addGravel(n) { LS.set('pd.gravel', Math.max(0, gravelCur() + Math.floor(n))); }
  function addGems(n) { LS.set('pd.gems', Math.max(0, gemsCur() + Math.floor(n))); }
  function own(key) { return LS.bool('pd.own.' + key, false); }

  function metaLv(k) {
    return clamp(Math.floor(LS.num('pd.meta.' + k, 0)), 0, META_UPG[k].max);
  }
  function metaCost(u, lv) {
    return Math.round(u.base * Math.pow(u.growth, lv));
  }
  function atkMult() {
    return (1 + 0.08 * upgLv('atk') + 0.06 * S.fieldAtkLv) * (1 + 0.05 * metaLv('atk'));
  }
  function critMult() {
    /* v8: 거인의 송곳니 — 치명타 피해 +40% */
    return (2 + 0.15 * metaLv('critDmg')) * (hasRelic('giant_fang') ? 1.4 : 1);
  }
  /* v4: S.aug.* 는 이제 ‘누적 % 수치’ (등급별 차등 증강: 예 EX 피해 일반 +5 ~ 전설 +35) */
  function critChance() {
    /* v7: 일일 도전 '정밀 조준' — 치명타 확률 +15%p / v8: 사냥꾼의 눈 +12%p */
    return Math.min(0.85, 0.05 + 0.03 * upgLv('crit') + (S.aug.crit || 0) / 100 + (dailyRuleKey() === 'focus' ? 0.15 : 0) + (hasRelic('hunter_eye') ? 0.12 : 0));
  }
  function reactionMult() {
    return (1 + 0.10 * metaLv('reaction')) * (1 + (S.aug.reaction || 0) / 100);
  }
  function goldMult() {
    let m = 1 + (S.aug.gold || 0) / 100;
    /* v7: 일일 도전 규칙 — '강철 파동' 골드 +25% / '고속 웨이브' 골드 +20% */
    const dk = dailyRuleKey();
    if (dk === 'steel') m *= 1.25;
    else if (dk === 'blitz') m *= 1.20;
    /* v8: 황금 저울 — 적 처치·웨이브 클리어 골드 +20% */
    if (hasRelic('golden_scale')) m *= 1.20;
    return m;
  }
  function mythicActive() {
    for (const u of S.board) if (u && u.mythic) return true;
    return false;
  }
  function isPlayerUnit(u) { return !!u && S.board[u.idx] === u; }
  /* ── v4: 빛 오라 (인접 8칸 아군 공격력 ↑) · 어둠 황금 약탈 ── */
  function auraRadius() { return (TILE + GAP) * 1.55; }
  function lightAuraPct(l) {
    const base = 8 + 3 * (l.grade || 0) + 2 * (l.lv || 0);
    return base * [1, 1.25, 1.6][synTier('light')];
  }
  function lightAuraBonus(u) {
    if (!isPlayerUnit(u) || u.type === 'light') return 0;
    const p = TILE_POS[u.idx];
    if (!p) return 0;
    const cx = p.x + TILE / 2, cy = p.y + TILE / 2;
    const R = auraRadius();
    let best = 0;
    for (const l of S.board) {
      if (!l || l.type !== 'light') continue;
      const q = TILE_POS[l.idx];
      if (!q) continue;
      if (Math.hypot(q.x + TILE / 2 - cx, q.y + TILE / 2 - cy) <= R + 1) {
        const v = lightAuraPct(l);
        if (v > best) best = v;
      }
    }
    return best / 100;
  }
  function darkGoldInfo(u) {
    const base = 14 + 3.5 * (u.grade || 0) + 2.5 * (u.lv || 0);
    const chance = Math.min(0.65, (base / 100) * [1, 1.5, 2.2][synTier('dark')]);
    const gold = Math.max(1, Math.round((1 + Math.floor(S.wave / 4) + (u.grade || 0) + (u.lv || 0) * 0.5) * goldMult()));
    return { chance: chance, gold: gold };
  }
  function tryDarkGold(u, e) {
    const info = darkGoldInfo(u);
    if (Math.random() >= info.chance) return false;
    S.gold += info.gold;
    if (e) {
      addFloater(e.x + rand(-6, 6), e.y - e.r - 26, '💰 +' + info.gold + ' 골드', '#FFD43B', 14, 1.0, true);
      coinBurst(e.x, e.y, 3, 0.8);
    }
    SFX.coin();
    syncHUD();
    return true;
  }
  /* ── v4: 시너지 계산/적용 ── */
  function computeSynergy() {
    const counts = {};
    let distinct = 0, exCount = 0;
    for (const u of S.board) {
      if (!u) continue;
      counts[u.type] = (counts[u.type] || 0) + 1;
      if (u.mythic) exCount++;
    }
    for (const k of TYPE_KEYS) if (counts[k]) distinct++;
    const tier = {};
    for (const sg of SYNERGIES) {
      if (sg.combo) {
        /* v6: 조합 시너지 — 지정한 원소들이 모두 tiers[i]개 이상일 때 i+1단계 */
        let t = 0;
        for (let i = 0; i < sg.tiers.length; i++) {
          const nd = sg.tiers[i];
          let ok = true;
          for (const ty of sg.combo) if ((counts[ty] || 0) < nd) { ok = false; break; }
          if (ok) t = i + 1;
        }
        tier[sg.key] = t;
        continue;
      }
      const cnt = sg.exOnly ? exCount : (sg.distinct ? distinct : (counts[sg.key] || 0));
      let t = 0;
      for (let i = 0; i < sg.tiers.length; i++) if (cnt >= sg.tiers[i]) t = i + 1;
      tier[sg.key] = t;
    }
    S.syn = { counts: counts, distinct: distinct, exCount: exCount, tier: tier };
    return S.syn;
  }
  function synTier(key) { return (S.syn && S.syn.tier[key]) || 0; }
  function synCount(key) {
    if (!S.syn) return 0;
    const sg = SYN_MAP[key];
    if (!sg) return 0;
    if (sg.combo) {
      /* v6: 조합 시너지는 두 원소 중 적은 쪽 수를 진행도로 표시 */
      let m = 1e9;
      for (const ty of sg.combo) m = Math.min(m, S.syn.counts[ty] || 0);
      return m === 1e9 ? 0 : m;
    }
    return sg.exOnly ? S.syn.exCount : (sg.distinct ? S.syn.distinct : (S.syn.counts[key] || 0));
  }
  function synNextNeed(key) {
    const sg = SYN_MAP[key];
    if (!sg) return 0;
    const t = synTier(key);
    if (t >= sg.tiers.length) return sg.tiers[sg.tiers.length - 1];
    return sg.tiers[t];
  }
  function synAtkMul(u) {
    if (!isPlayerUnit(u)) return 1;
    let m = 1;
    const t = synTier(u.type);
    if (u.type === 'fire') m *= [1, 1.15, 1.35][t];
    else if (u.type === 'grass') m *= [1, 1.12, 1.30][t];
    else if (u.type === 'lightning') m *= [1, 1.15, 1.32][t];
    else if (u.type === 'light') m *= [1, 1.10, 1.25][t];
    else if (u.type === 'dark') m *= [1, 1.12, 1.30][t];
    const h = synTier('harmony');
    if (h) m *= [1, 1.08, 1.20][h];
    if (u.mythic && synTier('prism')) m *= 1.20;
    /* v8: 원소 증폭기 — 시너지 공격력 보너스 +20% (보너스 부분만 증폭) */
    if (m > 1 && hasRelic('element_amp')) m = 1 + (m - 1) * 1.2;
    return m;
  }
  function synAspdMul(u) {
    if (!isPlayerUnit(u)) return 1;
    /* v6: 물 시너지 + 조합 시너지 '폭풍'의 물 공속 가속 */
    return u.type === 'water' ? [1, 1.12, 1.30][synTier('water')] * [1, 1.10, 1.18][synTier('storm')] : 1;
  }
  /* ── v6: 조합 시너지 전투 효과 ──
     폭풍(번개+물): 번개 연쇄 수 + n, 둔화된 적 타격 시 연쇄 폭발 / 융해(불+얼음): 장갑 관통 + 보호막 추가 피해 */
  function stormChainBonus() { return synTier('storm'); }
  function stormBurstMul() { return [0, 0.25, 0.50][synTier('storm')]; }
  function meltPierce() { return [0, 0.25, 0.50][synTier('melt')]; }
  function stormExplode(src, dmg) {
    if (!src || !(dmg > 0)) return 0;
    const R = 54;
    const targets = [];
    for (const en of S.enemies) {
      if (en.dead || en === src) continue;
      if (Math.hypot(en.x - src.x, en.y - src.y) <= R + en.r) targets.push(en);
    }
    /* 주변에 적이 없으면 폭발 자체가 일어나지 않는다 (불필요한 이펙트 방지) */
    if (!targets.length) return 0;
    for (const en of targets) damageEnemy(en, dmg, false, '#7DD3FC', true, null);
    S.stormBursts = (S.stormBursts || 0) + 1;
    /* 무리 중첩 시 부하를 막기 위해 고리 이펙트·문구는 가볍게 제한 */
    if (S.effects.length < 20) S.effects.push({ kind: 'ring', x: src.x, y: src.y, maxR: R, color: '#7DD3FC', lw: 3.2, life: 0.24, max: 0.24 });
    const now = S.time || 0;
    const lastFx = S.stormFxT === undefined ? -9 : S.stormFxT;
    if (now - lastFx > 0.25) {
      S.stormFxT = now;
      addFloater(src.x, src.y - src.r - 16, '🌩️ 연쇄 폭발!', '#BAE6FD', 12.5, 0.7, true);
    }
    return targets.length;
  }

  /* ── v7: 일일 도전(오늘의 규칙) — KST 날짜 시드로 매일 1개 규칙을 자동 선정 ──
     · 매일 0시(KST) 기준 날짜가 바뀌면 규칙도 바뀐다 (같은 날은 항상 같은 규칙 = 결정적).
     · 첫 클리어(10W) 보상은 하루 1회만 지급 (pd.dailyChallenge 단일 키에 날짜·횟수 기록).
     · 규칙 수치는 실제 전투·스폰·보상 계산에 반영된다. */
  const DAILY_GOAL_WAVE = 10;        // 클리어 목표: 10W 돌파
  const DAILY_REWARD_GEMS = 50;      // 첫 클리어 보상: 황금 젬 +50
  const DAILY_SAVE_KEY = 'pd.dailyChallenge';
  const DAILY_RULES = [
    { key: 'firelight', icon: '🔥', name: '불·빛 공명', short: '불·빛 공명', color: '#F97316',
      effect: '불·빛 슬라임 피해 +30%', desc: '불과 빛 원소 슬라임의 공격 피해가 30% 강해져요.' },
    { key: 'stormhast', icon: '⚡', name: '폭풍 가속', short: '폭풍 가속', color: '#38BDF8',
      effect: '번개·물 공격속도 +25%', desc: '번개와 물 원소 슬라임의 공격 속도가 25% 빨라져요.' },
    { key: 'frost', icon: '❄️', name: '서리 결계', short: '서리 결계', color: '#60A5FA',
      effect: '적 이동속도 -15% · 적 HP +20%', desc: '모든 적이 15% 느려지는 대신 체력이 20% 높아요.' },
    { key: 'steel', icon: '🛡️', name: '강철 파동', short: '강철 파동', color: '#94A3B8',
      effect: '장갑 적 1W부터 등장 · 골드 +25%', desc: '초반부터 장갑 몬스터(탱커)가 등장하는 대신 골드를 25% 더 받아요.' },
    { key: 'goldrush', icon: '👑', name: '황금 보스 러시', short: '황금 보스', color: '#FACC15',
      effect: '5W 보스 체력 +30% · 클리어 보상 젬 2배', desc: '5웨이브마다 보스가 30% 더 단단해지는 대신 클리어 보상 황금 젬이 2배예요.' },
    { key: 'mix', icon: '💎', name: '원소 혼합', short: '원소 혼합', color: '#A78BFA',
      effect: '조합 시너지 피해 +25%', desc: '폭풍·융해 조합 시너지가 켜져 있는 동안 모든 피해가 25% 증가해요.' },
    { key: 'blitz', icon: '⏱️', name: '고속 웨이브', short: '고속 웨이브', color: '#F472B6',
      effect: '스폰 속도 ×1.25 · 골드 +20%', desc: '적이 25% 더 빠르게 쏟아지는 대신 골드를 20% 더 받아요.' },
    { key: 'focus', icon: '🎯', name: '정밀 조준', short: '정밀 조준', color: '#34D399',
      effect: '치명타 확률 +15%p', desc: '모든 슬라임의 치명타 확률이 15%p 올라가요.' }
  ];
  const DAILY_MAP = {};
  DAILY_RULES.forEach(function (r) { DAILY_MAP[r.key] = r; });

  /* KST(UTC+9) 날짜 문자열 YYYY-MM-DD — 기기 시간대와 무관하게 항상 한국 날짜 기준 */
  function kstDateStr(ms) {
    const t = (ms === undefined ? Date.now() : ms) + 9 * 3600 * 1000;
    const d = new Date(t);
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dd = d.getUTCDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function dailyDayNum(dateStr) {
    const p = String(dateStr).split('-');
    return Math.floor(Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10)) / 86400000);
  }
  /* 날짜 시드 → 규칙 인덱스: 하루마다 3칸씩(+6일마다 1칸) 이동해 연속 같은 날이 없는 8종 순환 */
  function dailySeed(dateStr) {
    const dn = dailyDayNum(dateStr || kstDateStr());
    return dn * 3 + Math.floor(dn / 6);
  }
  function dailyIndex(dateStr) {
    const n = DAILY_RULES.length;
    return ((dailySeed(dateStr) % n) + n) % n;
  }
  function dailyRule(dateStr) {
    return DAILY_RULES[dailyIndex(dateStr || kstDateStr())];
  }
  function dailyReward(rule) {
    const r = rule || dailyRule();
    return r && r.key === 'goldrush' ? DAILY_REWARD_GEMS * 2 : DAILY_REWARD_GEMS;
  }
  function dailyState() {
    try {
      const raw = LS.get(DAILY_SAVE_KEY, '');
      if (!raw) return { last: '', count: 0 };
      const o = JSON.parse(raw);
      return { last: (o && typeof o.last === 'string') ? o.last : '', count: Math.max(0, Math.floor((o && o.count) || 0)) };
    } catch (e) { return { last: '', count: 0 }; }
  }
  function saveDailyState(st) {
    LS.set(DAILY_SAVE_KEY, JSON.stringify({ last: (st && st.last) || '', count: (st && st.count) || 0 }));
  }
  function dailyDoneToday(dateStr) { return dailyState().last === (dateStr || kstDateStr()); }
  function dailyRuleKey() { return (S.daily && S.daily.key) ? S.daily.key : ''; }
  function dailyActive() { return !!dailyRuleKey(); }
  function dailyAtkMul(u) {
    return (dailyRuleKey() === 'firelight' && u && (u.type === 'fire' || u.type === 'light')) ? 1.30 : 1;
  }
  function dailyAspdMul(u) {
    return (dailyRuleKey() === 'stormhast' && u && (u.type === 'lightning' || u.type === 'water')) ? 1.25 : 1;
  }
  function dailyHasCombo() { return synTier('storm') > 0 || synTier('melt') > 0; }

  /* 일일 도전 목표 웨이브(10W) 클리어 → 오늘 첫 클리어 보상 지급 (하루 1회 · 중복 방지) */
  function dailyClear() {
    const rule = S.daily;
    if (!rule) return { first: false, gems: 0 };
    const today = kstDateStr();
    const st = dailyState();
    const first = st.last !== today;
    let gems = 0;
    if (first) {
      gems = dailyReward(rule);
      st.last = today;
      st.count = (st.count || 0) + 1;
      saveDailyState(st);
      addGems(gems);
    }
    S.dailyDone = true;
    const cx = W / 2, cy = BOTTOM_Y + 60;
    if (first) {
      addFloater(cx, cy - 70, '📅 오늘의 도전 클리어!', '#FFE066', 22, 1.9, true);
      addFloater(cx, cy - 44, '💎 황금 젬 +' + gems, '#A5F3FC', 22, 1.9, true);
      coinBurst(cx, cy, 18, 1.2);
      celebrate(30, ['#FFD84D', '#7DD3FC', '#FFFFFF']);
      SFX.fanfare();
      toast('📅 오늘의 도전 클리어! 💎 황금 젬 +' + gems + ' (오늘 완료 ✅)', 3200);
    } else {
      addFloater(cx, cy - 60, '📅 도전 재클리어! (보상은 하루 1회)', '#E2E8F0', 17, 1.6, true);
      toast('📅 오늘의 도전 다시 클리어! 보상은 하루에 한 번만 지급돼요', 2800);
    }
    renderDailyBar();
    syncHUD();
    return { first: first, gems: gems };
  }

  function startDailyRun() {
    const rule = dailyRule();
    forceCloseModal();
    S.daily = rule;
    S.dailyDone = dailyDoneToday();
    startRun();
    toast('📅 오늘의 도전 시작! ' + rule.icon + ' ' + rule.name + ' — ' + rule.effect, 3000);
  }

  function openDailyModal() {
    openModal({
      kind: 'daily', closable: true, cls: 'daily-sheet',
      html: function () {
        const rule = dailyRule();
        const done = dailyDoneToday();
        const reward = dailyReward(rule);
        const today = kstDateStr();
        const dp = today.split('-');
        const wd = ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(parseInt(dp[0], 10), parseInt(dp[1], 10) - 1, parseInt(dp[2], 10))).getUTCDay()];
        return '<div class="sheet-head"><h2>📅 오늘의 도전</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<div class="daily-date">' + parseInt(dp[1], 10) + '월 ' + parseInt(dp[2], 10) + '일 ' + wd + '요일 · 매일 0시(KST) 새 규칙</div>' +
          '<div class="daily-card" style="--dc:' + rule.color + '">' +
            '<div class="daily-ic" aria-hidden="true">' + rule.icon + '</div>' +
            '<div class="daily-name">' + rule.name + '</div>' +
            '<div class="daily-fx">' + rule.effect + '</div>' +
            '<p class="daily-desc">' + rule.desc + '</p>' +
          '</div>' +
          '<div class="daily-goals">' +
            '<div class="daily-goal-row"><span>클리어 목표</span><b>' + DAILY_GOAL_WAVE + 'W 돌파</b></div>' +
            '<div class="daily-goal-row"><span>첫 클리어 보상</span><b>💎 황금 젬 +' + reward + '</b></div>' +
          '</div>' +
          (done
            ? '<div class="daily-done-row"><b>오늘 완료 ✅</b><span>내일 0시에 새 규칙이 열려요 · 재도전은 보상 없이 가능해요</span></div>'
            : '<p class="muted">1탄 1웨이브부터 시작해 <b>' + DAILY_GOAL_WAVE + 'W</b>를 클리어하면 오늘 첫 보상이 지급돼요. 보상은 하루 1회!</p>') +
          '<button class="btn btn-key" data-act="dailystart">' + (done ? '🔁 다시 도전' : '▶ 오늘의 도전 시작') + '</button>' +
          '<button class="btn btn-ghost" data-act="close">닫기</button>';
      },
      onAction: function (act) {
        if (act === 'dailystart') { SFX.click(); startDailyRun(); }
      }
    });
  }

  /* 도전 모드 전투 중 상단 규칙 칩 (일반 모드에서는 숨김) */
  function renderDailyBar() {
    const bar = $('dailyBar');
    if (!bar) return;
    const r = S.daily;
    const show = !!r && S.phase !== 'title';
    if (bar.hidden !== !show) { bar.hidden = !show; bar.dataset.sig = ''; fitCanvas(); }
    if (!show) return;
    const done = !!S.dailyDone || dailyDoneToday();
    const reward = dailyReward(r);
    const wp = Math.min(Math.max(1, S.wave || 1), DAILY_GOAL_WAVE);
    const sig = r.key + '|' + done + '|' + reward + '|' + wp;
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    bar.innerHTML = '<span class="daily-chip" style="--dc:' + r.color + '"><span class="dc-ic" aria-hidden="true">' + r.icon + '</span><b>' + r.short + '</b></span>' +
      '<span class="daily-goal">' + wp + '/' + DAILY_GOAL_WAVE + 'W' + (done ? ' · <i class="daily-ok">오늘 완료 ✅</i>' : '') + '</span>' +
      '<span class="daily-rew">💎+' + reward + '</span>';
  }

  /* 타이틀 '오늘의 도전' 버튼 라벨 (오늘 규칙 · 목표 · 보상 · 완료 배지) */
  function updateDailyEntry() {
    const rule = dailyRule();
    const done = dailyDoneToday();
    const reward = dailyReward(rule);
    const txt = $('dailyBtnRule');
    if (txt) txt.textContent = rule.icon + ' ' + rule.name + ' · ' + DAILY_GOAL_WAVE + 'W · 💎+' + reward;
    const badge = $('dailyBtnBadge');
    if (badge) badge.hidden = !done;
    const btn = $('btnDaily');
    if (btn) btn.classList.toggle('done', done);
  }

  function refreshSynergy(silent) {
    computeSynergy();
    const act = [];
    for (const sg of SYNERGIES) if (S.syn.tier[sg.key] > 0) act.push(sg.key + ':' + S.syn.tier[sg.key]);
    const sig = act.join(',');
    if (sig !== (S.synSig || '')) {
      S.synSig = sig;
      if (!silent) {
        const prevT = S.synPrevT || {};
        for (const sg of SYNERGIES) {
          const t = S.syn.tier[sg.key];
          if (t > (prevT[sg.key] || 0)) {
            toast('시너지 발동! ' + sg.icon + ' ' + sg.name + ' ' + (t === 1 ? 'I' : 'II') + ' — ' + sg.desc[t - 1], 2400);
            showSynBanner(sg, t);
            SFX.power();
          }
        }
      }
      S.synPrevT = Object.assign({}, S.syn.tier);
      const now = act.length;
      const inRun = S.phase === 'playing' || S.phase === 'intermission';
      /* 타이틀 화면 장식 보드는 도전과제/기록에 반영하지 않는다 (실제 판에서만) */
      if (now > 0 && inRun) {
        if (now > LS.num('pd.stat.synergyMax', 0)) LS.set('pd.stat.synergyMax', String(now));
        if (now > LS.num('pd.stat.synActiveMax', 0)) LS.set('pd.stat.synActiveMax', String(now));
      }
      if (!silent && inRun) checkAchievements();
    }
    renderSynergyBar();
  }
  function unitAtkMult(u) {
    let m = atkMult();
    if (u && isPlayerUnit(u)) {
      m *= (1 + UNIT_LV_ATK * (u.lv || 0)) * elemAtkMul(u.type) * synAtkMul(u) * (1 + lightAuraBonus(u)) * dailyAtkMul(u);
      /* v8: 불꽃의 반지 — 불 원소 슬라임 공격력 +20% */
      if (u.type === 'fire' && hasRelic('flame_ring')) m *= 1.20;
      if (u.mythic) m *= (1 + (S.aug.mythic || 0) / 100);
    } else if (u && u.mythic) m *= (1 + (S.aug.mythic || 0) / 100);
    return m;
  }
  function maxLives() {
    /* v8: 수호의 부적 — 기지 최대 체력 +5 */
    return 10 + (own('pass') ? 2 : 0) + (hasRelic('guardian_charm') ? 5 : 0);
  }
  function summonCost() {
    const base = 12 + 6 * S.summonCount;
    const d = Math.min(0.4, 0.04 * upgLv('discount'));
    const ad = Math.min(0.45, (S.aug.discount || 0) / 100);
    return Math.max(6, Math.ceil(base * (1 - d) * (1 - ad)));
  }
  /* 인접 원소 공명: 같은 밴드에서 상하좌우로 붙은 같은 원소끼리 링크 1개당 공속 +10% */
  function sameElem(idx) {
    const a = S.board[idx];
    if (!a) return false;
    return a.type;
  }
  function linkCount(idx) {
    const a = S.board[idx];
    if (!a) return 0;
    let n = 0;
    for (const j of (ADJ[idx] || [])) {
      const b = S.board[j];
      if (b && b.type === a.type) n++;
    }
    return n;
  }
  function synergyPairs() {
    const out = [];
    for (let i = 0; i < S.board.length; i++) {
      const a = S.board[i];
      if (!a) continue;
      for (const j of (ADJ[i] || [])) {
        if (j > i) {
          const b = S.board[j];
          if (b && b.type === a.type) out.push([i, j]);
        }
      }
    }
    return out;
  }
  function rushLeftMs() {
    return Math.max(0, LS.num('pd.rushUntil', 0) - Date.now());
  }
  function speedMult() {
    return S.speed * (rushLeftMs() > 0 ? 2 : 1);
  }
  function ownedSkins() {
    const raw = LS.get('pd.skins', '');
    return raw ? raw.split(',').filter(function (id) { return id && id !== 'default' && !!SKINS[id]; }) : [];
  }
  function currentSkin() {
    const id = LS.get('pd.skin', 'default');
    return SKINS[id] ? id : 'default';
  }
  function addSkin(id) {
    if (!SKINS[id] || id === 'default') return;
    const list = ownedSkins();
    if (!list.includes(id)) {
      list.push(id);
      LS.set('pd.skins', list.join(','));
    }
    LS.set('pd.skin', id);
  }
  function equipSkin(id) {
    if (id === 'default' || ownedSkins().includes(id)) {
      LS.set('pd.skin', id);
    }
  }

  /* ───────────────────────── 4. 사운드 (Web Audio) ───────────────────────── */
  let audioCtx = null;
  let soundOn = LS.bool('pd.sound', true);
  let lastShootSnd = 0;
  let lastKillSnd = 0;

  function ensureAudio() {
    if (!soundOn) return null;
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      return audioCtx;
    } catch (e) { return null; }
  }
  function tone(freq, dur, type, vol, delay, toFreq) {
    if (!soundOn) return;
    try {
      const c = ensureAudio();
      if (!c) return;
      const t0 = c.currentTime + (delay || 0);
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      if (toFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), t0 + dur);
      const v = vol || 0.05;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(v, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.04);
    } catch (e) { /* 소리 실패는 무시 */ }
  }
  const SFX = {
    click() { tone(520, 0.05, 'triangle', 0.035); },
    err() { tone(220, 0.12, 'square', 0.03, 0, 150); },
    summon() { tone(420, 0.07, 'triangle', 0.05); tone(660, 0.08, 'triangle', 0.05, 0.06); },
    merge(grade) {
      const base = 440 * Math.pow(1.16, grade);
      tone(base, 0.09, 'triangle', 0.055);
      tone(base * 1.25, 0.09, 'triangle', 0.055, 0.07);
      tone(base * 1.5, 0.14, 'triangle', 0.055, 0.14);
    },
    evoEpic() {
      [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.12, 'triangle', 0.06, i * 0.055); });
      tone(1568, 0.22, 'sine', 0.05, 0.24);
    },
    evoHero() {
      [440, 554, 659, 880, 1109].forEach(function (f, i) { tone(f, 0.13, 'triangle', 0.062, i * 0.05); });
      tone(1175, 0.22, 'triangle', 0.045, 0.27);
      tone(220, 0.3, 'triangle', 0.045, 0.05);
    },
    evoLegend() {
      [392, 523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.15, 'triangle', 0.065, i * 0.055); });
      tone(98, 0.5, 'sawtooth', 0.055, 0, 50);
      tone(1568, 0.5, 'sine', 0.05, 0.36);
    },
    ult(type) {
      if (type === 'fire') { tone(90, 0.5, 'sawtooth', 0.06, 0, 40); tone(300, 0.3, 'triangle', 0.04, 0.05, 90); }
      else if (type === 'water') { tone(220, 0.5, 'sine', 0.055, 0, 520); tone(330, 0.45, 'sine', 0.04, 0.08, 660); }
      else if (type === 'grass') { tone(262, 0.25, 'triangle', 0.05, 0, 196); tone(330, 0.3, 'triangle', 0.045, 0.08, 262); }
      else if (type === 'lightning') { for (let i = 0; i < 3; i++) tone(1400 - i * 250, 0.06, 'square', 0.035, i * 0.05, 400); tone(80, 0.35, 'sawtooth', 0.05, 0.02, 45); }
      else if (type === 'light') { [1046.5, 1318.5, 1568, 2093].forEach(function (f, i) { tone(f, 0.22, 'sine', 0.05, i * 0.05); }); tone(523.25, 0.4, 'triangle', 0.04, 0.1); }
      else if (type === 'dark') { tone(110, 0.5, 'sawtooth', 0.06, 0, 45); tone(440, 0.3, 'square', 0.03, 0.04, 110); tone(880, 0.25, 'triangle', 0.03, 0.1, 220); }
      else { tone(1175, 0.2, 'sine', 0.045); tone(1568, 0.3, 'sine', 0.04, 0.08); tone(2093, 0.4, 'sine', 0.035, 0.16); }
    },
    meteor() { tone(70, 0.6, 'sawtooth', 0.07, 0, 35); tone(200, 0.25, 'square', 0.03, 0.03, 60); tone(1200, 0.2, 'triangle', 0.03, 0.08, 300); },
    power() { tone(523.25, 0.07, 'triangle', 0.05); tone(783.99, 0.08, 'triangle', 0.05, 0.055); tone(1174.66, 0.13, 'sine', 0.045, 0.11); },
    fanfare() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) { tone(f, 0.13, 'triangle', 0.06, i * 0.06); });
      tone(1567.98, 0.4, 'sine', 0.05, 0.32);
      tone(261.63, 0.3, 'triangle', 0.045, 0.32);
      tone(1046.5, 0.18, 'sine', 0.045, 0.62);
    },
    lucky() {
      for (let i = 0; i < 5; i++) tone(660 * Math.pow(1.18, i), 0.12, 'triangle', 0.055, i * 0.065);
      tone(1320, 0.3, 'sine', 0.05, 0.3);
    },
    mission() { tone(740, 0.1, 'sine', 0.05); tone(988, 0.16, 'sine', 0.05, 0.09); },
    shoot(proj) {
      const now = performance.now();
      if (now - lastShootSnd < 45) return;
      lastShootSnd = now;
      if (proj === 'shard') tone(620, 0.06, 'triangle', 0.026, 0, 320);
      else if (proj === 'bolt') { tone(1100, 0.05, 'square', 0.022, 0, 520); tone(520, 0.07, 'sawtooth', 0.02, 0.02, 240); }
      else if (proj === 'droplet') tone(820, 0.035, 'sine', 0.02, 0, 620);
      else if (proj === 'leaf') tone(340, 0.08, 'triangle', 0.026, 0, 220);
      else if (proj === 'ray') { tone(1320, 0.08, 'sine', 0.026, 0, 1760); tone(880, 0.06, 'triangle', 0.02, 0.02); }
      else if (proj === 'void') { tone(180, 0.1, 'sawtooth', 0.03, 0, 90); tone(640, 0.06, 'triangle', 0.02, 0.03, 320); }
      else tone(150, 0.12, 'sawtooth', 0.03, 0, 70);
    },
    hitSoft() { tone(180, 0.05, 'triangle', 0.022, 0, 120); },
    hitHeavy() { tone(110, 0.16, 'sawtooth', 0.04, 0, 50); },
    kill() {
      const now = performance.now();
      if (now - lastKillSnd < 60) return;
      lastKillSnd = now;
      tone(300, 0.07, 'triangle', 0.028, 0, 160);
    },
    bossDown() { for (let i = 0; i < 6; i++) tone(220 * Math.pow(1.2, i), 0.14, 'triangle', 0.06, i * 0.08); },
    baseHit() { tone(90, 0.3, 'sawtooth', 0.07, 0, 50); tone(70, 0.3, 'square', 0.04, 0.05, 40); },
    waveClear() { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.16, 'triangle', 0.055, i * 0.09); }); },
    boss() { tone(70, 0.5, 'sawtooth', 0.065, 0, 45); tone(105, 0.5, 'square', 0.03, 0.1, 55); },
    over() { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.28, 'triangle', 0.06, i * 0.16); }); },
    coin() { tone(880, 0.06, 'sine', 0.04); tone(1320, 0.09, 'sine', 0.04, 0.05); },
    buy() { for (let i = 0; i < 3; i++) tone(600 * Math.pow(1.26, i), 0.1, 'triangle', 0.05, i * 0.07); },
    rv() { for (let i = 0; i < 4; i++) tone(523 * Math.pow(1.19, i), 0.1, 'sine', 0.05, i * 0.06); },
    start() { [440, 554, 659, 880].forEach(function (f, i) { tone(f, 0.12, 'triangle', 0.055, i * 0.08); }); },
    mythic() {
      [262, 330, 392, 523, 659, 784, 1047, 1319, 1568].forEach(function (f, i) { tone(f, 0.2, 'triangle', 0.065, i * 0.05); });
      tone(65, 0.8, 'sawtooth', 0.07, 0, 32);
      tone(2093, 0.6, 'sine', 0.05, 0.45);
    },
    wheelTick() { tone(1350, 0.022, 'square', 0.028, 0, 900); },
    wheelWin() { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.11, 'triangle', 0.06, i * 0.055); }); },
    wheelMiss() { tone(240, 0.24, 'triangle', 0.05, 0, 130); },
    combo(step) { tone(660 + Math.min(12, step) * 55, 0.07, 'triangle', 0.045); },
    bossWarn() { tone(180, 0.3, 'square', 0.05, 0); tone(180, 0.3, 'square', 0.05, 0.42); tone(120, 0.55, 'sawtooth', 0.055, 0.84, 70); },
    coopRx() { tone(880, 0.1, 'triangle', 0.05); tone(1174, 0.12, 'triangle', 0.05, 0.08); tone(1568, 0.2, 'sine', 0.045, 0.16); }
  };
  /* ───────────────────────── 5. 캔버스 & 슬라임 그림 캐시 ───────────────────────── */
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const DPR = Math.min(2.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);

  /* 원소 슬라임은 모두 캔버스 벡터로 그린다. 타이틀·상점·결과 화면용 미리보기는
     오프스크린 캔버스에 그려 dataURL 로 캐시한다. */
  const SLIME_IMG = {};
  function slimeDataURL(type, grade, px, skin) {
    const key = type + '|' + grade + '|' + px + '|' + (skin || 'default');
    if (SLIME_IMG[key]) return SLIME_IMG[key];
    const SZ = Math.max(32, Math.round(px));
    const cv = document.createElement('canvas');
    cv.width = SZ * 2; cv.height = SZ * 2;
    const c = cv.getContext('2d');
    c.scale(2, 2);
    // 정령왕은 황금 오라(반지름 42 설계단위)까지 담기도록 여백을 더 둔다
    const inner = SZ * (grade >= 4 ? 0.68 : (grade === 3 ? 0.74 : 0.8));
    drawSlimeSpriteOn(c, type, grade, SZ / 2, SZ / 2, inner, 0.9, 1, skin || 'default');
    let url = '';
    try { url = cv.toDataURL('image/png'); } catch (e) { url = ''; }
    SLIME_IMG[key] = url;
    return url;
  }
  function slimeImgTag(type, grade, px, skin, cls, style) {
    const url = slimeDataURL(type, grade, px, skin);
    return '<img' + (cls ? ' class="' + cls + '"' : '') + ' src="' + url + '" alt=""' +
      (style ? ' style="' + style + '"' : '') + '>';
  }

  function fitCanvas() {
    computeLayout();
    const st = $('canvasWrap') || $('stage');
    if (!st) return;
    const sw = Math.max(100, st.clientWidth);
    const sh = Math.max(100, st.clientHeight);
    const s = Math.min(sw / W, sh / H);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = Math.floor(W * s) + 'px';
    canvas.style.height = Math.floor(H * s) + 'px';
    DECOR_H = -1;   // 배경 장식 재생성
  }

  /* ───────────────────────── 6. 게임 상태 ───────────────────────── */
  const S = {
    phase: 'title',          // title | playing | intermission | gameover
    manual: false,           // 자동 루프 정지 (테스트용)
    modalOpen: false,
    wave: 0,
    lives: 10, maxLives: 10,
    gold: 30,
    speed: 1,
    time: 0,
    board: new Array(COLS * ROWS).fill(null),
    summonCount: 0,
    fieldAtkLv: 0,
    kills: 0, bossKills: 0, merges: 0,
    reviveUsed: false,
    spawnQueue: [], spawnTimer: 0, spawnInterval: 0.65,
    enemies: [], projectiles: [], particles: [], floaters: [], effects: [],
    selected: null, drag: null, pointer: null,
    interT: 0, waveBanner: null,
    shake: 0, flash: 0, flashColor: '#FFE9A8', baseHitT: 0,
    urgentWave: -1,
    boss: null,
    auraT: 0, auraMul: 1, unlockBanner: null,
    runGravel: 0, doubled: false, resultShown: false, newBest: false,
    /* v3 */
    aug: { aspd: 0, reaction: 0, crit: 0, gold: 0, discount: 0, mythic: 0 },
    augTaken: 0, augmentOffer: null, augmentWave: 0, bossKillWave: 0,
    combo: 0, comboT: 0, comboPop: 0, comboMax: 0,
    hitStop: 0, cutin: null, bossWarn: null, bossGhost: 1,
    mythicPair: null, lastWheel: null, wheelCount: 0,
    coop: false, coopReactions: 0, ai: null,
    /* v4 */
    augPicks: { aspd: 0, reaction: 0, crit: 0, gold: 0, discount: 0, mythic: 0 },
    fieldElem: { fire: 0, water: 0, grass: 0, lightning: 0, ice: 0, light: 0, dark: 0 },
    souls: 0,
    syn: null, synSig: '', synPrevT: {},
    splitQueue: [],
    stageClear: null,
    bossTierLabel: '',
    waveTotal: 0,
    /* v6 */
    stormBursts: 0,
    /* v7 */
    daily: null, dailyDone: false,
    /* v8 */
    relics: [], relicOffer: null, relicWave: 0, relicPending: false
  };

  /* ───────────────────────── 7. 일일 미션 ───────────────────────── */
  let missions = [];

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dateSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function ensureDaily() {
    const key = todayKey();
    if (LS.get('pd.daily.date', '') !== key) {
      LS.set('pd.daily.date', key);
      for (let i = 0; i < 3; i++) {
        LS.set('pd.daily.' + i + '.p', '0');
        LS.set('pd.daily.' + i + '.c', '0');
      }
      LS.set('pd.daily.bonus', '0');
    }
    const rng = mulberry32(dateSeed(key));
    const pool = MISSION_POOL.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    missions = pool.slice(0, 3).map(function (m, i) {
      const prog = Math.min(m.target, LS.num('pd.daily.' + i + '.p', 0));
      return Object.assign({}, m, { prog, claimed: LS.bool('pd.daily.' + i + '.c', false) });
    });
    updateMissionDot();
  }
  function updateMissionDot() {
    const d = $('missionDot');
    if (!d) return;
    const show = missions.some(function (m) { return !m.claimed && m.prog >= m.target; });
    d.hidden = !show;
  }
  function missionProgress(id, amount, setMin) {
    let changed = false;
    missions.forEach(function (m, i) {
      if (m.id !== id || m.claimed) return;
      const np = (setMin !== undefined)
        ? Math.max(m.prog, Math.min(m.target, setMin))
        : Math.min(m.target, m.prog + (amount || 1));
      if (np !== m.prog) {
        const wasDone = m.prog >= m.target;
        m.prog = np;
        LS.set('pd.daily.' + i + '.p', String(np));
        changed = true;
        if (!wasDone && np >= m.target) {
          toast('일일 미션 달성! ' + m.text);
          SFX.mission();
        }
      }
    });
    if (changed) updateMissionDot();
  }
  function rewardLabel(r) {
    const out = [];
    if (r.gravel) out.push('마나석 ' + r.gravel);
    if (r.gems) out.push('황금 젬 ' + r.gems);
    return out.join(' + ');
  }
  function claimMission(i) {
    const m = missions[i];
    if (!m || m.claimed || m.prog < m.target) return;
    m.claimed = true;
    LS.set('pd.daily.' + i + '.c', '1');
    if (m.reward.gravel) addGravel(m.reward.gravel);
    if (m.reward.gems) addGems(m.reward.gems);
    SFX.buy();
    toast('보상 받음: ' + rewardLabel(m.reward));
    if (missions.every(function (x) { return x.claimed; }) && !LS.bool('pd.daily.bonus', false)) {
      LS.set('pd.daily.bonus', '1');
      addGems(15);
      SFX.lucky();
      celebrate(18);
      toast('일일 미션 올클리어! 황금 젬 +15', 2400);
    }
    updateMissionDot();
  }

  /* ───────────────────────── 8. 토스트 · 모달 · 축하 연출 ───────────────────────── */
  const overlay = $('overlay');
  const sheet = $('sheet');
  let modal = null;
  let toastTimer = 0;

  function toast(msg, ms) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1900);
  }

  /* v5: 시너지 티어 발동 전용 배너 (토스트보다 크고 선명하게) */
  let synBannerTimer = 0, synBannerHideTimer = 0;
  function showSynBanner(sg, tier) {
    const el = $('synBanner');
    if (!el || !sg) return;
    el.style.setProperty('--sc', sg.color || '#FFD166');
    el.innerHTML =
      '<span class="sb-ic">' + sg.icon + '</span>' +
      '<div class="sb-body"><div class="sb-name">' + sg.name + ' 시너지' +
      '<span class="sb-tier">' + (tier >= 2 ? 'II 단계' : 'I 단계') + ' 발동!</span></div>' +
      '<div class="sb-desc">' + (sg.desc[tier - 1] || '') + '</div></div>';
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(synBannerTimer);
    clearTimeout(synBannerHideTimer);
    synBannerTimer = setTimeout(function () {
      el.classList.remove('show');
      synBannerHideTimer = setTimeout(function () { if (!el.classList.contains('show')) el.hidden = true; }, 260);
    }, 2300);
  }
  function hideSynBanner() {
    const el = $('synBanner');
    if (!el) return;
    clearTimeout(synBannerTimer);
    clearTimeout(synBannerHideTimer);
    el.classList.remove('show');
    el.hidden = true;
  }

  /* 상점·가챠·구매 체험용 축하 폭죽(순수 DOM, 페이지 밖으로 튀어나가도 클릭을 막지 않음) */
  const CONFETTI_COLORS = ['#EF4444', '#2563EB', '#16A34A', '#EAB308', '#7C3AED', '#FFC42E', '#F472B6'];
  function celebrate(n, colors) {
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    const ring = document.createElement('i');
    ring.className = 'celebrate-ring';
    layer.appendChild(ring);
    const cols = colors && colors.length ? colors : CONFETTI_COLORS;
    const cnt = n || 26;
    for (let i = 0; i < cnt; i++) {
      const s = document.createElement('i');
      s.className = 'confetti-bit';
      const a = Math.random() * Math.PI * 2;
      const d = 100 + Math.random() * 190;
      s.style.setProperty('--dx', Math.cos(a) * d + 'px');
      s.style.setProperty('--dy', (Math.sin(a) * d - 70) + 'px');
      s.style.setProperty('--rot', Math.round(Math.random() * 720 - 360) + 'deg');
      s.style.setProperty('--c', cols[i % cols.length]);
      s.style.animationDelay = (Math.random() * 0.1).toFixed(2) + 's';
      layer.appendChild(s);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 1500);
  }
  function flashSheet() {
    if (!sheet) return;
    sheet.classList.remove('sheet-flash');
    void sheet.offsetWidth;
    sheet.classList.add('sheet-flash');
    setTimeout(function () { sheet.classList.remove('sheet-flash'); }, 420);
  }
  function springTap(el) {
    if (!el) return;
    el.classList.remove('tap-spring');
    void el.offsetWidth;
    el.classList.add('tap-spring');
    setTimeout(function () { el.classList.remove('tap-spring'); }, 380);
  }
  function glowTap(el) {
    if (!el) return;
    el.classList.remove('tap-glow');
    void el.offsetWidth;
    el.classList.add('tap-glow');
    setTimeout(function () { el.classList.remove('tap-glow'); }, 480);
  }

  function openModal(def) {
    if (modal && modal.dispose) { try { modal.dispose(); } catch (e) {} }
    modal = def;
    S.modalOpen = true;
    sheet.className = 'sheet' + (def.cls ? ' ' + def.cls : '');
    sheet.innerHTML = def.html();
    sheet.scrollTop = 0;
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    if (def.onOpen) { try { def.onOpen(); } catch (e) { /* 화면 초기화 실패 무시 */ } }
  }
  function refreshModal() {
    if (!modal) return;
    const sc = sheet.scrollTop;
    sheet.className = 'sheet' + (modal.cls ? ' ' + modal.cls : '');
    sheet.innerHTML = modal.html();
    sheet.scrollTop = sc;
  }
  function closeModal(opts) {
    if (!modal) return;
    const m = modal;
    modal = null;
    S.modalOpen = false;
    if (m.dispose) { try { m.dispose(); } catch (e) {} }
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    sheet.innerHTML = '';
    sheet.className = 'sheet';
    if (m.onClose) { try { m.onClose(); } catch (e) {} }
    // 결과 화면에서 상점 등을 열었다가 닫으면 결과 화면으로 복귀
    if (!(opts && opts.silent) && !modal && S.phase === 'gameover' && S.resultShown) {
      openResultModal();
    }
  }
  function forceCloseModal() {
    if (modal && modal.dispose) { try { modal.dispose(); } catch (e) {} }
    modal = null;
    S.modalOpen = false;
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    sheet.innerHTML = '';
    sheet.className = 'sheet';
  }

  sheet.addEventListener('click', function (e) {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    ensureAudio();
    const act = el.dataset.act;
    const arg = el.dataset.arg;
    if (el.classList.contains('ubtn') || el.classList.contains('mini-btn') || el.classList.contains('mbtn') || el.classList.contains('btn')) {
      springTap(el); glowTap(el);
    }
    if (act === 'close') { SFX.click(); closeModal(); return; }
    if (modal && modal.onAction) modal.onAction(act, arg, el);
  });
  overlay.addEventListener('click', function (e) {
    if (e.target === overlay && modal && modal.closable) {
      SFX.click();
      closeModal();
    }
  });

  /* ───────────────────────── 9. 모달: 강화 / 미션 / 상점 / RV / 부활 / 결과 ───────────────────────── */

  /* --- 강화 (v4: 통합 강화 / 원소별 강화 탭) --- */
  let upgTab = 'all';
  function openUpgrades(tab) {
    if (tab === 'all' || tab === 'elem') upgTab = tab;
    openModal({
      kind: 'upgrade', closable: true,
      html: function () {
        const g = gravelCur();
        const inRun = S.phase === 'playing' || S.phase === 'intermission';
        const tabs = '<div class="tab-seg" role="tablist">' +
          '<button class="seg-btn ' + (upgTab === 'all' ? 'on' : '') + '" data-act="tab" data-arg="all" role="tab">통합 강화</button>' +
          '<button class="seg-btn ' + (upgTab === 'elem' ? 'on' : '') + '" data-act="tab" data-arg="elem" role="tab">원소별 강화</button>' +
          '</div>';
        if (upgTab === 'elem') {
          let rows = '';
          TYPE_KEYS.forEach(function (t) {
            const def = TYPES[t];
            const tr = TRAITS[t];
            const lvE = elemLv(t);
            const costE = elemCost(lvE);
            const maxE = lvE >= ELEM_UPG.max;
            const poorE = g < costE;
            const flv = elemFieldLv(t);
            const fcost = elemFieldCost(flv);
            const maxF = flv >= ELEM_FIELD.max;
            const poorF = S.gold < fcost;
            const locked = SPECIAL[t] && !isUnlocked(t);
            rows += '<div class="elem-row" data-elem="' + t + '">' +
              '<span class="elem-badge" style="--ec:' + def.color + '">' + tr.icon + '</span>' +
              '<div class="elem-info">' +
              '<div class="elem-name">' + def.el + ' 슬라임 <span class="ulv">영구 Lv.' + lvE + '/' + ELEM_UPG.max + '</span>' +
              (inRun ? '<span class="ulv">현장 Lv.' + flv + '/' + ELEM_FIELD.max + '</span>' : '') + '</div>' +
              '<div class="elem-desc">' + tr.short + ' · 공격력 +' + Math.round((elemAtkMul(t) - 1) * 100) + '% · 공속 +' + Math.round((elemAspdMul(t) - 1) * 100) + '%' +
              (locked ? ' · <b>잠김</b>' : '') + '</div>' +
              '</div>' +
              '<div class="elem-btns">' +
              '<button class="elem-btn ' + (maxE ? 'max' : (poorE || locked ? 'poor' : '')) + '" data-act="elem" data-arg="' + t + '">' + (maxE ? '영구 MAX' : '마나석 ' + costE) + '</button>' +
              (inRun ? '<button class="elem-btn gem ' + (maxF ? 'max' : (poorF || locked ? 'poor' : '')) + '" data-act="elemfield" data-arg="' + t + '">' + (maxF ? '현장 MAX' : '골드 ' + fcost) + '</button>' : '') +
              '</div></div>';
          });
          return '<div class="sheet-head"><h2>강화</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
            tabs +
            '<p class="muted">원소를 골라 집중 육성! <b>영구 강화</b>(마나석, 모든 판 유지)는 레벨당 공격력 +7%·공속 +2%, <b>현장 강화</b>(골드, 이번 판)는 레벨당 공격력 +10%·공속 +3%.</p>' +
            '<div class="sec-label">원소별 강화 <span class="cur-inline">보유 마나석 ' + fmt(g) + ' · 골드 ' + fmt(S.gold) + '</span></div>' +
            rows +
            '<p class="fine">같은 원소를 모으면 시너지가 발동하고, 원소별 강화를 올리면 그 원소 빌드가 강해져요. 특정 원소에 몰아주는 것이 전략의 핵심!</p>';
        }
        let rows = '';
        Object.keys(UPGRADES).forEach(function (k) {
          const u = UPGRADES[k];
          const lv = upgLv(k);
          const maxed = lv >= u.max;
          const cost = upgCost(u, lv);
          const poor = g < cost;
          rows += '<div class="urow">' +
            '<div class="uinfo"><div class="uname">' + u.name + '<span class="ulv">Lv.' + lv + ' / ' + u.max + '</span></div>' +
            '<div class="udesc">' + (maxed ? u.cur(lv) + ' · 최고 단계' : u.cur(lv) + ' → ' + u.next(lv)) + '</div></div>' +
            '<button class="ubtn ' + (maxed ? 'max' : (poor ? 'poor' : '')) + '" data-act="upg" data-arg="' + k + '">' +
            (maxed ? 'MAX' : '마나석 ' + cost) + '</button></div>';
        });
        let fieldHtml = '';
        if (inRun) {
          const flv = S.fieldAtkLv;
          const fcost = fieldCost(flv);
          const fpoor = S.gold < fcost;
          fieldHtml = '<div class="sec-label">이번 판 전용 <span class="cur-inline">골드 ' + fmt(S.gold) + '</span></div>' +
            '<div class="urow"><div class="uinfo"><div class="uname">현장 강화<span class="ulv">Lv.' + flv + '</span></div>' +
            '<div class="udesc">' + '공격력 +' + (flv * 6) + '%·속도 +' + (flv * 4) + '% → +' + ((flv + 1) * 6) + '%·+' + ((flv + 1) * 4) + '% (전체 원소)</div></div>' +
            '<button class="ubtn ' + (fpoor ? 'poor' : '') + '" data-act="field">골드 ' + fcost + '</button></div>';
        }
        let metaRows = '';
        const gm = gemsCur();
        META_KEYS.forEach(function (k) {
          const u = META_UPG[k];
          const lv = metaLv(k);
          const maxed = lv >= u.max;
          const cost = metaCost(u, lv);
          const poor = gm < cost;
          metaRows += '<div class="urow">' +
            '<div class="uinfo"><div class="uname">' + u.name + '<span class="ulv">Lv.' + lv + ' / ' + u.max + '</span></div>' +
            '<div class="udesc">' + (maxed ? u.cur(lv) + ' · 최고 단계' : u.cur(lv) + ' → ' + u.next(lv)) + '</div></div>' +
            '<button class="ubtn gem ' + (maxed ? 'max' : (poor ? 'poor' : '')) + '" data-act="meta" data-arg="' + k + '">' +
            (maxed ? 'MAX' : '젬 ' + cost) + '</button></div>';
        });
        return '<div class="sheet-head"><h2>강화</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          tabs +
          '<p class="muted">마나석은 판이 끝날 때마다 쌓여요. 영구 강화는 다음 판에도 계속 유지됩니다.</p>' +
          '<div class="sec-label">영구 강화 <span class="cur-inline">보유 마나석 ' + fmt(g) + '</span></div>' +
          rows + fieldHtml +
          '<div class="sec-label">메타 성장 · 영구 스탯 <span class="cur-inline">' + ic('gem') + ' ' + fmt(gm) + '</span></div>' +
          '<p class="muted" style="margin:0 0 8px">황금 젬으로 기본 스탯을 영구히 올려요. 모든 판에 계속 적용돼요.</p>' +
          metaRows +
          '<p class="fine">영구 강화: 공격력 +8%·소환 할인 -4%·치명타 +3% · 현장 강화: 공격력 +6%·공격속도 +4% (이번 판에서만) · 메타 성장: 황금 젬, 모든 판 유지 · 원소별 강화는 옆 탭!</p>';
      },
      onAction: function (act, arg) {
        if (act === 'tab') {
          SFX.click();
          upgTab = arg === 'elem' ? 'elem' : 'all';
          refreshModal();
          return;
        }
        if (act === 'upg') {
          const u = UPGRADES[arg];
          if (!u) return;
          const lv = upgLv(arg);
          if (lv >= u.max) return;
          const cost = upgCost(u, lv);
          if (gravelCur() < cost) { toast('마나석이 부족해요 (' + cost + ' 필요)'); SFX.err(); return; }
          addGravel(-cost);
          LS.set('pd.upg.' + arg, lv + 1);
          SFX.power(); refreshModal(); flashSheet(); syncHUD();
          toast(u.name + ' Lv.' + (lv + 1) + '! ' + u.next(lv), 2300);
        } else if (act === 'elem') {
          const t = arg;
          if (!TYPES[t]) return;
          if (SPECIAL[t] && !isUnlocked(t)) { toast(TYPES[t].el + ' 원소는 아직 잠겨 있어요 (조합 도감에서 해금)'); SFX.err(); return; }
          const lv = elemLv(t);
          if (lv >= ELEM_UPG.max) return;
          const cost = elemCost(lv);
          if (gravelCur() < cost) { toast('마나석이 부족해요 (' + cost + ' 필요)'); SFX.err(); return; }
          addGravel(-cost);
          LS.set('pd.elem.' + t, lv + 1);
          SFX.power(); refreshModal(); flashSheet(); syncHUD();
          checkAchievements();
          toast(TYPES[t].el + ' 원소 영구 강화 Lv.' + (lv + 1) + '! 공격력 +' + Math.round((elemAtkMul(t) - 1) * 100) + '% · 공속 +' + Math.round((elemAspdMul(t) - 1) * 100) + '%', 2400);
        } else if (act === 'elemfield') {
          const t = arg;
          if (!TYPES[t]) return;
          if (SPECIAL[t] && !isUnlocked(t)) { toast(TYPES[t].el + ' 원소는 아직 잠겨 있어요'); SFX.err(); return; }
          const flv = elemFieldLv(t);
          if (flv >= ELEM_FIELD.max) return;
          const fcost = elemFieldCost(flv);
          if (S.gold < fcost) { toast('골드가 부족해요 (' + fcost + ' 필요)'); SFX.err(); return; }
          S.gold -= fcost;
          S.fieldElem[t] = flv + 1;
          SFX.power(); refreshModal(); flashSheet(); syncHUD();
          toast(TYPES[t].el + ' 현장 강화 Lv.' + (flv + 1) + '! 공격력 +' + Math.round((elemAtkMul(t) - 1) * 100) + '% · 공속 +' + Math.round((elemAspdMul(t) - 1) * 100) + '%', 2400);
        } else if (act === 'meta') {
          const u = META_UPG[arg];
          if (!u) return;
          const lv = metaLv(arg);
          if (lv >= u.max) return;
          const cost = metaCost(u, lv);
          if (gemsCur() < cost) { toast('황금 젬이 부족해요 (' + cost + ' 필요)'); SFX.err(); return; }
          addGems(-cost);
          LS.set('pd.meta.' + arg, lv + 1);
          SFX.power(); refreshModal(); flashSheet(); syncHUD();
          toast(u.name + ' Lv.' + (lv + 1) + '! ' + u.next(lv) + ' · 모든 판 영구 적용', 2300);
        } else if (act === 'field') {
          const fcost = fieldCost(S.fieldAtkLv);
          if (S.gold < fcost) { toast('골드가 부족해요 (' + fcost + ' 필요)'); SFX.err(); return; }
          S.gold -= fcost;
          S.fieldAtkLv++;
          SFX.power();
          const cx = W / 2, cy = BOARD_Y + BOARD_H / 2;
          S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: 126, color: '#FFC42E', lw: 6, life: 0.6, max: 0.6 });
          S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: 74, color: '#FFFFFF', lw: 3, life: 0.45, max: 0.45 });
          addFloater(cx, cy - 36, 'POWER UP! +' + (S.fieldAtkLv * 6) + '%', '#FFE066', 22, 1.35, true);
          addFloater(cx, cy + 2, '공격력·공격속도 UP!', '#FFFFFF', 15, 1.35);
          burst(cx, cy, 18, '#FFE27A', 1.5);
          S.flash = Math.max(S.flash, 0.14); S.flashColor = '#FFF3C4';
          refreshModal(); flashSheet(); syncHUD();
          toast('현장 강화 Lv.' + S.fieldAtkLv + '! 공격력 +' + (S.fieldAtkLv * 6) + '% · 공격속도 +' + (S.fieldAtkLv * 4) + '%', 2400);
        }
      }
    });
  }

  /* --- 미션 --- */
  function openMissions() {
    ensureDaily();
    openModal({
      kind: 'mission', closable: true,
      html: function () {
        const rows = missions.map(function (m, i) {
          const pct = Math.min(100, Math.round((m.prog / m.target) * 100));
          const done = m.prog >= m.target;
          let btn;
          if (m.claimed) btn = '<button class="mbtn done" disabled>받음</button>';
          else if (done) btn = '<button class="mbtn" data-act="claim" data-arg="' + i + '">보상 받기</button>';
          else btn = '<button class="mbtn wait" disabled>' + m.prog + '/' + m.target + '</button>';
          return '<div class="mrow">' +
            '<div class="mhead"><div><div class="mname">' + m.text + '</div><div class="mreward">보상 <b>' + rewardLabel(m.reward) + '</b></div></div>' + btn + '</div>' +
            '<div class="pbar ' + (done ? 'done' : '') + '"><i style="width:' + pct + '%"></i></div>' +
            '<div class="mprog">' + m.prog + ' / ' + m.target + (m.claimed ? ' · 받음' : '') + '</div></div>';
        }).join('');
        const all = missions.every(function (m) { return m.claimed; });
        return '<div class="sheet-head"><h2>일일 미션</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<p class="muted">매일 자정에 새 미션 3개가 열려요. 3개 모두 받으면 황금 젬 +15!</p>' +
          rows +
          (all ? '<div class="gravel-box"><div class="g-lbl">오늘의 미션 올클리어</div><div class="g-num">+15 <small>황금 젬</small></div></div>' : '') +
          '<p class="fine">진행 상황은 게임을 하다 보면 자동으로 올라가요.</p>';
      },
      onAction: function (act, arg) {
        if (act === 'claim') {
          claimMission(parseInt(arg, 10));
          refreshModal();
          syncHUD();
        }
      }
    });
  }

  /* --- 도감: [EX] 조합 · 원소 특성/사거리 · 시너지 · 해금 이벤트 --- */
  function openEvents() {
    openModal({
      kind: 'event', closable: true,
      html: function () {
        const best = Math.max(LS.num('pd.bestWave', 0), S.wave || 0);
        const king = LS.bool('pd.kingAwake', false);
        const gems = gemsCur();
        const inRun = S.phase === 'playing' || S.phase === 'intermission';
        function card(key) {
          const meta = SPECIAL[key];
          const un = isUnlocked(key);
          let body;
          if (un) {
            body = '<div class="ev-preview">' + slimeImgTag(key, 4, 112, '', 'ev-img') + '</div>' +
              '<div class="ev-state done">해금 완료 · 소환 풀 합류!</div>' +
              '<div class="ev-desc">' + TRAITS[key].icon + ' <b>' + TRAITS[key].name + '</b> — ' + TRAITS[key].desc + '</div>' +
              '<div class="ev-king">정령왕 각성: <b>' + KINGS[key].title + '</b> · 궁극기 <b>' + SKILLS[key].legend.name + '</b></div>';
          } else {
            const pct = Math.min(100, Math.round(best / meta.wave * 100));
            body = '<div class="ev-preview mystery"><img class="mystery-img" src="' + mysteryDataURL(key) + '" alt=""><span>?</span></div>' +
              '<div class="ev-state">잠김 · 아직 만날 수 없어요</div>' +
              '<div class="ev-cond"><div class="ev-cond-row"><span>웨이브 ' + meta.wave + ' 달성</span><b>' + Math.min(best, meta.wave) + ' / ' + meta.wave + '</b></div>' +
              '<div class="pbar"><i style="width:' + pct + '%"></i></div></div>' +
              (meta.alt ? '<div class="ev-cond"><div class="ev-cond-row"><span>' + meta.alt + '</span><b>' + (king ? '1 / 1' : '0 / 1') + '</b></div>' +
                '<div class="pbar"><i style="width:' + (king ? 100 : 0) + '%"></i></div></div>' : '') +
              '<div class="ev-desc">' + TRAITS[key].icon + ' <b>' + TRAITS[key].name + '</b> — ' + TRAITS[key].desc + '</div>' +
              '<button class="mini-btn" data-act="unlock" data-arg="' + key + '" ' + (gems < meta.cost ? 'disabled' : '') + '>즉시 해금 (황금 젬 ' + meta.cost + ')</button>';
          }
          return '<div class="ev-card ' + (un ? 'unlocked' : 'locked') + '" style="--ec:' + meta.color + '">' +
            '<div class="ev-head"><span class="ev-name">' + meta.glyph + ' ' + meta.name + '</span>' + (un ? '<span class="tag">해금</span>' : '<span class="tag">잠김</span>') + '</div>' +
            body + '</div>';
        }
        let recHtml = '';
        const avail = mythicAvailable();
        MYTHIC_KEYS.forEach(function (id) {
          const r = MYTHICS[id];
          const found = LS.bool('pd.mythic.' + id, false);
          const pair = !!(avail && avail.id === id);
          const goldOk = S.gold >= EX_COST;
          const soulOk = S.souls >= EX_SOULS;
          const ready = pair && goldOk && soulOk;
          let tag, tagCls;
          if (ready) { tag = '융합 가능!'; tagCls = 'ready'; }
          else if (pair) { tag = (soulOk ? '골드 부족' : '정령핵 부족'); tagCls = ''; }
          else if (found) { tag = '발견'; tagCls = 'found'; }
          else { tag = '미발견'; tagCls = ''; }
          recHtml += '<div class="rec-card ' + (found ? 'found ' : '') + (ready ? 'ready' : '') + '">' +
            '<div class="rec-head"><span class="rec-name"><span class="rec-ex">EX</span> ' + r.name + '<small>' + r.title + '</small></span>' +
            '<span class="rec-tag ' + tagCls + '">' + tag + '</span></div>' +
            '<div class="rec-flow">' +
              '<div class="rec-unit">' + slimeImgTag(r.req[0], 4, 92) + '<span>' + KINGS[r.req[0]].short + '</span></div>' +
              '<span class="rec-plus">+</span>' +
              '<div class="rec-unit">' + slimeImgTag(r.req[1], 4, 92) + '<span>' + KINGS[r.req[1]].short + '</span></div>' +
              '<span class="rec-arrow">➜</span>' +
              '<div class="rec-unit">' + mythicImgTag(id, 92) + '<span>' + r.name + '</span></div>' +
            '</div>' +
            '<div class="rec-desc">' + r.desc + '</div>' +
            '<div class="rec-desc"><b>융합 조건:</b> 전설 정령왕 ' + KINGS[r.req[0]].short + ' + ' + KINGS[r.req[1]].short +
              ' · 골드 ' + EX_COST + '(보유 ' + fmt(S.gold) + ') · 정령핵 ' + EX_SOULS + '(보유 ' + S.souls + ')' +
              (inRun ? '' : ' <em>(게임 중에만 융합 가능)</em>') + '</div>' +
            (ready ? '<button class="mini-btn rec-go" data-act="fuse" data-arg="' + id + '">바로 EX 융합! (골드 ' + EX_COST + ' · 핵 ' + EX_SOULS + ')</button>' : '') +
            '</div>';
        });
        let traitRows = '';
        TYPE_KEYS.forEach(function (t) {
          const def = TYPES[t], tr = TRAITS[t];
          const locked = SPECIAL[t] && !isUnlocked(t);
          traitRows += '<div class="urow" style="padding:7px 10px"><div class="uinfo">' +
            '<div class="uname">' + tr.icon + ' ' + def.el + ' 슬라임 <span class="ulv">' + def.role + '</span>' +
            (locked ? ' <span class="ulv">잠김</span>' : '') + '</div>' +
            '<div class="udesc"><b>' + tr.name + '</b> · ' + tr.desc + ' · 사거리 ×' + ARCH_RANGE[t].toFixed(2) + '</div></div></div>';
        });
        return '<div class="sheet-head"><h2>조합 · 원소 도감</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          /* v9: 몬스터·보스 도감 진입 동선 (인게임 메뉴 → 도감) */
          '<button class="cdx-entry-btn" data-act="opencodex" aria-label="몬스터·보스 도감 열기 — 원소 상성 가이드와 누적 처치 기록">' +
            '<span class="cdx-entry-ic" aria-hidden="true">📘</span>' +
            '<span class="cdx-entry-txt"><b>몬스터·보스 도감</b><i>상성 가이드 · 누적 처치 기록 · 발견 보상</i></span>' +
            '<span class="cdx-entry-go" aria-hidden="true">보기 ›</span></button>' +
          '<p class="muted">5단계 전설 정령왕 둘 + <b>골드 ' + EX_COST + ' + 정령핵 ' + EX_SOULS + '</b>로 6단계 <b>EX</b> 융합! (정령핵은 5웨이브마다 찾아오는 보스를 잡으면 1개, 50웨이브 대왕 보스는 2개)</p>' +
          recHtml +
          '<div class="sec-label">원소별 특성 · 사거리</div>' +
          traitRows +
          '<div class="sec-label">원소 시너지 (보드에 모으면 자동 발동)</div>' +
          SYNERGIES.map(function (sg) {
            const needTxt = sg.combo
              ? sg.combo.map(function (t) { return TYPES[t].el; }).join(' + ') + ' ' + sg.tiers.join(' / ') + '개씩'
              : sg.tiers.join(' / ') + '개';
            return '<div class="urow" style="padding:7px 10px"><div class="uinfo"><div class="uname">' + sg.icon + ' ' + sg.name +
              '<span class="ulv">' + needTxt + (sg.combo ? ' 조합' : '') + '</span></div>' +
              '<div class="udesc">' + sg.desc.map(function (_, i) { return synDescClean(sg, i); }).join(' → ') + '</div></div></div>';
          }).join('') +
          '<div class="sec-label">보스 기믹 (탄 5W·10W·15W… 순환)</div>' +
          ['shield', 'summon', 'slowres'].map(function (gk) {
            const g = BOSS_GIM[gk];
            const exW = ['5·20·35W', '10·25·40W', '15·30·45W'][GIM_ROT.indexOf(gk)];
            return '<div class="urow" style="padding:7px 10px"><div class="uinfo"><div class="uname">' + g.icon + ' ' + g.name +
              '<span class="ulv">' + exW + ' 보스</span></div>' +
              '<div class="udesc">' + g.desc + '</div></div></div>';
          }).join('') +
          '<div class="sec-label">원소 정령 해금 이벤트</div>' +
          '<p class="muted">특별한 원소 정령을 해금하면 소환 풀에 합류해요. 일반 슬라임보다 조금 낮은 확률로 등장!</p>' +
          card('light') + card('dark') +
          '<p class="fine">해금된 원소도 소환·합성·판매·스킬·시너지가 일반 슬라임과 똑같이 동작해요.</p>';
      },
      onAction: function (act, arg) {
        if (act === 'opencodex') { SFX.click(); openCodex('mon'); return; }
        if (act === 'unlock') {
          const meta = SPECIAL[arg];
          if (!meta || isUnlocked(arg)) return;
          if (gemsCur() < meta.cost) { toast('황금 젬이 부족해요 (' + meta.cost + ' 필요)'); SFX.err(); return; }
          addGems(-meta.cost);
          SFX.buy();
          unlockElement(arg, '황금 젬 해금');
          refreshModal();
          syncHUD();
        } else if (act === 'fuse') {
          if (fuseMythic(arg)) closeModal({ silent: true });
          else refreshModal();
        }
      }
    });
  }

  /* --- v4: 도전과제 --- */
  function openAchievements() {
    checkAchievements();
    openModal({
      kind: 'ach', closable: true,
      html: function () {
        let done = 0, claimed = 0;
        const rows = ACHIEVEMENTS.map(function (a) {
          const un = achUnlocked(a.id), cl = achClaimed(a.id);
          const p = achProgress(a);
          if (un) done++;
          if (cl) claimed++;
          const pct = Math.min(100, Math.round((p / a.target) * 100));
          let btn;
          if (cl) btn = '<button class="ach-btn done" disabled>받음</button>';
          else if (un) btn = '<button class="ach-btn" data-act="claim" data-arg="' + a.id + '">보상 받기</button>';
          else btn = '<button class="ach-btn wait" disabled>' + p + '/' + a.target + '</button>';
          return '<div class="ach-row ' + (cl ? 'claimed' : (un ? 'unlocked' : '')) + '" data-ach="' + a.id + '">' +
            '<span class="ach-ic">' + a.icon + '</span>' +
            '<div class="ach-body"><div class="ach-name">' + a.name + (un && !cl ? ' <span class="rec-tag ready">달성!</span>' : '') + '</div>' +
            '<div class="ach-desc">' + a.desc + '</div>' +
            '<div class="pbar ' + (un ? 'done' : '') + '"><i style="width:' + pct + '%"></i></div>' +
            '<div class="ach-prog"><span class="ach-reward">보상 ' + rewardLabel(a.reward) + '</span> · ' + p + ' / ' + a.target + '</div></div>' +
            btn + '</div>';
        }).join('');
        return '<div class="sheet-head"><h2>도전과제</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<div class="ach-summary"><span>🏆 달성 ' + done + ' / ' + ACHIEVEMENTS.length + '</span><span>보상 수령 ' + claimed + '</span></div>' +
          '<p class="muted">달성한 도전과제는 <b>보상 받기</b>를 눌러야 보상이 들어와요. 기록은 영구 저장됩니다.</p>' +
          rows +
          '<p class="fine">도감·시너지·웨이브·보스·개별 강화 등 다양한 도전과제가 있어요.</p>';
      },
      onAction: function (act, arg) {
        if (act === 'claim') {
          if (claimAchievement(arg)) { refreshModal(); syncHUD(); }
        }
      }
    });
  }

  /* --- v4: 시너지 배지 패널 (컴팩트 스트립) --- */
  let synBarSig = '';
  function renderSynergyBar() {
    const bar = $('synergyBar');
    if (!bar) return;
    /* v5: 타이틀에서는 장식 보드 시너지 대신 깔끔한 안내 칩 하나만 */
    if (S.phase === 'title') {
      if (synBarSig !== 'title') {
        synBarSig = 'title';
        bar.innerHTML = '<span class="syn-chip hint">같은 원소 슬라임을 모아 시너지를 발동시키세요!</span>';
      }
      return;
    }
    const groups = [];
    const showOrder = ['fire', 'water', 'grass', 'lightning', 'ice', 'light', 'dark', 'storm', 'melt', 'harmony'];
    for (const k of showOrder) {
      const cnt = synCount(k);
      const t = synTier(k);
      if (cnt > 0 || t > 0) groups.push(k);
    }
    if (synTier('prism') > 0 || (S.syn && S.syn.exCount > 0)) groups.push('prism');
    /* 활성 → 진행 중 순으로 정렬 */
    groups.sort(function (a, b) { return synTier(b) - synTier(a); });
    const sig = groups.map(function (k) { return k + ':' + synCount(k) + ':' + synTier(k); }).join('|');
    if (sig === synBarSig) return;
    synBarSig = sig;
    let html = '';
    if (!groups.length) {
      html = '<span class="syn-chip hint">원소를 배치하면 시너지 발동!</span>';
    } else {
      for (const k of groups) {
        const sg = SYN_MAP[k];
        const cnt = synCount(k);
        const t = synTier(k);
        const need = synNextNeed(k);
        const pips = sg.tiers.length >= 2
          ? '<span class="syn-pips"><i class="' + (t >= 1 ? 'on' : '') + '"></i><i class="' + (t >= 2 ? 'on' : '') + '"></i></span>'
          : '<span class="syn-pips"><i class="' + (t >= 1 ? 'on' : '') + '"></i></span>';
        html += '<button class="syn-chip ' + (t > 0 ? 't' + t : '') + '" data-syn="' + k + '" style="--sc:' + sg.color + '" aria-label="' + sg.name + ' 시너지 ' + cnt + '/' + need + '">' +
          '<span class="syn-ic">' + sg.icon + '</span><b>' + cnt + '</b><span class="syn-next">/' + need + '</span>' + pips + '</button>';
      }
    }
    html += '<button class="syn-info-btn" data-syn="info" aria-label="시너지 설명">효과 ?</button>';
    bar.innerHTML = html;
  }

  function openSynergyModal(selKey) {
    computeSynergy();
    openModal({
      kind: 'synergy', closable: true, cls: 'synergy-sheet',
      html: function () {
        computeSynergy();
        const rows = SYNERGIES.map(function (sg) {
          const cnt = synCount(sg.key);
          const t = synTier(sg.key);
          const need = synNextNeed(sg.key);
          const tag = t > 0 ? ('발동 ' + (t === 1 ? 'I' : 'II')) : '대기';
          let d = '';
          for (let i = 0; i < sg.desc.length; i++) {
            d += '<div><b>[' + synTierTag(sg, i) + (t > i ? ' ✓' : '') + ']</b> ' + synDescClean(sg, i) + '</div>';
          }
          return '<div class="syn-row ' + (t > 0 ? 't' + t : '') + (selKey === sg.key ? ' sel' : '') + '" data-syn-row="' + sg.key + '" style="--sc:' + sg.color + '">' +
            '<span class="syn-row-ic">' + sg.icon + '</span>' +
            '<div class="syn-row-body"><div class="syn-row-head"><span class="syn-row-name">' + sg.name + '</span>' +
            '<span class="syn-row-cnt">' + cnt + ' / ' + need + '</span>' +
            '<span class="syn-row-tag ' + (t > 0 ? 'on' : '') + '">' + tag + '</span></div>' +
            '<div class="syn-row-desc">' + d + '</div></div></div>';
        }).join('');
        return '<div class="sheet-head"><h2>원소 시너지</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<p class="muted">보드에 같은 원소 슬라임을 모으면 자동으로 발동해요. 색이 진해진 배지 = 발동 중!</p>' +
          rows +
          '<p class="fine">시너지는 보드 구성이 바뀌면 즉시 다시 계산돼요. 위쪽 시너지 바의 배지를 눌러도 이 설명이 열려요.</p>';
      }
    });
  }

  /* --- 상점 (시뮬레이션) --- */
  let shopBanner = null;

  function shopItemHtml(key) {
    const it = SHOP[key];
    const owned = own(key);
    return '<div class="shop-item">' +
      '<div class="shop-top"><span class="shop-name">' + it.name + '</span><span class="tag">' + it.tag + '</span></div>' +
      '<ul class="shop-perks">' + it.perks.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>' +
      '<div class="shop-foot"><span class="price">' + it.price.toLocaleString('ko-KR') + '원</span>' +
      '<button class="mini-btn ' + (owned ? 'owned' : '') + '" data-act="buy" data-arg="' + key + '" ' + (owned ? 'disabled' : '') + '>' +
      (owned ? '보유 중' : '구매') + '</button></div></div>';
  }

  function openShop() {
    openModal({
      kind: 'shop', closable: true,
      html: function () {
        const list = ownedSkins();
        const curSkin = currentSkin();
        let banner = '';
        if (shopBanner) {
          const sk = SKINS[shopBanner.skin];
          banner = '<div class="gacha-result" style="margin:10px 0 4px">' + slimeImgTag('fire', 1, 112, shopBanner.skin) +
            '<div><div class="gr-title">' + (shopBanner.dup ? '중복 꾸밈 · 마나석 +25' : sk.name + ' 꾸밈 획득!') + '</div>' +
            '<div class="gr-sub">' + (shopBanner.dup ? '이미 가진 꾸밈이라 마나석으로 바꿨어요.' : '꾸밈이 적용됐어요. 모든 슬라임에 장식이 붙어요.') + '</div></div></div>';
        }
        const chipIds = ['default'].concat(list.filter(function (id) { return id !== 'default'; }));
        const chips = chipIds.map(function (id) {
          const sk = SKINS[id];
          if (!sk) return '';
          return '<button class="skin-chip ' + (curSkin === id ? 'on' : '') + '" data-act="equip" data-arg="' + id + '">' +
            slimeImgTag('fire', 1, 64, id) + sk.name + (curSkin === id ? ' · 사용 중' : '') + '</button>';
        }).join('');
        const gems = gemsCur();
        return '<div class="sheet-head"><h2>상점</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<p class="muted">체험용 시뮬레이션 상점이에요. 실제 결제는 되지 않아요.</p>' +
          banner +
          '<div class="sec-label">보석 · 패스 상품</div>' +
          shopItemHtml('noAds') + shopItemHtml('starter') + shopItemHtml('pass') +
          '<div class="sec-label">황금 젬 꾸밈 뽑기 <span class="cur-inline">' + ic('gem') + ' ' + fmt(gems) + '</span></div>' +
          '<div class="gacha-box">' +
            '<div class="gacha-head"><span class="gacha-title">슬라임 꾸밈 5종</span><span class="muted" style="margin:0">1회 30</span></div>' +
            '<div class="skin-row">' + chips + '</div>' +
            '<button class="mini-btn" data-act="gacha" ' + (gems < 30 ? 'disabled' : '') + '>뽑기 (황금 젬 30)</button>' +
            '<p class="muted" style="margin:0;font-size:11.5px">반짝이 28% · 리본 26% · 별빛 22% · 하트 16% · 무지개 8% · 중복은 마나석 25개</p>' +
          '</div>' +
          '<p class="fine">※ 정식 출시 시 Google Play Billing과 AdMob 보상형 광고로 연결됩니다. 지금은 수익화 자리 체험용입니다.</p>';
      },
      onAction: function (act, arg) {
        if (act === 'buy') { SFX.click(); openConfirmBuy(arg); }
        else if (act === 'gacha') { drawGacha(); }
        else if (act === 'equip') { equipSkin(arg); SFX.click(); refreshModal(); }
      }
    });
  }

  function openConfirmBuy(key) {
    const it = SHOP[key];
    if (!it) return;
    openModal({
      kind: 'confirm', closable: false,
      html: function () {
        return '<div class="sheet-head"><h2>구매 확인</h2><button class="x-btn" data-act="cancel" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<div class="shop-item" style="margin-top:8px">' +
            '<div class="shop-top"><span class="shop-name">' + it.name + '</span><span class="tag">' + it.tag + '</span></div>' +
            '<ul class="shop-perks">' + it.perks.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>' +
            '<div class="shop-foot"><span class="price">' + it.price.toLocaleString('ko-KR') + '원</span><span class="tag">시뮬레이션</span></div>' +
          '</div>' +
          '<p class="muted">이 화면은 체험용 구매 시뮬레이션입니다. 실제로 돈이 청구되지 않아요. 정식 출시에서는 Google Play 결제 창이 뜹니다.</p>' +
          '<div style="height:12px"></div>' +
          '<button class="btn btn-key" data-act="dobuy" data-arg="' + key + '">체험 구매 완료 (무료)</button>' +
          '<button class="btn btn-ghost" data-act="cancel">취소</button>';
      },
      onAction: function (act, arg) {
        if (act === 'dobuy') { doBuy(arg); openShop(); }
        else if (act === 'cancel') { SFX.click(); openShop(); }
      }
    });
  }

  function doBuy(key) {
    if (own(key)) { toast('이미 보유 중이에요'); return; }
    LS.set('pd.own.' + key, '1');
    if (key === 'noAds') {
      addGems(100);
      toast('광고 제거 적용! RV 보상이 바로 지급돼요 · 황금 젬 +100', 2600);
    } else if (key === 'starter') {
      addGems(300); addGravel(400); addSkin('rainbow');
      toast('스타터 팩 적용! 황금 젬 +300 · 마나석 +400 · 무지개 꾸밈!', 2800);
    } else if (key === 'pass') {
      addGems(120);
      if (S.phase === 'playing' || S.phase === 'intermission') {
        S.maxLives = maxLives();
        S.lives = Math.min(S.maxLives, S.lives + 2);
      }
      toast('웨이브 패스 적용! 황금 젬 +120 · 골드 +20% · 기지 생명 +2!', 2800);
    }
    SFX.fanfare();
    celebrate(34);
    flashSheet();
    syncHUD();
  }

  function drawGacha() {
    if (gemsCur() < 30) { toast('황금 젬이 30개 필요해요'); SFX.err(); return; }
    addGems(-30);
    const pool = SKIN_KEYS.filter(function (k) { return k !== 'default'; });
    let total = 0;
    pool.forEach(function (k) { total += SKINS[k].weight; });
    let r = Math.random() * total;
    let got = pool[pool.length - 1];
    for (const k of pool) {
      r -= SKINS[k].weight;
      if (r < 0) { got = k; break; }
    }
    if (ownedSkins().includes(got)) {
      addGravel(25);
      shopBanner = { dup: true, skin: got };
      SFX.buy();
      celebrate(14, ['#FFC42E', '#FFE27A', '#FFFFFF']);
      toast('중복! 마나석 +25', 2200);
    } else {
      addSkin(got);
      shopBanner = { dup: false, skin: got };
      SFX.fanfare();
      celebrate(got === 'rainbow' ? 44 : 30);
      toast(SKINS[got].name + ' 꾸밈 획득!', 2400);
    }
    refreshModal();
    flashSheet();
    syncHUD();
  }

  /* --- 보상형 광고(RV) 모달 --- */
  function openRV(opts) {
    let remain = own('noAds') ? 0 : 3;
    let claimed = false;
    let timer = 0;
    if (remain > 0) {
      timer = setInterval(function () {
        if (!modal || modal.kind !== 'rv') { clearInterval(timer); return; }
        remain = Math.max(0, remain - 1);
        refreshModal();
        if (remain <= 0) { clearInterval(timer); SFX.coin(); }
      }, 1000);
    }
    openModal({
      kind: 'rv', closable: true, cls: 'rv',
      dispose: function () { clearInterval(timer); },
      html: function () {
        const ready = remain <= 0;
        const screen = ready
          ? '<div class="rv-ready">' + (own('noAds') ? '광고 제거 보유 · 즉시 지급' : '시청 완료!') + '<br><b>' + opts.rewardLabel + '</b></div>'
          : '<div class="rv-count">' + remain + '</div>' +
            '<div class="rv-bar"><i style="width:' + Math.round(((3 - remain) / 3) * 100) + '%"></i></div>' +
            '<div class="rv-small">광고를 시청하는 중… (' + remain + '초)</div>';
        return '<div class="rv-badge-wrap"><span class="rv-badge">보상형 광고 자리 · 시뮬레이션</span></div>' +
          '<h2 class="rv-title">' + opts.title + '</h2>' +
          '<p class="muted">' + opts.desc + '</p>' +
          '<div class="rv-screen">' + screen + '</div>' +
          '<button class="btn btn-key" data-act="claim" ' + (ready ? '' : 'disabled') + '>' + (ready ? '보상 받기' : '잠시만 기다려 주세요') + '</button>' +
          '<button class="btn btn-ghost" data-act="close">' + (ready ? '닫기' : '광고 그만 보기') + '</button>' +
          '<p class="fine">출시 시 AdMob Rewarded 광고로 연결됩니다. 지금은 체험용 시뮬레이션이에요.</p>';
      },
      onAction: function (act) {
        if (act === 'claim' && remain <= 0 && !claimed) {
          claimed = true;
          clearInterval(timer);
          closeModal({ silent: true });
          SFX.rv();
          missionProgress('rv', 1);
          if (opts.onReward) opts.onReward();
          syncHUD();
        }
      },
      onClose: function () {
        if (!claimed && opts.onCancel) opts.onCancel();
      }
    });
  }

  /* --- v3: RV 보상 허브 (질주 · 긴급 소환 · 룰렛 무료 스핀) --- */
  function openRvHub() {
    openModal({
      kind: 'rvhub', closable: true,
      html: function () {
        const inRun = S.phase === 'playing' || S.phase === 'intermission';
        if (!inRun) {
          return '<div class="sheet-head"><h2>RV 보상</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
            '<p class="muted">게임을 시작하면 보상형 광고(RV) 보상을 받을 수 있어요. (체험용 시뮬레이션)</p>' +
            '<p class="fine">질주 부스트 ×2 · 긴급 소환 1회 · 운빨 룰렛 무료 스핀 — 광고 제거 패스 보유 시 즉시 지급!</p>';
        }
        const rush = rushLeftMs();
        const urgentOk = S.urgentWave !== S.wave && emptyTiles().length > 0;
        return '<div class="sheet-head"><h2>RV 보상</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<p class="muted">보상형 광고를 보면 받는 무료 보상 3종이에요. (체험용 시뮬레이션)</p>' +
          '<div class="urow"><div class="uinfo"><div class="uname">질주 부스트 ×2<span class="ulv">' + (rush > 0 ? fmtTime(rush) + ' 남음' : '10분') + '</span></div>' +
          '<div class="udesc">10분 동안 게임 속도가 2배 더 빨라져요. 배속 토글과 겹치면 최대 ×4!</div></div>' +
          '<button class="mini-btn" data-act="rush">RV 보기</button></div>' +
          '<div class="urow"><div class="uinfo"><div class="uname">긴급 소환 1회<span class="ulv">웨이브당 1회</span></div>' +
          '<div class="udesc">' + (urgentOk ? '빈 타일에 슬라임 1개를 바로 소환해요.' : (S.urgentWave === S.wave ? '이 웨이브에서는 이미 사용했어요.' : '빈 타일이 필요해요!')) + '</div></div>' +
          '<button class="mini-btn ' + (urgentOk ? '' : 'owned') + '" data-act="urgent" ' + (urgentOk ? '' : 'disabled') + '>RV 보기</button></div>' +
          '<div class="urow"><div class="uinfo"><div class="uname">운빨 룰렛 무료 스핀<span class="ulv">1회</span></div>' +
          '<div class="udesc">RV를 보면 운빨 룰렛을 골드 없이 한 번 돌릴 수 있어요.</div></div>' +
          '<button class="mini-btn" data-act="wheelrv">RV 보기</button></div>' +
          '<p class="fine">광고 제거를 보유하면 RV 보상이 대기 없이 바로 지급돼요.</p>';
      },
      onAction: function (act) {
        if (act === 'rush') { closeModal({ silent: true }); requestRush(); }
        else if (act === 'urgent') { closeModal({ silent: true }); requestUrgent(); }
        else if (act === 'wheelrv') {
          closeModal({ silent: true });
          openRV({
            title: '운빨 룰렛 무료 스핀', desc: '보상형 광고를 보면 운빨 룰렛을 골드 없이 한 번 돌릴 수 있어요.',
            rewardLabel: '운빨 룰렛 무료 스핀 1회',
            onReward: function () { openWheel({ autoSpin: true }); }
          });
        }
      }
    });
  }

  /* --- v3: 운빨 룰렛 (꽝 / 골드 대박 / 즉시 희귀 / 즉시 특별 / 즉시 영웅 / 젬 +3) --- */
  let wheelAngle = 0, wheelAnim = null;
  let wheelState = { spinning: false, result: null };

  function drawWheel(angle) {
    const cv = $('wheelCv');
    if (!cv) return;
    const c = cv.getContext('2d');
    const SZ = cv.width;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, SZ, SZ);
    c.translate(SZ / 2, SZ / 2);
    const R = SZ * 0.44;
    const n = WHEEL_SEGS.length;
    const seg = (Math.PI * 2) / n;
    c.save();
    c.rotate(angle);
    for (let i = 0; i < n; i++) {
      const a0 = i * seg, a1 = a0 + seg;
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R, a0, a1); c.closePath();
      const g = c.createRadialGradient(0, 0, 30, 0, 0, R);
      g.addColorStop(0, WHEEL_SEGS[i].color); g.addColorStop(1, WHEEL_SEGS[i].dark);
      c.fillStyle = g; c.fill();
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 5; c.stroke();
      // 라벨 (바깥쪽으로 누운 글자)
      c.save();
      const mid = a0 + seg / 2;
      c.rotate(mid);
      if (Math.cos(mid) < 0) { c.rotate(Math.PI); c.translate(-R * 0.66, 0); } else c.translate(R * 0.66, 0);
      c.font = '700 ' + Math.round(SZ * 0.062) + 'px Jua, Pretendard, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.lineWidth = 8; c.strokeStyle = 'rgba(0,0,0,.35)';
      c.strokeText(WHEEL_SEGS[i].label, 0, 0);
      c.fillStyle = '#FFFFFF'; c.fillText(WHEEL_SEGS[i].label, 0, 0);
      c.restore();
    }
    c.restore();
    c.beginPath(); c.arc(0, 0, R, 0, 7); c.strokeStyle = '#FFC42E'; c.lineWidth = 16; c.stroke();
    c.beginPath(); c.arc(0, 0, R - 3, 0, 7); c.strokeStyle = '#FFFFFF'; c.lineWidth = 3; c.stroke();
    c.beginPath(); c.arc(0, 0, SZ * 0.095, 0, 7); c.fillStyle = '#FFFFFF'; c.fill();
    c.strokeStyle = '#B45309'; c.lineWidth = 6; c.stroke();
    c.font = '400 ' + Math.round(SZ * 0.07) + 'px Jua, Pretendard, sans-serif';
    c.fillStyle = '#B45309'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('운빨', 0, 2);
  }

  function openWheel(opts) {
    openModal({
      kind: 'wheel', closable: true, cls: 'wheel-sheet',
      dispose: function () { if (wheelAnim) { cancelAnimationFrame(wheelAnim.raf); wheelAnim = null; } wheelState.spinning = false; },
      html: function () {
        const inRun = S.phase === 'playing' || S.phase === 'intermission';
        const goldOk = S.gold >= WHEEL_COST;
        return '<div class="sheet-head"><h2>운빨 룰렛</h2><button class="x-btn" data-act="close" aria-label="닫기">' + ic('close') + '</button></div>' +
          '<p class="muted">골드 ' + WHEEL_COST + '를 걸고 한 판! 꽝부터 젬 +3까지 — 운빨로 대박을 노려요.</p>' +
          '<div class="wheel-stage"><canvas id="wheelCv" width="456" height="456"></canvas><div class="wheel-needle"></div></div>' +
          '<div class="wheel-result ' + (wheelState.result ? wheelState.result.cls : '') + '" id="wheelResult">' + (wheelState.result ? wheelState.result.text : (inRun ? '룰렛을 돌려 보세요!' : '게임을 시작한 뒤에 돌릴 수 있어요')) + '</div>' +
          '<button class="btn btn-key" data-act="spin" id="wheelSpinBtn" ' + ((!inRun || !goldOk || wheelState.spinning) ? 'disabled' : '') + '>' + (wheelState.spinning ? '돌아가는 중…' : '돌리기 (골드 ' + WHEEL_COST + ')') + '</button>' +
          '<button class="btn btn-ghost" data-act="rvspin" id="wheelRvBtn" ' + ((!inRun || wheelState.spinning) ? 'disabled' : '') + '>RV 보고 무료로 돌리기</button>' +
          '<p class="fine">확률: 꽝 26% · 골드 대박 +150 (20%) · 즉시 희귀 (22%) · 즉시 특별 (14%) · 즉시 영웅 (4%) · 젬 +3 (14%) · 타일이 가득 차면 골드로 대체</p>';
      },
      onOpen: function () {
        drawWheel(wheelAngle);
        if (opts && opts.autoSpin) { opts.autoSpin = false; startWheelSpin(true); }
      },
      onAction: function (act) {
        if (act === 'spin') {
          if (wheelState.spinning) return;
          if (S.phase !== 'playing' && S.phase !== 'intermission') { toast('게임을 시작한 뒤에 돌릴 수 있어요'); SFX.err(); return; }
          if (S.gold < WHEEL_COST) { toast('골드가 부족해요 (' + WHEEL_COST + ' 필요)'); SFX.err(); return; }
          S.gold -= WHEEL_COST;
          syncHUD();
          startWheelSpin(false);
        } else if (act === 'rvspin') {
          if (wheelState.spinning) return;
          openRV({
            title: '운빨 룰렛 무료 스핀', desc: '보상형 광고를 보면 운빨 룰렛을 골드 없이 한 번 돌릴 수 있어요.',
            rewardLabel: '운빨 룰렛 무료 스핀 1회',
            onReward: function () { openWheel({ autoSpin: true }); },
            onCancel: function () { openWheel(); }
          });
        }
      }
    });
  }

  function startWheelSpin(free) {
    if (wheelState.spinning) return;
    let total = 0;
    for (const sg of WHEEL_SEGS) total += sg.weight;
    let r = Math.random() * total;
    let idx = WHEEL_SEGS.length - 1;
    for (let i = 0; i < WHEEL_SEGS.length; i++) { r -= WHEEL_SEGS[i].weight; if (r < 0) { idx = i; break; } }
    const n = WHEEL_SEGS.length, seg = (Math.PI * 2) / n;
    const local = idx * seg + seg * (0.25 + Math.random() * 0.5);
    const turns = 5 + Math.floor(Math.random() * 2);
    const base = -Math.PI / 2 - local;
    let target = base;
    while (target < wheelAngle + turns * Math.PI * 2) target += Math.PI * 2;
    const from = wheelAngle, delta = target - from;
    const dur = free ? 2100 : 2400;
    const t0 = performance.now();
    let lastSeg = -1;
    wheelState.spinning = true;
    wheelState.result = null;
    const sb = $('wheelSpinBtn'), rb = $('wheelRvBtn'), res = $('wheelResult');
    if (sb) { sb.disabled = true; sb.textContent = '돌아가는 중…'; }
    if (rb) rb.disabled = true;
    if (res) { res.className = 'wheel-result'; res.textContent = '두구두구…'; }
    const step = function (now) {
      const k = clamp((now - t0) / dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      wheelAngle = from + delta * e;
      drawWheel(wheelAngle);
      const localUnder = (((-Math.PI / 2 - wheelAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const si = Math.floor(localUnder / seg) % n;
      if (si !== lastSeg) { lastSeg = si; if (k < 0.98) SFX.wheelTick(); }
      if (k < 1) { wheelAnim = { raf: requestAnimationFrame(step) }; return; }
      wheelAnim = null;
      wheelState.spinning = false;
      finishWheelSpin(idx);
    };
    wheelAnim = { raf: requestAnimationFrame(step) };
  }

  function finishWheelSpin(idx) {
    const sg = WHEEL_SEGS[idx];
    let text = '', cls = 'win';
    if (sg.key === 'miss') { text = '꽝… 다음 기회에!'; cls = 'miss'; SFX.wheelMiss(); }
    else if (sg.key === 'gold') { S.gold += 150; text = '골드 대박! +150 골드'; SFX.wheelWin(); }
    else if (sg.key === 'gem') { addGems(3); text = '황금 젬 +3!'; SFX.wheelWin(); }
    else {
      const grade = sg.key === 'rare' ? 1 : (sg.key === 'special' ? 2 : 3);
      const inRun = S.phase === 'playing' || S.phase === 'intermission';
      const emp = inRun ? emptyTiles() : [];
      if (emp.length) {
        const ti = emp[(Math.random() * emp.length) | 0];
        placeUnit(ti, randomType(), grade, 0);
        text = sg.label + '! ' + TYPES[S.board[ti].type].name + ' ' + GRADES[grade].name + ' 등장!';
      } else {
        const g = grade === 1 ? 90 : (grade === 2 ? 180 : 360);
        S.gold += g;
        text = sg.label + '! ' + (inRun ? '타일이 가득 차서 ' : '') + '+' + g + ' 골드';
      }
      SFX.wheelWin();
      celebrate(grade === 3 ? 40 : (grade === 2 ? 34 : 20), [sg.color, '#FFE27A', '#FFFFFF']);
    }
    S.lastWheel = { key: sg.key, label: sg.label, text };
    S.wheelCount = (S.wheelCount || 0) + 1;
    wheelState.result = { text, cls };
    const res = $('wheelResult');
    if (res) { res.className = 'wheel-result ' + cls; res.textContent = text; }
    const sb = $('wheelSpinBtn');
    if (sb) { sb.disabled = S.gold < WHEEL_COST || !(S.phase === 'playing' || S.phase === 'intermission'); sb.textContent = '돌리기 (골드 ' + WHEEL_COST + ')'; }
    const rb = $('wheelRvBtn');
    if (rb) rb.disabled = !(S.phase === 'playing' || S.phase === 'intermission');
    toast(text, 2400);
    syncHUD();
  }

  /* --- v4: 보스 격파 후 등급제 증강 카드 3택 1 (일반/희귀/영웅/전설 차등) --- */
  function rollAugmentOffer() {
    const pool = AUG_KEYS.filter(function (k) { return (S.augPicks[k] || 0) < AUGMENTS[k].max; });
    if (!pool.length) { S.augmentOffer = null; return null; }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    S.augmentOffer = pool.slice(0, Math.min(3, pool.length)).map(function (k) {
      return { key: k, tier: rollAugTier(S.wave) };
    });
    return S.augmentOffer;
  }
  function openAugmentModal() {
    if (!S.augmentOffer || !S.augmentOffer.length) return;
    openModal({
      kind: 'augment', closable: false, cls: 'augment',
      html: function () {
        const cards = S.augmentOffer.map(function (o) {
          const k = o.key;
          const a = AUGMENTS[k];
          const ti = AUG_TIER_MAP[o.tier];
          const v = a.vals[o.tier];
          const lv = S.augPicks[k] || 0;
          return '<button class="aug-card" data-act="aug" data-arg="' + k + '|' + o.tier + '" style="--ac:' + a.color + ';--tc:' + ti.color + ';border-color:' + ti.color + '">' +
            '<span class="aug-badge" style="background:' + ti.badge + '">' + a.short + '</span>' +
            '<span class="aug-body"><span class="aug-name">' + a.name + ' <span class="aug-val">+' + v + (k === 'crit' ? '%p' : '%') + '</span></span>' +
            '<span class="aug-desc">' + a.desc(v) + '</span>' +
            '<span class="aug-lv">' + ti.name + ' 등급 · Lv.' + lv + ' → Lv.' + (lv + 1) + '</span></span>' +
            '<span class="aug-tier ' + ti.key + '">' + ti.name + '</span></button>';
        }).join('');
        return '<div class="sheet-head"><h2>보스 격파 보상</h2></div>' +
          '<p class="aug-title-sub">웨이브 ' + localWave(S.wave) + ' 보스 격파! 카드 등급은 <b>일반 · 희귀 · 영웅 · 전설</b> — 등급이 높을수록 효과가 커요.</p>' +
          '<div class="aug-list">' + cards + '</div>' +
          '<p class="fine">증강은 이번 판에서만 유지돼요. 웨이브가 높을수록 높은 등급 카드가 잘 나와요!</p>';
      },
      onAction: function (act, arg) {
        if (act === 'aug') {
          const parts = String(arg).split('|');
          applyAugment(parts[0], parts[1] || 'common');
        }
      }
    });
  }
  function applyAugment(k, tierKey) {
    const a = AUGMENTS[k];
    const ti = AUG_TIER_MAP[tierKey] || AUG_TIER_MAP.common;
    if (!a || (S.augPicks[k] || 0) >= a.max) return false;
    const v = a.vals[ti.key];
    S.aug[k] = (S.aug[k] || 0) + v;
    S.augPicks[k] = (S.augPicks[k] || 0) + 1;
    S.augTaken = (S.augTaken || 0) + 1;
    S.augmentOffer = null;
    if (ti.key === 'legend') LS.set('pd.stat.legendDrops', String(Math.floor(LS.num('pd.stat.legendDrops', 0)) + 1));
    SFX.power();
    celebrate(18, [ti.color, '#FFE27A', '#FFFFFF']);
    toast(ti.name + ' 등급 증강 획득: ' + a.name + ' +' + v + (k === 'crit' ? '%p' : '%') + ' (Lv.' + S.augPicks[k] + ')', 2600);
    if (modal && modal.kind === 'augment') closeModal({ silent: true });
    /* v8: 같은 웨이브에 대기 중인 유물 선택이 있으면 증강 선택 뒤에 이어서 연다 */
    if (S.relicPending) { S.relicPending = false; if (S.relicOffer && S.relicOffer.length) openRelicModal(); }
    checkAchievements();
    syncHUD();
    return true;
  }

  /* --- v3: 협동 모드 — AI 파트너 루나AI --- */
  function maxEnemies() { return 14 + Math.floor(Math.max(1, S.wave) / 2); }
  function initCoopRun() {
    S.ai = {
      board: new Array(AI_SLOTS).fill(null),
      gold: 35, lv: 1, summonCount: 0, summonT: 0.9, mergeT: 0.5, upT: 16,
      signal: null, signalT: 0, emote: null, emoteT: 0
    };
    S.coop = true;
    renderCoopDock();
    hideEmote();
  }
  function aiEmote(text, ms) {
    if (!S.ai) return;
    S.ai.emote = text;
    S.ai.emoteT = (ms || 1200) / 1000;
    const el = $('coopEmote');
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }
  function hideEmote() {
    const el = $('coopEmote');
    if (el) { el.hidden = true; el.textContent = ''; }
    if (S.ai) { S.ai.emote = null; S.ai.emoteT = 0; }
  }
  function renderCoopDock() {
    const grid = $('coopGrid');
    if (!grid) return;
    if (!S.ai) { grid.innerHTML = ''; return; }
    let html = '';
    for (let i = 0; i < AI_SLOTS; i++) {
      const u = S.ai.board[i];
      html += '<div class="cd-cell' + (u ? ' pop' : '') + '" data-slot="' + i + '">' + (u ? slimeImgTag(u.type, u.grade, 56) : '') + '</div>';
    }
    grid.innerHTML = html;
  }
  function aiSummonCost() { return 8 + 4 * (S.ai.summonCount || 0); }
  function aiPickType() {
    const sig = S.ai.signal;
    if (sig === 'fire' && Math.random() < 0.72) return 'fire';
    if (sig === 'water' && Math.random() < 0.72) return 'water';
    const ul = unlockedSpecial();
    if (ul.length) {
      const r = Math.random();
      let acc = 0;
      if (ul.indexOf('dark') >= 0) { acc += 0.04; if (r < acc) return 'dark'; }
      if (ul.indexOf('light') >= 0) { acc += 0.045; if (r < acc) return 'light'; }
    }
    return BASE_TYPE_KEYS[(Math.random() * BASE_TYPE_KEYS.length) | 0];
  }
  function aiAtkMult() { return 1 + 0.10 * ((S.ai.lv || 1) - 1); }
  function aiTryMerge() {
    const b = S.ai.board;
    for (let g = 0; g <= 3; g++) {
      const first = {};
      for (let i = 0; i < b.length; i++) {
        const u = b[i];
        if (!u || u.grade !== g) continue;
        if (first[u.type] !== undefined) {
          const a = first[u.type];
          let ng = g + 1;
          if (Math.random() < LUCKY_CHANCE) ng = Math.min(4, g + 2);
          const inv = (u.invest || 0) + (b[i].invest || 0);
          b[a] = null;
          b[i] = { idx: i, type: u.type, grade: ng, cd: 0, flash: 0.4, pop: 1, invest: inv, shots: 0, evoT: 0, actT: 1.2 };
          aiEmote('합성 중!', 1100);
          SFX.merge(ng);
          renderCoopDock();
          return true;
        }
        first[u.type] = i;
      }
    }
    return false;
  }
  function aiSlotPos(k) {
    const el = document.querySelector('#coopGrid .cd-cell[data-slot="' + k + '"]');
    const cv = $('game');
    if (el && cv) {
      const r = el.getBoundingClientRect(), c = cv.getBoundingClientRect();
      if (r.width > 0 && c.width > 0) {
        return { x: (r.left + r.width / 2 - c.left) * (W / c.width), y: (r.top + r.height / 2 - c.top) * (H / c.height) };
      }
    }
    return { x: W - 64, y: H - 58 };
  }
  function updateAiPartner(dt, combat) {
    const ai = S.ai;
    if (!ai) return;
    if (ai.emoteT > 0) { ai.emoteT -= dt; if (ai.emoteT <= 0) hideEmote(); }
    if (ai.signalT > 0) { ai.signalT -= dt; if (ai.signalT <= 0) ai.signal = null; }
    const cheer = ai.signal === 'cheer';
    ai.gold += (2.4 + S.wave * 0.55) * dt;
    ai.mergeT -= dt;
    if (ai.mergeT <= 0) {
      ai.mergeT = cheer ? 0.38 : 0.55;
      aiTryMerge();
    }
    ai.summonT -= dt;
    const cost = aiSummonCost();
    const empty = [];
    for (let i = 0; i < ai.board.length; i++) if (!ai.board[i]) empty.push(i);
    if (ai.summonT <= 0 && empty.length && ai.gold >= cost) {
      ai.gold -= cost;
      ai.summonCount = (ai.summonCount || 0) + 1;
      const slot = empty[(Math.random() * empty.length) | 0];
      const type = aiPickType();
      ai.board[slot] = { idx: slot, type, grade: 0, cd: 0, flash: 0.3, pop: 0.6, invest: cost, shots: 0, evoT: 0, actT: 1.2 };
      renderCoopDock();
      ai.summonT = rand(0.8, 1.4) * (cheer ? 0.6 : 1);
      if (ai.emoteT <= 0 && Math.random() < 0.3) aiEmote(ai.signal === 'fire' ? '불 조달 중!' : (ai.signal === 'water' ? '물 준비 완료!' : '소환!'), 1000);
      SFX.summon();
    }
    ai.upT -= dt;
    if (ai.upT <= 0) {
      ai.upT = 16;
      if (ai.lv < 30) { ai.lv++; aiEmote('강화!', 1200); SFX.power(); }
    }
  }
  function updateAiTowers(dt) {
    const ai = S.ai;
    if (!ai) return;
    const aspd = (1 + 0.10 * (ai.lv - 1)) * (ai.signal === 'cheer' ? 1.2 : 1);
    for (let k = 0; k < ai.board.length; k++) {
      const u = ai.board[k];
      if (!u) continue;
      u.flash = Math.max(0, u.flash - dt);
      u.pop = Math.max(0, u.pop - dt * 5);
      if ((u.actT || 0) > 0) u.actT = Math.max(0, u.actT - dt);
      u.cd -= dt;
      if (u.cd > 0) continue;
      const def = TYPES[u.type];
      const tp = aiSlotPos(k);
      const rng = rangeOf(u) + 70;
      let best = null, bestD = -1;
      for (const e of S.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - tp.x, e.y - tp.y);
        if (d <= rng + e.r && e.dist > bestD) { bestD = e.dist; best = e; }
      }
      if (!best) { if (u.cd < 0) u.cd = 0; continue; }
      u.cd = Math.max(0, u.cd) + def.cd * GRADES[u.grade].cdMul / aspd;
      u.shots++;
      const crit = Math.random() < (0.07 + 0.01 * ai.lv);
      const dmg = def.dmg * GRADES[u.grade].mult * aiAtkMult() * (crit ? critMult() : 1);
      hitSrc = 'ai';
      try { fire(u, tp, def, best, dmg, crit); } finally { hitSrc = 'p'; }
    }
  }
  function signalTap() {
    if (!S.coop || !S.ai) { toast('협동 모드에서 AI 파트너에게 신호를 보낼 수 있어요'); return; }
    let idx = -1;
    for (let i = 0; i < SIGNALS.length; i++) if (SIGNALS[i].key === S.ai.signal) idx = i;
    idx = (idx + 1) % SIGNALS.length;
    const sg = SIGNALS[idx];
    S.ai.signal = sg.key;
    S.ai.signalT = sg.key === 'cheer' ? 8 : 12;
    aiEmote(sg.reply, 1500);
    SFX.click();
    const b = $('btnSignal');
    if (b) { b.classList.remove('ping'); void b.offsetWidth; b.classList.add('ping'); }
    toast('신호: ' + sg.label + ' — ' + sg.tip, 2000);
    syncHUD();
  }
  function applyModeUI() {
    const solo = $('modeSolo'), coop = $('modeCoop');
    if (solo) solo.classList.toggle('on', !coopOn);
    if (coop) coop.classList.toggle('on', coopOn);
    const b = $('btnMode');
    if (b) b.classList.toggle('coop', coopOn);
    const sb = $('btnSignal');
    if (sb) sb.hidden = !coopOn;
  }
  function setMode(mode) {
    const wantCoop = mode === 'coop';
    if (wantCoop === coopOn) { applyModeUI(); return; }
    coopOn = wantCoop;
    LS.set('pd.mode', coopOn ? 'coop' : 'solo');
    S.coop = coopOn;
    if (S.phase === 'title') {
      fitCanvas();   // 협동: 기지 위치·사거리 기준 레이아웃을 즉시 다시 계산 (독 공간 확보)
      applyModeUI();
      syncHUD();
      toast(coopOn ? '협동 모드 선택 — AI 파트너 루나AI와 함께 방어! (보상 +30%)' : '솔로 모드 선택 (4×6)', 1900);
      return;
    }
    if (coopOn && !S.ai) initCoopRun();
    if (coopOn) aiEmote('합류 완료!', 1700);
    fitCanvas();
    applyModeUI();
    syncHUD();
    toast(coopOn ? '협동 모드 ON — 루나AI 파트너 합류! (보상 +30%)' : '솔로 모드 ON — AI 파트너 해제', 2200);
  }

  /* --- 부활 --- */
  function showReviveModal() {
    openModal({
      kind: 'revive', closable: false, cls: 'center',
      html: function () {
        return '<div class="sheet-head"><span></span></div>' +
          slimeImgTag('water', 0, 192, '', 'revive-art') +
          '<h2>기지가 무너졌어요!</h2>' +
          '<p class="muted">웨이브 ' + localWave(Math.max(1, S.wave)) + '에서 기지 체력이 0이 됐어요. 이번 판에서 한 번은 부활할 수 있어요.</p>' +
          '<div style="height:12px"></div>' +
          '<button class="btn btn-key" data-act="rvrevive">보상형 광고 보고 부활하기</button>' +
          '<button class="btn btn-ghost" data-act="giveup">포기하고 결과 보기</button>' +
          '<p class="fine">부활하면 기지 체력이 가득 차고, 현재 웨이브가 처음부터 다시 시작돼요.</p>';
      },
      onAction: function (act) {
        if (act === 'rvrevive') {
          SFX.click();
          openRV({
            title: '1회 부활', desc: '보상형 광고를 보면 기지 체력을 가득 채우고 현재 웨이브를 다시 시작해요.',
            rewardLabel: '기지 체력 완충 부활',
            onReward: doRevive,
            onCancel: function () { showReviveModal(); }
          });
        } else if (act === 'giveup') {
          SFX.click();
          showResult();
        }
      }
    });
  }

  /* --- 결과 --- */
  function openResultModal() {
    if (modal && modal.dispose) { try { modal.dispose(); } catch (e) {} }
    modal = null;
    openModal({
      kind: 'result', closable: false, cls: 'center',
      html: function () {
        const best = LS.num('pd.bestWave', 0);
        const totalGravel = S.runGravel * (S.doubled ? 2 : 1);
        return '<div class="sheet-head"><span></span></div>' +
          (S.newBest ? slimeImgTag('fire', 4, 208, '', 'result-art') : slimeImgTag('water', 1, 208, '', 'result-art')) +
          '<h2>기지 붕괴!</h2>' +
          '<div class="result-wave"><b>' + stageOf(S.wave) + '탄 ' + localWave(S.wave) + 'W</b>까지 방어 · ' + stageTitle(stageOf(S.wave)) + '</div>' +
          (S.newBest ? '<span class="new-best">신기록!</span>' : '') +
          '<div class="best-line">최고 기록 <b>' + best + '</b> 웨이브' + (S.coop ? ' · 🤝 협동 플레이' : '') + '</div>' +
          '<div class="stat-grid">' +
            '<div class="stat-cell"><b>' + fmt(S.kills) + '</b><span>처치</span></div>' +
            '<div class="stat-cell"><b>' + S.bossKills + '</b><span>보스</span></div>' +
            '<div class="stat-cell"><b>' + S.merges + '</b><span>합성</span></div>' +
            '<div class="stat-cell"><b>' + (S.comboMax || 0) + '</b><span>최고 콤보</span></div>' +
            '<div class="stat-cell"><b>' + S.augTaken + '</b><span>증강</span></div>' +
            '<div class="stat-cell"><b>' + (S.coopReactions || 0) + '</b><span>협동 반응</span></div>' +
          '</div>' +
          '<div class="gravel-box">' +
            '<div class="g-lbl">획득한 마나석</div>' +
            '<div class="g-num">+' + fmt(totalGravel) + ' <small>마나석</small></div>' +
            '<div class="g-detail">웨이브 ' + S.wave + ' · 처치 ' + S.kills + ' · 보스 ' + S.bossKills + (S.doubled ? ' · 2배 적용됨' : '') + '</div>' +
            (S.coop ? '<div class="coop-note">🤝 협동 파트너 보너스 +30% 적용!</div>' : '') +
            (S.doubled ? '<div class="doubled-note">결과 마나석 2배가 적용됐어요</div>' : '') +
          '</div>' +
          '<div style="height:12px"></div>' +
          (S.doubled ? '' : '<button class="btn btn-key" data-act="double">보상형 광고 보고 마나석 2배 받기</button>') +
          '<div class="result-hint" id="resultHint">' +
            (S.daily ? ('📅 오늘의 도전 · ' + S.daily.icon + ' ' + S.daily.name + ' 규칙 그대로 다시 시작')
                     : ((S.coop ? '🤝 협동' : '🎮 솔로') + ' · ' + stageTitle(startStage) + ' 그대로 다시 시작')) +
          '</div>' +
          '<div class="btn-row result-choices">' +
            '<button class="btn btn-key" data-act="retry">다시 하기</button>' +
            '<button class="btn btn-ghost" data-act="totitle">처음 화면</button>' +
          '</div>' +
          '<p class="fine">마나석은 영구 강화에 써요. 상단 강화에서 공격력·소환 할인·치명타를 올릴 수 있어요.</p>';
      },
      onAction: function (act) {
        if (act === 'double') {
          SFX.click();
          openRV({
            title: '결과 마나석 2배',
            desc: '보상형 광고를 보면 이번 판에서 얻은 마나석을 한 번 더 받아요.',
            rewardLabel: '마나석 +' + fmt(S.runGravel),
            onReward: function () {
              if (S.doubled) return;
              S.doubled = true;
              addGravel(S.runGravel);
              SFX.coin();
              celebrate(20, ['#FFC42E', '#FFE27A', '#FFFFFF']);
              syncHUD();
              openResultModal();
            },
            onCancel: function () { openResultModal(); }
          });
        } else if (act === 'retry') {
          SFX.click();
          restartRun();
        } else if (act === 'totitle') {
          SFX.click();
          returnToTitle();
        } else if (act === 'openshop') {
          SFX.click();
          shopBanner = null;
          openShop();
        }
      }
    });
  }

  /* ───────────────────────── 10. HUD 동기화 ───────────────────────── */
  const hudCache = {};
  const EL = {};
  function elOf(id) { return EL[id] || (EL[id] = document.getElementById(id)); }
  function setTxt(id, v) {
    if (hudCache[id] === v) return;
    hudCache[id] = v;
    const el = elOf(id);
    if (el) el.textContent = v;
  }
  function hasEmptyTile() {
    for (let i = 0; i < S.board.length; i++) if (!S.board[i]) return true;
    return false;
  }
  function setCls(cacheKey, el, cls, on) {
    if (hudCache[cacheKey] === on) return;
    hudCache[cacheKey] = on;
    if (el) el.classList.toggle(cls, on);
  }

  /* v5: 탄(50웨이브) 진행률 — 현재 웨이브 내 처치 진행까지 반영 */
  function waveProgress() {
    if (S.phase !== 'playing' && S.phase !== 'intermission') return 0;
    const local = localWave(S.wave);
    let frac = 0;
    if (S.phase === 'intermission') frac = 1;
    else if (S.phase === 'playing') {
      const total = S.waveTotal || 0;
      if (total > 0) frac = clamp(1 - (S.spawnQueue.length + S.enemies.length) / total, 0, 1);
    }
    return clamp(((local - 1) + frac) / STAGE_LEN, 0, 1);
  }

  function syncHUD() {
    setTxt('stageNum', String(stageOf(S.wave)));
    setTxt('waveNum', String(localWave(S.wave)));
    /* v5: 탄 진행률 바 */
    const wp = elOf('waveProg');
    if (wp) {
      const inRun = S.phase === 'playing' || S.phase === 'intermission';
      if ((hudCache.wpShow || false) !== inRun) { hudCache.wpShow = inRun; wp.classList.toggle('show', inRun); }
      if (inRun) {
        const pct = Math.round(waveProgress() * 1000) / 10;
        if (hudCache.wpPct !== pct) {
          hudCache.wpPct = pct;
          const fill = elOf('waveProgFill');
          if (fill) fill.style.width = pct + '%';
        }
        setTxt('waveProgLabel', stageOf(S.wave) + '탄 · ' + localWave(S.wave) + '/' + STAGE_LEN + 'W');
      }
    }
    setTxt('soulVal', String(S.souls || 0));
    setTxt('livesVal', String(S.lives));
    setTxt('livesMax', String(maxLives()));
    setCls('livesLow', elOf('livesBox'), 'low', S.lives <= 3 && S.lives > 0);
    setTxt('goldVal', fmt(S.gold));
    setTxt('gravelVal', fmt(gravelCur()));
    setTxt('gemVal', fmt(gemsCur()));
    setTxt('bestTitle', fmt(LS.num('pd.bestWave', 0)));
    setTxt('stageTitle', fmt(LS.num('pd.maxStage', 0)));
    setTxt('gravelTitle', fmt(gravelCur()));
    setTxt('gemsTitle', fmt(gemsCur()));
    updateAchDot();

    const cost = summonCost();
    setTxt('summonCostTxt', String(cost));
    setCls('poor', elOf('btnSummon'), 'poor', S.gold < cost);

    const sm = speedMult();
    setTxt('speedTxt', '×' + sm);
    const rush = rushLeftMs();
    const hasRush = rush > 0;
    setCls('rushBoost', elOf('btnSpeed'), 'boost', hasRush);
    if (hasRush) {
      setTxt('rushTxt', fmtTime(rush));
      setTxt('rushSub', '질주 중 · RV');
    } else {
      setTxt('rushTxt', '질주 ×2');
      setTxt('rushSub', 'RV · 10분');
    }
    setCls('rushBtn', elOf('btnRvBoost'), 'active', hasRush);

    setCls('snd', elOf('btnSound'), 'muted', !soundOn);

    const evDot = elOf('eventDot');
    if (evDot) {
      const canBuy = (!isUnlocked('light') && gemsCur() >= SPECIAL.light.cost) || (!isUnlocked('dark') && gemsCur() >= SPECIAL.dark.cost);
      const mythReady = !!(S.phase === 'playing' || S.phase === 'intermission') && mythicAvailable();
      const showDot = canBuy || mythReady;
      setCls('eventDot', evDot, 'on', showDot);
      if ((hudCache.eventDotHidden || false) !== !showDot) { hudCache.eventDotHidden = !showDot; evDot.hidden = !showDot; }
    }

    /* ── v3 HUD ── */
    setTxt('modeTxt', S.coop ? '협동' : '솔로');
    setCls('modeCoop', elOf('btnMode'), 'coop', S.coop);
    const inRun = S.phase === 'playing' || S.phase === 'intermission';
    const avail = inRun ? mythicAvailable() : null;
    const mbtn = elOf('btnMythic');
    if (mbtn) {
      if ((hudCache.mythHidden || false) !== !avail) { hudCache.mythHidden = !avail; mbtn.hidden = !avail; }
      if (avail) {
        const r = MYTHICS[avail.id];
        const ready = S.gold >= EX_COST && S.souls >= EX_SOULS;
        setTxt('mythicSub', KINGS[r.req[0]].short + ' + ' + KINGS[r.req[1]].short + ' · ' + EX_COST + 'G · 핵' + EX_SOULS + (ready ? '' : ' (부족!)'));
        if ((hudCache.mythLock || false) !== !ready) { hudCache.mythLock = !ready; mbtn.classList.toggle('locked', !ready); }
      }
      const lowCls = !!(avail && S.boss && !S.boss.dead);
      if ((hudCache.mythLow || false) !== lowCls) { hudCache.mythLow = lowCls; mbtn.classList.toggle('low', lowCls); }
    }
    setTxt('wheelSub', '골드 ' + WHEEL_COST);
    setCls('wheelPoor', elOf('btnWheel'), 'dim', S.gold < WHEEL_COST);
    let sig = null;
    if (S.ai && S.ai.signal) { for (let i = 0; i < SIGNALS.length; i++) if (SIGNALS[i].key === S.ai.signal) { sig = SIGNALS[i]; break; } }
    const sbtn = elOf('btnSignal');
    if (sbtn) {
      if ((hudCache.sigHidden || false) !== !S.coop) { hudCache.sigHidden = !S.coop; sbtn.hidden = !S.coop; }
      setTxt('signalSub', sig ? sig.label : '불 필요!');
      setCls('sigOn', sbtn, 'active', !!sig);
    }
    const rvDot = elOf('rvDot');
    if (rvDot) {
      const urgentOk = inRun && S.urgentWave !== S.wave && hasEmptyTile();
      if ((hudCache.rvDotHidden || false) !== !urgentOk) { hudCache.rvDotHidden = !urgentOk; rvDot.hidden = !urgentOk; }
    }
    const dock = elOf('coopDock');
    if (dock) {
      const showDock = S.coop && inRun;
      if ((hudCache.dockHidden || false) !== !showDock) { hudCache.dockHidden = !showDock; dock.hidden = !showDock; }
      if (S.ai) {
        setTxt('coopLv', 'Lv.' + S.ai.lv);
        setTxt('coopLimit', '몬스터 ' + S.enemies.length + '/' + maxEnemies());
      }
    }
    /* v7: 일일 도전 규칙 칩 */
    renderDailyBar();
    /* v8: 유물 칩 바 */
    renderRelicBar();
  }

  /* ───────────────────────── 11. 타일 · 유닛 동작 ───────────────────────── */
  function emptyTiles() {
    const out = [];
    for (let i = 0; i < S.board.length; i++) if (!S.board[i]) out.push(i);
    return out;
  }
  function tileXY(idx) {
    return TILE_POS[idx] || { x: BOARD_X, y: BOARD_Y };
  }
  function towerPos(u) {
    const t = tileXY(u.idx);
    return { x: t.x + TILE / 2, y: t.y + TILE / 2 };
  }
  function tileAt(x, y) {
    for (let i = 0; i < COLS * ROWS; i++) {
      const tp = TILE_POS[i];
      if (x >= tp.x - 4 && x <= tp.x + TILE + 4 && y >= tp.y - 4 && y <= tp.y + TILE + 4) return i;
    }
    return -1;
  }
  function mkUnit(idx, type, grade, invest, lv) {
    return { idx, type, grade, cd: 0, flash: 0, pop: 0, invest: invest || 0, shots: 0, evoT: 0, actT: 1.2, lv: lv || 0 };
  }
  function placeUnit(idx, type, grade, invest) {
    const u = mkUnit(idx, type, grade, invest);
    u.pop = 1; u.flash = 0.35;
    S.board[idx] = u;
    const p = towerPos(u);
    const def = TYPES[type];
    burst(p.x, p.y, 10, def.color, 0.9);
    S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 34, color: def.hi, lw: 3, life: 0.3, max: 0.3 });
    noteCollect(u);
    refreshSynergy();
    return u;
  }
  function randomType() {
    const ul = unlockedSpecial();
    if (ul.length) {
      const r = Math.random();
      let acc = 0;
      if (ul.indexOf('dark') >= 0) { acc += 0.045; if (r < acc) return 'dark'; }
      if (ul.indexOf('light') >= 0) { acc += 0.05; if (r < acc) return 'light'; }
    }
    return BASE_TYPE_KEYS[(Math.random() * BASE_TYPE_KEYS.length) | 0];
  }

  /* 연속 소환 '딸깍' 단음계 상승 차임 */
  let tapStreak = 0, tapStreakT = 0;
  const CHIME_STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26];
  function tapChime(baseFreq) {
    const now = performance.now();
    if (now - tapStreakT > 1100) tapStreak = 0;
    tapStreakT = now;
    const step = CHIME_STEPS[Math.min(CHIME_STEPS.length - 1, tapStreak)];
    tapStreak++;
    const f = baseFreq * Math.pow(2, step / 12);
    tone(f, 0.07, 'triangle', 0.05);
    tone(f * 1.5, 0.09, 'sine', 0.035, 0.045);
  }

  function doSummon() {
    if (S.phase !== 'playing' && S.phase !== 'intermission') { toast('게임을 시작한 뒤에 사용할 수 있어요'); return; }
    const empty = emptyTiles();
    if (!empty.length) { toast('타일이 가득 찼어요! 같은 슬라임을 합성하세요'); SFX.err(); return; }
    const cost = summonCost();
    if (S.gold < cost) { toast('골드가 부족해요 (' + cost + ' 필요)'); SFX.err(); return; }
    S.gold -= cost;
    S.summonCount++;
    const ti = empty[(Math.random() * empty.length) | 0];
    placeUnit(ti, randomType(), 0, cost);
    tapChime(523.25);
    missionProgress('summon', 1);
    syncHUD();
  }

  function tryMerge(aIdx, bIdx) {
    if (aIdx === bIdx) return false;
    const a = S.board[aIdx], b = S.board[bIdx];
    if (!a || !b) return false;
    if (a.type !== b.type || a.grade !== b.grade) return false;
    if (a.grade >= MAX_GRADE) { toast('EX는 최고 등급이에요!'); return false; }
    if (a.grade >= 4) { toast('전설 정령왕은 [EX] 조합(도감)에서 다른 전설과 융합해요!'); return false; }
    let ng = a.grade + 1;
    let lucky = false;
    /* v4: 럭키 진화는 6% & 일반·희귀에서만 2단계 점프, 그 위는 1단계 */
    if (a.grade < 3 && Math.random() < LUCKY_CHANCE) { ng = Math.min(4, a.grade + (a.grade <= 1 ? 2 : 1)); lucky = true; }
    /* v4: 전설(4랭크) 각성에는 골드 제물이 필요하다 */
    if (ng === 4) {
      const lc = legendMergeCost();
      if (S.gold < lc) { toast('전설 각성에는 골드 ' + lc + '가 필요해요 (보유 ' + fmt(S.gold) + ')'); SFX.err(); return false; }
      S.gold -= lc;
    }
    const invest = (a.invest || 0) + (b.invest || 0);
    const lvCarry = Math.max(a.lv || 0, b.lv || 0);
    const typeKey = a.type;
    const def = TYPES[typeKey];
    const sk = SKILLS[typeKey];
    S.board[aIdx] = null;
    S.board[bIdx] = null;
    const nu = mkUnit(bIdx, typeKey, ng, invest, lvCarry);
    nu.pop = 1; nu.flash = 0.45;
    S.board[bIdx] = nu;
    const p = towerPos(nu);
    const elCol = def.color, hiCol = def.hi;

    /* ── 진화 연출: 등급이 오를수록 임팩트가 커진다 ── */
    if (ng === 1) {
      // 희귀: 원소 링 버스트 + 탄성 팝 + 은은한 오라
      burst(p.x, p.y, 18, elCol, 1.3);
      burst(p.x, p.y, 8, '#FFFFFF', 1.1);
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 52, color: elCol, lw: 4, life: 0.42, max: 0.42 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 34, color: hiCol, lw: 2.5, life: 0.3, max: 0.3 });
      nu.evoT = 0.45;
    } else if (ng === 2) {
      // 특별 ★: 이중 충격파 링 + 반짝이 버스트 + 열린 스킬 이름
      burst(p.x, p.y, 26, elCol, 1.7);
      burst(p.x, p.y, 12, '#FFFFFF', 1.3);
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 60, color: elCol, lw: 5.5, life: 0.42, max: 0.42 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 96, color: hiCol, lw: 4.5, life: 0.6, max: 0.6 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 124, color: '#FFFFFF', lw: 2, life: 0.72, max: 0.72 });
      for (let i = 0; i < 14; i++) {
        addParticle(p.x + rand(-22, 22), p.y + rand(-22, 10), rand(-90, 90), rand(-170, -60), rand(0.5, 0.95), rand(3, 5), i % 2 ? hiCol : '#FFFFFF', { shape: 'star', g: 150 });
      }
      nu.evoT = 0.8;
      S.flash = Math.max(S.flash, 0.14); S.flashColor = '#F5EDFF';
      S.shake = Math.max(S.shake, 0.08);
    } else if (ng === 3) {
      // 영웅 ✦: 장미금빛 이중 충격파 + 갑옷 파편 + 반짝이
      burst(p.x, p.y, 30, '#FB7185', 1.85);
      burst(p.x, p.y, 14, '#FFFFFF', 1.4);
      burst(p.x, p.y, 10, elCol, 1.3);
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 66, color: '#FB7185', lw: 6, life: 0.44, max: 0.44 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 104, color: '#FFE4A8', lw: 4.5, life: 0.62, max: 0.62 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 132, color: hiCol, lw: 2.5, life: 0.76, max: 0.76 });
      for (let i = 0; i < 16; i++) {
        addParticle(p.x + rand(-24, 24), p.y + rand(-24, 12), rand(-130, 130), rand(-200, -70), rand(0.55, 1.0), rand(3, 5.2), i % 3 === 0 ? '#FB7185' : (i % 3 === 1 ? hiCol : '#FFFFFF'), { shape: 'star', g: 165 });
      }
      nu.evoT = 0.9;
      S.flash = Math.max(S.flash, 0.2); S.flashColor = '#FFE4EC';
      S.shake = Math.max(S.shake, 0.1);
    } else {
      // 전설 👑: 빛기둥 + 회전 황금 후광 + 강한 충격파 + 초광탈 스킬 배너
      burst(p.x, p.y, 34, elCol, 2.0);
      burst(p.x, p.y, 16, '#FFFFFF', 1.5);
      S.effects.push({ kind: 'pillar', x: p.x, y: p.y, color: elCol, hi: hiCol, life: 0.62, max: 0.62 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 70, color: elCol, lw: 6.5, life: 0.45, max: 0.45 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 112, color: '#FFD84D', lw: 5.5, life: 0.65, max: 0.65 });
      S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 146, color: hiCol, lw: 3.5, life: 0.82, max: 0.82 });
      for (let i = 0; i < 24; i++) {
        addParticle(p.x + rand(-30, 30), p.y + rand(-26, 16), rand(-160, 160), rand(-240, -70), rand(0.6, 1.15), rand(3.5, 6), i % 3 === 0 ? elCol : (i % 3 === 1 ? '#FFE27A' : '#FFFFFF'), { shape: 'star', g: 180 });
      }
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + 0.3;
        addParticle(p.x, p.y, Math.cos(a) * rand(140, 220), Math.sin(a) * rand(140, 220), 0.55, 4.2, hiCol, {});
      }
      nu.evoT = 1.1;
      S.shake = Math.max(S.shake, 0.13);           // 가벼운 마이크로 흔들림 (약 120ms)
      S.flash = Math.max(S.flash, 0.3); S.flashColor = '#FFE9A8';
    }

    /* v5: 진화 순간 미세 히트스탑 — 등급이 오를수록 쨍하고, 전투 느낌은 유지 */
    if (ng >= 2) S.hitStop = Math.max(S.hitStop, ng === 4 ? 0.055 : (ng === 3 ? 0.04 : 0.026));

    /* 떠오르는 라벨 */
    if (ng === 4) {
      addFloater(p.x, p.y - 58, lucky ? '★ 럭키 전설 각성! ★' : '★ 전설 각성! ★', '#FFE066', 13, 1.6, true);
      addFloater(p.x, p.y - 36, KINGS[typeKey].short + ' 각성!', hiCol, 21, 1.8, true, true);
      addFloater(p.x, p.y - 14, sk.legend.name + '!', '#FFFFFF', 15, 1.7, true);
    } else if (ng === 3) {
      addFloater(p.x, p.y - 48, lucky ? '✦ 럭키 영웅 강림! ✦' : '✦ 영웅 강림! ✦', '#FFE4EC', 15, 1.45, true);
      addFloater(p.x, p.y - 26, sk.epic.name + ' 강화!', hiCol, 17, 1.5, true);
    } else if (ng === 2) {
      addFloater(p.x, p.y - 46, lucky ? '★ 럭키 특별 진화! ★' : '★ 특별 진화! ★', '#E9D5FF', 14, 1.35, true);
      addFloater(p.x, p.y - 24, sk.epic.name + '!', hiCol, 17, 1.5, true);
    } else {
      addFloater(p.x, p.y - 32, lucky ? '럭키 진화!' : '희귀 진화!', lucky ? '#FFE066' : elCol, 15, 0.95);
    }
    if (lucky) {
      for (let i = 0; i < 10; i++) {
        addParticle(p.x + rand(-18, 18), p.y + rand(-18, 10), rand(-40, 40), rand(-130, -60), rand(0.5, 0.9), rand(2.5, 4), i % 2 ? '#FFE27A' : '#FFB81C', { shape: 'star', g: 160 });
      }
    }

    S.merges++;
    if (ng === 4) { SFX.evoLegend(); if (lucky) SFX.lucky(); }
    else if (ng === 3) { SFX.evoHero(); if (lucky) SFX.lucky(); }
    else if (ng === 2) { SFX.evoEpic(); if (lucky) SFX.lucky(); }
    else { if (lucky) SFX.lucky(); else SFX.merge(ng); }
    if (ng === 4) {
      // 첫 정령왕 각성 → 「어둠의 정령」 해금 이벤트
      LS.set('pd.kingAwake', '1');
      unlockElement('dark', '정령왕 1회 각성');
      addFloater(p.x, p.y - 78, '전설 각성 비용 -' + legendMergeCost() + 'G', '#FFE9A8', 12, 1.6);
    }
    missionProgress('merge', 1);
    noteCollect(nu);
    refreshSynergy();
    syncHUD();
    return true;
  }

  /* ── v3: 자동 합성 (전설·EX는 건드리지 않고 랭크 1→2→3→4 쌍을 안전하게 합침) ── */
  function autoMergeAll() {
    if (S.phase !== 'playing' && S.phase !== 'intermission') { toast('게임을 시작한 뒤에 사용할 수 있어요'); return 0; }
    let count = 0, guard = 0;
    while (guard++ < 80) {
      let done = false;
      for (let g = 0; g <= MAX_GRADE - 2 && !done; g++) {
        const first = {};
        for (let i = 0; i < S.board.length; i++) {
          const u = S.board[i];
          if (!u || u.grade !== g || u.mythic) continue;
          if (first[u.type] !== undefined) {
            if (tryMerge(first[u.type], i)) { count++; done = true; break; }
          } else first[u.type] = i;
        }
      }
      if (!done) break;
    }
    if (count > 0) { SFX.merge(2); toast('자동 합성 ' + count + '회 완료!', 1700); }
    else toast('합성할 짝이 없어요', 1400);
    syncHUD();
    return count;
  }

  /* ── v3: 신화 조합식 ── */
  function mythicAvailable() {
    for (const id of MYTHIC_KEYS) {
      const r = MYTHICS[id];
      let a = -1, b = -1;
      for (let i = 0; i < S.board.length; i++) {
        const u = S.board[i];
        if (!u || u.grade !== 4 || u.mythic) continue;
        if (u.type === r.req[0] && a < 0) a = i;
        else if (u.type === r.req[1] && b < 0) b = i;
      }
      if (a >= 0 && b >= 0) return { id, a, b };
    }
    return null;
  }
  function exReady(id) {
    const av = mythicAvailable();
    return !!(av && av.id === id && S.gold >= EX_COST && S.souls >= EX_SOULS);
  }
  function fuseMythic(id) {
    const r = MYTHICS[id];
    if (!r || (S.phase !== 'playing' && S.phase !== 'intermission')) return false;
    let a = -1, b = -1;
    for (let i = 0; i < S.board.length; i++) {
      const u = S.board[i];
      if (!u || u.grade !== 4 || u.mythic) continue;
      if (u.type === r.req[0] && a < 0) a = i;
      else if (u.type === r.req[1] && b < 0) b = i;
    }
    if (a < 0 || b < 0) { toast('재료가 될 5단계 전설 정령왕 둘이 보드에 있어야 해요'); SFX.err(); return false; }
    /* v4: EX 융합에는 골드 제물 + 정령핵이 필요하다 */
    if (S.gold < EX_COST) { toast('[EX] 융합에는 골드 ' + EX_COST + '가 필요해요 (보유 ' + fmt(S.gold) + ')'); SFX.err(); return false; }
    if (S.souls < EX_SOULS) { toast('[EX] 융합에는 정령핵 ' + EX_SOULS + '개가 필요해요 — 보스를 격파해 모으세요! (보유 ' + S.souls + ')'); SFX.err(); return false; }
    S.gold -= EX_COST;
    S.souls -= EX_SOULS;
    const ua = S.board[a], ub = S.board[b];
    const invest = (ua.invest || 0) + (ub.invest || 0);
    const lvCarry = Math.max(ua.lv || 0, ub.lv || 0);
    S.board[a] = null; S.board[b] = null;
    const nu = mkUnit(b, r.baseType, 5, invest, lvCarry);
    nu.mythic = id; nu.pop = 1; nu.flash = 0.6; nu.evoT = 1.2; nu.actT = 0.8;
    S.board[b] = nu;
    LS.set('pd.mythic.' + id, '1');
    LS.set('pd.mythicCount', String(Math.floor(LS.num('pd.mythicCount', 0)) + 1));
    LS.set('pd.stat.exCount', String(Math.floor(LS.num('pd.stat.exCount', 0)) + 1));
    noteCollect(nu);
    refreshSynergy();
    S.cutin = { id, t: 2.7, life: 2.7, name: r.name, title: r.title, sub: 'EX 각성!', colors: r.colors };
    S.flash = 0.6; S.flashColor = '#FFFFFF';
    S.shake = Math.max(S.shake, 0.45);
    S.hitStop = 0.24;
    const p = towerPos(nu);
    S.effects.push({ kind: 'pillar', x: p.x, y: p.y, color: r.colors[0], hi: r.colors[1], life: 0.9, max: 0.9 });
    S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 160, color: r.colors[0], lw: 8, life: 0.7, max: 0.7 });
    S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 220, color: '#FFD84D', lw: 6, life: 0.95, max: 0.95 });
    S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 260, color: '#FFFFFF', lw: 3, life: 1.1, max: 1.1 });
    for (let i = 0; i < 46; i++) {
      const ang = Math.random() * Math.PI * 2, v = rand(90, 360);
      addParticle(p.x + rand(-16, 16), p.y + rand(-16, 16), Math.cos(ang) * v, Math.sin(ang) * v, rand(0.6, 1.3), rand(3, 6),
        i % 3 === 0 ? '#FFFFFF' : (i % 3 === 1 ? r.colors[0] : r.colors[1]), { shape: i % 2 ? 'star' : 'circle', g: 90 });
    }
    addFloater(p.x, p.y - 60, '★ [EX] 각성! ★', '#FFE066', 17, 2.2, true);
    addFloater(p.x, p.y - 36, r.name + ' · ' + r.title, '#FFFFFF', 23, 2.3, true, true);
    SFX.mythic();
    celebrate(46, [r.colors[0], r.colors[1], '#FFD84D', '#FFFFFF']);
    toast('[EX] 융합 성공! ' + r.name + ' · ' + r.title + ' 각성!', 3200);
    syncHUD();
    return true;
  }

  function moveUnit(from, to) {
    const u = S.board[from];
    if (!u || S.board[to]) return;
    S.board[from] = null;
    S.board[to] = u;
    u.idx = to;
    u.flash = 0.22;
    const p = towerPos(u);
    burst(p.x, p.y, 5, '#FFE9B0', 0.5);
    refreshSynergy();
  }

  function handleDrop(from, to) {
    if (from === to || to < 0) { deselect(); return; }
    if (tryMerge(from, to)) { deselect(); return; }
    if (!S.board[to]) { moveUnit(from, to); SFX.click(); deselect(); return; }
    // 자리 바꾸기
    const a = S.board[from], b = S.board[to];
    S.board[from] = b; S.board[to] = a;
    a.idx = to; b.idx = from;
    a.flash = 0.22; b.flash = 0.22;
    SFX.click();
    deselect();
    refreshSynergy();
  }

  function handleTap(ti) {
    const u = S.board[ti];
    if (S.selected === null) {
      if (u) { S.selected = ti; SFX.click(); renderTileInfo(); }
      return;
    }
    if (S.selected === ti) { deselect(); SFX.click(); return; }
    const a = S.selected;
    const au = S.board[a];
    if (au && u && au.type === u.type && au.grade === u.grade) {
      if (tryMerge(a, ti)) { deselect(); return; }
    }
    if (!u) {
      moveUnit(a, ti);
      SFX.click();
      S.selected = ti;
      renderTileInfo();
      return;
    }
    S.selected = ti;
    SFX.click();
    renderTileInfo();
  }

  function sellSelected() {
    if (S.selected === null) return;
    const u = S.board[S.selected];
    if (!u) { deselect(); return; }
    const val = Math.floor(((u.invest || 0) + (u.lv || 0) * 40) * 0.6);
    S.board[S.selected] = null;
    if (val > 0) S.gold += val;
    refreshSynergy();
    const p = towerPos(u);
    burst(p.x, p.y, 10, '#FFD23F', 1);
    if (val > 0) addFloater(p.x, p.y - 22, '+' + val + ' 골드', '#FFE066', 14, 0.8);
    SFX.coin();
    deselect();
    syncHUD();
  }

  /* ── v4: 개별 유닛 업그레이드 (골드 소모, Lv.1~5) ── */
  function upgradeUnit(idx) {
    if (S.phase !== 'playing' && S.phase !== 'intermission') { toast('게임을 시작한 뒤에 사용할 수 있어요'); return false; }
    const u = S.board[idx];
    if (!u) return false;
    const lv = u.lv || 0;
    if (lv >= MAX_UNIT_LV) { toast('이 유닛은 이미 최고 레벨(Lv.' + MAX_UNIT_LV + ')이에요'); SFX.err(); return false; }
    const cost = unitUpgCost(u);
    if (S.gold < cost) { toast('골드가 부족해요 (' + cost + ' 필요)'); SFX.err(); return false; }
    S.gold -= cost;
    u.lv = lv + 1;
    u.pop = 1; u.flash = 0.45; u.evoT = Math.max(u.evoT || 0, 0.5);
    u.invest = (u.invest || 0) + cost;
    const p = towerPos(u);
    const def = TYPES[u.type];
    burst(p.x, p.y, 14, '#FFE27A', 1.2, { shape: 'star', g: 120 });
    burst(p.x, p.y, 8, def.hi, 0.9);
    S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 52 + u.lv * 6, color: '#FFD84D', lw: 4.5, life: 0.42, max: 0.42 });
    S.effects.push({ kind: 'ring', x: p.x, y: p.y, maxR: 30 + u.lv * 4, color: '#FFFFFF', lw: 2.5, life: 0.32, max: 0.32 });
    addFloater(p.x, p.y - 40, 'Lv.' + u.lv + ' 강화!', '#FFE066', 17, 1.15, true);
    addFloater(p.x, p.y - 22, '공격력 +' + Math.round(u.lv * UNIT_LV_ATK * 100) + '% · 공속 +' + Math.round(u.lv * UNIT_LV_ASPD * 100) + '%', '#FFFFFF', 11.5, 1.1);
    if (u.lv >= MAX_UNIT_LV) addFloater(p.x, p.y - 60, '★ MAX 각성! ★', '#FFD84D', 15, 1.5, true);
    SFX.power();
    if (u.lv > LS.num('pd.stat.unitMaxLv', 0)) LS.set('pd.stat.unitMaxLv', String(u.lv));
    checkAchievements();
    renderTileInfo();
    syncHUD();
    return true;
  }

  function renderTileInfo() {
    const el = $('tileInfo');
    if (!el) return;
    if (S.selected === null || !S.board[S.selected]) {
      el.hidden = true;
      el.innerHTML = '';
      document.body.classList.remove('ti-open');
      const mb0 = $('btnMythic');
      if (mb0) mb0.style.top = '';
      return;
    }
    const u = S.board[S.selected];
    const def = TYPES[u.type];
    const gr = GRADES[u.grade];
    const sk = SKILLS[u.type];
    const tr = TRAITS[u.type];
    const my = u.mythic ? MYTHICS[u.mythic] : null;
    const isEx = !!my;
    const isKing = u.grade === 4 && !isEx;
    const titleName = isEx ? (my.name + ' · ' + my.title) : (isKing ? KINGS[u.type].title : def.name);
    const links = linkCount(S.selected);
    const synMul = 1 + 0.10 * links;
    const lv = u.lv || 0;
    const dmg = def.dmg * gr.mult * unitAtkMult(u);
    const dps = dmg / (def.cd * gr.cdMul) * atkSpeedMult() * auraMult() * synMul * elemAspdMul(u.type) * (1 + UNIT_LV_ASPD * lv) * synAspdMul(u);
    const val = Math.floor(((u.invest || 0) + lv * 40) * 0.6);
    const mark = u.grade >= 4 ? ic('crown') : gr.mark;
    const rng = Math.round(rangeOf(u));
    let skillHtml = '';
    if (isEx) {
      skillHtml += '<div class="ti-skill legend"><span class="sk-name">' + ic('crown') + ' EX</span><span class="sk-desc">' + my.short + '</span></div>';
    } else {
      if (u.grade >= 2) {
        skillHtml += '<div class="ti-skill epic"><span class="sk-name">★ ' + sk.epic.name + '</span><span class="sk-desc">' + sk.epic.desc + '</span></div>';
      }
      if (u.grade >= 3) {
        skillHtml += '<div class="ti-skill hero"><span class="sk-name">✦ 액티브</span><span class="sk-desc">' + ACTIVE_DESC[u.type] + ' · 쿨다운 ' + activeCdOf(u) + '초</span></div>';
      }
      if (u.grade >= 4) {
        skillHtml += '<div class="ti-skill legend"><span class="sk-name">' + ic('crown') + ' ' + sk.legend.name + '</span><span class="sk-desc">' + sk.legend.desc + '</span></div>';
      }
    }
    /* 원소 특성 + 빛 오라/어둠 골드 실수치 */
    let traitExtra = '';
    if (u.type === 'light') traitExtra = ' · 오라 +' + Math.round(lightAuraPct(u) * 10) / 10 + '%';
    else if (u.type === 'dark') traitExtra = ' · 골드 확률 ' + Math.round(darkGoldInfo(u).chance * 100) + '% (+' + darkGoldInfo(u).gold + ')';
    else if (lightAuraBonus(u) > 0) traitExtra = ' · 빛 오라 +' + Math.round(lightAuraBonus(u) * 100) + '%';
    const ucost = unitUpgCost(u);
    const umax = lv >= MAX_UNIT_LV;
    const upBtn = '<button class="ti-btn up ' + (umax ? 'max' : (S.gold < ucost ? 'poor' : '')) + '" data-act="upgrade" ' + (umax ? 'disabled' : '') + '>' +
      (umax ? 'Lv.' + MAX_UNIT_LV + ' MAX' : 'Lv.' + lv + '→' + (lv + 1)) +
      (umax ? '' : '<small>골드 ' + ucost + '</small>') + '</button>';
    const stars = lv > 0 ? ' <span class="ti-lv">' + '★'.repeat(lv) + '</span>' : '';
    el.innerHTML = '<div class="ti-text">' +
      '<div class="ti-line1"><span class="ti-badge' + (isEx ? ' mythic' : '') + '" style="--gc:' + gr.badge + '">' + (isEx ? 'EX' : (gr.name + ' ' + mark)) + '</span><span class="ti-name' + (isKing || isEx ? ' king' : '') + '">' + titleName + stars + '</span>' +
      (links > 0 ? '<span class="ti-syn">공명 +' + (links * 10) + '%</span>' : '') + '</div>' +
      '<span class="ti-stat">' + def.role + ' · 공격 ' + Math.round(dmg) + ' · DPS ' + Math.round(dps) + ' · 사거리 ' + (isEx ? '전체 맵' : rng) + '</span>' +
      '<div class="ti-skill"><span class="sk-desc">' + tr.icon + ' <b>' + tr.name + '</b> ' + tr.short + traitExtra + '</span></div>' +
      skillHtml +
      '</div>' +
      '<div class="ti-acts">' + upBtn +
      (val > 0 && !isEx ? '<button class="ti-btn sell" data-act="sell">판매 +' + val + '</button>' : '') +
      '<button class="ti-btn close" data-act="close" aria-label="선택 해제">' + ic('close') + '</button></div>';
    el.hidden = false;
    document.body.classList.add('ti-open');
    /* 타일 정보 패널 높이만큼 EX 융합 버튼을 아래로 내려 겹침 방지 */
    const mb = $('btnMythic');
    if (mb) mb.style.top = (el.offsetHeight + 10) + 'px';
  }
  function deselect() {
    if (S.selected === null) return;
    S.selected = null;
    renderTileInfo();
  }
  function hideTileInfo() {
    const el = $('tileInfo');
    if (!el) return;
    el.hidden = true;
    el.innerHTML = '';
    document.body.classList.remove('ti-open');
    const mb = $('btnMythic');
    if (mb) mb.style.top = '';
  }

  /* ───────────────────────── 12. 파티클 · 이펙트 ───────────────────────── */
  function addParticle(x, y, vx, vy, life, size, color, opts) {
    if (S.particles.length > 200) return;
    if (S.particles.length > 120 && Math.random() < 0.45) return;
    const p = { x, y, vx, vy, life, max: life, size, color, g: 0, shape: 'circle', rot: Math.random() * 6, vr: rand(-6, 6) };
    if (opts) Object.assign(p, opts);
    S.particles.push(p);
  }
  function burst(x, y, n, color, speed, opts) {
    speed = speed || 1;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rand(40, 170) * speed;
      addParticle(x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.35, 0.7), rand(2, 4.2), color, opts);
    }
  }
  /* 황금 동전 샤워 (킬·보스·웨이브 클리어) */
  function coinBurst(x, y, n, power) {
    power = power || 1;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + rand(-0.95, 0.95);
      const v = rand(140, 320) * power;
      addParticle(x + rand(-10, 10), y + rand(-6, 6), Math.cos(a) * v, Math.sin(a) * v, rand(0.55, 1.0), rand(3.2, 4.8), '#FFC42E', { shape: 'coin', g: 560, vr: rand(-16, 16) });
    }
  }
  function addFloater(x, y, text, color, size, life, bold, crown, pop) {
    S.floaters.push({ x, y, text, color: color || '#fff', size: size || 15, life: life || 0.9, max: life || 0.9, bold: !!bold, crown: !!crown, pop: !!pop });
    if (S.floaters.length > 48) S.floaters.shift();
  }
  function updateParticles(dt) {
    for (let i = S.particles.length - 1; i >= 0; i--) {
      const p = S.particles[i];
      p.life -= dt;
      if (p.life <= 0) { S.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += p.g * dt;
      p.vx *= (1 - 1.6 * dt);
      p.rot += p.vr * dt;
    }
  }
  function updateFloaters(dt) {
    for (let i = S.floaters.length - 1; i >= 0; i--) {
      const f = S.floaters[i];
      f.life -= dt;
      if (f.life <= 0) S.floaters.splice(i, 1);
    }
  }
  function updateEffects(dt) {
    for (let i = S.effects.length - 1; i >= 0; i--) {
      const e = S.effects[i];
      e.life -= dt;
      if (e.kind === 'wave' && e.life > 0) {
        const k = 1 - clamp(e.life / e.max, 0, 1);
        const rad = e.r0 + (e.r1 - e.r0) * (1 - Math.pow(1 - k, 2));
        e.curR = rad;
        for (const en of S.enemies) {
          if (en.dead || e.hit[en.id]) continue;
          if (Math.hypot(en.x - e.x, en.y - e.y) <= rad + en.r) {
            e.hit[en.id] = 1;
            applySlow(en, e.slow || 0.25, e.slowDur || 0.8, 'water');
            damageEnemy(en, e.dmg, false, '#38BDF8', true, 'water', e.src);
            burst(en.x, en.y, 4, '#93C5FD', 0.7);
          }
        }
      }
      if (e.kind === 'meteor' && e.life <= 0) {
        S.effects.splice(i, 1);
        meteorImpact(e);
        continue;
      }
      if (e.life <= 0) S.effects.splice(i, 1);
    }
  }
  /* ───────────────────────── 13. 전투: 스폰 · 이동 · 타워 · 투사체 · 스킬 ───────────────────────── */
  let idSeq = 0;

  /* ── v4: 웨이브 구성 — 50웨이브 = 1탄. 5웨이브 보스 · 10웨이브 중간 보스 · 50웨이브 최종 대왕 보스 ── */
  function monsterPool(local, stage) {
    const t = local + (stage - 1) * 12;
    const pool = [];
    const add = function (k, w) { if (w > 0) pool.push({ k: k, w: w }); };
    add('rock', 5);
    /* v7: 일일 도전 '강철 파동' — 초반부터 장갑 몬스터(탱커) 등장 */
    if (dailyRuleKey() === 'steel' && t < 10) add('tanker', 1.2);
    if (t >= 2) add('slime', 2.2 + t * 0.015);
    if (t >= 4) add('dust', 1.1);
    if (t >= 6) add('runner', 1.1 + t * 0.02);
    if (t >= 8) add('splitter', 1.0);
    if (t >= 10) add('tanker', 0.9);
    if (t >= 13) add('regen', 0.85);
    if (t >= 16) add('shield', 0.85);
    if (t >= 11) { add('ember', 0.6); add('tide', 0.6); add('frost', 0.6); add('volt', 0.6); }
    if (t >= 22) add('shade', 0.8);
    return pool;
  }
  function pickMonster(local, stage) {
    const pool = monsterPool(local, stage);
    let tot = 0;
    for (const p of pool) tot += p.w;
    let r = Math.random() * tot;
    for (const p of pool) { r -= p.w; if (r < 0) return p.k; }
    return 'rock';
  }
  function midBossKind(stage) { return ['midboss1', 'midboss2', 'midboss3'][(stage - 1) % 3]; }
  function finalBossKind(stage) { return ['king', 'king2', 'king3'][(stage - 1) % 3]; }
  function buildWave(n) {
    const local = localWave(n);
    const stage = stageOf(n);
    const isFinal = local === STAGE_LEN;
    const isMid = !isFinal && local % 10 === 0;
    const isBoss = !isFinal && !isMid && local % 5 === 0;
    const list = [];
    if (isFinal) {
      const guards = 5 + Math.floor(stage / 2);
      for (let i = 0; i < guards; i++) list.push(pickMonster(local, stage));
      list.push(finalBossKind(stage));
      return list;
    }
    const bossWave = isBoss || isMid;
    const total = bossWave ? Math.max(4, Math.round((6 + local * 0.9) * 0.55)) : Math.min(42, 9 + Math.round(local * 0.85));
    for (let i = 0; i < total; i++) list.push(pickMonster(local, stage));
    if (isMid) list.push(midBossKind(stage));
    else if (isBoss) list.push('boss');
    return list;
  }

  function spawnEnemy(kind, distOverride, hpOverride) {
    const n = Math.max(1, S.wave);
    const k = KIND[kind] || KIND.rock;
    let hp = Math.max(1, Math.round(hpOverride || hpScale(n) * k.hpMul));
    /* v7: 일일 도전 규칙 수치 — 서리 결계(HP +20% · 이동속도 -15%) / 황금 보스 러시(보스 HP +30%) */
    const dk = dailyRuleKey();
    if (dk === 'frost') hp = Math.max(1, Math.round(hp * 1.20));
    else if (dk === 'goldrush' && k.boss) hp = Math.max(1, Math.round(hp * 1.30));
    const gim = bossGimmick(kind, n);
    const e = {
      id: ++idSeq, kind: kind, r: k.r,
      speed: k.speed * rand(0.94, 1.06) * (dk === 'frost' ? 0.85 : 1),
      hp: hp, maxHp: hp, dist: distOverride !== undefined ? Math.max(0, distOverride) : 0,
      x: PATH[0].x, y: PATH[0].y,
      ox: k.boss ? 0 : rand(-5, 5), oy: k.boss ? 0 : rand(-5, 5),
      slowT: 0, slowF: 0, seed: Math.random() * 10,
      dead: false, hitFlash: 0, numT: 0,
      reward: k.reward(n), lives: k.lives,
      burnT: 0, burnDps: 0, burnTick: 0, rootT: 0,
      els: {}, rxCd: 0, superT: 0,
      /* v4: 몬스터 패턴/상성 */
      armor: k.armor || 0,
      regRate: k.regen || 0,
      shieldHp: k.shield ? Math.round(hp * k.shield) : 0,
      shieldMax: k.shield ? Math.round(hp * k.shield) : 0,
      weak: k.weak || '', resist: k.resist || '', weakT: 0,
      soul: k.soul || 0
    };
    {
      /* v6: 보스 기믹 */
      e.gim = gim;
      e.gimCd = gim === 'shield' ? GIM_SHIELD_CD : GIM_SUMMON_FIRST;
      e.gimCount = 0;
      e.slowRes = gim === 'slowres' ? GIM_SLOW_RES : 0;
      if (gim === 'shield') {
        const amt = Math.max(1, Math.round(hp * GIM_SHIELD_FRAC));
        if (amt > e.shieldHp) { e.shieldHp = amt; e.shieldMax = amt; }
      }
    }
    if (e.dist > 0) { const p0 = posAt(e.dist); e.x = p0.x; e.y = p0.y; }
    S.enemies.push(e);
    /* v9: 도감 — 조우 기록 (일반·특수 몬스터 · 보스 · 보스 기믹) */
    codexSeen(kind);
    if (e.gim) codexSeen('gim_' + e.gim);
    if (k.boss) { S.boss = e; S.bossGhost = 1; SFX.boss(); }
    return e;
  }

  /* ── v6: 보스 기믹 동작 ── */
  function regenGimShield(e) {
    if (!e || e.dead) return 0;
    const amt = Math.max(1, Math.round(e.maxHp * GIM_SHIELD_FRAC));
    e.shieldHp = amt; e.shieldMax = amt;
    e.gimCd = GIM_SHIELD_CD;
    e.gimCount = (e.gimCount || 0) + 1;
    S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 2.4, color: '#38BDF8', lw: 5, life: 0.45, max: 0.45 });
    S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 1.7, color: '#E0F2FE', lw: 3, life: 0.35, max: 0.35 });
    addFloater(e.x, e.y - e.r - 30, '🛡️ 쉴드 전개!', '#7DD3FC', 15, 1.0, true);
    burst(e.x, e.y, 12, '#7DD3FC', 0.9);
    tone(520, 0.12, 'triangle', 0.04, 0, 880);
    return amt;
  }
  function gimSummon(e) {
    if (!e || e.dead) return 0;
    const n = 2 + Math.min(2, Math.floor((Math.max(1, S.wave) - 1) / 50));
    let made = 0;
    if (S.enemies.length + S.splitQueue.length < 55) {
      for (let i = 0; i < n; i++) {
        S.splitQueue.push({
          kind: 'mini',
          dist: clamp(e.dist - rand(10, 26) - i * 6, 0, Math.max(0, pathLen - 2)),
          hp: Math.max(1, Math.round(hpScale(S.wave) * KIND.mini.hpMul * 1.15))
        });
        made++;
      }
    }
    e.gimCount = (e.gimCount || 0) + 1;
    S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 2.2, color: '#C084FC', lw: 4.5, life: 0.42, max: 0.42 });
    S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 1.5, color: '#F0ABFC', lw: 3, life: 0.32, max: 0.32 });
    addFloater(e.x, e.y - e.r - 30, '👥 미니 소환!', '#E9D5FF', 14, 0.95, true);
    burst(e.x, e.y, 10, '#C084FC', 0.9);
    tone(240, 0.14, 'triangle', 0.035, 0, 420);
    return made;
  }

  /* ── 원소 해금 이벤트 ── */
  function isUnlocked(key) {
    return LS.bool('pd.unlock.' + key, false);
  }
  function unlockedSpecial() {
    return SPECIAL_KEYS.filter(isUnlocked);
  }
  function unlockElement(key, reason) {
    if (!SPECIAL[key] || isUnlocked(key)) return false;
    LS.set('pd.unlock.' + key, '1');
    const isLight = key === 'light';
    const col = isLight ? '#FACC15' : '#C026D3';
    const subCol = isLight ? '#FEF08A' : '#F0ABFC';
    S.unlockBanner = {
      key,
      text: isLight ? '☀️ 빛의 정령 해금!' : '🌑 어둠의 정령 해금!',
      sub: '새 원소가 소환 풀에 합류! · ' + (reason || '해금'),
      color: col, subColor: subCol, t: 3.4, life: 3.4
    };
    const cx = W / 2, cy = 336;
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(90, 420);
      addParticle(cx + rand(-40, 40), cy + rand(-30, 30), Math.cos(a) * v, Math.sin(a) * v, rand(0.7, 1.5), rand(3, 6.2),
        i % 3 === 0 ? '#FFFFFF' : (i % 3 === 1 ? col : subCol), { shape: i % 2 ? 'star' : 'circle', g: 70 });
    }
    S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: 200, color: col, lw: 7, life: 0.85, max: 0.85 });
    S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: 130, color: subCol, lw: 4, life: 0.65, max: 0.65 });
    S.flash = Math.max(S.flash, 0.26); S.flashColor = isLight ? '#FEF3C7' : '#3B0F63';
    SFX.fanfare();
    celebrate(42, isLight ? ['#FACC15', '#FEF9C3', '#FFFFFF', '#F59E0B'] : ['#C026D3', '#1E1B4B', '#F0ABFC', '#312E81']);
    toast((isLight ? '☀️ 빛의 정령 해금! ' : '🌑 어둠의 정령 해금! ') + '소환 풀에 합류했어요!', 3200);
    syncHUD();
    return true;
  }

  function beginWave(n) {
    S.wave = n;
    S.phase = 'playing';
    /* v8: 마나의 결정 — 매 웨이브 시작 시 골드 +12 */
    if (hasRelic('mana_crystal')) S.gold += 12;
    const local = localWave(n);
    const stage = stageOf(n);
    S.spawnQueue = buildWave(n);
    S.waveTotal = S.spawnQueue.length;
    S.spawnInterval = Math.max(0.28, 0.58 - local * 0.004);
    /* v7: 일일 도전 '고속 웨이브' — 스폰 간격 ×0.8 (스폰 속도 ×1.25) */
    if (dailyRuleKey() === 'blitz') S.spawnInterval = Math.max(0.2, S.spawnInterval * 0.80);
    S.spawnTimer = 0.5;
    S.interT = 0;
    const isFinal = local === STAGE_LEN;
    const isMid = !isFinal && local % 10 === 0;
    const bossWave = isFinal || isMid || local % 5 === 0;
    let bt = '웨이브 ' + local;
    if (isFinal) bt = '웨이브 ' + local + ' · 최종 대왕 보스!';
    else if (isMid) bt = '웨이브 ' + local + ' · 중간 보스!';
    else if (bossWave) bt = '웨이브 ' + local + ' · 거대 보스!';
    S.waveBanner = { text: bt, t: 1.8, life: 1.8, boss: bossWave };
    if (bossWave) {
      const kind = isFinal ? finalBossKind(stage) : (isMid ? midBossKind(stage) : 'boss');
      S.bossWarn = {
        t: 2.3, life: 2.3, wave: n, local: local, kind: kind,
        label: isFinal ? '최종 대왕 보스 출현!' : (isMid ? '중간 보스 출현!' : '거대 보스 출현!'),
        name: KIND[kind].name,
        gim: bossGimmick(kind, n)
      };
      SFX.bossWarn();
      /* v5: 보스 등장 순간 붉은 섬광 + 짧은 흔들림으로 경각심 */
      S.flash = Math.max(S.flash, 0.14); S.flashColor = '#FF5A47';
      S.shake = Math.max(S.shake, 0.12);
      if (S.coop && S.ai) aiEmote('보스 온다!', 2100);
    }
    missionProgress('wave', 0, local);
    // 원소 해금 이벤트: 웨이브 도달 조건 (전역 웨이브 기준)
    if (n >= SPECIAL.light.wave) unlockElement('light', '웨이브 ' + SPECIAL.light.wave + ' 달성');
    if (n >= SPECIAL.dark.wave) unlockElement('dark', '웨이브 ' + SPECIAL.dark.wave + ' 달성');
    syncHUD();
  }

  function waveClear() {
    codexFlush();
    const n = S.wave;
    const local = localWave(n);
    const stage = stageOf(n);
    let bonus = 15 + n * 2 + local * 3;
    if (own('pass')) bonus = Math.round(bonus * 1.2);
    bonus = Math.round(bonus * goldMult());
    S.gold += bonus;
    /* v8: 생명의 샘 — 웨이브 클리어마다 기지 체력 +1 (최대 체력까지) */
    if (hasRelic('life_spring') && S.lives > 0 && S.lives < maxLives()) S.lives = Math.min(maxLives(), S.lives + 1);
    /* v4: 최고 기록·맵별 기록 (도전과제용) */
    if (local > LS.num('pd.stat.maxClear', 0)) LS.set('pd.stat.maxClear', String(local));
    if (CUR_MAP === 'serpent' && local > LS.num('pd.stat.serpentMax', 0)) LS.set('pd.stat.serpentMax', String(local));
    if (CUR_MAP === 'maze' && local > LS.num('pd.stat.mazeMax', 0)) LS.set('pd.stat.mazeMax', String(local));
    const cx = W / 2, cy = BOTTOM_Y + 36;
    coinBurst(cx, cy, 14 + Math.min(10, local), 1.15);
    burst(cx, cy, 16, '#FFE27A', 1.4, { shape: 'star' });
    S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: 92, color: '#FFD23F', lw: 4, life: 0.45, max: 0.45 });
    addFloater(cx, cy - 36, '웨이브 ' + local + ' 클리어!', '#FFF7CC', 21, 1.6, true);
    addFloater(cx, cy - 10, '+' + bonus + 'G!', '#FFD84D', 28, 1.8, true);
    S.phase = 'intermission';
    S.interT = 2.8;
    SFX.waveClear();
    /* v4: 50웨이브 최종 대왕 보스 격파 → 탄 클리어! */
    if (local === STAGE_LEN) {
      S.interT = 9999;   // 다음 탄 시작 버튼을 누를 때까지 대기
      S.augmentWave = n;
      openStageClear(stage);
      checkAchievements();
      syncHUD();
      return;
    }
    // v3/v4: 보스를 격파한 웨이브면 → 등급제 증강 카드 3택 1 (전투 일시정지)
    if (S.bossKillWave === n && S.augmentWave !== n) {
      S.augmentWave = n;
      rollAugmentOffer();
      if (S.augmentOffer) openAugmentModal();
    }
    checkAchievements();
    /* v7: 일일 도전 목표 웨이브(10W) 클리어 → 오늘 첫 클리어 보상 (도전과제 토스트 뒤에 보상 토스트가 보이도록 마지막에) */
    if (S.daily && S.wave === DAILY_GOAL_WAVE) dailyClear();
    /* v8: 10W·20W·30W·40W 클리어마다 유물 3택 1 — 일일 도전 10W 돌파는 dailyClear가 우선이라 유물 모달을 띄우지 않는다.
       보스 격파 증강 모달이 열려 있으면 그 선택 뒤에 이어서 연다(applyAugment). */
    if (local % RELIC_STEP === 0 && S.relicWave !== n && !(S.daily && n === DAILY_GOAL_WAVE)) offerRelic(n);
    syncHUD();
  }

  /* ── v4: 50웨이브 = 1탄. 탄 클리어 모달 → 2탄 진입 ── */
  function openStageClear(stage) {
    const gems = 60 + 40 * (stage - 1);
    const gravel = 200 + 150 * (stage - 1);
    if (stage > LS.num('pd.maxStage', 0)) LS.set('pd.maxStage', String(stage));
    const nextStage = stage + 1;
    S.stageClear = { stage: stage, gems: gems, gravel: gravel, nextStage: nextStage };
    addGems(gems);
    addGravel(gravel);
    SFX.fanfare();
    celebrate(44, ['#FFD84D', '#60A5FA', '#F472B6', '#FFFFFF']);
    S.flash = Math.max(S.flash, 0.4); S.flashColor = '#FFF3C4';
    openModal({
      kind: 'stageclear', closable: false, cls: 'stageclear',
      html: function () {
        const sc = S.stageClear || { stage: stage, gems: gems, gravel: gravel, nextStage: nextStage };
        const nmap = MAPS[stageMap(sc.nextStage)];
        return '<div class="sheet-head"><span></span></div>' +
          slimeImgTag('light', 4, 128) +
          '<div class="sc-title">' + sc.stage + '탄 클리어!</div>' +
          '<div class="sc-sub">' + stageTitle(sc.stage) + ' · 50웨이브 최종 대왕 보스 격파!</div>' +
          '<div class="sc-rewards"><div class="sc-reward"><b>+' + sc.gems + '</b><span>황금 젬</span></div>' +
          '<div class="sc-reward"><b>+' + sc.gravel + '</b><span>마나석</span></div></div>' +
          '<p class="muted">다음 탄: <b>' + stageTitle(sc.nextStage) + '</b> — 맵이 <b>' + nmap.name + '</b>(으)로 바뀌고 난이도가 한 단계 올라가요! 보드의 유닛은 그대로 이어집니다.</p>' +
          '<button class="btn btn-key" data-act="nextstage">▶ ' + sc.nextStage + '탄 시작 (웨이브 ' + ((sc.nextStage - 1) * STAGE_LEN + 1) + '~' + (sc.nextStage * STAGE_LEN) + ')</button>' +
          '<div class="result-hint" id="stageClearHint">' + (S.daily ? ('📅 오늘의 도전 · ' + S.daily.icon + ' ' + S.daily.name + ' 규칙 그대로 다시 시작')
                                                                           : (sc.stage + '탄을 1웨이브부터 다시 시작')) + '</div>' +
          '<div class="btn-row result-choices">' +
            '<button class="btn btn-ghost" data-act="restart">다시 하기</button>' +
            '<button class="btn btn-ghost" data-act="totitle">처음 화면</button>' +
          '</div>';
      },
      onAction: function (act) {
        if (act === 'nextstage') { SFX.click(); enterNextStage(); }
        else if (act === 'restart') { SFX.click(); restartClearedStage(); }
        else if (act === 'totitle') { SFX.click(); returnToTitle(); }
      }
    });
  }
  function enterNextStage() {
    const sc = S.stageClear;
    if (!sc) return;
    const ns = sc.nextStage;
    S.stageClear = null;
    closeModal({ silent: true });
    if (LS.num('pd.stat.stageMax', 1) < ns) LS.set('pd.stat.stageMax', String(ns));
    CUR_MAP = stageMap(ns);
    LS.set('pd.map', CUR_MAP);
    fitCanvas();
    syncMapUI();
    checkAchievements();
    S.interT = 0;
    S.augmentWave = 0;
    S.bossKillWave = 0;
    beginWave(S.wave + 1);
    S.waveBanner = { text: stageTitle(ns) + ' 시작!', t: 2.4, life: 2.4, boss: false };
    toast(stageTitle(ns) + ' 시작! 맵: ' + MAPS[CUR_MAP].name + ' · 난이도 UP', 2800);
    syncHUD();
  }

  function applySlow(e, f, dur, el) {
    if (!f) return;
    /* v8: 서리의 조각 — 얼음·물 원소의 둔화 효과 +20% */
    if ((el === 'ice' || el === 'water') && hasRelic('frost_shard')) f *= 1.2;
    /* v6: 강인함 기믹 보스는 둔화 강도·지속을 75% 경감 */
    if (e.slowRes > 0) { const k = 1 - e.slowRes; f *= k; dur *= k; if (!(f > 0) || !(dur > 0)) return; }
    if (e.kind === 'boss') {
      if (e.slowT <= 0 || f >= e.slowF) e.slowF = Math.min(0.35, f);
      e.slowT = Math.max(e.slowT, dur * 0.6);
    } else {
      if (e.slowT <= 0 || f >= e.slowF) e.slowF = Math.min(0.6, f);
      e.slowT = Math.max(e.slowT, dur);
    }
  }
  function snare(e, dur, strength) {
    if (!e || e.dead) return;
    if (e.slowRes > 0) { const k = 1 - e.slowRes; dur *= k; strength *= k; }
    if (!(dur > 0) || !(strength > 0)) return;
    e.slowF = Math.max(e.slowF, strength);
    e.slowT = Math.max(e.slowT, dur);
    e.rootT = Math.max(e.rootT || 0, dur);
  }
  function applyBurn(e, dps, dur) {
    if (!e || e.dead || !(dps > 0)) return;
    e.burnDps = Math.max(e.burnDps || 0, dps);
    e.burnT = Math.max(e.burnT || 0, dur);
    if (!(e.burnTick > 0)) e.burnTick = 0.25;
  }

  /* 원소 반응: 같은 적에게 2.5초 안에 두 원소가 닿으면 폭발 (적당 1.5초 재발동 대기)
     v3: 플레이어와 AI 파트너의 원소가 섞이면 ‘협동 반응’ — 피해 ×1.3 + 보너스 골드 */
  const RX_WINDOW = 2.5;
  let hitSrc = 'p';
  function elementHit(e, el, dmg, src) {
    if (!e || e.dead || !el) return;
    const now = S.time;
    const els = e.els || (e.els = {});
    const es = e.elsSrc || (e.elsSrc = {});
    els[el] = now;
    es[el] = src || hitSrc;
    if ((e.rxCd || 0) > 0) return;
    let rk = '';
    let pair = null;
    if ((el === 'fire' && els.water) || (el === 'water' && els.fire)) {
      if (now - Math.min(els.fire || 1e9, els.water || 1e9) <= RX_WINDOW) { rk = 'steam'; pair = ['fire', 'water']; }
    } else if ((el === 'lightning' && els.ice) || (el === 'ice' && els.lightning)) {
      if (now - Math.min(els.lightning || 1e9, els.ice || 1e9) <= RX_WINDOW) { rk = 'super'; pair = ['lightning', 'ice']; }
    } else if ((el === 'light' && els.dark) || (el === 'dark' && els.light)) {
      if (now - Math.min(els.light || 1e9, els.dark || 1e9) <= RX_WINDOW) { rk = 'eclipse'; pair = ['light', 'dark']; }
    }
    if (!rk) return;
    e.rxCd = 1.5;
    const cross = !!(pair && es[pair[0]] && es[pair[1]] && es[pair[0]] !== es[pair[1]]);
    els.fire = els.water = els.lightning = els.ice = els.light = els.dark = 0;
    es.fire = es.water = es.lightning = es.ice = es.light = es.dark = '';
    const hit = Math.max(1, dmg || 0);
    const rxMul = reactionMult() * (cross ? 1.3 : 1);
    if (cross) {
      S.coopReactions = (S.coopReactions || 0) + 1;
      if (S.coop) {
        S.gold += 8;
        if (S.ai) { S.ai.gold += 8; aiEmote('나이스 반응!', 1400); }
        SFX.coopRx();
      }
    }
    if (rk === 'steam') {
      // 불 + 물 → 증기 폭발: 흰/연청 증기 고리 + 주변 광역 피해
      S.effects.push({ kind: 'steam', x: e.x, y: e.y, r: 58, life: 0.45, max: 0.45 });
      addFloater(e.x, e.y - e.r - 20, cross ? '🤝 협동 증기!' : '💨 증기 폭발!', '#E0F2FE', 16, 1.05, true);
      burst(e.x, e.y, 10, '#E0F2FE', 1.0);
      const splash = (hit * 0.8 + 10 + S.wave * 2) * rxMul;
      for (const en of S.enemies) {
        if (en.dead || en === e) continue;
        if (Math.hypot(en.x - e.x, en.y - e.y) <= 58 + en.r) damageEnemy(en, splash, false, '#BAE6FD', true, null);
      }
      S.shake = Math.max(S.shake, cross ? 0.14 : 0.1);
      S.hitStop = Math.max(S.hitStop, cross ? 0.05 : 0.025);
      tone(300, 0.25, 'sine', 0.04, 0, 180);
    } else if (rk === 'super') {
      // 번개 + 얼음 → 초전도: 청록/보라 스파크 고리 + 3초간 받는 피해 증가
      e.superT = Math.max(e.superT || 0, 3.0);
      S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: 40, color: '#67E8F9', lw: 4, life: 0.35, max: 0.35 });
      S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: 26, color: '#C084FC', lw: 3, life: 0.28, max: 0.28 });
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        addParticle(e.x, e.y, Math.cos(a) * rand(60, 160), Math.sin(a) * rand(60, 160), rand(0.3, 0.55), rand(2.4, 4), i % 2 ? '#67E8F9' : '#C084FC', { shape: 'star', g: 20 });
      }
      addFloater(e.x, e.y - e.r - 20, cross ? '🤝 협동 초전도!' : '⚡ 초전도!', '#A5F3FC', 16, 1.05, true);
      S.hitStop = Math.max(S.hitStop, cross ? 0.04 : 0.02);
      tone(1300, 0.12, 'square', 0.035, 0, 500);
    } else {
      // 빛 + 어둠 → 일식 폭주: 금빛/자홍 고리 섬광 + 추가 %HP 폭발 피해
      const burstDmg = (hit * 2.2 + e.maxHp * 0.12) * rxMul;
      S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: 70, color: '#FACC15', lw: 6, life: 0.4, max: 0.4 });
      S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: 48, color: '#C026D3', lw: 4, life: 0.34, max: 0.34 });
      addFloater(e.x, e.y - e.r - 22, cross ? '🤝 협동 일식!' : '🌒 일식 폭주!', '#FDE68A', 17, 1.15, true);
      S.flash = Math.max(S.flash, 0.16); S.flashColor = '#3B0F63';
      S.shake = Math.max(S.shake, cross ? 0.22 : 0.16);
      S.hitStop = Math.max(S.hitStop, cross ? 0.07 : 0.04);
      damageEnemy(e, burstDmg, true, '#FACC15', true, null);
      tone(90, 0.4, 'sawtooth', 0.05, 0, 45); tone(1250, 0.25, 'sine', 0.04, 0.05);
    }
  }

  function damageEnemy(e, dmg, crit, color, quietNum, el, src, exTag) {
    if (!e || e.dead) return;
    dmg = Math.max(1, dmg);
    /* v7: 일일 도전 '원소 혼합' — 폭풍·융해 조합 시너지 발동 중 모든 피해 +25% */
    if (dailyRuleKey() === 'mix' && dailyHasCombo()) dmg *= 1.25;
    /* v4: 원소 상성 — 약점 ×1.6 / 저항 ×0.5 */
    let weakHit = false;
    if (el && e.weak && e.weak === el) { dmg *= 1.6; weakHit = true; }
    else if (el && e.resist && e.resist === el) dmg *= 0.5;
    if (e.superT > 0) dmg *= 1 + 0.35 * reactionMult();
    /* v6: 조합 시너지 '융해' — 불·얼음 공격은 장갑 일부 무시 + 보호막(실드)에 추가 피해 */
    const meltT = (el === 'fire' || el === 'ice') ? synTier('melt') : 0;
    const meltP = meltT ? [0, 0.25, 0.50][meltT] : 0;
    if (meltP > 0 && e.armor > 0 && (e.meltFxT || 0) <= 0) {
      e.meltFxT = 1.2;
      addFloater(e.x + rand(-6, 6), e.y - e.r - 24, '🌋 융해 관통!', '#FDBA74', 11.5, 0.7, true);
    }
    /* v4: 장갑 — 받는 피해 감소 */
    if (e.armor > 0) dmg *= (1 - e.armor * (1 - meltP));
    /* v4: 보호막(실드) — HP보다 먼저 흡수 */
    if (e.shieldHp > 0) {
      if (meltP) {
        dmg *= 1 + meltP;
        if ((e.meltFxT || 0) <= 0) {
          e.meltFxT = 1.2;
          addFloater(e.x + rand(-6, 6), e.y - e.r - 24, '🌋 융해!', '#FDBA74', 11.5, 0.7, true);
        }
        if (S.particles.length < 120 && Math.random() < 0.35) addParticle(e.x + rand(-e.r * 0.5, e.r * 0.5), e.y - e.r * 0.4, rand(-10, 10), rand(-40, -14), 0.36, rand(2.2, 3.4), Math.random() < 0.5 ? '#FDBA74' : '#93C5FD', { g: -40 });
      }
      const ab = Math.min(e.shieldHp, dmg);
      e.shieldHp -= ab;
      dmg -= ab;
      e.hitFlash = Math.max(e.hitFlash, 0.12);
      e.hitPop = Math.max(e.hitPop || 0, 0.08);
      if (e.shieldHp <= 0) {
        if (e.gim === 'shield') {
          /* v6: 보스 기믹 쉴드 파괴 연출 (큰 이중 고리 + 파편 + 짧은 충격) */
          S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 2.8, color: '#38BDF8', lw: 6, life: 0.5, max: 0.5 });
          S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 2.0, color: '#E0F2FE', lw: 3, life: 0.38, max: 0.38 });
          addFloater(e.x, e.y - e.r - 16, '🛡️ 쉴드 파괴!', '#7DD3FC', 16, 1.05, true);
          burst(e.x, e.y, 16, '#7DD3FC', 1.2);
          S.shake = Math.max(S.shake, 0.16);
          S.hitStop = Math.max(S.hitStop, 0.03);
          e.gimCd = GIM_SHIELD_CD;
          e.gimBroken = (e.gimBroken || 0) + 1;
        } else {
          S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 2, color: '#38BDF8', lw: 4, life: 0.35, max: 0.35 });
          addFloater(e.x, e.y - e.r - 16, '실드 파괴!', '#7DD3FC', 14, 0.9, true);
          burst(e.x, e.y, 10, '#7DD3FC', 1.0);
        }
        SFX.hitHeavy();
      }
      if (dmg <= 0.5) return;
    }
    if (weakHit && (e.weakT || 0) <= 0) {
      e.weakT = 1.2;
      addFloater(e.x + rand(-8, 8), e.y - e.r - 22, '약점!', '#FFE066', 14, 0.85, true);
    }
    e.hp -= dmg;
    e.hitFlash = 0.15;
    e.hitPop = Math.max(e.hitPop || 0, crit ? 0.2 : 0.1);   /* v5: 피격 순간 살짝 움찔 */
    if (el) elementHit(e, el, dmg, src);
    if (crit || e.kind === 'boss') {
      if (e.numT <= 0) {
        if (crit) {
          /* v5: 데미지 숫자 위계 — EX 치명타 > 치명타 > 큰 일반 피해 > 일반 피해 */
          const isEx = !!exTag;
          addFloater(e.x + rand(-6, 6), e.y - e.r - 12, (isEx ? 'EX 치명타 ' : '치명타 ') + Math.round(dmg), isEx ? '#FFF1A8' : '#FFD43B', isEx ? 25 : 21, isEx ? 1.15 : 0.95, true, isEx, true);
          burst(e.x, e.y, isEx ? 7 : 4, isEx ? '#FFF7CC' : '#FFE27A', isEx ? 0.95 : 0.75);
          addParticle(e.x, e.y - e.r * 0.4, 0, -50, 0.32, isEx ? 6 : 4.8, '#FFF7CC', { shape: 'star', g: 0, vr: 9 });
          S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: isEx ? 30 : 22, color: isEx ? '#FFF1A8' : '#FFD43B', lw: isEx ? 3.5 : 2.5, life: isEx ? 0.3 : 0.22, max: isEx ? 0.3 : 0.22 });
          if (isEx) S.hitStop = Math.max(S.hitStop, 0.02);
        } else {
          addFloater(e.x + rand(-6, 6), e.y - e.r - 10, String(Math.round(dmg)), '#FFFFFF', 13, 0.75);
        }
        e.numT = crit ? 0.4 : 0.3;
      }
    } else if (!quietNum && e.numT <= 0 && dmg > e.maxHp * 0.14) {
      const bigHit = dmg > e.maxHp * 0.34;
      addFloater(e.x + rand(-5, 5), e.y - e.r - 8, String(Math.round(dmg)), bigHit ? '#FFB86B' : '#FFF4D6', bigHit ? 16 : 12.5, bigHit ? 0.72 : 0.6, bigHit, false, bigHit);
      e.numT = 0.35;
    }
    if (e.hp <= 0) killEnemy(e);
  }

  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    S.kills++;
    const gain = Math.round(e.reward * goldMult());
    S.gold += gain;
    if (S.coop && S.ai) S.ai.gold += Math.max(1, Math.round(e.reward * 0.5));
    missionProgress('kill', 1);
    const k = KIND[e.kind];
    /* v9: 도감 — 처치 횟수 누적 (보스는 그 보스가 단 기믹의 처치 수도 함께) */
    codexKill(e.kind);
    if (k && k.boss && e.gim) codexKill('gim_' + e.gim);
    /* v4: 분열체 — 처치 시 미니 2마리로 분열 (분열체는 처치 골드·콤보 없음) */
    if (k.split && !k.boss) {
      for (let i = 0; i < k.split; i++) {
        S.splitQueue.push({ kind: 'mini', dist: Math.max(0, e.dist - rand(6, 18) - i * 4), hp: Math.max(1, Math.round(hpScale(S.wave) * KIND.mini.hpMul)) });
      }
      addFloater(e.x, e.y - e.r - 16, '분열!', '#86EFAC', 14, 0.85, true);
      burst(e.x, e.y, 8, '#86EFAC', 1.0);
      SFX.hitSoft();
    }
    if (k.boss) {
      if (e.soul > 0) {
        S.souls += e.soul;
        addFloater(e.x, e.y - e.r - 92, '정령핵 +' + e.soul, '#67E8F9', 17, 1.7, true);
      }
      LS.set('pd.stat.bossKills', String(Math.floor(LS.num('pd.stat.bossKills', 0)) + 1));
      burst(e.x, e.y, 36, k.burst, 1.8);
      coinBurst(e.x, e.y, 22, 1.35);
      burst(e.x, e.y, 12, '#FFE27A', 1.4, { shape: 'star' });
      S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: 112, color: '#FFD84D', lw: 6, life: 0.6, max: 0.6 });
      addFloater(e.x, e.y - e.r - 42, (e.kind === 'king' || e.kind === 'king2' || e.kind === 'king3') ? 'FINAL BOSS CLEAR!' : 'BOSS CLEAR!', '#FFE066', 24, 1.6, true);
      addFloater(e.x, e.y - e.r - 16, '+' + gain + 'G!', '#FFD84D', 22, 1.5, true);
      S.bossKills++;
      S.bossKillWave = S.wave;
      checkAchievements();
      if (S.boss === e) S.boss = null;
      S.shake = Math.max(S.shake, 0.4);
      S.flash = Math.max(S.flash, 0.22);
      S.flashColor = '#FFE9A8';
      S.hitStop = Math.max(S.hitStop, 0.12);
      missionProgress('boss', 1);
      if (own('pass')) {
        addGems(15);
        addFloater(e.x, e.y - e.r - 70, '패스 보상: 황금 젬 +15', '#E9DCFF', 15, 1.6);
      }
      SFX.bossDown();
    } else {
      burst(e.x, e.y, S.particles.length > 110 ? 5 : 9, k.burst, 1);
      if (S.particles.length < 150) coinBurst(e.x, e.y, 2, 0.7);
      if (S.floaters.length < 16) addFloater(e.x, e.y - e.r - 14, '+' + gain, '#FFE066', 13, 0.8);
      // v3: 상승 콤보 카운터
      S.combo = (S.combo || 0) + 1;
      S.comboT = 2.6;
      S.comboPop = 0.28;
      if (S.combo > (S.comboMax || 0)) S.comboMax = S.combo;
      if (S.combo >= 3 && S.combo % 10 === 0) {
        const cbonus = 6 + S.combo;
        S.gold += cbonus;
        addFloater(e.x, e.y - e.r - 38, S.combo + ' COMBO! +' + cbonus + 'G', '#FFB84D', 17, 1.35, true);
        SFX.combo(S.combo / 10);
        S.comboPop = 0.6;
      }
      SFX.kill();
    }
  }

  function enemyReachBase(e) {
    e.dead = true;
    S.lives -= e.lives;
    S.shake = Math.max(S.shake, 0.4);
    S.baseHitT = 0.45;
    S.combo = 0; S.comboT = 0;
    SFX.baseHit();
    addFloater(BASE.x, BASE.y - 76, '체력 -' + e.lives, '#FF7B7B', 17, 1.0, true);
    burst(e.x, e.y, 10, '#FF8A5B', 1);
    if (e === S.boss) S.boss = null;
    if (S.lives <= 0) {
      S.lives = 0;
      gameOver();
    }
  }

  /* ── 스킬 헬퍼 ── */
  function pickTargets(tp, range, n) {
    const list = [];
    for (const e of S.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - tp.x, e.y - tp.y) <= range + e.r) list.push(e);
    }
    list.sort(function (a, b) { return b.dist - a.dist; });
    return list.slice(0, n);
  }
  function enemiesNearSegment(x1, y1, x2, y2, halfW, maxHits) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    const out = [];
    for (const e of S.enemies) {
      if (e.dead) continue;
      let t = ((e.x - x1) * dx + (e.y - y1) * dy) / len2;
      t = clamp(t, 0, 1);
      const px = x1 + dx * t, py = y1 + dy * t;
      if (Math.hypot(e.x - px, e.y - py) <= halfW + e.r) out.push({ e, t });
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out.slice(0, maxHits).map(function (o) { return o.e; });
  }

  /* ⚡ 번개: 일반 1명 → 희귀 2연쇄 → 특별 3연쇄 → 영웅 액티브 5연쇄 → 전설 궁극 7연쇄 낙뢰 */
  function strikeChain(tp, first, base, hits, ult, crit, hero, exU) {
    const seen = {};
    let cur = first;
    let px = tp.x, py = tp.y - 12;
    let i = 0;
    while (cur && i < hits) {
      seen[cur.id] = 1;
      const isCrit = i === 0 ? crit : (ult ? true : (hero ? i < 2 : Math.random() < critChance()));
      const decay = i === 0 ? 1 : (ult ? 0.9 : (hero ? 0.8 : 0.6));
      const d = base * decay * (isCrit ? critMult() : 1);
      S.effects.push({
        kind: 'bolt', x1: px, y1: py, x2: cur.x, y2: cur.y - cur.r * 0.2,
        color: '#FDE047', lw: ult ? 6 : (hero ? 4.4 : (i === 0 ? 3.4 : 2.6)),
        glow: ult ? 16 : (hero ? 11 : 8), jag: ult ? 12 : 8, seed: Math.random() * 10,
        life: ult ? 0.34 : (hero ? 0.26 : 0.2), max: ult ? 0.34 : (hero ? 0.26 : 0.2)
      });
      damageEnemy(cur, d, isCrit, '#FDE047', i > 0, 'lightning', undefined, exU);
      /* v6: 조합 시너지 '폭풍' — 둔화된 적을 번개로 치면 주변에 연쇄 폭발 */
      const sbMul = stormBurstMul();
      if (sbMul > 0 && cur.slowT > 0) stormExplode(cur, d * sbMul);
      if (ult) cur.hitFlash = Math.max(cur.hitFlash, 0.24);
      burst(cur.x, cur.y, ult ? 8 : (hero ? 5 : 3), '#FEF08A', 0.65);
      px = cur.x; py = cur.y;
      i++;
      let next = null, nd = (ult ? 140 : (hero ? 112 : 84)) * [1, 1.2, 1.45][synTier('lightning')];
      for (const e of S.enemies) {
        if (e.dead || seen[e.id]) continue;
        const dd = Math.hypot(e.x - px, e.y - py);
        if (dd < nd) { nd = dd; next = e; }
      }
      cur = next;
    }
  }

  /* 🔥 영웅 액티브 / 전설 궁극기: 메테오 폭발 */
  function castMeteor(u, tp, target, base, crit, r) {
    const big = r >= 4;
    S.effects.push({
      kind: 'meteor', x: target.x, y: target.y, r: big ? 104 : 64, life: 0.62, max: 0.62,
      dmg: base * (big ? 2.9 : 1.9) * (crit ? critMult() : 1), burn: base * (big ? 0.5 : 0.3), src: hitSrc
    });
    addFloater(tp.x, tp.y - 34, big ? '메테오 폭발!' : '미니 메테오!', '#FFB84D', big ? 18 : 15, 1.15, true);
    SFX.ult('fire');
  }
  function meteorImpact(e) {
    const big = e.r >= 100;
    S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r, color: '#FB923C', lw: big ? 8 : 7, life: 0.42, max: 0.42 });
    S.effects.push({ kind: 'ring', x: e.x, y: e.y, maxR: e.r * 1.45, color: '#FDE047', lw: 4, life: 0.6, max: 0.6 });
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(70, 280);
      addParticle(e.x + rand(-10, 10), e.y + rand(-10, 10), Math.cos(a) * v, Math.sin(a) * v, rand(0.4, 0.85), rand(2.5, 5), i % 3 === 0 ? '#FDE047' : (i % 3 === 1 ? '#FB923C' : '#EF4444'), { g: 120 });
    }
    for (const en of S.enemies) {
      if (en.dead) continue;
      if (Math.hypot(en.x - e.x, en.y - e.y) <= e.r + en.r) {
        damageEnemy(en, e.dmg, true, '#FF9A3C', false, 'fire', e.src);
        applyBurn(en, e.burn, big ? 4.0 : 3.2);
        if (big && !en.dead) applySlow(en, 0.35, 1.2);   // 전설 궁극: 화상 + 둔화
      }
    }
    S.shake = Math.max(S.shake, big ? 0.34 : 0.24);
    S.flash = Math.max(S.flash, big ? 0.22 : 0.16); S.flashColor = '#FFD9A0';
    S.hitStop = Math.max(S.hitStop, big ? 0.07 : 0.045);
    SFX.meteor();
  }

  /* 💧 영웅 액티브 / 전설 궁극기: 해일 관통 */
  function castTidalWave(u, tp, def, base, crit, r) {
    const big = r >= 4;
    S.effects.push({
      kind: 'wave', x: tp.x, y: tp.y, r0: 22, r1: big ? 200 : 132, life: 0.56, max: 0.56,
      dmg: base * (big ? 2.7 : 1.7) * (crit ? critMult() : 1), hit: {}, src: hitSrc,
      slow: big ? 0.5 : 0.35, slowDur: big ? 2.2 : 1.5
    });
    addFloater(tp.x, tp.y - 34, big ? '해일 관통!' : '미니 해일!', '#7DD3FC', big ? 18 : 15, 1.15, true);
    SFX.ult('water');
  }

  /* 🌿 영웅 액티브 / 전설 궁극기: 덩굴 속박 */
  function castVines(u, tp, target, base, crit, r) {
    const big = r >= 4;
    const R = big ? 108 : 72;
    S.effects.push({ kind: 'vines', x: target.x, y: target.y, r: R, life: 1.35, max: 1.35, seed: Math.random() * 10 });
    addFloater(tp.x, tp.y - 34, big ? '덩굴 속박!' : '덩굴 함정!', '#4ADE80', big ? 18 : 15, 1.15, true);
    for (const e of S.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - target.x, e.y - target.y) <= R + e.r) {
        damageEnemy(e, base * (big ? 2.2 : 1.4) * (crit ? critMult() : 1), false, '#4ADE80', false, 'grass');
        if (!e.dead) {
          snare(e, big ? 1.6 : 0.9, e.kind === 'boss' ? (big ? 0.55 : 0.4) : (big ? 0.9 : 0.75));
          if (big) applyBurn(e, base * 0.25, 3.0);   // 독성 덩굴 DoT
        }
      }
    }
    S.shake = Math.max(S.shake, big ? 0.16 : 0.1);
    SFX.ult('grass');
  }

  /* 🧊 영웅 액티브 / 전설 궁극기: 절대영도 */
  function castAbsoluteZero(u, tp, def, base, crit, r) {
    const big = r >= 4;
    const R = big ? 142 : 96;
    S.effects.push({ kind: 'nova', x: tp.x, y: tp.y, r: R, life: 0.6, max: 0.6 });
    S.effects.push({ kind: 'ring', x: tp.x, y: tp.y, maxR: R, color: '#C4B5FD', lw: 6, life: 0.5, max: 0.5 });
    S.effects.push({ kind: 'ring', x: tp.x, y: tp.y, maxR: R * 1.25, color: '#F5F3FF', lw: 3, life: 0.62, max: 0.62 });
    addFloater(tp.x, tp.y - 34, big ? '절대영도!' : '서리 폭풍!', '#D8B4FE', big ? 18 : 15, 1.15, true);
    for (const e of S.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - tp.x, e.y - tp.y) <= R + e.r) {
        damageEnemy(e, base * (big ? 2.4 : 1.5), Math.random() < critChance(), '#C4B5FD', false, 'ice');
        if (!e.dead) snare(e, big ? 2.0 : 1.1, e.kind === 'boss' ? (big ? 0.45 : 0.35) : (big ? 0.65 : 0.5));
      }
    }
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, rr = rand(R * 0.3, R);
      addParticle(tp.x + Math.cos(a) * rr, tp.y + Math.sin(a) * rr, Math.cos(a) * rand(10, 60), Math.sin(a) * rand(10, 60), rand(0.4, 0.9), rand(3, 5.5), i % 2 ? '#E9D5FF' : '#FFFFFF', { shape: 'star', g: 20 });
    }
    S.flash = Math.max(S.flash, 0.14); S.flashColor = '#EDE4FF';
    S.shake = Math.max(S.shake, 0.1);
    SFX.ult('ice');
  }

  /* ☀️ 영웅 액티브 / 전설 궁극기: 성광 폭사 (황금 광선 + 아군 공격속도 가호) */
  function castJudgment(u, tp, ang, base, crit, r) {
    const big = r >= 4;
    const len = 420;
    const ex = tp.x + Math.cos(ang) * len, ey = tp.y + Math.sin(ang) * len;
    S.effects.push({ kind: 'ray', x1: tp.x, y1: tp.y - 6, x2: ex, y2: ey, color: '#FDE047', core: '#FFFFFF', lw: big ? 30 : 18, life: 0.45, max: 0.45, big: true });
    S.effects.push({ kind: 'ray', x1: tp.x, y1: tp.y - 6, x2: ex, y2: ey, color: '#FEF08A', core: '#FFFFFF', lw: big ? 12 : 8, life: 0.56, max: 0.56, big: true });
    S.effects.push({ kind: 'ring', x: tp.x, y: tp.y, maxR: big ? 96 : 72, color: '#FDE047', lw: 6, life: 0.5, max: 0.5 });
    const list = enemiesNearSegment(tp.x, tp.y - 6, ex, ey, 24, 99);
    if (!list.length) list.push(null);
    for (const e of list) {
      if (!e) continue;
      const bossB = e.kind === 'boss' ? 1.25 : 1;
      damageEnemy(e, base * (big ? 3.0 : 1.9) * bossB * (crit ? critMult() : 1), true, '#FDE047', false, 'light');
      burst(e.x, e.y, 6, '#FEF9C3', 0.9);
    }
    // 가호: 아군 전체 공격속도 부스트
    S.auraMul = Math.max(S.auraT > 0 ? S.auraMul : 1, big ? 1.5 : 1.3);
    S.auraT = Math.max(S.auraT, big ? 4.5 : 3.0);
    addFloater(tp.x, tp.y - 52, big ? '성광 심판!' : '성광 폭사!', '#FEF08A', big ? 19 : 15, 1.15, true);
    addFloater(tp.x, tp.y - 32, '가호 · 공격속도 +' + (big ? 50 : 30) + '%', '#FFFFFF', 13, 1.05);
    S.flash = Math.max(S.flash, big ? 0.2 : 0.14); S.flashColor = '#FEF3C7';
    S.shake = Math.max(S.shake, big ? 0.14 : 0.08);
    for (let i = 0; i < 16; i++) addParticle(tp.x + rand(-20, 20), tp.y + rand(-40, 20), rand(-120, 120), rand(-220, -60), rand(0.5, 0.9), rand(3, 5), i % 2 ? '#FDE047' : '#FFFFFF', { shape: 'star', g: 120 });
    SFX.ult('light');
  }

  /* 🌑 영웅 액티브 / 전설 궁극기: 심연 소멸 (약한 적 처형 + 보스 추가 피해) */
  function castAbyss(u, tp, target, base, crit, r) {
    const big = r >= 4;
    const R = big ? 128 : 92;
    const cx = target.x, cy = target.y;
    S.effects.push({ kind: 'voidnova', x: cx, y: cy, r: R, life: 0.62, max: 0.62 });
    S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: R, color: '#C026D3', lw: 6, life: 0.5, max: 0.5 });
    S.effects.push({ kind: 'ring', x: cx, y: cy, maxR: R * 1.3, color: '#F0ABFC', lw: 3, life: 0.66, max: 0.66 });
    for (const e of S.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - cx, e.y - cy) <= R + e.r) {
        const ratio = e.hp / e.maxHp;
        let mul = big ? 2.8 : 1.7;
        if (ratio < (big ? 0.25 : 0.3)) mul *= 3;            // 처형
        if (e.kind === 'boss') mul *= (big ? 1.5 : 1.3);     // 보스 추가 피해
        if (ratio < (big ? 0.25 : 0.3)) addFloater(e.x, e.y - e.r - 16, '처형!', '#F0ABFC', 16, 0.95, true);
        damageEnemy(e, base * mul * (crit ? critMult() : 1), true, '#E879F9', false, 'dark');
      }
    }
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2, rr = rand(R * 0.3, R);
      addParticle(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, Math.cos(a) * rand(20, 120), Math.sin(a) * rand(20, 120), rand(0.45, 0.95), rand(2.6, 4.6), i % 2 ? '#F0ABFC' : '#312E81', { g: 30 });
    }
    addFloater(tp.x, tp.y - 34, big ? '심연 소멸!' : '심연 참격!', '#F0ABFC', big ? 18 : 15, 1.15, true);
    S.flash = Math.max(S.flash, 0.2); S.flashColor = '#2A1458';
    S.shake = Math.max(S.shake, big ? 0.16 : 0.1);
    SFX.ult('dark');
  }

  /* 🌈 [EX] 초궁극기: 전체 맵 타격 + 두 원소를 동시에 때려 ‘자동 원소 반응’ 발동! */
  function castExUlt(u, tp, target, base, crit) {
    const r = MYTHICS[u.mythic];
    const c0 = r.colors[0], c1 = r.colors[1];
    S.flash = Math.max(S.flash, 0.34); S.flashColor = '#FFFFFF';
    S.shake = Math.max(S.shake, 0.36); S.hitStop = Math.max(S.hitStop, 0.075);
    const diag = Math.hypot(W, H);
    S.effects.push({ kind: 'ring', x: tp.x, y: tp.y, maxR: diag * 0.95, color: c0, lw: 9, life: 0.72, max: 0.72 });
    S.effects.push({ kind: 'ring', x: tp.x, y: tp.y, maxR: diag * 0.72, color: c1, lw: 6, life: 0.58, max: 0.58 });
    S.effects.push({ kind: 'ring', x: tp.x, y: tp.y, maxR: diag * 0.5, color: '#FFFFFF', lw: 3.5, life: 0.46, max: 0.46 });
    addFloater(tp.x, tp.y - 38, '[EX] ' + r.name + ' 초궁극기!', '#FFFFFF', 18, 1.5, true);
    const list = S.enemies.filter(function (e) { return !e.dead; });
    for (const e of list) {
      // 1차 원소 → 2차 원소 연속 타격 = 자동 원소 반응(증기/초전도/일식)
      damageEnemy(e, base * 1.5 * (crit ? critMult() : 1), crit, c0, true, r.req[0], undefined, true);
      if (!e.dead) damageEnemy(e, base * 1.5, false, c1, true, r.req[1], undefined, true);
      burst(e.x, e.y, 10, c1, 1.2);
      if (!e.dead) {
        if (u.mythic === 'valkyr') snare(e, 1.2, e.kind === 'boss' ? 0.4 : 0.75);
        else if (u.mythic === 'solaris') applyBurn(e, base * 0.3, 3.0);
        else if (e.kind === 'boss') damageEnemy(e, e.maxHp * 0.03, true, c0, true, null);   // 일식황제: 보스 %HP 추가
      }
    }
    SFX.ult(r.baseType);
  }

  function fire(u, tp, def, target, dmg, crit) {
    u.flash = 0.25;
    const r = u.grade;
    const epic = r >= 2;      // 특별+: 소형 AoE / 다중 대상
    const hero = r >= 3;      // 영웅+: 액티브 스킬
    const ex = r >= 5 && !!u.mythic;
    const exU = !!u.mythic;   /* v5: [EX] 공격은 데미지 숫자도 EX 등급으로 */
    const ultReady = hero && (u.actT || 0) <= 0;
    if (ultReady) u.actT = activeCdOf(u);
    const base = def.dmg * GRADES[r].mult * unitAtkMult(u);
    const gs = 1 + r * 0.12;   // 등급이 오를수록 탄이 커 보인다

    if (ex && ultReady) { castExUlt(u, tp, target, base, crit); return; }

    if (u.type === 'fire') {
      SFX.shoot(def.proj);
      if (ultReady) { castMeteor(u, tp, target, base, crit, r); return; }
      /* v4: 불 = 가장 짧은 사거리 대신 가장 넓은 스플래시 + 화상 */
      const aoe = epic ? (r >= 4 ? 88 : (r >= 3 ? 80 : 72)) : (r >= 1 ? 64 : def.aoe);
      const burnSyn = [1, 1.25, 1.6][synTier('fire')];
      S.projectiles.push({
        style: 'fireball', x: tp.x, y: tp.y - 10, tx: target.x, ty: target.y, target,
        speed: 250, dmg, crit, color: def.color, aoe, slow: 0, slowDur: 0,
        burn: r >= 1 ? base * (epic ? 0.28 : 0.14) * burnSyn : 0, burnDur: r >= 4 ? 3.0 : 2.4, gs, src: hitSrc, ex: exU,
        angle: 0, spin: 0, life: 2.5, r: 9, hitIds: []
      });
      return;
    }
    if (u.type === 'water') {
      SFX.shoot(def.proj);
      if (ultReady) { castTidalWave(u, tp, def, base, crit, r); return; }
      const wslow = r >= 3 ? 0.35 : (r >= 1 ? 0.18 : 0);
      S.projectiles.push({
        style: 'droplet', x: tp.x, y: tp.y - 10, tx: target.x, ty: target.y, target,
        speed: epic ? 660 : 590, dmg, crit, color: def.color, aoe: 0,
        pierce: epic ? (r >= 4 ? 2 : 1) : 0, hitIds: [], slow: wslow, slowDur: (r >= 3 ? 1.4 : 1.0) + [0, 0.4, 1.0][synTier('water')], gs, src: hitSrc, ex: exU,
        angle: 0, spin: 0, life: 2.2, r: 5
      });
      return;
    }
    if (u.type === 'grass') {
      SFX.shoot(def.proj);
      if (ultReady) { castVines(u, tp, target, base, crit, r); return; }
      const list = epic ? pickTargets(tp, rangeOf(u), r >= 4 ? 4 : 3) : [target];
      if (!list.length) list.push(target);
      const slow = Math.min(0.8, (epic ? (r >= 4 ? 0.62 : 0.55) : (r >= 1 ? 0.46 : def.slow)) + [0, 0.08, 0.20][synTier('grass')]);
      const slowDur = epic ? (r >= 4 ? 2.6 : 2.2) : def.slowDur;
      const aoe = epic ? (r >= 4 ? 46 : 38) : def.aoe;
      const each = epic ? base * 0.82 : base;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        S.projectiles.push({
          style: 'leaf', x: tp.x, y: tp.y - 10, tx: t.x, ty: t.y, target: t,
          speed: 290 + i * 25, dmg: each, crit: Math.random() < critChance(), color: def.color, aoe,
          slow, slowDur, gs, src: hitSrc, ex: exU, angle: 0, spin: Math.random() * 6, life: 2.5, r: 6
        });
      }
      return;
    }
    if (u.type === 'lightning') {
      SFX.shoot(def.proj);
      /* v6: 조합 시너지 '폭풍' — 번개 연쇄 대상 +1 / +2 */
      const stormAdd = stormChainBonus();
      if (ultReady) {
        const hits = (r >= 4 ? 7 : 5) + stormAdd;
        strikeChain(tp, target, base * (r >= 4 ? 1.1 : 1), hits, r >= 4, crit, true, exU);
        addFloater(tp.x, tp.y - 34, r >= 4 ? '연쇄 낙뢰!' : '번개 폭풍!', '#FDE047', r >= 4 ? 18 : 15, 1.15, true);
        S.flash = Math.max(S.flash, 0.16); S.flashColor = '#FFF7C2';
        SFX.ult('lightning');
        return;
      }
      const hits = (epic ? (r >= 4 ? 4 : 3) : (r >= 1 ? 2 : 1)) + stormAdd;
      strikeChain(tp, target, base, hits, false, crit, epic, exU);
      return;
    }
    if (u.type === 'light') {
      SFX.shoot(def.proj);
      const ang = Math.atan2(target.y - tp.y, target.x - tp.x);
      if (ultReady) { castJudgment(u, tp, ang, base, crit, r); return; }
      const maxHits = epic ? (r >= 4 ? 5 : 4) : 2;
      const len = rangeOf(u);
      const ex2 = tp.x + Math.cos(ang) * len, ey2 = tp.y + Math.sin(ang) * len;
      S.effects.push({ kind: 'ray', x1: tp.x, y1: tp.y - 6, x2: ex2, y2: ey2, color: '#FDE047', core: '#FFFBEB', lw: epic ? 12 : 8, life: 0.22, max: 0.22 });
      let list = enemiesNearSegment(tp.x, tp.y - 6, ex2, ey2, 10, maxHits);
      if (!list.length) list = [target];
      for (let i = 0; i < list.length; i++) {
        const hd = list[i];
        const bossB = hd.kind === 'boss' ? 1.25 : 1;    // 빛 = 보스 킬러
        damageEnemy(hd, base * bossB * (i === 0 ? 1 : 0.75) * (crit && i === 0 ? critMult() : 1), crit && i === 0, '#FDE047', i > 0, 'light', undefined, exU);
        burst(hd.x, hd.y, 4, '#FEF08A', 0.7);
      }
      if (epic) { S.auraMul = Math.max(S.auraT > 0 ? S.auraMul : 1, r >= 4 ? 1.3 : 1.2); S.auraT = Math.max(S.auraT, r >= 4 ? 3.6 : 3.0); }
      return;
    }
    if (u.type === 'dark') {
      SFX.shoot(def.proj);
      if (ultReady) { castAbyss(u, tp, target, base, crit, r); return; }
      const exTh = r >= 4 ? 0.45 : 0.4;
      const exMul = r >= 3 ? 1.5 : 1.35;
      const exec = (target.hp / target.maxHp) < exTh ? exMul : 1;
      const ang = Math.atan2(target.y - tp.y, target.x - tp.x);
      S.effects.push({ kind: 'voidslash', x: target.x, y: target.y, ang, life: 0.24, max: 0.24, big: epic });
      damageEnemy(target, base * exec * (crit ? critMult() : 1), crit, '#E879F9', false, 'dark', undefined, exU);
      if (isPlayerUnit(u)) tryDarkGold(u, target);
      burst(target.x, target.y, epic ? 7 : 4, '#C026D3', 0.7);
      if (epic) {
        let n = 0;
        const maxN = r >= 4 ? 3 : 2;
        for (const e of S.enemies) {
          if (e.dead || e === target || n >= maxN) continue;
          if (Math.hypot(e.x - target.x, e.y - target.y) <= 52 + e.r) {
            n++;
            const exx = (e.hp / e.maxHp) < exTh ? exMul : 1;
            damageEnemy(e, base * 0.7 * exx * (crit ? critMult() : 1), false, '#E879F9', true, 'dark', undefined, exU);
          }
        }
      }
      return;
    }
    // ice
    SFX.shoot(def.proj);
    if (ultReady) { castAbsoluteZero(u, tp, def, base, crit, r); return; }
    const ang = Math.atan2(target.y - tp.y, target.x - tp.x);
    S.effects.push({ kind: 'shard', x: target.x, y: target.y, ang, color: '#C4B5FD', life: 0.22, max: 0.22, big: epic });
    damageEnemy(target, dmg, crit, '#C4B5FD', undefined, 'ice', undefined, exU);
    if (r >= 1 && !target.dead) applySlow(target, r >= 3 ? 0.32 : 0.18, (r >= 3 ? 1.4 : 1.0) * [1, 1.3, 1.7][synTier('ice')], 'ice');   // 얼음: 냉기 둔화
    burst(target.x, target.y, epic ? 6 : 3, '#C4B5FD', 0.6);
    if (epic) {
      const R = r >= 4 ? 58 : 46;
      S.effects.push({ kind: 'ring', x: target.x, y: target.y, maxR: R, color: '#C4B5FD', lw: 3, life: 0.3, max: 0.3 });
      for (const e of S.enemies) {
        if (e.dead || e === target) continue;
        if (Math.hypot(e.x - target.x, e.y - target.y) <= R + e.r) {
          applySlow(e, 0.4, 1.6, 'ice');
          damageEnemy(e, base * 0.5 * (crit ? critMult() : 1), false, '#C4B5FD', true, 'ice', undefined, exU);
        }
      }
    }
  }

  /* 현장 강화(공격속도) + 빛 가호 + 증강(전체 공속) + v8 천둥의 깃털(공속 +12%) */
  function atkSpeedMult() {
    return (1 + 0.04 * S.fieldAtkLv) * (1 + (S.aug.aspd || 0) / 100) * (hasRelic('thunder_feather') ? 1.12 : 1);
  }
  function auraMult() {
    return S.auraT > 0 ? S.auraMul : 1;
  }

  function updateTowers(dt) {
    const baseSpd = atkSpeedMult() * auraMult();
    for (const u of S.board) {
      if (!u) continue;
      u.flash = Math.max(0, u.flash - dt);
      u.pop = Math.max(0, u.pop - dt * 5);
      u.evoT = Math.max(0, u.evoT - dt);
      if (u.actT > 0) u.actT = Math.max(0, u.actT - dt);
      u.cd -= dt;
      if (u.cd > 0) continue;
      const def = TYPES[u.type];
      const tp = towerPos(u);
      const rng = rangeOf(u);
      let best = null, bestD = -1;
      for (const e of S.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - tp.x, e.y - tp.y);
        if (d <= rng + e.r && e.dist > bestD) { bestD = e.dist; best = e; }
      }
      if (!best) { if (u.cd < 0) u.cd = 0; continue; }
      const syn = 1 + 0.10 * linkCount(u.idx);
      /* v4: 원소별 강화(영구·현장) + 유닛 개별 레벨 + 물 시너지 공속 */
      const unitSpd = baseSpd * syn * elemAspdMul(u.type) * (1 + UNIT_LV_ASPD * (u.lv || 0)) * synAspdMul(u) * dailyAspdMul(u);
      u.cd = Math.max(0, u.cd) + def.cd * GRADES[u.grade].cdMul / unitSpd;
      u.shots++;
      const iceCrit = u.type === 'ice' ? (0.10 + [0, 0.10, 0.22][synTier('ice')]) : 0;
      const isCrit = Math.random() < critChance() + iceCrit;
      const bossBonus = (u.type === 'light' && KIND[best.kind].boss) ? 1.25 : 1;
      const dmg = def.dmg * GRADES[u.grade].mult * unitAtkMult(u) * bossBonus * (isCrit ? critMult() : 1);
      if (u.mythic) {
        S.shake = Math.max(S.shake, isCrit ? 0.16 : 0.07);
        if (isCrit) S.hitStop = Math.max(S.hitStop, 0.045);
      }
      fire(u, tp, def, best, dmg, isCrit);
    }
  }

  /* 반환: true = 투사체 제거, false = 관통 후 계속 비행 */
  function impactProjectile(p) {
    if (p.style === 'droplet') {
      if (p.target && !p.target.dead && p.hitIds.indexOf(p.target.id) < 0) {
        p.hitIds.push(p.target.id);
        damageEnemy(p.target, p.dmg, p.crit, '#60A5FA', true, 'water', p.src, p.ex);
        if (p.slow > 0 && p.target && !p.target.dead) applySlow(p.target, p.slow, p.slowDur || 1.0, 'water');
        burst(p.tx, p.ty, 4, '#93C5FD', 0.6);
        SFX.hitSoft();
      }
      if (p.pierce > 0) {
        let next = null, nd = 140;
        for (const e of S.enemies) {
          if (e.dead || p.hitIds.indexOf(e.id) >= 0) continue;
          const dd = Math.hypot(e.x - p.tx, e.y - p.ty);
          if (dd < nd) { nd = dd; next = e; }
        }
        if (next) {
          p.pierce--;
          p.target = next; p.tx = next.x; p.ty = next.y;
          return false;
        }
      }
      return true;
    }
    if (p.style === 'leaf') {
      S.effects.push({ kind: 'ring', x: p.tx, y: p.ty, maxR: p.aoe, color: '#4ADE80', lw: 3, life: 0.3, max: 0.3 });
      burst(p.tx, p.ty, 5, '#86EFAC', 0.7);
      for (const e of S.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - p.tx, e.y - p.ty) <= p.aoe + e.r) {
          applySlow(e, p.slow, p.slowDur);
          damageEnemy(e, p.dmg, p.crit, '#4ADE80', true, 'grass', p.src, p.ex);
        }
      }
      SFX.hitSoft();
      return true;
    }
    if (p.style === 'fireball') {
      const big = p.aoe > 60;
      S.effects.push({ kind: 'ring', x: p.tx, y: p.ty, maxR: p.aoe, color: '#FB923C', lw: big ? 5 : 4, life: 0.32, max: 0.32 });
      burst(p.tx, p.ty, big ? 14 : 9, '#FB923C', 1.1);
      if (big) S.shake = Math.max(S.shake, 0.14);
      for (const e of S.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - p.tx, e.y - p.ty) <= p.aoe + e.r) {
          damageEnemy(e, p.dmg, p.crit, '#FB923C', true, 'fire', p.src, p.ex);
          if (p.burn > 0) applyBurn(e, p.burn, p.burnDur);
        }
      }
      SFX.hitHeavy();
      return true;
    }
    return true;
  }

  function updateProjectiles(dt) {
    for (let i = S.projectiles.length - 1; i >= 0; i--) {
      const p = S.projectiles[i];
      p.life -= dt;
      if (p.target && !p.target.dead) { p.tx = p.target.x; p.ty = p.target.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const step = p.speed * dt;
      p.angle = Math.atan2(dy, dx);
      if (p.style === 'fireball' || p.style === 'leaf') p.spin += dt * 9;
      if (d <= step + 4 || p.life <= 0) {
        if (p.life <= 0 && d > 4) { S.projectiles.splice(i, 1); continue; }
        const done = impactProjectile(p);
        if (done !== false) S.projectiles.splice(i, 1);
      } else {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
        if (p.style === 'fireball' && Math.random() < dt * 30) {
          addParticle(p.x, p.y, rand(-14, 14), rand(-14, 6), 0.3, rand(2, 3.6), Math.random() < 0.5 ? '#FB923C' : '#FDE047', { g: -30 });
        } else if (p.style === 'droplet' && Math.random() < dt * 26) {
          addParticle(p.x, p.y, rand(-6, 6), rand(-6, 6), 0.22, 2.2, '#93C5FD', { g: 20 });
        }
      }
    }
  }

  /* ───────────────────────── 14. 게임 흐름 ───────────────────────── */
  /* ── v4: 탄(스테이지) 선택 · 맵 선택 UI ── */
  let startStage = 1;
  function maxStageCleared() { return Math.max(0, Math.floor(LS.num('pd.maxStage', 0))); }
  function unlockedStage() { return maxStageCleared() + 1; }
  function renderStageRow() {
    const row = $('stageRow');
    if (!row) return;
    const maxUn = unlockedStage();
    const show = Math.min(6, Math.max(3, maxUn));
    let html = '';
    for (let i = 1; i <= show; i++) {
      const locked = i > maxUn;
      html += '<button class="stage-pill ' + (startStage === i ? 'on' : '') + (locked ? ' locked' : '') + '" data-stage="' + i + '">' +
        '<span class="mp-title">' + i + '탄' + (locked ? ic('lock') : '') + '</span>' +
        '<span class="mp-sub">' + ((i - 1) * STAGE_LEN + 1) + '~' + (i * STAGE_LEN) + 'W</span></button>';
    }
    row.innerHTML = html;
  }
  function setStartStage(n) {
    const maxUn = unlockedStage();
    if (n > maxUn) {
      toast(maxUn + '탄을 클리어하면 ' + n + '탄이 열려요! (현재 최고 클리어 ' + maxStageCleared() + '탄)');
      SFX.err();
      return false;
    }
    startStage = n;
    LS.set('pd.startStage', String(n));
    const mapKey = stageMap(n);
    CUR_MAP = MAPS[mapKey] ? mapKey : 'classic';
    LS.set('pd.map', CUR_MAP);
    fitCanvas();
    syncMapUI();
    SFX.click();
    return true;
  }
  function setMap(key) {
    if (!MAPS[key]) return false;
    if (S.phase === 'playing' || S.phase === 'intermission') { toast('맵은 게임 시작 전에만 바꿀 수 있어요'); SFX.err(); return false; }
    CUR_MAP = key;
    LS.set('pd.map', key);
    fitCanvas();
    syncMapUI();
    SFX.click();
    return true;
  }
  function syncMapUI() {
    MAP_KEYS.forEach(function (k) {
      const el = $('map' + k.charAt(0).toUpperCase() + k.slice(1));
      if (el) el.classList.toggle('on', CUR_MAP === k);
    });
    renderStageRow();
    const btn = $('btnStart');
    if (btn) btn.textContent = startStage + '탄 시작';
    const note = $('stageBonusNote');
    if (note) {
      const show = startStage >= 2;
      note.hidden = !show;
      if (show) note.textContent = '🎁 ' + startStage + '탄 이어하기 보급: EX 1 + 전설 2 + 영웅 3 + 골드 ' + (1500 * (startStage - 1)) + ' + 현장 강화 12 + 정령핵 ' + (2 * (startStage - 1)) + ' (지급됨)';
    }
  }

  function setupTitleScene() {
    S.board.fill(null);
    // 7원소 × 6등급(일반→EX)이 골고루 보이도록 배치 (타이틀 뒤 장식)
    const lay = [
      ['grass', 0], ['lightning', 2], ['water', 1], ['fire', 5], ['light', 1], ['ice', 2],
      ['fire', 0], ['grass', 3], ['dark', 1], ['water', 4], ['lightning', 0], ['ice', 1],
      ['light', 4], ['grass', 1], ['dark', 2], ['water', 0], ['fire', 1], ['lightning', 3],
      ['ice', 0], ['dark', 4], ['fire', 3], ['water', 2], ['light', 2], ['ice', 3]
    ];
    lay.forEach(function (it, i) {
      const u = mkUnit(i, it[0], it[1], 0);
      if (it[1] === 5) u.mythic = 'solaris';
      S.board[i] = u;
    });
  }

  /* v7.1: 판 상태를 안전하게 정리 (타이틀 복귀 전용 — 재화·기록·일일 도전 완료는 localStorage라 그대로 유지) */
  function clearRunState() {
    S.enemies.length = 0; S.projectiles.length = 0; S.effects.length = 0;
    S.particles.length = 0; S.floaters.length = 0;
    S.spawnQueue = []; S.splitQueue = []; S.boss = null; S.spawnTimer = 0;
    S.waveBanner = null; S.bossWarn = null; S.cutin = null; S.unlockBanner = null;
    S.stageClear = null; S.augmentOffer = null; S.augmentWave = 0; S.bossKillWave = 0;
    resetRelics();
    S.hitStop = 0; S.shake = 0; S.flash = 0; S.baseHitT = 0; S.interT = 0; S.speed = 1;
    S.waveTotal = 0; S.urgentWave = -1; S.auraT = 0; S.auraMul = 1;
    S.selected = null; S.drag = null; S.pointer = null;
    S.ai = null;
    S.resultShown = false;
  }

  function showTitle() {
    codexFlush();
    clearRunState();
    S.phase = 'title';
    S.wave = 0; S.lives = maxLives(); S.maxLives = maxLives();
    S.mythicPair = null; S.combo = 0; S.comboT = 0;
    hideTileInfo();
    hideEmote();
    hideSynBanner();
    S.daily = null; S.dailyDone = false;
    setupTitleScene();
    S.synSig = ''; S.synPrevT = {};
    refreshSynergy(true);
    $('titleScreen').classList.add('show');
    document.body.classList.add('title-open');
    syncMapUI();
    updateDailyEntry();
    renderDailyBar();
    fitCanvas();
    syncHUD();
  }

  /* v7.1: 결과 화면 [처음 화면] — 현재 판을 안전하게 정리하고 #titleScreen으로 복귀.
     획득한 젬·마나석·기록·일일 도전 완료 상태는 저장값 그대로이고, 타이틀에서 상점·난이도·일일 도전을 바로 이용한다. */
  function returnToTitle() {
    forceCloseModal();
    codexFlush();
    S.daily = null; S.dailyDone = false;
    showTitle();
  }

  /* v7.1: 결과 화면 [다시 하기] — 현재 모드/규칙 그대로 즉시 재시작.
     일반 모드: 선택한 탄(·맵·솔로/협동) 그대로 / 일일 도전: 오늘의 규칙 그대로 1탄 1W부터 */
  function restartRun() {
    const wasDaily = !!S.daily;
    forceCloseModal();
    if (wasDaily) {
      const rule = dailyRule();
      S.daily = rule;
      S.dailyDone = dailyDoneToday();
      startRun();
      toast('📅 오늘의 도전 다시 시작! ' + rule.icon + ' ' + rule.name + ' — ' + rule.effect, 2800);
    } else {
      S.daily = null; S.dailyDone = false;
      startRun();
    }
  }

  /* v7.1: 탄 클리어 결과 모달 [다시 하기] — 방금 클리어한 탄을 1웨이브부터 다시 시작 (일일 도전은 오늘 규칙 그대로) */
  function restartClearedStage() {
    if (S.daily) { restartRun(); return; }
    const sc = S.stageClear;
    const st = Math.max(1, Math.min((sc && sc.stage) || startStage, unlockedStage()));
    forceCloseModal();
    S.stageClear = null;
    startStage = st;
    LS.set('pd.startStage', String(st));
    CUR_MAP = stageMap(st);
    LS.set('pd.map', CUR_MAP);
    startRun();
  }

  /* v4: 이미 클리어한 탄(2탄~)을 타이틀에서 바로 시작할 때 주는 '이어하기 보급'
     — 1탄을 끝까지 클리어한 보드 수준에 맞춰 EX 1·전설 2·영웅 3 + 골드 1500 + 현장 강화 12 + 정령핵 2 (탄 1개당) */
  function applyStageStartPackage(st) {
    const k = Math.max(0, st - 1);
    if (k <= 0) return;
    S.gold += 1500 * k;
    S.souls += 2 * k;
    for (const t of TYPE_KEYS) S.fieldElem[t] = Math.min(ELEM_FIELD.max, 12 * k);
    S.fieldAtkLv += 12 * k;
    const exMap = [['fire', 'solaris'], ['lightning', 'valkyr'], ['dark', 'eclipse']];
    const list = [];
    for (let i = 0; i < k; i++) {
      const ex = exMap[i % 3];
      list.push({ t: ex[0], g: 5, lv: 2, mythic: ex[1] });
      list.push({ t: BASE_TYPE_KEYS[(i * 2 + 1) % 5], g: 4, lv: 1 });
      list.push({ t: BASE_TYPE_KEYS[(i * 2 + 2) % 5], g: 4, lv: 1 });
      list.push({ t: BASE_TYPE_KEYS[(i * 2 + 3) % 5], g: 3, lv: 1 });
      list.push({ t: BASE_TYPE_KEYS[(i * 2 + 4) % 5], g: 3, lv: 1 });
      list.push({ t: BASE_TYPE_KEYS[(i * 2) % 5], g: 3, lv: 1 });
    }
    const empt = emptyTiles();
    list.slice(0, 24).forEach(function (it) {
      const idx = empt.shift();
      if (idx === undefined) return;
      const u = mkUnit(idx, it.t, it.g, 0, it.lv);
      if (it.mythic) { u.mythic = it.mythic; LS.set('pd.mythic.' + it.mythic, '1'); }
      u.pop = 1; u.flash = 0.4;
      S.board[idx] = u;
      noteCollect(u);
    });
    S.aug.aspd += 25; S.aug.reaction += 20; S.aug.crit += 8; S.aug.gold += 16; S.aug.mythic += 20;
    S.augPicks = { aspd: 1, reaction: 1, crit: 1, gold: 1, discount: 0, mythic: 1 };
    refreshSynergy(true);
  }

  function startRun() {
    ensureDaily();
    forceCloseModal();
    resetRelics();
    S.maxLives = maxLives();
    S.lives = S.maxLives;
    S.gold = 30 + 15 * metaLv('startGold');
    S.board.fill(null);
    S.summonCount = 0;
    S.fieldAtkLv = 0;
    S.fieldElem = { fire: 0, water: 0, grass: 0, lightning: 0, ice: 0, light: 0, dark: 0 };
    S.souls = 0;
    S.kills = 0; S.bossKills = 0; S.merges = 0;
    S.reviveUsed = false;
    S.resultShown = false; S.doubled = false; S.runGravel = 0; S.newBest = false;
    S.urgentWave = -1;
    S.auraT = 0; S.auraMul = 1;
    S.unlockBanner = null;
    S.enemies.length = 0; S.projectiles.length = 0;
    S.particles.length = 0; S.floaters.length = 0; S.effects.length = 0;
    S.boss = null; S.spawnQueue = []; S.spawnTimer = 0;
    S.selected = null; S.drag = null; S.pointer = null;
    S.speed = 1; S.time = 0;
    S.shake = 0; S.flash = 0; S.baseHitT = 0; S.interT = 0; S.waveBanner = null;
    /* v3/v4 판 상태 초기화 */
    S.aug = { aspd: 0, reaction: 0, crit: 0, gold: 0, discount: 0, mythic: 0 };
    S.augPicks = { aspd: 0, reaction: 0, crit: 0, gold: 0, discount: 0, mythic: 0 };
    S.augTaken = 0; S.augmentOffer = null; S.augmentWave = 0; S.bossKillWave = 0;
    S.combo = 0; S.comboT = 0; S.comboPop = 0; S.comboMax = 0;
    S.hitStop = 0; S.cutin = null; S.bossWarn = null; S.bossGhost = 1;
    S.mythicPair = null; S.lastWheel = null; S.wheelCount = 0; S.coopReactions = 0;
    S.splitQueue = []; S.stageClear = null;
    S.waveTotal = 0;
    S.stormBursts = 0; S.stormFxT = -9;
    /* v7: 일일 도전 상태(규칙은 startDailyRun에서 설정 · 판 도중 유지) */
    if (S.daily) S.dailyDone = dailyDoneToday();
    hideSynBanner();
    S.synSig = ''; S.synPrevT = {};
    S.coop = coopOn;
    /* v4: 선택한 탄의 시작 웨이브 = (탄−1)×50 + 1, 선택한 맵 적용 */
    /* v7: 일일 도전은 항상 1탄 1웨이브 · 클래식 루프에서 시작 */
    const st = S.daily ? 1 : startStage;
    const startW = S.daily ? 1 : (st - 1) * STAGE_LEN + 1;
    CUR_MAP = S.daily ? 'classic' : (MAPS[LS.get('pd.map', CUR_MAP)] ? LS.get('pd.map', CUR_MAP) : stageMap(st));
    if (LS.num('pd.stat.stageMax', 1) < st) LS.set('pd.stat.stageMax', String(st));
    fitCanvas();
    syncMapUI();
    if (S.coop) initCoopRun(); else S.ai = null;
    hideTileInfo();
    $('titleScreen').classList.remove('show');
    document.body.classList.remove('title-open');
    S.phase = 'playing';
    S.wave = startW - 1;
    if (st >= 2) applyStageStartPackage(st);
    beginWave(startW);
    refreshSynergy(true);
    SFX.start();
    toast(st >= 2 ? (stageTitle(st) + ' 시작! 이어하기 보급 지급 — EX·전설·영웅 유닛 + 골드 ' + (1500 * (st - 1)) + ' + 현장 강화 12!')
                   : (stageTitle(st) + ' 시작! 같은 원소 슬라임 2개를 탭-탭 또는 드래그로 합성!'), 2600);
    syncHUD();
  }

  function gameOver() {
    if (S.phase === 'gameover') return;
    codexFlush();
    S.phase = 'gameover';
    S.selected = null; S.drag = null; S.pointer = null;
    hideTileInfo();
    S.shake = Math.max(S.shake, 0.5);
    SFX.over();
    if (!S.reviveUsed) showReviveModal();
    else showResult();
  }

  function doRevive() {
    if (S.reviveUsed) return;
    S.reviveUsed = true;
    S.maxLives = maxLives();
    S.lives = S.maxLives;
    S.enemies.length = 0;
    S.projectiles.length = 0;
    S.boss = null;
    S.spawnQueue = [];
    S.baseHitT = 0;
    beginWave(Math.max(1, S.wave));
    S.waveBanner = { text: '부활! 웨이브 ' + S.wave + ' 재도전', t: 1.8, life: 1.8, boss: false };
    SFX.waveClear();
    toast('부활 완료! 기지 체력 ' + S.lives);
    syncHUD();
  }

  function showResult() {
    if (S.resultShown) return;
    codexFlush();
    S.resultShown = true;
    S.phase = 'gameover';
    const waveReached = Math.max(1, S.wave);
    let gravel = Math.floor(waveReached * 12 + S.kills * 0.8 + S.bossKills * 30);
    if (S.coop) gravel = Math.round(gravel * 1.3);   // 협동 보너스 +30% 영구 재화
    const prevBest = LS.num('pd.bestWave', 0);
    S.newBest = waveReached > prevBest;
    if (S.newBest) LS.set('pd.bestWave', waveReached);
    S.runGravel = gravel;
    S.doubled = false;
    addGravel(gravel);
    syncHUD();
    openResultModal();
  }

  /* ───────────────────────── 15. 업데이트 (게임 로직) ───────────────────────── */
  function update(dt) {
    S.time += dt;
    S.shake = Math.max(0, S.shake - dt);
    S.flash = Math.max(0, S.flash - dt * 1.4);
    S.baseHitT = Math.max(0, S.baseHitT - dt);
    if (S.auraT > 0) S.auraT = Math.max(0, S.auraT - dt);
    if (S.waveBanner) {
      S.waveBanner.t -= dt;
      if (S.waveBanner.t <= 0) S.waveBanner = null;
    }
    if (S.unlockBanner) {
      S.unlockBanner.t -= dt;
      if (S.unlockBanner.t <= 0) S.unlockBanner = null;
    }
    if (S.bossWarn) {
      S.bossWarn.t -= dt;
      if (S.bossWarn.t <= 0) S.bossWarn = null;
    }
    if (S.cutin) {
      S.cutin.t -= dt;
      if (S.cutin.t <= 0) S.cutin = null;
    }
    if (S.comboPop > 0) S.comboPop = Math.max(0, S.comboPop - dt);
    if (S.comboT > 0) {
      S.comboT -= dt;
      if (S.comboT <= 0) S.combo = 0;
    }
    if (S.boss && !S.boss.dead) {
      const bpct = clamp(S.boss.hp / S.boss.maxHp, 0, 1);
      if (S.bossGhost > bpct) S.bossGhost = Math.max(bpct, S.bossGhost - dt * 0.35);
      else S.bossGhost = bpct;
    } else S.bossGhost = 1;
    updateParticles(dt);
    updateFloaters(dt);
    updateEffects(dt);

    if (S.phase === 'intermission') {
      if (S.coop && S.ai) updateAiPartner(dt, false);
      S.interT -= dt;
      if (S.interT <= 0) beginWave(S.wave + 1);
      return;
    }
    if (S.phase !== 'playing') return;
    if (S.coop && S.ai) updateAiPartner(dt, true);

    // 스폰 (협동 모드: 공유 몬스터 제한 — 동시에 존재하는 적 수 상한)
    if (S.spawnQueue.length && !(S.coop && S.enemies.length >= maxEnemies())) {
      S.spawnTimer -= dt;
      if (S.spawnTimer <= 0) {
        const k = S.spawnQueue.shift();
        spawnEnemy(k);
        S.spawnTimer = KIND[k].boss ? 1.6 : S.spawnInterval * (k === 'dust' ? 0.45 : rand(0.85, 1.15));
      }
    }
    // v4: 분열체가 남긴 미니 젤리 스폰 대기열
    while (S.splitQueue.length && S.enemies.length < 70) {
      const sq = S.splitQueue.shift();
      spawnEnemy(sq.kind, sq.dist, sq.hp);
    }

    // 적 이동
    for (let i = S.enemies.length - 1; i >= 0; i--) {
      const e = S.enemies[i];
      if (e.dead) { S.enemies.splice(i, 1); continue; }
      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.hitPop > 0) e.hitPop = Math.max(0, e.hitPop - dt);
      if (e.slowT > 0) e.slowT -= dt;
      if (e.numT > 0) e.numT -= dt;
      if (e.rootT > 0) e.rootT -= dt;
      if (e.rxCd > 0) e.rxCd -= dt;
      if (e.superT > 0) e.superT -= dt;
      if (e.weakT > 0) e.weakT -= dt;
      if (e.meltFxT > 0) e.meltFxT -= dt;
      /* v6: 보스 기믹 — 쉴드 재전개 / 미니 소환 */
      if (e.gim === 'shield') {
        if (e.shieldHp <= 0) {
          e.gimCd -= dt;
          if (e.gimCd <= 0) regenGimShield(e);
        }
      } else if (e.gim === 'summon') {
        e.gimCd -= dt;
        if (e.gimCd <= 0) { e.gimCd = GIM_SUMMON_CD; gimSummon(e); }
      }
      /* v4: 재생형 — 체력을 서서히 회복 */
      if (e.regRate > 0 && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * e.regRate * dt);
        if (Math.random() < dt * 4) {
          addParticle(e.x + rand(-e.r * 0.5, e.r * 0.5), e.y - e.r * 0.3, rand(-6, 6), rand(-26, -10), 0.45, 2.6, '#86EFAC', { g: -30 });
        }
      }
      if (e.burnT > 0) {
        e.burnT -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick = 0.42;
          damageEnemy(e, Math.max(1, e.burnDps * 0.42), false, '#FB923C', true, 'fire');
          addParticle(e.x + rand(-e.r * 0.5, e.r * 0.5), e.y - e.r * 0.4, rand(-8, 8), rand(-36, -16), 0.4, rand(2.4, 3.6), Math.random() < 0.5 ? '#FB923C' : '#FDE047', { g: -40 });
          if (e.dead) { S.enemies.splice(i, 1); continue; }
        }
        if (Math.random() < dt * 9) {
          addParticle(e.x + rand(-e.r * 0.6, e.r * 0.6), e.y - e.r * 0.2, rand(-6, 6), rand(-40, -18), 0.35, rand(1.8, 3), Math.random() < 0.5 ? '#FB923C' : '#FDE047', { g: -30 });
        }
      }
      const spd = e.speed * (e.slowT > 0 ? (1 - e.slowF) : 1);
      e.dist += spd * dt;
      if (e.dist >= pathLen) {
        S.enemies.splice(i, 1);
        enemyReachBase(e);
        if (S.phase === 'gameover') return;
        continue;
      }
      const p = posAt(e.dist);
      e.x = p.x + e.ox;
      e.y = p.y + e.oy;
      if (e.kind === 'dust' && Math.random() < dt * 7) {
        addParticle(e.x, e.y + 4, rand(-10, 10), rand(-6, 2), 0.4, rand(2, 3.2), '#E6C998', { g: 4 });
      }
      if (KIND[e.kind].boss && Math.random() < dt * 5) {
        addParticle(e.x + rand(-14, 14), e.y + 18, rand(-12, 12), rand(-14, -4), 0.5, rand(2, 4), '#C9A46B', { g: 20 });
      }
    }

    updateTowers(dt);
    if (S.coop && S.ai) updateAiTowers(dt);
    updateProjectiles(dt);

    // 시체 정리
    let anyDead = false;
    for (const e of S.enemies) if (e.dead) { anyDead = true; break; }
    if (anyDead) S.enemies = S.enemies.filter(function (e) { return !e.dead; });

    // 웨이브 클리어 판정
    if (S.phase === 'playing' && S.spawnQueue.length === 0 && S.enemies.length === 0) {
      waveClear();
    }
  }
  /* ───────────────────────── 16. 렌더링 ───────────────────────── */
  let DECOR_H = -1;
  let DECOR = { clouds: [], stars: [] };
  function ensureDecor() {
    if (DECOR_H === H) return;
    DECOR_H = H;
    const rng = mulberry32(20261227);
    const clouds = [], stars = [];
    for (let i = 0; i < 9; i++) clouds.push({ x: 15 + rng() * 360, y: 20 + rng() * (H - 40), s: 0.7 + rng() * 0.9, a: 0.3 + rng() * 0.25 });
    for (let i = 0; i < 44; i++) stars.push({ x: rng() * W, y: 8 + rng() * (H - 16), r: 0.8 + rng() * 1.5, a: 0.3 + rng() * 0.4 });
    DECOR = { clouds, stars };
  }

  function rrect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  const EL_COLORS = ['#EF4444', '#2563EB', '#16A34A', '#EAB308', '#7C3AED'];
  function drawElementStrip(c, y, h) {
    c.save();
    for (let i = 0, x = 0; x < W; i++, x += 13) {
      c.fillStyle = EL_COLORS[i % 5];
      c.fillRect(x, y, Math.min(13, W - x) + 0.5, h);
    }
    c.restore();
  }
  function drawCloud(c, x, y, s, a) {
    c.save(); c.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
    c.beginPath();
    c.arc(x, y, 15 * s, 0, 7);
    c.arc(x + 14 * s, y + 2 * s, 11 * s, 0, 7);
    c.arc(x - 14 * s, y + 3 * s, 10 * s, 0, 7);
    c.arc(x + 2 * s, y + 6 * s, 12 * s, 0, 7);
    c.fill(); c.restore();
  }

  /* 배경(하늘·구름·요소 스트립·트랙·보드 구덩이)은 레이아웃이 바뀔 때만 다시 그려 비트맵으로 캐시하고
     매 프레임은 한 번의 drawImage + 반짝이는 별·흐르는 점선만 그린다 (모바일 60fps 유지) */
  let BG_CACHE = null, BG_KEY = '';
  function getBgCanvas() {
    const key = [CUR_MAP, W, H, DPR, TILE, BOARD_Y, BOTTOM_Y, BASE.x, PATH[1].y, pathLen.toFixed(1)].join('|');
    if (BG_CACHE && BG_KEY === key) return BG_CACHE;
    ensureDecor();
    const cv = document.createElement('canvas');
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    const c = cv.getContext('2d');
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    // 하늘
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#7FD0FF'); g.addColorStop(0.45, '#B4E4FF'); g.addColorStop(1, '#E8F8FF');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const rg = c.createRadialGradient(320, 70, 10, 320, 70, 280);
    rg.addColorStop(0, 'rgba(255,250,205,.6)'); rg.addColorStop(1, 'rgba(255,250,205,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);
    for (const cl of DECOR.clouds) drawCloud(c, cl.x, cl.y, cl.s, cl.a);
    // 요소 스트립 (위·아래)
    for (let i = 0, x = 0; x < W; i++, x += 13) {
      c.fillStyle = EL_COLORS[i % 5];
      c.fillRect(x, 0, Math.min(13, W - x) + 0.5, STRIP_H);
      c.fillRect(x, H - STRIP_H, Math.min(13, W - x) + 0.5, STRIP_H);
    }
    // 트랙 (테두리 + 노면 + 출입구 라벨)
    c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
    const trace = function () { c.beginPath(); c.moveTo(PATH[0].x, PATH[0].y); for (let i = 1; i < PATH.length; i++) c.lineTo(PATH[i].x, PATH[i].y); };
    trace(); c.strokeStyle = '#E39A2B'; c.lineWidth = CUR_TRACK_HALF * 2; c.stroke();
    trace(); c.strokeStyle = '#FFE9AE'; c.lineWidth = CUR_TRACK_HALF * 2 - 9; c.stroke();
    c.restore();
    c.save();
    c.font = '400 12px Jua, Pretendard, sans-serif';
    c.textBaseline = 'middle'; c.lineJoin = 'round';
    const exLblX = ENTRY_SIDE === 'right' ? W - 50 : 50;
    c.textAlign = ENTRY_SIDE === 'right' ? 'right' : 'left';
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.85)';
    c.strokeText('출입구', exLblX, Math.max(30, PATH[1].y + 1));
    c.fillStyle = '#7C2D12'; c.fillText('출입구', exLblX, Math.max(30, PATH[1].y + 1));
    c.restore();
    // 보드 구덩이 (밴드별 · 그림자 포함 — 정적)
    for (const br of BOARD_RECTS) {
      const rad = CUR_MAP === 'classic' ? 24 : 18;
      c.save();
      c.shadowColor = 'rgba(30,64,175,.28)'; c.shadowBlur = 16; c.shadowOffsetY = 4;
      rrect(c, br.x, br.y, br.w, br.h, rad);
      c.fillStyle = 'rgba(255,255,255,.94)'; c.fill();
      c.restore();
      c.save();
      rrect(c, br.x, br.y, br.w, br.h, rad);
      c.strokeStyle = '#60A5FA'; c.lineWidth = 3; c.stroke();
      c.restore();
    }
    BG_CACHE = cv; BG_KEY = key;
    return cv;
  }

  function drawBackgroundFast(t) {
    ctx.drawImage(getBgCanvas(), 0, 0, W, H);
    // 반짝이는 별 (가벼운 점)
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    for (const st of DECOR.stars) {
      const tw = 0.55 + 0.45 * Math.sin(t * 2 + st.x);
      ctx.globalAlpha = st.a * tw * 0.8;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 7); ctx.fill();
    }
    ctx.restore();
    // 흐르는 트랙 점선
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(PATH[0].x, PATH[0].y);
    for (let i = 1; i < PATH.length; i++) ctx.lineTo(PATH[i].x, PATH[i].y);
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3;
    ctx.setLineDash([10, 14]); ctx.lineDashOffset = -((t * 22) % 24); ctx.stroke();
    ctx.restore();
    // 출입구 화살표 (움직임 · 맵마다 좌/우)
    const axc = ENTRY_SIDE === 'right' ? W - 22 : 22;
    const ay = 10 + ((t * 26) % Math.max(6, PATH[1].y - 16));
    ctx.save();
    ctx.fillStyle = 'rgba(146,64,14,.92)';
    ctx.beginPath(); ctx.moveTo(axc - 7, ay - 5); ctx.lineTo(axc + 7, ay - 5); ctx.lineTo(axc, ay + 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawBackground(t) {
    ensureDecor();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#7FD0FF'); g.addColorStop(0.45, '#B4E4FF'); g.addColorStop(1, '#E8F8FF');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(320, 70, 10, 320, 70, 280);
    rg.addColorStop(0, 'rgba(255,250,205,.6)'); rg.addColorStop(1, 'rgba(255,250,205,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    for (const cl of DECOR.clouds) drawCloud(ctx, cl.x, cl.y, cl.s, cl.a);
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    for (const st of DECOR.stars) {
      const tw = 0.55 + 0.45 * Math.sin(t * 2 + st.x);
      ctx.globalAlpha = st.a * tw;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 7); ctx.fill();
    }
    ctx.restore();
    drawElementStrip(ctx, 0, STRIP_H);
    drawElementStrip(ctx, H - STRIP_H, STRIP_H);
  }

  function drawPath(t) {
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const trace = function () {
      ctx.beginPath();
      ctx.moveTo(PATH[0].x, PATH[0].y);
      for (let i = 1; i < PATH.length; i++) ctx.lineTo(PATH[i].x, PATH[i].y);
    };
    trace(); ctx.strokeStyle = '#E39A2B'; ctx.lineWidth = CUR_TRACK_HALF * 2; ctx.stroke();
    trace(); ctx.strokeStyle = '#FFE9AE'; ctx.lineWidth = CUR_TRACK_HALF * 2 - 9; ctx.stroke();
    trace(); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3;
    ctx.setLineDash([10, 14]); ctx.lineDashOffset = -((t * 22) % 24); ctx.stroke();
    ctx.restore();
    // 출입구 화살표 + 라벨
    const axc = ENTRY_SIDE === 'right' ? W - 22 : 22;
    const ay = 10 + ((t * 26) % Math.max(6, PATH[1].y - 16));
    ctx.save();
    ctx.fillStyle = 'rgba(146,64,14,.92)';
    ctx.beginPath(); ctx.moveTo(axc - 7, ay - 5); ctx.lineTo(axc + 7, ay - 5); ctx.lineTo(axc, ay + 7); ctx.closePath(); ctx.fill();
    ctx.font = '400 12px Jua, Pretendard, sans-serif';
    ctx.textAlign = ENTRY_SIDE === 'right' ? 'right' : 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)';
    const lx = ENTRY_SIDE === 'right' ? W - 50 : 50;
    ctx.strokeText('출입구', lx, Math.max(30, PATH[1].y + 1));
    ctx.fillStyle = '#7C2D12'; ctx.fillText('출입구', lx, Math.max(30, PATH[1].y + 1));
    ctx.restore();
  }

  function drawBoardPit(t) {
    // 보드 구덩이는 배경 캐시에 포함 — 여기서는 빛 가호 활성 표시만
    if (S.auraT > 0) {
      const p = 0.6 + 0.4 * Math.sin(t * 8);
      ctx.save();
      for (const br of BOARD_RECTS) {
        rrect(ctx, br.x - 4, br.y - 4, br.w + 8, br.h + 8, 22);
        ctx.strokeStyle = 'rgba(253,224,71,' + p.toFixed(2) + ')';
        ctx.lineWidth = 4.5;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawBase(t) {
    const hit = S.baseHitT;
    const bx = BASE.x, by = BASE.y;
    ctx.save();
    // 그림자
    ctx.fillStyle = 'rgba(30,41,90,.18)';
    ctx.beginPath(); ctx.ellipse(bx, by + 31, 46, 8, 0, 0, 7); ctx.fill();
    // 성벽 몸체
    const g = ctx.createLinearGradient(0, by - 24, 0, by + 30);
    g.addColorStop(0, hit > 0 ? '#FB7185' : '#818CF8');
    g.addColorStop(1, hit > 0 ? '#BE123C' : '#4338CA');
    rrect(ctx, bx - 40, by - 24, 80, 54, 11);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#312E81'; ctx.lineWidth = 2.5; ctx.stroke();
    // 문
    ctx.beginPath();
    ctx.moveTo(bx - 11, by + 30); ctx.lineTo(bx - 11, by + 8);
    ctx.quadraticCurveTo(bx, by - 4, bx + 11, by + 8);
    ctx.lineTo(bx + 11, by + 30); ctx.closePath();
    ctx.fillStyle = '#312E81'; ctx.fill();
    // 창문
    ctx.fillStyle = '#FEF08A'; ctx.strokeStyle = '#312E81'; ctx.lineWidth = 1.5;
    rrect(ctx, bx - 34, by - 14, 12, 12, 3); ctx.fill(); ctx.stroke();
    rrect(ctx, bx + 22, by - 14, 12, 12, 3); ctx.fill(); ctx.stroke();
    // 지붕
    ctx.beginPath();
    ctx.moveTo(bx - 46, by - 24); ctx.lineTo(bx + 46, by - 24); ctx.lineTo(bx + 1, by - 38); ctx.closePath();
    const rg = ctx.createLinearGradient(0, by - 38, 0, by - 24);
    rg.addColorStop(0, '#FFE066'); rg.addColorStop(1, '#F59E0B');
    ctx.fillStyle = rg; ctx.fill();
    ctx.strokeStyle = '#92400E'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
    // 간판
    rrect(ctx, bx - 25, by + 16, 50, 13, 6); ctx.fillStyle = 'rgba(17,24,60,.74)'; ctx.fill();
    ctx.fillStyle = '#FFF7D6'; ctx.font = '400 10px Jua, Pretendard, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('수정 기지', bx, by + 23);
    // 깃발
    ctx.strokeStyle = '#312E81'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(bx + 1, by - 38); ctx.lineTo(bx + 1, by - 45); ctx.stroke();
    const wv = Math.sin(t * 5) * 2.2;
    ctx.fillStyle = '#EF4444';
    ctx.beginPath(); ctx.moveTo(bx + 1, by - 45); ctx.lineTo(bx + 17 + wv, by - 40.5); ctx.lineTo(bx + 1, by - 36); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ── 작은 도형 헬퍼 ── */
  function drawSparkle(c, x, y, r, rot, color) {
    c.save(); c.translate(x, y); c.rotate(rot || 0);
    c.fillStyle = color || '#FFF7CC';
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 === 0 ? r : r * 0.3;
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath(); c.fill();
    c.restore();
  }
  function drawStar5(c, cx, cy, r, color) {
    c.save(); c.fillStyle = color; c.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r : r * 0.45;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath(); c.fill(); c.restore();
  }
  function drawCrown(c, cx, cy, w, h, fill, stroke, lw) {
    c.save();
    c.beginPath();
    c.moveTo(cx - w / 2, cy + h / 2);
    c.lineTo(cx - w / 2, cy - h / 2);
    c.lineTo(cx - w / 4, cy + h * 0.05);
    c.lineTo(cx, cy - h / 2 - 1);
    c.lineTo(cx + w / 4, cy + h * 0.05);
    c.lineTo(cx + w / 2, cy - h / 2);
    c.lineTo(cx + w / 2, cy + h / 2);
    c.closePath();
    c.fillStyle = fill; c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1.4; c.lineJoin = 'round'; c.stroke(); }
    c.restore();
  }
  function drawGoldCrown(c, x, y, w, h, fill, stroke, t, ph) {
    c.save();
    c.translate(x, y + Math.sin(t * 3 + ph) * 0.5);
    const hw = w / 2, hh = h / 2;
    c.beginPath();
    c.moveTo(-hw, hh);
    c.lineTo(-hw, -hh * 0.55);
    c.lineTo(-hw * 0.5, 0);
    c.lineTo(0, -hh);
    c.lineTo(hw * 0.5, 0);
    c.lineTo(hw, -hh * 0.55);
    c.lineTo(hw, hh);
    c.closePath();
    const g = c.createLinearGradient(0, -hh, 0, hh);
    g.addColorStop(0, '#FFF3B0'); g.addColorStop(0.5, fill || '#FFD43B'); g.addColorStop(1, '#F59E0B');
    c.fillStyle = g; c.fill();
    c.strokeStyle = stroke || '#92400E'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = '#EF4444'; c.beginPath(); c.arc(0, hh * 0.3, 1.9, 0, 7); c.fill();
    c.fillStyle = '#60A5FA'; c.beginPath(); c.arc(-hw * 0.55, hh * 0.3, 1.3, 0, 7); c.fill();
    c.beginPath(); c.arc(hw * 0.55, hh * 0.3, 1.3, 0, 7); c.fill();
    c.restore();
  }
  function drawHeartShape(c, x, y, r, color) {
    c.save(); c.fillStyle = color;
    c.beginPath();
    c.moveTo(x, y + r * 0.5);
    c.bezierCurveTo(x - r * 1.2, y - r * 0.4, x - r * 0.4, y - r * 1.1, x, y - r * 0.42);
    c.bezierCurveTo(x + r * 0.4, y - r * 1.1, x + r * 1.2, y - r * 0.4, x, y + r * 0.5);
    c.closePath(); c.fill(); c.restore();
  }
  function drawLeafShape(c, x, y, len, wid, dark, mid, hi, rot) {
    c.save(); c.translate(x, y); c.rotate(rot || 0);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(wid, -len * 0.45, 0, -len);
    c.quadraticCurveTo(-wid, -len * 0.45, 0, 0);
    c.closePath();
    const g = c.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0, mid); g.addColorStop(1, hi);
    c.fillStyle = g; c.fill();
    c.strokeStyle = dark; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
    c.strokeStyle = 'rgba(20,83,45,.45)'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(0, -2); c.lineTo(0, -len + 4); c.stroke();
    c.restore();
  }
  function drawLeafDot(x, y, s, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = '#4ADE80'; ctx.strokeStyle = '#14532D'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s, -s * 0.4, 0, -s * 2); ctx.quadraticCurveTo(-s, -s * 0.4, 0, 0); ctx.closePath();
    ctx.fill(); ctx.stroke(); ctx.restore();
  }
  function drawSnowflake(x, y, r, color) {
    ctx.save(); ctx.translate(x, y); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      ctx.beginPath(); ctx.moveTo(-Math.cos(a) * r, -Math.sin(a) * r); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
    }
    ctx.restore();
  }
  function drawCrescent(c, x, y, r, off, fill, stroke, lw) {
    c.save(); c.translate(x, y);
    c.beginPath();
    c.arc(0, 0, r, 0.28 * Math.PI, 1.72 * Math.PI, false);
    c.arc(off, 0, r * 0.82, 1.62 * Math.PI, 0.38 * Math.PI, true);
    c.closePath();
    c.fillStyle = fill; c.strokeStyle = stroke; c.lineWidth = lw || 1.4; c.lineJoin = 'round'; c.fill(); c.stroke();
    c.restore();
  }
  function drawSunHalo(c, t, ph, y) {
    c.save(); c.translate(0, y);
    c.rotate(Math.sin(t * 2 + ph) * 0.05);
    c.strokeStyle = '#F59E0B'; c.lineWidth = 2.2; c.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI + (i + 0.5) * Math.PI / 7;
      const wob = Math.sin(t * 5 + i) * 1.2;
      c.beginPath(); c.moveTo(Math.cos(a) * 13, Math.sin(a) * 6.5); c.lineTo(Math.cos(a) * (18 + wob), Math.sin(a) * 10.5); c.stroke();
    }
    c.fillStyle = '#FDE047'; c.strokeStyle = '#B45309'; c.lineWidth = 1.8; c.lineJoin = 'round';
    c.beginPath(); c.ellipse(0, 0, 12, 5.4, 0, Math.PI, 0); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#FFFBEB'; c.beginPath(); c.ellipse(-3, -1.6, 3.4, 1.4, -0.2, 0, 7); c.fill();
    c.restore();
  }

  /* ── 원소 슬라임 그리기 (등급 0·1·2) : 등급이 오를수록 뿔·크레스트·장식이 붙는다 ── */
  function slimeGrad(c, hi, col, dark) {
    const g = c.createLinearGradient(0, -26, 0, 26);
    g.addColorStop(0, hi);
    g.addColorStop(0.42, col);
    g.addColorStop(1, dark);
    return g;
  }
  function slimeRoundPath(c, top) {
    const ty = top === undefined ? -22 : top;
    c.beginPath();
    c.moveTo(-24, 12);
    c.bezierCurveTo(-26, -8, -13, ty, 0, ty);
    c.bezierCurveTo(13, ty, 26, -8, 24, 12);
    c.bezierCurveTo(23, 21, 12, 26, 0, 26);
    c.bezierCurveTo(-12, 26, -23, 21, -24, 12);
    c.closePath();
  }
  function drawFlameTongue(c, x, baseY, h, w, t, ph, off, rot) {
    c.save();
    c.translate(x, baseY); c.rotate(rot || 0);
    const sway = Math.sin(t * 6 + ph + (off || 0)) * (h * 0.16);
    c.beginPath();
    c.moveTo(-w, 0);
    c.bezierCurveTo(-w * 1.25, -h * 0.45, -w * 0.35 + sway, -h * 0.68, sway * 1.3, -h);
    c.bezierCurveTo(w * 0.45 + sway, -h * 0.62, w * 1.25, -h * 0.42, w, 0);
    c.closePath();
    const g = c.createLinearGradient(0, 0, 0, -h);
    g.addColorStop(0, '#EF4444'); g.addColorStop(0.55, '#F97316'); g.addColorStop(1, '#FDE047');
    c.fillStyle = g; c.fill();
    c.strokeStyle = '#7F1D1D'; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
    c.restore();
  }

  function drawFireSlime(c, grade, t, ph) {
    const gh = grade >= 2 ? 1.24 : (grade >= 1 ? 1.1 : 1);
    if (grade >= 2) {
      drawFlameTongue(c, -17, -6, 14, 5.2, t, ph, 1.1, -0.72);
      drawFlameTongue(c, 17, -6, 14, 5.2, t, ph, 1.1, 0.72);
    }
    drawFlameTongue(c, -11, -13, 14 * gh, 7.5, t, ph, 1.4, -0.26);
    drawFlameTongue(c, 11, -13, 14 * gh, 7.5, t, ph, 2.6, 0.26);
    drawFlameTongue(c, 0, -14, 18 * gh, 8.5, t, ph, 0, 0);
    if (grade >= 1) {
      drawFlameTongue(c, -19, 0, 9, 4.2, t, ph, 3.2, -0.95);
      drawFlameTongue(c, 19, 0, 9, 4.2, t, ph, 3.2, 0.95);
    }
    slimeRoundPath(c, -18);
    c.fillStyle = slimeGrad(c, '#FCA5A5', '#EF4444', '#B91C1C'); c.fill();
    c.strokeStyle = '#7F1D1D'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.45)';
    c.beginPath(); c.ellipse(-11, -8, 6.5, 3.2, -0.55, 0, 7); c.fill();
    // fierce smiling eyes
    c.fillStyle = '#FFFFFF';
    c.beginPath(); c.ellipse(-9.5, 1.5, 4.6, 4.2, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(9.5, 1.5, 4.6, 4.2, 0, 0, 7); c.fill();
    c.fillStyle = '#3B0A0A';
    c.beginPath(); c.arc(-8.6, 2.6, 2.5, 0, 7); c.fill();
    c.beginPath(); c.arc(8.6, 2.6, 2.5, 0, 7); c.fill();
    c.strokeStyle = '#3B0A0A'; c.lineWidth = 2.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-15.5, -4.6); c.lineTo(-5.2, -0.8); c.stroke();
    c.beginPath(); c.moveTo(15.5, -4.6); c.lineTo(5.2, -0.8); c.stroke();
    c.lineWidth = 2.4;
    c.beginPath(); c.moveTo(-6.5, 9); c.quadraticCurveTo(0, 15.5, 6.5, 9); c.stroke();
    c.fillStyle = '#FFFFFF';
    c.beginPath(); c.moveTo(2.2, 11.6); c.lineTo(5.4, 10.2); c.lineTo(4.6, 13.8); c.closePath(); c.fill();
    if (grade >= 2) {
      // 에픽: 화염 목걸이 (mini flame collar)
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * 0.16 + i * (Math.PI * 0.68 / 6);
        const fx = Math.cos(a) * 20.5 + Math.cos(a) * 2;
        const fy = 20 + Math.sin(a) * 5.5;
        const h = 7 + (i % 2) * 2.6 + Math.sin(t * 6 + i) * 1.2;
        drawFlameTongue(c, fx, fy, h, 4.2, t, ph, i * 0.6, (fx / 20) * 0.35);
      }
    }
  }

  function drawWaterCrest(c, t, ph, big) {
    c.save(); c.translate(0, -20);
    c.rotate(Math.sin(t * 4 + ph) * 0.06);
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1);
      c.beginPath();
      c.moveTo(4, 0); c.quadraticCurveTo(13, -3, 19, -13); c.quadraticCurveTo(9, -9, 3, -5); c.closePath();
      c.fillStyle = '#60A5FA'; c.strokeStyle = '#1E3A8A'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.fill(); c.stroke();
      c.restore();
    }
    if (big) {
      c.beginPath();
      c.moveTo(-9, 0); c.lineTo(-11, -13); c.lineTo(-4, -7); c.lineTo(0, -17); c.lineTo(4, -7); c.lineTo(11, -13); c.lineTo(9, 0);
      c.closePath();
      c.fillStyle = '#93C5FD'; c.strokeStyle = '#1E3A8A'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.fill(); c.stroke();
      c.fillStyle = '#FDE047'; c.beginPath(); c.arc(0, -4, 2.2, 0, 7); c.fill();
    }
    c.restore();
  }
  function drawWaterSlime(c, grade, t, ph) {
    if (grade >= 1) drawWaterCrest(c, t, ph, grade >= 2);
    const tip = grade >= 1 ? -32 : -30;
    c.beginPath();
    c.moveTo(0, tip);
    c.bezierCurveTo(5, -20, 24, -9, 23, 10);
    c.bezierCurveTo(22, 21, 11, 26, 0, 26);
    c.bezierCurveTo(-11, 26, -22, 21, -23, 10);
    c.bezierCurveTo(-24, -9, -5, -20, 0, tip);
    c.closePath();
    c.fillStyle = slimeGrad(c, '#93C5FD', '#2563EB', '#1D4ED8'); c.fill();
    c.strokeStyle = '#1E3A8A'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)';
    c.beginPath(); c.ellipse(-11, -10, 6.5, 3.4, -0.65, 0, 7); c.fill();
    c.beginPath(); c.ellipse(1, -20, 2.2, 3.2, 0.1, 0, 7); c.fill();
    // glossy bubble eyes
    for (const sx of [-9.5, 9.5]) {
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(sx, 1, 6.2, 0, 7); c.fill();
      c.strokeStyle = 'rgba(30,58,138,.55)'; c.lineWidth = 1.4; c.stroke();
      c.fillStyle = '#1D4ED8';
      c.beginPath(); c.arc(sx, 1.6, 3.5, 0, 7); c.fill();
      c.fillStyle = '#0B2A6B';
      c.beginPath(); c.arc(sx, 2, 1.9, 0, 7); c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(sx - 1.8, -0.6, 1.4, 0, 7); c.fill();
      c.beginPath(); c.arc(sx + 1.4, 2.8, 0.7, 0, 7); c.fill();
    }
    c.strokeStyle = '#0B2A6B'; c.lineWidth = 2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-4, 10); c.quadraticCurveTo(0, 13.5, 4, 10); c.stroke();
    // rising bubbles
    const bub = [[17, -18, 2.2], [22, -9, 1.6], [-19, -16, 1.8]];
    c.fillStyle = 'rgba(219,234,254,.85)';
    c.strokeStyle = 'rgba(30,58,138,.5)'; c.lineWidth = 1;
    for (let i = 0; i < bub.length; i++) {
      const b = bub[i];
      const yy = b[1] - ((t * 6 + i * 5) % 10) * 0.35;
      c.beginPath(); c.arc(b[0], yy, b[2], 0, 7); c.fill(); c.stroke();
    }
    if (grade >= 2) {
      // 에픽: 몸을 두른 물결 고리
      c.strokeStyle = 'rgba(191,219,254,.9)'; c.lineWidth = 2;
      c.beginPath(); c.ellipse(0, 22, 24, 5, 0, 0, 7); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.4;
      c.beginPath(); c.ellipse(0, 22, 18, 3.6, 0, 0, 7); c.stroke();
    }
  }

  function drawGrassSlime(c, grade, t, ph) {
    // 에픽: 잎 망토 (leaf cape) 뒤로 펼쳐진다
    if (grade >= 2) {
      for (let k = 0; k < 4; k++) {
        const sgn = k < 2 ? -1 : 1;
        const idx = k % 2;
        c.save(); c.scale(sgn, 1); c.translate(5 + idx * 6, 2);
        c.rotate(1.25 + idx * 0.4 + Math.sin(t * 3 + ph + k) * 0.05);
        drawLeafShape(c, 0, 0, 27 - idx * 5, 8, '#14532D', '#15803D', '#22C55E');
        c.restore();
      }
    }
    const big = grade >= 2 ? 1.14 : (grade >= 1 ? 1.06 : 1);
    drawLeafShape(c, -4, -18, 20 * big, 8.5, '#14532D', '#16A34A', '#86EFAC', -0.62 + Math.sin(t * 3 + ph) * 0.05);
    drawLeafShape(c, 4, -18, 20 * big, 8.5, '#14532D', '#16A34A', '#86EFAC', 0.62 + Math.sin(t * 3 + ph + 0.6) * 0.05);
    if (grade >= 1) {
      drawLeafShape(c, -15, -10, 14, 6, '#14532D', '#16A34A', '#4ADE80', -1.05);
      drawLeafShape(c, 15, -10, 14, 6, '#14532D', '#16A34A', '#4ADE80', 1.05);
    }
    slimeRoundPath(c, -22);
    c.fillStyle = slimeGrad(c, '#86EFAC', '#16A34A', '#15803D'); c.fill();
    c.strokeStyle = '#14532D'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.5)';
    c.beginPath(); c.ellipse(-11, -11, 7.5, 3.6, -0.55, 0, 7); c.fill();
    c.fillStyle = 'rgba(253,164,175,.6)';
    c.beginPath(); c.ellipse(-15.5, 5, 4, 2.6, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(15.5, 5, 4, 2.6, 0, 0, 7); c.fill();
    c.fillStyle = '#0F2A14';
    c.beginPath(); c.arc(-9, -2, 4.3, 0, 7); c.fill();
    c.beginPath(); c.arc(9, -2, 4.3, 0, 7); c.fill();
    c.fillStyle = '#FFFFFF';
    c.beginPath(); c.arc(-10.4, -3.6, 1.7, 0, 7); c.fill();
    c.beginPath(); c.arc(7.6, -3.6, 1.7, 0, 7); c.fill();
    c.fillStyle = '#14532D';
    c.beginPath(); c.moveTo(-5.5, 6); c.quadraticCurveTo(0, 14, 5.5, 6); c.closePath(); c.fill();
    c.fillStyle = '#FB7185';
    c.beginPath(); c.moveTo(-3, 9.4); c.quadraticCurveTo(0, 12.6, 3, 9.4); c.closePath(); c.fill();
    if (grade >= 2) {
      // 에픽: 이마의 금빛 잎 브로치
      c.fillStyle = '#FDE047'; c.strokeStyle = '#92400E'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(0, -9); c.lineTo(3.6, -5); c.lineTo(0, -1); c.lineTo(-3.6, -5); c.closePath(); c.fill(); c.stroke();
    }
  }

  function drawBoltEar(c, sign, t, ph, sc) {
    c.save();
    const k = sc || 1;
    c.scale(sign * k, k);
    const jit = Math.sin(t * 8 + ph + sign) * 0.8;
    c.beginPath();
    c.moveTo(14, -13);
    c.lineTo(28 + jit, -19);
    c.lineTo(23, -22);
    c.lineTo(26 + jit, -32);
    c.lineTo(9, -18);
    c.closePath();
    const g = c.createLinearGradient(10, -34, 22, -14);
    g.addColorStop(0, '#FEF08A'); g.addColorStop(1, '#F59E0B');
    c.fillStyle = g; c.fill();
    c.strokeStyle = '#854D0E'; c.lineWidth = 2.4; c.lineJoin = 'round'; c.stroke();
    c.restore();
  }
  function drawLightningSlime(c, grade, t, ph) {
    drawBoltEar(c, -1, t, ph, grade >= 1 ? 1.0 : 0.94);
    drawBoltEar(c, 1, t, ph, grade >= 1 ? 1.0 : 0.94);
    if (grade >= 1) {
      for (const sgn of [-1, 1]) {
        c.save(); c.scale(sgn, 1); c.translate(20, -4); c.rotate(0.9);
        c.beginPath(); c.moveTo(0, 3); c.lineTo(5, -2); c.lineTo(2, -10); c.lineTo(-3, -1); c.closePath();
        c.fillStyle = '#FDE047'; c.strokeStyle = '#854D0E'; c.lineWidth = 1.6; c.lineJoin = 'round'; c.fill(); c.stroke();
        c.restore();
      }
    }
    if (grade >= 2) {
      // 에픽: 번개 뿔 (lightning horns)
      for (const sgn of [-1, 1]) {
        c.save(); c.scale(sgn, 1);
        c.beginPath();
        c.moveTo(5, -16); c.lineTo(10, -23); c.lineTo(8, -27); c.lineTo(14, -35); c.lineTo(14, -26); c.lineTo(10, -14);
        c.closePath();
        c.fillStyle = '#FACC15'; c.strokeStyle = '#854D0E'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.fill(); c.stroke();
        c.restore();
      }
    }
    slimeRoundPath(c, -20);
    c.fillStyle = slimeGrad(c, '#FEF08A', '#EAB308', '#CA8A04'); c.fill();
    c.strokeStyle = '#854D0E'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)';
    c.beginPath(); c.ellipse(-11, -9, 6.5, 3.2, -0.55, 0, 7); c.fill();
    // sharp winking eyes
    c.fillStyle = '#FFFFFF';
    c.beginPath(); c.ellipse(-9, 1, 4.4, 4.4, 0, 0, 7); c.fill();
    c.fillStyle = '#422006';
    c.beginPath(); c.arc(-8.2, 2, 2.4, 0, 7); c.fill();
    c.strokeStyle = '#422006'; c.lineWidth = 2.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-15, -3.4); c.lineTo(-5.4, -0.6); c.stroke();
    c.beginPath(); c.moveTo(5.4, 1.5); c.quadraticCurveTo(9.4, -3.6, 13.4, 1.5); c.stroke();
    c.beginPath(); c.moveTo(-5.5, 9); c.quadraticCurveTo(1, 13.8, 7, 7.5); c.stroke();
    c.fillStyle = 'rgba(251,146,60,.45)';
    c.beginPath(); c.ellipse(-16, 6, 3.2, 2.2, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(16, 6, 3.2, 2.2, 0, 0, 7); c.fill();
    if (grade >= 2) {
      // 에픽: 이마 번개 표식
      c.strokeStyle = '#B45309'; c.lineWidth = 2; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(1.5, -8); c.lineTo(-1.5, -3.5); c.lineTo(1.5, -3.5); c.lineTo(-1.5, 1); c.stroke();
    }
  }

  function drawCrystalEar(c, sign, t, ph, sc, center) {
    c.save();
    const k = sc || 1;
    c.scale((sign || 1) * k, k);
    let pts;
    if (center) pts = [[-5, -15], [0, -30], [5, -15]];
    else pts = [[7, -16], [21, -32], [20, -11]];
    const tw = Math.sin(t * 4 + ph + sign) * (center ? 1 : 0.6);
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); c.lineTo(pts[1][0] + tw, pts[1][1]); c.lineTo(pts[2][0], pts[2][1]); c.closePath();
    const g = c.createLinearGradient(0, -33, 0, -10);
    g.addColorStop(0, '#EDE9FE'); g.addColorStop(0.5, '#C4B5FD'); g.addColorStop(1, '#7C3AED');
    c.fillStyle = g; c.fill(); c.strokeStyle = '#3B0F86'; c.lineWidth = 2.2; c.lineJoin = 'round'; c.stroke();
    c.restore();
  }
  function drawIceSlime(c, grade, t, ph) {
    drawCrystalEar(c, -1, t, ph, grade >= 1 ? 1.06 : 0.96, false);
    drawCrystalEar(c, 1, t, ph, grade >= 1 ? 1.06 : 0.96, false);
    drawCrystalEar(c, 0, t, ph, grade >= 2 ? 1.2 : 0.94, true);
    if (grade >= 1) {
      for (const sgn of [-1, 1]) {
        c.save(); c.scale(sgn, 1); c.translate(21, 2); c.rotate(0.55);
        c.beginPath(); c.moveTo(0, 4); c.lineTo(4.4, -2); c.lineTo(1.4, -9); c.lineTo(-3.4, -1); c.closePath();
        c.fillStyle = '#C4B5FD'; c.strokeStyle = '#3B0F86'; c.lineWidth = 1.6; c.lineJoin = 'round'; c.fill(); c.stroke();
        c.restore();
      }
    }
    c.beginPath();
    c.moveTo(-22, 10); c.lineTo(-24, -3); c.lineTo(-14, -15); c.lineTo(0, -19); c.lineTo(14, -15); c.lineTo(24, -3);
    c.lineTo(22, 10); c.lineTo(12, 24); c.lineTo(0, 27); c.lineTo(-12, 24); c.closePath();
    c.fillStyle = slimeGrad(c, '#C4B5FD', '#7C3AED', '#5B21B6'); c.fill();
    c.strokeStyle = '#3B0F86'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-14, -15); c.lineTo(-6, 2); c.lineTo(-12, 24); c.moveTo(14, -15); c.lineTo(6, 2); c.lineTo(12, 24); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.35)';
    c.beginPath(); c.moveTo(-14, -15); c.lineTo(0, -19); c.lineTo(-2, -4); c.closePath(); c.fill();
    // cool half-lidded eyes
    for (const ex of [-9.5, 9.5]) {
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(ex, 2, 4.4, 0, 7); c.fill();
      c.fillStyle = '#2E1065';
      c.beginPath(); c.arc(ex, 3, 2.4, 0, 7); c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(ex - 1.2, 1.6, 0.9, 0, 7); c.fill();
      c.fillStyle = '#7C3AED';
      c.beginPath(); c.rect(ex - 5.2, -2.6, 10.4, 3.4); c.fill();
      c.strokeStyle = '#3B0F86'; c.lineWidth = 1.8; c.lineCap = 'round';
      c.beginPath(); c.moveTo(ex - 5.2, 0.8); c.lineTo(ex + 5.2, 0.8); c.stroke();
    }
    c.strokeStyle = '#2E1065'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-4, 10.5); c.quadraticCurveTo(0, 13, 4, 10.5); c.stroke();
    if (grade >= 2) {
      // 에픽: 떠다니는 서리 결정 (floating frost crystals)
      for (let i = 0; i < 3; i++) {
        const a = t * 1.3 + i * (Math.PI * 2 / 3);
        const sx = Math.cos(a) * 27, sy = Math.sin(a) * 12 - 6;
        c.save(); c.translate(sx, sy); c.rotate(a + t);
        c.fillStyle = i % 2 ? '#E9D5FF' : '#C4B5FD'; c.strokeStyle = '#4C1D95'; c.lineWidth = 1.3;
        c.beginPath(); c.moveTo(0, -5.6); c.lineTo(3.4, 0); c.lineTo(0, 5.6); c.lineTo(-3.4, 0); c.closePath(); c.fill(); c.stroke();
        c.restore();
      }
    } else {
      drawSparkle(c, 17, -8, 2.8, t, '#F5F3FF');
    }
  }

  function drawLightSlime(c, grade, t, ph) {
    const feathers = grade >= 2 ? 3 : (grade >= 1 ? 2 : 1);
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1); c.translate(12, -2); c.rotate(Math.sin(t * 3 + ph + sgn) * 0.05);
      for (let k = 0; k < feathers; k++) {
        c.save(); c.rotate(0.22 + k * 0.42);
        const len = (grade >= 2 ? 24 : 19) - k * 4;
        c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(8, -len * 0.5, 2, -len); c.quadraticCurveTo(-3, -len * 0.45, -2, 0); c.closePath();
        c.fillStyle = k % 2 ? '#FDE68A' : '#FEF9C3'; c.strokeStyle = '#D97706'; c.lineWidth = 1.6; c.lineJoin = 'round'; c.fill(); c.stroke();
        c.restore();
      }
      c.restore();
    }
    slimeRoundPath(c, -22);
    c.fillStyle = slimeGrad(c, '#FFFFFF', '#FEF9C3', '#FACC15'); c.fill();
    c.strokeStyle = '#B45309'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.7)';
    c.beginPath(); c.ellipse(-11, -11, 6.5, 3.2, -0.55, 0, 7); c.fill();
    c.fillStyle = '#78350F';
    c.beginPath(); c.arc(-9, -1, 3.9, 0, 7); c.fill();
    c.beginPath(); c.arc(9, -1, 3.9, 0, 7); c.fill();
    c.fillStyle = '#FFFFFF';
    c.beginPath(); c.arc(-10.2, -2.4, 1.5, 0, 7); c.fill();
    c.beginPath(); c.arc(7.8, -2.4, 1.5, 0, 7); c.fill();
    c.fillStyle = 'rgba(251,146,60,.45)';
    c.beginPath(); c.ellipse(-16, 5, 3.6, 2.4, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(16, 5, 3.6, 2.4, 0, 0, 7); c.fill();
    c.strokeStyle = '#78350F'; c.lineWidth = 2.1; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-4.5, 7); c.quadraticCurveTo(0, 11.4, 4.5, 7); c.stroke();
    if (grade >= 2) {
      drawSunHalo(c, t, ph, -23);
    } else {
      c.strokeStyle = '#F59E0B'; c.lineWidth = 2.8;
      c.beginPath(); c.ellipse(0, -27, 12, 3.8, 0, 0, 7); c.stroke();
      c.strokeStyle = '#FEF08A'; c.lineWidth = 1.3;
      c.beginPath(); c.ellipse(0, -27, 12, 3.8, 0, 0, 7); c.stroke();
      if (grade >= 1) {
        c.strokeStyle = 'rgba(253,224,71,.8)'; c.lineWidth = 1.6;
        c.beginPath(); c.ellipse(0, -27, 15.5, 5.2, 0, 0, 7); c.stroke();
      }
    }
  }

  function drawDarkSlime(c, grade, t, ph) {
    const span = grade >= 2 ? 1.12 : (grade >= 1 ? 1.04 : 0.94);
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn * span, span); c.translate(12, -4); c.rotate(Math.sin(t * 3 + ph + sgn) * 0.06);
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(10, -15, 24, -13);
      c.quadraticCurveTo(17, -7, 19, -1);
      c.quadraticCurveTo(11, -4, 11, 2);
      c.quadraticCurveTo(5, 0, 0, 5);
      c.closePath();
      const g = c.createLinearGradient(0, 0, 22, -12); g.addColorStop(0, '#312E81'); g.addColorStop(1, '#1E1B4B');
      c.fillStyle = g; c.fill(); c.strokeStyle = '#C026D3'; c.lineWidth = 1.6; c.lineJoin = 'round'; c.stroke();
      c.restore();
    }
    slimeRoundPath(c, -21);
    c.fillStyle = slimeGrad(c, '#3B3370', '#1E1B4B', '#0B0920'); c.fill();
    c.strokeStyle = '#C026D3'; c.lineWidth = 2.2; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(240,171,252,.35)';
    c.beginPath(); c.ellipse(-11, -11, 6.5, 3.2, -0.55, 0, 7); c.fill();
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, 0, 0.5, ex, 0, 6.6);
      og.addColorStop(0, '#FDF4FF'); og.addColorStop(0.4, '#F0ABFC'); og.addColorStop(1, 'rgba(192,38,211,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, 0, 6.6, 0, 7); c.fill();
      c.fillStyle = '#E879F9'; c.beginPath(); c.ellipse(ex, 0, 3.4, 4.3, 0, 0, 7); c.fill();
      c.fillStyle = '#3B0764'; c.beginPath(); c.ellipse(ex, 0.6, 1.3, 2.6, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#F0ABFC'; c.lineWidth = 2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-5, 9); c.quadraticCurveTo(1, 13.5, 6.5, 7.5); c.stroke();
    if (grade >= 2) {
      // 에픽: 초승달 뿔 (crescent horns)
      for (const sgn of [-1, 1]) {
        c.save(); c.scale(sgn, 1); c.translate(8, -16); c.rotate(0.15 + Math.sin(t * 3 + ph + sgn) * 0.04);
        c.beginPath();
        c.moveTo(0, 4); c.quadraticCurveTo(8, -8, 5, -20); c.quadraticCurveTo(1, -10, -4, -3);
        c.closePath();
        const g = c.createLinearGradient(0, 4, 5, -20); g.addColorStop(0, '#86198F'); g.addColorStop(0.6, '#C026D3'); g.addColorStop(1, '#F0ABFC');
        c.fillStyle = g; c.fill(); c.strokeStyle = '#F0ABFC'; c.lineWidth = 1.4; c.lineJoin = 'round'; c.stroke();
        c.restore();
      }
      drawCrescent(c, 0, -25, 8, 3.2, '#F0ABFC', '#86198F', 1.4);
    } else {
      drawCrescent(c, 4, -25, 7.5, 3.0, '#F0ABFC', '#86198F', 1.4);
      if (grade >= 1) drawCrescent(c, -11, -20, 5.5, 2.4, '#C026D3', '#86198F', 1.2);
    }
  }

  /* ── 전설(4등급) = 각성한 정령왕 ── */
  function drawSpiritKing(c, typeKey, t, ph) {
    if (typeKey === 'fire') drawKingFire(c, t, ph);
    else if (typeKey === 'water') drawKingWater(c, t, ph);
    else if (typeKey === 'grass') drawKingGrass(c, t, ph);
    else if (typeKey === 'lightning') drawKingLightning(c, t, ph);
    else if (typeKey === 'ice') drawKingIce(c, t, ph);
    else if (typeKey === 'light') drawKingLight(c, t, ph);
    else drawKingDark(c, t, ph);
  }

  function drawKingFire(c, t, ph) {
    // blazing flame wings/cape
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1); c.translate(11, 0);
      c.rotate(Math.sin(t * 4 + ph + sgn) * 0.05);
      for (let k = 0; k < 3; k++) {
        const ang = -0.2 - k * 0.45;
        const len = 30 - k * 4;
        c.save(); c.rotate(ang);
        const sway = Math.sin(t * 6 + k + sgn) * 2;
        c.beginPath();
        c.moveTo(0, 2);
        c.bezierCurveTo(9, -4, 10, -len * 0.6, 5 + sway, -len);
        c.bezierCurveTo(1, -len * 0.5, -3, -8, -5, 0);
        c.closePath();
        const g = c.createLinearGradient(0, 0, 0, -len);
        g.addColorStop(0, '#B91C1C'); g.addColorStop(0.45, '#EF4444'); g.addColorStop(0.8, '#F97316'); g.addColorStop(1, '#FDE047');
        c.fillStyle = g; c.fill(); c.strokeStyle = '#7F1D1D'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.stroke();
        c.restore();
      }
      c.restore();
    }
    slimeRoundPath(c, -20);
    c.fillStyle = slimeGrad(c, '#FCA5A5', '#EF4444', '#991B1B'); c.fill();
    c.strokeStyle = '#7F1D1D'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    // molten cracks
    c.strokeStyle = '#FDE047'; c.lineWidth = 1.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-15, 10); c.lineTo(-11, 17); c.lineTo(-15, 23); c.stroke();
    c.beginPath(); c.moveTo(15, 10); c.lineTo(11, 17); c.lineTo(15, 23); c.stroke();
    // molten core eyes
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, 0, 0.5, ex, 0, 6.6);
      og.addColorStop(0, '#FFF7C2'); og.addColorStop(0.45, '#FDE047'); og.addColorStop(1, 'rgba(249,115,22,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, 0, 6.6, 0, 7); c.fill();
      c.fillStyle = '#FDE047'; c.beginPath(); c.ellipse(ex, 0, 3.4, 4.4, 0, 0, 7); c.fill();
      c.fillStyle = '#7F1D1D'; c.beginPath(); c.ellipse(ex, 0.6, 1.3, 2.6, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#450A0A'; c.lineWidth = 2.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-16, -5.6); c.lineTo(-4.5, -1.6); c.stroke();
    c.beginPath(); c.moveTo(16, -5.6); c.lineTo(4.5, -1.6); c.stroke();
    c.beginPath(); c.moveTo(-6.5, 9); c.quadraticCurveTo(0, 16, 6.5, 9); c.stroke();
    c.fillStyle = '#FFFFFF'; c.beginPath(); c.moveTo(1.8, 11.6); c.lineTo(5.2, 10.2); c.lineTo(4.4, 14); c.closePath(); c.fill();
    // golden flame crown
    drawGoldCrown(c, 0, -18, 24, 12, '#FFE066', '#92400E', t, ph);
    drawFlameTongue(c, -8, -25, 8, 3.4, t, ph, 0.4, -0.3);
    drawFlameTongue(c, 0, -29, 10, 4, t, ph, 0, 0);
    drawFlameTongue(c, 8, -25, 8, 3.4, t, ph, 1.0, 0.3);
  }

  function drawKingWater(c, t, ph) {
    // floating translucent water halo ring behind body
    c.save();
    c.strokeStyle = 'rgba(125,211,252,.55)'; c.lineWidth = 4;
    c.beginPath(); c.arc(0, -4, 27, 0, 7); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, -4, 29.4, 0, 7); c.stroke();
    for (let i = 0; i < 4; i++) {
      const a = t * 1.4 + i * Math.PI / 2;
      c.fillStyle = '#BAE6FD'; c.strokeStyle = '#1E3A8A'; c.lineWidth = 1.2;
      c.beginPath(); c.arc(Math.cos(a) * 27, -4 + Math.sin(a) * 27, 2.6, 0, 7); c.fill(); c.stroke();
    }
    c.restore();
    slimeRoundPath(c, -21);
    c.fillStyle = slimeGrad(c, '#BFDBFE', '#2563EB', '#1E40AF'); c.fill();
    c.strokeStyle = '#1E3A8A'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.5)';
    c.beginPath(); c.ellipse(-11, -11, 6.5, 3.2, -0.55, 0, 7); c.fill();
    c.strokeStyle = 'rgba(219,234,254,.8)'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(-16, 21); c.quadraticCurveTo(-8, 17, 0, 21); c.quadraticCurveTo(8, 25, 16, 21); c.stroke();
    // glowing aqua eyes
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, 0, 0.5, ex, 0, 6.8);
      og.addColorStop(0, '#F0FDFA'); og.addColorStop(0.45, '#67E8F9'); og.addColorStop(1, 'rgba(34,211,238,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, 0, 6.8, 0, 7); c.fill();
      c.fillStyle = '#22D3EE'; c.beginPath(); c.ellipse(ex, 0, 3.5, 4.4, 0, 0, 7); c.fill();
      c.fillStyle = '#0B2A6B'; c.beginPath(); c.ellipse(ex, 0.6, 1.4, 2.7, 0, 0, 7); c.fill();
      c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(ex - 1.2, -1.6, 1.1, 0, 7); c.fill();
    }
    c.strokeStyle = '#0B2A6B'; c.lineWidth = 2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-5, 10); c.quadraticCurveTo(0, 14, 5, 10); c.stroke();
    // trident-shaped crest crown
    c.save(); c.translate(0, -20);
    c.rotate(Math.sin(t * 4 + ph) * 0.05);
    c.strokeStyle = '#FBBF24'; c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(0, 2); c.lineTo(0, -15); c.stroke();
    c.beginPath(); c.moveTo(-10, -7); c.lineTo(-10, -14); c.stroke();
    c.beginPath(); c.moveTo(10, -7); c.lineTo(10, -14); c.stroke();
    c.beginPath(); c.moveTo(-10, -6); c.quadraticCurveTo(-10, 1, 0, 1); c.quadraticCurveTo(10, 1, 10, -6); c.stroke();
    c.fillStyle = '#FDE047'; c.strokeStyle = '#92400E'; c.lineWidth = 1.2;
    for (const px of [-10, 0, 10]) {
      c.beginPath(); c.moveTo(px, -20); c.lineTo(px + 3, -15); c.lineTo(px, -10); c.lineTo(px - 3, -15); c.closePath(); c.fill(); c.stroke();
    }
    c.restore();
  }

  function drawKingGrass(c, t, ph) {
    // glowing emerald leaf-wings
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1); c.translate(12, 3); c.rotate(Math.sin(t * 3 + ph + sgn) * 0.06);
      for (let k = 0; k < 2; k++) {
        c.save(); c.rotate(0.28 + k * 0.5);
        drawLeafShape(c, 0, 0, 24 - k * 5, 7.5, '#14532D', '#15803D', '#4ADE80');
        c.restore();
      }
      c.restore();
    }
    // glowing emerald spirit antlers
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1);
      c.strokeStyle = '#A7F3D0'; c.lineWidth = 3.2; c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(5, -18); c.quadraticCurveTo(12, -25, 10, -34); c.stroke();
      c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(9, -26); c.lineTo(16, -30); c.stroke();
      c.beginPath(); c.moveTo(10, -30); c.lineTo(6, -35); c.stroke();
      c.restore();
    }
    slimeRoundPath(c, -21);
    c.fillStyle = slimeGrad(c, '#86EFAC', '#16A34A', '#15803D'); c.fill();
    c.strokeStyle = '#14532D'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.5)';
    c.beginPath(); c.ellipse(-11, -11, 6.5, 3.2, -0.55, 0, 7); c.fill();
    // glowing lime eyes
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, 0, 0.5, ex, 0, 6.4);
      og.addColorStop(0, '#F7FEE7'); og.addColorStop(0.45, '#BEF264'); og.addColorStop(1, 'rgba(163,230,53,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, 0, 6.4, 0, 7); c.fill();
      c.fillStyle = '#BEF264'; c.beginPath(); c.ellipse(ex, 0, 3.4, 4.4, 0, 0, 7); c.fill();
      c.fillStyle = '#14532D'; c.beginPath(); c.ellipse(ex, 0.6, 1.3, 2.6, 0, 0, 7); c.fill();
    }
    c.fillStyle = '#14532D'; c.beginPath(); c.moveTo(-5.5, 7); c.quadraticCurveTo(0, 15, 5.5, 7); c.closePath(); c.fill();
    c.fillStyle = '#FB7185'; c.beginPath(); c.moveTo(-3, 10.6); c.quadraticCurveTo(0, 13.6, 3, 10.6); c.closePath(); c.fill();
    // golden sprout crown
    drawGoldCrown(c, 0, -19, 22, 11, '#FFE066', '#92400E', t, ph);
    drawLeafShape(c, 0, -24, 11, 5, '#14532D', '#16A34A', '#86EFAC', -0.15);
  }

  function drawKingLightning(c, t, ph) {
    // thunder-god halo drum ring with golden orbs
    c.save();
    c.strokeStyle = 'rgba(250,204,21,.9)'; c.lineWidth = 3.4;
    c.beginPath(); c.arc(0, -6, 27, 0, 7); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, -6, 29.2, 0, 7); c.stroke();
    for (let i = 0; i < 6; i++) {
      const a = t * 1.2 + i * Math.PI / 3;
      const ox = Math.cos(a) * 27, oy = -6 + Math.sin(a) * 27;
      const og = c.createRadialGradient(ox, oy, 0.5, ox, oy, 5.4);
      og.addColorStop(0, '#FFFBEB'); og.addColorStop(0.5, '#FBBF24'); og.addColorStop(1, 'rgba(251,191,36,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ox, oy, 5.4, 0, 7); c.fill();
      c.fillStyle = '#FDE047'; c.beginPath(); c.arc(ox, oy, 2.4, 0, 7); c.fill();
    }
    c.restore();
    // crackling lightning arcs
    c.save();
    c.strokeStyle = '#FEF08A'; c.lineWidth = 1.6; c.lineCap = 'round'; c.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const a = t * 2.4 + i * 2.1;
      const sx = Math.cos(a) * 28, sy = -6 + Math.sin(a) * 28;
      const j = Math.sin(t * 30 + i * 7) * 2.2;
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + Math.cos(a + 0.9) * 5 + j, sy + Math.sin(a + 0.9) * 5); c.lineTo(sx + Math.cos(a) * 5 + j, sy + Math.sin(a) * 5 - 2); c.stroke();
    }
    c.restore();
    drawBoltEar(c, -1, t, ph, 1.04);
    drawBoltEar(c, 1, t, ph, 1.04);
    slimeRoundPath(c, -20);
    c.fillStyle = slimeGrad(c, '#FEF08A', '#EAB308', '#B45309'); c.fill();
    c.strokeStyle = '#713F12'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)';
    c.beginPath(); c.ellipse(-11, -10, 6.5, 3.2, -0.55, 0, 7); c.fill();
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, 0, 0.5, ex, 0, 6.2);
      og.addColorStop(0, '#FFFFFF'); og.addColorStop(0.5, '#FDE047'); og.addColorStop(1, 'rgba(250,204,21,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, 0, 6.2, 0, 7); c.fill();
      c.fillStyle = '#F59E0B'; c.beginPath(); c.ellipse(ex, 0, 3.3, 4.4, 0, 0, 7); c.fill();
      c.fillStyle = '#422006'; c.beginPath(); c.ellipse(ex, 0.6, 1.3, 2.8, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#422006'; c.lineWidth = 2.6; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(-16, -5.4); c.lineTo(-4.5, -1.4); c.stroke();
    c.beginPath(); c.moveTo(16, -5.4); c.lineTo(4.5, -1.4); c.stroke();
    c.beginPath(); c.moveTo(-6, 9.5); c.lineTo(-2, 12.4); c.lineTo(2, 9.5); c.lineTo(6, 12.4); c.stroke();
    drawGoldCrown(c, 0, -19, 18, 10, '#FDE047', '#92400E', t, ph);
  }

  function drawKingIce(c, t, ph) {
    // sharp purple-crystal wings
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1); c.translate(10, 0); c.rotate(Math.sin(t * 3 + ph + sgn) * 0.05);
      for (let k = 0; k < 3; k++) {
        const ang = -0.1 - k * 0.5;
        const len = 30 - k * 5;
        c.save(); c.rotate(ang);
        c.beginPath(); c.moveTo(0, 3); c.lineTo(7, -len * 0.35); c.lineTo(3, -len); c.lineTo(-4, -len * 0.3); c.closePath();
        const g = c.createLinearGradient(0, 0, 0, -len); g.addColorStop(0, '#6D28D9'); g.addColorStop(0.55, '#A78BFA'); g.addColorStop(1, '#EDE9FE');
        c.fillStyle = g; c.fill(); c.strokeStyle = '#3B0F86'; c.lineWidth = 1.8; c.lineJoin = 'round'; c.stroke();
        c.restore();
      }
      c.restore();
    }
    // floating ice shards
    for (let i = 0; i < 3; i++) {
      const a = t * 1.3 + i * (Math.PI * 2 / 3);
      const sx = Math.cos(a) * 27, sy = Math.sin(a) * 12 - 8;
      c.save(); c.translate(sx, sy); c.rotate(a + t);
      c.fillStyle = '#E9D5FF'; c.strokeStyle = '#4C1D95'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(0, -6); c.lineTo(3.6, 0); c.lineTo(0, 6); c.lineTo(-3.6, 0); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
    c.beginPath();
    c.moveTo(-22, 10); c.lineTo(-24, -3); c.lineTo(-14, -15); c.lineTo(0, -19); c.lineTo(14, -15); c.lineTo(24, -3);
    c.lineTo(22, 10); c.lineTo(12, 24); c.lineTo(0, 27); c.lineTo(-12, 24); c.closePath();
    c.fillStyle = slimeGrad(c, '#C4B5FD', '#7C3AED', '#5B21B6'); c.fill();
    c.strokeStyle = '#3B0F86'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-14, -15); c.lineTo(-6, 2); c.lineTo(-12, 24); c.moveTo(14, -15); c.lineTo(6, 2); c.lineTo(12, 24); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.35)';
    c.beginPath(); c.moveTo(-14, -15); c.lineTo(0, -19); c.lineTo(-2, -4); c.closePath(); c.fill();
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, 0, 0.5, ex, 0, 6.2);
      og.addColorStop(0, '#FAF5FF'); og.addColorStop(0.5, '#D8B4FE'); og.addColorStop(1, 'rgba(216,180,254,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, 0, 6.2, 0, 7); c.fill();
      c.fillStyle = '#E9D5FF'; c.beginPath(); c.ellipse(ex, 0, 3.2, 4.2, 0, 0, 7); c.fill();
      c.fillStyle = '#2E1065'; c.beginPath(); c.ellipse(ex, 0.6, 1.3, 2.6, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#2E1065'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-4, 10.5); c.quadraticCurveTo(0, 13.4, 4, 10.5); c.stroke();
    // gleaming frost tiara
    c.save(); c.translate(0, -19);
    c.fillStyle = '#EDE9FE'; c.strokeStyle = '#4C1D95'; c.lineWidth = 1.6; c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(-11, 2); c.lineTo(-12, -8); c.lineTo(-5, -3); c.lineTo(0, -14); c.lineTo(5, -3); c.lineTo(12, -8); c.lineTo(11, 2);
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#C4B5FD'; c.beginPath(); c.moveTo(0, -11); c.lineTo(2.4, -6); c.lineTo(0, -1); c.lineTo(-2.4, -6); c.closePath(); c.fill();
    c.restore();
  }

  function drawKingLight(c, t, ph) {
    // angelic golden wings
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1); c.translate(11, -1); c.rotate(Math.sin(t * 3 + ph + sgn) * 0.05);
      for (let k = 0; k < 4; k++) {
        c.save(); c.rotate(0.1 + k * 0.4);
        const len = 31 - k * 4;
        c.beginPath(); c.moveTo(0, 1); c.quadraticCurveTo(9, -len * 0.5, 2, -len); c.quadraticCurveTo(-3, -len * 0.45, -2, 1); c.closePath();
        const g = c.createLinearGradient(0, 0, 0, -len); g.addColorStop(0, '#F59E0B'); g.addColorStop(0.5, '#FDE68A'); g.addColorStop(1, '#FFFFFF');
        c.fillStyle = g; c.fill(); c.strokeStyle = '#B45309'; c.lineWidth = 1.6; c.lineJoin = 'round'; c.stroke();
        c.restore();
      }
      c.restore();
    }
    slimeRoundPath(c, -21);
    c.fillStyle = slimeGrad(c, '#FFFFFF', '#FEF9C3', '#FACC15'); c.fill();
    c.strokeStyle = '#B45309'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    drawStar5(c, 0, 15, 5.2, '#F59E0B');
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, -1, 0.5, ex, -1, 6.4);
      og.addColorStop(0, '#FFFFFF'); og.addColorStop(0.45, '#FDE047'); og.addColorStop(1, 'rgba(250,204,21,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, -1, 6.4, 0, 7); c.fill();
      c.fillStyle = '#FACC15'; c.beginPath(); c.ellipse(ex, -1, 3.3, 4.3, 0, 0, 7); c.fill();
      c.fillStyle = '#78350F'; c.beginPath(); c.ellipse(ex, -0.4, 1.3, 2.6, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#78350F'; c.lineWidth = 2.1; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-5, 8); c.quadraticCurveTo(0, 12.6, 5, 8); c.stroke();
    drawSunHalo(c, t, ph, -21);
    // crown points
    c.fillStyle = '#FDE047'; c.strokeStyle = '#92400E'; c.lineWidth = 1.4; c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(-9, -24); c.lineTo(-10, -32); c.lineTo(-4.5, -27); c.lineTo(0, -35); c.lineTo(4.5, -27); c.lineTo(10, -32); c.lineTo(9, -24);
    c.closePath(); c.fill(); c.stroke();
  }

  function drawKingDark(c, t, ph) {
    // dark wings
    for (const sgn of [-1, 1]) {
      c.save(); c.scale(sgn, 1); c.translate(10, -4); c.rotate(Math.sin(t * 3 + ph + sgn) * 0.06);
      c.beginPath();
      c.moveTo(0, 2); c.quadraticCurveTo(12, -20, 31, -22);
      c.quadraticCurveTo(24, -12, 27, -4); c.quadraticCurveTo(17, -8, 16, 0); c.quadraticCurveTo(9, -4, 4, 4);
      c.closePath();
      const g = c.createLinearGradient(0, 0, 26, -22); g.addColorStop(0, '#312E81'); g.addColorStop(1, '#1E1B4B');
      c.fillStyle = g; c.fill(); c.strokeStyle = '#C026D3'; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
      c.restore();
    }
    // crescent halo behind head
    drawCrescent(c, 0, -22, 15, 5.2, 'rgba(192,38,211,.9)', '#F0ABFC', 1.8);
    slimeRoundPath(c, -21);
    c.fillStyle = slimeGrad(c, '#3B3370', '#1E1B4B', '#0B0920'); c.fill();
    c.strokeStyle = '#C026D3'; c.lineWidth = 2.6; c.lineJoin = 'round'; c.stroke();
    c.fillStyle = '#F0ABFC'; c.strokeStyle = '#86198F'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(0, 11); c.lineTo(4.2, 16); c.lineTo(0, 21); c.lineTo(-4.2, 16); c.closePath(); c.fill(); c.stroke();
    for (const ex of [-9, 9]) {
      const og = c.createRadialGradient(ex, -1, 0.5, ex, -1, 6.8);
      og.addColorStop(0, '#FDF4FF'); og.addColorStop(0.4, '#F0ABFC'); og.addColorStop(1, 'rgba(192,38,211,0)');
      c.fillStyle = og; c.beginPath(); c.arc(ex, -1, 6.8, 0, 7); c.fill();
      c.fillStyle = '#E879F9'; c.beginPath(); c.ellipse(ex, -1, 3.5, 4.4, 0, 0, 7); c.fill();
      c.fillStyle = '#3B0764'; c.beginPath(); c.ellipse(ex, -0.4, 1.3, 2.7, 0, 0, 7); c.fill();
    }
    c.strokeStyle = '#F0ABFC'; c.lineWidth = 2; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-5.5, 8); c.quadraticCurveTo(0, 13.4, 6, 7.5); c.stroke();
    c.fillStyle = '#FFFFFF';
    c.beginPath(); c.moveTo(-4.5, 10); c.lineTo(-2.5, 14); c.lineTo(-1.2, 10.6); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(4.5, 10); c.lineTo(2.5, 14); c.lineTo(1.2, 10.6); c.closePath(); c.fill();
    drawGoldCrown(c, 0, -19, 16, 9, '#C026D3', '#3B0764', t, ph);
  }

  /* ── 등급 오라·꾸밈 스킨·오비탈 반짝이 ── */
  /* 정령왕/에픽 오라·발광은 정적 비트맵으로 한 번만 그려 두고 drawImage (초당 60프레임 유지용) */
  const AURA_BIT = {};
  function auraBitmap(kind, color) {
    const key = kind + '|' + (color || '');
    if (AURA_BIT[key]) return AURA_BIT[key];
    const cv = document.createElement('canvas');
    cv.width = 224; cv.height = 224;
    const c2 = cv.getContext('2d');
    c2.translate(112, 112); c2.scale(224 / 88, 224 / 88);   // 설계 -44..44 → 224px (오라 반지름 42까지 잘리지 않게)
    if (kind === 'hero') {
      const rg = c2.createRadialGradient(0, 0, 4, 0, 0, 40);
      rg.addColorStop(0, 'rgba(255,214,170,.52)');
      rg.addColorStop(0.6, 'rgba(251,113,133,.26)');
      rg.addColorStop(1, 'rgba(251,113,133,0)');
      c2.fillStyle = rg; c2.beginPath(); c2.arc(0, 0, 40, 0, 7); c2.fill();
    } else if (kind === 'legend') {
      const rg = c2.createRadialGradient(0, 0, 4, 0, 0, 42);
      rg.addColorStop(0, 'rgba(255,224,102,.66)');
      rg.addColorStop(0.62, 'rgba(255,193,7,0.3)');
      rg.addColorStop(1, 'rgba(255,193,7,0)');
      c2.fillStyle = rg; c2.beginPath(); c2.arc(0, 0, 42, 0, 7); c2.fill();
    } else {
      const rg = c2.createRadialGradient(0, 0, 4, 0, 0, 34);
      rg.addColorStop(0, hexA(color, 0.44));
      rg.addColorStop(1, hexA(color, 0));
      c2.fillStyle = rg; c2.beginPath(); c2.arc(0, 0, 34, 0, 7); c2.fill();
    }
    AURA_BIT[key] = cv;
    return cv;
  }
  function drawRankGlow(c, t, color) {
    const p = 0.5 + 0.5 * Math.sin(t * 4);
    c.save();
    c.globalAlpha *= (0.62 + 0.38 * p);
    c.drawImage(auraBitmap('epic', color), -36, -36, 72, 72);
    c.restore();
  }
  function drawLegendaryAura(c, t) {
    const rot = t * 1.1;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    c.save();
    c.rotate(Math.sin(t * 1.3) * 0.12);
    c.globalAlpha *= (0.82 + 0.18 * pulse);
    c.drawImage(auraBitmap('legend'), -44, -44, 88, 88);
    c.restore();
    c.fillStyle = 'rgba(255,236,150,' + (0.5 + 0.25 * pulse).toFixed(3) + ')';
    for (let i = 0; i < 10; i++) {
      const a = rot + i * Math.PI / 5;
      const r0 = 28, r1 = 40 + Math.sin(t * 6 + i) * 2.5;
      c.beginPath();
      c.moveTo(Math.cos(a - 0.085) * r0, Math.sin(a - 0.085) * r0);
      c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      c.lineTo(Math.cos(a + 0.085) * r0, Math.sin(a + 0.085) * r0);
      c.closePath(); c.fill();
    }
    c.save();
    c.strokeStyle = 'rgba(255,214,64,' + (0.75 + 0.2 * pulse).toFixed(3) + ')';
    c.lineWidth = 2.4;
    c.setLineDash([7, 5]); c.lineDashOffset = -t * 24;
    c.beginPath(); c.arc(0, 0, 31, 0, 7); c.stroke();
    c.restore();
    for (let i = 0; i < 4; i++) {
      const a = -t * 2.0 + i * Math.PI / 2;
      const rx = Math.cos(a) * 30, ry = Math.sin(a) * 19 - 2;
      drawSparkle(c, rx, ry, 4.6 + Math.sin(t * 6 + i) * 1.0, t * 2.6 + i, '#FFF7CC');
    }
  }
  function drawHeroAura(c, t, color) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.4);
    c.save();
    c.globalAlpha *= (0.68 + 0.32 * pulse);
    c.drawImage(auraBitmap('hero'), -40, -40, 80, 80);
    c.restore();
    c.save();
    c.rotate(-t * 0.8);
    c.strokeStyle = 'rgba(255,214,150,' + (0.7 + 0.25 * pulse).toFixed(3) + ')';
    c.lineWidth = 1.8; c.setLineDash([5, 5]);
    c.beginPath(); c.arc(0, 0, 33, 0, 7); c.stroke();
    c.restore();
    for (let i = 0; i < 4; i++) {
      const a = t * 1.7 + i * Math.PI / 2;
      drawSparkle(c, Math.cos(a) * 31, Math.sin(a) * 20 - 2, 3.6 + Math.sin(t * 5 + i) * 0.9, t * 2 + i, '#FFE4C4');
    }
  }
  function drawOrbitSparkles(c, n, radius, t, ph, color) {
    for (let i = 0; i < n; i++) {
      const a = t * 1.5 + i * (Math.PI * 2 / n) + ph;
      const x = Math.cos(a) * radius, y = Math.sin(a) * radius * 0.5 - 14;
      drawSparkle(c, x, y, 3.8 + Math.sin(t * 6 + i) * 0.9, t * 2 + i, color || '#FFFFFF');
    }
  }
  function drawRainbowHalo(c, t) {
    const cols = ['#EF4444', '#F97316', '#FACC15', '#22C55E', '#3B82F6', '#A855F7'];
    c.save();
    c.lineWidth = 2.6;
    c.globalAlpha *= 0.8;
    for (let i = 0; i < cols.length; i++) {
      c.strokeStyle = cols[i];
      c.beginPath(); c.arc(0, 2, 27 - i * 2.8, Math.PI * 1.02, Math.PI * 1.98); c.stroke();
    }
    c.restore();
  }
  function drawSkinFront(c, skinId, t, ph) {
    if (!skinId || skinId === 'default') return;
    if (skinId === 'sparkle') {
      const tw = 0.6 + 0.4 * Math.sin(t * 5 + ph);
      drawSparkle(c, -22, -16, 5 * tw + 2, t, '#FFF7CC');
      drawSparkle(c, 21, -20, 6 * tw + 2, -t, '#FFFFFF');
      drawSparkle(c, 23, 4, 3.4 * tw + 1.4, t * 0.7, '#FFF7CC');
      drawSparkle(c, -20, 8, 3.2 * tw + 1.2, -t, '#FFFFFF');
    } else if (skinId === 'bow') {
      c.save(); c.translate(0, 19);
      c.fillStyle = '#F472B6'; c.strokeStyle = '#BE185D'; c.lineWidth = 1.8; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(-12, -5.5); c.lineTo(-12, 5.5); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(0, 0); c.lineTo(12, -5.5); c.lineTo(12, 5.5); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#FBCFE8'; c.beginPath(); c.arc(0, 0, 3.4, 0, 7); c.fill(); c.stroke();
      c.restore();
    } else if (skinId === 'stars') {
      const tw = 0.5 + 0.5 * Math.sin(t * 6 + ph);
      drawStar5(c, -14, 19, 3.2 + tw, '#FDE047');
      drawStar5(c, 14, 17, 2.8 + tw, '#FDE047');
      drawStar5(c, 0, 22, 2.4 + tw * 0.8, '#FFFFFF');
    } else if (skinId === 'hearts') {
      drawHeartShape(c, 18, -21 - Math.sin(t * 3 + ph) * 1.5, 5, '#FB7185');
      drawHeartShape(c, -21, -8 - Math.sin(t * 3 + ph + 1) * 1.5, 4, '#F472B6');
    } else if (skinId === 'rainbow') {
      drawSparkle(c, 18, -18, 4, t, '#FFFFFF');
    }
  }

  /* 스프라이트 몸체(정령왕·슬라임·꾸밈)는 (원소, 등급, 스킨)마다 한 번만 벡터로 그려
     비트맵에 캐시하고, 매 프레임은 drawImage + 바운스 변형만 → 24마리 정령왕도 60fps */
  const SPRITE_BIT = {};
  /* 영웅(4랭크) 전용: 특별 외형 + 금속 견갑·가슴 문장·화관 후광 — 특별과 전설 정령왕을 잇는 장식 갑옷 */
  function drawHeroSlime(c, typeKey, t, ph) {
    if (typeKey === 'fire') drawFireSlime(c, 2, t, ph);
    else if (typeKey === 'water') drawWaterSlime(c, 2, t, ph);
    else if (typeKey === 'grass') drawGrassSlime(c, 2, t, ph);
    else if (typeKey === 'lightning') drawLightningSlime(c, 2, t, ph);
    else if (typeKey === 'ice') drawIceSlime(c, 2, t, ph);
    else if (typeKey === 'light') drawLightSlime(c, 2, t, ph);
    else drawDarkSlime(c, 2, t, ph);
    c.save();
    // 장미금빛 후광
    const hg = c.createRadialGradient(0, -8, 4, 0, -8, 40);
    hg.addColorStop(0, 'rgba(255,228,168,.42)'); hg.addColorStop(0.6, 'rgba(251,113,133,.22)'); hg.addColorStop(1, 'rgba(251,113,133,0)');
    c.fillStyle = hg; c.beginPath(); c.arc(0, -8, 40, 0, 7); c.fill();
    // 후광 타원 링
    c.strokeStyle = 'rgba(255,214,120,.92)'; c.lineWidth = 2.2;
    c.beginPath(); c.ellipse(0, -24, 21, 6.5, 0, 0, 7); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.1;
    c.beginPath(); c.ellipse(0, -24, 24.5, 8.4, 0, 0, 7); c.stroke();
    // 금속 견갑 (양어깨)
    for (const sd of [-1, 1]) {
      c.save(); c.translate(sd * 21, 8); c.rotate(sd * 0.35);
      const ag = c.createLinearGradient(-8, -8, 8, 8);
      ag.addColorStop(0, '#FDE68A'); ag.addColorStop(0.5, '#F59E0B'); ag.addColorStop(1, '#92400E');
      c.fillStyle = ag; c.strokeStyle = '#78350F'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(-9, -3); c.quadraticCurveTo(0, -11, 9, -3); c.quadraticCurveTo(10, 7, 0, 10); c.quadraticCurveTo(-10, 7, -9, -3); c.closePath();
      c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,255,255,.5)'; c.beginPath(); c.ellipse(-2, -4, 3.6, 1.8, -0.4, 0, 7); c.fill();
      c.restore();
    }
    // 가슴 문장 (다이아 방패)
    c.save(); c.translate(0, 13);
    c.fillStyle = '#FFF7E0'; c.strokeStyle = '#B45309'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(0, -6); c.lineTo(6.5, -1); c.lineTo(0, 8); c.lineTo(-6.5, -1); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#FB7185'; c.beginPath(); c.moveTo(0, -3); c.lineTo(3.4, -0.5); c.lineTo(0, 4.6); c.lineTo(-3.4, -0.5); c.closePath(); c.fill();
    c.restore();
    // 3점 화관 (티아라)
    c.save(); c.translate(0, -26);
    c.fillStyle = '#FFE066'; c.strokeStyle = '#92400E'; c.lineWidth = 1.4; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(-9, 2); c.lineTo(-9, -4); c.lineTo(-4, 0); c.lineTo(0, -7); c.lineTo(4, 0); c.lineTo(9, -4); c.lineTo(9, 2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#FB7185'; c.beginPath(); c.arc(0, -1.5, 1.6, 0, 7); c.fill();
    c.restore();
    c.restore();
  }

  function spriteBitmap(typeKey, grade, skinId) {
    const key = typeKey + '|' + grade + '|' + (skinId || 'default');
    if (SPRITE_BIT[key]) return SPRITE_BIT[key];
    const cv = document.createElement('canvas');
    cv.width = 224; cv.height = 224;
    const c2 = cv.getContext('2d');
    c2.translate(112, 112);
    c2.scale(224 / 88, 224 / 88);     // 설계 좌표 -44..44 → 224px (1단위 = 2.545px)
    const t0 = 0.9, ph = 0;
    if (grade >= 4) drawSpiritKing(c2, typeKey, t0, ph);
    else if (grade === 3) drawHeroSlime(c2, typeKey, t0, ph);
    else if (typeKey === 'fire') drawFireSlime(c2, grade, t0, ph);
    else if (typeKey === 'water') drawWaterSlime(c2, grade, t0, ph);
    else if (typeKey === 'grass') drawGrassSlime(c2, grade, t0, ph);
    else if (typeKey === 'lightning') drawLightningSlime(c2, grade, t0, ph);
    else if (typeKey === 'ice') drawIceSlime(c2, grade, t0, ph);
    else if (typeKey === 'light') drawLightSlime(c2, grade, t0, ph);
    else drawDarkSlime(c2, grade, t0, ph);
    drawSkinFront(c2, skinId, t0, ph);
    SPRITE_BIT[key] = cv;
    return cv;
  }

  /* 잠긴 원소용 미스터리 실루엣 (정령왕 형태를 어두운 그림자로) */
  const MYSTERY_BIT = {};
  function mysteryDataURL(typeKey) {
    if (MYSTERY_BIT[typeKey]) return MYSTERY_BIT[typeKey];
    const cv = document.createElement('canvas');
    cv.width = 224; cv.height = 224;
    const c2 = cv.getContext('2d');
    c2.translate(112, 112); c2.scale(224 / 88, 224 / 88);
    drawSpiritKing(c2, typeKey, 0.9, 0);
    c2.setTransform(1, 0, 0, 1, 0, 0);
    c2.globalCompositeOperation = 'source-in';
    const g = c2.createRadialGradient(112, 112, 26, 112, 112, 110);
    g.addColorStop(0, 'rgba(30,41,80,.94)');
    g.addColorStop(0.72, 'rgba(30,41,80,.86)');
    g.addColorStop(1, 'rgba(30,41,80,0)');
    c2.fillStyle = g; c2.fillRect(0, 0, 224, 224);
    const url = cv.toDataURL('image/png');
    MYSTERY_BIT[typeKey] = url;
    return url;
  }

  /* 원소 슬라임/정령왕 한 마리 그리기 (c: 2D 컨텍스트, 크기 64 기준 설계 좌표) */
  function drawSlimeSpriteOn(c, typeKey, grade, cx, cy, size, t, alpha, skinId) {
    const s = size / 64;
    const def = TYPES[typeKey];
    const skin = skinId || 'default';
    c.save();
    c.globalAlpha = alpha === undefined ? 1 : alpha;
    c.translate(cx, cy);
    c.scale(s, s);
    // ground shadow
    c.fillStyle = 'rgba(30,50,110,.16)';
    c.beginPath(); c.ellipse(0, 27, 19, 4.8, 0, 0, 7); c.fill();
    // auras behind
    if (skin === 'rainbow') drawRainbowHalo(c, t);
    if (grade >= 4) drawLegendaryAura(c, t);
    else if (grade === 3) drawHeroAura(c, t, def.hi);
    else if (grade === 2) drawRankGlow(c, t, def.hi);
    // bounce & squash
    const ph = (cx * 0.05 + cy * 0.07);
    const bt = t * 3.4 + ph;
    const bob = Math.sin(bt) * 1.3;
    const sq = Math.sin(bt) * 0.028;
    c.save();
    c.translate(0, bob);
    c.scale(1 + sq, 1 - sq);
    c.drawImage(spriteBitmap(typeKey, grade, skin), -44, -44, 88, 88);
    // 등급별 오비탈 반짝이 (살아있는 움직임)
    if (grade === 1) drawOrbitSparkles(c, 1, 27, t, ph, def.hi);
    else if (grade === 2) drawOrbitSparkles(c, 2, 29, t, ph, def.hi);
    else if (grade === 3) drawOrbitSparkles(c, 3, 31, t, ph, '#FFD6A0');
    else if (grade >= 4) drawOrbitSparkles(c, 4, 33, t, ph, '#FFE27A');
    c.restore();
    c.restore();
  }

  function drawRange(u, dragging) {
    const def = TYPES[u.type];
    const p = towerPos(u);
    const rng = rangeOf(u);
    const full = rng > Math.hypot(W, H) * 1.1;
    ctx.save();
    if (full) {
      // 신화 유닛: 전체 맵 사거리 — 화면 전체 은은한 오라 + 점선 테두리
      const g = ctx.createRadialGradient(p.x, p.y, TILE * 0.4, p.x, p.y, Math.hypot(W, H));
      g.addColorStop(0, hexA(def.hi, 0.22));
      g.addColorStop(1, hexA(def.color, 0.05));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = hexA(def.color, 0.85); ctx.lineWidth = 3; ctx.setLineDash([12, 8]); ctx.lineDashOffset = -S.time * 40;
      rrect(ctx, 5, 5, W - 10, H - 10, 18); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '400 13px Jua, Pretendard, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      const ty = Math.max(14, BOARD_Y - 6);
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(30,18,4,.8)';
      ctx.strokeText('전체 맵 사거리', W / 2, ty); ctx.fillStyle = '#FFF3C4'; ctx.fillText('전체 맵 사거리', W / 2, ty);
      ctx.restore(); return;
    }
    const g = ctx.createRadialGradient(p.x, p.y, TILE * 0.35, p.x, p.y, rng);
    g.addColorStop(0, hexA(def.hi, dragging ? 0.32 : 0.24));
    g.addColorStop(0.72, hexA(def.color, 0.11));
    g.addColorStop(1, hexA(def.color, 0.02));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, rng, 0, 7); ctx.fill();
    ctx.strokeStyle = hexA(def.color, 0.9); ctx.lineWidth = dragging ? 3 : 2.4;
    ctx.setLineDash([10, 7]); ctx.lineDashOffset = -S.time * 34;
    ctx.beginPath(); ctx.arc(p.x, p.y, rng, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1, rng - 3), 0, 7); ctx.stroke();
    ctx.restore();
  }

  function drawRankBadge(x, y, grade, gr, bs) {
    const k = bs || 1;
    ctx.save();
    if (grade === 0) {
      ctx.beginPath(); ctx.arc(x + 11 * k, y + 11 * k, 8 * k, 0, 7);
      ctx.fillStyle = gr.badge; ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,.35)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(x + 11 * k, y + 11 * k, 2.8 * k, 0, 7); ctx.fill();
    } else if (grade === 1) {
      rrect(ctx, x + 3 * k, y + 3.5 * k, 20 * k, 14 * k, 7 * k);
      ctx.fillStyle = gr.badge; ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,.35)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(x + 9.5 * k, y + 10.5 * k, 2.6 * k, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 16.5 * k, y + 10.5 * k, 2.6 * k, 0, 7); ctx.fill();
    } else if (grade === 2) {
      ctx.beginPath(); ctx.arc(x + 12 * k, y + 12 * k, 9.2 * k, 0, 7);
      ctx.fillStyle = gr.badge; ctx.fill();
      ctx.strokeStyle = '#F3E8FF'; ctx.lineWidth = 1.5; ctx.stroke();
      drawStar5(ctx, x + 12 * k, y + 12.4 * k, 5.6 * k, '#FFFFFF');
    } else if (grade === 3) {
      // 영웅: 장미빛 방패 문장 + 다이아
      const g = ctx.createLinearGradient(x + 2 * k, y + 2 * k, x + 26 * k, y + 19 * k);
      g.addColorStop(0, '#FB7185'); g.addColorStop(1, '#9F1239');
      ctx.beginPath();
      ctx.moveTo(x + 14 * k, y + 2 * k); ctx.lineTo(x + 26 * k, y + 6.5 * k); ctx.lineTo(x + 26 * k, y + 12 * k);
      ctx.lineTo(x + 14 * k, y + 20.5 * k); ctx.lineTo(x + 3 * k, y + 12 * k); ctx.lineTo(x + 3 * k, y + 6.5 * k); ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = '#FFE4A8'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(x + 14.5 * k, y + 6.4 * k); ctx.lineTo(x + 16.6 * k, y + 10 * k); ctx.lineTo(x + 14.5 * k, y + 15 * k); ctx.lineTo(x + 12.4 * k, y + 10 * k); ctx.closePath(); ctx.fill();
    } else {
      rrect(ctx, x + 2 * k, y + 2.5 * k, 25 * k, 17 * k, 8 * k);
      ctx.fillStyle = gr.badge; ctx.fill();
      ctx.strokeStyle = '#FFF3C4'; ctx.lineWidth = 1.6; ctx.stroke();
      drawCrown(ctx, x + 14.5 * k, y + 11.5 * k, 13 * k, 9 * k, '#FFE066', '#92400E', 1.2);
    }
    ctx.restore();
  }

  function drawSynergyLinks(t) {
    const pairs = synergyPairs();
    if (!pairs.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const pr of pairs) {
      const a = pr[0], b = pr[1];
      const ua = S.board[a];
      if (!ua) continue;
      const pa = tileXY(a), pb = tileXY(b);
      const ax = pa.x + TILE / 2, ay = pa.y + TILE / 2;
      const bx = pb.x + TILE / 2, by = pb.y + TILE / 2;
      const def = TYPES[ua.type];
      // 은은한 발광 테더: 넓은 광채 + 흐르는 점선
      ctx.strokeStyle = hexA(def.color, 0.17); ctx.lineWidth = TILE * 0.12;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.strokeStyle = hexA(def.hi, 0.78); ctx.lineWidth = Math.max(2, TILE * 0.045);
      ctx.setLineDash([7, 6]); ctx.lineDashOffset = -t * 28;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.setLineDash([]);
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const rr = 3.4 + Math.sin(t * 6 + a) * 1.1;
      ctx.fillStyle = hexA(def.hi, 0.95);
      ctx.beginPath(); ctx.arc(mx, my, rr, 0, 7); ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(mx, my, rr * 0.5, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  /* v4: 빛 슬라임 오라 링 — 인접 8칸 아군에게 공격력 버프를 준다는 시각 표시 */
  function drawLightAuras(t) {
    const R = auraRadius();
    for (let i = 0; i < S.board.length; i++) {
      const u = S.board[i];
      if (!u || u.type !== 'light') continue;
      const tp = tileXY(i);
      const cx = tp.x + TILE / 2, cy = tp.y + TILE / 2;
      const pul = 0.5 + 0.5 * Math.sin(t * 3.2 + i * 0.7);
      ctx.save();
      const g = ctx.createRadialGradient(cx, cy, TILE * 0.3, cx, cy, R);
      g.addColorStop(0, 'rgba(253,224,71,' + (0.20 + 0.06 * pul).toFixed(3) + ')');
      g.addColorStop(0.75, 'rgba(250,204,21,' + (0.10 + 0.04 * pul).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(250,204,21,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(253,224,71,' + (0.75 + 0.2 * pul).toFixed(3) + ')';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([9, 6]); ctx.lineDashOffset = -t * 30;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  /* v4: 유닛 개별 레벨 배지 — 좌하단 Lv.N + 별, Lv.5는 황금 MAX 링 */
  function drawUnitLvBadge(x, y, u, bs, t) {
    const lv = u.lv || 0;
    ctx.save();
    if (lv >= MAX_UNIT_LV) {
      const pul = 0.5 + 0.5 * Math.sin(t * 5);
      rrect(ctx, x + 4, y + 4, TILE - 8, TILE - 8, 11 * bs);
      ctx.strokeStyle = 'rgba(255,214,64,' + (0.75 + 0.25 * pul).toFixed(2) + ')';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    const bw = 24 * bs, bh = 12 * bs;
    rrect(ctx, x + 3 * bs, y + TILE - bh - 3 * bs, bw, bh, 6 * bs);
    ctx.fillStyle = lv >= MAX_UNIT_LV ? 'rgba(180,83,9,.96)' : 'rgba(245,158,11,.95)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.78)'; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 ' + (7.8 * bs).toFixed(1) + 'px Pretendard, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Lv.' + lv, x + 3 * bs + bw / 2, y + TILE - bh / 2 - 2.4 * bs);
    ctx.restore();
  }

  function drawBoardTiles(t) {
    const skin = currentSkin();
    const bs = TILE / 62;
    /* 1패스: 타일 바탕·테두리·선택·진화 오라 */
    for (let i = 0; i < S.board.length; i++) {
      const tp = tileXY(i);
      const x = tp.x, y = tp.y;
      const u = S.board[i];
      const sel = S.selected === i;

      rrect(ctx, x, y, TILE, TILE, 14 * bs);
      if (u) {
        const g = ctx.createLinearGradient(0, y, 0, y + TILE);
        g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#EDF4FF');
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(96,140,220,.4)'; ctx.lineWidth = 1.6; ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(226,238,255,.85)'; ctx.fill();
        ctx.strokeStyle = 'rgba(96,140,220,.35)'; ctx.lineWidth = 1.4; ctx.stroke();
        rrect(ctx, x + TILE * 0.13, y + TILE * 0.13, TILE * 0.74, TILE * 0.74, 9);
        ctx.strokeStyle = 'rgba(99,120,200,.28)'; ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
        continue;
      }

      const cx = x + TILE / 2, cy = y + TILE / 2;
      const def = TYPES[u.type];
      const gr = GRADES[u.grade];

      // 등급 테두리 (shadowBlur 대신 넓은 반투명 테두리로 발광 표현 → 60fps 유지)
      ctx.save();
      rrect(ctx, x + 2.5, y + 2.5, TILE - 5, TILE - 5, 12 * bs);
      if (u.grade === 0) {
        ctx.lineWidth = 2.4; ctx.strokeStyle = hexA(def.color, 0.6);
        ctx.stroke();
      } else {
        const rimW = u.grade === 1 ? 3.2 : (u.grade === 2 ? 3.8 : (u.grade === 3 ? 4.2 : 4.8));
        const rimCol = u.mythic ? ('hsl(' + Math.round((t * 90) % 360) + ',95%,68%)') : gr.rim;
        if (u.grade >= 2) {
          ctx.lineWidth = rimW + (u.grade === 2 ? 5 : (u.grade === 3 ? 6 : 8));
          ctx.strokeStyle = u.mythic ? ('hsla(' + Math.round((t * 90 + 60) % 360) + ',95%,68%,0.34)') : hexA(gr.rim, u.grade === 2 ? 0.26 : 0.34);
          if (u.grade >= 4) { ctx.setLineDash([9, 5]); ctx.lineDashOffset = -t * 26; }
          ctx.stroke();
        }
        ctx.lineWidth = rimW; ctx.strokeStyle = rimCol;
        if (u.grade >= 4) { ctx.setLineDash([9, 5]); ctx.lineDashOffset = -t * 26; }
        else ctx.setLineDash([]);
        ctx.stroke();
      }
      ctx.restore();

      if (sel) {
        ctx.save();
        rrect(ctx, x - 3, y - 3, TILE + 6, TILE + 6, 16 * bs);
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 5; ctx.stroke();
        rrect(ctx, x - 3, y - 3, TILE + 6, TILE + 6, 16 * bs);
        ctx.strokeStyle = '#4F46E5'; ctx.lineWidth = 2.6; ctx.setLineDash([7, 4]); ctx.lineDashOffset = -t * 24; ctx.stroke();
        ctx.restore();
      }

      // 진화 직후 오라 펄스
      if (u.evoT > 0) {
        ctx.save();
        const k = clamp(u.evoT / 0.8, 0, 1);
        const rr = TILE * 0.42 + (1 - k) * TILE * 0.36;
        ctx.globalAlpha = k * 0.8;
        ctx.strokeStyle = u.mythic ? '#FFFFFF' : (u.grade >= 4 ? '#FFD84D' : (u.grade === 3 ? '#FB7185' : def.hi));
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.stroke();
        ctx.restore();
      }
    }

    /* 2패스: 인접 원소 공명 테더 라인 + v4 빛 오라 링 (타일 바탕 위·스프라이트 아래) */
    drawSynergyLinks(t);
    drawLightAuras(t);

    /* 3패스: 슬라임 스프라이트·배지·플래시 */
    for (let i = 0; i < S.board.length; i++) {
      const u = S.board[i];
      if (!u) continue;
      const tp = tileXY(i);
      const x = tp.x, y = tp.y;
      const cx = x + TILE / 2, cy = y + TILE / 2;
      const def = TYPES[u.type];
      const gr = GRADES[u.grade];
      const sel = S.selected === i;
      const dragFrom = S.drag && S.drag.from === i;

      // 슬라임 스프라이트 (등급이 오를수록 크게)
      const popT = clamp(u.pop || 0, 0, 1);
      const popAmp = u.mythic ? 0.6 : (u.grade === 4 ? 0.55 : (u.grade === 3 ? 0.48 : (u.grade === 2 ? 0.42 : 0.28)));
      const scale = 1 + popT * popAmp + (sel ? 0.05 : 0);
      const lift = sel ? -2 : 0;
      const gsz = TILE * (u.mythic ? 1.0 : (0.78 + u.grade * 0.05));
      if (u.mythic) drawMythicSpriteOn(ctx, u.mythic, u.type, cx, cy + lift - 1, gsz * scale, t, dragFrom ? 0.35 : 1, skin);
      else drawSlimeSpriteOn(ctx, u.type, u.grade, cx, cy + lift - 1, gsz * scale, t, dragFrom ? 0.35 : 1, skin);

      // 등급 배지 (신화는 전용 배지)
      if (u.mythic) drawMythicBadge(x, y, bs);
      else drawRankBadge(x, y, u.grade, gr, bs);

      /* v4: 빛 오라 버프 표시 (버프 받은 아군 타일 우상단 ↑ 배지) */
      if (lightAuraBonus(u) > 0) {
        ctx.save();
        const bx = x + TILE - 10 * bs, by = y + 10 * bs;
        ctx.fillStyle = 'rgba(253,224,71,.95)';
        ctx.beginPath(); ctx.arc(bx, by, 7.5 * bs, 0, 7); ctx.fill();
        ctx.strokeStyle = '#B45309'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = '#78350F';
        ctx.beginPath();
        ctx.moveTo(bx, by - 4 * bs); ctx.lineTo(bx + 3.6 * bs, by + 1.2 * bs); ctx.lineTo(bx + 1.2 * bs, by + 1.2 * bs);
        ctx.lineTo(bx + 1.2 * bs, by + 4.4 * bs); ctx.lineTo(bx - 1.2 * bs, by + 4.4 * bs); ctx.lineTo(bx - 1.2 * bs, by + 1.2 * bs);
        ctx.lineTo(bx - 3.6 * bs, by + 1.2 * bs); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      /* v4: 유닛 개별 레벨 배지 (Lv.1~5) + MAX 각성 링 */
      if ((u.lv || 0) > 0) drawUnitLvBadge(x, y, u, bs, t);

      // 신화 융합 가능 재료 타일: 황금 펄스 링
      if (S.mythicPair && (S.mythicPair[0] === i || S.mythicPair[1] === i)) {
        ctx.save();
        const pk = 0.5 + 0.5 * Math.sin(t * 7);
        rrect(ctx, x - 2, y - 2, TILE + 4, TILE + 4, 15 * bs);
        ctx.strokeStyle = 'rgba(250,204,21,' + (0.6 + 0.4 * pk).toFixed(2) + ')';
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 5]); ctx.lineDashOffset = -t * 40;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 발사/합성 플래시
      if (u.flash > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.3, u.flash * 0.75);
        ctx.fillStyle = '#FFF7D6';
        rrect(ctx, x + 4, y + 4, TILE - 8, TILE - 8, 12 * bs); ctx.fill();
        ctx.restore();
      }

      // 공명 링크 수 배지 (우하단 · +10%/링크)
      const lc = linkCount(i);
      if (lc > 0) {
        ctx.save();
        const bw = 27 * bs, bh = 12 * bs;
        rrect(ctx, x + TILE - bw - 3 * bs, y + TILE - bh - 3 * bs, bw, bh, 6 * bs);
        ctx.fillStyle = 'rgba(2,132,199,.92)'; ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 ' + (7.6 * bs).toFixed(1) + 'px Pretendard, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('+' + (lc * 10) + '%', x + TILE - bw / 2 - 3 * bs, y + TILE - bh / 2 - 2.6 * bs);
        ctx.restore();
      }
    }
  }

  function drawMythicBadge(x, y, bs) {
    const k = bs || 1;
    ctx.save();
    const g = ctx.createLinearGradient(x + 2 * k, y + 2 * k, x + 30 * k, y + 19 * k);
    g.addColorStop(0, '#F43F5E'); g.addColorStop(0.25, '#F59E0B'); g.addColorStop(0.5, '#22C55E'); g.addColorStop(0.75, '#3B82F6'); g.addColorStop(1, '#A855F7');
    rrect(ctx, x + 2 * k, y + 2.5 * k, 28 * k, 17 * k, 8 * k);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.font = '700 ' + (11 * k).toFixed(1) + 'px Jua, Pretendard, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(40,10,60,.85)';
    ctx.strokeText('EX', x + 16 * k, y + 11.4 * k);
    ctx.fillStyle = '#FFFFFF'; ctx.fillText('EX', x + 16 * k, y + 11.4 * k);
    ctx.restore();
  }

  /* [EX] 유닛 (5단계 전설 정령왕 2체 융합) — 정령왕 스프라이트 + 쌍색 날개·전용 문장·회전 황금 링 */
  function drawMythicSpriteOn(c, mythicId, baseType, cx, cy, size, t, alpha, skinId) {
    const s = size / 64;
    const r = MYTHICS[mythicId] || MYTHICS.solaris;
    const skin = skinId || 'default';
    c.save();
    c.globalAlpha = alpha === undefined ? 1 : alpha;
    c.translate(cx, cy);
    c.scale(s, s);
    const ph = cx * 0.05 + cy * 0.07;
    const bt = t * 3.4 + ph;
    const bob = Math.sin(bt) * 1.4;
    // 그림자
    c.fillStyle = 'rgba(30,50,110,.18)';
    c.beginPath(); c.ellipse(0, 28, 23, 5.6, 0, 0, 7); c.fill();
    // 쌍색 오라
    const rg = c.createRadialGradient(0, 0, 4, 0, 0, 46);
    rg.addColorStop(0, hexA(r.colors[0], 0.62));
    rg.addColorStop(0.55, hexA(r.colors[1], 0.34));
    rg.addColorStop(1, hexA(r.colors[1], 0));
    c.fillStyle = rg; c.beginPath(); c.arc(0, 0, 46, 0, 7); c.fill();
    // 회전 광선
    c.save(); c.rotate(t * 0.7);
    c.fillStyle = 'rgba(255,240,170,' + (0.5 + 0.25 * Math.sin(t * 5)).toFixed(3) + ')';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r0 = 31, r1 = 41 + (i % 2 ? 4 : 0);
      c.beginPath();
      c.moveTo(Math.cos(a - 0.06) * r0, Math.sin(a - 0.06) * r0);
      c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      c.lineTo(Math.cos(a + 0.06) * r0, Math.sin(a + 0.06) * r0);
      c.closePath(); c.fill();
    }
    c.restore();
    // 쌍색 날개
    for (const side of [-1, 1]) {
      c.save(); c.scale(side, 1);
      const wg = c.createLinearGradient(12, -12, 44, 14);
      wg.addColorStop(0, r.colors[0]); wg.addColorStop(1, r.colors[1]);
      c.globalAlpha *= 0.92;
      c.fillStyle = wg;
      c.beginPath();
      c.moveTo(14, 2);
      c.quadraticCurveTo(34, -22 - Math.sin(t * 5 + ph) * 2, 46, -10);
      c.quadraticCurveTo(36, -2, 40, 8);
      c.quadraticCurveTo(28, 4, 24, 14);
      c.quadraticCurveTo(18, 8, 14, 2);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.6; c.stroke();
      c.restore();
    }
    // 몸체: 정령왕 스프라이트
    c.save(); c.translate(0, bob);
    const sq = Math.sin(bt) * 0.03; c.scale(1 + sq, 1 - sq);
    c.drawImage(spriteBitmap(baseType, 4, skin), -40, -42, 80, 80);
    c.restore();
    // 전용 문장
    if (mythicId === 'solaris') {
      c.save(); c.translate(0, bob - 20);
      c.fillStyle = '#FFD84D'; c.strokeStyle = '#92400E'; c.lineWidth = 1.6;
      for (const sd of [-1, 1]) {
        c.beginPath();
        c.moveTo(sd * 12, 0); c.quadraticCurveTo(sd * 20, -12, sd * 16, -22); c.quadraticCurveTo(sd * 10, -12, sd * 6, -2); c.closePath(); c.fill(); c.stroke();
      }
      c.restore();
      for (let i = 0; i < 4; i++) {
        const a = t * 2.2 + i * Math.PI / 2;
        const ox = Math.cos(a) * 32, oy = Math.sin(a) * 15 - 6;
        c.fillStyle = i % 2 ? '#FB923C' : '#38BDF8';
        c.beginPath(); c.arc(ox, oy, 4.2, 0, 7); c.fill();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.stroke();
      }
    } else if (mythicId === 'valkyr') {
      c.save(); c.translate(0, bob - 22);
      for (const sd of [-1, 1]) {
        c.fillStyle = '#FDE047'; c.strokeStyle = '#A16207'; c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(sd * 9, 2); c.lineTo(sd * 17, -8); c.lineTo(sd * 12, -9); c.lineTo(sd * 20, -20); c.lineTo(sd * 10, -12); c.lineTo(sd * 14, -3);
        c.closePath(); c.fill(); c.stroke();
      }
      c.fillStyle = '#C4B5FD'; c.strokeStyle = '#5B21B6'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(0, -4); c.lineTo(6, -16); c.lineTo(1, -24); c.lineTo(-5, -16); c.closePath(); c.fill(); c.stroke();
      c.restore();
      for (let i = 0; i < 3; i++) {
        const a = -t * 2.6 + i * (Math.PI * 2 / 3);
        c.fillStyle = '#FEF9C3';
        c.beginPath(); c.arc(Math.cos(a) * 30, Math.sin(a) * 14 - 6, 3.6, 0, 7); c.fill();
      }
    } else {
      c.save(); c.translate(0, bob - 8);
      c.fillStyle = 'rgba(250,204,21,.9)';
      c.beginPath(); c.arc(-12, -14, 12, Math.PI * 0.5, Math.PI * 1.5); c.fill();
      c.fillStyle = 'rgba(192,38,211,.9)';
      c.beginPath(); c.arc(12, -14, 12, -Math.PI * 0.5, Math.PI * 0.5); c.fill();
      c.strokeStyle = '#FFE066'; c.lineWidth = 2;
      c.beginPath(); c.arc(0, -14, 14, 0, 7); c.stroke();
      c.restore();
      for (let i = 0; i < 4; i++) {
        const a = t * 1.8 + i * Math.PI / 2;
        drawSparkle(c, Math.cos(a) * 30, Math.sin(a) * 14 - 10, 4 + Math.sin(t * 5 + i), t, i % 2 ? '#FDE047' : '#F0ABFC');
      }
    }
    // 회전 황금 링
    c.save();
    c.strokeStyle = 'rgba(255,214,64,.85)'; c.lineWidth = 2.4;
    c.setLineDash([8, 6]); c.lineDashOffset = -t * 30;
    c.beginPath(); c.arc(0, 0, 36, 0, 7); c.stroke();
    c.restore();
    c.restore();
  }

  const MYTHIC_IMG = {};
  function mythicDataURL(id, px) {
    const key = id + '|' + px;
    if (MYTHIC_IMG[key]) return MYTHIC_IMG[key];
    const SZ = Math.max(32, Math.round(px));
    const cv = document.createElement('canvas');
    cv.width = SZ * 2; cv.height = SZ * 2;
    const c = cv.getContext('2d');
    c.scale(2, 2);
    drawMythicSpriteOn(c, id, MYTHICS[id].baseType, SZ / 2, SZ / 2, SZ * 0.72, 0.9, 1, 'default');
    let url = '';
    try { url = cv.toDataURL('image/png'); } catch (e) { url = ''; }
    MYTHIC_IMG[key] = url;
    return url;
  }
  function mythicImgTag(id, px, cls) {
    return '<img' + (cls ? ' class="' + cls + '"' : '') + ' src="' + mythicDataURL(id, px) + '" alt="">';
  }

  /* ── 적(몬스터) ── */
  function drawRock(e, x, y) {
    const r = e.r;
    ctx.save();
    ctx.beginPath();
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + e.seed;
      const rr = r * (0.86 + 0.13 * Math.sin(e.seed * 3 + i * 2.1));
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.94;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#BCC2CC'); g.addColorStop(1, '#6F7480');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#3A3F49'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.32, y - r * 0.44, r * 0.26, r * 0.13, -0.5, 0, 7); ctx.fill();
    const ex = r * 0.32, ey = y - r * 0.02;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(x - ex, ey, r * 0.24, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + ex, ey, r * 0.24, 0, 7); ctx.fill();
    ctx.fillStyle = '#1F232B';
    ctx.beginPath(); ctx.arc(x - ex + r * 0.06, ey + r * 0.03, r * 0.12, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + ex - r * 0.06, ey + r * 0.03, r * 0.12, 0, 7); ctx.fill();
    ctx.strokeStyle = '#2B2F38'; ctx.lineWidth = Math.max(1.4, r * 0.12); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - ex - r * 0.2, ey - r * 0.3); ctx.lineTo(x - ex + r * 0.16, ey - r * 0.16);
    ctx.moveTo(x + ex + r * 0.2, ey - r * 0.3); ctx.lineTo(x + ex - r * 0.16, ey - r * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  function drawShadowSlime(e, x, y, t) {
    const r = e.r;
    const squash = 1 + Math.sin(t * 7 + e.seed) * 0.08;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 + (squash - 1) * 0.6, 1 - (squash - 1) * 0.9);
    ctx.beginPath();
    ctx.moveTo(-r * 1.05, r * 0.7);
    ctx.quadraticCurveTo(-r * 1.15, -r * 0.35, 0, -r * 0.95);
    ctx.quadraticCurveTo(r * 1.15, -r * 0.35, r * 1.05, r * 0.7);
    ctx.quadraticCurveTo(0, r * 0.98, -r * 1.05, r * 0.7);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#8A94A8'); g.addColorStop(1, '#2A3142');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#141926'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.ellipse(-r * 0.36, -r * 0.42, r * 0.26, r * 0.14, -0.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#FDE047';
    ctx.beginPath(); ctx.arc(-r * 0.32, 0, r * 0.17, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.32, 0, r * 0.17, 0, 7); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(-r * 0.28, r * 0.02, r * 0.08, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.36, r * 0.02, r * 0.08, 0, 7); ctx.fill();
    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = Math.max(1.6, r * 0.16); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.64, -r * 0.3); ctx.lineTo(-r * 0.12, -r * 0.12);
    ctx.moveTo(r * 0.64, -r * 0.3); ctx.lineTo(r * 0.12, -r * 0.12);
    ctx.stroke();
    ctx.restore();
  }

  function drawDust(e, x, y, t) {
    const r = e.r;
    const w = Math.sin(t * 9 + e.seed) * 1.2;
    ctx.save();
    const parts = [[-0.6, 0.15, 0.78], [0.6, 0.15, 0.78], [0, -0.3, 0.95], [0, 0.32, 0.8]];
    ctx.fillStyle = '#8B6A3E';
    for (const p of parts) { ctx.beginPath(); ctx.arc(x + p[0] * r + w * 0.4, y + p[1] * r, p[2] * r + 1.6, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#E2C18B';
    for (const p of parts) { ctx.beginPath(); ctx.arc(x + p[0] * r + w * 0.4, y + p[1] * r, p[2] * r, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#EAD2A6';
    ctx.beginPath(); ctx.arc(x - r * 0.22 + w * 0.4, y - r * 0.36, r * 0.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#2B2118';
    ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.02, r * 0.13, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.28, y - r * 0.02, r * 0.13, 0, 7); ctx.fill();
    ctx.strokeStyle = '#2B2118'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r * 0.44, y - r * 0.24); ctx.lineTo(x - r * 0.16, y - r * 0.16);
    ctx.moveTo(x + r * 0.44, y - r * 0.24); ctx.lineTo(x + r * 0.16, y - r * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  function drawBoss(e, x, y, t, pal) {
    pal = pal || {};
    const r = e.r;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    const glowRGB = pal.glow || '255,90,60';
    const bodyA = pal.a || '#7C8494', bodyB = pal.b || '#3B4150';
    const eyeCol = pal.eye || '#FF5A47';
    const crownCol = pal.crown || '#FFC42E';
    ctx.save();
    const g0 = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 1.75);
    g0.addColorStop(0, 'rgba(' + glowRGB + ',' + (0.2 + 0.12 * pulse).toFixed(3) + ')');
    g0.addColorStop(1, 'rgba(' + glowRGB + ',0)');
    ctx.fillStyle = g0; ctx.beginPath(); ctx.arc(x, y, r * 1.75, 0, 7); ctx.fill();
    ctx.fillStyle = pal.horn || '#E8E2D2'; ctx.strokeStyle = '#3A3F49'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + s * r * 0.5, y - r * 0.66);
      ctx.lineTo(x + s * r * 0.95, y - r * 1.3);
      ctx.lineTo(x + s * r * 0.94, y - r * 0.48);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath();
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const rr = r * (0.86 + 0.12 * Math.sin(e.seed + i * 2.4));
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, bodyA); g.addColorStop(1, bodyB);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#20242D'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = 'rgba(30,34,42,.7)'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(x + r * 0.1, y - r * 0.7); ctx.lineTo(x - r * 0.05, y - r * 0.25); ctx.lineTo(x + r * 0.16, y + r * 0.02); ctx.stroke();
    ctx.save();
    ctx.shadowColor = eyeCol; ctx.shadowBlur = 10; ctx.fillStyle = eyeCol;
    ctx.beginPath(); ctx.ellipse(x - r * 0.36, y - r * 0.08, r * 0.17, r * 0.12, 0.25, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + r * 0.36, y - r * 0.08, r * 0.17, r * 0.12, -0.25, 0, 7); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#1C2029'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - r * 0.28, y + r * 0.3); ctx.quadraticCurveTo(x, y + r * 0.5, x + r * 0.28, y + r * 0.3); ctx.stroke();
    ctx.fillStyle = crownCol; ctx.strokeStyle = '#8A5A00'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.32, y - r * 1.16); ctx.lineTo(x - r * 0.36, y - r * 1.48); ctx.lineTo(x - r * 0.14, y - r * 1.3);
    ctx.lineTo(x, y - r * 1.54); ctx.lineTo(x + r * 0.14, y - r * 1.3); ctx.lineTo(x + r * 0.36, y - r * 1.48); ctx.lineTo(x + r * 0.32, y - r * 1.16);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    /* 최종 대왕: 왕관 보석 + 쌍검 장식 */
    if (pal.king) {
      ctx.fillStyle = '#EF4444'; ctx.beginPath(); ctx.arc(x, y - r * 1.28, r * 0.09, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x - r * 0.24, y - r * 1.28, r * 0.06, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + r * 0.24, y - r * 1.28, r * 0.06, 0, 7); ctx.fill();
      ctx.strokeStyle = '#FDE68A'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + sd * r * 0.9, y + r * 0.3); ctx.lineTo(x + sd * r * 1.25, y - r * 0.5); ctx.stroke(); }
    }
    ctx.restore();
  }

  /* ── v4: 신규 몬스터 드로잉 ── */
  function drawRunner(e, x, y, t) {
    const r = e.r;
    const p1 = posAt(e.dist), p2 = posAt(e.dist + 8);
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.strokeStyle = 'rgba(255,237,213,.85)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(-r * 1.5 - i * 6, -r * 0.45 + i * r * 0.45); ctx.lineTo(-r * 0.8 - i * 4, -r * 0.45 + i * r * 0.45); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(r * 1.35, 0); ctx.quadraticCurveTo(r * 0.4, -r * 0.95, -r * 0.8, -r * 0.6);
    ctx.quadraticCurveTo(-r * 1.3, 0, -r * 0.8, r * 0.6); ctx.quadraticCurveTo(r * 0.4, r * 0.95, r * 1.35, 0); ctx.closePath();
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#FDBA74'); g.addColorStop(1, '#EA580C');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#7C2D12'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#FDE68A'; ctx.strokeStyle = '#7C2D12'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-r * 0.1, -r * 0.7); ctx.lineTo(-r * 0.5, -r * 1.4); ctx.lineTo(r * 0.38, -r * 0.85); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFF7ED'; ctx.beginPath(); ctx.arc(r * 0.45, -r * 0.1, r * 0.28, 0, 7); ctx.fill();
    ctx.fillStyle = '#1C1917'; ctx.beginPath(); ctx.arc(r * 0.52, -r * 0.08, r * 0.14, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7C2D12'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(r * 0.72, r * 0.25); ctx.lineTo(r * 0.95, r * 0.12); ctx.stroke();
    ctx.restore();
  }
  function drawTanker(e, x, y, t) {
    const r = e.r;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + Math.PI / 6;
      const px = x + Math.cos(a) * r * 1.05, py = y + Math.sin(a) * r * 0.95;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#94A3B8'); g.addColorStop(1, '#334155');
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#1E293B'; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = 'rgba(226,232,240,.6)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x - r * 0.6, y - r * 0.1); ctx.lineTo(x + r * 0.6, y - r * 0.1); ctx.moveTo(x, y - r * 0.8); ctx.lineTo(x, y + r * 0.6); ctx.stroke();
    ctx.fillStyle = '#E2E8F0';
    for (const fr of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.4], [0.45, 0.4]]) {
      ctx.beginPath(); ctx.arc(x + fr[0] * r, y + fr[1] * r, r * 0.09, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#0F172A'; rrect(ctx, x - r * 0.42, y - r * 0.3, r * 0.84, r * 0.26, r * 0.1); ctx.fill();
    ctx.fillStyle = '#FDE047';
    ctx.beginPath(); ctx.arc(x - r * 0.2, y - r * 0.17, r * 0.08, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.2, y - r * 0.17, r * 0.08, 0, 7); ctx.fill();
    ctx.restore();
  }
  function drawSplitter(e, x, y, t) {
    const r = e.r;
    const sq = 1 + Math.sin(t * 6 + e.seed) * 0.07;
    ctx.save(); ctx.translate(x, y); ctx.scale(1, sq);
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.15);
    g.addColorStop(0, '#BBF7D0'); g.addColorStop(0.6, '#34D399'); g.addColorStop(1, '#047857');
    ctx.fillStyle = g; ctx.strokeStyle = '#065F46'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.08, r * 0.95, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.arc(-r * 0.42, r * 0.15, r * 0.34, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.42, r * 0.15, r * 0.34, 0, 7); ctx.fill();
    ctx.fillStyle = '#064E3B';
    ctx.beginPath(); ctx.arc(-r * 0.45, -r * 0.12, r * 0.11, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.45, -r * 0.12, r * 0.11, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(6,78,59,.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, -r * 0.85); ctx.lineTo(-r * 0.12, -r * 0.3); ctx.lineTo(r * 0.1, 0); ctx.lineTo(-r * 0.06, r * 0.4); ctx.stroke();
    ctx.restore();
  }
  function drawMini(e, x, y, t) {
    const r = e.r;
    const sq = 1 + Math.sin(t * 10 + e.seed) * 0.1;
    ctx.save(); ctx.translate(x, y); ctx.scale(1 + (sq - 1) * 0.5, 1 - (sq - 1));
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.4, 1, 0, 0, r * 1.2);
    g.addColorStop(0, '#D8B4FE'); g.addColorStop(1, '#7E22CE');
    ctx.fillStyle = g; ctx.strokeStyle = '#4C1D95'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.1, r * 0.95, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.05, r * 0.2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.3, -r * 0.05, r * 0.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#2E1065';
    ctx.beginPath(); ctx.arc(-r * 0.28, -r * 0.02, r * 0.1, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.32, -r * 0.02, r * 0.1, 0, 7); ctx.fill();
    ctx.restore();
  }
  function drawRegen(e, x, y, t) {
    const r = e.r;
    const pul = 0.5 + 0.5 * Math.sin(t * 4 + e.seed);
    ctx.save();
    const gl = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.6);
    gl.addColorStop(0, 'rgba(74,222,128,' + (0.22 + 0.16 * pul).toFixed(3) + ')');
    gl.addColorStop(1, 'rgba(74,222,128,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 0.85, y - r * 0.1); ctx.lineTo(x + r * 0.5, y + r * 0.95);
    ctx.lineTo(x - r * 0.5, y + r * 0.95); ctx.lineTo(x - r * 0.85, y - r * 0.1); ctx.closePath();
    const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    g.addColorStop(0, '#A7F3D0'); g.addColorStop(1, '#059669');
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#065F46'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x, y + r * 0.9); ctx.moveTo(x - r * 0.8, y - r * 0.1); ctx.lineTo(x + r * 0.8, y - r * 0.1); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.1, r * 0.14, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.25, y - r * 0.1, r * 0.14, 0, 7); ctx.fill();
    const py = y - r * 1.5 - ((t * 14 + e.seed * 9) % 10) * 0.4;
    ctx.strokeStyle = '#BBF7D0'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + r * 0.9, py - 4); ctx.lineTo(x + r * 0.9, py + 4); ctx.moveTo(x + r * 0.9 - 4, py); ctx.lineTo(x + r * 0.9 + 4, py); ctx.stroke();
    ctx.restore();
  }
  function drawShieldGolem(e, x, y, t) {
    const r = e.r;
    ctx.save();
    rrect(ctx, x - r * 0.8, y - r * 0.75, r * 1.6, r * 1.55, r * 0.35);
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#CBD5E1'); g.addColorStop(1, '#475569');
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#0F172A'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.1, r * 0.16, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.28, y - r * 0.1, r * 0.16, 0, 7); ctx.fill();
    ctx.strokeStyle = '#1E293B'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - r * 0.25, y + r * 0.3); ctx.lineTo(x + r * 0.25, y + r * 0.3); ctx.stroke();
    ctx.fillStyle = '#64748B';
    rrect(ctx, x - r * 0.75, y + r * 0.7, r * 0.55, r * 0.3, 3); ctx.fill();
    rrect(ctx, x + r * 0.2, y + r * 0.7, r * 0.55, r * 0.3, 3); ctx.fill();
    ctx.restore();
  }
  const ELEM_MOB_STYLE = {
    ember: ['#FCA5A5', '#B91C1C', '#7F1D1D'],
    tide:  ['#93C5FD', '#1D4ED8', '#1E3A8A'],
    frost: ['#E0F2FE', '#0284C7', '#075985'],
    volt:  ['#FEF08A', '#CA8A04', '#713F12'],
    shade: ['#E9D5FF', '#6D28D9', '#312E81']
  };
  function drawElemMob(e, x, y, t) {
    const st = ELEM_MOB_STYLE[e.kind] || ELEM_MOB_STYLE.ember;
    const r = e.r;
    const bobA = Math.sin(t * 6 + e.seed) * 0.5;
    ctx.save();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.15, x, y, r * 1.2);
    g.addColorStop(0, st[0]); g.addColorStop(0.65, st[1]); g.addColorStop(1, st[2]);
    ctx.fillStyle = g; ctx.strokeStyle = st[2]; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y, r * 1.02, r * 0.98 + bobA * 0.4, 0, 0, 7); ctx.fill(); ctx.stroke();
    /* 원소 문양 (머리 위) */
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    if (e.kind === 'ember') { ctx.beginPath(); ctx.moveTo(x, y - r * 1.55); ctx.quadraticCurveTo(x + r * 0.45, y - r * 1.05, x, y - r * 0.85); ctx.quadraticCurveTo(x - r * 0.45, y - r * 1.05, x, y - r * 1.55); ctx.fill(); }
    else if (e.kind === 'tide') { ctx.beginPath(); ctx.moveTo(x, y - r * 1.6); ctx.quadraticCurveTo(x + r * 0.5, y - r * 1.0, x, y - r * 0.82); ctx.quadraticCurveTo(x - r * 0.5, y - r * 1.0, x, y - r * 1.6); ctx.fill(); }
    else if (e.kind === 'frost') { for (let i = 0; i < 3; i++) { ctx.save(); ctx.translate(x, y - r * 1.25); ctx.rotate(i * Math.PI / 3); ctx.fillRect(-r * 0.42, -r * 0.07, r * 0.84, r * 0.14); ctx.restore(); } }
    else if (e.kind === 'volt') { ctx.beginPath(); ctx.moveTo(x + r * 0.15, y - r * 1.62); ctx.lineTo(x - r * 0.22, y - r * 1.2); ctx.lineTo(x + r * 0.05, y - r * 1.2); ctx.lineTo(x - r * 0.15, y - r * 0.82); ctx.lineTo(x + r * 0.3, y - r * 1.3); ctx.lineTo(x, y - r * 1.3); ctx.closePath(); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(x, y - r * 1.2, r * 0.3, 0.5, Math.PI * 2 - 0.5); ctx.lineTo(x + r * 0.12, y - r * 1.55); ctx.closePath(); ctx.fill(); }
    /* eyes */
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(x - r * 0.32, y - r * 0.05, r * 0.24, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.32, y - r * 0.05, r * 0.24, 0, 7); ctx.fill();
    ctx.fillStyle = st[2];
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.03, r * 0.12, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.34, y - r * 0.03, r * 0.12, 0, 7); ctx.fill();
    ctx.restore();
  }
  function drawShieldRing(e, x, y, t) {
    if (!(e.shieldHp > 0)) return;
    const pct = clamp(e.shieldHp / (e.shieldMax || 1), 0, 1);
    ctx.save();
    ctx.strokeStyle = 'rgba(56,189,248,' + (0.5 + 0.4 * pct).toFixed(2) + ')';
    ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, e.r + 6.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,242,254,.42)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(x, y, e.r + 10, 0, 7); ctx.stroke();
    ctx.restore();
  }
  function drawGimShieldBubble(e, x, y, t) {
    if (e.gim !== 'shield' || !(e.shieldHp > 0)) return;
    const pct = clamp(e.shieldHp / (e.shieldMax || 1), 0, 1);
    const pul = 0.5 + 0.5 * Math.sin(t * 4 + e.seed);
    const r = e.r + 12 + pul * 1.5;
    ctx.save();
    ctx.fillStyle = 'rgba(56,189,248,' + (0.10 + 0.14 * pct).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(186,230,253,' + (0.55 + 0.35 * pct).toFixed(2) + ')'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    /* 회전하는 하이라이트 호 */
    const a0 = t * 1.8 + e.seed;
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, r, a0, a0 + 0.55); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r, a0 + Math.PI, a0 + Math.PI + 0.55); ctx.stroke();
    ctx.restore();
  }
  function drawAffinityBadges(e, x, y) {
    if (!e.weak && !e.resist) return;
    const ECOL = { fire: '#EF4444', water: '#2563EB', grass: '#16A34A', lightning: '#EAB308', ice: '#7C3AED', light: '#FACC15', dark: '#7C3AED' };
    const EN = { fire: '불', water: '물', grass: '풀', lightning: '번개', ice: '얼음', light: '빛', dark: '어둠' };
    ctx.save();
    ctx.font = '700 8px Pretendard, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (e.weak) {
      const pw = 26, ph = 11, bx = x - pw / 2, by = y - e.r - 24;
      rrect(ctx, bx, by, pw, ph, 4); ctx.fillStyle = ECOL[e.weak] || '#64748B'; ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(EN[e.weak] + '약', x, by + 6);
    }
    if (e.resist) {
      const pw = 26, ph = 11, bx = x - pw / 2, by = y - e.r - 37;
      rrect(ctx, bx, by, pw, ph, 4); ctx.fillStyle = 'rgba(30,41,59,.82)'; ctx.fill();
      ctx.fillStyle = ECOL[e.resist] || '#E2E8F0'; ctx.fillText(EN[e.resist] + '저', x, by + 6);
    }
    ctx.restore();
  }

  function drawVineWrap(x, y, r, t, seed) {
    ctx.save();
    ctx.strokeStyle = '#16A34A'; ctx.lineWidth = Math.max(2, r * 0.16); ctx.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      const a0 = seed + k * 1.9 + Math.sin(t * 5 + k) * 0.2;
      ctx.beginPath();
      ctx.ellipse(x, y + 2, r + 4, (r + 4) * (0.42 + 0.1 * k), a0, k * 1.2, k * 1.2 + Math.PI * 1.15);
      ctx.stroke();
      const lx = x + Math.cos(a0 + 2.2) * (r + 4), ly = y + Math.sin(a0 + 2.2) * (r + 4) * 0.45 + 2;
      drawLeafDot(lx, ly, 3.2 + r * 0.08, a0);
    }
    ctx.restore();
  }

  function drawEnemy(e, t) {
    if (e.dead) return;
    const big = KIND[e.kind] && KIND[e.kind].boss;
    const bob = big ? Math.sin(t * 2.4 + e.seed) * 1.2 : Math.sin(t * 5.5 + e.seed) * 1.4;
    const x = e.x, y = e.y + bob;
    ctx.save();
    ctx.fillStyle = 'rgba(40,25,10,.22)';
    ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r * 0.82, e.r * 0.95, e.r * 0.42, 0, 0, 7); ctx.fill();
    ctx.restore();
    /* v5: 피격 순간 살쩍 움찔(스쿼시 팝) */
    ctx.save();
    if (e.hitPop > 0) {
      const pop = 1 + Math.min(0.16, e.hitPop * 0.85);
      ctx.translate(x, y); ctx.scale(pop, pop); ctx.translate(-x, -y);
    }
    if (e.burnT > 0) {
      ctx.save();
      const fg = ctx.createRadialGradient(x, y, e.r * 0.2, x, y, e.r * 1.6);
      fg.addColorStop(0, 'rgba(251,146,60,.5)'); fg.addColorStop(1, 'rgba(251,146,60,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(x, y, e.r * 1.6, 0, 7); ctx.fill();
      ctx.restore();
    }
    if (e.kind === 'rock') drawRock(e, x, y);
    else if (e.kind === 'slime') drawShadowSlime(e, x, y, t);
    else if (e.kind === 'dust') drawDust(e, x, y, t);
    else if (e.kind === 'runner') drawRunner(e, x, y, t);
    else if (e.kind === 'tanker') drawTanker(e, x, y, t);
    else if (e.kind === 'splitter') drawSplitter(e, x, y, t);
    else if (e.kind === 'mini') drawMini(e, x, y, t);
    else if (e.kind === 'regen') drawRegen(e, x, y, t);
    else if (e.kind === 'shield') drawShieldGolem(e, x, y, t);
    else if (ELEM_MOB_STYLE[e.kind]) drawElemMob(e, x, y, t);
    else if (e.kind === 'midboss1') drawBoss(e, x, y, t, { a: '#A8B3C5', b: '#4B5563', eye: '#FBBF24', glow: '148,163,184', horn: '#E2E8F0' });
    else if (e.kind === 'midboss2') drawBoss(e, x, y, t, { a: '#6EE7B7', b: '#065F46', eye: '#F0FDF4', glow: '52,211,153', horn: '#D1FAE5', crown: '#34D399' });
    else if (e.kind === 'midboss3') drawBoss(e, x, y, t, { a: '#7DD3FC', b: '#1E3A8A', eye: '#E0F2FE', glow: '56,189,248', horn: '#BAE6FD', crown: '#60A5FA' });
    else if (e.kind === 'king') drawBoss(e, x, y, t, { a: '#FCA5A5', b: '#991B1B', eye: '#FEF08A', glow: '255,90,90', horn: '#FEE2E2', crown: '#FFD84D', king: true });
    else if (e.kind === 'king2') drawBoss(e, x, y, t, { a: '#C084FC', b: '#3B0764', eye: '#F0ABFC', glow: '168,85,247', horn: '#E9D5FF', crown: '#E879F9', king: true });
    else if (e.kind === 'king3') drawBoss(e, x, y, t, { a: '#7DD3FC', b: '#0C4A6E', eye: '#FDE047', glow: '14,165,233', horn: '#BAE6FD', crown: '#FDE047', king: true });
    else drawBoss(e, x, y, t);
    drawShieldRing(e, x, y, t);
    drawGimShieldBubble(e, x, y, t);
    if (e.hitFlash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.62, e.hitFlash * 3.8);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(x, y, e.r * 1.0, 0, 7); ctx.fill();
      ctx.globalAlpha = Math.min(0.9, e.hitFlash * 6);
      ctx.strokeStyle = '#FFF7CC'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, e.r * 1.06, 0, 7); ctx.stroke();
      ctx.restore();
    }
    if (e.rootT > 0) drawVineWrap(x, y, e.r, t, e.seed);
    if (e.superT > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(103,232,249,.9)'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.lineDashOffset = -t * 30;
      ctx.beginPath(); ctx.arc(x, y, e.r + 7, 0, 7); ctx.stroke();
      ctx.restore();
    }
    if (e.slowT > 0) {
      ctx.save();
      ctx.strokeStyle = e.rootT > 0 ? 'rgba(74,222,128,.95)' : 'rgba(125,211,252,.95)'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(x, y + 2, e.r + 4, 0, 7); ctx.stroke();
      ctx.restore();
    }
    if (!big) {
      const w = Math.max(20, e.r * 2.2), h = 4.2;
      const bx = x - w / 2, by = y - e.r - 9;
      const pct = clamp(e.hp / e.maxHp, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(25,16,8,.55)'; rrect(ctx, bx - 1, by - 1, w + 2, h + 2, 3); ctx.fill();
      /* 몬스터 종류별 HP 바 색 */
      let col = pct > 0.5 ? '#6EE76E' : (pct > 0.25 ? '#FFD23F' : '#FF6B6B');
      if (e.shieldHp > 0) col = '#38BDF8';
      else if (e.armor > 0) col = '#94A3B8';
      else if (e.regRate > 0) col = '#34D399';
      else if (e.weak) col = '#FDE047';
      ctx.fillStyle = col;
      rrect(ctx, bx, by, Math.max(2, w * pct), h, 2); ctx.fill();
      if (e.shieldHp > 0 && e.shieldMax > 0) {
        ctx.fillStyle = 'rgba(224,242,254,.9)';
        rrect(ctx, bx, by, Math.max(2, w * clamp(e.shieldHp / e.shieldMax, 0, 1)), h * 0.45, 2); ctx.fill();
      }
      ctx.restore();
      drawAffinityBadges(e, x, y);
    }
    ctx.restore();
  }
  function drawEnemies(t) {
    for (const e of S.enemies) drawEnemy(e, t);
  }

  /* ── 이펙트 ── */
  function drawBoltLine(x1, y1, x2, y2, color, lw, glow, jag, seed, k) {
    const rng = mulberry32(Math.floor(seed * 100000) + 7);
    const n = 7;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const pts = [[x1, y1]];
    for (let i = 1; i < n; i++) {
      const tt = i / n;
      const off = (rng() - 0.5) * 2 * jag;
      pts.push([x1 + dx * tt + nx * off, y1 + dy * tt + ny * off]);
    }
    pts.push([x2, y2]);
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.shadowColor = color; ctx.shadowBlur = glow || 8;
    ctx.strokeStyle = color; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = Math.max(1.2, lw * 0.42); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.restore();
  }

  function drawMeteor(e, k, t) {
    const prog = 1 - k;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.5 * prog;
    ctx.strokeStyle = '#EF4444'; ctx.lineWidth = 3.5; ctx.setLineDash([9, 6]); ctx.lineDashOffset = -t * 30;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.55 + 0.45 * prog), 0, 7); ctx.stroke();
    ctx.setLineDash([]);
    const rg = ctx.createRadialGradient(e.x, e.y, 4, e.x, e.y, e.r);
    rg.addColorStop(0, 'rgba(251,146,60,' + (0.25 + 0.35 * prog).toFixed(3) + ')'); rg.addColorStop(1, 'rgba(251,146,60,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill();
    ctx.restore();
    // falling meteor
    const sx = e.x + 80 * (1 - prog), sy = e.y - 330 * (1 - prog);
    ctx.save();
    const ang = Math.atan2(e.y - sy, e.x - sx);
    const grad = ctx.createLinearGradient(sx, sy, sx - Math.cos(ang) * 90, sy - Math.sin(ang) * 90);
    grad.addColorStop(0, 'rgba(255,200,80,.95)'); grad.addColorStop(0.4, 'rgba(249,115,22,.55)'); grad.addColorStop(1, 'rgba(249,115,22,0)');
    ctx.strokeStyle = grad; ctx.lineWidth = 20; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - Math.cos(ang) * 90, sy - Math.sin(ang) * 90); ctx.stroke();
    const og = ctx.createRadialGradient(sx - 5, sy - 5, 2, sx, sy, 20);
    og.addColorStop(0, '#FFFFFF'); og.addColorStop(0.35, '#FDE047'); og.addColorStop(0.7, '#F97316'); og.addColorStop(1, '#B91C1C');
    ctx.fillStyle = og; ctx.beginPath(); ctx.arc(sx, sy, 19, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7F1D1D'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();
  }

  function drawVinesEffect(e, k, t) {
    const r = e.r;
    const grow = Math.min(1, (1 - k) * 3.2);
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 2.5);
    ctx.strokeStyle = '#16A34A'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(e.x, e.y, r * grow, r * grow * 0.86, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#86EFAC'; ctx.lineWidth = 1.8; ctx.setLineDash([6, 6]); ctx.lineDashOffset = t * 20;
    ctx.beginPath(); ctx.ellipse(e.x, e.y, r * grow * 0.8, r * grow * 0.68, 0, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + t * 0.8;
      const bx = e.x + Math.cos(a) * r * 0.85 * grow, by = e.y + Math.sin(a) * r * 0.72 * grow;
      ctx.strokeStyle = '#15803D'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by + 8);
      ctx.bezierCurveTo(bx + Math.cos(a + 1.3) * 12, by - 10, bx + Math.cos(a + 2.4) * 8, by - 22, bx + Math.cos(a + 3.3) * 12, by - 30);
      ctx.stroke();
      drawLeafDot(bx + Math.cos(a + 3.3) * 12, by - 30, 4, a);
    }
    ctx.restore();
  }

  function drawNova(e, k, t) {
    const prog = 1 - k;
    const rad = e.r * (0.25 + 0.75 * (1 - Math.pow(1 - prog, 2)));
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.6);
    const rg = ctx.createRadialGradient(e.x, e.y, 4, e.x, e.y, rad);
    rg.addColorStop(0, 'rgba(233,213,255,.5)'); rg.addColorStop(0.7, 'rgba(167,139,250,.22)'); rg.addColorStop(1, 'rgba(167,139,250,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, 7); ctx.fill();
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5 + 0.3;
      const rr = rad * (0.92 + 0.08 * Math.sin(i * 2.1));
      ctx.save();
      ctx.translate(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr * 0.9);
      ctx.rotate(a + t * 2);
      ctx.fillStyle = i % 2 ? '#E9D5FF' : '#C4B5FD'; ctx.strokeStyle = '#4C1D95'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(4, 0); ctx.lineTo(0, 7); ctx.lineTo(-4, 0); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 - t * 0.7;
      drawSnowflake(e.x + Math.cos(a) * rad * 0.62, e.y + Math.sin(a) * rad * 0.55, 5.5, '#FFFFFF');
    }
    ctx.restore();
  }

  function drawVoidNova(e, k, t) {
    const prog = 1 - k;
    const rad = e.r * (0.3 + 0.7 * (1 - Math.pow(1 - prog, 2)));
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.6);
    const rg = ctx.createRadialGradient(e.x, e.y, 3, e.x, e.y, rad);
    rg.addColorStop(0, 'rgba(192,38,211,.55)'); rg.addColorStop(0.55, 'rgba(30,27,75,.5)'); rg.addColorStop(1, 'rgba(30,27,75,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, 7); ctx.fill();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + t * 2.4;
      const px = e.x + Math.cos(a) * rad * 0.82, py = e.y + Math.sin(a) * rad * 0.82;
      ctx.save(); ctx.translate(px, py); ctx.rotate(a + Math.PI / 2);
      ctx.strokeStyle = '#F0ABFC'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 9, -1.0, 1.0); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawEffects(t) {
    for (const e of S.effects) {
      const k = clamp(e.life / e.max, 0, 1);
      ctx.save();
      if (e.kind === 'ring') {
        const p = 1 - k;
        const rad = 8 + (e.maxR - 8) * (1 - Math.pow(1 - p, 2));
        ctx.strokeStyle = e.color; ctx.lineWidth = e.lw || 3;
        ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(1, rad), 0, 7);
        if (e.lw >= 5) {
          ctx.globalAlpha = k * 0.3; ctx.lineWidth = (e.lw || 3) * 2.4; ctx.stroke();
          ctx.globalAlpha = k; ctx.lineWidth = e.lw || 3;
        } else ctx.globalAlpha = k;
        ctx.stroke();
      } else if (e.kind === 'shard') {
        ctx.translate(e.x, e.y); ctx.rotate(e.ang);
        ctx.globalAlpha = k;
        const sl = e.big ? 1.25 : 1;
        ctx.strokeStyle = '#DDD6FE'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 0, (15 + (1 - k) * 6) * sl, -1.0, 0.9); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(0, 0, (15 + (1 - k) * 6) * sl, -0.9, 0.8); ctx.stroke();
        ctx.fillStyle = '#C4B5FD'; ctx.strokeStyle = '#4C1D95'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(14 * sl, 0); ctx.lineTo(6 * sl, -5 * sl); ctx.lineTo(-4 * sl, 0); ctx.lineTo(6 * sl, 5 * sl); ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (e.kind === 'bolt') {
        drawBoltLine(e.x1, e.y1, e.x2, e.y2, e.color, e.lw, e.glow, e.jag, e.seed, k);
      } else if (e.kind === 'ray') {
        const lw = e.lw * (e.big ? (0.7 + 0.5 * (1 - k)) : 1);
        ctx.globalAlpha = Math.min(1, k * 1.8);
        ctx.lineCap = 'round';
        ctx.strokeStyle = hexA(e.color, 0.35); ctx.lineWidth = lw * (e.big ? 2.6 : 1.8);
        ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke();
        if (e.big) { ctx.strokeStyle = hexA(e.color, 0.22); ctx.lineWidth = lw * 1.8; ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke(); }
        ctx.strokeStyle = e.color; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke();
        ctx.strokeStyle = e.core; ctx.lineWidth = Math.max(2, lw * 0.4);
        ctx.beginPath(); ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); ctx.stroke();
      } else if (e.kind === 'voidslash') {
        ctx.translate(e.x, e.y); ctx.rotate(e.ang);
        ctx.globalAlpha = k;
        const sl = e.big ? 1.3 : 1;
        ctx.strokeStyle = '#C026D3'; ctx.lineWidth = 7 * sl; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 0, 17 * sl, -1.05, 0.95); ctx.stroke();
        ctx.strokeStyle = '#F0ABFC'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.arc(0, 0, 17 * sl, -0.95, 0.85); ctx.stroke();
        ctx.fillStyle = '#1E1B4B'; ctx.strokeStyle = '#F0ABFC'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(20 * sl, -2); ctx.quadraticCurveTo(9 * sl, -9 * sl, -2, 0); ctx.quadraticCurveTo(9 * sl, 9 * sl, 20 * sl, 2); ctx.quadraticCurveTo(12 * sl, 0, 20 * sl, -2);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (e.kind === 'pillar') {
        const a = k;
        const g2 = ctx.createLinearGradient(e.x - 48, 0, e.x + 48, 0);
        g2.addColorStop(0, 'rgba(255,214,64,0)'); g2.addColorStop(0.5, 'rgba(255,214,64,' + (0.55 * a).toFixed(3) + ')'); g2.addColorStop(1, 'rgba(255,214,64,0)');
        ctx.fillStyle = g2; ctx.fillRect(e.x - 48, 0, 96, H);
        const g = ctx.createLinearGradient(e.x - 24, 0, e.x + 24, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.3, hexA(e.hi, 0.8 * a));
        g.addColorStop(0.5, 'rgba(255,255,255,' + (0.95 * a).toFixed(3) + ')');
        g.addColorStop(0.7, hexA(e.hi, 0.8 * a));
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(e.x - 24, 0, 48, H);
        const rr = 70 + (1 - k) * 60;
        const rg = ctx.createRadialGradient(e.x, e.y, 2, e.x, e.y, rr);
        rg.addColorStop(0, 'rgba(255,246,200,' + (0.85 * a).toFixed(3) + ')');
        rg.addColorStop(0.5, hexA(e.color, 0.4 * a));
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(e.x, e.y, rr, 0, 7); ctx.fill();
      } else if (e.kind === 'meteor') {
        drawMeteor(e, k, t);
      } else if (e.kind === 'wave') {
        const rad = e.curR || e.r0;
        ctx.globalAlpha = Math.min(1, k * 1.5);
        ctx.fillStyle = 'rgba(96,165,250,.14)';
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(125,211,252,.75)'; ctx.lineWidth = 14;
        ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(1, rad - 5), 0, 7); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(1, rad), 0, 7); ctx.stroke();
      } else if (e.kind === 'vines') {
        drawVinesEffect(e, k, t);
      } else if (e.kind === 'nova') {
        drawNova(e, k, t);
      } else if (e.kind === 'voidnova') {
        drawVoidNova(e, k, t);
      } else if (e.kind === 'steam') {
        const p = 1 - k;
        const rad = 10 + e.r * (1 - Math.pow(1 - p, 2));
        ctx.globalAlpha = k;
        ctx.strokeStyle = 'rgba(224,242,254,.95)'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad, 0, 7); ctx.stroke();
        ctx.strokeStyle = 'rgba(125,211,252,.9)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(e.x, e.y, rad * 0.72, 0, 7); ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3 + 0.4;
          ctx.fillStyle = 'rgba(255,255,255,' + (0.7 * k).toFixed(2) + ')';
          ctx.beginPath(); ctx.arc(e.x + Math.cos(a) * rad * 0.8, e.y + Math.sin(a) * rad * 0.8 - p * 10, 7 - p * 3, 0, 7); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawProjectiles(t) {
    for (const p of S.projectiles) {
      const gs = p.gs || 1;
      ctx.save();
      if (p.style === 'droplet') {
        ctx.translate(p.x, p.y); ctx.rotate(p.angle); ctx.scale(gs, gs);
        ctx.fillStyle = 'rgba(147,197,253,.4)';
        ctx.beginPath(); ctx.ellipse(-10, 0, 9, 3.4, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#2563EB'; ctx.strokeStyle = '#1E3A8A'; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(9, 0); ctx.quadraticCurveTo(0, -6.4, -6, 0); ctx.quadraticCurveTo(0, 6.4, 9, 0); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#BFDBFE';
        ctx.beginPath(); ctx.arc(-1, -1.6, 1.6, 0, 7); ctx.fill();
      } else if (p.style === 'leaf') {
        ctx.translate(p.x, p.y); ctx.rotate(p.spin); ctx.scale(gs, gs);
        ctx.fillStyle = '#16A34A'; ctx.strokeStyle = '#14532D'; ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -9); ctx.quadraticCurveTo(7.5, 0, 0, 9); ctx.quadraticCurveTo(-7.5, 0, 0, -9); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#86EFAC'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(0, 7); ctx.stroke();
      } else if (p.style === 'fireball') {
        const gr = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 15 * gs);
        gr.addColorStop(0, 'rgba(253,224,71,.85)'); gr.addColorStop(0.5, 'rgba(249,115,22,.45)'); gr.addColorStop(1, 'rgba(239,68,68,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y, 15 * gs, 0, 7); ctx.fill();
        ctx.translate(p.x, p.y); ctx.rotate(p.angle); ctx.scale(gs, gs);
        ctx.fillStyle = '#F97316'; ctx.strokeStyle = '#7F1D1D'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.quadraticCurveTo(8, -7, 0, -7); ctx.quadraticCurveTo(-9, -6, -7, 0); ctx.quadraticCurveTo(-9, 6, 0, 7); ctx.quadraticCurveTo(8, 7, 10, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FDE047'; ctx.beginPath(); ctx.arc(0, 0, 3.8, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawStarShape(x, y, r, rot) {
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 === 0 ? r : r * 0.4;
      const a = (i * Math.PI) / 4 + (rot || 0);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawParticles() {
    for (const p of S.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      if (p.shape === 'rect') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
      } else if (p.shape === 'star') {
        ctx.fillStyle = p.color;
        ctx.beginPath(); drawStarShape(p.x, p.y, p.size * 1.5, p.rot); ctx.fill();
      } else if (p.shape === 'coin') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        const r = p.size * 1.5;
        ctx.scale(Math.max(0.25, Math.abs(Math.cos(p.rot * 1.8))), 1);
        ctx.fillStyle = '#FFC42E'; ctx.strokeStyle = '#B45309'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#FFF3B0';
        ctx.beginPath(); ctx.arc(-r * 0.25, -r * 0.25, r * 0.35, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, 7); ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawFloaters() {
    for (const f of S.floaters) {
      const k = clamp(f.life / f.max, 0, 1);
      const a = Math.min(1, k * 2.6);
      const yy = f.y - (1 - k) * 24;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = '400 ' + f.size + 'px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      /* v5: 화면 가장자리에서 숫자가 잘리지 않도록 안쪽으로 자동 보정 (팝 확대 배율 포함) */
      const tw = ctx.measureText(f.text).width;
      const popS = f.pop ? 1 + 0.38 * Math.max(0, (k - 0.72) / 0.28) : 1;
      const leftExt = (tw / 2 + (f.crown ? f.size * 0.95 : f.size * 0.25)) * popS + 3;
      const rightExt = (tw / 2 + (f.crown ? f.size * 0.25 : f.size * 0.25)) * popS + 3;
      const clampX = (W - rightExt >= leftExt) ? clamp(f.x, leftExt, W - rightExt) : f.x;
      /* v5: 크리티컬·EX 숫자는 등장 순간 살짝 튀어오르는 팝 (보정된 중심 기준으로 확대) */
      if (popS !== 1) {
        ctx.translate(clampX, yy); ctx.scale(popS, popS); ctx.translate(-clampX, -yy);
      }
      let tx = clampX;
      if (f.crown) {
        drawCrown(ctx, clampX - tw / 2 - f.size * 0.42, yy, f.size * 0.8, f.size * 0.62, '#FFE066', '#92400E', 1.6);
        tx = clampX + f.size * 0.25;
      }
      ctx.lineWidth = f.bold ? Math.max(5, f.size * 0.3) : 4;
      ctx.strokeStyle = f.bold ? 'rgba(60,30,4,.88)' : 'rgba(30,18,6,.78)';
      ctx.strokeText(f.text, tx, yy);
      ctx.fillStyle = f.color; ctx.fillText(f.text, tx, yy);
      ctx.restore();
    }
  }

  function drawDragGhost(t) {
    if (!S.drag) return;
    const d = S.drag;
    const u = S.board[d.from];
    if (!u) return;
    if (d.over >= 0) {
      const tp = tileXY(d.over);
      ctx.save();
      rrect(ctx, tp.x - 3, tp.y - 3, TILE + 6, TILE + 6, 15);
      ctx.lineWidth = 3;
      ctx.strokeStyle = d.mode === 'merge' ? '#16A34A' : (d.mode === 'move' ? '#4F46E5' : '#EF4444');
      ctx.fillStyle = d.mode === 'merge' ? 'rgba(74,222,128,.22)' : (d.mode === 'move' ? 'rgba(79,70,229,.12)' : 'rgba(239,68,68,.12)');
      ctx.fill();
      if (d.mode === 'merge') { ctx.shadowColor = '#4ADE80'; ctx.shadowBlur = 12; }
      ctx.stroke();
      ctx.restore();
      if (d.mode === 'merge') {
        ctx.save();
        ctx.font = '400 13px Jua, Pretendard, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.strokeText('합성!', tp.x + TILE / 2, tp.y - 1);
        ctx.fillStyle = '#15803D'; ctx.fillText('합성!', tp.x + TILE / 2, tp.y - 1);
        ctx.restore();
      }
    }
    ctx.save();
    ctx.fillStyle = 'rgba(30,18,8,.25)';
    ctx.beginPath(); ctx.ellipse(d.x, d.y + 22, 20, 7, 0, 0, 7); ctx.fill();
    ctx.restore();
    if (u.mythic) drawMythicSpriteOn(ctx, u.mythic, u.type, d.x, d.y - 4, TILE * 0.98, t, 0.95, currentSkin());
    else drawSlimeSpriteOn(ctx, u.type, u.grade, d.x, d.y - 4, TILE * 0.9, t, 0.95, currentSkin());
  }

  function drawCutin(b) {
    const k = clamp(b.t / b.life, 0, 1);
    const p = 1 - k;
    const slide = Math.min(1, p * 9);
    const fade = Math.min(1, k * 7);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(W / 2, H * 0.46);
    ctx.rotate(-0.09);
    const off = (1 - slide) * W * 1.15;
    const bw = W * 1.6, bh = 88;
    const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
    g.addColorStop(0, 'rgba(12,10,40,.94)');
    g.addColorStop(0.5, 'rgba(40,16,84,.96)');
    g.addColorStop(1, 'rgba(12,10,40,.94)');
    ctx.fillStyle = g;
    ctx.fillRect(-bw / 2 + off, -bh / 2, bw, bh);
    ctx.strokeStyle = b.colors[0]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-bw / 2 + off, -bh / 2); ctx.lineTo(bw / 2 + off, -bh / 2); ctx.stroke();
    ctx.strokeStyle = b.colors[1];
    ctx.beginPath(); ctx.moveTo(-bw / 2 + off, bh / 2); ctx.lineTo(bw / 2 + off, bh / 2); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.font = '400 12px Jua, Pretendard, sans-serif';
    ctx.fillStyle = '#FFE066';
    ctx.fillText('★ EX FUSION ★', off, -bh / 2 + 13);
    ctx.font = '400 36px Jua, Pretendard, sans-serif';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,6,26,.95)';
    ctx.strokeText(b.name, off, -4);
    const tg = ctx.createLinearGradient(0, -22, 0, 14);
    tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(0.5, b.colors[0]); tg.addColorStop(1, b.colors[1]);
    ctx.fillStyle = tg; ctx.fillText(b.name, off, -4);
    ctx.font = '400 16px Jua, Pretendard, sans-serif';
    ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(10,6,26,.95)';
    const st = b.title + ' · ' + b.sub;
    ctx.strokeText(st, off, bh / 2 - 15);
    ctx.fillStyle = '#FFF7D6'; ctx.fillText(st, off, bh / 2 - 15);
    for (let i = 0; i < 6; i++) {
      const sx = -bw * 0.36 + i * (bw * 0.72 / 5);
      drawSparkle(ctx, sx + off, (i % 2 ? 1 : -1) * (bh / 2 - 8), 7 + Math.sin(k * 20 + i) * 2, k * 12 + i, i % 2 ? b.colors[0] : '#FFFFFF');
    }
    ctx.restore();
  }

  function drawTopOverlays() {
    const t = S.time;
    /* ── 보스: 분절(세그먼트) HP 바 + 지연 감소 고스트 (v5: 굵기·왕관·격노 강조) ── */
    if (S.boss && !S.boss.dead) {
      const e = S.boss;
      const w = 232, x = (W - w) / 2, y = BOSS_Y + 1;
      const pct = clamp(e.hp / e.maxHp, 0, 1);
      const ghost = clamp(S.bossGhost === undefined ? pct : S.bossGhost, pct, 1);
      const enraged = pct <= 0.25;
      ctx.save();
      ctx.fillStyle = 'rgba(20,14,40,.82)';
      rrect(ctx, x - 4, y - 5, w + 8, 28, 13); ctx.fill();
      ctx.strokeStyle = enraged ? '#FF6B5E' : 'rgba(255,196,46,.65)'; ctx.lineWidth = enraged ? 2 + Math.sin(t * 12) * 0.6 : 1.6; rrect(ctx, x - 4, y - 5, w + 8, 28, 13); ctx.stroke();
      drawCrown(ctx, x - 17, y + 2, 15, 11, enraged ? '#FF6B5E' : '#FFD84D', '#7A3E00', 1.4);
      const segs = 12, gap = 2, bh = 18;
      const segW = (w - gap * (segs - 1)) / segs;
      const gg = ctx.createLinearGradient(x, y, x + w, y);
      if (enraged) { gg.addColorStop(0, '#FF2D2D'); gg.addColorStop(1, '#FF7A18'); }
      else { gg.addColorStop(0, '#FF5A47'); gg.addColorStop(1, '#FFB020'); }
      for (let i = 0; i < segs; i++) {
        const sx = x + i * (segW + gap);
        const f = clamp(pct * segs - i, 0, 1);
        const gf = clamp(ghost * segs - i, 0, 1);
        rrect(ctx, sx, y, segW, bh, 4);
        ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fill();
        if (gf > 0) {
          rrect(ctx, sx, y, segW * gf, bh, 4);
          ctx.fillStyle = 'rgba(255,236,180,.78)'; ctx.fill();
        }
        if (f > 0) {
          rrect(ctx, sx, y, Math.max(2, segW * f), bh, 4);
          ctx.fillStyle = gg; ctx.fill();
        }
      }
      ctx.font = '400 12.5px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(20,10,4,.92)';
      const bname = (KIND[e.kind] && KIND[e.kind].name) || '보스';
      const label = (enraged ? '⚠ 격노! ' : (S.coop ? '공유 보스 · ' : '보스 · ')) + bname + '  ' + Math.ceil(pct * 100) + '%';
      ctx.strokeText(label, W / 2, y + 9.5);
      ctx.fillStyle = enraged ? '#FFE1DC' : '#FFF3E0'; ctx.fillText(label, W / 2, y + 9.5);
      /* v6: 현재 보스 기믹 배지 (쉴드/소환/강인) — HP 바 왼쪽(왕관 바깥)에 한눈에
         (오른쪽은 탄 진행률 라벨이 덮으므로 왼쪽에 52px 배지로 배치) */
      const gim = e.gim ? BOSS_GIM[e.gim] : null;
      if (gim) {
        const bw = 52, bh = 21, bx = 2, byy = y - 2;
        const live = gim.key !== 'shield' || e.shieldHp > 0;
        ctx.save();
        rrect(ctx, bx, byy, bw, bh, 9);
        ctx.fillStyle = live ? 'rgba(18,26,48,.92)' : 'rgba(18,26,48,.68)';
        ctx.fill();
        ctx.globalAlpha = live ? 1 : 0.7;
        ctx.lineWidth = 1.6; ctx.strokeStyle = gim.color;
        rrect(ctx, bx, byy, bw, bh, 9); ctx.stroke();
        ctx.font = '400 10.5px Jua, Pretendard, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = live ? '#F8FBFF' : '#C3CFE2';
        ctx.fillText(gim.icon + ' ' + gim.short, bx + bw / 2, byy + bh / 2 + 0.5);
        ctx.restore();
      }
      /* v6: 별도 쉴드 바 — 쉴드가 있으면 남은 양, 없으면 재전개 진행도 */
      if (e.gim === 'shield' || e.shieldHp > 0) {
        const sy = y + 19.5, shh = 3.5;
        const up = e.shieldHp > 0;
        const ratio = up ? clamp(e.shieldHp / (e.shieldMax || 1), 0, 1) : clamp(1 - (e.gimCd || 0) / GIM_SHIELD_CD, 0, 1);
        ctx.save();
        rrect(ctx, x, sy, w, shh, 2); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill();
        if (ratio > 0) {
          rrect(ctx, x, sy, Math.max(2, w * ratio), shh, 2);
          ctx.fillStyle = up ? '#38BDF8' : 'rgba(148,163,184,.75)'; ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    }
    /* ── 보스 경고 배너 (v5: 스케일 인 · 경고 아이콘 · 맥동) ── */
    if (S.bossWarn) {
      const b = S.bossWarn;
      const k = clamp(b.t / b.life, 0, 1);
      const appear = Math.min(1, (1 - k) * 6 + 0.25);
      const enter = Math.min(1, (1 - k) * 7);
      const cy = BOARD_Y + BOARD_H * 0.42;
      const h = 58;
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 4.5) * appear;
      ctx.translate(W / 2, cy);
      const sc = 0.82 + 0.18 * enter + Math.sin(t * 16) * 0.012;
      ctx.scale(sc, sc);
      ctx.translate(-W / 2, -cy + Math.sin(b.t * 26) * 1.4);
      ctx.shadowColor = 'rgba(255,60,50,.85)'; ctx.shadowBlur = 16 + Math.sin(t * 18) * 8;
      ctx.fillStyle = 'rgba(126,10,26,.94)';
      ctx.fillRect(-W * 0.1, cy - h / 2, W * 1.2, h);
      ctx.shadowBlur = 0;
      for (const sy of [cy - h / 2, cy + h / 2 - 7]) {
        ctx.save();
        ctx.beginPath(); ctx.rect(-W * 0.1, sy, W * 1.2, 7); ctx.clip();
        ctx.fillStyle = '#FFC42E';
        for (let sx = -40 + ((t * 70) % 22); sx < W + 20; sx += 22) {
          ctx.beginPath(); ctx.moveTo(sx, sy + 7); ctx.lineTo(sx + 11, sy); ctx.lineTo(sx + 22, sy); ctx.lineTo(sx + 11, sy + 7); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
      ctx.strokeStyle = '#FF5A47'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-W, cy - h / 2); ctx.lineTo(W * 2, cy - h / 2); ctx.moveTo(-W, cy + h / 2); ctx.lineTo(W * 2, cy + h / 2); ctx.stroke();
      ctx.font = '400 26px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      const wtxt = b.label || '거대 보스 출현!';
      const tw = ctx.measureText(wtxt).width;
      /* 경고 삼각형 아이콘 */
      const icx = W / 2 - tw / 2 - 22, icy = cy - 3;
      ctx.beginPath(); ctx.moveTo(icx, icy - 15); ctx.lineTo(icx + 16, icy + 12); ctx.lineTo(icx - 16, icy + 12); ctx.closePath();
      ctx.fillStyle = '#FFE066'; ctx.fill();
      ctx.lineWidth = 2.6; ctx.strokeStyle = 'rgba(46,6,10,.95)'; ctx.stroke();
      ctx.font = '400 17px Jua, Pretendard, sans-serif';
      ctx.fillStyle = '#7A0A14'; ctx.fillText('!', icx, icy + 3);
      ctx.font = '400 26px Jua, Pretendard, sans-serif';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(30,4,8,.95)';
      ctx.strokeText(wtxt, W / 2, cy - 2);
      ctx.fillStyle = '#FFE066'; ctx.fillText(wtxt, W / 2, cy - 2);
      ctx.font = '400 12.5px Jua, Pretendard, sans-serif';
      ctx.strokeStyle = 'rgba(30,4,8,.9)'; ctx.lineWidth = 3.5;
      const gimW = b.gim ? BOSS_GIM[b.gim] : null;
      const sub = '웨이브 ' + (b.local || localWave(b.wave || S.wave)) + ' · ' + (b.name || '') + (gimW ? ' · ' + gimW.icon + ' ' + gimW.short : '') + ' · 기지를 지켜라!';
      ctx.strokeText(sub, W / 2, cy + 19); ctx.fillStyle = '#FFE3E0'; ctx.fillText(sub, W / 2, cy + 19);
      ctx.restore();
    }
    if (S.waveBanner) {
      const b = S.waveBanner;
      const k = clamp(b.t / (b.life || 1.8), 0, 1);
      const a = Math.min(1, k * 3.2);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = '400 22px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(40,22,4,.86)';
      ctx.strokeText(b.text, W / 2, BANNER_Y);
      ctx.fillStyle = b.boss ? '#FFC2A8' : '#FFF8E0';
      ctx.fillText(b.text, W / 2, BANNER_Y);
      ctx.restore();
    }
    if (S.phase === 'intermission') {
      const txt = '웨이브 ' + (S.wave + 1) + ' 준비 · ' + Math.max(0, S.interT).toFixed(1) + '초';
      ctx.save();
      ctx.font = '400 15px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(40,22,4,.85)';
      ctx.strokeText(txt, W / 2, BANNER_Y);
      ctx.fillStyle = '#FFF8E0'; ctx.fillText(txt, W / 2, BANNER_Y);
      ctx.restore();
    }
    /* ── COMBO 카운터 ── */
    if (S.combo >= 3 && S.phase === 'playing') {
      const pop = S.comboPop > 0 ? 1 + S.comboPop * 0.9 : 1;
      const cy2 = BANNER_Y + 20;
      ctx.save();
      ctx.translate(W / 2, cy2);
      ctx.scale(pop, pop);
      ctx.font = '400 25px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 6.5; ctx.strokeStyle = 'rgba(70,26,4,.92)';
      const ct = 'COMBO ×' + S.combo;
      ctx.strokeText(ct, 0, 0);
      ctx.fillStyle = '#FFD43B'; ctx.fillText(ct, 0, 0);
      ctx.restore();
    }
    if (S.unlockBanner) {
      const b = S.unlockBanner;
      const k = clamp(b.t / b.life, 0, 1);
      const a = Math.min(1, k * 4);
      const by = Math.round(BOTTOM_Y + 6);
      ctx.save();
      ctx.globalAlpha = a;
      const slide = (1 - Math.min(1, (1 - k) * 5)) * 20;
      ctx.translate(0, -slide);
      ctx.fillStyle = 'rgba(12,16,44,.86)';
      rrect(ctx, 24, by - 44, W - 48, 88, 22); ctx.fill();
      ctx.strokeStyle = b.color; ctx.lineWidth = 4; rrect(ctx, 24, by - 44, W - 48, 88, 22); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.08)'; rrect(ctx, 28, by - 40, W - 56, 36, 16); ctx.fill();
      ctx.font = '400 25px Jua, Pretendard, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(8,10,30,.9)';
      ctx.strokeText(b.text, W / 2, by - 16);
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(b.text, W / 2, by - 16);
      ctx.font = '400 14px Jua, Pretendard, sans-serif';
      ctx.fillStyle = b.subColor || b.color;
      ctx.fillText(b.sub, W / 2, by + 20);
      ctx.restore();
    }
    /* ── 신화 융합 컷인 ── */
    if (S.cutin) drawCutin(S.cutin);
  }

  let hudTickN = 0;
  function render(t) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (S.shake > 0) {
      const m = Math.min(3.5, S.shake * 7);
      ctx.translate(rand(-m, m), rand(-m, m));
    }
    drawBackgroundFast(t);
    drawBoardPit(t);
    drawBase(t);
    if (S.selected !== null && S.board[S.selected]) drawRange(S.board[S.selected], false);
    else if (S.drag && S.board[S.drag.from]) drawRange(S.board[S.drag.from], true);
    drawBoardTiles(t);
    drawEnemies(t);
    drawEffects(t);
    drawProjectiles(t);
    drawParticles();
    drawDragGhost(t);
    drawFloaters();
    drawTopOverlays();
    ctx.restore();
    if (S.flash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.5, S.flash);
      ctx.fillStyle = S.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    /* v5: 기지 체력 3 이하 경고 — 가장자리 붉은 맥동 */
    if (S.phase === 'playing' && S.lives > 0 && S.lives <= 3) {
      const va = 0.14 + 0.1 * Math.abs(Math.sin(S.time * 3.2));
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.62);
      vg.addColorStop(0, 'rgba(220,38,38,0)');
      vg.addColorStop(1, 'rgba(220,38,38,' + va.toFixed(3) + ')');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
    const mAv = (S.phase === 'playing' || S.phase === 'intermission') ? mythicAvailable() : null;
    S.mythicPair = mAv ? [mAv.a, mAv.b] : null;
    if ((++hudTickN % 3) === 0) syncHUD();
  }

  /* ───────────────────────── 17. 메인 루프 ───────────────────────── */
  let lastTs = 0;
  function isPaused() {
    return S.manual || S.modalOpen || !!modal || S.phase === 'title' || S.phase === 'gameover';
  }
  function frame(ts) {
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    if (!isPaused()) {
      if (S.hitStop > 0) {
        // v3: 신화·반응 치명타 히트스톱 (짧은 정지로 타격감)
        S.hitStop = Math.max(0, S.hitStop - rawDt);
      } else {
        const mult = speedMult();
        let rem = rawDt * mult;
        let guard = 0;
        while (rem > 0.0001 && guard++ < 20) {
          const st = Math.min(0.034, rem);
          update(st);
          rem -= st;
          if (S.phase === 'gameover') break;
        }
      }
    }
    render(ts / 1000);
    requestAnimationFrame(frame);
  }
  /* ───────────────────────── 18. 입력 처리 ───────────────────────── */
  function evtPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }

  function updateDragTarget() {
    if (!S.drag) return;
    const d = S.drag;
    const ti = tileAt(d.x, d.y);
    if (ti < 0 || ti === d.from) { d.over = -1; d.mode = 'none'; return; }
    d.over = ti;
    const a = S.board[d.from], b = S.board[ti];
    if (!b) d.mode = 'move';
    else if (a && b.type === a.type && b.grade === a.grade && a.grade < 4) d.mode = 'merge';
    else d.mode = 'swap';
  }

  canvas.addEventListener('pointerdown', function (e) {
    ensureAudio();
    if (S.phase !== 'playing' && S.phase !== 'intermission') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const p = evtPos(e);
    const ti = tileAt(p.x, p.y);
    if (ti < 0) {
      if (S.selected !== null) deselect();
      return;
    }
    if (!S.board[ti]) {
      if (S.selected !== null) {
        const a = S.selected;
        if (a !== ti && S.board[a]) { moveUnit(a, ti); SFX.click(); }
        deselect();
      }
      return;
    }
    S.pointer = { id: e.pointerId, from: ti, sx: p.x, sy: p.y, x: p.x, y: p.y, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!S.pointer || e.pointerId !== S.pointer.id) return;
    const p = evtPos(e);
    S.pointer.x = p.x; S.pointer.y = p.y;
    if (!S.pointer.moved && Math.hypot(p.x - S.pointer.sx, p.y - S.pointer.sy) > 10) {
      S.pointer.moved = true;
      S.drag = { from: S.pointer.from, x: p.x, y: p.y, over: -1, mode: 'none' };
      if (S.selected !== null) { S.selected = null; renderTileInfo(); }
    }
    if (S.drag) {
      S.drag.x = p.x; S.drag.y = p.y;
      updateDragTarget();
    }
  });

  canvas.addEventListener('pointerup', function (e) {
    if (!S.pointer || e.pointerId !== S.pointer.id) return;
    const ptr = S.pointer;
    S.pointer = null;
    const p = evtPos(e);
    if (ptr.moved && S.drag) {
      const from = S.drag.from;
      const to = tileAt(p.x, p.y);
      S.drag = null;
      if (to >= 0 && to !== from) handleDrop(from, to);
      else deselect();
    } else {
      S.drag = null;
      handleTap(ptr.from);
    }
  });

  canvas.addEventListener('pointercancel', function () {
    S.pointer = null;
    S.drag = null;
  });

  /* ───────────────────────── 19. 버튼 이벤트 ───────────────────────── */
  function bindEvents() {
    $('btnStart').addEventListener('click', function () {
      ensureAudio();
      springTap(this);
      startRun();
    });
    $('btnSummon').addEventListener('click', function () {
      ensureAudio();
      springTap(this); glowTap(this);
      doSummon();
    });
    $('btnSpeed').addEventListener('click', function () {
      ensureAudio();
      springTap(this);
      if (S.phase !== 'playing' && S.phase !== 'intermission') return;
      S.speed = S.speed === 1 ? 2 : 1;
      SFX.click();
      syncHUD();
    });
    $('btnSound').addEventListener('click', function () {
      soundOn = !soundOn;
      LS.set('pd.sound', soundOn ? '1' : '0');
      if (soundOn) { ensureAudio(); SFX.click(); }
      syncHUD();
    });
    $('btnUpgrade').addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openUpgrades();
    });
    $('btnMissions').addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openMissions();
    });
    $('btnShop').addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); shopBanner = null; openShop();
    });
    const btnEvent = $('btnEvent');
    if (btnEvent) btnEvent.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openEvents();
    });
    /* v7: 오늘의 도전 모달 */
    const btnDaily = $('btnDaily');
    if (btnDaily) btnDaily.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openDailyModal();
    });
    /* v7.1: 타이틀 [상점] — 상점 모달을 바로 열고, 닫으면 타이틀 화면으로 그대로 돌아온다 */
    const btnTitleShop = $('btnTitleShop');
    if (btnTitleShop) btnTitleShop.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); shopBanner = null; openShop();
    });
    /* v9: 타이틀 [📘 도감] — 몬스터·보스 도감 & 상성 가이드 */
    const btnTitleCodex = $('btnTitleCodex');
    if (btnTitleCodex) btnTitleCodex.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openCodex('mon');
    });
    /* v9: 페이지를 떠날 때 도감 처치 기록을 저장 */
    window.addEventListener('pagehide', function () { codexFlush(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') codexFlush(); });
    const btnMythic = $('btnMythic');
    if (btnMythic) btnMythic.addEventListener('click', function () {
      ensureAudio();
      const av = mythicAvailable();
      if (av) { springTap(this); fuseMythic(av.id); }
      else SFX.err();
    });
    const btnAuto = $('btnAutoMerge');
    if (btnAuto) btnAuto.addEventListener('click', function () {
      ensureAudio(); springTap(this); glowTap(this); autoMergeAll();
    });
    const btnWheelEl = $('btnWheel');
    if (btnWheelEl) btnWheelEl.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openWheel();
    });
    const btnSignalEl = $('btnSignal');
    if (btnSignalEl) btnSignalEl.addEventListener('click', function () {
      ensureAudio(); signalTap();
    });
    const btnRvEl = $('btnRvBoost');
    if (btnRvEl) btnRvEl.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openRvHub();
    });
    const btnModeEl = $('btnMode');
    if (btnModeEl) btnModeEl.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); setMode(coopOn ? 'solo' : 'coop');
    });
    const btnAch = $('btnAch');
    if (btnAch) btnAch.addEventListener('click', function () {
      ensureAudio(); SFX.click(); springTap(this); openAchievements();
    });
    const mapRow = $('mapRow');
    if (mapRow) mapRow.addEventListener('click', function (e) {
      const el = e.target.closest('[data-map]');
      if (!el) return;
      ensureAudio(); springTap(el);
      if (S.phase === 'title') setMap(el.dataset.map);
      else { toast('맵은 게임 시작 전에만 바꿀 수 있어요'); SFX.err(); }
    });
    const stageRow = $('stageRow');
    if (stageRow) stageRow.addEventListener('click', function (e) {
      const el = e.target.closest('[data-stage]');
      if (!el) return;
      ensureAudio(); springTap(el);
      if (S.phase === 'title') { if (setStartStage(parseInt(el.dataset.stage, 10))) toast(stageTitle(startStage) + ' · 맵: ' + MAPS[CUR_MAP].name, 1800); }
      else toast('탄 선택은 게임 시작 전에 타이틀에서만 할 수 있어요');
    });
    const synBar = $('synergyBar');
    if (synBar) synBar.addEventListener('click', function (e) {
      const el = e.target.closest('[data-syn]');
      if (!el) return;
      ensureAudio(); SFX.click();
      const k = el.dataset.syn;
      openSynergyModal(k === 'info' ? null : k);
    });
    const relBar = $('relicBar');
    if (relBar) relBar.addEventListener('click', function (e) {
      if (!e.target.closest('.relic-chip')) return;
      ensureAudio(); SFX.click(); openRelicInfo();
    });
    const mSolo = $('modeSolo'), mCoop = $('modeCoop');
    if (mSolo) mSolo.addEventListener('click', function () { ensureAudio(); SFX.click(); setMode('solo'); });
    if (mCoop) mCoop.addEventListener('click', function () { ensureAudio(); SFX.click(); setMode('coop'); });
    $('tileInfo').addEventListener('click', function (e) {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      ensureAudio();
      if (el.dataset.act === 'sell') sellSelected();
      else if (el.dataset.act === 'upgrade') { if (S.selected !== null) upgradeUnit(S.selected); }
      else if (el.dataset.act === 'close') { SFX.click(); deselect(); }
    });
    window.addEventListener('resize', fitCanvas);
    window.addEventListener('orientationchange', function () { setTimeout(fitCanvas, 120); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', fitCanvas);
    document.addEventListener('pointerdown', function () { ensureAudio(); }, { once: true });
  }

  /* ───────────────────────── 20. RV 진입점 ───────────────────────── */
  function requestRush() {
    if (S.phase !== 'playing' && S.phase !== 'intermission') {
      toast('게임을 시작한 뒤에 사용할 수 있어요');
      return;
    }
    const left = rushLeftMs();
    openRV({
      title: left > 0 ? '질주 부스트 연장' : '질주 부스트 ×2',
      desc: '10분 동안 게임 속도가 2배 더 빨라져요. 배속 토글과 겹치면 최대 ×4!',
      rewardLabel: '질주 ×2 · 10분',
      onReward: function () {
        const base = Math.max(Date.now(), LS.num('pd.rushUntil', 0));
        LS.set('pd.rushUntil', base + 10 * 60 * 1000);
        toast('질주 부스트 시작! 10분 동안 속도 ×2 추가');
        syncHUD();
      }
    });
  }

  function requestUrgent() {
    if (S.phase !== 'playing' && S.phase !== 'intermission') {
      toast('게임을 시작한 뒤에 사용할 수 있어요');
      return;
    }
    if (S.urgentWave === S.wave) { toast('이 웨이브에서는 이미 사용했어요'); SFX.err(); return; }
    if (!emptyTiles().length) { toast('빈 타일이 없어요! 합성하거나 판매해서 자리를 만들어 주세요'); SFX.err(); return; }
    openRV({
      title: '긴급 소환 1회',
      desc: '보상형 광고를 보면 빈 타일에 슬라임 1개를 바로 소환해요. (웨이브당 1회)',
      rewardLabel: '슬라임 1회 무료 소환',
      onReward: function () {
        const emp = emptyTiles();
        if (!emp.length) return;
        const ti = emp[(Math.random() * emp.length) | 0];
        placeUnit(ti, randomType(), 0, 0);
        S.urgentWave = S.wave;
        SFX.summon();
        missionProgress('summon', 1);
        syncHUD();
        toast('긴급 소환 완료!');
      }
    });
  }

  /* ───────────────────────── 21. 초기화 & 테스트 훅 ───────────────────────── */
  function buildHero() {
    const row = $('heroRow');
    if (!row) return;
    const list = [['fire', 2], ['water', 3], ['grass', 4], ['lightning', 3], ['ice', 2]];
    row.innerHTML = list.map(function (it) {
      return '<img class="hero-slime" src="' + slimeDataURL(it[0], it[1], 150) + '" alt="">';
    }).join('');
  }

  /* v2(4단계) → v3(6단계) 저장 호환: 등급 숫자는 저장하지 않지만(보드 비저장),
     구버전 정령왕 각성 기록(pd.kingAwake)·해금(pd.unlock.*)·재화·꾸밈 키는 그대로 두고
     v3에선 전설(랭크 5) 정령왕 각성으로 해석한다. */
  function migrateSave() {
    if (LS.get('pd.rankVer', '') !== '7') LS.set('pd.rankVer', '7');
    if (LS.bool('pd.kingAwake', false)) LS.set('pd.kingAwake', '1');
    /* 기존 v2/v3 저장값(pd.bestWave·pd.gravel·pd.gems·pd.upg.*·pd.meta.*·pd.unlock.* …)는 그대로 이어받는다 */
  }
  migrateSave();
  soundOn = LS.bool('pd.sound', true);
  coopOn = LS.get('pd.mode', 'solo') === 'coop';
  S.coop = coopOn;
  startStage = clamp(Math.floor(LS.num('pd.startStage', 1)), 1, unlockedStage());
  CUR_MAP = MAPS[LS.get('pd.map', '')] ? LS.get('pd.map', '') : stageMap(startStage);
  ensureDaily();
  fitCanvas();
  bindEvents();
  buildHero();
  applyModeUI();
  syncMapUI();
  showTitle();
  checkAchievements();
  requestAnimationFrame(frame);

  // 개발/검증용 훅 (게임 동작에는 영향 없음)
  window.__PD = {
    S: S,
    get W() { return W; }, get H() { return H; },
    get COLS() { return COLS; }, get ROWS() { return ROWS; },
    get TILE() { return TILE; }, get GAP() { return GAP; },
    get BOARD_X() { return BOARD_X; }, get BOARD_Y() { return BOARD_Y; },
    get BOARD_W() { return BOARD_W; }, get BOARD_H() { return BOARD_H; },
    get BASE() { return BASE; },
    get TOP_Y() { return TOP_Y; }, get BOTTOM_Y() { return BOTTOM_Y; },
    get PATH() { return PATH; }, get pathLen() { return pathLen; },
    /* ── v4 훅 ── */
    MAPS: MAPS, MAP_KEYS: MAP_KEYS, STAGE_MAPS: STAGE_MAPS, STAGE_LEN: STAGE_LEN, STAGE_NAMES: STAGE_NAMES,
    get CUR_MAP() { return CUR_MAP; }, get TILE_POS() { return TILE_POS; }, get ADJ() { return ADJ; },
    get BOARD_RECTS() { return BOARD_RECTS; }, get ENTRY_SIDE() { return ENTRY_SIDE; },
    get GEO_MAX_NEAR() { return GEO_MAX_NEAR; },
    stageOf: stageOf, localWave: localWave, stageMap: stageMap, stageTitle: stageTitle,
    get startStage() { return startStage; },
    setMap: setMap, setStartStage: setStartStage, syncMapUI: syncMapUI, renderStageRow: renderStageRow,
    enterNextStage: enterNextStage, openStageClear: openStageClear,
    TRAITS: TRAITS, ARCH_RANGE: ARCH_RANGE, RANK_RANGE: RANK_RANGE,
    lightAuraPct: lightAuraPct, lightAuraBonus: lightAuraBonus, darkGoldInfo: darkGoldInfo, tryDarkGold: tryDarkGold,
    auraRadius: auraRadius, isPlayerUnit: isPlayerUnit,
    ELEM_UPG: ELEM_UPG, ELEM_FIELD: ELEM_FIELD, elemLv: elemLv, elemCost: elemCost,
    elemFieldLv: elemFieldLv, elemFieldCost: elemFieldCost, elemAtkMul: elemAtkMul, elemAspdMul: elemAspdMul,
    SYNERGIES: SYNERGIES, SYN_MAP: SYN_MAP, computeSynergy: computeSynergy, refreshSynergy: refreshSynergy,
    synTier: synTier, synCount: synCount, synNextNeed: synNextNeed, synAtkMul: synAtkMul, synAspdMul: synAspdMul,
    /* v6: 조합 시너지 · 보스 기믹 훅 */
    synTierTag: synTierTag, stormChainBonus: stormChainBonus, stormBurstMul: stormBurstMul, meltPierce: meltPierce,
    stormExplode: stormExplode, strikeChain: strikeChain, applySlow: applySlow, snare: snare,
    BOSS_GIM: BOSS_GIM, GIM_ROT: GIM_ROT, bossGimmick: bossGimmick, GIM_SHIELD_FRAC: GIM_SHIELD_FRAC,
    GIM_SHIELD_CD: GIM_SHIELD_CD, GIM_SUMMON_CD: GIM_SUMMON_CD, GIM_SUMMON_FIRST: GIM_SUMMON_FIRST, GIM_SLOW_RES: GIM_SLOW_RES,
    regenGimShield: regenGimShield, gimSummon: gimSummon,
    renderSynergyBar: renderSynergyBar, openSynergyModal: openSynergyModal,
    ACHIEVEMENTS: ACHIEVEMENTS, achUnlocked: achUnlocked, achClaimed: achClaimed, achProgress: achProgress,
    checkAchievements: checkAchievements, claimAchievement: claimAchievement, openAchievements: openAchievements,
    AUG_TIERS: AUG_TIERS, AUG_TIER_MAP: AUG_TIER_MAP, augTierWeights: augTierWeights, rollAugTier: rollAugTier,
    applyAugment: applyAugment, rollAugmentOffer: rollAugmentOffer, openAugmentModal: openAugmentModal,
    upgradeUnit: upgradeUnit, unitUpgCost: unitUpgCost, MAX_UNIT_LV: MAX_UNIT_LV,
    LEGEND_COST: LEGEND_COST, EX_COST: EX_COST, EX_SOULS: EX_SOULS, legendMergeCost: legendMergeCost, exReady: exReady,
    unitAtkMult: unitAtkMult, elemUpgTotal: elemUpgTotal,
    midBossKind: midBossKind, finalBossKind: finalBossKind, monsterPool: monsterPool, buildWave: buildWave, spawnEnemy: spawnEnemy,
    openUpgrades: openUpgrades, get upgTab() { return upgTab; }, setUpgTab: function (t) { upgTab = t; },
    noteCollect: noteCollect,
    TYPES: TYPES, TYPE_KEYS: TYPE_KEYS, BASE_TYPE_KEYS: BASE_TYPE_KEYS, GRADES: GRADES, KIND: KIND,
    SKILLS: SKILLS, KINGS: KINGS, SPECIAL: SPECIAL, ULT_EVERY: ULT_EVERY,
    tick: update, startRun: startRun, beginWave: beginWave, waveClear: waveClear,
    gameOver: gameOver, showResult: showResult, doRevive: doRevive, showReviveModal: showReviveModal,
    summon: doSummon, merge: tryMerge, move: moveUnit, drop: handleDrop, sell: sellSelected,
    select: function (i) { S.selected = i; renderTileInfo(); },
    deselect: deselect, hideTileInfo: hideTileInfo,
    cost: summonCost, hpScale: hpScale, tileXY: tileXY, towerPos: towerPos, tileAt: tileAt,
    fire: fire, updateTowers: updateTowers, damageEnemy: damageEnemy,
    isUnlocked: isUnlocked, unlockElement: unlockElement, openEvents: openEvents,
    slimeDataURL: slimeDataURL, drawSlimeSpriteOn: drawSlimeSpriteOn,
    meta: { addGravel: addGravel, addGems: addGems, gravelCur: gravelCur, gemsCur: gemsCur, LS: LS, own: own },
    openUpgrades: openUpgrades, openMissions: openMissions, openShop: openShop, openRV: openRV,
    requestRush: requestRush, requestUrgent: requestUrgent,
    setManual: function (v) { S.manual = !!v; },
    getModal: function () { return modal; },
    closeModal: closeModal,
    /* v7.1: 결과·타이틀 동선 훅 */
    showTitle: showTitle, returnToTitle: returnToTitle, restartRun: restartRun, restartClearedStage: restartClearedStage, clearRunState: clearRunState,
    missionProgress: missionProgress,
    getMissions: function () { return missions; },
    celebrate: celebrate,
    render: function (t) { render(t || 0); },
    /* v3 훅 */
    MYTHICS: MYTHICS, MYTHIC_KEYS: MYTHIC_KEYS, AUGMENTS: AUGMENTS, META_UPG: META_UPG,
    WHEEL_SEGS: WHEEL_SEGS, WHEEL_COST: WHEEL_COST, SIGNALS: SIGNALS,
    get GEO_BASE_RANGE() { return GEO_BASE_RANGE; },
    unitRange: unitRange, rangeOf: rangeOf,
    trackCoverage: function (idx, r) {
      const tp = tileXY(idx);
      const cx = tp.x + TILE / 2, cy = tp.y + TILE / 2;
      let hit = 0; const N = 400;
      for (let i = 0; i < N; i++) { const p = posAt(pathLen * i / (N - 1)); if (Math.hypot(p.x - cx, p.y - cy) <= r) hit++; }
      return hit / N;
    },
    links: synergyPairs, linkCount: linkCount,
    autoMerge: autoMergeAll, mythicAvailable: mythicAvailable, fuseMythic: fuseMythic,
    openCodex: openEvents, openWheel: openWheel, startWheelSpin: startWheelSpin,
    get wheelState() { return wheelState; },
    openAugmentModal: openAugmentModal, rollAugmentOffer: rollAugmentOffer, applyAugment: applyAugment,
    metaLv: metaLv, metaCost: metaCost,
    setMode: setMode, get coopOn() { return coopOn; }, applyStageStartPackage: applyStageStartPackage,
    initCoopRun: initCoopRun, signalTap: signalTap, aiSlotPos: aiSlotPos, maxEnemies: maxEnemies,
    updateAiPartner: updateAiPartner, updateAiTowers: updateAiTowers, renderCoopDock: renderCoopDock,
    syncHUD: syncHUD,
    /* v7: 일일 도전 훅 */
    DAILY_RULES: DAILY_RULES, DAILY_MAP: DAILY_MAP, DAILY_GOAL_WAVE: DAILY_GOAL_WAVE, DAILY_REWARD_GEMS: DAILY_REWARD_GEMS, DAILY_SAVE_KEY: DAILY_SAVE_KEY,
    kstDateStr: kstDateStr, dailyDayNum: dailyDayNum, dailySeed: dailySeed, dailyIndex: dailyIndex, dailyRule: dailyRule, dailyReward: dailyReward,
    dailyState: dailyState, saveDailyState: saveDailyState, dailyDoneToday: dailyDoneToday, dailyRuleKey: dailyRuleKey, dailyActive: dailyActive,
    dailyAtkMul: dailyAtkMul, dailyAspdMul: dailyAspdMul, dailyHasCombo: dailyHasCombo, dailyClear: dailyClear,
    startDailyRun: startDailyRun, openDailyModal: openDailyModal, renderDailyBar: renderDailyBar, updateDailyEntry: updateDailyEntry,
    goldMult: goldMult,
    waveProgress: waveProgress, showSynBanner: showSynBanner, hideSynBanner: hideSynBanner,
    critMult: critMult, critChance: critChance, reactionMult: reactionMult,
    atkMult: atkMult, atkSpeedMult: atkSpeedMult, summonCost: summonCost, maxLives: maxLives,
    mythicDataURL: mythicDataURL, drawMythicSpriteOn: drawMythicSpriteOn,
    /* v8: 유물 훅 */
    RELICS: RELICS, RELIC_KEYS: RELIC_KEYS, RELIC_MAP: RELIC_MAP, RELIC_STEP: RELIC_STEP,
    hasRelic: hasRelic, rollRelicOffer: rollRelicOffer, offerRelic: offerRelic, openRelicModal: openRelicModal,
    applyRelic: applyRelic, openRelicInfo: openRelicInfo, renderRelicBar: renderRelicBar, resetRelics: resetRelics,
    /* v9: 몬스터·보스 도감 훅 */
    CODEX_SAVE_KEY: CODEX_SAVE_KEY, CODEX_MON: CODEX_MON, CODEX_BOSS: CODEX_BOSS, CODEX_GIM: CODEX_GIM, CODEX_ALL: CODEX_ALL, CODEX_MAP: CODEX_MAP,
    CODEX_REWARDS: CODEX_REWARDS, CODEX_REWARD_MAP: CODEX_REWARD_MAP, CODEX_GUIDE: CODEX_GUIDE, CODEX_TABS: CODEX_TABS,
    codexLoad: codexLoad, codexState: codexState, codexFlush: codexFlush, codexSeen: codexSeen, codexKill: codexKill,
    codexFoundCount: codexFoundCount, codexTotalKills: codexTotalKills, codexClaim: codexClaim, openCodex: openCodex, codexCardHtml: codexCardHtml,
    codexTabEntries: codexTabEntries, get codexTab() { return codexTab; },
    posAt: posAt
  };
})();
