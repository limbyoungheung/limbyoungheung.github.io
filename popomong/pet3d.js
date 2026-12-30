/* ════════════════════════════════════════════════════════════════
   포포몽 v2.0 — 실시간 3D 볼륨 펫 렌더러 (Zero-CDN · 순수 JS Canvas 2D)
   - 모든 로스터(24종 + 진화형 2 + 수호자 2) + 트레이너 3D 리그
   - yaw(360° 회전) · pitch(아이소메트릭 투영) · 본(bone) 관절 스윙
     (팔·다리·꼬리·날개·머리) · 숨쉬기/걷기 보빙 · 공격 돌진
   - 타원체(ellipsoid) → 화면 타원 투영(고유값 분해) · 3점 조명 그라디언트
   - 접지 그림자 · 피격 화이트 플래시 · 별빛 변이 오라 · 초월 ★1~★5 외형 진화
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const PITCH = 0.50, COSP = Math.cos(PITCH), SINP = Math.sin(PITCH);
  const DIR_YAW = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 };

  /* ── 색 유틸 ── */
  function parseHex(c) {
    if (c[0] === '#') {
      if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
      return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    }
    const m = c.match(/\d+/g) || [255, 255, 255];
    return [+m[0], +m[1], +m[2]];
  }
  function mixHex(a, b, t) {
    const A = parseHex(a), B = parseHex(b);
    const r = Math.round(A[0] + (B[0] - A[0]) * t), g = Math.round(A[1] + (B[1] - A[1]) * t), bl = Math.round(A[2] + (B[2] - A[2]) * t);
    return '#' + [r, g, bl].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
  }
  const lighten = (c, t) => mixHex(c, '#ffffff', t);
  const darken = (c, t) => mixHex(c, '#241d33', t);

  /* ── 3점 조명 구 스프라이트 캐시 ── */
  const SPR = new Map();
  const SPR_SIZE = 96, SR = 43, SC = 48;
  function getSprite(col, gloss) {
    const key = gloss ? col + '|g' : col;
    let cv = SPR.get(key); if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = cv.height = SPR_SIZE;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(SC - 13, SC - 15, 3, SC, SC, SR + 8);
    gr.addColorStop(0, lighten(col, 0.62)); gr.addColorStop(0.30, lighten(col, 0.22));
    gr.addColorStop(0.64, col); gr.addColorStop(1, darken(col, 0.42));
    g.fillStyle = gr; g.beginPath(); g.arc(SC, SC, SR, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.arc(SC, SC, SR, 0, TAU); g.clip();
    // 림라이트 (우하단 가장자리)
    const rg = g.createRadialGradient(SC + 18, SC + 18, SR * 0.35, SC, SC, SR * 1.05);
    rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.8, 'rgba(255,255,255,0.08)'); rg.addColorStop(1, 'rgba(255,255,255,0.42)');
    g.fillStyle = rg; g.fillRect(0, 0, SPR_SIZE, SPR_SIZE);
    // 상단 하이라이트
    const sg = g.createRadialGradient(SC - 16, SC - 19, 1, SC - 16, SC - 19, 24);
    sg.addColorStop(0, gloss ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.72)'); sg.addColorStop(0.55, 'rgba(255,255,255,0.2)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sg; g.beginPath(); g.arc(SC - 16, SC - 19, gloss ? 28 : 24, 0, TAU); g.fill();
    if (gloss) { // 초월 스페큘러 광택 강화
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.arc(SC, SC, SR - 9, Math.PI * 1.08, Math.PI * 1.52); g.stroke();
    }
    // 하단 바운스 섀도
    const bg = g.createLinearGradient(0, SC + 6, 0, SC + SR);
    bg.addColorStop(0, 'rgba(20,14,40,0)'); bg.addColorStop(1, 'rgba(20,14,40,0.34)');
    g.fillStyle = bg; g.fillRect(0, SC + 6, SPR_SIZE, SR);
    g.restore();
    g.lineWidth = 5; g.strokeStyle = '#2B2338'; g.beginPath(); g.arc(SC, SC, SR - 2.5, 0, TAU); g.stroke();
    SPR.set(key, cv); return cv;
  }
  let FLASH = null;
  function getFlash() {
    if (FLASH) return FLASH;
    FLASH = document.createElement('canvas'); FLASH.width = FLASH.height = SPR_SIZE;
    const g = FLASH.getContext('2d');
    const gr = g.createRadialGradient(SC - 8, SC - 9, 2, SC, SC, SR);
    gr.addColorStop(0, 'rgba(255,255,255,0.98)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0.35)');
    g.fillStyle = gr; g.beginPath(); g.arc(SC, SC, SR, 0, TAU); g.fill();
    return FLASH;
  }

  /* ── 속성별 초월 오라/날개 색 · 초월 단계별 스케일 ── */
  const ELEM_OF = {};
  ['platy1', 'platy2', 'platy3', 'otter', 'penguin', 'harpseal', 'turtle', 'capySage'].forEach(k => ELEM_OF[k] = 'water');
  ['quokka', 'hedgehog', 'koala', 'panda', 'alpaca'].forEach(k => ELEM_OF[k] = 'grass');
  ['sandfox', 'redpanda', 'firefox', 'cheetah', 'weasel'].forEach(k => ELEM_OF[k] = 'fire');
  ['squirrel', 'owl', 'hamster', 'meerkat'].forEach(k => ELEM_OF[k] = 'electric');
  ['raccoon', 'mole', 'moleKing', 'capybara', 'tanuki', 'bear'].forEach(k => ELEM_OF[k] = 'rock');
  const ELEM_COL = { water: ['#5fc3ff', '#c9ecff'], fire: ['#ff8a4c', '#ffd166'], grass: ['#7be17a', '#d6f7b8'], rock: ['#e0b98a', '#fff0d6'], electric: ['#ffe14d', '#fff9c4'] };
  const STAGE_SCALE = [1, 1.05, 1.12, 1.20, 1.29, 1.40];

  /* ── 종별 3D 리그 정의 (24종 + 진화 2 + 수호자 2) ── */
  const RIGS = {
    // 1. 오리너구리 3단계 (부리 + 오리발 + 평평한 비버꼬리)
    platy1: { b: '#8fd9c8', belly: '#fff3df', d: '#5fb5a8', l: '#c9f2e9', bill: 1, feetCol: '#ffb84d', tail: 'flat', tailCol: '#6fc2b4', tuft: 1, ears: 'none', eyeR: 0.052, eyeX: 0.105, noseCol: '#2b2338' },
    platy2: { b: '#7fd2c4', belly: '#fff3df', d: '#4ea89c', l: '#c2efe8', bill: 1, feetCol: '#ffb84d', tail: 'flat', tailCol: '#5fb5a8', tuft: 1, ears: 'none', eyeR: 0.052, eyeX: 0.105, hat: 'explorer' },
    platy3: { b: '#6fc9c0', belly: '#fff6e8', d: '#3f9e97', l: '#bdeee6', bill: 1, feetCol: '#ffc861', tail: 'flat', tailCol: '#4fae9f', tuft: 1, ears: 'none', eyeR: 0.052, eyeX: 0.105, crown: '#ffcf3c', hat: 'explorer' },

    // 2. 아기 수달
    otter: { b: '#a7dcf0', belly: '#fff3df', d: '#7fc0dc', ears: 'round', earCol: '#86c3de', earInner: '#ffd0dc', tail: 'thick', tailCol: '#86c3de', eyeR: 0.048, eyeX: 0.10, hold: 'shell' },
    // 3. 아기 펭귄
    penguin: { b: '#415c8c', belly: '#fff8f0', d: '#32486f', l: '#6f8ec0', ears: 'none', beak: 1, feetCol: '#ffb13b', wings: 1, wingCol: '#32486f', scarf: '#ff7a7a', facePatch: '#fff8f0', bodyY: 0.42, bry: 0.35, brx: 0.30, brz: 0.27, headY: 0.80, hry: 0.22, hrx: 0.25, eyeR: 0.045, eyeX: 0.085 },
    // 4. 하프물범
    harpseal: { b: '#f4f9ff', belly: '#e3f1ff', d: '#c9dcee', ears: 'none', tail: 'flipper', tailCol: '#d4e4f5', flippers: '#d4e4f5', eyeR: 0.052, eyeX: 0.105, noseCol: '#ff9db5', noBlush: 0, bodyY: 0.36, bry: 0.32, brx: 0.36, brz: 0.30, headY: 0.70, hrx: 0.31, hry: 0.27, hrz: 0.28 },
    // 5. 아기 거북
    turtle: { b: '#a8e6bc', belly: '#d6f5df', d: '#6fbf8f', ears: 'tiny', earCol: '#8fd9a8', tail: 'stub', tailCol: '#8fd9a8', shell: '#4fae86', shellRim: '#7bcfa8', eyeR: 0.048, eyeX: 0.10, headZ: 0.12, headY: 0.72, hrx: 0.26, hry: 0.22, hrz: 0.24 },

    // 6. 쿼카
    quokka: { b: '#d9a273', belly: '#f7e2c6', d: '#b8845a', ears: 'round', earCol: '#b8845a', earInner: '#ffd0c0', tail: 'stub', tailCol: '#b8845a', sprout: 1, eyeR: 0.047, eyeX: 0.10 },
    // 7. 고슴도치
    hedgehog: { b: '#f7e6cc', belly: '#fffaef', d: '#d9b48c', ears: 'round', earCol: '#d9b48c', earInner: '#ffd0c0', tail: 'stub', tailCol: '#c9a074', spikes: 1, spikeCol: '#8b5e3c', apple: 1, bodyY: 0.34, bry: 0.28, eyeR: 0.046, eyeX: 0.10 },
    // 8. 코알라
    koala: { b: '#b8c4cf', belly: '#eef2f5', d: '#9aa8b6', ears: 'fluffy', earCol: '#c6d0da', earInner: '#f4f8fb', tail: 'none', hold: 'euca', eyeR: 0.045, eyeX: 0.10, noseCol: '#5c6070', noseBig: 1 },
    // 9. 아기 판다
    panda: { b: '#fff8f2', belly: '#f2ebe4', d: '#3a3440', armCol: '#3a3440', legCol: '#3a3440', ears: 'round', earCol: '#3a3440', earInner: '#3a3440', eyePatch: '#3a3440', patchCol: '#3a3440', tail: 'stub', tailCol: '#3a3440', hold: 'bamboo', eyeR: 0.045, eyeX: 0.105 },
    // 10. 알파카
    alpaca: { b: '#fff0d9', belly: '#fffaf0', d: '#efd9b8', woolCol: '#fff8ec', ears: 'pointy', earCol: '#efd9b8', earInner: '#ffd0c0', tail: 'stub', tailCol: '#efd9b8', neck: 1, wool: 1, bell: 1, bodyY: 0.34, bry: 0.27, brx: 0.30, brz: 0.25, headY: 0.92, hrx: 0.22, hry: 0.20, hrz: 0.22, eyeR: 0.04, eyeX: 0.09, legCol: '#e3c8a0', legY: 0.10, legRY: 0.115, legRX: 0.085 },

    // 11. 사막여우
    sandfox: { b: '#ffe0b5', belly: '#fff7ea', d: '#ffcf87', ears: 'big', earCol: '#ffcf87', earInner: '#ff9f7a', tail: 'fluffy', tailCol: '#ffb46b', tailTip: '#7a4a32', foreheadFlame: 1, eyeR: 0.046, eyeX: 0.10, eyeCol: '#4b2f1e' },
    // 12. 레서판다
    redpanda: { b: '#d96b45', belly: '#f7e3d0', d: '#a34a35', ears: 'round', earCol: '#a34a35', earInner: '#fff3e6', facePatch: '#fff3e6', tail: 'striped', tailCol: '#c05a3a', tailStripe: '#7a3228', eyeR: 0.046, eyeX: 0.10, browDot: '#fff3e6' },
    // 13. 아기 불여우
    firefox: { b: '#ff8a4c', belly: '#fff1de', d: '#e06a30', ears: 'pointy', earCol: '#ff7a3c', earInner: '#ffe0c0', tail: 'flame', tailCol: '#ff7a3c', eyeR: 0.047, eyeX: 0.10 },
    // 14. 치타
    cheetah: { b: '#ffd25c', belly: '#fff3cf', d: '#e8b43c', ears: 'round', earCol: '#e8b43c', earInner: '#ff9a7a', tail: 'long', tailCol: '#e8b43c', tailTip: '#5a4322', spots: '#5a4322', eyeR: 0.046, eyeX: 0.10, bodyY: 0.36, bry: 0.27, eyeTear: '#5a4322' },
    // 15. 족제비
    weasel: { b: '#d17a45', belly: '#fff1de', d: '#a85f34', ears: 'round', earCol: '#a85f34', earInner: '#ffd0c0', tail: 'long', tailCol: '#a85f34', tailTip: '#ffd166', bodyY: 0.30, bry: 0.24, brx: 0.27, brz: 0.36, headY: 0.56, headZ: 0.24, hrx: 0.25, hry: 0.22, hrz: 0.23, eyeR: 0.045, eyeX: 0.09, maskBand: '#5a3a2c', legY: 0.05, legRX: 0.08, legRY: 0.06, armY: 0.34, armX: 0.25 },

    // 16. 아기 다람쥐
    squirrel: { b: '#ffb85c', belly: '#fff0d6', d: '#e08f3a', ears: 'pointy', earCol: '#e08f3a', earInner: '#ffd0c0', tail: 'squirrel', tailCol: '#ff9a3c', tailTip: '#e08f3a', hold: 'acorn', bolt: 1, eyeR: 0.047, eyeX: 0.10 },
    // 17. 아기 올빼미
    owl: { b: '#b9a8e8', belly: '#f1ebff', d: '#9a89d6', ears: 'tuft', earCol: '#9a89d6', beak: 1, feetCol: '#ffb13b', wings: 1, wingCol: '#9a89d6', eyeDisc: '#fff8d6', eyeRing: '#ffcf4d', eyeR: 0.056, eyeX: 0.115, bodyY: 0.40, bry: 0.31, headY: 0.78, hrx: 0.30, hry: 0.27, hrz: 0.27, featherBands: '#cfc3f2' },
    // 18. 햄스터
    hamster: { b: '#ffe08a', belly: '#fffaf0', d: '#e8b95c', ears: 'tiny', earCol: '#e8b95c', earInner: '#ffd6c9', tail: 'stub', tailCol: '#e8b95c', cheeks: '#fff0b0', teeth: 1, hold: 'sunseed', sparkBits: '#fff27a', eyeR: 0.044, eyeX: 0.10, bodyY: 0.36, bry: 0.30 },
    // 19. 미어캣
    meerkat: { b: '#e8c38a', belly: '#fff3dc', d: '#c79f66', ears: 'tiny', earCol: '#c79f66', earInner: '#ffe3c8', tail: 'long', tailCol: '#c79f66', tailTip: '#5a4530', eyePatch: '#5a4530', patchCol: '#5a4530', bodyY: 0.38, bry: 0.33, brx: 0.23, brz: 0.21, headY: 0.84, hrx: 0.22, hry: 0.19, hrz: 0.21, eyeR: 0.042, eyeX: 0.085, armY: 0.45, armX: 0.22, armZ: 0.15, legY: 0.07, legRX: 0.085, legRY: 0.075 },

    // 20. 라쿤
    raccoon: { b: '#b7b0c9', belly: '#efeaf7', d: '#5c5670', ears: 'round', earCol: '#5c5670', earInner: '#ffd0dc', tail: 'striped', tailCol: '#a49db8', tailStripe: '#4b4560', maskBand: '#4b4560', eyeR: 0.044, eyeX: 0.10, hold: 'pebble', noseCol: '#2b2338' },
    // 21. 두더지 (광부)
    mole: { b: '#8a6a55', belly: '#cfae90', d: '#6a503f', ears: 'none', tail: 'stub', tailCol: '#6a503f', helmet: '#ffd23f', helmetBrim: '#f0b81c', noseCol: '#ff9aa8', noseBig: 1, armScale: 1.35, armCol: '#6a503f', eyeR: 0.044, eyeX: 0.10 },
    moleKing: { b: '#6f5242', belly: '#bd9779', d: '#533d31', ears: 'none', tail: 'stub', tailCol: '#533d31', helmet: '#ffcf3c', helmetBrim: '#e0a81c', crown: '#ffcf3c', cape: '#c94a4a', noseCol: '#ff9aa8', noseBig: 1, armScale: 1.35, armCol: '#533d31', eyeR: 0.046, eyeX: 0.10, brow: 1 },

    // 22. 카피바라
    capybara: { b: '#c99a6b', belly: '#e8c79f', d: '#8a6644', ears: 'tiny', earCol: '#8a6644', earInner: '#ffd0c0', tail: 'stub', tailCol: '#8a6644', snout: '#d9b087', orange: 1, eyeR: 0.042, eyeX: 0.105, sleepEyes: 0, bodyY: 0.36, bry: 0.29, brx: 0.33, headY: 0.74, hrx: 0.28, hry: 0.23, hrz: 0.26 },
    capySage: { b: '#ffd166', belly: '#fff0b8', d: '#e0a81c', l: '#fff3c4', ears: 'tiny', earCol: '#e0a81c', earInner: '#ffe69a', tail: 'stub', tailCol: '#e0a81c', snout: '#ffe69a', halo: '#ffe680', beads: '#8fb8ff', brows: '#ffffff', sleepEyes: 1, eyeR: 0.042, eyeX: 0.105, bodyY: 0.36, bry: 0.29, brx: 0.33, headY: 0.74, hrx: 0.28, hry: 0.23, hrz: 0.26 },

    // 23. 너구리
    tanuki: { b: '#b98a5e', belly: '#efe1cf', d: '#8a6440', ears: 'round', earCol: '#8a6440', earInner: '#e0c5a8', tail: 'fluffy', tailCol: '#a57a52', tailTip: '#efe1cf', eyePatch: '#5a4030', patchCol: '#5a4030', leaf: 1, eyeR: 0.044, eyeX: 0.10 },
    // 24. 아기 곰
    bear: { b: '#b07a52', belly: '#e8c9a8', d: '#8f6040', ears: 'round', earCol: '#8f6040', earInner: '#e0b890', tail: 'stub', tailCol: '#8f6040', snout: '#f3dcc0', noseCol: '#3a2a24', hold: 'honey', eyeR: 0.048, eyeX: 0.105, bodyY: 0.37, bry: 0.31, brx: 0.34 },
  };

  /* ── 모델 빌더 ── */
  function addCrown(P, x, y, z, s, col) {
    P(x, y, z, 0.155 * s, 0.045 * s, 0.145 * s, col);
    [[-0.10, 0.06, 0.05], [0, 0.10, 0.09], [0.10, 0.06, 0.05]].forEach(([dx, dy, r]) => P(x + dx * s, y + dy * s, z, r * 0.62 * s, dy * 1.25 * s, r * 0.55 * s, col));
    P(x - 0.075 * s, y + 0.02 * s, z + 0.125 * s, 0.022 * s, 0.022 * s, 0.02 * s, '#ff6b8a', { flat: 1, noOutline: 1 });
    P(x, y + 0.03 * s, z + 0.135 * s, 0.024 * s, 0.024 * s, 0.02 * s, '#6fc3ff', { flat: 1, noOutline: 1 });
    P(x + 0.075 * s, y + 0.02 * s, z + 0.125 * s, 0.022 * s, 0.022 * s, 0.02 * s, '#8be17a', { flat: 1, noOutline: 1 });
  }

  function buildModel(id, stage, mutated) {
    let sp;
    if (id === 'trainer') return buildTrainer(stage);
    sp = RIGS[id];
    if (!sp) return null;
    const parts = [];
    const b = sp.b, belly = sp.belly || lighten(b, 0.45), d = sp.d || darken(b, 0.2), l = sp.l || lighten(b, 0.55);
    const hy = sp.headY !== undefined ? sp.headY : 0.76, hz = sp.headZ !== undefined ? sp.headZ : 0.05;
    const by = sp.bodyY !== undefined ? sp.bodyY : 0.38;
    const brx = sp.brx || 0.33, bry = sp.bry || 0.30, brz = sp.brz || 0.27;
    const hrx = sp.hrx || 0.29, hry = sp.hry || 0.25, hrz = sp.hrz || 0.27;
    const eyeR = sp.eyeR !== undefined ? sp.eyeR : 0.047;
    const eyeX = sp.eyeX !== undefined ? sp.eyeX : hrx * 0.40;
    const eyeY = sp.eyePatch ? hy + hry * 0.16 : hy + hry * 0.14;
    const eyeZ = hz + hrz * 0.85;
    const P = (x, y, z, rx, ry, rz, col, o) => { const p = { x, y, z, rx, ry, rz, col }; if (o) for (const k in o) p[k] = o[k]; parts.push(p); return p; };
    const bones = {
      head: [0, hy - hry - 0.01, hz],
      armL: [-(brx - 0.06), by + 0.16, 0.02], armR: [brx - 0.06, by + 0.16, 0.02],
      legL: [-(brx * 0.42), 0.16, 0.02], legR: [brx * 0.42, 0.16, 0.02],
      tail: [0, by, -brz * 0.55],
      wingL: [-(brx - 0.06), by + 0.18, -0.02], wingR: [brx - 0.06, by + 0.18, -0.02],
    };

    /* 다리/발 */
    const legY = sp.legY !== undefined ? sp.legY : 0.07;
    const legRX = sp.legRX || 0.11, legRY = sp.legRY || 0.075, legRZ = sp.legRZ || 0.13;
    const legCol = sp.legCol || d;
    const legLX = brx * 0.46;
    P(-legLX, legY, 0.06, legRX, legRY, legRZ, legCol, { bone: 'legL' });
    P(legLX, legY, 0.06, legRX, legRY, legRZ, legCol, { bone: 'legR' });

    /* 꼬리 */
    const tc = sp.tailCol || d;
    const tail = sp.tail || 'stub';
    if (tail === 'thick') {
      P(0, by - 0.07, -brz - 0.14, 0.14, 0.115, 0.24, tc, { bone: 'tail' });
    } else if (tail === 'fluffy') {
      P(0, by + 0.02, -brz - 0.13, 0.155, 0.17, 0.22, tc, { bone: 'tail' });
      if (sp.tailTip) P(0, by + 0.08, -brz - 0.30, 0.10, 0.11, 0.10, sp.tailTip, { bone: 'tail' });
    } else if (tail === 'squirrel') {
      P(0, by + 0.14, -brz - 0.10, 0.19, 0.26, 0.19, tc, { bone: 'tail' });
      P(0, by + 0.34, -brz - 0.12, 0.14, 0.13, 0.15, sp.tailTip || d, { bone: 'tail' });
    } else if (tail === 'striped') {
      P(0, by + 0.02, -brz - 0.13, 0.155, 0.18, 0.22, tc, { bone: 'tail' });
      P(0, by + 0.08, -brz - 0.20, 0.165, 0.035, 0.10, sp.tailStripe || d, { bone: 'tail' });
      P(0, by - 0.02, -brz - 0.33, 0.135, 0.035, 0.09, sp.tailStripe || d, { bone: 'tail' });
    } else if (tail === 'flame') {
      P(0, by + 0.04, -brz - 0.14, 0.16, 0.17, 0.20, tc, { bone: 'tail' });
      P(0, by + 0.14, -brz - 0.27, 0.11, 0.13, 0.13, '#ffd166', { bone: 'tail' });
      P(0, by + 0.24, -brz - 0.31, 0.065, 0.09, 0.08, '#fff1b8', { bone: 'tail', flat: 1 });
    } else if (tail === 'long') {
      P(0, by - 0.06, -brz - 0.22, 0.075, 0.075, 0.24, tc, { bone: 'tail' });
      if (sp.tailTip) P(0, by - 0.06, -brz - 0.42, 0.055, 0.055, 0.075, sp.tailTip, { bone: 'tail' });
    } else if (tail === 'flat') {
      P(0, by - 0.14, -brz - 0.12, 0.14, 0.045, 0.20, tc, { bone: 'tail' });
    } else if (tail === 'flipper') {
      P(-0.10, by - 0.16, -brz - 0.10, 0.10, 0.05, 0.17, tc, { bone: 'tail' });
      P(0.10, by - 0.16, -brz - 0.10, 0.10, 0.05, 0.17, tc, { bone: 'tail' });
    } else if (tail === 'stub') {
      P(0, by - 0.02, -brz - 0.04, 0.11, 0.10, 0.10, tc, { bone: 'tail' });
    }

    /* 몸통 + 배 */
    P(0, by, 0, brx, bry, brz, b, { bone: 'body' });
    P(0, by - 0.02, brz - 0.10, brx * 0.66, bry * 0.72, brz * 0.64, belly, { bone: 'body' });
    if (sp.shell) {
      P(0, by + 0.01, -brz * 0.28, brx + 0.07, bry + 0.06, brz + 0.07, sp.shell, { bone: 'body' });
      P(0, by + bry * 0.62, -brz * 0.20, brx * 0.55, 0.055, brz * 0.42, sp.shellRim || lighten(sp.shell, 0.25), { bone: 'body' });
    }
    if (sp.spikes) {
      [[-0.17, 0.96, -0.02], [-0.08, 1.02, -0.05], [0.02, 1.04, -0.04], [0.12, 1.01, -0.05], [0.19, 0.94, -0.04],
       [-0.22, 0.72, -0.18], [0, 0.76, -0.24], [0.22, 0.72, -0.18]].forEach(([x, y, z]) => P(x, y, z, 0.075, 0.14, 0.075, sp.spikeCol, { bone: y > 0.8 ? 'head' : 'body' }));
    }
    if (sp.cheeks) { P(-brx * 0.78, hy - hry * 0.32, hz + 0.06, 0.125, 0.115, 0.115, sp.cheeks, { bone: 'head' }); P(brx * 0.78, hy - hry * 0.32, hz + 0.06, 0.125, 0.115, 0.115, sp.cheeks, { bone: 'head' }); }
    if (sp.cape) { P(0, by + 0.03, -brz - 0.06, brx + 0.06, bry + 0.04, 0.075, sp.cape, { bone: 'body' }); }
    if (sp.neck) P(0, (by + hy) / 2, hz - 0.01, 0.14, 0.16, 0.14, b, { bone: 'body' });
    if (sp.wool) {
      P(0, (by + hy) / 2 + 0.02, hz - 0.02, 0.19, 0.12, 0.17, sp.woolCol || l, { bone: 'body' });
      P(0, hy + hry * 0.86, hz + 0.01, hrx * 1.05, 0.115, hrz * 0.95, sp.woolCol || l, { bone: 'head' });
    }

    /* 팔 (앞발) */
    const armScale = sp.armScale || 1;
    const armY = sp.armY !== undefined ? sp.armY : by + 0.05;
    const armX = sp.armX !== undefined ? sp.armX : brx - 0.02;
    const armZ = sp.armZ !== undefined ? sp.armZ : 0.10;
    const armCol = sp.armCol || b;
    P(-armX, armY, armZ, 0.085 * armScale, 0.15 * armScale, 0.085 * armScale, armCol, { bone: 'armL' });
    P(armX, armY, armZ, 0.085 * armScale, 0.15 * armScale, 0.085 * armScale, armCol, { bone: 'armR' });
    if (sp.flippers) {
      P(-(brx + 0.01), by + 0.02, 0.0, 0.065, 0.16, 0.10, sp.flippers, { bone: 'armL' });
      P(brx + 0.01, by + 0.02, 0.0, 0.065, 0.16, 0.10, sp.flippers, { bone: 'armR' });
    }
    if (sp.wings) {
      P(-(brx + 0.01), by + 0.08, -0.02, 0.06, 0.17, 0.11, sp.wingCol || d, { bone: 'wingL' });
      P(brx + 0.01, by + 0.08, -0.02, 0.06, 0.17, 0.11, sp.wingCol || d, { bone: 'wingR' });
    }

    /* 머리 */
    P(0, hy, hz, hrx, hry, hrz, b, { bone: 'head', head: 1 });
    if (sp.facePatch) P(0, hy - hry * 0.08, hz + hrz * 0.45, hrx * 0.78, hry * 0.80, hrz * 0.62, sp.facePatch, { bone: 'head' });

    /* 귀 */
    const earCol = sp.earCol || d, earIn = sp.earInner || '#ffd0c0';
    const earType = sp.ears || 'round';
    const earY = hy + hry * 0.78, earX = hrx * 0.70;
    if (earType === 'round') {
      [-1, 1].forEach(s => {
        P(s * earX, earY + 0.02, hz, 0.085, 0.10, 0.055, earCol, { bone: 'head' });
        if (earIn !== earCol) P(s * earX, earY + 0.02, hz + 0.035, 0.046, 0.06, 0.03, earIn, { bone: 'head', flat: 1 });
      });
    } else if (earType === 'pointy') {
      [-1, 1].forEach(s => {
        P(s * hrx * 0.60, hy + hry * 1.02 + 0.03, hz, 0.062, 0.155, 0.045, earCol, { bone: 'head' });
        P(s * hrx * 0.60, hy + hry * 1.02 + 0.02, hz + 0.03, 0.032, 0.085, 0.025, earIn, { bone: 'head', flat: 1 });
      });
    } else if (earType === 'big') {
      [-1, 1].forEach(s => {
        P(s * hrx * 0.78, hy + hry * 1.02 + 0.05, hz, 0.095, 0.20, 0.05, earCol, { bone: 'head' });
        P(s * hrx * 0.78, hy + hry * 1.02 + 0.05, hz + 0.03, 0.05, 0.12, 0.028, earIn, { bone: 'head', flat: 1 });
      });
    } else if (earType === 'fluffy') {
      [-1, 1].forEach(s => {
        P(s * hrx * 0.92, hy + hry * 0.66, hz - 0.02, 0.135, 0.135, 0.07, earCol, { bone: 'head' });
        P(s * hrx * 0.92, hy + hry * 0.66, hz + 0.035, 0.075, 0.075, 0.035, earIn, { bone: 'head', flat: 1 });
      });
    } else if (earType === 'tuft') {
      [-1, 1].forEach(s => P(s * hrx * 0.62, hy + hry * 1.02 + 0.04, hz, 0.052, 0.125, 0.04, earCol, { bone: 'head' }));
    } else if (earType === 'tiny') {
      [-1, 1].forEach(s => P(s * hrx * 0.72, hy + hry * 0.80, hz, 0.055, 0.055, 0.04, earCol, { bone: 'head' }));
    }

    /* 얼굴: 눈 패치/디스크/마스크 → 눈 → 광택 → 볼터치 → 주둥이/코/부리 */
    if (sp.eyePatch) {
      [-1, 1].forEach(s => P(s * eyeX, eyeY + 0.005, eyeZ - 0.035, 0.085, 0.09, 0.04, sp.patchCol || sp.eyePatch, { bone: 'head', flat: 1 }));
    }
    if (sp.eyeDisc) {
      [-1, 1].forEach(s => P(s * eyeX, eyeY, eyeZ - 0.025, 0.105, 0.105, 0.05, sp.eyeDisc, { bone: 'head' }));
    }
    if (sp.maskBand) {
      P(0, eyeY, eyeZ - 0.045, hrx * 0.86, 0.075, 0.065, sp.maskBand, { bone: 'head', flat: 1 });
    }
    if (sp.eyeTear) {
      [-1, 1].forEach(s => P(s * eyeX * 0.92, eyeY - 0.065, eyeZ - 0.015, 0.016, 0.05, 0.012, sp.eyeTear, { bone: 'head', flat: 1 }));
    }
    if (sp.sleepEyes) {
      // 현자: 감은 눈 (가느다란 호) → 작은 짙은 타원
      [-1, 1].forEach(s => P(s * eyeX, eyeY, eyeZ, eyeR * 0.95, eyeR * 0.42, eyeR * 0.4, '#2b2338', { bone: 'head', flat: 1, eye: 1, closed: 1 }));
    } else {
      const eyeCol = sp.eyeCol || '#2b2338';
      [-1, 1].forEach(s => P(s * eyeX, eyeY, eyeZ, eyeR, eyeR * 1.28, eyeR * 0.5, eyeCol, { bone: 'head', flat: 2, eye: 1 }));
      if (sp.eyeRing) [-1, 1].forEach(s => P(s * eyeX, eyeY, eyeZ + 0.012, eyeR * 1.28, eyeR * 1.28, eyeR * 0.3, sp.eyeRing, { bone: 'head', flat: 3, ringEye: 1 }));
      [-1, 1].forEach(s => P(s * eyeX * 0.80, eyeY + eyeR * 0.45, eyeZ + eyeR * 0.55, eyeR * 0.38, eyeR * 0.42, eyeR * 0.2, '#ffffff', { bone: 'head', flat: 4, glint: 1 }));
    }
    if (sp.browDot) [-1, 1].forEach(s => P(s * eyeX, eyeY + eyeR * 1.7, eyeZ - 0.02, 0.035, 0.022, 0.02, sp.browDot, { bone: 'head', flat: 1 }));
    if (!sp.noBlush && !sp.maskBand) {
      [-1, 1].forEach(s => P(s * hrx * 0.66, hy - hry * 0.28, hz + hrz * 0.70, 0.052, 0.03, 0.022, '#ffb3c1', { bone: 'head', flat: 5 }));
    }
    if (sp.snout) {
      P(0, hy - hry * 0.32, hz + hrz * 0.74, 0.145, 0.105, 0.11, sp.snout, { bone: 'head' });
    }
    if (sp.bill) {
      P(0, hy - hry * 0.26, hz + hrz * 0.86, 0.12, 0.055, 0.115, '#ffc861', { bone: 'head' });
      P(0, hy - hry * 0.32, hz + hrz * 0.86, 0.10, 0.035, 0.10, '#f0a94a', { bone: 'head', flat: 1 });
    }
    if (sp.beak) {
      P(0, hy - hry * 0.20, hz + hrz * 0.88, 0.072, 0.05, 0.10, '#ffb13b', { bone: 'head' });
    }
    if (sp.noseCol) {
      if (sp.noseBig) P(0, hy - hry * 0.22, hz + hrz * 0.90, 0.08, 0.065, 0.06, sp.noseCol, { bone: 'head' });
      else P(0, hy - hry * 0.16, hz + hrz * 0.94, 0.036, 0.028, 0.03, sp.noseCol, { bone: 'head', flat: 2 });
    }
    if (sp.teeth) P(0, hy - hry * 0.42, hz + hrz * 0.80, 0.03, 0.03, 0.02, '#ffffff', { bone: 'head', flat: 1 });

    /* 머리 장식/특징 */
    if (sp.tuft) {
      P(0, hy + hry + 0.035, hz + 0.01, 0.045, 0.07, 0.05, d, { bone: 'head' });
      P(-0.05, hy + hry + 0.02, hz, 0.035, 0.05, 0.04, d, { bone: 'head' });
      P(0.05, hy + hry + 0.02, hz, 0.035, 0.05, 0.04, d, { bone: 'head' });
    }
    if (sp.sprout) {
      P(-0.055, hy + hry + 0.085, hz, 0.065, 0.04, 0.035, '#6fcf8a', { bone: 'head' });
      P(0.055, hy + hry + 0.10, hz, 0.065, 0.04, 0.035, '#8be17a', { bone: 'head' });
    }
    if (sp.apple) {
      P(0, hy + hry + 0.03, hz - 0.03, 0.10, 0.095, 0.10, '#ff5a4f', { bone: 'head' });
      P(0.01, hy + hry + 0.135, hz - 0.02, 0.018, 0.05, 0.018, '#6a4a2a', { bone: 'head', flat: 1 });
      P(0.06, hy + hry + 0.14, hz - 0.01, 0.055, 0.03, 0.03, '#6fcf8a', { bone: 'head' });
    }
    if (sp.orange) {
      P(0, hy + hry + 0.05, hz + 0.01, 0.11, 0.10, 0.11, '#ff9c3b', { bone: 'head' });
      P(0.055, hy + hry + 0.13, hz + 0.02, 0.055, 0.032, 0.03, '#6fcf8a', { bone: 'head' });
    }
    if (sp.leaf) {
      P(0.03, hy + hry + 0.06, hz, 0.075, 0.035, 0.035, '#6fcf8a', { bone: 'head' });
      P(0.0, hy + hry + 0.02, hz, 0.02, 0.06, 0.02, '#4a9a5a', { bone: 'head', flat: 1 });
    }
    if (sp.foreheadFlame) {
      P(0, hy + hry * 0.60, hz + hrz * 0.70, 0.05, 0.075, 0.035, '#ff7a45', { bone: 'head' });
      P(0.0, hy + hry * 0.74, hz + hrz * 0.64, 0.032, 0.05, 0.03, '#ffd166', { bone: 'head', flat: 1 });
    }
    if (sp.bolt) {
      P(-hrx * 0.5, hy + hry * 0.55, hz + hrz * 0.72, 0.035, 0.06, 0.025, '#fff27a', { bone: 'head', flat: 1 });
    }
    if (sp.sparkBits) {
      P(-(brx + 0.06), by + 0.08, 0.02, 0.035, 0.06, 0.025, sp.sparkBits, { bone: 'armL', flat: 1 });
      P(brx + 0.06, by + 0.02, 0.02, 0.035, 0.06, 0.025, sp.sparkBits, { bone: 'armR', flat: 1 });
    }
    if (sp.helmet) {
      P(0, hy + hry * 0.84, hz, hrx * 0.98, 0.145, hrz * 0.98, sp.helmet, { bone: 'head' });
      P(0, hy + hry * 0.70, hz + 0.01, hrx * 1.05, 0.038, hrz * 1.05, sp.helmetBrim || darken(sp.helmet, 0.15), { bone: 'head' });
      P(0, hy + hry * 0.86, hz + hrz * 0.93, 0.055, 0.055, 0.04, '#fff3b0', { bone: 'head', flat: 2 });
    }
    if (sp.hat === 'explorer') {
      P(0, hy + hry + 0.05, hz, hrx * 1.18, 0.035, hrz * 1.15, '#f2d391', { bone: 'head' });
      P(0, hy + hry + 0.11, hz, hrx * 0.80, 0.085, hrz * 0.78, '#ffe8b8', { bone: 'head' });
      P(0, hy + hry + 0.065, hz + 0.01, hrx * 0.82, 0.028, hrz * 0.80, '#57c9a8', { bone: 'head' });
    }
    if (sp.scarf) {
      P(0, hy - hry * 0.86, hz, hrx * 0.86, 0.052, hrz * 0.82, sp.scarf, { bone: 'body' });
      P(hrx * 0.45, hy - hry * 1.22, hz + hrz * 0.50, 0.05, 0.115, 0.035, sp.scarf, { bone: 'body' });
    }
    if (sp.bell) P(0, hy - hry * 0.95, hz + hrz * 0.80, 0.048, 0.048, 0.038, '#ffd166', { bone: 'body' });
    if (sp.crown) addCrown(P, 0, hy + hry + 0.10, hz, 1, sp.crown);
    if (sp.halo) {
      P(0, hy + 0.08, hz - 0.28, 0.40, 0.40, 0.02, sp.halo, { bone: 'body', ring: 1 });
    }
    if (sp.beads) {
      [-0.10, 0, 0.10].forEach(x => P(x, by + 0.03, brz * 0.78 + (x ? -0.02 : 0.02), 0.037, 0.037, 0.03, sp.beads, { bone: 'body' }));
    }
    if (sp.brows) {
      [-1, 1].forEach(s => P(s * eyeX, eyeY + eyeR * 1.55, eyeZ + 0.02, 0.055, 0.018, 0.02, sp.brows, { bone: 'head', flat: 1 }));
    }
    if (sp.brow) {
      [-1, 1].forEach(s => P(s * eyeX, eyeY + eyeR * 1.5, eyeZ - 0.01, 0.05, 0.02, 0.025, '#2b2338', { bone: 'head', flat: 1 }));
    }
    if (sp.spots) {
      [[-0.24, 0.46, 0.16], [0.22, 0.42, 0.18], [-0.18, 0.26, 0.20], [0.26, 0.30, 0.12], [0.05, 0.50, -0.20], [-0.10, 0.34, -0.24], [0.14, 0.55, 0.06]].forEach(([x, y, z]) =>
        P(x, y, z, 0.04, 0.045, 0.03, sp.spots, { bone: 'body', flat: 1 }));
    }
    if (sp.hold) {
      if (sp.hold === 'shell') { P(0, by + 0.03, brz + 0.10, 0.10, 0.09, 0.075, '#ffd6e2', { bone: 'body' }); P(0, by + 0.05, brz + 0.16, 0.06, 0.03, 0.03, '#e79ab4', { bone: 'body', flat: 1 }); }
      else if (sp.hold === 'euca') { P(armX + 0.06, armY, armZ + 0.10, 0.065, 0.035, 0.035, '#6fcf8a', { bone: 'armR' }); }
      else if (sp.hold === 'acorn') { P(0, by + 0.08, brz + 0.12, 0.065, 0.075, 0.065, '#a06a3a', { bone: 'body' }); P(0, by + 0.14, brz + 0.12, 0.075, 0.03, 0.075, '#6a4a2a', { bone: 'body' }); }
      else if (sp.hold === 'bamboo') { P(armX + 0.07, armY + 0.09, armZ + 0.10, 0.035, 0.26, 0.035, '#6fcf8a', { bone: 'armR' }); }
      else if (sp.hold === 'sunseed') { P(0, by + 0.06, brz + 0.10, 0.045, 0.06, 0.03, '#6a5540', { bone: 'body', flat: 1 }); }
      else if (sp.hold === 'pebble') { P(armX + 0.04, armY - 0.02, armZ + 0.10, 0.06, 0.05, 0.05, '#9b93ad', { bone: 'armR' }); }
      else if (sp.hold === 'honey') { P(armX + 0.05, armY - 0.04, armZ + 0.10, 0.055, 0.065, 0.055, '#ffcf3c', { bone: 'armR' }); }
    }

    /* 초월 ★ 외형 진화 — 단계마다 확실히 다른 등급 (★0 기본 → ★5 완전 초월) */
    const el = ELEM_OF[id] || 'water';
    const eCol = ELEM_COL[el][0], eSoft = ELEM_COL[el][1];
    const auraCol = ['#ffe58a', eCol, eCol, eCol, '#ffd23f', '#ffe066'][Math.max(0, Math.min(5, stage))] || '#ffe58a';
    if (stage >= 1) {
      // ★1: 회전 속성 후광 링(뒤) + 스페큘러 광택
      P(0, by + hry * 0.6, -brz - 0.16, 0.34, 0.40, 0.03, eCol, { bone: 'body', ring: 1, alpha: 0.85 });
    }
    if (stage >= 2) {
      // ★2: 소형 에너지 날개 + 이중 링
      P(0, by + hry * 0.6, -brz - 0.22, 0.46, 0.54, 0.03, eSoft, { bone: 'body', ring: 1, alpha: 0.7 });
      [-1, 1].forEach(s => {
        P(s * (brx + 0.10), by + 0.22, -0.10, 0.12, 0.18, 0.045, eCol, { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.85, flat: 2 });
        P(s * (brx + 0.10), by + 0.24, -0.08, 0.06, 0.10, 0.03, '#ffffff', { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.75, flat: 1 });
      });
    }
    if (stage >= 3) {
      // ★3: 대형 3D 쌍날개 + 속성 뿔 + 발광 코어
      [-1, 1].forEach(s => {
        P(s * (brx + 0.20), by + 0.28, -0.14, 0.22, 0.34, 0.055, eCol, { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.9, flat: 2 });
        P(s * (brx + 0.20), by + 0.30, -0.12, 0.12, 0.22, 0.04, eSoft, { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.85, flat: 1 });
        P(s * (brx + 0.27), by + 0.16, -0.16, 0.09, 0.18, 0.04, eSoft, { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.75, flat: 2 });
        P(s * hrx * 0.50, hy + hry + 0.13, hz + 0.02, 0.052, 0.17, 0.052, eCol, { bone: 'head' });
        P(s * hrx * 0.50, hy + hry + 0.25, hz + 0.02, 0.032, 0.06, 0.032, '#ffffff', { bone: 'head', flat: 2 });
      });
    }
    if (stage >= 4) {
      // ★4: 황금 견갑/등 장식 + 확대된 빛의 날개
      [-1, 1].forEach(s => {
        P(s * (brx * 0.80), by + 0.31, 0.02, 0.115, 0.075, 0.105, '#ffd23f', { bone: 'body' });
        P(s * (brx * 0.80), by + 0.35, 0.05, 0.06, 0.035, 0.055, '#fff3b0', { bone: 'body', flat: 1 });
        P(s * (brx + 0.24), by + 0.32, -0.17, 0.28, 0.44, 0.055, '#ffe066', { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.9, flat: 2 });
        P(s * (brx + 0.24), by + 0.32, -0.15, 0.15, 0.28, 0.04, eSoft, { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.85, flat: 1 });
      });
      P(0, by + 0.30, -brz - 0.10, 0.17, 0.22, 0.05, '#ffd23f', { bone: 'body' });
      P(0, by + 0.36, -brz - 0.13, 0.08, 0.10, 0.035, '#fff6b0', { bone: 'body', flat: 1 });
    }
    if (stage >= 5) {
      // ★5: 황금 왕관 + 거대 천상/드래곤 쌍날개 + 별빛 오라
      addCrown(P, 0, hy + hry + 0.16, hz, 1.25, '#ffd23f');
      [-1, 1].forEach(s => {
        P(s * (brx + 0.34), by + 0.36, -0.22, 0.38, 0.58, 0.055, '#ffd23f', { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.92, flat: 2 });
        P(s * (brx + 0.34), by + 0.36, -0.20, 0.28, 0.46, 0.04, eCol, { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.88, flat: 2 });
        P(s * (brx + 0.34), by + 0.36, -0.18, 0.14, 0.30, 0.03, '#ffffff', { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.8, flat: 1 });
        P(s * (brx + 0.42), by + 0.20, -0.24, 0.20, 0.34, 0.04, '#ffe066', { bone: s < 0 ? 'wingL' : 'wingR', alpha: 0.85, flat: 2 });
      });
    }

    return { id, parts, bones, stage, mutated: !!mutated, auraCol, elem: el, eCol, eSoft, phase: hashPhase(id) };
  }

  function buildTrainer(stage) {
    const parts = [];
    const tunic = '#ff9a7a', trim = '#fff3df', skin = '#ffe3c6', hair = '#4a3423', hat = '#f2d391', hatTop = '#ffe8b8';
    const P = (x, y, z, rx, ry, rz, col, o) => { const p = { x, y, z, rx, ry, rz, col }; if (o) for (const k in o) p[k] = o[k]; parts.push(p); return p; };
    const bones = { head: [0, 0.67, 0.02], armL: [-0.22, 0.64, 0.02], armR: [0.22, 0.64, 0.02], legL: [-0.12, 0.30, 0], legR: [0.12, 0.30, 0], tail: [0, 0.5, -0.2], wingL: [-0.2, 0.6, 0], wingR: [0.2, 0.6, 0] };
    // 다리 + 부츠
    [-1, 1].forEach(s => {
      P(s * 0.12, 0.16, 0, 0.095, 0.15, 0.10, '#6d5b8f', { bone: s < 0 ? 'legL' : 'legR' });
      P(s * 0.12, 0.035, 0.04, 0.11, 0.055, 0.145, '#7a4a36', { bone: s < 0 ? 'legL' : 'legR' });
    });
    // 몸통
    P(0, 0.47, 0, 0.25, 0.27, 0.20, tunic, { bone: 'body' });
    P(0, 0.45, 0.15, 0.15, 0.18, 0.10, trim, { bone: 'body' });
    P(0, 0.36, 0, 0.26, 0.04, 0.21, '#6b4a2a', { bone: 'body' });
    P(0, 0.36, 0.19, 0.05, 0.05, 0.035, '#ffd166', { bone: 'body', flat: 1 });
    // 배낭
    P(0, 0.52, -0.22, 0.19, 0.21, 0.11, '#b5651d', { bone: 'body' });
    P(0, 0.46, -0.31, 0.11, 0.10, 0.04, '#8f4d16', { bone: 'body' });
    // 팔
    [-1, 1].forEach(s => P(s * 0.29, 0.52, 0.06, 0.075, 0.17, 0.075, tunic, { bone: s < 0 ? 'armL' : 'armR' }));
    [-1, 1].forEach(s => P(s * 0.30, 0.37, 0.08, 0.07, 0.065, 0.07, skin, { bone: s < 0 ? 'armL' : 'armR' }));
    // 머리
    P(0, 0.85, 0.03, 0.235, 0.22, 0.22, skin, { bone: 'head' });
    P(0, 0.95, 0.0, 0.245, 0.145, 0.225, hair, { bone: 'head' });
    P(0, 0.93, 0.13, 0.195, 0.075, 0.10, hair, { bone: 'head' });
    [-1, 1].forEach(s => P(s * 0.085, 0.85, 0.205, 0.033, 0.048, 0.022, '#2b2338', { bone: 'head', flat: 2, eye: 1 }));
    [-1, 1].forEach(s => P(s * 0.072, 0.867, 0.222, 0.013, 0.016, 0.01, '#ffffff', { bone: 'head', flat: 4, glint: 1 }));
    [-1, 1].forEach(s => P(s * 0.16, 0.79, 0.15, 0.045, 0.028, 0.02, '#ffb3c1', { bone: 'head', flat: 5 }));
    // 탐험가 모자
    P(0, 1.005, 0.02, 0.335, 0.04, 0.30, hat, { bone: 'head' });
    P(0, 1.06, 0.02, 0.20, 0.12, 0.185, hatTop, { bone: 'head' });
    P(0, 1.035, 0.02, 0.205, 0.032, 0.19, '#57c9a8', { bone: 'head' });
    // 초월 오라(트레이너는 stage 미사용)
    return { id: 'trainer', parts, bones, stage: 0, mutated: false, auraCol: '#ffe58a', phase: 0.4 };
  }

  function hashPhase(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000; return (h % 100) / 100 * TAU; }
  /* v2.2.0: 호감도 MAX 전용 오라 — 하트 모양 */
  function fillHeart(ctx, x, y, r, rot) {
    ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot);
    ctx.beginPath(); ctx.moveTo(0, r * 0.92);
    ctx.bezierCurveTo(-r * 1.42, r * 0.12, -r * 1.12, -r * 1.0, 0, -r * 0.34);
    ctx.bezierCurveTo(r * 1.12, -r * 1.0, r * 1.42, r * 0.12, 0, r * 0.92);
    ctx.closePath(); ctx.fill(); ctx.restore();
  }

  /* ── 모델 캐시 ── */
  const MODELS = new Map();
  function getModel(id, stage, mut) {
    stage = Math.max(0, Math.min(5, stage | 0));
    const key = id + '|' + stage + '|' + (mut ? 1 : 0);
    let m = MODELS.get(key);
    if (!m) { m = buildModel(id, stage, mut); if (m) MODELS.set(key, m); }
    return m;
  }

  /* ── 렌더 스크래치 ── */
  const SCR = []; let SCRN = 0;
  function put(sx, sy, a, b, ang, depth, p, kind) {
    let o = SCR[SCRN]; if (!o) { o = {}; SCR[SCRN] = o; }
    o.sx = sx; o.sy = sy; o.a = a; o.b = b; o.ang = ang; o.depth = depth; o.p = p; o.kind = kind;
    SCRN++;
  }
  const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;

  /* ── 메인 3D 그리기 ── */
  function renderModel(ctx, model, cx, cy, size, opt) {
    opt = opt || {};
    const t = opt.t || 0;
    const stage = model.stage || 0;
    const sc = size * 0.95 * (opt.scale || 1) * STAGE_SCALE[Math.max(0, Math.min(5, stage))];
    const eCol = model.eCol || '#ffd166', eSoft = model.eSoft || '#fff6b0';
    const gy = cy + size * 0.42;                 // 접지(발밑) 화면 y
    // 방향(yaw)
    let yaw = opt.yaw;
    if (yaw === undefined || yaw === null) {
      if (opt.dir && DIR_YAW[opt.dir] !== undefined) yaw = DIR_YAW[opt.dir];
      else if (opt.flip) yaw = -Math.PI / 2;
      else yaw = -0.58;
    }
    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
    const moving = !!opt.moving;
    const walk = moving ? (opt.walkT !== undefined ? opt.walkT : t) * 11 : 0;
    const lungeSin = opt.lunge ? Math.sin(clamp01(opt.lunge) * Math.PI) : 0;
    const hop = opt.hop || 0;                    // 점프 여분 픽셀
    const bobY = (moving ? Math.abs(Math.sin(walk)) * 0.05 : Math.sin(t * 2.2 + model.phase) * 0.02 + 0.012) + (opt.bob || 0);
    const lungeZ = lungeSin * 0.24;
    const blink = opt.forceBlink || opt.blink || (((t + model.phase) % 4.1) < 0.12);
    const hurt = !!opt.hurt;
    const idle = Math.sin(t * 2.2 + model.phase);
    const swing = moving ? Math.sin(walk) * 0.78 : idle * 0.06;
    const ang = {
      head: { ax: 'X', a: (moving ? Math.sin(walk * 2) * 0.075 : idle * 0.04) - lungeSin * 0.32 + (opt.pitchHead || 0) },
      armL: { ax: 'X', a: swing - lungeSin * 1.35 },
      armR: { ax: 'X', a: -swing - lungeSin * 1.35 },
      legL: { ax: 'X', a: -swing * 0.95 + lungeSin * 0.12 },
      legR: { ax: 'X', a: swing * 0.95 - lungeSin * 0.12 },
      tail: { ax: 'Y', a: Math.sin(t * 3.4 + model.phase) * 0.38 + (moving ? Math.sin(walk * 0.5) * 0.16 : 0) + lungeSin * 0.5 },
      wingL: { ax: 'Z', a: -(0.28 + Math.sin(t * (moving ? 9 : 5.5)) * 0.38 + lungeSin * 0.55) },
      wingR: { ax: 'Z', a: (0.28 + Math.sin(t * (moving ? 9 : 5.5)) * 0.38 + lungeSin * 0.55) },
    };
    const bones = model.bones;
    const cosA = {}, sinA = {};
    for (const k in ang) { cosA[k] = Math.cos(ang[k].a); sinA[k] = Math.sin(ang[k].a); }

    /* 접지 그림자 */
    if (opt.shadow !== false) {
      const shrink = clamp01(1 - hop / Math.max(1, sc) - Math.abs(bobY) * 0.6);
      const shR = sc * (0.38 + 0.05 * stage) * (0.72 + 0.28 * shrink);
      ctx.save();
      ctx.globalAlpha = 0.26 + 0.1 * shrink;
      ctx.fillStyle = '#14102a';
      ctx.beginPath(); ctx.ellipse(cx, gy + sc * 0.03, shR, shR * 0.36, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }

    /* 초월 단계별 발밑 마법진 · 후광 · 잔상 · 림라이트 */
    if (stage >= 1) {
      ctx.save();
      ctx.translate(cx, gy + sc * 0.02); ctx.scale(1, 0.42);
      // ★1: 얇은 발밑 마법진 + 회전 속성 후광 링
      ctx.globalAlpha = 0.78; ctx.strokeStyle = eCol; ctx.lineWidth = Math.max(1.6, sc * 0.035);
      ctx.beginPath(); ctx.arc(0, 0, sc * 0.46, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.58; ctx.setLineDash([sc * 0.12, sc * 0.08]); ctx.lineWidth = Math.max(1.4, sc * 0.03);
      ctx.save(); ctx.rotate(t * 1.4); ctx.beginPath(); ctx.arc(0, 0, sc * 0.56, 0, TAU); ctx.stroke(); ctx.restore();
      ctx.setLineDash([]);
      if (stage >= 2) { // ★2+: 이중 마법진(역회전)
        ctx.globalAlpha = 0.6; ctx.lineWidth = Math.max(1.4, sc * 0.028);
        ctx.save(); ctx.rotate(-t * 1.0); ctx.beginPath(); ctx.arc(0, 0, sc * 0.33, 0, TAU); ctx.stroke();
        ctx.fillStyle = eSoft;
        for (let q = 0; q < 4; q++) { const a = q * TAU / 4; ctx.beginPath(); ctx.arc(Math.cos(a) * sc * 0.40, Math.sin(a) * sc * 0.40, sc * 0.022, 0, TAU); ctx.fill(); }
        ctx.restore();
      }
      if (stage >= 3) { // 발광 헤일로
        const g = ctx.createRadialGradient(0, 0, sc * 0.1, 0, 0, sc * 0.82);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.58, eCol); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = 0.20 + 0.05 * stage; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, sc * 0.82, 0, TAU); ctx.fill();
      }
      ctx.restore();
      // ★2+: 발걸음 잔상
      if (stage >= 2 && moving) {
        const fdx = syaw * sc, fdy = cyaw * SINP * sc;
        for (let q = 1; q <= (stage >= 5 ? 3 : 2); q++) {
          ctx.save(); ctx.globalAlpha = 0.17 - q * 0.04; ctx.fillStyle = eCol;
          ctx.beginPath(); ctx.ellipse(cx - fdx * 0.30 * q, gy - fdy * 0.30 * q - sc * 0.26, sc * 0.25, sc * 0.33, 0, 0, TAU); ctx.fill(); ctx.restore();
        }
      }
      // ★4+: 강한 림라이트 헤일로
      if (stage >= 4) {
        ctx.save(); ctx.globalAlpha = stage >= 5 ? 0.42 : 0.28;
        const rg = ctx.createRadialGradient(cx, gy - sc * 0.42, sc * 0.30, cx, gy - sc * 0.42, sc * 0.80);
        rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.78, eCol); rg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(cx, gy - sc * 0.42, sc * 0.80, sc * 0.84, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
    }

    /* 파츠 → 스크린 타원 투영 */
    SCRN = 0;
    const parts = model.parts;
    /* v2.2.0: 호감도 MAX(💖 절친) 전용 오라 스킨 — 은은한 분홍·금빛 후광·발밑 링 (초월 ★오라 위에 부드럽게 겹침) */
    const bondA = !!opt.bondAura;
    if (bondA) {
      const ar = Math.max(sc * 0.92, 30);
      ctx.save();
      const g = ctx.createRadialGradient(cx, gy - sc * 0.38, sc * 0.14, cx, gy - sc * 0.38, ar);
      g.addColorStop(0, 'rgba(255, 214, 232, 0)');
      g.addColorStop(0.50, 'rgba(255, 158, 199, 0.30)');
      g.addColorStop(0.80, 'rgba(255, 209, 102, 0.20)');
      g.addColorStop(1, 'rgba(255, 209, 102, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(cx, gy - sc * 0.38, ar, ar * 0.94, 0, 0, TAU); ctx.fill();
      // 발밑 분홍·금빛 하트 링 (회전 점선)
      const rr = Math.max(sc * 0.58, 22);
      ctx.globalAlpha = 0.58 + Math.sin(t * 2.6 + model.phase) * 0.16;
      ctx.strokeStyle = '#ffb3d1'; ctx.lineWidth = Math.max(1.8, sc * 0.03);
      ctx.beginPath(); ctx.ellipse(cx, gy + sc * 0.02, rr, rr * 0.36, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.85)'; ctx.setLineDash([Math.max(4, sc * 0.1), Math.max(3, sc * 0.08)]); ctx.lineDashOffset = -t * sc * 0.3;
      ctx.beginPath(); ctx.ellipse(cx, gy + sc * 0.02, rr * 1.16, rr * 0.42, 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      let x = p.x, y = p.y, z = p.z;
      const bn = p.bone;
      if (bn && bn !== 'body' && ang[bn]) {
        const bv = bones[bn]; if (bv) {
          const dx = x - bv[0], dy = y - bv[1], dz = z - bv[2];
          const ax = ang[bn].ax, c = cosA[bn], s = sinA[bn];
          if (ax === 'X') { y = bv[1] + dy * c - dz * s; z = bv[2] + dy * s + dz * c; x = bv[0] + dx; }
          else if (ax === 'Y') { x = bv[0] + dx * c + dz * s; z = bv[2] - dx * s + dz * c; y = bv[1] + dy; }
          else { x = bv[0] + dx * c - dy * s; y = bv[1] + dx * s + dy * c; z = bv[2] + dz; }
        }
      }
      y += bobY; z += lungeZ;
      // yaw 회전
      const X = x * cyaw + z * syaw, Z = -x * syaw + z * cyaw, Y = y;
      const sx = cx + X * sc;
      const sy = gy - Y * COSP * sc + Z * SINP * sc - hop;
      const depth = Y * SINP + Z * COSP;
      // 타원 투영 (A A^T 고유값)
      let rx = p.rx, ry = p.ry, rz = p.rz;
      if (p.eye && blink && !p.glint) ry *= 0.12;
      const aa = rx * cyaw, bb = rz * syaw;
      const m00 = aa * aa + bb * bb;
      const m01 = syaw * cyaw * SINP * (rz * rz - rx * rx);
      const m11 = (rx * syaw * SINP) * (rx * syaw * SINP) + (ry * COSP) * (ry * COSP) + (rz * cyaw * SINP) * (rz * cyaw * SINP);
      const tr = m00 + m11;
      const disc = Math.sqrt(Math.max(0, (m00 - m11) * (m00 - m11) + 4 * m01 * m01));
      const l1 = Math.max(0, (tr + disc) / 2), l2 = Math.max(0, (tr - disc) / 2);
      const a = Math.sqrt(l1) * sc, b = Math.sqrt(l2) * sc;
      const rot = 0.5 * Math.atan2(2 * m01, m00 - m11);
      let kind = p.ring ? 1 : p.flat ? 2 : 0;
      put(sx, sy, a, b, rot, depth, p, kind);
    }

    /* 깊이 정렬 (뒤 → 앞) */
    const order = new Array(SCRN);
    for (let i = 0; i < SCRN; i++) order[i] = i;
    order.sort((i, j) => SCR[i].depth - SCR[j].depth);

    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const flashSpr = getFlash();
    const hurtVis = hurt && (Math.floor(t * 30) % 2 === 0);
    for (let k = 0; k < SCRN; k++) {
      const o = SCR[order[k]]; const p = o.p;
      const alpha = p.alpha !== undefined ? p.alpha : 1;
      ctx.save();
      ctx.translate(o.sx, o.sy); ctx.rotate(o.ang);
      if (o.kind === 1) { // 링
        ctx.globalAlpha = alpha * (0.62 + Math.sin(t * 4 + model.phase) * 0.18);
        ctx.strokeStyle = p.col; ctx.lineWidth = Math.max(1.6, Math.min(o.a, o.b) * 0.5 + 1.6);
        ctx.shadowColor = p.col; ctx.shadowBlur = Math.min(18, o.b * 0.6 + 4);
        ctx.beginPath(); ctx.ellipse(0, 0, o.a, o.b, 0, 0, TAU); ctx.stroke();
        ctx.restore(); continue;
      }
      if (o.kind === 2) { // 납작(feature) 타원 — 외곽선 없음/얇음
        ctx.globalAlpha = alpha;
        const lvl = p.flat;
        ctx.fillStyle = p.col;
        if (lvl === 3) { // eyeRing
          ctx.strokeStyle = p.col; ctx.lineWidth = Math.max(1.4, o.a * 0.5);
          ctx.beginPath(); ctx.ellipse(0, 0, o.a * 0.85, o.b * 0.85, 0, 0, TAU); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.ellipse(0, 0, o.a, o.b, 0, 0, TAU); ctx.fill();
          if (lvl === 2 && !p.glint) { // 눈/코 등 — 상단 하이라이트 살짝
            ctx.globalAlpha = alpha * 0.28; ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(-o.a * 0.25, -o.b * 0.3, o.a * 0.4, o.b * 0.3, 0, 0, TAU); ctx.fill();
          }
          if (lvl === 5) { // 볼터치 — 부드러운 원
            ctx.globalAlpha = alpha * 0.55;
          }
        }
        ctx.restore(); continue;
      }
      // 타원체: 3점 조명 스프라이트
      const spr = hurtVis ? flashSpr : getSprite(p.col, stage >= 1);
      ctx.globalAlpha = alpha;
      const ex = o.a * 1.045, ey = o.b * 1.045;
      ctx.drawImage(spr, -ex, -ey, ex * 2, ey * 2);
      ctx.restore();
    }

    /* ★3+: 몸체 발광 코어 */
    if (stage >= 3) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const cg = ctx.createRadialGradient(cx, gy - sc * 0.46, 0, cx, gy - sc * 0.46, sc * 0.26);
      cg.addColorStop(0, eSoft); cg.addColorStop(0.5, eCol); cg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 0.30 + 0.06 * (stage - 3); ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(cx, gy - sc * 0.46, sc * 0.26, 0, TAU); ctx.fill(); ctx.restore();
    }
    /* ★4+: 3D로 공전하는 속성 오브 (★4 = 3개 · ★5 = 5개) */
    if (stage >= 4) {
      const n = stage >= 5 ? 5 : 3, R = sc * 0.66, orbs = [];
      for (let i = 0; i < n; i++) {
        const a = t * 1.7 + i * TAU / n;
        const lx = Math.cos(a) * R, lz = Math.sin(a) * R;
        const X = lx * cyaw + lz * syaw, Z = -lx * syaw + lz * cyaw;
        orbs.push({ sx: cx + X, sy: gy - sc * (0.52 + Math.sin(t * 2.3 + i * 1.3) * 0.08) + Z * SINP, z: Z * COSP, r: sc * (stage >= 5 ? 0.085 : 0.07) });
      }
      orbs.sort((a, b) => a.z - b.z);
      for (const o of orbs) {
        ctx.save();
        const g = ctx.createRadialGradient(o.sx, o.sy, 1, o.sx, o.sy, o.r * 2.5);
        g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, eSoft); g.addColorStop(0.7, eCol); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = 0.88; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(o.sx, o.sy, o.r * 2.5, 0, TAU); ctx.fill();
        ctx.drawImage(getSprite(eCol, true), o.sx - o.r, o.sy - o.r, o.r * 2, o.r * 2);
        ctx.restore();
      }
    }
    /* ★5: 상시 별빛 파티클 오라 */
    if (stage >= 5) {
      ctx.save();
      for (let i = 0; i < 9; i++) {
        const a = t * 0.9 + i * 2.4, rad = sc * (0.50 + 0.14 * Math.sin(t * 1.3 + i * 1.7));
        const px = cx + Math.cos(a) * rad, py = gy - sc * 0.55 + Math.sin(t * 1.8 + i) * sc * 0.55 + Math.sin(a) * sc * 0.16;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 4.5 + i * 2.1));
        ctx.globalAlpha = 0.9 * tw; ctx.fillStyle = i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? '#ffe066' : eSoft);
        const rr = sc * 0.055 * (0.7 + 0.5 * tw);
        ctx.beginPath(); for (let q = 0; q < 8; q++) { const an = q * Math.PI / 4 + t * 0.6 + i; const r2 = (q % 2 ? 0.4 : 1) * rr; ctx.lineTo(px + Math.cos(an) * r2, py + Math.sin(an) * r2); } ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    /* 별빛 변이 오라 + 반짝이 */
    if (model.mutated) {
      ctx.save();
      ctx.translate(cx, gy - sc * 0.34);
      ctx.scale(1, 1.0);
      const g = ctx.createRadialGradient(0, 0, sc * 0.18, 0, 0, sc * 0.78);
      g.addColorStop(0, 'rgba(183,156,255,0)'); g.addColorStop(0.72, 'rgba(183,156,255,0.20)'); g.addColorStop(1, 'rgba(127,232,212,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, sc * 0.78, 0, TAU); ctx.fill();
      for (let i = 0; i < 5; i++) {
        const a = t * 2.2 + i * TAU / 5, rad = sc * (0.46 + 0.06 * Math.sin(t * 3 + i));
        const px = Math.cos(a) * rad, py = Math.sin(a) * rad * 0.55 - sc * 0.12 + Math.sin(t * 5 + i) * 3;
        const tw = 0.55 + 0.45 * Math.sin(t * 7 + i * 1.7);
        ctx.globalAlpha = 0.85 * tw; ctx.fillStyle = i % 2 ? '#fff6b0' : '#b79cff';
        ctx.beginPath();
        for (let q = 0; q < 8; q++) { const an = q * Math.PI / 4 + t; const rr = (q % 2 ? 0.42 : 1) * sc * 0.075; ctx.lineTo(px + Math.cos(an) * rr, py + Math.sin(an) * rr); }
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    /* v2.2.0: 호감도 MAX 전용 오라 — 공전하는 하트 · 꽃잎 (작은 필드 펫에서도 잘 보이게 최소 크기 확보) */
    if (bondA) {
      const ar = Math.max(sc * 0.64, 38), hr0 = Math.max(sc * 0.085, 5.0);
      ctx.save();
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = t * 1.15 + i * TAU / n;
        const rad = ar * (1 + 0.12 * Math.sin(t * 1.9 + i * 1.3));
        const px = cx + Math.cos(a) * rad;
        const py = gy - sc * 0.52 + Math.sin(t * 2.1 + i) * sc * 0.42 + Math.sin(a) * ar * 0.24;
        const tw = 0.55 + 0.45 * Math.abs(Math.sin(t * 3.4 + i * 1.7));
        const rr = hr0 * (0.86 + 0.22 * Math.sin(t * 2.6 + i));
        const front = Math.sin(a) > -0.15;
        ctx.globalAlpha = (front ? 0.9 : 0.48) * tw;
        if (i % 3 === 0) { // 꽃잎
          ctx.save(); ctx.translate(px, py); ctx.rotate(a * 1.6 + Math.sin(t + i) * 0.5);
          ctx.fillStyle = i % 2 ? '#ffd1e3' : '#ffe6b0';
          ctx.beginPath(); ctx.ellipse(0, 0, rr * 1.25, rr * 0.58, 0, 0, TAU); ctx.fill(); ctx.restore();
        } else {
          ctx.fillStyle = i % 2 ? '#ff8fb3' : '#ffd166';
          fillHeart(ctx, px, py, rr * 1.3, Math.sin(t * 2.2 + i) * 0.32);
        }
      }
      ctx.restore();
    }

    /* 완전 초월 ★5: 상승 별빛 기둥(은은) */
    if (stage >= 5) {
      ctx.save();
      const g = ctx.createLinearGradient(0, gy - sc * 1.5, 0, gy + 4);
      g.addColorStop(0, 'rgba(255,236,150,0)'); g.addColorStop(0.6, 'rgba(255,236,150,0.16)'); g.addColorStop(1, 'rgba(255,236,150,0.28)');
      ctx.fillStyle = g; ctx.fillRect(cx - sc * 0.42, gy - sc * 1.5, sc * 0.84, sc * 1.5);
      ctx.restore();
    }
  }

  /* ── 공개 API ── */
  const API = {
    version: '2.0.0',
    pitch: PITCH,
    dirYaw: DIR_YAW,
    usage: { draw3d: 0, fallback: 0 },
    hasModel(id) { return id === 'trainer' ? true : !!RIGS[id]; },
    roster() { return Object.keys(RIGS); },
    missing(ids) { return (ids || []).filter(id => !this.hasModel(id)); },
    info(id) { const m = getModel(id, 0, false); return m ? { id, parts: m.parts.length, bones: Object.keys(m.bones).length } : null; },
    model(id, stage, mut) { return getModel(id, stage || 0, !!mut); },
    draw(ctx, id, cx, cy, size, opt) {
      const m = getModel(id, opt && opt.transcend, opt && opt.mutation);
      if (!m) { this.usage.fallback++; return false; }
      renderModel(ctx, m, cx, cy, size, opt || {});
      this.usage.draw3d++;
      return true;
    },
    drawTrainer(ctx, cx, cy, size, opt) {
      const m = getModel('trainer', 0, false);
      renderModel(ctx, m, cx, cy, size, opt || {});
      this.usage.draw3d++;
      return true;
    },
    // 3D 모델 미리보기(회전 yaw 고정)
    drawAt(ctx, id, cx, cy, size, yaw, opt) {
      return this.draw(ctx, id, cx, cy, size, Object.assign({}, opt || {}, { yaw }));
    },
  };
  if (typeof window !== 'undefined') window.Pet3D = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
