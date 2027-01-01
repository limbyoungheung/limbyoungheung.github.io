/* ════════════════════════════════════════════════════════════════
   포포몽 (PopoMong) — 탑다운 수집 · 육성 · 던전 RPG
   (100% 오리지널 세계관 · 외부 네트워크/CDN 의존 0)
   ════════════════════════════════════════════════════════════════ */
(() => {
'use strict';

/* ───────────── 0. 유틸 ───────────── */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TILE = 48;
const RES = 2;            // 맵 사전 렌더 해상도 배율
const SAVE_KEY = 'platypusQuestSave_v1';
const MOVE_TIME = 0.145;  // 한 타일 이동 시간(초)
const MAX_LEVEL = 100;                       // v2.0: 만렙 Lv.100 (20레벨마다 스킬 해금)
const SKILL_UNLOCKS = [1, 20, 40, 60, 80, 100];
const TRANSCEND_MAX = 5;                     // 환생(초월) 최대 ★5
const TRANSCEND_BONUS = [0, 0.15, 0.35, 0.60, 0.90, 1.30];   // ★0~★5 영구 강화 누적 배율
const TRANSCEND_AURA = ['#ffe58a', '#ffd166', '#8be8ff', '#ff9de2', '#ffe066'];

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function josa(word, withBatchim, withoutBatchim) {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xAC00 || c > 0xD7A3) return word + withoutBatchim;
  return word + (((c - 0xAC00) % 28) ? withBatchim : withoutBatchim);
}
function withJosa(word, withBatchim, withoutBatchim) { return josa(word, withBatchim, withoutBatchim); }
function fmtTime(sec) {
  sec = Math.floor(sec);
  const m = Math.floor(sec / 60), s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

/* ───────────── 1. 속성 · 직업 · 희귀도 ───────────── */
const TYPES = {
  water:    { id: 'water',    name: '물',   color: '#145fb8', soft: '#d7efff', deep: '#3e9bff', emoji: '💧' },
  grass:    { id: 'grass',    name: '풀',   color: '#1c7a3c', soft: '#dff6e1', deep: '#45b968', emoji: '🍃' },
  fire:     { id: 'fire',     name: '불',   color: '#c23c12', soft: '#ffe0d2', deep: '#ff6b3d', emoji: '🔥' },
  electric: { id: 'electric', name: '번개', color: '#8a6200', soft: '#fff2c2', deep: '#f0b81c', emoji: '⚡' },
  rock:     { id: 'rock',     name: '바위', color: '#6b4a2a', soft: '#efe1cf', deep: '#b08a5a', emoji: '🪨' },
};
const TYPE_ORDER = ['water', 'fire', 'grass', 'rock', 'electric'];
// 상성: 물>불>풀>바위>번개>물
const TYPE_BEATS = { water: 'fire', fire: 'grass', grass: 'rock', rock: 'electric', electric: 'water' };
function typeMult(atkType, defType) {
  if (TYPE_BEATS[atkType] === defType) return 1.5;
  if (TYPE_BEATS[defType] === atkType) return 0.7;
  return 1;
}

const JOBS = {
  warrior:  { id: 'warrior',  name: '검사',       icon: '⚔️', color: '#b8452f', soft: '#ffe0d6', desc: '튼튼한 근접 강타 · 받는 피해 8% 감소' },
  archer:   { id: 'archer',   name: '궁수',       icon: '🏹', color: '#1c7a44', soft: '#dff6e1', desc: '선공 · 연속 화살(2연타) · 치명타 15%' },
  assassin: { id: 'assassin', name: '암살자',     icon: '🗡️', color: '#5b3bb5', soft: '#ebe2ff', desc: '고치명타 25% · 8% 회피 · 급소타' },
  mage:     { id: 'mage',     name: '마법사',     icon: '🔮', color: '#1f5fb8', soft: '#dcebff', desc: '속성 위력 + · 회복 +25% · 별빛 마법진' },
  necro:    { id: 'necro',    name: '네크로맨서', icon: '👻', color: '#4f3aa8', soft: '#e6dcff', desc: '꼬마 유령 소환 · 생기 흡수 · 약화 저주' },
};
const JOB_SIG = { warrior: 'braveSlash', archer: 'doubleArrow', assassin: 'shadowStrike', mage: 'starMagic', necro: 'ghostCall' };

const RARITY = {
  common:   { id: 'common',   name: '일반', mult: 1.0,  cls: 'r0' },
  uncommon: { id: 'uncommon', name: '드문', mult: 0.9,  cls: 'r1' },
  rare:     { id: 'rare',     name: '희귀', mult: 0.82, cls: 'r2' },
  legend:   { id: 'legend',   name: '전설', mult: 0.7,  cls: 'r3' },
};

/* ───────────── 2. 기술 ───────────── */
const MOVES = {
  // ── 물
  splash:      { name: '물장구',        type: 'water',    power: 13, pp: 25, acc: 1.0 },
  bubble:      { name: '거품공격',      type: 'water',    power: 17, pp: 20, acc: 1.0, status: 'wet', statusChance: 0.3 },
  waterGun:    { name: '물대포',        type: 'water',    power: 23, pp: 15, acc: 0.95 },
  aquaJet:     { name: '물보라 돌진',   type: 'water',    power: 29, pp: 10, acc: 0.9 },
  tideCrash:   { name: '연못 폭풍',     type: 'water',    power: 34, pp: 8,  acc: 0.9 },
  goldenWave:  { name: '황금 물결',     type: 'water',    power: 38, pp: 8,  acc: 0.95 },
  frostBreath: { name: '서리 숨결',     type: 'water',    power: 21, pp: 15, acc: 1.0, status: 'wet', statusChance: 0.35 },
  healMist:    { name: '치유의 물결',   type: 'water',    kind: 'heal', healRatio: 0.32, pp: 5, acc: 1.0 },
  hotSpring:   { name: '온천 목욕',     type: 'rock',     kind: 'heal', healRatio: 0.35, pp: 6, acc: 1.0 },
  // ── 풀
  leafCut:     { name: '잎사귀 베기',   type: 'grass',    power: 20, pp: 20, acc: 1.0 },
  vineWhip:    { name: '덩굴 채찍',     type: 'grass',    power: 27, pp: 12, acc: 0.95 },
  pollen:      { name: '꽃가루',        type: 'grass',    kind: 'debuff', stat: 'atk', pp: 15, acc: 1.0 },
  mossBomb:    { name: '이끼 폭탄',     type: 'grass',    power: 18, pp: 15, acc: 1.0, status: 'paralyze', statusChance: 0.2 },
  appleDrop:   { name: '사과 낙하',     type: 'grass',    power: 30, pp: 10, acc: 0.95 },
  // ── 불
  ember:       { name: '불씨 튀기기',   type: 'fire',     power: 15, pp: 20, acc: 1.0 },
  flameBreath: { name: '불꽃 숨결',     type: 'fire',     power: 22, pp: 15, acc: 1.0, status: 'burn', statusChance: 0.28 },
  fireDash:    { name: '화염 돌진',     type: 'fire',     power: 31, pp: 10, acc: 0.9, status: 'burn', statusChance: 0.12 },
  flameArmor:  { name: '불꽃 갑옷',     type: 'fire',     kind: 'buff', pp: 10, acc: 1.0 },
  smokePuff:   { name: '연기 폭풍',     type: 'fire',     kind: 'debuff', stat: 'atk', pp: 12, acc: 1.0 },
  // ── 번개
  spark:       { name: '전기 스파크',   type: 'electric', power: 18, pp: 20, acc: 1.0, status: 'paralyze', statusChance: 0.3 },
  thunder:     { name: '번개 번쩍',     type: 'electric', power: 29, pp: 10, acc: 0.9 },
  staticZap:   { name: '정전기 찌릿',   type: 'electric', power: 14, pp: 18, acc: 1.0, status: 'paralyze', statusChance: 0.15 },
  ionBeam:     { name: '이온 빛줄기',   type: 'electric', power: 24, pp: 12, acc: 0.95 },
  goldenBolt:  { name: '황금 번개',     type: 'electric', power: 33, pp: 10, acc: 0.95 },
  // ── 바위
  pebbleToss:  { name: '돌멩이 던지기', type: 'rock',     power: 18, pp: 20, acc: 1.0 },
  stonePillar: { name: '돌기둥',        type: 'rock',     power: 27, pp: 12, acc: 0.95 },
  hardShell:   { name: '단단한 껍질',   type: 'rock',     kind: 'buff', pp: 10, acc: 1.0 },
  sandStorm:   { name: '모래 폭풍',     type: 'rock',     kind: 'debuff', stat: 'atk', pp: 10, acc: 1.0 },
  crystalBurst:{ name: '수정 파열',     type: 'rock',     power: 24, pp: 10, acc: 0.95 },
  kingQuake:   { name: '왕의 땅울림',   type: 'rock',     power: 34, pp: 8,  acc: 0.9 },
  // ── 직업 시그니처 (type:'self' → 사용자 속성)
  braveSlash:  { name: '용맹한 강타',   type: 'self',     power: 30, pp: 8,  acc: 0.95, crit: 0.25 },
  doubleArrow: { name: '연속 화살',     type: 'self',     power: 15, pp: 12, acc: 0.95, hits: 2 },
  shadowStrike:{ name: '그림자 급소타', type: 'self',     power: 26, pp: 10, acc: 1.0, crit: 0.5 },
  starMagic:   { name: '별빛 마법진',   type: 'self',     power: 28, pp: 8,  acc: 1.0 },
  ghostCall:   { name: '꼬마 유령 부르기', type: 'self',  power: 17, pp: 12, acc: 1.0, follow: 0.6 },
  lifeDrain:   { name: '생기 흡수',     type: 'self',     power: 22, pp: 10, acc: 0.95, drain: 0.5 },
  soulWhisper: { name: '영혼의 속삭임', type: 'self',     kind: 'soul', pp: 10, acc: 1.0 },
};
function moveType(move, critter) {
  return move.type === 'self' ? SPECIES[critter.species].type : move.type;
}

/* ───────────── 3. 크리터 24종 + 수호자 2종 ───────────── */
const SPECIES = {
  platy1: { dex: 1, name: '아기 오리너구리', type: 'water', job: 'warrior', rarity: 'legend',
    base: { hp: 42, atk: 12, def: 9, spd: 9 },
    learn: [[1, 'splash'], [1, 'bubble'], [1, 'braveSlash'], [4, 'waterGun'], [8, 'aquaJet'], [12, 'healMist']],
    evolve: { level: 8, to: 'platy2' }, art: { kind: 'img', img: 5 },
    desc: '겁 없이 던전으로 뛰어드는 스타터 파트너. Lv.8에 꼬마 탐험가, Lv.16에 왕관 수호자로 진화!' },
  platy2: { dex: 1, name: '꼬마 탐험가 오리', type: 'water', job: 'warrior', rarity: 'legend',
    base: { hp: 54, atk: 15, def: 12, spd: 12 },
    learn: [[8, 'aquaJet'], [10, 'tideCrash'], [12, 'healMist']],
    evolve: { level: 16, to: 'platy3' }, art: { kind: 'img', img: 8 },
    desc: '모험가로 한 뼘 성장한 오리너구리. 물보라 돌진이 힘차졌다.' },
  platy3: { dex: 1, name: '왕관 오리 수호자', type: 'water', job: 'warrior', rarity: 'legend',
    base: { hp: 70, atk: 20, def: 16, spd: 15 },
    learn: [[16, 'goldenWave'], [20, 'tideCrash'], [24, 'healMist']],
    evolve: null, art: { kind: 'img', img: 24, crown: true },
    desc: '황금 왕관을 쓴 최종 진화형. 민트 마을의 자랑스러운 수호자!' },

  otter: { dex: 2, name: '아기 수달', type: 'water', job: 'mage', rarity: 'common',
    base: { hp: 40, atk: 12, def: 9, spd: 12 },
    learn: [[1, 'splash'], [1, 'bubble'], [5, 'waterGun'], [6, 'starMagic'], [9, 'aquaJet'], [12, 'healMist']],
    art: { kind: 'vec', id: 'otter' }, desc: '조개를 품에 안고 다니는 아기 수달. 물보라와 별빛 마법을 다룬다.' },
  penguin: { dex: 3, name: '아기 펭귄', type: 'water', job: 'mage', rarity: 'uncommon',
    base: { hp: 45, atk: 13, def: 11, spd: 10 },
    learn: [[1, 'splash'], [1, 'bubble'], [6, 'frostBreath'], [6, 'starMagic'], [10, 'waterGun'], [13, 'aquaJet']],
    art: { kind: 'vec', id: 'penguin' }, desc: '던전 깊은 곳에서 만나는 귀여운 대장. 빨간 목도리가 트레이드마크.' },
  harpseal: { dex: 4, name: '하프물범', type: 'water', job: 'mage', rarity: 'uncommon',
    base: { hp: 52, atk: 11, def: 14, spd: 7 },
    learn: [[1, 'bubble'], [1, 'splash'], [5, 'healMist'], [6, 'starMagic'], [8, 'frostBreath'], [12, 'tideCrash']],
    art: { kind: 'vec', id: 'harpseal' }, desc: '복슬복슬 하얀 물범. 잔잔한 연못에서 회복 마법을 익힌 마법사.' },
  turtle: { dex: 5, name: '아기 거북', type: 'water', job: 'warrior', rarity: 'common',
    base: { hp: 50, atk: 11, def: 15, spd: 6 },
    learn: [[1, 'splash'], [1, 'hardShell'], [5, 'bubble'], [6, 'braveSlash'], [9, 'waterGun'], [13, 'tideCrash']],
    art: { kind: 'vec', id: 'turtle' }, desc: '단단한 등껍질이 자랑인 느긋한 수호자. 껍질을 세우고 강타를 날린다.' },

  quokka: { dex: 6, name: '쿼카', type: 'grass', job: 'archer', rarity: 'common',
    base: { hp: 44, atk: 11, def: 11, spd: 10 },
    learn: [[1, 'leafCut'], [1, 'pollen'], [6, 'doubleArrow'], [6, 'hotSpring'], [9, 'vineWhip'], [13, 'appleDrop']],
    art: { kind: 'vec', id: 'quokka' }, desc: '항상 웃는 볼빵빵 쿼카. 연속 화살로 멀리서도 활약하는 궁수.' },
  hedgehog: { dex: 7, name: '고슴도치', type: 'grass', job: 'mage', rarity: 'common',
    base: { hp: 42, atk: 13, def: 13, spd: 9 },
    learn: [[1, 'leafCut'], [1, 'mossBomb'], [6, 'starMagic'], [7, 'pollen'], [9, 'appleDrop'], [13, 'vineWhip']],
    art: { kind: 'vec', id: 'hedgehog' }, desc: '뾰족한 가시에 사과를 얹은 풀속성 마법사. 작은 가시 마법이 앙증맞다.' },
  koala: { dex: 8, name: '코알라', type: 'grass', job: 'archer', rarity: 'uncommon',
    base: { hp: 46, atk: 14, def: 11, spd: 8 },
    learn: [[1, 'leafCut'], [1, 'pollen'], [6, 'doubleArrow'], [7, 'vineWhip'], [9, 'mossBomb'], [12, 'appleDrop']],
    art: { kind: 'vec', id: 'koala' }, desc: '유칼립투스 잎을 문 코알라 궁수. 졸린 눈으로도 화살을 정확히 쏜다.' },
  panda: { dex: 9, name: '아기 판다', type: 'grass', job: 'mage', rarity: 'rare',
    base: { hp: 50, atk: 15, def: 12, spd: 8 },
    learn: [[1, 'leafCut'], [1, 'mossBomb'], [6, 'starMagic'], [7, 'vineWhip'], [10, 'pollen'], [14, 'appleDrop']],
    art: { kind: 'vec', id: 'panda' }, desc: '대나무 순을 든 희귀 아기 판다. 느긋하지만 마법 위력은 묵직하다.' },
  alpaca: { dex: 10, name: '알파카', type: 'grass', job: 'archer', rarity: 'uncommon',
    base: { hp: 44, atk: 12, def: 11, spd: 13 },
    learn: [[1, 'leafCut'], [1, 'pollen'], [5, 'hotSpring'], [6, 'doubleArrow'], [8, 'mossBomb'], [12, 'vineWhip']],
    art: { kind: 'vec', id: 'alpaca' }, desc: '솜사탕처럼 복슬복슬한 알파카. 온천 목욕으로 파티를 챙긴다.' },

  sandfox: { dex: 11, name: '사막여우', type: 'fire', job: 'assassin', rarity: 'uncommon',
    base: { hp: 38, atk: 14, def: 8, spd: 15 },
    learn: [[1, 'ember'], [1, 'flameBreath'], [6, 'shadowStrike'], [6, 'fireDash'], [10, 'flameArmor']],
    art: { kind: 'vec', id: 'sandfox' }, desc: '큰 귀와 복슬 꼬리를 가진 스피드 암살자. 그림자처럼 파고들어 급소를 노린다.' },
  redpanda: { dex: 12, name: '레서판다', type: 'fire', job: 'assassin', rarity: 'common',
    base: { hp: 40, atk: 14, def: 10, spd: 13 },
    learn: [[1, 'ember'], [1, 'flameBreath'], [6, 'shadowStrike'], [6, 'fireDash'], [10, 'flameArmor']],
    art: { kind: 'vec', id: 'redpanda' }, desc: '동글 귀에 반짝 눈을 가진 줄무늬 꼬리 암살자. 귀여운 얼굴로 기습한다.' },
  firefox: { dex: 13, name: '아기 불여우', type: 'fire', job: 'assassin', rarity: 'common',
    base: { hp: 39, atk: 13, def: 9, spd: 14 },
    learn: [[1, 'ember'], [1, 'flameBreath'], [5, 'fireDash'], [6, 'shadowStrike'], [9, 'flameArmor']],
    art: { kind: 'vec', id: 'firefox' }, desc: '꼬리끝에 불꽃을 달고 다니는 아기 여우. 빠른 발과 불꽃이 무기.' },
  cheetah: { dex: 14, name: '치타', type: 'fire', job: 'assassin', rarity: 'rare',
    base: { hp: 42, atk: 16, def: 9, spd: 18 },
    learn: [[1, 'ember'], [1, 'fireDash'], [6, 'shadowStrike'], [7, 'flameBreath'], [11, 'flameArmor']],
    art: { kind: 'vec', id: 'cheetah' }, desc: '가장 빠른 발을 가진 희귀 치타. 눈물자국 무늬가 귀엽고 일격이 매섭다.' },
  weasel: { dex: 15, name: '족제비', type: 'fire', job: 'assassin', rarity: 'common',
    base: { hp: 38, atk: 13, def: 8, spd: 16 },
    learn: [[1, 'ember'], [1, 'smokePuff'], [5, 'fireDash'], [6, 'shadowStrike'], [9, 'flameBreath']],
    art: { kind: 'vec', id: 'weasel' }, desc: '길쭉한 몸으로 미끄러지듯 움직이는 족제비. 연기로 상대를 헷갈리게 한다.' },

  squirrel: { dex: 16, name: '아기 다람쥐', type: 'electric', job: 'archer', rarity: 'common',
    base: { hp: 37, atk: 13, def: 8, spd: 16 },
    learn: [[1, 'spark'], [1, 'staticZap'], [6, 'doubleArrow'], [6, 'thunder'], [10, 'ionBeam']],
    art: { kind: 'vec', id: 'squirrel' }, desc: '도토리를 꼭 쥔 찌릿찌릿 복슬 꼬리 궁수. 선공 연속 화살이 특기.' },
  owl: { dex: 17, name: '아기 올빼미', type: 'electric', job: 'necro', rarity: 'uncommon',
    base: { hp: 40, atk: 12, def: 10, spd: 12 },
    learn: [[1, 'spark'], [1, 'ghostCall'], [6, 'lifeDrain'], [10, 'soulWhisper'], [13, 'thunder']],
    art: { kind: 'vec', id: 'owl' }, desc: '동글 눈의 꼬마 영혼술사. 보라 도깨비불과 함께 수정 동굴을 지킨다.' },
  hamster: { dex: 18, name: '햄스터', type: 'electric', job: 'necro', rarity: 'common',
    base: { hp: 44, atk: 11, def: 12, spd: 10 },
    learn: [[1, 'spark'], [1, 'ghostCall'], [5, 'lifeDrain'], [9, 'soulWhisper'], [12, 'ionBeam']],
    art: { kind: 'vec', id: 'hamster' }, desc: '볼주머니가 빵빵한 햄스터 영혼술사. 귀여운 유령을 불러 생기를 흡수한다.' },
  meerkat: { dex: 19, name: '미어캣', type: 'electric', job: 'archer', rarity: 'uncommon',
    base: { hp: 38, atk: 13, def: 9, spd: 15 },
    learn: [[1, 'spark'], [1, 'staticZap'], [6, 'doubleArrow'], [6, 'ionBeam'], [10, 'thunder']],
    art: { kind: 'vec', id: 'meerkat' }, desc: '꼿꼿이 서서 망을 보는 미어캣 궁수. 번개 화살을 빠르게 쏘아댄다.' },

  raccoon: { dex: 20, name: '라쿤', type: 'rock', job: 'warrior', rarity: 'common',
    base: { hp: 46, atk: 12, def: 14, spd: 10 },
    learn: [[1, 'pebbleToss'], [1, 'hardShell'], [5, 'sandStorm'], [6, 'braveSlash'], [9, 'stonePillar'], [13, 'crystalBurst']],
    art: { kind: 'vec', id: 'raccoon' }, desc: '줄무늬 꼬리와 가면을 쓴 말썽꾸러기 탱커. 장난치다 강타까지 날린다.' },
  mole: { dex: 21, name: '두더지', type: 'rock', job: 'necro', rarity: 'common',
    base: { hp: 44, atk: 13, def: 12, spd: 8 },
    learn: [[1, 'pebbleToss'], [1, 'ghostCall'], [5, 'lifeDrain'], [9, 'soulWhisper'], [12, 'stonePillar'], [14, 'crystalBurst']],
    art: { kind: 'vec', id: 'mole' }, desc: '동글 코와 삽 발, 안전모를 쓴 수정 동굴 대표 영혼술사. 대장 두더지 왕의 후배!' },
  capybara: { dex: 22, name: '카피바라', type: 'rock', job: 'warrior', rarity: 'uncommon',
    base: { hp: 54, atk: 11, def: 13, spd: 7 },
    learn: [[1, 'pebbleToss'], [1, 'hardShell'], [5, 'hotSpring'], [6, 'braveSlash'], [9, 'stonePillar'], [13, 'crystalBurst']],
    art: { kind: 'vec', id: 'capybara' }, desc: '머리 위에 귤을 얹은 든든한 탱커. 온천 목욕으로 파티를 회복시키는 검사.' },
  tanuki: { dex: 23, name: '너구리', type: 'rock', job: 'necro', rarity: 'common',
    base: { hp: 46, atk: 12, def: 12, spd: 10 },
    learn: [[1, 'pebbleToss'], [1, 'ghostCall'], [5, 'lifeDrain'], [9, 'soulWhisper'], [12, 'hardShell'], [13, 'stonePillar']],
    art: { kind: 'vec', id: 'tanuki' }, desc: '동글눈 너구리 영혼술사. 도깨비불을 데리고 밤길을 산책한다.' },
  bear: { dex: 24, name: '아기 곰', type: 'rock', job: 'warrior', rarity: 'rare',
    base: { hp: 50, atk: 15, def: 12, spd: 7 },
    learn: [[1, 'pebbleToss'], [1, 'hardShell'], [6, 'braveSlash'], [6, 'stonePillar'], [10, 'crystalBurst'], [14, 'kingQuake']],
    art: { kind: 'vec', id: 'bear' }, desc: '꿀단지를 노리는 희귀 아기 곰. 포근한 품으로 앞장서는 검사.' },

  // ─ 수호자 (도감 24종과 별도)
  moleKing: { dex: 0, name: '대장 두더지 왕', type: 'rock', job: 'necro', rarity: 'legend', boss: true, hpMult: 1.5,
    base: { hp: 46, atk: 13, def: 14, spd: 9 },
    learn: [[1, 'stonePillar'], [1, 'soulWhisper'], [1, 'hardShell'], [1, 'kingQuake']],
    art: { kind: 'vec', id: 'moleKing' }, desc: '수정 동굴 3층의 수호자. 금관과 망토를 두른 대장 두더지.' },
  capySage: { dex: 0, name: '황금 카피바라 현자', type: 'water', job: 'mage', rarity: 'legend', boss: true, hpMult: 1.5,
    base: { hp: 55, atk: 15, def: 14, spd: 10 },
    learn: [[1, 'goldenWave'], [1, 'healMist'], [1, 'goldenBolt'], [1, 'hardShell']],
    art: { kind: 'vec', id: 'capySage' }, desc: '별빛 연못 유적의 최종 수호자. 황금빛 온기로 연못을 지킨다.' },
};

const DEX_ORDER = [
  'platy1', 'otter', 'penguin', 'harpseal', 'turtle',
  'quokka', 'hedgehog', 'koala', 'panda', 'alpaca',
  'sandfox', 'redpanda', 'firefox', 'cheetah', 'weasel',
  'squirrel', 'owl', 'hamster', 'meerkat',
  'raccoon', 'mole', 'capybara', 'tanuki', 'bear',
];
// 도감 번호 → 대표 종
const DEX_BY_NO = {};
DEX_ORDER.forEach((sid, i) => { DEX_BY_NO[SPECIES[sid].dex] = sid; });
const DEX_CHAIN = { 1: ['platy1', 'platy2', 'platy3'] };

/* ───────────── 4. 서식지 (구역별 출현 표) ───────────── */
const HABITATS = {
  town: [
    { s: 'quokka', min: 2, max: 4, w: 20 }, { s: 'hedgehog', min: 2, max: 4, w: 20 },
    { s: 'squirrel', min: 2, max: 4, w: 22 }, { s: 'hamster', min: 2, max: 4, w: 20 },
    { s: 'tanuki', min: 2, max: 4, w: 16 }, { s: 'weasel', min: 3, max: 5, w: 10 },
    { s: 'raccoon', min: 3, max: 5, w: 6 }, { s: 'meerkat', min: 3, max: 5, w: 5 },
  ],
  meadow: [
    { s: 'quokka', min: 3, max: 5, w: 16 }, { s: 'hedgehog', min: 3, max: 5, w: 14 },
    { s: 'otter', min: 3, max: 6, w: 16 }, { s: 'turtle', min: 3, max: 6, w: 12 },
    { s: 'firefox', min: 4, max: 6, w: 14 }, { s: 'koala', min: 4, max: 6, w: 12 },
    { s: 'alpaca', min: 4, max: 6, w: 8 }, { s: 'tanuki', min: 3, max: 5, w: 10 },
    { s: 'capybara', min: 4, max: 6, w: 5 }, { s: 'panda', min: 5, max: 7, w: 3 },
  ],
  cave1: [
    { s: 'raccoon', min: 6, max: 8, w: 20 }, { s: 'mole', min: 6, max: 8, w: 24 },
    { s: 'owl', min: 6, max: 8, w: 20 }, { s: 'redpanda', min: 6, max: 8, w: 20 },
    { s: 'firefox', min: 6, max: 8, w: 12 }, { s: 'meerkat', min: 7, max: 9, w: 6 },
  ],
  cave2: [
    { s: 'mole', min: 8, max: 10, w: 24 }, { s: 'owl', min: 8, max: 10, w: 22 },
    { s: 'sandfox', min: 8, max: 10, w: 16 }, { s: 'weasel', min: 8, max: 10, w: 16 },
    { s: 'redpanda', min: 8, max: 10, w: 16 }, { s: 'bear', min: 9, max: 11, w: 5 },
  ],
  cave3: [
    { s: 'mole', min: 10, max: 12, w: 20 }, { s: 'owl', min: 10, max: 12, w: 18 },
    { s: 'penguin', min: 10, max: 12, w: 18 }, { s: 'meerkat', min: 10, max: 12, w: 14 },
    { s: 'sandfox', min: 10, max: 12, w: 16 }, { s: 'bear', min: 11, max: 13, w: 10 },
    { s: 'cheetah', min: 11, max: 13, w: 5 },
  ],
  ruins: [
    { s: 'otter', min: 12, max: 14, w: 12 }, { s: 'penguin', min: 12, max: 14, w: 14 },
    { s: 'harpseal', min: 12, max: 14, w: 14 }, { s: 'turtle', min: 12, max: 14, w: 12 },
    { s: 'alpaca', min: 12, max: 15, w: 12 }, { s: 'sandfox', min: 12, max: 15, w: 10 },
    { s: 'cheetah', min: 13, max: 15, w: 5 }, { s: 'bear', min: 13, max: 15, w: 9 },
    { s: 'capybara', min: 13, max: 15, w: 10 },
  ],
};
const ABYSS_SPECIES = DEX_ORDER.slice();

function pickFromTable(zone, rng) {
  const table = zone === 'abyss' ? ABYSS_SPECIES.map(s => ({ s, min: 14, max: 15, w: 10 })) : HABITATS[zone];
  if (!table) return { s: 'quokka', level: 3 };
  let total = 0; for (const e of table) total += e.w;
  let r = (rng ? rng() : Math.random()) * total;
  for (const e of table) { r -= e.w; if (r <= 0) return { s: e.s, level: e.min + Math.floor((rng ? rng() : Math.random()) * (e.max - e.min + 1)) }; }
  const last = table[table.length - 1];
  return { s: last.s, level: last.min };
}

/* ───────────── 5. 구역 메타 ───────────── */
const ZONES = {
  town:    { id: 'town',    name: '민트 마을',        icon: '🏡', sub: '회복의 샘과 투기장이 있는 고향', kind: 'town',   music: 'town' },
  meadow:  { id: 'meadow',  name: '이슬 풀숲',        icon: '🌿', sub: '야생 친구들이 사는 초원',       kind: 'meadow', music: 'meadow' },
  cave1:   { id: 'cave1',   name: '황금 광산 1층',    icon: '⛏️', sub: '금빛 광석과 등불이 반짝이는 광산', kind: 'cave',   music: 'cave' },
  cave2:   { id: 'cave2',   name: '황금 광산 2층',    icon: '⛏️', sub: '회복 수정과 금맥이 잠든 광산',     kind: 'cave',   music: 'cave' },
  cave3:   { id: 'cave3',   name: '황금 광산 3층',    icon: '👑', sub: '대장 두더지 왕의 황금 제단',       kind: 'cave',   music: 'cave' },
  ruins:   { id: 'ruins',   name: '용암 다리',         icon: '🌋', sub: '황금 카피바라 현자가 지키는 용암 계곡의 다리', kind: 'ruins', music: 'ruins' },
  abyss:   { id: 'abyss',   name: '무한 심층',        icon: '🌀', sub: '끝없이 깊어지는 심연 던전',       kind: 'abyss', music: 'abyss' },
};

/* ───────────── 6. 아이템 · 상점 ───────────── */
const ITEMS = {
  ballNormal:  { name: '우정 구슬',       kind: 'ball', mult: 0.55, color: '#ff8fa3', desc: '기본 포획 구슬' },
  ballBright:  { name: '빛나는 구슬',     kind: 'ball', mult: 0.78, color: '#ffd166', desc: '포획률이 높은 구슬' },
  ballRainbow: { name: '무지개 구슬',     kind: 'ball', mult: 1.0,  color: '#9d8cff', desc: '최고급 포획 구슬' },
  ballGolden:  { name: '황금 우정 구슬',  kind: 'ball', mult: 1.25, color: '#ffc93c', desc: '전설급 포획 구슬 (명예 상점 교환)' },
  berry:       { name: '회복 열매',       kind: 'heal', heal: 45, desc: '체력을 45 회복한다' },
  boost:       { name: '강화약',          kind: 'boost', desc: '3턴 동안 공격력이 올라간다' },
  ether:       { name: '기력의 물',       kind: 'pp', pp: 6, desc: 'PP가 줄어든 기술 하나를 +6 회복' },
  expCandy:    { name: '경험치 사탕',     kind: 'exp', exp: 300, desc: '대표 파트너에게 경험치 300' },
  statTonic:   { name: '스탯 강화약',     kind: 'stat', desc: '대표 파트너 영구 강화 (최대HP+8 · 공격+2 · 방어+2)' },
  luckyCharm:  { name: '행운 부적',       kind: 'charm', desc: '사용하면 다음 5회 부화 동안 희귀·전설 가중치 ×1.5 · 별빛 변이 +3%p (부화장 탭 또는 가방에서 사용)' },
};
const SHOP_ITEMS = [
  { key: 'ballNormal',  price: 60 },
  { key: 'ballBright',  price: 240 },
  { key: 'ballRainbow', price: 520 },
  { key: 'berry',       price: 45 },
  { key: 'boost',       price: 160 },
  { key: 'ether',       price: 90 },
  { key: 'eggCommon',   egg: 'common',   price: 120 },
  { key: 'eggUncommon', egg: 'uncommon', price: 340 },
  { key: 'eggRare',     egg: 'rare',     price: 900 },
  { key: 'luckyCharm',  price: 280 },
];
const DEFAULT_BAG = { ballNormal: 5, ballBright: 0, ballRainbow: 0, ballGolden: 0, berry: 3, boost: 1, ether: 0, expCandy: 0, statTonic: 0, luckyCharm: 0 };

/* ───────────── 7. 투기장 · 랭킹 ───────────── */
const ARENA_MODES = {
  solo: { id: 'solo', name: '1:1 개인전', icon: '⚔️', desc: '대표 파트너 1마리 vs 상대 에이스 1마리', rp: [18, 26, 36], loss: [5, 8, 11], coins: [3, 4, 6], gold: [100, 160, 240] },
  team: { id: 'team', name: '파티 팀전', icon: '🛡️', desc: '최대 6마리 파티 vs 라이벌 팀', rp: [22, 32, 44], loss: [6, 10, 14], coins: [4, 6, 8], gold: [130, 210, 310] },
};
const TIERS = [
  { id: 'bronze',   name: '브론즈',   min: 0,    color: '#a8764c', reward: '명예 코인 20 · 회복 열매 3' },
  { id: 'silver',   name: '실버',     min: 100,  color: '#7f95aa', reward: '명예 코인 50 · 빛나는 구슬 2' },
  { id: 'gold',     name: '골드',     min: 250,  color: '#c9961c', reward: '명예 코인 100 · 무지개 구슬 1' },
  { id: 'platinum', name: '플래티넘', min: 450,  color: '#2f9ba3', reward: '명예 코인 180 · 경험치 사탕 2' },
  { id: 'diamond',  name: '다이아',   min: 750,  color: '#3f6fe0', reward: '명예 코인 260 · 무지개 구슬 2' },
  { id: 'master',   name: '마스터',   min: 1100, color: '#9a4de0', reward: '명예 코인 400 · 황금 우정 구슬 2 · 희귀 스킨 「황금 오리 왕관」' },
];
const TIER_UP_DIA = [0, 5, 8, 10, 12, 20];
function tierIndexOf(rp) { let idx = 0; for (let i = 0; i < TIERS.length; i++) if (rp >= TIERS[i].min) idx = i; return idx; }
function tierOf(rp) { return TIERS[tierIndexOf(rp)]; }

const ARENA_DIFFS = [
  { id: 1, name: '어깨동무 상대', tag: '비슷한 전투력', mult: 0.92, levelFactor: 0.95 },
  { id: 2, name: '한 발 앞선 상대', tag: '조금 강한 상대', mult: 1.18, levelFactor: 1.12 },
  { id: 3, name: '상위 도전자', tag: '강한 상대', mult: 1.48, levelFactor: 1.3 },
];
const ARENA_NAMES = ['번개맞은고구마', '민트솜사탕', '구름발바닥', '돌멩이장군', '복숭아여우', '밤톨대장', '연못지기',
  '수정도둑', '별빛방랑자', '꽃잎검객', '하품쟁이', '영혼술사견습생', '우주펭귄', '당근기사', '메밀묵', '솜털곰', '달빛여우', '잠꾸러기'];
const RANK_RIVALS = {
  solo: [
    { name: '번개발 미어캣', animal: '미어캣', rp: 1680, power: 2480 },
    { name: '그림자 치타', animal: '치타', rp: 1220, power: 2150 },
    { name: '연못의 수달', animal: '아기 수달', rp: 940, power: 1880 },
    { name: '용맹한 라쿤', animal: '라쿤', rp: 710, power: 1600 },
    { name: '별빛 올빼미', animal: '아기 올빼미', rp: 520, power: 1320 },
    { name: '사막의 여우', animal: '사막여우', rp: 380, power: 1080 },
    { name: '풀잎 쿼카', animal: '쿼카', rp: 260, power: 860 },
    { name: '하프 물범', animal: '하프물범', rp: 170, power: 640 },
    { name: '도토리 다람쥐', animal: '아기 다람쥐', rp: 100, power: 470 },
    { name: '햄스터 견습생', animal: '햄스터', rp: 45, power: 300 },
  ],
  team: [
    { name: '전설의 오리단', animal: '아기 오리너구리', rp: 1820, power: 6200 },
    { name: '골드 가디언즈', animal: '아기 곰', rp: 1350, power: 5400 },
    { name: '연못 수호대', animal: '하프물범', rp: 1010, power: 4600 },
    { name: '숲의 궁수단', animal: '코알라', rp: 760, power: 3800 },
    { name: '그림자 결사대', animal: '레서판다', rp: 560, power: 3000 },
    { name: '유령 사냥대', animal: '아기 올빼미', rp: 400, power: 2300 },
    { name: '두더지 원정대', animal: '두더지', rp: 280, power: 1700 },
    { name: '풀밭 탐험대', animal: '고슴도치', rp: 180, power: 1200 },
    { name: '번개 전대', animal: '아기 다람쥐', rp: 110, power: 800 },
    { name: '신입 모험단', animal: '너구리', rp: 50, power: 450 },
  ],
};
const HONOR_SHOP = [
  { key: 'ballGolden', cost: 12, name: '황금 우정 구슬', desc: '포획률이 가장 높은 황금 구슬 (1개)' },
  { key: 'expCandy',   cost: 8,  name: '경험치 사탕',   desc: '가방에서 대표 파트너에게 경험치 300' },
  { key: 'statTonic',  cost: 14, name: '스탯 강화약',   desc: '대표 파트너 영구 강화 (최대HP+8 · 공격+2 · 방어+2)' },
];

/* ───────────── 8. 아바타(코스튬) · 특수효과 (별빛 다이아) ───────────── */
const COSTUMES = [
  { id: 'starlight_cloak', name: '별빛 망토',        price: 15, desc: '별이 수놓인 보랏빛 망토' },
  { id: 'explorer_goggles', name: '탐험가 고글',     price: 12, desc: '모자 위에 반짝이는 고글' },
  { id: 'sakura_crown',    name: '벚꽃 화관',        price: 18, desc: '분홍 벚꽃으로 엮은 화관' },
  { id: 'royal_cloak',     name: '왕실 망토',        price: 30, desc: '금실 망토와 작은 왕관' },
  { id: 'winter_scarf',    name: '겨울 목도리',      price: 14, desc: '포근한 줄무늬 목도리' },
  { id: 'space_helmet',    name: '우주 헬멧',        price: 28, desc: '반짝이는 투명 돔 헬멧' },
  { id: 'knight_set',      name: '기사 투구·망토',   price: 22, job: 'warrior', desc: '⚔️ 검사 세트 — 깃털 기사 투구와 망토' },
  { id: 'archer_set',      name: '숲 궁수 모자·망토', price: 22, job: 'archer', desc: '🏹 궁수 세트 — 깃털 모자와 숲 망토' },
  { id: 'shadow_set',      name: '그림자 복면·두건', price: 24, job: 'assassin', desc: '🗡️ 암살자 세트 — 어두운 두건과 복면' },
  { id: 'mage_hat',        name: '별빛 마법모자',    price: 24, job: 'mage', desc: '🔮 마법사 세트 — 별과 달이 그려진 고깔모자' },
  { id: 'necro_set',       name: '꼬마 영혼술사 세트', price: 26, job: 'necro', desc: '👻 네크로맨서 세트 — 보라 고깔모자와 깃 망토' },
];
const EFFECTS = [
  { id: 'golden_star',   name: '황금 별가루',        price: 16, colors: ['#ffd166', '#fff1b8'], desc: '반짝이는 황금 별가루가 감돈다' },
  { id: 'sakura_petal',  name: '벚꽃 잎사귀',        price: 20, colors: ['#ffb7d0', '#ffe0ec'], desc: '분홍 벚꽃 잎사귀가 흩날린다' },
  { id: 'blue_wave',     name: '푸른 물결',          price: 18, colors: ['#6fc3ff', '#c9ecff'], desc: '발밑으로 푸른 물결이 퍼진다' },
  { id: 'lightning_spark', name: '번개 스파크',      price: 18, colors: ['#ffe14d', '#fff7b8'], desc: '지지직 번개 스파크가 튄다' },
  { id: 'flame_ring',    name: '화염 링',            price: 22, colors: ['#ff8a4c', '#ffd166'], desc: '발밑에 화염 고리가 맴돈다' },
  { id: 'rainbow_pillar', name: '무지개 빛기둥',     price: 35, colors: ['#ff8fa3', '#ffd166', '#8be17a', '#6fc3ff', '#c58bff'], desc: '무지개 빛기둥이 캐릭터를 감싼다' },
  { id: 'spirit_aura',   name: '도깨비불 영혼 오라', price: 28, colors: ['#7fe8d4', '#b79cff'], desc: '👻 민트·보라 꼬마 도깨비불이 둥둥 떠다닌다' },
  { id: 'blade_wind',    name: '검기 칼바람',        price: 22, colors: ['#dfe9ff', '#9fc3ff'], desc: '⚔️ 은빛 검기 칼바람이 감돈다' },
  { id: 'feather_arrow', name: '깃털 화살빛',        price: 20, colors: ['#9fe6b8', '#e6fff0'], desc: '🏹 빛나는 깃털이 화살처럼 스친다' },
  { id: 'shadow_mist',   name: '그림자 안개',        price: 24, colors: ['#7a5fd0', '#2f2a55'], desc: '🗡️ 보랏빛 그림자 안개가 피어오른다' },
  { id: 'magic_circle',  name: '마법진 빛',          price: 26, colors: ['#8fb8ff', '#ffe58a'], desc: '🔮 발밑에 별빛 마법진이 회전한다' },
];
const COSTUME_BY_ID = {}; COSTUMES.forEach(c => COSTUME_BY_ID[c.id] = c);
const EFFECT_BY_ID = {}; EFFECTS.forEach(e => EFFECT_BY_ID[e.id] = e);

/* ───────────── 8-B. v1.1.0 오픈필드 동행 펫 · 펫 합성(믹스) 데이터 ───────────── */
const FIELD = {
  MAX_FOLLOW: 3,
  PET_AGGRO: 4.6 * TILE,      // 플레이어 주변 이 반경 안의 야생 몬스터에게 동행 펫이 먼저 달려감 (AUTO 홀드 판정)
  PET_HUNT: 8.0 * TILE,       // v2.0: 동행 펫 실시간 사냥 탐지 반경(화면 시야 안 몬스터에게 달려감)
  PET_SPEED: 250,
  PET_ATTACK_CD: 0.72,
  PET_ATTACK_RANGE: 42,
  MON_AGGRO: 3.4 * TILE,      // 몬스터가 동행 펫/플레이어를 감지하는 반경
  MON_SPEED: 46,
  MON_CHASE_SPEED: 86,
  MON_ATTACK_RANGE: 30,
  MON_ATTACK_CD: 1.5,
  CORE_MAGNET: 3.2 * TILE,    // 이 반경 안이면 코어가 자석처럼 플레이어에게 끌려옴
  CORE_PICK: 22,
  CORE_GRACE: 0.9,            // 떨어지고 잠깐 반짝인 뒤 자석 흡수
  RESPAWN: 2.4,
};
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'legend'];
const RARITY_AURA = { common: 'rgba(255,255,255,0.55)', uncommon: '#6fd6ff', rare: '#c58bff', legend: '#ffd166' };
const MIX_TYPE_SYNERGY = {
  'electric|water': { id: 'storm',   title: '폭풍의', aura: '#e8b400', colors: ['#ffd84a', '#9fd8ff', '#ffffff'], bonus: { hp: 4, atk: 3, def: 1 }, move: 'thunder' },
  'rock|water':     { id: 'deep',    title: '심해',   aura: '#2f8fd8', colors: ['#2f8fd8', '#8fe3ff', '#ffffff'], bonus: { hp: 8, atk: 1, def: 2 }, move: 'tideCrash' },
  'fire|grass':     { id: 'dawn',    title: '새벽',   aura: '#e8703a', colors: ['#ffa66b', '#ffe58a', '#ffffff'], bonus: { hp: 5, atk: 2, def: 1 }, move: 'appleDrop' },
  'fire|rock':      { id: 'volcano', title: '화산의', aura: '#e04a20', colors: ['#ff6b3d', '#ffd166', '#ffffff'], bonus: { hp: 6, atk: 3, def: 0 }, move: 'fireDash' },
  'electric|grass': { id: 'bloom',   title: '뇌전의', aura: '#7aa014', colors: ['#c8f04a', '#fff6b0', '#ffffff'], bonus: { hp: 4, atk: 2, def: 1 }, move: 'ionBeam' },
  'fire|water':     { id: 'steam',   title: '증기의', aura: '#5a9fc0', colors: ['#bfe8ff', '#ff9a7a', '#ffffff'], bonus: { hp: 4, atk: 2, def: 2 }, move: 'bubble' },
  'grass|water':    { id: 'lotus',   title: '연꽃의', aura: '#2f9d7e', colors: ['#6fd6a0', '#8fe3ff', '#ffffff'], bonus: { hp: 6, atk: 1, def: 2 }, move: 'vineWhip' },
  'electric|fire':  { id: 'plasma',  title: '번개불', aura: '#d06a1a', colors: ['#ff9a4a', '#ffe14d', '#ffffff'], bonus: { hp: 2, atk: 4, def: 0 }, move: 'goldenBolt' },
  'electric|rock':  { id: 'magnet',  title: '자석의', aura: '#8a6a2a', colors: ['#b08a5a', '#ffe14d', '#ffffff'], bonus: { hp: 5, atk: 2, def: 2 }, move: 'stonePillar' },
  'grass|rock':     { id: 'forest',  title: '숲의',   aura: '#2f8a4c', colors: ['#58b76a', '#b08a5a', '#ffffff'], bonus: { hp: 7, atk: 1, def: 2 }, move: 'vineWhip' },
};
const MIX_SAME_SYNERGY = { id: 'golden', title: '황금', aura: '#b98206', colors: ['#ffd166', '#fff1b8', '#ffffff'], bonus: { hp: 6, atk: 2, def: 2 }, move: null };
const MIX_MUTATION = { id: 'starlight', title: '별빛', aura: '#8e63e8', colors: ['#b79cff', '#7fe8d4', '#fff6b0'], bonus: { hp: 4, atk: 2, def: 2 }, move: 'starMagic' };
const MIX_MUTATION_CHANCE = 0.12;
/* ───────────── v2.1.2: 알 드랍 밸런스 — 등급별 기본 확률 × 지역 배율 × 정예(×3) · 수호자 확정 ─────────────
   v2.1.1까지는 몬스터 등급별 46/52/62/80%로 너무 잘 떨어졌다("알 드랍률 밸런스패치하고 너무잘떠").
   이제 일반 야생은 지역 평균 9~14% 수준으로 확 낮아져 「오! 알 떴다!」 하는 반가움이 생긴다. */
const GAME_VERSION = '2.3.0';
/* ───────────── v2.3.0: 📖 도감 마스터리 & 수집 보너스 + 필터·검색 ───────────── */
const DEX_TOTAL_SPECIES = 28;   // 도감 24종 + 진화형 2종(꼬마 탐험가·왕관 오리 수호자) + 수호자 2종 = 28종
const DEX_MASTERY_TIERS = [
  { count: 5,  hp: 0.03, atk: 0.02, def: 0.00, crit: 0.00 },   // 5종  — HP +3% · 공 +2%
  { count: 10, hp: 0.06, atk: 0.04, def: 0.02, crit: 0.00 },   // 10종 — HP +6% · 공 +4% · 방 +2%
  { count: 15, hp: 0.10, atk: 0.07, def: 0.05, crit: 0.00 },   // 15종 — HP +10% · 공 +7% · 방 +5%
  { count: 20, hp: 0.14, atk: 0.10, def: 0.08, crit: 0.03 },   // 20종 — HP +14% · 공 +10% · 방 +8% · 크리 +3%
  { count: 24, hp: 0.18, atk: 0.14, def: 0.12, crit: 0.05 },   // 24종 — HP +18% · 공 +14% · 방 +12% · 크리 +5%
  { count: 28, hp: 0.22, atk: 0.18, def: 0.15, crit: 0.08 },   // 28종 전체 — HP +22% · 공 +18% · 방 +15% · 크리 +8%
];
const DEX_TYPE_MASTERY = [
  { count: 3, atk: 0.05, def: 0.05 },                          // 속성별 3종 등록 — 해당 속성 파티원 공·방 +5%
  { count: 5, atk: 0.10, def: 0.10 },                          // 속성별 5종 등록 — 해당 속성 파티원 공·방 +10%
];
const DEX_MASTERY_REWARDS = [
  { count: 5,  gold: 300,  stardust: 20 },
  { count: 10, gold: 500,  stardust: 30, eggCommon: 1 },
  { count: 15, gold: 800,  stardust: 50, luckyCharm: 1 },
  { count: 20, gold: 1200, stardust: 70, eggUncommon: 1 },
  { count: 24, gold: 2000, stardust: 100, luckyCharm: 1, eggRare: 1 },
  { count: 28, gold: 3000, stardust: 150, luckyCharm: 2, eggLegend: 1 },
];
const DEX_NAME_EN = {
  platy1: 'Platypus', platy2: 'Explorer Platypus', platy3: 'Crown Platypus', otter: 'Otter', penguin: 'Penguin',
  harpseal: 'Harp Seal', turtle: 'Turtle', quokka: 'Quokka', hedgehog: 'Hedgehog', koala: 'Koala', panda: 'Panda',
  alpaca: 'Alpaca', sandfox: 'Fennec Fox', redpanda: 'Red Panda', firefox: 'Fire Fox', cheetah: 'Cheetah',
  weasel: 'Weasel', squirrel: 'Squirrel', owl: 'Owl', hamster: 'Hamster', meerkat: 'Meerkat', raccoon: 'Raccoon',
  mole: 'Mole', capybara: 'Capybara', tanuki: 'Tanuki', bear: 'Bear', moleKing: 'Mole King', capySage: 'Capybara Sage',
};
/* ───────────── v2.2.0: 동료 호감도(유대) · 교감 대화 말풍선 · MAX 전용 오라 스킨 ───────────── */
const BOND_MAX = 100;                                              // 호감도 최대 (Lv.5 MAX)
const BOND_LV_THRESHOLDS = [0, 0, 20, 45, 75, 100];                // Lv.1 0 · Lv.2 20 · Lv.3 45 · Lv.4 75 · Lv.5 MAX 100
const BOND_LV_BONUS = [null,
  { atk: 0, def: 0, crit: 0 },                                     // Lv.1
  { atk: 0.02, def: 0.02, crit: 0 },                               // Lv.2 공·방 +2%
  { atk: 0.04, def: 0.04, crit: 0.02 },                            // Lv.3 공·방 +4% · 크리 +2%
  { atk: 0.06, def: 0.06, crit: 0.04 },                            // Lv.4 공·방 +6% · 크리 +4%
  { atk: 0.10, def: 0.10, crit: 0.06 }];                           // Lv.5 MAX 공·방 +10% · 크리 +6% + 💖 절친 배지 · 전용 오라 (v2.2.1부터 오픈필드 스킬 쿨다운 −20% · 위력 +20%)
const BOND_LV_NAME = ['', '첫 만남', '친해짐', '단짝', '영혼의 동료', '절친'];
const BOND_PET_DAILY = 3;                                          // 펫당 하루 교감(쓰다듬기) 3회
const BOND_TOTAL_DAILY = 10;                                       // 전체 하루 교감 10회 (KST 00:00 리셋)
const BOND_PET_GAIN_MIN = 8, BOND_PET_GAIN_MAX = 12;               // 교감 1회 호감도 +8~12
const BOND_WIN_GAIN = 1, BOND_WIN_CD = 8;                          // 오픈필드 동행 전투 승리 +1 (펫당 8초 쿨다운)
const BOND_LEVELUP_GAIN = 3;                                       // 레벨업 +3
const BOND_HATCH_BONUS = 10;                                       // 알 부화 직후 첫 교감 보너스
const BOND_BUBBLE_DUR = 2.4;                                       // 말풍선 자동 페이드아웃 2.4초
const BOND_BUBBLE_CD_MIN = 18, BOND_BUBBLE_CD_MAX = 30;            // 펫당 말풍선 쿨다운 18~30초
/* ───────────── v2.2.1: 🎁 호감도 선물 · ✨ 단짝(Lv.3+)·절친(Lv.5) 오픈필드 스킬 강화 ───────────── */
const BOND_GIFT_DAILY = 3;                                         // 펫당 하루 선물 3회 (교감과 별도 카운트 · KST 00:00 리셋)
const BOND_SKILL_CD = { normal: 5.5, sig: 8.5 };                   // 오픈필드 자동 스킬 기본 쿨다운(초) — 일반 스킬 / 전용스킬
const BOND_SKILL_BONUS = [null,
  { cd: 0, pow: 0 },                                               // Lv.1 첫 만남
  { cd: 0, pow: 0 },                                               // Lv.2 친해짐
  { cd: 0.12, pow: 0.10 },                                         // Lv.3 단짝 — 스킬 쿨다운 −12% · 위력 +10%
  { cd: 0.12, pow: 0.10 },                                         // Lv.4 영혼의 동료 — 단짝 보너스 유지
  { cd: 0.20, pow: 0.20 }];                                        // Lv.5 절친 MAX — 스킬 쿨다운 −20% · 위력 +20%
const BOND_GIFTS = [
  { id: 'berry', name: '달콤 열매 간식', icon: '🍓', cur: 'gold', cost: 120, bond: 12, lines: ['냠냠, 달콤해~!', '열매 최고야!', '달콤한 기운이 솔솔~'] },
  { id: 'macaron', name: '별빛 마카롱', icon: '🍬', cur: 'dust', cost: 15, bond: 20, lines: ['별빛 마카롱, 사르르 녹아~!', '반짝반짝 달콤해!', '별빛처럼 달콤해~'] },
  { id: 'feather', name: '따뜻한 깃털 인형', icon: '🪶', cur: 'dust', cost: 35, bond: 35, lines: ['폭신폭신 최고야~!', '깃털 인형 안고 잘 거야!', '따뜻해서 녹을 것 같아~'] },
  { id: 'eggCommon', name: '일반 알', icon: '🥚', cur: 'egg', egg: 'common', cost: 1, bond: 18, lines: ['알이 반짝반짝! 고마워!', '이 알에서 누가 나올까?', '소중히 품고 있을게!'] },
  { id: 'eggUncommon', name: '드문 알', icon: '🥚', cur: 'egg', egg: 'uncommon', cost: 1, bond: 30, lines: ['드문 알이라니, 신나!', '이야기 속 보물 같아!', '빨리 안고 싶어!'] },
];
const EGG_DROP_BASE = { common: 0.10, uncommon: 0.065, rare: 0.035, legend: 0.02 };   // 몬스터 등급별 기본 알 드랍 확률 (기존 46/52/62/80% → 대폭 하향)
const EGG_DROP_ZONE = { meadow: 1.0, cave1: 1.15, cave2: 1.35, cave3: 1.75, ruins: 1.85, abyss: 1.8 };   // 지역 배율: 광산 심층·용암 다리·무한 심층일수록 더 잘 뜸
const EGG_DROP_ELITE_CHANCE = 0.10;   // 야생 몬스터 중 ★정예 출현 확률
const EGG_DROP_ELITE_MULT = 3.0;       // ★정예 몬스터 알 드랍 확률 배수
const EGG_DROP_CAP = 0.75;             // 배율을 모두 더해도 이 상한을 넘지 않게
function eggDropChance(monsterRarity, zone, opts = {}) {
  const base = EGG_DROP_BASE[monsterRarity] !== undefined ? EGG_DROP_BASE[monsterRarity] : EGG_DROP_BASE.common;
  const zm = EGG_DROP_ZONE[zone] !== undefined ? EGG_DROP_ZONE[zone] : 1.0;
  const em = opts.elite ? EGG_DROP_ELITE_MULT : 1;
  return Math.min(EGG_DROP_CAP, Math.round(base * zm * em * 10000) / 10000);
}
function eggDropZoneRate(zone) {
  // 지역 야생 몬스터 1마리 처치당 평균 알 드랍 확률 (서식지 등급 분포 가중 평균 × 지역 배율, 정예 제외)
  if (!EGG_DROP_ZONE[zone]) return 0;
  const table = zone === 'abyss' ? ABYSS_SPECIES.map(s => ({ s, w: 10 })) : (HABITATS[zone] || []);
  let tot = 0, sum = 0;
  for (const e of table) { const sp = SPECIES[e.s]; if (!sp) continue; const w = e.w || 1; tot += w; sum += w * (EGG_DROP_BASE[sp.rarity] !== undefined ? EGG_DROP_BASE[sp.rarity] : EGG_DROP_BASE.common); }
  return tot ? Math.round(sum / tot * EGG_DROP_ZONE[zone] * 1000) / 1000 : 0;
}

/* ───────────── 8-C. v1.1.1 펫 알 · 부화장(올 랜덤 가챠 · 시간/전투 부화) 데이터 ───────────── */
const EGG_ORDER = ['common', 'uncommon', 'rare', 'legend'];
const EGG_INFO = {
  common:   { id: 'common',   name: '일반 알', time: 60,  reduce: 15, powder: 15,  color: '#9fb0bd', glow: '#eef7fb', flash: ['#ffffff', '#8be17a'], hatchLevel: 5  },
  uncommon: { id: 'uncommon', name: '드문 알', time: 150, reduce: 25, powder: 30,  color: '#4fa8d8', glow: '#cdeeff', flash: ['#cdeeff', '#4fa8ff'], hatchLevel: 8  },
  rare:     { id: 'rare',     name: '희귀 알', time: 300, reduce: 40, powder: 60,  color: '#a05fd9', glow: '#e6d0ff', flash: ['#e9d8ff', '#a05fd9'], hatchLevel: 12 },
  legend:   { id: 'legend',   name: '전설 알', time: 600, reduce: 60, powder: 120, color: '#e0a020', glow: '#fff1b8', flash: ['#fff3c4', '#ffc93c'], hatchLevel: 15 },
};
const EGG_SLOT_MAX = 3;
const EGG_ODDS = {
  common:   [{ r: 'common', p: 0.82 }, { r: 'uncommon', p: 0.15 }, { r: 'rare', p: 0.025 }, { r: 'legend', p: 0.005 }],
  uncommon: [{ r: 'common', p: 0.45 }, { r: 'uncommon', p: 0.45 }, { r: 'rare', p: 0.09 },  { r: 'legend', p: 0.01 }],
  rare:     [{ r: 'common', p: 0.15 }, { r: 'uncommon', p: 0.40 }, { r: 'rare', p: 0.40 },  { r: 'legend', p: 0.05 }],
  legend:   [{ r: 'uncommon', p: 0.15 }, { r: 'rare', p: 0.55 }, { r: 'legend', p: 0.30 }],
};
const EGG_ODDS_TEXT = {
  common:   '일반 82% · 드문 15% · 희귀 2.5% · 전설 0.5%',
  uncommon: '일반 45% · 드문 45% · 희귀 9% · 전설 1%',
  rare:     '일반 15% · 드문 40% · 희귀 40% · 전설 5%',
  legend:   '드문 15% · 희귀 55% · 전설 30%',
};
const EGG_MUTATION_CHANCE = 0.03;   // 별빛 변이 보너스 3%
const EGG_PITY_MAX = 20;            // 20회 안에 희귀 이상 1회 보장
const EGG_DUP_DUST = { common: 4, uncommon: 8, rare: 15, legend: 30 };
const EGG_REWARD = { eggCommon: 'common', eggUncommon: 'uncommon', eggRare: 'rare', eggLegend: 'legend' };

/* ───────────── 8-E. v2.1.0 부화장 강화 · 행운 부적 · 일일 출석 보상(7일 루프) · 별빛 임무 보드 ───────────── */
const INCUBATOR_MAX_LV = 5;
const INCUBATOR_TIME_STEP = 0.08;      // 레벨업마다 부화 시간 -8% (Lv.5 최대 -32%)
const INCUBATOR_LUCK_STEP = 0.05;      // 레벨업마다 희귀·전설 가중치 +5%p (Lv.5 ×1.20)
const INCUBATOR_MUT_STEP = 0.003;      // 레벨업마다 별빛 변이 +0.3%p
const INCUBATOR_UPGRADE_COST = {
  2: { gold: 900,  stardust: 40 },
  3: { gold: 1800, stardust: 70 },
  4: { gold: 3200, stardust: 110 },
  5: { gold: 5200, stardust: 160 },
};
const CHARM_ITEM = 'luckyCharm';
const CHARM_HATCHES = 5;               // 행운 부적 1개 = 다음 5회 부화에 적용
const CHARM_LUCK_BONUS = 0.5;          // 희귀·전설 가중치 ×1.5
const CHARM_MUT_BONUS = 0.03;          // 별빛 변이 +3%p (3% → 6%)
const KST_OFFSET_MS = 9 * 3600 * 1000;
function kstDayKey(nowMs) { return new Date((nowMs === undefined ? Date.now() : nowMs) + KST_OFFSET_MS).toISOString().slice(0, 10); }
const ATTENDANCE_REWARDS = [
  { day: 1, gold: 150, stardust: 10 },
  { day: 2, gold: 200, stardust: 15 },
  { day: 3, eggCommon: 1, gold: 150 },
  { day: 4, gold: 250, stardust: 25, luckyCharm: 1 },
  { day: 5, eggUncommon: 1, gold: 200 },
  { day: 6, gold: 300, stardust: 40, luckyCharm: 1 },
  { day: 7, eggRare: 1, luckyCharm: 1, stardust: 60, gold: 500 },
];
const DAILY_MISSION_COUNT = 3;
const DAILY_BONUS = { stardust: 30, luckyCharm: 1 };
const DAILY_MISSION_ORDER = ['kill', 'hatch', 'mix', 'arena', 'levelup', 'eggfind', 'buy'];
const DAILY_MISSIONS = {
  kill:    { icon: '⚔️', title: '오픈필드 몬스터 10마리 처치', target: 10, reward: { gold: 180, stardust: 12 } },
  hatch:   { icon: '🥚', title: '펫 알 1개 부화하기',          target: 1,  reward: { gold: 150, stardust: 15 } },
  mix:     { icon: '🧬', title: '펫 합성 1회 하기',            target: 1,  reward: { gold: 220, stardust: 15 } },
  arena:   { icon: '🏆', title: '투기장 1회 도전하기',          target: 1,  reward: { gold: 200, stardust: 15 } },
  levelup: { icon: '⬆️', title: '펫 레벨업 1회 달성하기',       target: 1,  reward: { gold: 150, stardust: 15 } },
  eggfind: { icon: '🔍', title: '필드에서 알 2개 줍기',         target: 2,  reward: { gold: 120, stardust: 15 } },
  buy:     { icon: '🛍️', title: '잡화 상점에서 1회 구매하기',   target: 1,  reward: { gold: 100, stardust: 15 } },
};
function dailyMissionPick(dayKey) {
  const rng = mulberry32(hashStr('popomong-daily:' + dayKey));
  const arr = DAILY_MISSION_ORDER.slice();
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
  return arr.slice(0, DAILY_MISSION_COUNT).sort((a, b) => DAILY_MISSION_ORDER.indexOf(a) - DAILY_MISSION_ORDER.indexOf(b));
}


/* ───────────── 8-D. v2.0 스킬 · 전용스킬 · 환생(초월) 시스템 ───────────── */
const ELEM_SKILL = {
  water:    { word: ['물보라', '해류', '빙하', '대해일'], fx: 'wave',  color: '#4aa8ff', deep: '#1f5fd0', soft: '#bfe4ff' },
  fire:     { word: ['불꽃', '용암', '화염', '태양'],     fx: 'beam',  color: '#ff7a3a', deep: '#c9340f', soft: '#ffd166' },
  grass:    { word: ['덩굴', '꽃잎', '가시', '세계수'],   fx: 'ring',  color: '#4fc46a', deep: '#1f8a45', soft: '#c9f5b0' },
  rock:     { word: ['돌멩이', '암석', '대지', '산맥'],   fx: 'burst', color: '#b08a62', deep: '#5f4632', soft: '#e8d1b0' },
  electric: { word: ['스파크', '번개', '뇌전', '천둥'],   fx: 'bolt',  color: '#ffd93d', deep: '#b8860b', soft: '#fff6b0' },
};
const JOB_SKILL = {
  warrior:  { role: '전사',     basic: '기본 베기', tiers: ['강타', '연속 베기', '철벽의 맹세', '폭풍 회전 베기'], kinds: ['attack', 'attack', 'passive', 'aoe'], mult: [1.0, 1.35, 1.6, 0, 2.2] },
  archer:   { role: '궁수',     basic: '기본 사격', tiers: ['관통 화살', '연속 사격', '매의 눈', '화살 폭우'],   kinds: ['attack', 'attack', 'passive', 'aoe'], mult: [1.0, 1.40, 1.65, 0, 2.3] },
  assassin: { role: '암살자',   basic: '기본 단검', tiers: ['그림자 일격', '연속 암습', '치명타 본능', '그림자 난무'], kinds: ['attack', 'attack', 'passive', 'aoe'], mult: [1.0, 1.50, 1.80, 0, 2.4] },
  mage:     { role: '마법사',   basic: '기본 마탄', tiers: ['마력 구체', '별빛 폭발', '마력 순환', '메테오'],   kinds: ['attack', 'attack', 'passive', 'aoe'], mult: [1.0, 1.45, 1.75, 0, 2.5] },
  necro:    { role: '영혼술사', basic: '기본 영혼탄', tiers: ['영혼 흡수', '저주 파동', '망령의 가호', '영혼 폭풍'], kinds: ['attack', 'drain', 'passive', 'aoe'], mult: [1.0, 1.35, 1.65, 0, 2.3] },
};
// 펫 전용스킬(궁극기) — 전체 28개 ID 누락 0건
const SIGNATURE_SKILLS = {
  platy1:    { name: '포포 스플래시',        desc: '물보라 폭발로 주변을 쓸어버린다', mult: 2.9, kind: 'attack', fx: 'wave' },
  platy2:    { name: '탐험가의 물보라 돌진',  desc: '물기둥을 일으키며 돌진한다',       mult: 3.0, kind: 'attack', fx: 'beam' },
  platy3:    { name: '수호왕의 황금 해일',    desc: '황금 파도가 적 전체를 덮친다',     mult: 3.3, kind: 'aoe',    fx: 'wave' },
  otter:     { name: '조개 속 별빛 마법진',   desc: '조개에서 쏟아진 별빛이 폭발한다',  mult: 2.9, kind: 'attack', fx: 'star' },
  penguin:   { name: '빙하 펭귄 슬라이딩',    desc: '얼음길을 그리며 연속 돌진한다',    mult: 3.0, kind: 'aoe',    fx: 'wave' },
  harpseal:  { name: '하프 물범의 자장가',    desc: '포근한 노래로 파티를 회복한다',    mult: 0,   kind: 'heal',   fx: 'ring' },
  turtle:    { name: '등껍질 대지 요새',      desc: '단단한 방어막으로 공격이 강해진다', mult: 0,   kind: 'buff',   fx: 'ring' },
  quokka:    { name: '쿼카 미소 연사',        desc: '웃으며 화살을 폭풍처럼 쏟아낸다',  mult: 3.1, kind: 'aoe',    fx: 'burst' },
  hedgehog:  { name: '사과 가시 폭탄',        desc: '가시와 사과를 터뜨려 광역 폭발',   mult: 3.0, kind: 'aoe',    fx: 'burst' },
  koala:     { name: '유칼립투스 잎폭풍',      desc: '잎사귀 회오리가 적을 휩쓴다',       mult: 2.9, kind: 'aoe',    fx: 'ring' },
  panda:     { name: '대나무 대회전',          desc: '대나무를 휘둘러 연속 강타한다',     mult: 3.2, kind: 'attack', fx: 'burst' },
  alpaca:    { name: '알파카 포근 온천',       desc: '솜사탕 김으로 파티를 치유한다',     mult: 0,   kind: 'heal',   fx: 'ring' },
  sandfox:   { name: '사막 불꽃 소용돌이',     desc: '불꽃 회오리로 주변을 태운다',       mult: 3.2, kind: 'aoe',    fx: 'beam' },
  redpanda:  { name: '레서판다 꼬리 불꽃춤',   desc: '줄무늬 꼬리에서 불꽃이 춤춘다',     mult: 3.0, kind: 'attack', fx: 'beam' },
  firefox:   { name: '불여우 유성 꼬리',       desc: '불꽃 꼬리로 유성 강타를 날린다',    mult: 3.3, kind: 'attack', fx: 'beam' },
  cheetah:   { name: '치타 음속 질주',         desc: '소리보다 빠르게 베고 지나간다',     mult: 3.2, kind: 'attack', fx: 'bolt' },
  weasel:    { name: '족제비 연기 은신 습격',   desc: '연기 속에서 연속 기습한다',         mult: 3.0, kind: 'aoe',    fx: 'burst' },
  squirrel:  { name: '도토리 번개폭풍',        desc: '도토리와 번개가 함께 쏟아진다',     mult: 3.2, kind: 'aoe',    fx: 'bolt' },
  owl:       { name: '올빼미 영혼 야간비행',    desc: '도깨비불과 함께 밤하늘을 가른다',   mult: 3.1, kind: 'drain',  fx: 'star' },
  hamster:   { name: '볼주머니 대폭발',        desc: '빵빵한 볼주머니를 터뜨린다',        mult: 3.0, kind: 'aoe',    fx: 'burst' },
  meerkat:   { name: '미어캣 번개 저격',        desc: '꼿꼿이 서서 번개를 정확히 꽂는다',  mult: 3.2, kind: 'attack', fx: 'bolt' },
  raccoon:   { name: '라쿤 돌소나기',          desc: '돌멩이를 사방으로 퍼붓는다',         mult: 3.0, kind: 'aoe',    fx: 'burst' },
  mole:      { name: '두더지 지하 대굴착',      desc: '땅을 갈아엎는 대지진 강타',         mult: 3.3, kind: 'aoe',    fx: 'burst' },
  moleKing:  { name: '대장 두더지 왕의 지진왕관', desc: '왕관의 힘으로 대지를 뒤흔든다',    mult: 3.5, kind: 'aoe',    fx: 'burst' },
  capybara:  { name: '카피바라 귤 온천 힐링',   desc: '노란 귤 온천으로 파티를 회복한다',  mult: 0,   kind: 'heal',   fx: 'ring' },
  capySage:  { name: '현자의 별빛 심판',        desc: '황금 별빛 기둥이 적을 심판한다',    mult: 3.5, kind: 'aoe',    fx: 'beam' },
  tanuki:    { name: '너구리 도깨비불 축제',    desc: '도깨비불이 떼로 몰려와 태운다',     mult: 3.0, kind: 'drain',  fx: 'star' },
  bear:      { name: '아기 곰 벌꿀 대폭발',      desc: '벌꿀 폭탄으로 광역 강타한다',       mult: 3.2, kind: 'aoe',    fx: 'burst' },
};

function transBonusOf(c) { return TRANSCEND_BONUS[clamp((c && c.transcend) | 0, 0, TRANSCEND_MAX)] || 0; }
function lvCapOf(c) { return MAX_LEVEL; }
function baseJobOf(c) { return SPECIES[c.species] ? SPECIES[c.species].job : 'warrior'; }
function skillDescOf(sk) {
  if (sk.kind === 'passive') return '패시브: 공격 피해 +10% · 치명타 확률 +6%';
  if (sk.kind === 'heal') return '파티 체력을 회복하고 치유 링을 펼친다';
  if (sk.kind === 'buff') return '8초간 공격 피해 +25% · 회복 링 발동';
  if (sk.kind === 'drain') return '적을 공격해 피해의 일부를 체력으로 흡수한다';
  if (sk.kind === 'aoe') return '주변 적 전체에 ' + Math.round(sk.mult * 100) + '% 위력의 광역 공격';
  return '적 1명에게 ' + Math.round(sk.mult * 100) + '% 위력의 공격';
}
// 펫 1마리의 스킬 6슬롯(속성×직업 스킬 5 + 전용스킬 1)
function petSkillDefs(speciesId) {
  const sp = SPECIES[speciesId]; if (!sp) return [];
  const el = ELEM_SKILL[sp.type] || ELEM_SKILL.water, job = JOB_SKILL[sp.job] || JOB_SKILL.warrior;
  const sig = SIGNATURE_SKILLS[speciesId];
  const out = [];
  out.push({ slot: 0, lv: SKILL_UNLOCKS[0], kind: 'attack', mult: job.mult[0], name: el.word[0] + ' ' + job.basic, fx: el.fx, color: el.color, soft: el.soft, sig: false, element: sp.type, job: sp.job });
  for (let i = 0; i < 4; i++) {
    out.push({
      slot: i + 1, lv: SKILL_UNLOCKS[i + 1], kind: job.kinds[i], mult: job.mult[i + 1],
      name: el.word[i] + ' ' + job.tiers[i], fx: el.fx, color: el.color, soft: el.soft, sig: false, element: sp.type, job: sp.job,
    });
  }
  if (sig) {
    out.push({ slot: 5, lv: SKILL_UNLOCKS[5], kind: sig.kind, mult: sig.mult, name: sig.name, fx: sig.fx, color: el.color, soft: el.soft, sig: true, element: sp.type, job: sp.job, desc: sig.desc });
  }
  out.forEach(sk => { if (!sk.desc) sk.desc = skillDescOf(sk); });
  return out;
}
function petSkills(c) {
  if (!c) return [];
  const lv = c.level || 1;
  return petSkillDefs(c.species).map(sk => Object.assign({}, sk, { unlocked: lv >= sk.lv, active: lv >= sk.lv && sk.kind !== 'passive' }));
}
function unlockedPassive(c) { return !!c && c.level >= SKILL_UNLOCKS[3]; }
function highestActiveSkill(c) {
  const list = petSkills(c).filter(s => s.active);
  return list.length ? list[list.length - 1] : null;
}
function skillCoverage() {
  const missing = [];
  const list = Object.keys(SPECIES).map(id => {
    const sp = SPECIES[id], defs = petSkillDefs(id);
    if (!sp.type || !sp.job) missing.push(id + ':type/job');
    if (!ELEM_SKILL[sp.type]) missing.push(id + ':element');
    if (!JOB_SKILL[sp.job]) missing.push(id + ':job');
    if (defs.length !== 6) missing.push(id + ':slots=' + defs.length);
    if (!SIGNATURE_SKILLS[id]) missing.push(id + ':signature');
    if (defs.some(d => !d.name)) missing.push(id + ':name');
    return { id, name: sp.name, element: sp.type, job: sp.job, role: (JOB_SKILL[sp.job] || {}).role || sp.job,
      unlocks: SKILL_UNLOCKS.slice(), skills: defs.map(d => ({ slot: d.slot, lv: d.lv, name: d.name, kind: d.kind, mult: d.mult, sig: d.sig })), signature: (defs[5] || {}).name || null };
  });
  return { count: list.length, maxLevel: MAX_LEVEL, unlocks: SKILL_UNLOCKS.slice(), missing, list };
}

/* ───────────── 9. 맵 ───────────── */
const MAPS = {
  town: {
    id: 'town', kind: 'town', w: 20, h: 15,
    rows: [
      'TTTTTTTTTTTTTTTTTTTT',
      'TT...f...pp.f....TTT',
      'T.www..f.pp..TTT...T',
      'Twwww....pp..TTT.f.T',
      'Twwwppppppppppp....T',
      'T...p....pp.TT..p..T',
      'T...p.f..pp..f..p..T',
      'T..ppppppppppppppppp',
      'T.f.p....pp.....pf.T',
      'T...p....pp.....p..T',
      'T.pppppppppppppppp.T',
      'T.....TTfpp.TTTT.,,T',
      'T....fTT.ppfTTTT.,,T',
      'TTT......pp.....,,TT',
      'TTTTTTTTTTTTTTTTTTTT',
    ],
    objects: [
      { type: 'spring', id: 'spring', x: 3, y: 2, w: 2, h: 2, name: '회복의 샘' },
      { type: 'shop', id: 'shop', x: 13, y: 2, w: 3, h: 2, name: '잡화 상점' },
      { type: 'arena', id: 'arena', x: 12, y: 11, w: 4, h: 2, name: '투기장' },
      { type: 'mixlab', id: 'mixlab', x: 1, y: 11, w: 3, h: 2, name: '펫 합성소' },
      { type: 'npc', id: 'mayor', x: 8, y: 6, name: '촌장 할아버지', variant: 'mayor', lines: ['별빛 인장 이야기를 들으러 왔구나!'] },
      { type: 'npc', id: 'arenaStaff', x: 16, y: 10, name: '투기장 진행자', variant: 'arenaStaff', lines: ['투기장은 언제나 열려 있어요!'] },
      { type: 'npc', id: 'guide', x: 5, y: 5, name: '안내원 할머니', variant: 'grandma', lines: [
        '어서 오렴, 아기 오리너구리야! 여기가 민트 마을이란다.',
        '십자 패드나 방향키, 화면 탭으로 걸어다닐 수 있지. 문 앞이나 사람 옆에서 A를 누르면 대화하거나 살펴볼 수 있어.',
        '왼쪽 위 회복의 샘에서는 파티의 체력과 상태가 공짜로 회복돼. 지칠 땐 꼭 들렀다 가렴!',
        '동쪽 길로 나가면 이슬 풀숲, 북쪽 동굴로 가면 수정 동굴이란다. 남쪽 투기장에서 친구들과 겨룰 수도 있지!'
      ] },
      { type: 'npc', id: 'clerk', x: 15, y: 5, name: '상점 주인', variant: 'clerk', lines: [
        '어서 오세요! 잡화 상점이에요. 우정 구슬·회복 열매·강화약을 팔아요.',
        '건물 앞에서 A를 누르면 살 수 있어요. 별가루는 야생 친구와의 배틀이나 투기장에서 얻어요!'
      ] },
      { type: 'npc', id: 'kid', x: 11, y: 9, name: '모험가 꼬마', variant: 'kid', lines: [
        '상성은 물→불→풀→바위→번개→물! 효과가 굉장하면 1.5배, 별로면 0.7배야.',
        '체력이 낮을수록, 상태이상일 때일수록 우정 구슬이 잘 통해! 3번 흔들린 뒤 들어가면 성공!',
        '동물마다 직업이 있어. 검사·궁수·암살자·마법사·네크로맨서가 저마다 다르게 싸운단다!'
      ] },
      { type: 'sign', id: 'townSign', x: 17, y: 6, lines: ['→ 이슬 풀숲  |  ↑ 수정 동굴  |  ↘ 별빛 연못 유적 (수정 인장 필요)'] },
      { type: 'exit', id: 'toMeadow', x: 19, y: 7, to: 'meadow', tx: 1, ty: 10, dir: 'right', label: '이슬 풀숲' },
      { type: 'crack', id: 'crackTown', x: 15, y: 13, loot: [['gold', 60], ['berry', 1]] },
    ],
  },

  meadow: {
    id: 'meadow', kind: 'meadow', w: 26, h: 20,
    rows: [
      'TTTTTTTTTTTTTpTTTTTTTTTTTT',
      'T...........pp...........T',
      'T.,,,,,,,..fpp.,,,,,,,,,fT',
      'T.,,,,,,,...pp.,,,,,,,,,.T',
      'T.,,,TT,,...pp.,,,,T,,,,.T',
      'T.,,,,,,,...pp.,,,,,T,,,.T',
      'T.,,,,,,,...pp.,,,,,,,,,.T',
      'T.,,,,,,,...pp.,,,,,,,,,.T',
      'T.f.........pp...........T',
      'T.......f...pp.f.........T',
      'pppppppppppppppppppppppppp',
      'T.............f..........T',
      'T.,,,,,,,....,,,,,,,,,,,.T',
      'T.,,,,,,mmmm.,.,,,,,,,,,.T',
      'T.,,,,,mmmmmmm,,,T,,,,,,.T',
      'T.,,TT,,,mmm.,,,,,T,,,,,.T',
      'T.,,,,,,,,...,,,,,,,,,,,.T',
      'T.,,,,,,,,...,,,,,,,,,,,.T',
      'T........................T',
      'TTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
    objects: [
      { type: 'exit', id: 'toTown', x: 0, y: 10, to: 'town', tx: 18, ty: 7, dir: 'left', label: '민트 마을' },
      { type: 'exit', id: 'toCave1', x: 13, y: 0, to: 'cave1', tx: 3, ty: 12, dir: 'up', label: '수정 동굴' },
      { type: 'exit', id: 'toRuins', x: 25, y: 10, to: 'ruins', tx: 1, ty: 9, dir: 'right', label: '별빛 연못 유적' },
      { type: 'barrier', id: 'ruinsBarrier', x: 22, y: 10, requiresSeal: 'crystal', name: '수정 기운의 장벽' },
      { type: 'shrub', id: 'sh1', x: 4, y: 3 }, { type: 'shrub', id: 'sh2', x: 7, y: 6 },
      { type: 'shrub', id: 'sh3', x: 18, y: 3 }, { type: 'shrub', id: 'sh4', x: 21, y: 7 },
      { type: 'shrub', id: 'sh5', x: 5, y: 14 }, { type: 'shrub', id: 'sh6', x: 20, y: 16 },
      { type: 'chest', id: 'meadowChest1', x: 17, y: 8, loot: [['ballNormal', 2], ['berry', 2], ['gold', 120]] },
      { type: 'chest', id: 'meadowChest2', x: 22, y: 18, loot: [['ballBright', 1], ['gold', 180]] },
      { type: 'sign', id: 'meadowSign1', x: 2, y: 9, lines: ['← 민트 마을  |  ↑ 수정 동굴  |  → 별빛 연못 유적 (수정 인장이 있어야 통과)'] },
      { type: 'clue', id: 'clueA', x: 16, y: 4, name: '수상한 발자국' },
      { type: 'clue', id: 'clueB', x: 20, y: 12, name: '수상한 흔적' },
      { type: 'crack', id: 'crackMeadow1', x: 24, y: 15, loot: [['gold', 80], ['ballNormal', 1]] },
      { type: 'crack', id: 'crackMeadow2', x: 11, y: 11, loot: [['gold', 70], ['berry', 1]] },
      { type: 'sign', id: 'meadowSign2', x: 14, y: 1, lines: ['↑ 수정 동굴 1층으로 이어지는 동굴 입구다. 안에 강한 야생 친구가 산다.'] },
    ],
  },

  cave1: {
    id: 'cave1', kind: 'cave', w: 22, h: 15,
    rows: [
      '######################',
      '######################',
      '#ccccccc######cccccccc',
      '#ccccccc######cccccccc',
      '#ccccccc#######c######',
      '##cccccc###ccccccc####',
      '####cc#####ccccccc####',
      '####cc#####ccccccc####',
      '####cc#####ccccccc####',
      '#cccccccc##ccccccc####',
      '#cccccccccccccccc#####',
      '#cccccccccccc#########',
      '#cccccccccccc#########',
      '#cccccccc#############',
      '######################',
    ],
    objects: [
      { type: 'stairs', id: 'c1down', x: 3, y: 12, to: 'meadow', tx: 13, ty: 1, dir: 'down', label: '이슬 풀숲으로' },
      { type: 'stairs', id: 'c1up', x: 18, y: 2, to: 'cave2', tx: 2, ty: 12, dir: 'down', label: '2층으로' },
      { type: 'plate', id: 'p1', x: 3, y: 9, group: 'g1' },
      { type: 'plate', id: 'p2', x: 4, y: 2, group: 'g1' },
      { type: 'gate', id: 'gate1', x: 15, y: 4, group: 'g1', name: '수정 문' },
      { type: 'chest', id: 'cave1Chest1', x: 7, y: 12, loot: [['berry', 2], ['ballNormal', 3], ['gold', 150]] },
      { type: 'chest', id: 'cave1Chest2', x: 13, y: 5, loot: [['ballBright', 1], ['boost', 1], ['gold', 180]] },
      { type: 'sign', id: 'cave1Sign', x: 4, y: 13, lines: ['수정 동굴 1층. 반짝이는 이끼(g) 위를 걸으면 야생 친구를 만난다.', '두 개의 발판을 모두 밟으면 어딘가의 수정 문이 열린다.'] },
      { type: 'npc', id: 'moleLost', x: 5, y: 12, name: '길 잃은 두더지', variant: 'moleLost', lines: ['으앙… 길을 잃었어요!'] },
      { type: 'crack', id: 'crackCave1', x: 7, y: 13, loot: [['gold', 120], ['ballBright', 1]] },
    ],
  },

  cave2: {
    id: 'cave2', kind: 'cave', w: 22, h: 15,
    rows: [
      '######################',
      '######################',
      '########cccccccccc####',
      '########cccccccccc####',
      '########cgccccccgc####',
      '########cccccccccc####',
      '#################c####',
      '#################c####',
      '#############ccccccgc#',
      '#ccccccc#####cccccccc#',
      '#cgccccc#####ccgccccc#',
      '#cccccccccccccgcccccc#',
      '#cccccgcccccccccccccc#',
      '#ccccccc##############',
      '######################',
    ],
    objects: [
      { type: 'stairs', id: 'c2down', x: 2, y: 12, to: 'cave1', tx: 18, ty: 2, dir: 'down', label: '1층으로' },
      { type: 'stairs', id: 'c2up', x: 9, y: 2, to: 'cave3', tx: 2, ty: 12, dir: 'down', label: '3층으로' },
      { type: 'plate', id: 'p1', x: 15, y: 10, group: 'g1' },
      { type: 'gate', id: 'gate1', x: 17, y: 5, group: 'g1', name: '수정 문' },
      { type: 'heal', id: 'c2heal', x: 3, y: 10, name: '회복 수정' },
      { type: 'chest', id: 'cave2Chest1', x: 5, y: 12, loot: [['berry', 2], ['ballBright', 1], ['gold', 200]] },
      { type: 'chest', id: 'cave2Chest2', x: 19, y: 9, loot: [['ballNormal', 3], ['boost', 1], ['gold', 200]] },
      { type: 'sign', id: 'cave2Sign', x: 6, y: 11, lines: ['수정 동굴 2층. 회복 수정 앞에서 A를 누르면 파티가 회복된다.', '북쪽 수정 문은 남동쪽 발판으로 열 수 있다.'] },
      { type: 'crack', id: 'crackCave2', x: 6, y: 10, loot: [['gold', 150], ['berry', 2]] },
    ],
  },

  cave3: {
    id: 'cave3', kind: 'cave', w: 22, h: 15,
    rows: [
      '######################',
      '######################',
      '######################',
      '######################',
      '##########ggccccccccg#',
      '##########ccccccccccc#',
      '##########cc#ccccc#cc#',
      '##########ccccccccccc#',
      '##########ccccccccccc#',
      '#ccccccc##ccccccccccc#',
      '#ccccccccccc#ccccc#cc#',
      '#cccccccccccccccccccc#',
      '#ccccccc##ggcggggcccg#',
      '#ccccccc##############',
      '######################',
    ],
    objects: [
      { type: 'stairs', id: 'c3down', x: 2, y: 12, to: 'cave2', tx: 9, ty: 2, dir: 'down', label: '2층으로' },
      { type: 'heal', id: 'c3heal', x: 4, y: 11, name: '회복 수정' },
      { type: 'shrine', id: 'bossCave', x: 15, y: 5, boss: 'moleKing', level: 13, seal: 'crystal', flag: 'bossCave', name: '수호자의 제단', sub: '대장 두더지 왕' },
      { type: 'chest', id: 'cave3Chest', x: 19, y: 12, loot: [['ballRainbow', 1], ['berry', 3], ['gold', 350]] },
    ],
  },

  /* v2.2: 용암 다리 — 2.5D 일러스트(map-ruins.jpg)의 실제 용암·다리·제단 위치를 그대로 픽셀 분석해 타일을 재정렬.
     왼쪽 다리(8~9행) · 중앙 제단(8~14열 6~11행) · 오른쪽 제단(18~24열 5~11행) · 두 제단을 잇는 다리(15~17열 8~9행).
     '~' = 용암/용암 위 다리 아치 벽(절대 진입 불가) — 4개 용암 웅덩이를 이미지 그대로 덮는다. */
  ruins: {
    id: 'ruins', kind: 'ruins', w: 26, h: 18,
    rows: [
      'TTTTTTTTTTTTTTTTTTTTTTTTTT',
      'TTTT,rr,,,,,,,,,,,,,,r,TTT',
      'T,,,,r,,,,,,,r,,~~~~~,,r,T',
      'TT~~~~~,,,,,,r,,~~~~~~,,,T',
      'TT~~~~~~r,,,,,,~~~~~~,,,,T',
      'T~~~~~~~r,,,,,,~~~sssssssT',
      'T~~~~~~~sssssss~~~ssssss~T',
      'T~~~~~~~sssssss~~~sssssssT',
      'sssssssssssssssssssssssssT',
      'sssssssssssssssssssssssssT',
      'T~~~~~~~sssssss~~~sssssssT',
      'T~~~~~~~sssssss~~~sssssssT',
      'T~~~~~~~sssssss~~~~ssss,,T',
      'T~~~~~~~,,,,,,,~~~~~~,,,,T',
      'TT~~~~~~~,,,,,,~~~~~~~,,,T',
      'TTT~~~~~~,r,,,,,~~~~~,,,,T',
      'TTTT,,,,,,,,,,,,,,~~,,,,,T',
      'TTTTTTTTTTTTTTTTTTTTTTTTTT',
    ],
    objects: [
      { type: 'exit', id: 'toMeadow', x: 0, y: 9, to: 'meadow', tx: 24, ty: 10, dir: 'left', label: '이슬 풀숲' },
      { type: 'heal', id: 'ruinsHeal', x: 2, y: 8, name: '별빛 샘' },
      { type: 'shrine', id: 'bossFinal', x: 22, y: 8, boss: 'capySage', level: 17, seal: 'final', flag: 'bossFinal', name: '별빛 제단', sub: '황금 카피바라 현자' },
      { type: 'portal', id: 'deepPortal', x: 11, y: 10, requiresSeal: 'final', name: '심층 포탈' },
      { type: 'chest', id: 'ruinsChest1', x: 8, y: 13, loot: [['ballRainbow', 1], ['berry', 3], ['gold', 300]] },
      { type: 'chest', id: 'ruinsChest2', x: 23, y: 14, loot: [['ballBright', 2], ['boost', 2], ['gold', 320]] },
      { type: 'chest', id: 'ruinsChest3', x: 11, y: 4, loot: [['ballNormal', 4], ['berry', 2], ['gold', 260]] },
      { type: 'sign', id: 'ruinsSign', x: 7, y: 8, lines: ['별빛 연못 유적. 안쪽 제단에는 황금 카피바라 현자가 잠들어 있다.', '현자를 깨우면 도전 완료 인장과 무한 심층으로 가는 포탈이 열린다.'] },
      { type: 'crack', id: 'crackRuins', x: 18, y: 6, loot: [['gold', 220], ['ballBright', 1]] },
    ],
  },
};
const BLOCK_TILES = { T: 1, w: 1, '#': 1, r: 1, '~': 1, m: 1 };
const ENCOUNTER_TILES = { ',': 1, g: 1 };

/* ───────────── 10. 히든 직업 · 스토리 · 퀘스트 데이터 ───────────── */
const HIDDEN_JOBS = {
  samurai: {
    id: 'samurai', name: '사무라이', icon: '⚔️', color: '#b0356e', soft: '#ffe3ef', hidden: true,
    sig: 'moonSlash', sigName: '달빛 발도', desc: '발도술 · 극치명타 40% · 받는 피해 5% 감소',
    unlockKey: 'samurai', unlockText: '1:1 개인전 3승 또는 수정 동굴 3층 수호자 격파',
    unlockShort: '개인전 3승', costume: 'samurai_set', aura: 'sakura_blade',
  },
  jester: {
    id: 'jester', name: '광대', icon: '🃏', color: '#a86200', soft: '#fff0c2', hidden: true,
    sig: 'trickBomb', sigName: '깜짝 트릭 폭탄', desc: '0.8~2.5배 랜덤 폭발 + 혼란 · 행운의 치명타',
    unlockKey: 'jester', unlockText: '야생 친구 10종 포획 또는 상점 3회 이용',
    unlockShort: '10종 포획', costume: 'jester_set', aura: 'card_swirl',
  },
  gladiator: {
    id: 'gladiator', name: '검투사', icon: '🛡️', color: '#9a5208', soft: '#ffe9cc', hidden: true,
    sig: 'fightingSpirit', sigName: '투혼의 일격', desc: '체력이 낮을수록 강력 + 보호막 · 불굴 1회',
    unlockKey: 'gladiator', unlockText: '파티 팀전 3승 또는 별빛 연못 유적 입장',
    unlockShort: '팀전 3승', costume: 'gladiator_set', aura: 'arena_flame',
  },
};
// 히든 직업 시그니처 기술 + 추가 기술
Object.assign(MOVES, {
  moonSlash:      { name: '달빛 발도',      type: 'self', power: 34, pp: 8, acc: 0.95, crit: 0.45 },
  trickBomb:      { name: '깜짝 트릭 폭탄', type: 'self', power: 26, pp: 10, acc: 1.0, randMult: true, status: 'confuse', statusChance: 0.6 },
  fightingSpirit: { name: '투혼의 일격',    type: 'self', power: 24, pp: 9, acc: 1.0, desperate: true, shield: 0.2 },
});
// 히든 전용 코스튬 · 오라 추가
COSTUMES.push(
  { id: 'samurai_set',    name: '사무라이 갑옷·하카마', price: 30, job: 'samurai',  hidden: true, desc: '⚔️ 사무라이 세트 — 보랏빛 하카마와 벚꽃 문장' },
  { id: 'jester_set',     name: '광대 모자·프릴',       price: 30, job: 'jester',   hidden: true, desc: '🃏 광대 세트 — 삐죽모자와 별 카드 리본' },
  { id: 'gladiator_set',  name: '검투사 투구·망토',     price: 30, job: 'gladiator', hidden: true, desc: '🛡️ 검투사 세트 — 황금 투구와 투기장 망토' },
);
EFFECTS.push(
  { id: 'sakura_blade', name: '벚꽃 검기',          price: 32, hidden: true, colors: ['#ffb7d0', '#ff8fb3', '#fff'], desc: '⚔️ 벚꽃 잎과 함께 은빛 검기가 스친다' },
  { id: 'card_swirl',   name: '별빛 카드 소용돌이', price: 32, hidden: true, colors: ['#ffd166', '#c58bff', '#8be17a'], desc: '🃏 반짝이는 별빛 카드가 소용돌이친다' },
  { id: 'arena_flame',  name: '황금 투기장 불꽃',   price: 32, hidden: true, colors: ['#ffd166', '#ff8a4c'], desc: '🛡️ 황금빛 투기장 불꽃이 타오른다' },
);
COSTUMES.forEach(c => COSTUME_BY_ID[c.id] = c);
EFFECTS.forEach(e => EFFECT_BY_ID[e.id] = e);

const STATUS_INFO = {
  burn:     { name: '화상', cls: 'burn' },
  paralyze: { name: '마비', cls: 'paralyze' },
  wet:      { name: '젖음', cls: 'wet' },
  confuse:  { name: '혼란', cls: 'confuse' },
  curse:    { name: '저주', cls: 'curse' },
};

/* ───────────── 11. 스토리 · 퀘스트 ───────────── */
const MAIN_QUESTS = [
  { id: 'm0', title: '민트 마을 촌장과 이야기', tracker: '민트 마을 촌장에게 인사하기', hint: '촌장님은 광장 근처에 있어요',
    reward: { gold: 100, ballNormal: 2, eggCommon: 1, stardust: 10 }, rewardText: '별가루 100 · 우정 구슬 2 · 일반 알 1 · 별빛 가루 10' },
  { id: 'm1', title: '이슬 풀숲에서 알 부화로 친구 만나기', tracker: '이슬 풀숲에서 알 부화로 친구 만나기', target: 1, hint: '필드에서 알을 얻어 이슬 풀숲에서 부화장으로 부화시키세요',
    reward: { gold: 150, ballNormal: 2, diamonds: 2, eggUncommon: 1, stardust: 20 }, rewardText: '별가루 150 · 우정 구슬 2 · 별빛 다이아 2 · 드문 알 1 · 별빛 가루 20' },
  { id: 'm2', title: '풀숲의 수상한 흔적 조사 (라쿤)', tracker: '풀숲의 수상한 흔적 조사', hint: '이슬 풀숲의 발자국 표시를 살펴보세요',
    reward: { gold: 180, berry: 2, stardust: 15 }, rewardText: '별가루 180 · 회복 열매 2 · 별빛 가루 15' },
  { id: 'm3', title: '사막여우 흔적 조사 → 풀숲 인장', tracker: '두 번째 흔적을 조사해 풀숲 인장 찾기', hint: '풀숲 동쪽의 수상한 흔적을 살펴보세요',
    reward: { gold: 220, ballBright: 1, diamonds: 3, stardust: 20 }, rewardText: '별가루 220 · 빛나는 구슬 1 · 별빛 다이아 3 · 별빛 가루 20' },
  { id: 'm4', title: '수정 동굴에서 길 잃은 두더지 돕기', tracker: '수정 동굴 1층의 길 잃은 두더지 돕기', hint: '수정 문(발판 2개)을 연 뒤 두더지에게 알려 주세요',
    reward: { gold: 260, ballBright: 1, stardust: 25 }, rewardText: '별가루 260 · 빛나는 구슬 1 · 별빛 가루 25' },
  { id: 'm5', title: '3층 수호자 대장 두더지 왕 격파', tracker: '수정 동굴 3층 수호자 격파', hint: '수정 동굴 3층 제단에서 도전하세요',
    reward: { gold: 400, diamonds: 12, eggUncommon: 1, stardust: 30 }, rewardText: '별가루 400 · 별빛 다이아 12 · 드문 알 1 · 별빛 가루 30' },
  { id: 'm6', title: '황금 카피바라 현자의 시험 통과', tracker: '별빛 연못 유적의 현자 시험 통과', hint: '별빛 연못 유적 제단에서 도전하세요',
    reward: { gold: 800, ballRainbow: 2, diamonds: 25, eggRare: 1, stardust: 50 }, rewardText: '별가루 800 · 무지개 구슬 2 · 별빛 다이아 25 · 희귀 알 1 · 별빛 가루 50' },
  { id: 'm7', title: '촌장에게 별빛 인장 보고하기', tracker: '민트 마을 촌장에게 보고하기', hint: '세 인장을 모두 모았어요! 촌장님께 보고하세요',
    reward: { gold: 500, diamonds: 10, ballGolden: 1, eggLegend: 1 }, rewardText: '별가루 500 · 별빛 다이아 10 · 황금 우정 구슬 1 · 전설 알 1' },
];
const SIDE_QUESTS = [
  { id: 's1', npc: 'clerk', title: '상점에서 우정 구슬 사기', tracker: '잡화 상점에서 우정 구슬 사기', target: 1,
    reward: { gold: 120, berry: 2 }, rewardText: '별가루 120 · 회복 열매 2' },
  { id: 's2', npc: 'arenaStaff', title: '투기장 1:1 개인전 1승', tracker: '투기장 1:1 개인전에서 1승', target: 1,
    reward: { coins: 5, gold: 150 }, rewardText: '명예 코인 5 · 별가루 150' },
  { id: 's3', npc: 'guide', title: '아바타(코스튬) 착용해 보기', tracker: '아바타 상점에서 코스튬을 사서 착용', target: 1,
    reward: { diamonds: 3, berry: 2 }, rewardText: '별빛 다이아 3 · 회복 열매 2' },
  { id: 's4', npc: 'kid', title: '도감 5종 모으기', tracker: '도감 5종 모으기', target: 5,
    reward: { diamonds: 5, ballBright: 1 }, rewardText: '별빛 다이아 5 · 빛나는 구슬 1' },
];

/* ───────────── 12. 이미지 · 오디오 ───────────── */
const IMG = {};
const IMG_IDS = [1, 4, 5, 8, 13, 16, 24];
/* v2.0: 2.5D AI 일러스트 맵 — zone → 이미지 (cave1~3 = 황금 광산, ruins/abyss = 용암 다리) */
const MAP_ART = { loaded: {}, imgs: {} };
const MAP_ART_SRC = { town: 'assets/map-town.jpg', meadow: 'assets/map-meadow.jpg', cave1: 'assets/map-cave1.jpg', cave2: 'assets/map-cave1.jpg', cave3: 'assets/map-cave1.jpg', ruins: 'assets/map-ruins.jpg', abyss: 'assets/map-cave1.jpg', cave: 'assets/map-cave1.jpg', lava: 'assets/map-ruins.jpg' };
function loadMapArt() {
  const seen = {};
  Object.keys(MAP_ART_SRC).forEach(k => {
    const src = MAP_ART_SRC[k];
    if (!seen[src]) {
      seen[src] = new Image();
      seen[src].onload = () => { MAP_ART.loaded[src] = true; };
      seen[src].onerror = () => { MAP_ART.loaded[src] = 'error'; };
      seen[src].src = src;
    }
    MAP_ART.imgs[k] = seen[src];
  });
}
function mapArtFor(rt) {
  if (!rt) return null;
  const im = MAP_ART.imgs[rt.zone] || MAP_ART.imgs[rt.kind] || null;
  if (!im) return null;
  if (im.complete && im.naturalWidth > 0) return im;
  return null;
}
function loadImages() {
  IMG_IDS.forEach((n) => {
    const im = new Image();
    im.onload = () => { IMG[n] = im; IMG['_r' + n] = im; };
    im.onerror = () => { const fb = new Image(); fb.src = 'platypus-0' + (n < 10 ? '0' + n : n) + '.webp'; fb.onload = () => { IMG[n] = fb; IMG['_r' + n] = fb; }; };
    im.src = 'assets/platypus-' + String(n).padStart(2, '0') + '.webp';
  });
}
loadImages();

const AU = { ctx: null, master: null, muted: false, musicTimer: null, step: 0, nextT: 0, zone: 'town' };
const MUSIC_CFG = {
  town:    { tempo: 112, root: 64, scale: [0, 2, 4, 7, 9, 12], lead: [0, 4, 2, 5, 3, 4, 1, 5, 0, 4, 2, 5, 3, 6, 4, 2], bass: [0, 0, 4, 4, 2, 2, 5, 5] },
  meadow:  { tempo: 104, root: 62, scale: [0, 2, 4, 7, 9, 12], lead: [0, 2, 4, 5, 4, 2, 1, 3, 0, 2, 4, 5, 3, 4, 2, 0], bass: [0, 0, 3, 3, 4, 4, 2, 2] },
  cave:    { tempo: 92,  root: 57, scale: [0, 2, 3, 7, 8, 12], lead: [0, 2, 3, 4, 3, 2, 5, 4, 0, 2, 3, 4, 2, 1, 0, 3], bass: [0, 0, 0, 3, 2, 2, 4, 4] },
  ruins:   { tempo: 86,  root: 60, scale: [0, 2, 3, 7, 8, 12], lead: [0, 3, 2, 4, 5, 2, 3, 1, 0, 3, 2, 4, 5, 4, 3, 2], bass: [0, 0, 2, 2, 3, 3, 4, 4] },
  abyss:   { tempo: 98,  root: 55, scale: [0, 1, 3, 5, 7, 10], lead: [0, 2, 3, 5, 4, 3, 1, 2, 0, 2, 3, 5, 4, 2, 3, 1], bass: [0, 0, 1, 1, 3, 3, 2, 2] },
  battle:  { tempo: 132, root: 60, scale: [0, 2, 3, 5, 7, 8, 10], lead: [0, 3, 2, 5, 4, 3, 6, 5, 0, 3, 2, 5, 4, 6, 5, 3], bass: [0, 0, 2, 2, 3, 3, 5, 5] },
  title:   { tempo: 84,  root: 64, scale: [0, 2, 4, 7, 9, 12], lead: [0, 4, 2, 5, 3, 4, 1, 5], bass: [0, 0, 4, 4] },
};
function audioInit() {
  if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume().catch(() => {}); return AU.ctx; }
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    AU.ctx = new C();
    AU.master = AU.ctx.createGain();
    AU.master.gain.value = game.sound === false ? 0 : 0.5;
    AU.master.connect(AU.ctx.destination);
    if (AU.ctx.state === 'suspended') AU.ctx.resume().catch(() => {});
  } catch (e) { AU.ctx = null; }
  return AU.ctx;
}
function audioSetMuted(on) {
  AU.muted = !on;
  if (AU.master) AU.master.gain.value = on ? 0.5 : 0;
}
function tone(freq, dur, type, vol, when, slideTo) {
  if (!AU.ctx || AU.muted || !game.sound) return;
  try {
    const t0 = when || AU.ctx.currentTime;
    const o = AU.ctx.createOscillator(), g = AU.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(AU.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) {}
}
const SFX = {
  blip:   () => tone(660, 0.06, 'square', 0.08),
  ok:     () => { tone(660, 0.07, 'triangle', 0.12); tone(990, 0.1, 'triangle', 0.1, AU.ctx ? AU.ctx.currentTime + 0.06 : 0); },
  cancel: () => tone(330, 0.09, 'triangle', 0.1, 0, 220),
  select: () => tone(880, 0.05, 'square', 0.06),
  hit:    () => { tone(200, 0.1, 'square', 0.14, 0, 80); tone(420, 0.05, 'sawtooth', 0.06); },
  super:  () => { tone(520, 0.08, 'square', 0.12); tone(780, 0.12, 'square', 0.12, AU.ctx ? AU.ctx.currentTime + 0.07 : 0); tone(1040, 0.14, 'triangle', 0.1, AU.ctx ? AU.ctx.currentTime + 0.15 : 0); },
  weak:   () => tone(240, 0.14, 'triangle', 0.1, 0, 160),
  heal:   () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.12, 'triangle', 0.1, AU.ctx ? AU.ctx.currentTime + i * 0.07 : 0)); },
  levelup:() => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.16, 'square', 0.09, AU.ctx ? AU.ctx.currentTime + i * 0.09 : 0)); },
  evolve: () => { [392, 523, 659, 784, 1046, 1318, 1568].forEach((f, i) => tone(f, 0.18, 'triangle', 0.11, AU.ctx ? AU.ctx.currentTime + i * 0.08 : 0)); },
  encounter:() => { tone(220, 0.25, 'sawtooth', 0.1, 0, 880); },
  boss:   () => { [110, 98, 87, 110].forEach((f, i) => tone(f, 0.28, 'sawtooth', 0.12, AU.ctx ? AU.ctx.currentTime + i * 0.22 : 0)); },
  chest:  () => { [660, 880, 1100].forEach((f, i) => tone(f, 0.1, 'triangle', 0.1, AU.ctx ? AU.ctx.currentTime + i * 0.07 : 0)); },
  coin:   () => { tone(1200, 0.06, 'square', 0.08); tone(1600, 0.1, 'square', 0.07, AU.ctx ? AU.ctx.currentTime + 0.05 : 0); },
  shake:  () => tone(440, 0.05, 'square', 0.08, 0, 330),
  throw:  () => tone(440, 0.18, 'triangle', 0.1, 0, 990),
  catch:  () => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.15, 'square', 0.09, AU.ctx ? AU.ctx.currentTime + i * 0.08 : 0)); },
  fail:   () => tone(440, 0.25, 'triangle', 0.1, 0, 200),
  run:    () => tone(440, 0.2, 'triangle', 0.1, 0, 880),
  fanfare:() => { [523, 523, 659, 784, 880, 1046].forEach((f, i) => tone(f, 0.16, 'square', 0.09, AU.ctx ? AU.ctx.currentTime + i * 0.1 : 0)); },
};
function sfx(name) { const f = SFX[name]; if (f) f(); }
function musicSet(track) {
  if (AU.zone === track) return;
  AU.zone = track;
  AU.step = 0;
}
function musicTick() {
  if (!AU.ctx || AU.muted || !game.sound || AU.ctx.state !== 'running') return;
  const cfg = MUSIC_CFG[AU.zone] || MUSIC_CFG.town;
  const beat = 60 / cfg.tempo / 2;
  const now = AU.ctx.currentTime;
  if (AU.nextT < now - 0.5) AU.nextT = now + 0.05;
  while (AU.nextT < now + 0.25) {
    const s = AU.step % cfg.lead.length;
    const scale = cfg.scale;
    const ln = scale[cfg.lead[s] % scale.length] + (cfg.lead[s] >= scale.length ? 12 : 0);
    const f = 440 * Math.pow(2, (cfg.root + ln - 69) / 12);
    tone(f, beat * 0.7, 'square', 0.028, AU.nextT);
    if (s % 2 === 0) {
      const bs = cfg.bass[(s / 2) % cfg.bass.length];
      const bf = 440 * Math.pow(2, (cfg.root - 24 + bs - 69) / 12);
      tone(bf, beat * 1.5, 'triangle', 0.06, AU.nextT);
    }
    AU.nextT += beat;
    AU.step++;
  }
}

/* ───────────── 13. 크리터 인스턴스 · 계산 ───────────── */
let UID_SEQ = 1;
function statsOf(c) {
  const sp = SPECIES[c.species];
  const L = c.level - 1;
  const b = c.bonus || { hp: 0, atk: 0, def: 0 };
  let hp = Math.floor(sp.base.hp * (1 + 0.12 * L)) + 6 + b.hp;
  let atk = Math.floor(sp.base.atk * (1 + 0.11 * L)) + b.atk;
  let def = Math.floor(sp.base.def * (1 + 0.11 * L)) + b.def;
  let spd = Math.floor(sp.base.spd * (1 + 0.11 * L));
  const tb = transBonusOf(c);   // v2.0: 초월(환생) 영구 강화 누적 배율
  if (tb > 0) { const m = 1 + tb; hp = Math.floor(hp * m); atk = Math.floor(atk * m); def = Math.floor(def * m); spd = Math.floor(spd * m); }
  const bb = bondBonusOf(c);    // v2.2.0: 호감도 Lv 영구 보너스 (공·방 +2~10%)
  if (bb.atk > 0) { atk = Math.floor(atk * (1 + bb.atk)); def = Math.floor(def * (1 + bb.def)); }
  const dm = dexMasteryBonusFor(c);   // v2.3.0: 도감 마스터리 영구 보너스 (전체 수집 + 속성 수집)
  if (dm.hp > 0) hp = Math.floor(hp * (1 + dm.hp));
  if (dm.atk > 0) atk = Math.floor(atk * (1 + dm.atk));
  if (dm.def > 0) def = Math.floor(def * (1 + dm.def));
  return { hp, atk, def, spd };
}
function teamPower() { return game.party.reduce((a, c) => a + critterPower(c), 0); }
function transStatGain(c) {
  const tb = transBonusOf(c);
  if (!c || tb <= 0) return { hp: 0, atk: 0, def: 0, spd: 0, pct: 0 };
  const cp = Object.assign({}, c, { transcend: 0 });
  const a = statsOf(cp), b = statsOf(c);
  return { hp: b.hp - a.hp, atk: b.atk - a.atk, def: b.def - a.def, spd: b.spd - a.spd, pct: Math.round(tb * 100) };
}
function canRebirth(c) { return !!c && c.level >= MAX_LEVEL && (c.transcend || 0) < TRANSCEND_MAX; }
function doRebirth(c) {
  if (!c) return { ok: false, reason: '펫을 찾을 수 없어요' };
  if ((c.transcend || 0) >= TRANSCEND_MAX) return { ok: false, reason: '이미 최대 ★' + TRANSCEND_MAX + ' 초월이에요!' };
  if (c.level < MAX_LEVEL) return { ok: false, reason: 'Lv.' + MAX_LEVEL + ' 만렙에 도달해야 환생할 수 있어요 (현재 Lv.' + c.level + ')' };
  const before = { power: critterPower(c), level: c.level, transcend: c.transcend || 0, stats: statsOf(c) };
  c.transcend = clamp((c.transcend || 0) + 1, 0, TRANSCEND_MAX);
  c.evolvedStage = c.transcend;
  c.level = 1; c.exp = 0; c.status = null;
  c.hp = bossMaxHp(c);
  const after = { power: critterPower(c), level: c.level, transcend: c.transcend, stats: statsOf(c) };
  const gain = transStatGain(c);
  game.stats.rebirths = (game.stats.rebirths || 0) + 1;
  const p = game.player;
  if (p) {
    spawnSkillFx('beam', p.px, p.py - 4, '#ffe58a', '#fff6b0', 1.6);
    spawnRing(p.px, p.py - 6, '#ffe58a', 0.6);
    spawnParts(p.px, p.py - 16, ['#fff6b0', '#ffd166', '#8be8ff', '#ff9de2'], 26, 'star', 1.5);
    spawnFloater(p.px, p.py - 58, '★' + c.transcend + ' 환생!', '#ffe58a', 1.5);
  }
  try {
    const ov = document.createElement('div'); ov.className = 'rebirth-fx';
    ov.innerHTML = '<i class="rb-beam"></i><i class="rb-core"></i><i class="rb-ring"></i><i class="rb-ring" style="animation-delay:.18s"></i>';
    document.body.appendChild(ov);
    setTimeout(() => { if (ov.parentNode) ov.parentNode.removeChild(ov); }, 1400);
  } catch (e) {}
  sfx('fanfare'); sfx('evolve');
  showBanner('✨ 환생! ★' + c.transcend, `${c.name} — Lv.1부터 다시, 영구 강화 +${gain.pct}%!`, 2200);
  toast(`✨ ${c.name} 환생 완료! ★${c.transcend} · Lv.1로 돌아왔지만 영구 강화 +${gain.pct}% (HP +${gain.hp} · 공격 +${gain.atk} · 방어 +${gain.def})`, 2600);
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu') renderMenu();
  return { ok: true, before, after, gain };
}
function maxHpOf(c) { return statsOf(c).hp; }
function critterPower(c) {
  const st = statsOf(c);
  return Math.round(st.hp * 0.45 + st.atk * 2.4 + st.def * 2.0 + st.spd * 1.8);
}
function expNext(level) { return Math.floor(10 * Math.pow(level, 1.35) + 12 * level); }   // v2.0: 1→20 경쾌 · 고레벨 완만(Lv.100 만렙)
function jobOf(c) { return (c.jobOverride && (JOBS[c.jobOverride] || HIDDEN_JOBS[c.jobOverride])) || JOBS[SPECIES[c.species].job]; }
function jobIdOf(c) { return c.jobOverride || SPECIES[c.species].job; }

function createCritter(speciesId, level, opts = {}) {
  const sp = SPECIES[speciesId];
  const c = {
    uid: opts.uid || (UID_SEQ++), species: speciesId, name: sp.name, level: clamp(level, 1, MAX_LEVEL), exp: 0,
    hp: 1, status: null, moves: [], bonus: { hp: 0, atk: 0, def: 0 },
    jobOverride: opts.jobOverride || null, met: opts.met || null,
    transcend: 0, evolvedStage: 0,   // v2.0: 환생(초월) & 3D 외형 진화 단계
    bond: 0, bondLv: 1,              // v2.2.0: 호감도(0~100) · 호감도 레벨(1~5, 100 = MAX 절친)
  };
  // 기술 습득
  const learn = sp.learn.slice().sort((a, b) => a[0] - b[0]);
  for (const [lv, mv] of learn) {
    if (lv <= c.level) addMoveSilent(c, mv);
  }
  // 히든 직업 시그니처
  if (c.jobOverride && HIDDEN_JOBS[c.jobOverride]) addMoveSilent(c, HIDDEN_JOBS[c.jobOverride].sig);
  c.hp = maxHpOf(c);
  if (sp.boss && sp.hpMult) c.hp = Math.floor(c.hp * sp.hpMult);
  return c;
}
function bossMaxHp(c) {
  const sp = SPECIES[c.species];
  return Math.floor(maxHpOf(c) * (sp.boss && sp.hpMult ? sp.hpMult : 1));
}
function addMoveSilent(c, mvId) {
  if (!MOVES[mvId]) return false;
  if (c.moves.some(m => m.id === mvId)) return false;
  if (c.moves.length < 4) { c.moves.push({ id: mvId, pp: MOVES[mvId].pp }); return true; }
  // 가장 약한(위력 낮은) 기술 교체
  let wi = 0, wp = 9999;
  c.moves.forEach((m, i) => { const p = (MOVES[m.id].power || 0) + (MOVES[m.id].kind === 'heal' ? 5 : 0); if (p < wp) { wp = p; wi = i; } });
  c.moves[wi] = { id: mvId, pp: MOVES[mvId].pp };
  return true;
}
function healAll(party) {
  party.forEach(c => { c.hp = bossMaxHp(c); c.status = null; c.moves.forEach(m => m.pp = MOVES[m.id].pp); });
  // v2.0: 회복 시 기절해 있던 동행 펫도 바로 일어난다
  if (typeof field !== 'undefined' && field.pets) field.pets.forEach(p => { if (p.state === 'down' || p.downT > 0) { p.downT = 0; p.state = 'follow'; p.target = null; } });
}

/* ───────────── 14. 게임 상태 · 저장 ───────────── */
const game = {
  state: 'title',           // title | world | dialog | menu | shop | battle | transition
  zone: 'town',
  abyssFloor: 0,
  player: null,
  party: [], box: [], bag: Object.assign({}, DEFAULT_BAG),
  gold: 300, coins: 0, diamonds: 20, shards: 0,
  auto: false, transform: false,
  seals: { meadow: false, crystal: false, final: false },
  flags: {},
  dex: { seen: {}, caught: {}, species: {}, best: {} },
  sound: true, playTime: 0,
  pathQueue: [], arriveTile: null, encCount: 0,
  arena: {
    mode: 'solo',
    solo: { rp: 0, wins: 0, losses: 0, best: 0 },
    team: { rp: 0, wins: 0, losses: 0, best: 0 },
  },
  story: { idx: 0, side: { s1: 0, s2: 0, s3: 0, s4: 0 }, counters: {} },
  owned: { costume: {}, effect: {} },
  equip: { costume: null, effect: null },
  hiddenUnlocked: {},
  stats: { catches: 0, catchesByZone: {}, shopBuys: 0, arenaWins: 0, arenaLosses: 0, steps: 0, battles: 0, evolutions: 0, fieldKills: 0, fieldCores: 0, mixes: 0, eggsFound: 0, eggsHatched: 0, rebirths: 0 },
  cores: {}, mixRecipes: {}, followTeam: [], mixCount: 0,
  eggs: [], incubatorSlots: [null, null, null], eggSeq: 1, stardust: 40, hatchPity: 0,
  incubatorLv: 1, charmLeft: 0, attendance: { lastClaim: '', cycle: 0, total: 0 }, daily: { day: '', missions: [], progress: {}, claimed: [false, false, false], bonusClaimed: false },
  bondDaily: { day: '', byPet: {}, total: 0 }, bondAura: true,   // v2.2.0: 일일 교감 카운트 · MAX 오라 스킨 토글
  bondGift: { day: '', byPet: {} },                               // v2.2.1: 일일 선물 카운트 (펫당 3회 · KST 00:00 리셋)
  dexClaimed: [],                                                 // v2.3.0: 도감 마스터리 보상 수령한 마일스톤(5/10/15/20/24/28)
  dialog: null, lastSave: 0, mapCache: null,
};
function newGame() {
  game.zone = 'town'; game.abyssFloor = 0;
  game.party = [createCritter('platy1', 5, { met: 'town' })];
  game.box = []; game.bag = Object.assign({}, DEFAULT_BAG);
  game.gold = 300; game.coins = 0; game.diamonds = 20; game.shards = 0;
  game.auto = false; game.transform = false;
  game.seals = { meadow: false, crystal: false, final: false };
  game.flags = { talkedMayor: false };
  game.dex = { seen: {}, caught: {}, species: {}, best: {} };
  game.dexClaimed = [];
  game.sound = true; game.playTime = 0; game.pathQueue = []; game.encCount = 0;
  game.arena = { mode: 'solo', solo: { rp: 0, wins: 0, losses: 0, best: 0 }, team: { rp: 0, wins: 0, losses: 0, best: 0 } };
  game.story = { idx: 0, side: { s1: 0, s2: 0, s3: 0, s4: 0 }, counters: {} };
  game.owned = { costume: {}, effect: {} };
  game.equip = { costume: null, effect: null };
  game.hiddenUnlocked = {};
  game.stats = { catches: 0, catchesByZone: {}, shopBuys: 0, arenaWins: 0, arenaLosses: 0, steps: 0, battles: 0, evolutions: 0, fieldKills: 0, fieldCores: 0, mixes: 0, eggsFound: 0, eggsHatched: 0, rebirths: 0 };
  game.cores = {}; game.mixRecipes = {}; game.followTeam = []; game.mixCount = 0;
  game.eggs = []; game.incubatorSlots = [null, null, null]; game.eggSeq = 1; game.stardust = 40; game.hatchPity = 0;
  game.incubatorLv = 1; game.charmLeft = 0; game.attendance = { lastClaim: '', cycle: 0, total: 0 }; game.daily = { day: '', missions: [], progress: {}, claimed: [false, false, false], bonusClaimed: false };
  game.bondDaily = { day: '', byPet: {}, total: 0 }; game.bondAura = true;
  game.bondGift = { day: '', byPet: {} };
  game.lastSave = 0;
  dexMarkSeen(game.party[0].species);
  dexMarkCaught(game.party[0].species);
  placePlayerInZone('town', 10, 8, 'down');
}
function serializeGame() {
  try { ensureDexSpecies(false); syncDexBest(); } catch (e) {}
  return {
    v: 1, savedAt: Date.now(), zone: game.zone, abyssFloor: game.abyssFloor,
    px: game.player.x, py: game.player.y, dir: game.player.dir,
    party: game.party, box: game.box, bag: game.bag,
    gold: game.gold, coins: game.coins, diamonds: game.diamonds, shards: game.shards,
    seals: game.seals, flags: game.flags, dex: game.dex, sound: game.sound, playTime: game.playTime,
    arena: game.arena, story: game.story, owned: game.owned, equip: game.equip,
    hiddenUnlocked: game.hiddenUnlocked, stats: game.stats,
    cores: game.cores, mixRecipes: game.mixRecipes, followTeam: game.followTeam, mixCount: game.mixCount || 0,
    eggs: game.eggs, incubatorSlots: game.incubatorSlots, eggSeq: game.eggSeq || 1, stardust: game.stardust || 0, hatchPity: game.hatchPity || 0,
    incubatorLv: game.incubatorLv || 1, charmLeft: game.charmLeft || 0, attendance: game.attendance || { lastClaim: '', cycle: 0, total: 0 },
    daily: game.daily || { day: '', missions: [], progress: {}, claimed: [false, false, false], bonusClaimed: false },
    bondDaily: game.bondDaily || { day: '', byPet: {}, total: 0 }, bondAura: game.bondAura !== false,
    bondGift: game.bondGift || { day: '', byPet: {} },
    dexClaimed: Array.isArray(game.dexClaimed) ? game.dexClaimed.slice() : [],
  };
}
function saveGame(manual) {
  try {
    game.lastSave = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(serializeGame()));
    if (manual) toast('저장 완료! 언제든 이어할 수 있어요');
    return true;
  } catch (e) { if (manual) toast('저장할 수 없어요'); return false; }
}
function loadGame() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d || !d.party || !d.party.length) return false;
    game.zone = d.zone || 'town'; game.abyssFloor = d.abyssFloor || 0;
    game.party = d.party; game.box = d.box || [];
    game.bag = Object.assign({}, DEFAULT_BAG, d.bag || {});
    game.gold = d.gold ?? 300; game.coins = d.coins ?? 0; game.diamonds = d.diamonds ?? 20; game.shards = d.shards || 0;
    game.auto = false; game.transform = false;
    game.seals = Object.assign({ meadow: false, crystal: false, final: false }, d.seals || {});
    game.flags = d.flags || {};
    game.dex = d.dex || { seen: {}, caught: {} };
    game.sound = d.sound !== false; game.playTime = d.playTime || 0;
    game.arena = d.arena || game.arena;
    if (!game.arena.solo) game.arena = { mode: 'solo', solo: { rp: 0, wins: 0, losses: 0, best: 0 }, team: { rp: 0, wins: 0, losses: 0, best: 0 } };
    game.story = d.story || game.story;
    game.owned = d.owned || { costume: {}, effect: {} };
    game.equip = d.equip || { costume: null, effect: null };
    game.hiddenUnlocked = d.hiddenUnlocked || {};
    game.stats = Object.assign({ catches: 0, catchesByZone: {}, shopBuys: 0, arenaWins: 0, arenaLosses: 0, steps: 0, battles: 0, evolutions: 0, fieldKills: 0, fieldCores: 0, mixes: 0, eggsFound: 0, eggsHatched: 0, rebirths: 0 }, d.stats || {});
    // v1.1.0 마이그레이션: 기존 세이브에는 없던 필드를 기본값으로 채움
    game.cores = (d.cores && typeof d.cores === 'object' && !Array.isArray(d.cores)) ? d.cores : {};
    game.mixRecipes = (d.mixRecipes && typeof d.mixRecipes === 'object') ? d.mixRecipes : {};
    game.mixCount = d.mixCount || 0;
    game.followTeam = Array.isArray(d.followTeam) ? d.followTeam.filter(u => game.party.some(c => c.uid === u)) : [];
    // v1.1.1 마이그레이션: 펫 알 보관함 · 부화장 슬롯 · 별빛 가루 · 행운 게이지
    game.eggs = Array.isArray(d.eggs) ? d.eggs.filter(e => e && EGG_INFO[e.rarity]).map(e => ({ id: e.id | 0 || 0, rarity: e.rarity })) : [];
    game.incubatorSlots = [0, 1, 2].map(i => {
      const s = Array.isArray(d.incubatorSlots) ? d.incubatorSlots[i] : null;
      return (s && EGG_INFO[s.rarity] && typeof s.startAt === 'number' && typeof s.total === 'number') ? { id: s.id | 0 || 0, rarity: s.rarity, startAt: s.startAt, total: Math.max(1000, s.total) } : null;
    });
    game.stardust = (typeof d.stardust === 'number' && isFinite(d.stardust)) ? Math.max(0, d.stardust) : 40;
    game.hatchPity = clamp(d.hatchPity | 0, 0, EGG_PITY_MAX);
    let emx = 0; game.eggs.concat(game.incubatorSlots.filter(Boolean)).forEach(e => { if (e && e.id > emx) emx = e.id; });
    game.eggSeq = Math.max(emx + 1, d.eggSeq | 0 || 1);
    // v2.1.0 마이그레이션: 부화장 강화 레벨 · 행운 부적 · 일일 출석(7일 루프) · 별빛 임무 보드
    const _hadLv = d.incubatorLv !== undefined;
    game.incubatorLv = clamp(d.incubatorLv | 0 || 1, 1, INCUBATOR_MAX_LV);
    game.charmLeft = clamp(d.charmLeft | 0, 0, 99);
    if (!_hadLv) game.incubatorSlots.forEach(s => { if (s) s.total = EGG_INFO[s.rarity].time * 1000; });   // v2.0 구 세이브는 강화 Lv.1 = 기본 부화 시간
    const _att = (d.attendance && typeof d.attendance === 'object') ? d.attendance : {};
    game.attendance = { lastClaim: typeof _att.lastClaim === 'string' ? _att.lastClaim : '', cycle: clamp(_att.cycle | 0, 0, 6), total: Math.max(0, _att.total | 0 || 0) };
    game.daily = { day: '', missions: [], progress: {}, claimed: [false, false, false], bonusClaimed: false };
    if (d.daily && typeof d.daily === 'object' && typeof d.daily.day === 'string') {
      game.daily.day = d.daily.day;
      game.daily.missions = Array.isArray(d.daily.missions) ? d.daily.missions.filter(id => DAILY_MISSIONS[id]).slice(0, DAILY_MISSION_COUNT) : [];
      game.daily.progress = (d.daily.progress && typeof d.daily.progress === 'object') ? Object.assign({}, d.daily.progress) : {};
      game.daily.claimed = Array.isArray(d.daily.claimed) ? [0, 1, 2].map(i => !!d.daily.claimed[i]) : [false, false, false];
      game.daily.bonusClaimed = !!d.daily.bonusClaimed;
    }
    // v2.2.0 마이그레이션: 일일 교감 카운트 · MAX 오라 스킨 토글 (구 세이브는 기본값)
    const _bd = (d.bondDaily && typeof d.bondDaily === 'object') ? d.bondDaily : {};
    game.bondDaily = { day: typeof _bd.day === 'string' ? _bd.day : '', byPet: (_bd.byPet && typeof _bd.byPet === 'object' && !Array.isArray(_bd.byPet)) ? Object.assign({}, _bd.byPet) : {}, total: Math.max(0, _bd.total | 0) };
    game.bondAura = d.bondAura !== false;
    // v2.2.1 마이그레이션: 일일 선물 카운트 (구 세이브는 기본값)
    const _bg = (d.bondGift && typeof d.bondGift === 'object') ? d.bondGift : {};
    game.bondGift = { day: typeof _bg.day === 'string' ? _bg.day : '', byPet: (_bg.byPet && typeof _bg.byPet === 'object' && !Array.isArray(_bg.byPet)) ? Object.assign({}, _bg.byPet) : {} };
    // v2.3.0 마이그레이션: 도감 종 단위 등록(28종) · 종별 최고 기록 · 마스터리 보상 수령 목록 (구 세이브는 자동 기본값)
    game.dexClaimed = Array.isArray(d.dexClaimed) ? d.dexClaimed.map(n => n | 0).filter((n, i, a) => DEX_MASTERY_REWARDS.some(r => r.count === n) && a.indexOf(n) === i).sort((a, b) => a - b) : [];
    ensureDexSpecies(true);
    _dexMasteryCache = { key: '', state: null };
    // uid 시퀀스 복구
    let mx = 0; game.party.concat(game.box).forEach(c => { if (c.uid > mx) mx = c.uid; }); UID_SEQ = mx + 1;
    // hp 보정
    // v2.0 마이그레이션: 환생(초월)·외형 진화 단계 — 구 세이브는 ★0으로 시작 (영구 강화 유지)
    game.party.concat(game.box).forEach(c => {
      if (!c.bonus) c.bonus = { hp: 0, atk: 0, def: 0 };
      c.transcend = clamp(c.transcend | 0, 0, TRANSCEND_MAX);
      c.evolvedStage = Math.max(clamp(c.evolvedStage | 0, 0, TRANSCEND_MAX), c.transcend);
      // v2.2.0 마이그레이션: 호감도 — 구 세이브에는 없으므로 0 · Lv.1로 시작
      c.bond = clamp(Math.round(Number.isFinite(c.bond) ? c.bond : 0), 0, BOND_MAX);
      c.bondLv = bondLvFor(c.bond);
      if (c.level > MAX_LEVEL) c.level = MAX_LEVEL;
      if (SPECIES[c.species]) c.name = displayNameOf(c);
      const mxh = bossMaxHp(c); if (c.hp > mxh) c.hp = mxh; if (c.hp < 0) c.hp = 1;
    });
    syncDexBest();
    placePlayerInZone(game.zone, d.px ?? 9, d.py ?? 7, d.dir || 'down');
    return true;
  } catch (e) { return false; }
}
function autoSave() { saveGame(false); }
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
function deleteSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }

function dexMarkSeen(speciesId) {
  const sp = SPECIES[speciesId]; if (!sp || !sp.dex) return;
  game.dex.seen[sp.dex] = true;
}
function dexMarkCaught(speciesId) {
  const sp = SPECIES[speciesId]; if (!sp) return;
  if (sp.dex) { game.dex.seen[sp.dex] = true; game.dex.caught[sp.dex] = true; }
  // v2.3.0: 28종 종 단위 등록 지도 (진화형·수호자 포함 — 도감 마스터리 계산 기준)
  ensureDexSpecies(false);
  game.dex.species[speciesId] = true;
  _dexMasteryCache = { key: '', state: null };
  // 도감 마스터리 보너스가 바뀌면 HUD 총 전투력도 즉시 갱신
  if ((game.state === 'world' || game.state === 'menu') && typeof updateHUD === 'function') updateHUD();
}
function dexCaughtCount() { return Object.keys(game.dex.caught).filter(k => game.dex.caught[k]).length; }
function dexSeenCount() { return Object.keys(game.dex.seen).filter(k => game.dex.seen[k]).length; }

/* ───────────── 8-H. v2.3.0 도감 마스터리 & 수집 보너스 + 필터·검색 ───────────── */
const _DEX_ZERO_BONUS = { hp: 0, atk: 0, def: 0, crit: 0 };
let _dexMasteryCache = { key: '', state: null };
let searchDexQuery = '';          // v2.3.0: 도감 이름 실시간 검색어 (한글·영문 부분 일치)
let dexFilterOwn = 'all';         // all | owned | missing
let dexFilterType = 'all';        // all | water | fire | grass | rock | electric
let dexFilterRarity = 'all';      // all | common | uncommon | rare | legend

function ensureDexSpecies(merge) {
  // v2.3.0: 종 단위 도감 등록 지도(28종) + 종별 최고 기록 + 마스터리 보상 수령 목록 (구 세이브 자동 마이그레이션)
  if (!game.dex || typeof game.dex !== 'object') game.dex = { seen: {}, caught: {} };
  if (!game.dex.seen || typeof game.dex.seen !== 'object') game.dex.seen = {};
  if (!game.dex.caught || typeof game.dex.caught !== 'object') game.dex.caught = {};
  let s = game.dex.species;
  if (!s || typeof s !== 'object' || Array.isArray(s)) { s = {}; game.dex.species = s; merge = true; }
  if (!game.dex.best || typeof game.dex.best !== 'object' || Array.isArray(game.dex.best)) game.dex.best = {};
  if (!Array.isArray(game.dexClaimed)) game.dexClaimed = [];
  if (merge) {
    DEX_ORDER.forEach(sid => { if (game.dex.caught[SPECIES[sid].dex]) s[sid] = true; });
    (game.party || []).concat(game.box || []).forEach(c => { if (c && SPECIES[c.species]) s[c.species] = true; });
    Object.keys(game.mixRecipes || {}).forEach(k => { const r = game.mixRecipes[k]; if (r && SPECIES[r.resultSpecies]) s[r.resultSpecies] = true; });
    if (game.flags && game.flags.bossCave) s.moleKing = true;
    if (game.flags && game.flags.bossFinal) s.capySage = true;
    Object.keys(s).forEach(k => { if (SPECIES[k]) s[k] = true; else delete s[k]; });
  }
  return s;
}
function isDexBeneficiary(c) {
  // 도감 마스터리 영구 보너스는 내 파티·보관함 펫에게만 적용 (야생·투기장 상대·수호자는 제외)
  if (!c) return false;
  if (c.uid === undefined || c.uid === null) return true;   // 합성 미리보기 등 아직 배치 전 임시 계산
  for (const x of game.party) if (x.uid === c.uid) return true;
  for (const x of game.box) if (x.uid === c.uid) return true;
  return false;
}
function dexMasteryState() {
  const s = ensureDexSpecies(false);
  const reg = Object.keys(s).filter(k => s[k] && SPECIES[k]).sort();
  const claimed = game.dexClaimed.filter(n => DEX_MASTERY_REWARDS.some(r => r.count === n));
  const key = reg.join(',') + '|' + claimed.join(',');
  if (_dexMasteryCache.key === key && _dexMasteryCache.state) return _dexMasteryCache.state;
  const count = reg.length;
  let overall = null; for (const t of DEX_MASTERY_TIERS) if (count >= t.count) overall = t;
  const next = DEX_MASTERY_TIERS.find(t => t.count > count) || null;
  const types = {};
  TYPE_ORDER.forEach(tid => {
    const all = Object.keys(SPECIES).filter(id => SPECIES[id].type === tid);
    const got = reg.filter(id => SPECIES[id].type === tid).length;
    let tm = null; for (const t of DEX_TYPE_MASTERY) if (got >= t.count) tm = t;
    types[tid] = { got, total: all.length, atk: tm ? tm.atk : 0, def: tm ? tm.def : 0, tier: tm ? tm.count : 0 };
  });
  const state = {
    count, total: DEX_TOTAL_SPECIES, registered: reg,
    tier: overall ? overall.count : 0,
    overall: overall ? { hp: overall.hp, atk: overall.atk, def: overall.def, crit: overall.crit } : { hp: 0, atk: 0, def: 0, crit: 0 },
    next: next ? { count: next.count, hp: next.hp, atk: next.atk, def: next.def, crit: next.crit } : null,
    prevCount: overall ? overall.count : 0,
    types, claimed,
    rewards: DEX_MASTERY_REWARDS.map(r => ({ count: r.count, gold: r.gold || 0, stardust: r.stardust || 0, luckyCharm: r.luckyCharm || 0,
      eggs: { common: r.eggCommon || 0, uncommon: r.eggUncommon || 0, rare: r.eggRare || 0, legend: r.eggLegend || 0 },
      reached: count >= r.count, claimed: claimed.includes(r.count), claimable: count >= r.count && !claimed.includes(r.count) })),
  };
  _dexMasteryCache = { key, state };
  return state;
}
function dexMasteryBonusFor(c) {
  if (!c || !SPECIES[c.species] || !isDexBeneficiary(c)) return _DEX_ZERO_BONUS;
  const st = dexMasteryState();
  const ty = st.types[SPECIES[c.species].type];
  if (!st.tier && !(ty && ty.tier)) return _DEX_ZERO_BONUS;
  return { hp: st.overall.hp, atk: st.overall.atk + (ty ? ty.atk : 0), def: st.overall.def + (ty ? ty.def : 0), crit: st.overall.crit };
}
function syncDexBest() {
  const s = ensureDexSpecies(false);
  const best = game.dex.best;
  const upd = (c) => {
    if (!c || !SPECIES[c.species]) return;
    const cur = best[c.species] || { lv: 0, star: 0, bond: 1 };
    best[c.species] = { lv: Math.max(cur.lv | 0, c.level | 0), star: Math.max(cur.star | 0, c.transcend | 0), bond: Math.max(cur.bond | 0 || 1, bondLvOf(c)) };
  };
  (game.party || []).forEach(upd); (game.box || []).forEach(upd);
  return best;
}
function dexBestFor(speciesId) {
  const sp = SPECIES[speciesId]; if (!sp) return { lv: 0, star: 0, bond: 1 };
  const ids = (sp.dex && DEX_CHAIN[sp.dex]) ? DEX_CHAIN[sp.dex] : [speciesId];
  const best = (game.dex && game.dex.best) || {};
  const out = { lv: 0, star: 0, bond: 1 };
  ids.forEach(id => { const b = best[id]; if (b) { out.lv = Math.max(out.lv, b.lv | 0); out.star = Math.max(out.star, b.star | 0); out.bond = Math.max(out.bond, b.bond | 0 || 1); } });
  (game.party || []).concat(game.box || []).forEach(c => { if (c && ids.includes(c.species)) { out.lv = Math.max(out.lv, c.level | 0); out.star = Math.max(out.star, c.transcend | 0); out.bond = Math.max(out.bond, bondLvOf(c)); } });
  return out;
}
function dexClaimMilestone(count) {
  ensureDexSpecies(false);
  const r = DEX_MASTERY_REWARDS.find(x => x.count === count);
  if (!r) return { ok: false, reason: 'invalid' };
  if (game.dexClaimed.includes(count)) { toast('🎁 이미 받은 도감 마스터리 보상이에요', 1500); sfx('cancel'); return { ok: false, reason: 'claimed' }; }
  const have = dexMasteryState().count;
  if (have < count) { toast(`📖 도감 ${count}종을 등록해야 받을 수 있어요 (현재 ${have}/${count}종)`, 1700); sfx('cancel'); return { ok: false, reason: 'locked', need: count, have }; }
  const got = []; const eggs = [];
  if (r.gold) { addGold(r.gold); got.push(`✦${r.gold}`); }
  if (r.stardust) { addStardust(r.stardust); got.push(`✨${r.stardust}`); }
  if (r.luckyCharm) { addItem('luckyCharm', r.luckyCharm); got.push(`🍀 행운 부적 ${r.luckyCharm}`); }
  [['eggCommon', 'common'], ['eggUncommon', 'uncommon'], ['eggRare', 'rare'], ['eggLegend', 'legend']].forEach(([k, rar]) => {
    if (r[k]) { addEgg(rar, r[k]); got.push(`🥚 ${EGG_INFO[rar].name} ${r[k]}`); for (let i = 0; i < r[k]; i++) eggs.push(rar); }
  });
  game.dexClaimed.push(count); game.dexClaimed.sort((a, b) => a - b);
  sfx('fanfare');
  toast(`🎉 도감 ${count}종 마스터리 보상! ${got.join(' · ')}`, 2500);
  updateHUD(); updateModalCur();
  if (game.state === 'menu' && modalTab === 'dex') renderMenu();
  autoSave();
  return { ok: true, count, gold: r.gold || 0, stardust: r.stardust || 0, luckyCharm: r.luckyCharm || 0, eggs, got };
}
function dexAcquireHint(speciesId) {
  const zones = [];
  Object.keys(HABITATS).forEach(z => { if ((HABITATS[z] || []).some(e => e.s === speciesId)) zones.push((ZONES[z] || {}).name || z); });
  return '🥚 부화장 · 🧬 합성 · 🗺 ' + (zones.length ? zones.slice(0, 2).join('·') : '무한 심층');
}

function addItem(key, n) {
  game.bag[key] = (game.bag[key] || 0) + n;
}
function addEgg(rarity, n) {
  const info = EGG_INFO[rarity]; if (!info) return [];
  if (!Array.isArray(game.eggs)) game.eggs = [];
  const cnt = Math.max(1, n | 0 || 1), made = [];
  for (let i = 0; i < cnt; i++) { const e = { id: game.eggSeq++, rarity }; game.eggs.push(e); made.push(e); }
  return made;
}
function addStardust(n) { game.stardust = Math.max(0, (game.stardust || 0) + (n || 0)); }
function addGold(n) { game.gold = Math.max(0, game.gold + n); }
function addDiamonds(n, reason) {
  if (!n) return;
  game.diamonds += n;
  toast(`💎 별빛 다이아 +${n}${reason ? ' · ' + reason : ''}`, 1900);
}
function addCoins(n) { game.coins += n; }
function addShard(n) {
  game.shards = (game.shards || 0) + n;
  if (game.shards >= 10) {
    const gain = Math.floor(game.shards / 10); game.shards %= 10;
    game.diamonds += gain;
    toast(`✨ 별빛 조각 10개가 모여 별빛 다이아 ${gain}개로 변했어요!`, 2000);
  }
}
function grantReward(rw, label) {
  const parts = [];
  if (rw.gold) { addGold(rw.gold); parts.push(`별가루 ${rw.gold}`); }
  if (rw.coins) { addCoins(rw.coins); parts.push(`명예 코인 ${rw.coins}`); }
  if (rw.diamonds) { game.diamonds += rw.diamonds; parts.push(`별빛 다이아 ${rw.diamonds}`); }
  if (rw.stardust) { addStardust(rw.stardust); parts.push(`별빛 가루 ${rw.stardust}`); }
  for (const k of Object.keys(rw)) {
    if (k === 'gold' || k === 'coins' || k === 'diamonds' || k === 'stardust') continue;
    if (ITEMS[k]) { addItem(k, rw[k]); parts.push(`${ITEMS[k].name} ${rw[k]}`); }
    else if (EGG_REWARD[k]) { addEgg(EGG_REWARD[k], rw[k]); parts.push(`${EGG_INFO[EGG_REWARD[k]].name} ${rw[k]}`); }
  }
  if (parts.length) toast('🎁 보상: ' + parts.join(' · '), 2200);
}

/* ───────────── 15. 캔버스 드로잉 헬퍼 (파스텔 셀 셰이딩) ───────────── */
const OL = '#2B2338';
const TAU = Math.PI * 2;
function hexMix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(lerp((pa >> 16) & 255, (pb >> 16) & 255, t));
  const g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t));
  const bl = Math.round(lerp(pa & 255, pb & 255, t));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
}
const darken = (c, a = 0.2) => hexMix(c, '#2B2338', a);
const lighten = (c, a = 0.3) => hexMix(c, '#ffffff', a);

function cEll(ctx, x, y, rx, ry, fill, o = {}) {
  const rot = o.rot || 0, lw = o.lw || 3.4;
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (o.shade !== false && rx > 3.5) {
    ctx.save(); ctx.clip();
    ctx.fillStyle = 'rgba(43,35,56,0.13)';
    ctx.beginPath(); ctx.ellipse(rx * 0.16, ry * 0.58, rx * 1.08, ry * 0.72, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath(); ctx.ellipse(-rx * 0.3, -ry * 0.62, rx * 0.44, ry * 0.2, -0.35, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
  }
  if (o.outline !== false) { ctx.lineWidth = lw; ctx.strokeStyle = o.stroke || OL; ctx.lineJoin = 'round'; ctx.stroke(); }
  ctx.restore();
}
function cTri(ctx, pts, fill, o = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (o.outline !== false) { ctx.lineWidth = o.lw || 3.2; ctx.strokeStyle = OL; ctx.lineJoin = 'round'; ctx.stroke(); }
  ctx.restore();
}
function cLine(ctx, x1, y1, x2, y2, col, lw, cap) {
  ctx.save(); ctx.strokeStyle = col || OL; ctx.lineWidth = lw || 2.6; ctx.lineCap = cap || 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
}
function cArc(ctx, x, y, r, a0, a1, col, lw) {
  ctx.save(); ctx.strokeStyle = col || OL; ctx.lineWidth = lw || 2.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke(); ctx.restore();
}
function eyeDot(ctx, x, y, r, blink, col, iris, o = {}) {
  if (blink) { cArc(ctx, x, y + r * 0.1, r * 1.0, 0.12 * Math.PI, 0.88 * Math.PI, OL, 3.0); return; }
  ctx.save();
  // 바깥 흰자 살짝
  if (o.white) { ctx.beginPath(); ctx.ellipse(x, y, r * 1.25, r * 1.35, 0, 0, TAU); ctx.fillStyle = o.white; ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 1.12, 0, 0, TAU); ctx.fillStyle = col || '#2b2338'; ctx.fill();
  // 아래쪽 색 홍채
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.36, r * 0.64, r * 0.5, 0, 0, TAU); ctx.fillStyle = iris || 'rgba(160,120,235,0.55)'; ctx.fill();
  if (o.pupil) { ctx.beginPath(); ctx.ellipse(x, y, r * 0.5, r * 0.56, 0, 0, TAU); ctx.fillStyle = o.pupil; ctx.fill(); }
  // 하이라이트 2점
  ctx.beginPath(); ctx.ellipse(x - r * 0.33, y - r * 0.42, r * 0.34, r * 0.4, -0.3, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.beginPath(); ctx.arc(x + r * 0.36, y + r * 0.16, r * 0.19, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
  ctx.lineWidth = 2.2; ctx.strokeStyle = OL; ctx.beginPath(); ctx.ellipse(x, y, r, r * 1.12, 0, 0, TAU); ctx.stroke();
  ctx.restore();
}
function blushAt(ctx, x, y, rx = 6.5, ry = 3.6) {
  ctx.save(); ctx.globalAlpha = 0.62; ctx.fillStyle = '#ff9db5';
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill();
  ctx.globalAlpha = 0.35; ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(x - rx * 0.3, y - ry * 0.3, rx * 0.35, ry * 0.3, 0, 0, TAU); ctx.fill();
  ctx.restore();
}
function blinkAt(t, phase) { return (((t + phase) % 3.8) < 0.13); }
function faceStd(ctx, o) {
  const ey = o.eyeY ?? -5, r = o.r ?? 6.0;
  const bl = o.blink && !o.hurt;
  if (o.hurt) {
    ctx.strokeStyle = OL; ctx.lineWidth = 3.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(o.eyeL - r, ey - r * 0.75); ctx.lineTo(o.eyeL + r * 0.45, ey); ctx.lineTo(o.eyeL - r, ey + r * 0.75); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o.eyeR + r, ey - r * 0.75); ctx.lineTo(o.eyeR - r * 0.45, ey); ctx.lineTo(o.eyeR + r, ey + r * 0.75); ctx.stroke();
  } else {
    eyeDot(ctx, o.eyeL, ey, r, bl, o.eyeCol, o.iris, o.eyeOpt || {});
    eyeDot(ctx, o.eyeR, ey, r, bl, o.eyeCol, o.iris, o.eyeOpt || {});
  }
  if (o.blush !== false) { blushAt(ctx, o.bx ?? -24, o.by ?? 5); blushAt(ctx, o.bx2 ?? 24, o.by ?? 5); }
}
function mouthAt(ctx, x, y, kind, s = 1, hurt) {
  ctx.save(); ctx.lineWidth = 2.8; ctx.strokeStyle = OL; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (hurt) {
    ctx.beginPath(); ctx.ellipse(x, y + 2, 5 * s, 4 * s, 0, 0, TAU); ctx.fillStyle = '#6a3340'; ctx.fill(); ctx.stroke();
    ctx.restore(); return;
  }
  if (kind === 'open' || kind === 'grin') {
    const w = (kind === 'grin' ? 8.5 : 5.5) * s, h = (kind === 'grin' ? 7.5 : 5.5) * s;
    ctx.beginPath(); ctx.ellipse(x, y + h * 0.35, w, h, 0, 0, TAU); ctx.fillStyle = '#6a3340'; ctx.fill(); ctx.stroke();
    ctx.save(); ctx.clip(); ctx.beginPath(); ctx.ellipse(x, y + h * 1.05, w * 0.8, h * 0.62, 0, 0, TAU); ctx.fillStyle = '#ff9db5'; ctx.fill(); ctx.restore();
  } else if (kind === 'cat') {
    ctx.beginPath(); ctx.moveTo(x - 5 * s, y); ctx.quadraticCurveTo(x - 2.5 * s, y + 4 * s, x, y); ctx.quadraticCurveTo(x + 2.5 * s, y + 4 * s, x + 5 * s, y); ctx.stroke();
  } else if (kind === 'smile') {
    ctx.beginPath(); ctx.arc(x, y - 2 * s, 4.5 * s, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  } else { ctx.beginPath(); ctx.moveTo(x - 3 * s, y); ctx.lineTo(x + 3 * s, y); ctx.stroke(); }
  ctx.restore();
}
function chibiBody(ctx, body, belly, o = {}) {
  const rx = o.rx || 33, ry = o.ry || 31;
  const foot = o.foot || darken(body, 0.16);
  cEll(ctx, -15, 38, 9.5, 6.5, foot, { lw: 3.2 });
  cEll(ctx, 15, 38, 9.5, 6.5, foot, { lw: 3.2 });
  if (o.tailBack) o.tailBack();
  cEll(ctx, 0, 8, rx, ry, body);
  if (belly) cEll(ctx, 0, 20, o.brx || 21, o.bry || 18, belly, { outline: false, shade: false, lw: 2 });
  // 팔
  const arm = o.arm || body;
  cEll(ctx, -rx + 4, o.armY ?? 15, 8, 11, arm, { rot: 0.35, lw: 3.2 });
  cEll(ctx, rx - 4, o.armY ?? 15, 8, 11, arm, { rot: -0.35, lw: 3.2 });
}
function earsRound(ctx, x, y, r, fill, inner, blink, hurt) {
  cEll(ctx, -x, y, r, r, fill, { lw: 3.2 });
  cEll(ctx, x, y, r, r, fill, { lw: 3.2 });
  if (inner) { cEll(ctx, -x, y + 0.5, r * 0.55, r * 0.55, inner, { outline: false, shade: false }); cEll(ctx, x, y + 0.5, r * 0.55, r * 0.55, inner, { outline: false, shade: false }); }
}
function earsPointy(ctx, x, y, rx, ry, fill, inner, rot) {
  const r0 = rot || 0.22;
  cTri(ctx, [[-x - rx, y + ry], [-x, y - ry], [-x + rx, y + ry * 0.8]], fill, { lw: 3.2 });
  cTri(ctx, [[-x - rx * 0.5, y + ry * 0.55], [-x, y - ry * 0.35], [-x + rx * 0.5, y + ry * 0.5]], inner, { outline: false });
  cTri(ctx, [[x - rx, y + ry * 0.8], [x, y - ry], [x + rx, y + ry]], fill, { lw: 3.2 });
  cTri(ctx, [[x - rx * 0.5, y + ry * 0.5], [x, y - ry * 0.35], [x + rx * 0.5, y + ry * 0.55]], inner, { outline: false });
}
function whiskers(ctx, y1, y2, xOut, col, lw) {
  const c = col || '#ffffff';
  [[-1, -3], [-1, 1], [-1, 5]].forEach((d, i) => {
    cLine(ctx, 18, y1 + d[1] * 0.5, xOut, y2 + d[1], OL, (lw || 2.4) + 1.4);
    cLine(ctx, 18, y1 + d[1] * 0.5, xOut, y2 + d[1], c, lw || 2.4);
    cLine(ctx, -18, y1 + d[1] * 0.5, -xOut, y2 + d[1], OL, (lw || 2.4) + 1.4);
    cLine(ctx, -18, y1 + d[1] * 0.5, -xOut, y2 + d[1], c, lw || 2.4);
  });
}

/* ───────────── 16. 24종 벡터 크리터 + 수호자 2종 ───────────── */
const VEC = {};

VEC.otter = (ctx, f) => {
  const b = '#a7dcf0', belly = '#fff3df', d = '#86c3de';
  chibiBody(ctx, b, belly, { tailBack: () => cEll(ctx, 32, 22, 12, 8, d, { rot: 0.5 }) });
  earsRound(ctx, 22, -27, 8, d, '#ffd0dc');
  faceStd(ctx, { eyeL: -13, eyeR: 13, eyeY: -5, r: 6.2, blink: f.blink, hurt: f.hurt, iris: 'rgba(90,180,240,0.6)', bx: -25, bx2: 25 });
  mouthAt(ctx, 0, 1, 'smile', 1, f.hurt);
  whiskers(ctx, 0, 2, 34, '#ffffff', 2.2);
  // 조개
  cEll(ctx, 0, 21, 11.5, 9.5, '#ffd6e2');
  cArc(ctx, 0, 23, 7, Math.PI * 1.1, Math.PI * 1.9, '#e79ab4', 2);
  cLine(ctx, -5, 17, -2, 13, '#e79ab4', 2); cLine(ctx, 5, 17, 2, 13, '#e79ab4', 2);
  cEll(ctx, 0, 21, 2.6, 2.6, '#fff', { outline: false, shade: false });
  cEll(ctx, -11, 21, 5.5, 5, b, { lw: 2.6 }); cEll(ctx, 11, 21, 5.5, 5, b, { lw: 2.6 });
};

VEC.penguin = (ctx, f) => {
  const b = '#415c8c', d = '#32486f', w = '#fff8f0';
  cEll(ctx, -15, 38, 9, 6.5, '#ffb13b'); cEll(ctx, 15, 38, 9, 6.5, '#ffb13b');
  cEll(ctx, 0, 9, 31, 32, b);
  cEll(ctx, 0, 13, 22, 25, w, { outline: false, shade: false });
  cEll(ctx, -30, 16, 7, 13, d, { rot: 0.3 }); cEll(ctx, 30, 16, 7, 13, d, { rot: -0.3 });
  cEll(ctx, 0, -35, 8, 5, b, { lw: 3 }); cEll(ctx, 5, -37, 5, 4, b, { lw: 3 });
  stdFeather(ctx, f);
  eyeDot(ctx, -11, -9, 5.4, f.blink && !f.hurt, '#2b2338', 'rgba(120,160,240,0.5)');
  eyeDot(ctx, 11, -9, 5.4, f.blink && !f.hurt, '#2b2338', 'rgba(120,160,240,0.5)');
  if (f.hurt) { cLine(ctx, -16, -13, -7, -9, OL, 3.2); cLine(ctx, -16, -6, -7, -9, OL, 3.2); cLine(ctx, 16, -13, 7, -9, OL, 3.2); cLine(ctx, 16, -6, 7, -9, OL, 3.2); }
  cTri(ctx, [[-5, -4], [0, 0], [5, -4], [0, 1]], '#ffb13b', { lw: 2.6 });
  blushAt(ctx, -19, -1, 5, 3); blushAt(ctx, 19, -1, 5, 3);
  // 목도리
  ctx.save(); ctx.fillStyle = '#ff7a7a'; ctx.strokeStyle = OL; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(-23, 1, 46, 9, 5); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(12, 7, 10, 15, 4); ctx.fill(); ctx.stroke();
  ctx.restore();
  cLine(ctx, -12, 5, 8, 5, '#ffb3b3', 2.4);
};
function stdFeather(ctx, f) {}
VEC.harpseal = (ctx, f) => {
  const b = '#f4f9ff', belly = '#e3f1ff', d = '#d4e4f5';
  cEll(ctx, 26, 36, 11, 6, d, { rot: 0.5 }); cEll(ctx, 36, 28, 7, 5, d, { rot: -0.4 });
  cEll(ctx, 0, 8, 35, 31, b);
  // 복슬복슬 가장자리
  [[-26, 24, 10], [26, 24, 10], [-14, 33, 9], [14, 33, 9]].forEach(p => cEll(ctx, p[0], p[1], p[2], p[2] * 0.8, d, { lw: 3 }));
  cEll(ctx, 0, 20, 22, 18, belly, { outline: false, shade: false });
  // 하프 모양 무늬
  cArc(ctx, 16, 14, 9, 0.5, 2.4, '#b7cde0', 4.5); cArc(ctx, 16, 14, 4, 0.7, 2.2, '#b7cde0', 3);
  cEll(ctx, -32, 16, 7, 11, d, { rot: 0.4, lw: 3 }); cEll(ctx, 32, 16, 7, 11, d, { rot: -0.4, lw: 3 });
  eyeDot(ctx, -14, -6, 7, f.blink && !f.hurt, '#2b2338', 'rgba(110,180,255,0.55)');
  eyeDot(ctx, 14, -6, 7, f.blink && !f.hurt, '#2b2338', 'rgba(110,180,255,0.55)');
  if (f.hurt) { cLine(ctx, -21, -11, -8, -6, OL, 3.2); cLine(ctx, -21, -1, -8, -6, OL, 3.2); cLine(ctx, 21, -11, 8, -6, OL, 3.2); cLine(ctx, 21, -1, 8, -6, OL, 3.2); }
  cEll(ctx, 0, -1, 4.2, 3.2, '#ff9db5', { lw: 2.4 });
  mouthAt(ctx, 0, 4, 'cat', 0.9, f.hurt);
  whiskers(ctx, 2, 4, 36, '#ffffff', 2.2);
  blushAt(ctx, -24, 4, 6, 3.4); blushAt(ctx, 24, 4, 6, 3.4);
};
VEC.turtle = (ctx, f) => {
  const shell = '#4fae86', rim = '#7bcfa8', skin = '#a8e6bc';
  // 등껍질(뒤)
  cEll(ctx, 0, 8, 36, 31, shell);
  ctx.save(); ctx.strokeStyle = '#2f7a5c'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  [[-14, 0], [14, 0], [0, -12], [-16, 16], [16, 16], [0, 20]].forEach((p, i) => {
    ctx.beginPath(); ctx.arc(p[0], p[1] + 6, 7, i % 2 ? 0.2 : -0.3, i % 2 ? 2.4 : 2.9); ctx.stroke();
  });
  ctx.restore();
  // 발
  cEll(ctx, -26, 30, 9, 7, skin, { lw: 3.1 }); cEll(ctx, 26, 30, 9, 7, skin, { lw: 3.1 });
  // 머리
  cEll(ctx, 0, -10, 22, 20, skin);
  cEll(ctx, 18, -16, 6, 5, skin, { lw: 2.8 });
  faceStd(ctx, { eyeL: -9, eyeR: 9, eyeY: -13, r: 5.2, blink: f.blink, hurt: f.hurt, iris: 'rgba(70,190,150,0.6)', blush: false });
  blushAt(ctx, -16, -5, 5, 3); blushAt(ctx, 16, -5, 5, 3);
  mouthAt(ctx, 0, -6, 'smile', 0.9, f.hurt);
  // 껍질 테두리
  cArc(ctx, 0, 34, 30, 0.15 * Math.PI, 0.85 * Math.PI, rim, 4);
};
VEC.quokka = (ctx, f) => {
  const b = '#d9a273', belly = '#f7e2c6', d = '#b8845a';
  chibiBody(ctx, b, belly);
  earsRound(ctx, 22, -27, 8, d, '#ffd6c9');
  // 머리 위 새싹
  cLine(ctx, 0, -23, 0, -36, '#4a9a5a', 3.2);
  cEll(ctx, -6, -37, 6, 4, '#6fcf8a', { rot: -0.5, lw: 2.6 }); cEll(ctx, 6, -39, 6, 4, '#8be17a', { rot: 0.5, lw: 2.6 });
  faceStd(ctx, { eyeL: -14, eyeR: 14, eyeY: -7, r: 5.6, blink: f.blink, hurt: f.hurt, iris: 'rgba(120,80,50,0.35)', bx: -25, bx2: 25 });
  mouthAt(ctx, 0, -1, 'grin', 1.15, f.hurt);
  cEll(ctx, -12, 19, 6, 5, d, { lw: 2.6 }); cEll(ctx, 12, 19, 6, 5, d, { lw: 2.6 });
  cEll(ctx, 12, 16, 4.5, 4.5, '#ff9db5', { lw: 2.2 });
};
VEC.hedgehog = (ctx, f) => {
  const spike = '#8b5e3c', spikeL = '#a87a52', b = '#f7e6cc', belly = '#fffaef';
  // 가시 (부채꼴)
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 0.95 + i * (Math.PI * 0.9 / 8);
    const sx = Math.cos(a) * 30, sy = Math.sin(a) * 26 + 2;
    cTri(ctx, [[sx - 8, sy + 8], [Math.cos(a) * 42, Math.sin(a) * 40 - 2], [sx + 8, sy + 6]], i % 2 ? spike : spikeL, { lw: 3 });
  }
  cEll(ctx, -15, 38, 8.5, 6, '#b9875c', { lw: 3 }); cEll(ctx, 15, 38, 8.5, 6, '#b9875c', { lw: 3 });
  cEll(ctx, 0, 10, 30, 29, b);
  cEll(ctx, 0, 22, 19, 16, belly, { outline: false, shade: false });
  cEll(ctx, -20, -18, 6, 6, '#d9b48c', { lw: 2.8 }); cEll(ctx, 20, -18, 6, 6, '#d9b48c', { lw: 2.8 });
  faceStd(ctx, { eyeL: -12, eyeR: 12, eyeY: -5, r: 5.2, blink: f.blink, hurt: f.hurt, iris: 'rgba(120,90,50,0.4)', bx: -22, bx2: 22 });
  cEll(ctx, 0, 0, 4.2, 3.4, '#4a3a30', { lw: 2.2 });
  mouthAt(ctx, 0, 4, 'smile', 0.8, f.hurt);
  // 빨간 사과
  cEll(ctx, 0, -38, 9.5, 9, '#ff5d5d', { lw: 3.2 });
  cEll(ctx, -3, -41, 3, 2, '#fff', { outline: false, shade: false });
  cLine(ctx, 0, -46, 2, -50, '#6a4a2a', 2.4); cEll(ctx, 6, -49, 5, 3, '#6fcf8a', { rot: 0.5, lw: 2.2 });
};
VEC.koala = (ctx, f) => {
  const b = '#b8c4cf', belly = '#eef2f5', d = '#9aa8b6';
  cEll(ctx, -28, -26, 14, 14, b, { lw: 3.2 }); cEll(ctx, 28, -26, 14, 14, b, { lw: 3.2 });
  cEll(ctx, -28, -25, 8, 8, '#f4f8fb', { outline: false, shade: false }); cEll(ctx, 28, -25, 8, 8, '#f4f8fb', { outline: false, shade: false });
  chibiBody(ctx, b, belly, { rx: 32, ry: 31 });
  faceStd(ctx, { eyeL: -14, eyeR: 14, eyeY: -8, r: 5.0, blink: f.blink, hurt: f.hurt, iris: 'rgba(90,110,130,0.4)', bx: -24, bx2: 24, by: 2 });
  cEll(ctx, 0, -2, 7.5, 9.5, '#3a3440', { lw: 3 });
  cEll(ctx, -2.5, -6, 2.6, 1.8, '#fff', { outline: false, shade: false });
  mouthAt(ctx, 0, 9, 'smile', 0.8, f.hurt);
  // 유칼립투스 잎
  cLine(ctx, 12, 26, 26, 10, '#4a9a5a', 3);
  cEll(ctx, 29, 8, 7, 4, '#6fcf8a', { rot: -0.7, lw: 2.6 });
  cEll(ctx, 21, 12, 6, 3.5, '#8be17a', { rot: 0.3, lw: 2.6 });
};
VEC.panda = (ctx, f) => {
  const b = '#fff8f2', bl = '#3a3440', belly = '#f2ebe4';
  cEll(ctx, -20, -28, 10, 10, bl, { lw: 3.2 }); cEll(ctx, 20, -28, 10, 10, bl, { lw: 3.2 });
  cEll(ctx, -20, -28, 5, 5, '#6a6278', { outline: false, shade: false }); cEll(ctx, 20, -28, 5, 5, '#6a6278', { outline: false, shade: false });
  cEll(ctx, -15, 38, 10, 6.5, bl, { lw: 3.2 }); cEll(ctx, 15, 38, 10, 6.5, bl, { lw: 3.2 });
  cEll(ctx, 0, 8, 33, 31, b);
  cEll(ctx, 0, 20, 20, 18, belly, { outline: false, shade: false });
  cEll(ctx, -33, 16, 8, 12, bl, { rot: 0.4, lw: 3.2 }); cEll(ctx, 33, 16, 8, 12, bl, { rot: -0.4, lw: 3.2 });
  // 눈 패치
  cEll(ctx, -13, -5, 9, 11, bl, { rot: 0.32, outline: false });
  cEll(ctx, 13, -5, 9, 11, bl, { rot: -0.32, outline: false });
  if (f.hurt) { cLine(ctx, -19, -10, -8, -5, '#fff', 3); cLine(ctx, -19, 0, -8, -5, '#fff', 3); cLine(ctx, 19, -10, 8, -5, '#fff', 3); cLine(ctx, 19, 0, 8, -5, '#fff', 3); }
  else if (f.blink) { cArc(ctx, -13, -5, 4.5, 0.1 * Math.PI, 0.9 * Math.PI, '#fff', 2.8); cArc(ctx, 13, -5, 4.5, 0.1 * Math.PI, 0.9 * Math.PI, '#fff', 2.8); }
  else { eyeDot(ctx, -13, -5, 4.2, false, '#fff', 'rgba(120,120,150,0.3)', { pupil: '#2b2338' }); eyeDot(ctx, 13, -5, 4.2, false, '#fff', 'rgba(120,120,150,0.3)', { pupil: '#2b2338' }); }
  blushAt(ctx, -25, 6, 5.5, 3.2); blushAt(ctx, 25, 6, 5.5, 3.2);
  cEll(ctx, 0, 0, 4.2, 3, bl, { lw: 2.2 });
  mouthAt(ctx, 0, 5, 'smile', 0.85, f.hurt);
  // 대나무
  cLine(ctx, 16, 30, 22, 4, '#4a9a5a', 4.5); cLine(ctx, 16, 30, 22, 4, '#8be17a', 2.2);
  cEll(ctx, 26, 6, 6, 3.2, '#6fcf8a', { rot: -0.5, lw: 2.4 }); cEll(ctx, 18, 1, 6, 3.2, '#8be17a', { rot: 0.4, lw: 2.4 });
};
VEC.alpaca = (ctx, f) => {
  const wool = '#fff0d9', d = '#efd9b8', skin = '#ffe4c4';
  // 다리
  cEll(ctx, -14, 40, 7, 6, d, { lw: 3 }); cEll(ctx, 14, 40, 7, 6, d, { lw: 3 });
  // 복슬 몸통
  [[-22, 14, 16], [22, 14, 16], [0, 20, 22], [-12, 4, 16], [12, 4, 16], [0, 4, 20]].forEach(p => cEll(ctx, p[0], p[1], p[2], p[2] * 0.9, wool, { lw: 3.2 }));
  cEll(ctx, 0, 14, 20, 20, wool, { outline: false, shade: false });
  // 목
  cEll(ctx, 0, -14, 12, 20, wool, { lw: 3.2 });
  // 머리
  cEll(ctx, 0, -33, 15, 13, skin, { lw: 3.2 });
  cEll(ctx, 0, -42, 10, 6, wool, { lw: 3 });
  earsPointy(ctx, 10, -42, 5, 9, skin, '#ffb7c9');
  faceStd(ctx, { eyeL: -7, eyeR: 7, eyeY: -34, r: 4.4, blink: f.blink, hurt: f.hurt, iris: 'rgba(120,90,60,0.4)', bx: -11, bx2: 11, by: -27, blush: true });
  cEll(ctx, 0, -28, 5, 3.5, '#ffb7c9', { lw: 2.2 });
  mouthAt(ctx, 0, -25, 'smile', 0.7, f.hurt);
  // 목걸이 방울
  cEll(ctx, 0, -4, 4, 4, '#ffd166', { lw: 2.4 });
};
VEC.sandfox = (ctx, f) => {
  const b = '#ffe0b5', belly = '#fff7ea', ear = '#ffcf87', tip = '#7a4a32', tail = '#ffb46b';
  cEll(ctx, 36, 18, 17, 21, tail, { rot: 0.3 });
  cEll(ctx, 42, 4, 9, 10, belly, { rot: 0.2, outline: false, shade: false });
  chibiBody(ctx, b, belly, { rx: 31, ry: 30 });
  // 큰 귀
  cEll(ctx, -25, -34, 10, 23, ear, { rot: 0.25, lw: 3.2 });
  cEll(ctx, -25, -32, 5, 15, '#ff9f7a', { rot: 0.25, outline: false, shade: false });
  cTri(ctx, [[-34, -48], [-24, -56], [-17, -46]], tip, { lw: 2.8 });
  cEll(ctx, 25, -34, 10, 23, ear, { rot: -0.25, lw: 3.2 });
  cEll(ctx, 25, -32, 5, 15, '#ff9f7a', { rot: -0.25, outline: false, shade: false });
  cTri(ctx, [[34, -48], [24, -56], [17, -46]], tip, { lw: 2.8 });
  // 이마 불꽃
  cEll(ctx, 0, -20, 5, 7, '#ff7a45', { lw: 2.4 }); cEll(ctx, -5, -18, 3.5, 4.5, '#ffb13b', { lw: 2.2 });
  faceStd(ctx, { eyeL: -13, eyeR: 13, eyeY: -4, r: 6.6, blink: f.blink, hurt: f.hurt, eyeCol: '#5a3524', iris: 'rgba(255,150,80,0.55)', bx: -25, bx2: 25, by: 6 });
  cEll(ctx, 0, 2, 3.2, 2.4, '#5a3524', { lw: 2 });
  mouthAt(ctx, 0, 5, 'cat', 0.9, f.hurt);
  // 볼 털
  cTri(ctx, [[-34, 4], [-27, 0], [-28, 10]], belly, { lw: 2.4 }); cTri(ctx, [[34, 4], [27, 0], [28, 10]], belly, { lw: 2.4 });
};
VEC.redpanda = (ctx, f) => {
  const b = '#d96b45', w = '#fff3e6', belly = '#f7e3d0', tail = '#c05a3a', dk = '#a34a35';
  // 줄무늬 꼬리
  ctx.save();
  ctx.beginPath(); ctx.ellipse(36, 16, 15, 21, 0.25, 0, TAU); ctx.fillStyle = tail; ctx.fill();
  ctx.save(); ctx.clip();
  [8, 18, 28].forEach(yy => { ctx.fillStyle = w; ctx.beginPath(); ctx.ellipse(38, yy, 17, 4.2, 0.25, 0, TAU); ctx.fill(); });
  ctx.restore();
  ctx.lineWidth = 3.4; ctx.strokeStyle = OL; ctx.beginPath(); ctx.ellipse(36, 16, 15, 21, 0.25, 0, TAU); ctx.stroke();
  ctx.restore();
  chibiBody(ctx, b, belly, { rx: 31, ry: 30 });
  earsRound(ctx, 21, -27, 9, dk, '#f7d7c4');
  // 흰 얼굴 마스크
  cEll(ctx, -13, -5, 12, 9.5, w, { outline: false, shade: false });
  cEll(ctx, 13, -5, 12, 9.5, w, { outline: false, shade: false });
  cEll(ctx, 0, 3, 9, 7, w, { outline: false, shade: false });
  // 눈썹 반점
  cEll(ctx, -15, -19, 4, 2.4, w, { outline: false, shade: false }); cEll(ctx, 15, -19, 4, 2.4, w, { outline: false, shade: false });
  faceStd(ctx, { eyeL: -13, eyeR: 13, eyeY: -5, r: 5.6, blink: f.blink, hurt: f.hurt, eyeCol: '#3a2a24', iris: 'rgba(255,140,80,0.65)', blush: false });
  // 반짝 별
  if (!f.blink && !f.hurt) { cLine(ctx, -16, -8, -16, -2, '#fff', 1.8); cLine(ctx, -19, -5, -13, -5, '#fff', 1.8); }
  blushAt(ctx, -25, 5, 5.5, 3.2); blushAt(ctx, 25, 5, 5.5, 3.2);
  cEll(ctx, 0, 1, 3.4, 2.6, '#3a2a24', { lw: 2 });
  mouthAt(ctx, 0, 5, 'grin', 0.8, f.hurt);
};
VEC.firefox = (ctx, f) => {
  const b = '#ff8a4c', belly = '#fff1de', tail = '#ff7a3c';
  // 불꽃 꼬리
  cEll(ctx, 32, 16, 14, 20, tail, { rot: 0.35 });
  cEll(ctx, 36, 28, 8, 9, belly, { rot: 0.3, outline: false, shade: false });
  cEll(ctx, 40, -2, 7, 10, '#ffd166', { rot: 0.4, lw: 3 }); cEll(ctx, 44, -8, 4, 6, '#fff1b8', { rot: 0.4, lw: 2.6 });
  chibiBody(ctx, b, belly, { rx: 30, ry: 30 });
  earsPointy(ctx, 17, -32, 8, 15, '#ff7a3c', '#ffe0c2');
  faceStd(ctx, { eyeL: -12, eyeR: 12, eyeY: -4, r: 5.8, blink: f.blink, hurt: f.hurt, iris: 'rgba(255,180,60,0.6)', bx: -24, bx2: 24, by: 5 });
  // 흰 볼 털
  cTri(ctx, [[-30, 5], [-23, 1], [-25, 11]], belly, { lw: 2.4 }); cTri(ctx, [[30, 5], [23, 1], [25, 11]], belly, { lw: 2.4 });
  cEll(ctx, 0, 1, 3, 2.3, '#5a3524', { lw: 2 });
  mouthAt(ctx, 0, 4, 'cat', 0.85, f.hurt);
};
VEC.cheetah = (ctx, f) => {
  const b = '#ffd25c', belly = '#fff3cf', spot = '#5a4322', dk = '#e8b43c';
  // 꼬리
  ctx.save();
  cEll(ctx, 34, 18, 10, 22, b, { rot: 0.5 });
  [6, 16, 26, 34].forEach((yy, i) => { ctx.fillStyle = spot; ctx.beginPath(); ctx.ellipse(30 + yy * 0.42, yy, 5.2 - i * 0.6, 3.2, 0.5, 0, TAU); ctx.fill(); });
  ctx.restore();
  chibiBody(ctx, b, belly, { rx: 29, ry: 31 });
  // 점무늬
  [[-24, 12], [-19, 22], [22, 12], [20, 23], [-8, 30], [8, 31], [-10, 18], [26, 2]].forEach(p => cEll(ctx, p[0], p[1], 3, 2.7, spot, { outline: false, shade: false }));
  earsRound(ctx, 17, -29, 7.5, dk, '#ffe3b0');
  faceStd(ctx, { eyeL: -12, eyeR: 12, eyeY: -5, r: 5.6, blink: f.blink, hurt: f.hurt, eyeCol: '#3a2a1c', iris: 'rgba(255,180,60,0.65)', blush: false });
  // 눈물자국
  cLine(ctx, -9, 0, -11, 10, spot, 2.6); cLine(ctx, 9, 0, 11, 10, spot, 2.6);
  blushAt(ctx, -21, 7, 5, 3); blushAt(ctx, 21, 7, 5, 3);
  cEll(ctx, 0, 3, 3.4, 2.6, spot, { lw: 2 });
  mouthAt(ctx, 0, 6, 'smile', 0.9, f.hurt);
};
VEC.weasel = (ctx, f) => {
  const b = '#d17a45', belly = '#fff1de', d = '#a85f34';
  // 긴 꼬리
  cEll(ctx, 38, 20, 18, 8, b, { rot: -0.35, lw: 3.2 });
  cEll(ctx, 54, 12, 7, 6, '#ffd166', { lw: 2.8 });
  // 다리
  cEll(ctx, -18, 35, 8, 6, d, { lw: 3 }); cEll(ctx, 18, 35, 8, 6, d, { lw: 3 });
  // 길쭉 몸통
  cEll(ctx, 2, 14, 34, 23, b);
  cEll(ctx, 2, 22, 24, 12, belly, { outline: false, shade: false });
  // 머리
  cEll(ctx, -4, -16, 21, 17, b);
  earsRound(ctx, 14, -28, 6.5, d, '#ffd0b8');
  // 마스크
  cEll(ctx, -12, -17, 8, 6, '#5a3a2c', { outline: false, shade: false });
  cEll(ctx, 8, -17, 8, 6, '#5a3a2c', { outline: false, shade: false });
  eyeDot(ctx, -12, -17, 3.8, f.blink && !f.hurt, '#fff', 'rgba(120,120,150,0.3)', { pupil: '#2b2338' });
  eyeDot(ctx, 8, -17, 3.8, f.blink && !f.hurt, '#fff', 'rgba(120,120,150,0.3)', { pupil: '#2b2338' });
  if (f.hurt) { cLine(ctx, -17, -21, -7, -17, OL, 2.8); cLine(ctx, -17, -13, -7, -17, OL, 2.8); cLine(ctx, 13, -21, 3, -17, OL, 2.8); cLine(ctx, 13, -13, 3, -17, OL, 2.8); }
  cEll(ctx, -2, -9, 5, 4, belly, { outline: false, shade: false });
  cEll(ctx, -2, -10, 2.6, 2, '#ff8fa3', { lw: 2 });
  blushAt(ctx, -18, -8, 4.5, 2.6); blushAt(ctx, 14, -8, 4.5, 2.6);
  mouthAt(ctx, -2, -5, 'smile', 0.7, f.hurt);
};
VEC.squirrel = (ctx, f) => {
  const b = '#ffb85c', belly = '#fff0d6', tail = '#ff9a3c', d = '#e08f3a';
  // 복슬 꼬리 (S)
  cEll(ctx, 30, 16, 16, 20, tail, { rot: 0.2 });
  cEll(ctx, 36, 2, 12, 14, tail, { rot: 0.3 });
  cEll(ctx, 30, 16, 8, 12, belly, { rot: 0.2, outline: false, shade: false });
  cEll(ctx, 36, 3, 6, 8, belly, { rot: 0.3, outline: false, shade: false });
  chibiBody(ctx, b, belly, { rx: 30, ry: 30 });
  earsPointy(ctx, 16, -30, 7, 13, tail, '#ffe0c2');
  faceStd(ctx, { eyeL: -12, eyeR: 12, eyeY: -5, r: 5.6, blink: f.blink, hurt: f.hurt, iris: 'rgba(255,180,50,0.6)', bx: -23, bx2: 23 });
  // 이마 번개
  cTri(ctx, [[0, -22], [5, -15], [1, -15], [4, -9], [-4, -16], [0, -16]], '#fff27a', { lw: 2 });
  cEll(ctx, 0, 1, 3, 2.2, '#5a3524', { lw: 2 });
  mouthAt(ctx, 0, 4, 'cat', 0.85, f.hurt);
  // 도토리
  cEll(ctx, 0, 22, 8.5, 9, '#b07a4a', { lw: 3 });
  cEll(ctx, 0, 15, 9.5, 5, '#7a5230', { lw: 2.8 });
  cLine(ctx, 0, 10, 0, 6, '#7a5230', 2.6);
  cEll(ctx, -7, 22, 5, 4.5, b, { lw: 2.6 }); cEll(ctx, 7, 22, 5, 4.5, b, { lw: 2.6 });
};
VEC.owl = (ctx, f) => {
  const b = '#b9a8e8', belly = '#f1ebff', d = '#9a89d6', gold = '#ffcf4d';
  // 날개
  cEll(ctx, -30, 14, 8, 15, d, { rot: 0.3 }); cEll(ctx, 30, 14, 8, 15, d, { rot: -0.3 });
  cEll(ctx, -13, 38, 7, 5, '#ffb13b', { lw: 2.8 }); cEll(ctx, 13, 38, 7, 5, '#ffb13b', { lw: 2.8 });
  cEll(ctx, 0, 8, 32, 32, b);
  // 귀깃
  cTri(ctx, [[-29, -20], [-22, -42], [-10, -26]], d, { lw: 3.2 });
  cTri(ctx, [[29, -20], [22, -42], [10, -26]], d, { lw: 3.2 });
  cEll(ctx, 0, 19, 20, 18, belly, { outline: false, shade: false });
  // 깃털 무늬
  ctx.save(); ctx.strokeStyle = '#cfc3f2'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  [[-8, 16], [0, 16], [8, 16], [-4, 24], [4, 24]].forEach(p => { ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke(); });
  ctx.restore();
  // 큰 눈 디스크
  cEll(ctx, -14, -7, 13.5, 13.5, '#fff8d6', { lw: 3 });
  cEll(ctx, 14, -7, 13.5, 13.5, '#fff8d6', { lw: 3 });
  if (f.hurt) {
    cLine(ctx, -21, -12, -9, -7, OL, 3); cLine(ctx, -21, -2, -9, -7, OL, 3);
    cLine(ctx, 21, -12, 9, -7, OL, 3); cLine(ctx, 21, -2, 9, -7, OL, 3);
  } else if (f.blink) {
    cArc(ctx, -14, -7, 7, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3); cArc(ctx, 14, -7, 7, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3);
  } else {
    eyeDot(ctx, -14, -7, 7.5, false, gold, 'rgba(255,240,170,0.9)', { pupil: '#2b2338' });
    eyeDot(ctx, 14, -7, 7.5, false, gold, 'rgba(255,240,170,0.9)', { pupil: '#2b2338' });
  }
  cTri(ctx, [[-4, -1], [0, 3], [4, -1]], '#ffb13b', { lw: 2.4 });
  cEll(ctx, 0, -26, 4.5, 2.6, '#ffe58a', { outline: false, shade: false });
  blushAt(ctx, -24, 4, 5, 3); blushAt(ctx, 24, 4, 5, 3);
};
VEC.hamster = (ctx, f) => {
  const b = '#ffe08a', ch = '#fff0b0', belly = '#fffaf0', d = '#e8b95c';
  cEll(ctx, -15, 39, 8, 5.5, d, { lw: 3 }); cEll(ctx, 15, 39, 8, 5.5, d, { lw: 3 });
  // 볼주머니
  cEll(ctx, -25, 9, 15, 14, ch, { lw: 3.2 }); cEll(ctx, 25, 9, 15, 14, ch, { lw: 3.2 });
  cEll(ctx, 0, 8, 31, 30, b);
  cEll(ctx, 0, 22, 18, 15, belly, { outline: false, shade: false });
  earsRound(ctx, 15, -26, 6.5, d, '#ffd6c9');
  faceStd(ctx, { eyeL: -12, eyeR: 12, eyeY: -6, r: 5.6, blink: f.blink, hurt: f.hurt, iris: 'rgba(230,150,40,0.5)', bx: -24, bx2: 24, by: 8 });
  // 앞니
  ctx.save(); ctx.fillStyle = '#fff'; ctx.strokeStyle = OL; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.roundRect(-3.5, 1, 7, 6, 2); ctx.fill(); ctx.stroke();
  cLine(ctx, 0, 1, 0, 7, OL, 1.8);
  ctx.restore();
  mouthAt(ctx, 0, -2, 'cat', 0.7, f.hurt);
  // 정전기 스파크
  cTri(ctx, [[-36, 2], [-31, 8], [-35, 8], [-30, 14], [-38, 7], [-34, 7]], '#fff27a', { lw: 1.8 });
  cTri(ctx, [[36, -2], [41, 4], [37, 4], [42, 10], [34, 3], [38, 3]], '#fff27a', { lw: 1.8 });
  // 해바라기씨
  cEll(ctx, 0, 22, 4.5, 6.5, '#6a5540', { rot: 0.3, lw: 2.4 });
  cEll(ctx, -8, 22, 5, 4.5, ch, { lw: 2.4 }); cEll(ctx, 8, 22, 5, 4.5, ch, { lw: 2.4 });
};
VEC.meerkat = (ctx, f) => {
  const b = '#e8c38a', belly = '#fff3dc', d = '#c79f66', dk = '#5a4530';
  // 꼬리
  cEll(ctx, 26, 30, 7, 14, d, { rot: -0.5, lw: 3 }); cEll(ctx, 32, 22, 4.5, 5, dk, { rot: -0.5, lw: 2.6 });
  cEll(ctx, -12, 39, 7, 5, d, { lw: 3 }); cEll(ctx, 12, 39, 7, 5, d, { lw: 3 });
  cEll(ctx, 0, 10, 24, 30, b);
  cEll(ctx, 0, 22, 15, 19, belly, { outline: false, shade: false });
  earsRound(ctx, 14, -34, 6, d, '#ffe3c8');
  cEll(ctx, 0, -22, 19, 16, b);
  // 다크 패치
  cEll(ctx, -10, -23, 7.5, 6, dk, { outline: false, shade: false });
  cEll(ctx, 10, -23, 7.5, 6, dk, { outline: false, shade: false });
  eyeDot(ctx, -10, -23, 4.0, f.blink && !f.hurt, '#fff', 'rgba(255,200,110,0.8)', { pupil: '#2b2338' });
  eyeDot(ctx, 10, -23, 4.0, f.blink && !f.hurt, '#fff', 'rgba(255,200,110,0.8)', { pupil: '#2b2338' });
  if (f.hurt) { cLine(ctx, -15, -27, -5, -23, OL, 2.8); cLine(ctx, -15, -19, -5, -23, OL, 2.8); cLine(ctx, 15, -27, 5, -23, OL, 2.8); cLine(ctx, 15, -19, 5, -23, OL, 2.8); }
  cEll(ctx, 0, -16, 8, 6, '#f7e0bd', { outline: false, shade: false });
  cEll(ctx, 0, -18, 3, 2.2, dk, { lw: 2 });
  mouthAt(ctx, 0, -13, 'smile', 0.75, f.hurt);
  blushAt(ctx, -15, -14, 4.5, 2.6); blushAt(ctx, 15, -14, 4.5, 2.6);
  // 앞발
  cEll(ctx, -9, 8, 5.5, 8, b, { lw: 2.8 }); cEll(ctx, 9, 8, 5.5, 8, b, { lw: 2.8 });
};
VEC.raccoon = (ctx, f) => {
  const b = '#b7b0c9', belly = '#efeaf7', d = '#5c5670', mask = '#4b4560', tail = '#a49db8';
  // 줄무늬 꼬리
  ctx.save();
  ctx.beginPath(); ctx.ellipse(36, 14, 16, 24, 0.25, 0, TAU); ctx.fillStyle = tail; ctx.fill();
  ctx.save(); ctx.clip();
  [0, 11, 22].forEach(yy => { ctx.fillStyle = mask; ctx.beginPath(); ctx.ellipse(36, yy, 18, 5, 0.25, 0, TAU); ctx.fill(); });
  ctx.restore();
  ctx.lineWidth = 3.4; ctx.strokeStyle = OL; ctx.beginPath(); ctx.ellipse(36, 14, 16, 24, 0.25, 0, TAU); ctx.stroke();
  ctx.restore();
  chibiBody(ctx, b, belly, { rx: 31, ry: 30 });
  earsRound(ctx, 21, -28, 9, d, '#ffd0dc');
  // 가면
  cEll(ctx, -13, -4, 13, 9.5, mask, { rot: 0.1, outline: false });
  cEll(ctx, 13, -4, 13, 9.5, mask, { rot: -0.1, outline: false });
  cEll(ctx, 0, -3, 7, 6, mask, { outline: false });
  faceStd(ctx, { eyeL: -13, eyeR: 13, eyeY: -4, r: 5.0, blink: f.blink, hurt: f.hurt, eyeCol: '#fff3d6', iris: 'rgba(120,110,160,0.3)', eyeOpt: { pupil: '#2b2338' }, blush: false });
  // 눈썹 점
  cEll(ctx, -14, -18, 4.5, 2.2, belly, { outline: false, shade: false }); cEll(ctx, 14, -18, 4.5, 2.2, belly, { outline: false, shade: false });
  cEll(ctx, 0, 3, 4, 3, '#2b2338', { lw: 2 });
  mouthAt(ctx, 0, 6, 'cat', 0.9, f.hurt);
  blushAt(ctx, -25, 7, 5, 3); blushAt(ctx, 25, 7, 5, 3);
  // 작은 돌멩이
  cEll(ctx, 14, 24, 6, 5, '#9b93ad', { lw: 2.6 });
};
VEC.mole = (ctx, f) => drawMoleBase(ctx, f, false);
VEC.moleKing = (ctx, f) => drawMoleBase(ctx, f, true);
function drawMoleBase(ctx, f, king) {
  const b = king ? '#6f5242' : '#8a6a55', belly = king ? '#bd9779' : '#cfae90', d = king ? '#533d31' : '#6a503f';
  // 망토 (왕)
  if (king) {
    cEll(ctx, 0, 12, 40, 34, '#c94a4a', { lw: 3.4 });
    cTri(ctx, [[-34, 34], [-44, 46], [-22, 42]], '#c94a4a', { lw: 3 });
    cTri(ctx, [[34, 34], [44, 46], [22, 42]], '#c94a4a', { lw: 3 });
  }
  // 삽 앞발
  cEll(ctx, -34, 22, 11, 12, d, { rot: 0.2, lw: 3.2 }); cEll(ctx, 34, 22, 11, 12, d, { rot: -0.2, lw: 3.2 });
  [[-38, 16], [-34, 14], [-30, 16]].forEach(p => cLine(ctx, p[0], p[1], p[0] + 1, p[1] + 8, '#f3e2c8', 2.2));
  [[38, 16], [34, 14], [30, 16]].forEach(p => cLine(ctx, p[0], p[1], p[0] - 1, p[1] + 8, '#f3e2c8', 2.2));
  cEll(ctx, -14, 39, 9, 6, d, { lw: 3 }); cEll(ctx, 14, 39, 9, 6, d, { lw: 3 });
  cEll(ctx, 0, 8, 33, 31, b);
  cEll(ctx, 0, 21, 21, 17, belly, { outline: false, shade: false });
  // 광부 헬멧
  cEll(ctx, 0, -30, 24, 15, king ? '#ffcf3c' : '#ffd23f', { lw: 3.4 });
  cEll(ctx, 0, -24, 28, 5, king ? '#e0a81c' : '#f0b81c', { lw: 3 });
  cEll(ctx, 0, -32, 6.5, 6.5, '#fff3b0', { lw: 2.8 });
  if (king) {
    // 왕관
    cTri(ctx, [[-14, -42], [-16, -54], [-7, -47], [0, -57], [7, -47], [16, -54], [14, -42]], '#ffcf3c', { lw: 3 });
    [['#ff6b8a', -8], ['#6fc3ff', 0], ['#8be17a', 8]].forEach(g => cEll(ctx, g[1], -45, 2.4, 2.4, g[0], { lw: 1.6 }));
  }
  // 얼굴
  if (f.hurt) {
    cLine(ctx, -19, -11, -7, -5, OL, 3.2); cLine(ctx, -19, -1, -7, -5, OL, 3.2);
    cLine(ctx, 19, -11, 7, -5, OL, 3.2); cLine(ctx, 19, -1, 7, -5, OL, 3.2);
  } else if (f.blink) {
    cArc(ctx, -13, -6, 5.5, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3); cArc(ctx, 13, -6, 5.5, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3);
  } else {
    eyeDot(ctx, -13, -6, 5.4, false, '#2b2338', 'rgba(240,150,110,0.45)');
    eyeDot(ctx, 13, -6, 5.4, false, '#2b2338', 'rgba(240,150,110,0.45)');
    if (king) { cLine(ctx, -20, -14, -8, -11, OL, 3.4); cLine(ctx, 20, -14, 8, -11, OL, 3.4); }
  }
  // 분홍 코
  cEll(ctx, 0, 0, 8.5, 6.5, '#ff9aa8', { lw: 3 });
  cEll(ctx, -2.5, -2, 2.4, 1.6, '#fff', { outline: false, shade: false });
  mouthAt(ctx, 0, 8, king ? 'grin' : 'smile', 0.85, f.hurt);
  blushAt(ctx, -22, 5, 5.5, 3.2); blushAt(ctx, 22, 5, 5.5, 3.2);
}
VEC.capybara = (ctx, f) => drawCapybaraBase(ctx, f, false);
VEC.capySage = (ctx, f) => drawCapybaraBase(ctx, f, true);
function drawCapybaraBase(ctx, f, sage) {
  const b = sage ? '#ffd166' : '#c99a6b', belly = sage ? '#fff0b8' : '#e8c79f', snout = sage ? '#ffe69a' : '#d9b087', d = sage ? '#e0a81c' : '#8a6644';
  if (sage) {
    // 황금 후광
    ctx.save(); ctx.globalAlpha = 0.85; ctx.strokeStyle = '#ffe680'; ctx.lineWidth = 4.5; ctx.shadowColor = '#ffe680'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(0, -18, 36, 0, TAU); ctx.stroke(); ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.35; ctx.fillStyle = '#ffe680'; ctx.beginPath(); ctx.arc(0, -18, 33, 0, TAU); ctx.fill(); ctx.restore();
  }
  cEll(ctx, -15, 39, 9, 6, d, { lw: 3 }); cEll(ctx, 15, 39, 9, 6, d, { lw: 3 });
  cEll(ctx, 0, 9, 34, 31, b);
  cEll(ctx, 0, 21, 22, 17, belly, { outline: false, shade: false });
  cEll(ctx, -30, 16, 8, 11, b, { rot: 0.35, lw: 3 }); cEll(ctx, 30, 16, 8, 11, b, { rot: -0.35, lw: 3 });
  // 귀
  cEll(ctx, -22, -28, 8.5, 7, d, { lw: 3.2 }); cEll(ctx, 22, -28, 8.5, 7, d, { lw: 3.2 });
  // 머리 위 귤
  cEll(ctx, 0, -39, 10.5, 9.5, '#ff9c3b', { lw: 3.2 });
  cEll(ctx, -3, -42, 3.2, 2.2, '#fff', { outline: false, shade: false });
  cEll(ctx, 6, -47, 5.5, 3.2, '#6fcf8a', { rot: 0.5, lw: 2.4 });
  // 콧등
  cEll(ctx, 0, 5, 16, 12, snout, { lw: 3 });
  cEll(ctx, -4.5, 2, 2.2, 1.6, d, { outline: false, shade: false }); cEll(ctx, 4.5, 2, 2.2, 1.6, d, { outline: false, shade: false });
  if (sage) {
    // 지혜로운 감은 눈 + 흰 눈썹
    cArc(ctx, -15, -7, 6, 0.12 * Math.PI, 0.88 * Math.PI, OL, 3.4); cArc(ctx, 15, -7, 6, 0.12 * Math.PI, 0.88 * Math.PI, OL, 3.4);
    cLine(ctx, -23, -16, -10, -19, '#fff', 3.4); cLine(ctx, 23, -16, 10, -19, '#fff', 3.4);
    // 염주
    [[-12, 12], [0, 15], [12, 12]].forEach(p => cEll(ctx, p[0], p[1], 4, 4, '#8fb8ff', { lw: 2.4 }));
  } else {
    if (f.hurt) { cLine(ctx, -20, -12, -9, -7, OL, 3.2); cLine(ctx, -20, -2, -9, -7, OL, 3.2); cLine(ctx, 20, -12, 9, -7, OL, 3.2); cLine(ctx, 20, -2, 9, -7, OL, 3.2); }
    else if (f.blink) { cArc(ctx, -15, -7, 5, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3); cArc(ctx, 15, -7, 5, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3); }
    else {
      // 느긋한 반쯤 감긴 눈
      cArc(ctx, -15, -6, 5.6, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3.4);
      cArc(ctx, 15, -6, 5.6, 0.1 * Math.PI, 0.9 * Math.PI, OL, 3.4);
      cEll(ctx, -15, -6, 4, 2.6, '#2b2338', { outline: false, shade: false });
      cEll(ctx, 15, -6, 4, 2.6, '#2b2338', { outline: false, shade: false });
      cEll(ctx, -16.5, -6.5, 1.4, 1.2, '#fff', { outline: false, shade: false });
      cEll(ctx, 13.5, -6.5, 1.4, 1.2, '#fff', { outline: false, shade: false });
    }
  }
  mouthAt(ctx, 0, 8, 'smile', 1, f.hurt);
  blushAt(ctx, -23, 5, 5.5, 3.2); blushAt(ctx, 23, 5, 5.5, 3.2);
}
VEC.tanuki = (ctx, f) => {
  const b = '#b98a5e', belly = '#efe1cf', d = '#8a6440', patch = '#5a4030';
  // 복슬 꼬리
  cEll(ctx, 34, 18, 14, 20, '#a57a52', { rot: 0.3 });
  cEll(ctx, 38, 4, 9, 10, belly, { rot: 0.3, outline: false, shade: false });
  chibiBody(ctx, b, belly, { rx: 31, ry: 30 });
  earsRound(ctx, 20, -27, 8.5, d, '#e0c5a8');
  // 머리 위 잎
  cLine(ctx, 0, -23, 0, -34, '#4a9a5a', 3); cEll(ctx, 5, -36, 6, 3.5, '#6fcf8a', { rot: 0.5, lw: 2.4 });
  // 동글 눈 패치
  cEll(ctx, -12, -6, 8, 8, patch, { outline: false });
  cEll(ctx, 12, -6, 8, 8, patch, { outline: false });
  faceStd(ctx, { eyeL: -12, eyeR: 12, eyeY: -6, r: 4.6, blink: f.blink, hurt: f.hurt, eyeCol: '#fff3d6', iris: 'rgba(120,90,60,0.3)', eyeOpt: { pupil: '#2b2338' }, blush: false });
  cEll(ctx, 0, 2, 11, 8, belly, { outline: false, shade: false });
  cEll(ctx, 0, 0, 3.6, 2.6, '#2b2338', { lw: 2 });
  mouthAt(ctx, 0, 4, 'smile', 0.8, f.hurt);
  blushAt(ctx, -24, 5, 5, 3); blushAt(ctx, 24, 5, 5, 3);
};
VEC.bear = (ctx, f) => {
  const b = '#b07a52', belly = '#e8c9a8', d = '#8f6040', muzzle = '#f3dcc0';
  chibiBody(ctx, b, belly, { rx: 32, ry: 31 });
  earsRound(ctx, 21, -27, 10, d, '#e0b890');
  cEll(ctx, 0, 2, 13.5, 10.5, muzzle, { lw: 3 });
  faceStd(ctx, { eyeL: -13, eyeR: 13, eyeY: -7, r: 5.6, blink: f.blink, hurt: f.hurt, iris: 'rgba(120,80,40,0.45)', bx: -25, bx2: 25, by: 4 });
  cEll(ctx, 0, -1, 5, 3.6, '#3a2a24', { lw: 2.2 });
  cEll(ctx, -1.5, -2, 1.5, 1, '#fff', { outline: false, shade: false });
  mouthAt(ctx, 0, 5, 'cat', 0.95, f.hurt);
  cTri(ctx, [[-4, 4], [-2, 8], [0, 4]], '#fff', { lw: 1.6 });
  // 꿀방울
  cEll(ctx, 20, 22, 5, 6, '#ffcf3c', { lw: 2.4 });
};

/* ───────────── 17. 오리너구리 이미지 + 크라운 ───────────── */
function drawPlaty(ctx, art, opt, t, hurt) {
  const im = IMG[art.img] || IMG[5];
  if (im && im.complete && im.naturalWidth) {
    ctx.save();
    if (opt.flash) ctx.filter = 'brightness(0) invert(1)';
    ctx.drawImage(im, -50, -50, 100, 100);
    ctx.restore();
  } else {
    cEll(ctx, 0, 10, 32, 30, '#9fe0d0'); cEll(ctx, 0, 22, 20, 17, '#fff3df', { outline: false, shade: false });
    eyeDot(ctx, -12, -4, 5.5, false); eyeDot(ctx, 12, -4, 5.5, false);
    cEll(ctx, 0, 6, 16, 8, '#ffd166', { lw: 3 });
  }
  if (art.crown) {
    const bob = Math.sin(t * 2.6) * 1.4;
    ctx.save(); ctx.translate(0, -44 + bob);
    cTri(ctx, [[-15, 6], [-17, -7], [-7, -1], [0, -10], [7, -1], [17, -7], [15, 6]], '#ffcf3c', { lw: 3 });
    [['#ff6b8a', -8], ['#6fc3ff', 0], ['#8be17a', 8]].forEach(g => cEll(ctx, g[1], 0, 2.5, 2.5, g[0], { lw: 1.6 }));
    ctx.restore();
  }
}

/* 메인 크리터 드로우 — v2.0 실시간 3D 볼륨 렌더러(Pet3D) 우선, 미지원 시에만 2D 폴백 */
function drawCritter(ctx, speciesId, cx, cy, size, opt = {}) {
  const crit = opt.critter || null;
  const tr = opt.transcend !== undefined ? opt.transcend : (crit ? (crit.transcend || 0) : 0);
  const mut = opt.mutation !== undefined ? opt.mutation : !!(crit && crit.mix && crit.mix.mutation);
  // v2.2.0: 호감도 MAX(💖 절친) 전용 오라 스킨 — 초월 ★오라·별빛 변이와 겹쳐도 은은하게 표현
  const bondAura = opt.bondAura !== undefined ? !!opt.bondAura : !!(crit && bondLvOf(crit) >= 5 && game.bondAura !== false);
  if (window.Pet3D && Pet3D.hasModel(speciesId)) {
    Pet3D.draw(ctx, speciesId, cx, cy, size, Object.assign({}, opt, { transcend: tr, mutation: mut, bondAura }));
    return true;
  }
  drawCritter2D(ctx, speciesId, cx, cy, size, opt);
  return false;
}
function drawCritter2D(ctx, speciesId, cx, cy, size, opt = {}) {
  const sp = SPECIES[speciesId];
  if (!sp) return;
  const t = opt.t || 0;
  const phase = (hashStr(speciesId) % 100) / 20;
  const breathe = 1 + Math.sin(t * 2.4 + phase) * 0.022;
  const blink = opt.forceBlink || (((t + phase) % 3.8) < 0.13);
  const hurt = !!opt.hurt;
  const sc = size / 100 * (opt.scale || 1);
  ctx.save();
  ctx.translate(cx, cy);
  if (opt.flip) ctx.scale(-1, 1);
  if (opt.shadow !== false) {
    ctx.save(); ctx.fillStyle = 'rgba(30,24,44,0.22)';
    ctx.beginPath(); ctx.ellipse(0, size * 0.47, size * 0.33, size * 0.085, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.scale(sc, sc * breathe);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (sp.art.kind === 'img') drawPlaty(ctx, sp.art, opt, t, hurt);
  else VEC[sp.art.id](ctx, { t, blink, hurt, opt });
  ctx.restore();
}

/* ───────────── 18. 타일 · 맵 사전 렌더 ───────────── */
function grassBase(ctx, x, y, kind) {
  const base = kind === 'ruins' ? '#a9dfc0' : kind === 'meadow' ? '#a6e39d' : '#ade7a4';
  ctx.fillStyle = base; ctx.fillRect(x, y, TILE, TILE);
  if (((x / TILE) + (y / TILE)) % 2 === 0) { ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(x, y, TILE, TILE); }
  const h = hash2(x / TILE, y / TILE);
  if (h > 0.35) {
    const px = x + 8 + h * 26, py = y + 14 + (h * 43 % 22);
    ctx.strokeStyle = 'rgba(74,150,96,0.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 3, py - 6); ctx.moveTo(px, py); ctx.lineTo(px + 1, py - 8); ctx.moveTo(px, py); ctx.lineTo(px + 4, py - 5); ctx.stroke();
  }
}
function drawTile(ctx, ch, tx, ty, kind) {
  const x = tx * TILE, y = ty * TILE, h = hash2(tx, ty);
  const cave = kind === 'cave' || kind === 'abyss';
  if (ch === 'T') {
    grassBase(ctx, x, y, kind);
    ctx.fillStyle = '#8a5a3c'; ctx.strokeStyle = OL; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.roundRect(x + 19, y + 26, 10, 18, 3); ctx.fill(); ctx.stroke();
    cEll(ctx, x + 24, y + 20, 19, 16, '#4fae6b', { lw: 2.6 });
    cEll(ctx, x + 15, y + 17, 10, 9, '#6ac882', { lw: 2.2 });
    cEll(ctx, x + 32, y + 16, 9, 8, '#6ac882', { lw: 2.2 });
    cEll(ctx, x + 12, y + 23, 4, 3, '#9fe6a0', { outline: false, shade: false });
    cEll(ctx, x + 29, y + 22, 3.5, 2.5, '#9fe6a0', { outline: false, shade: false });
    return;
  }
  if (ch === 'w') {
    ctx.fillStyle = '#79cff2'; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x, y, TILE, 3);
    ctx.strokeStyle = '#bfeaff'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const yy = y + 14 + h * 20;
    ctx.beginPath(); ctx.moveTo(x + 8, yy); ctx.quadraticCurveTo(x + 14, yy - 3, x + 20, yy); ctx.quadraticCurveTo(x + 26, yy + 3, x + 32, yy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 20, yy + 16); ctx.quadraticCurveTo(x + 26, yy + 13, x + 32, yy + 16); ctx.quadraticCurveTo(x + 38, yy + 19, x + 44, yy + 16); ctx.stroke();
    return;
  }
  if (ch === '#') {
    ctx.fillStyle = '#2f2a46'; ctx.fillRect(x, y, TILE, TILE);
    const r1 = hash2(tx * 3, ty * 5);
    cEll(ctx, x + 12 + r1 * 8, y + 22, 15 + r1 * 4, 13, '#413a62', { lw: 2.4 });
    cEll(ctx, x + 34, y + 32, 12, 10, '#3a335a', { lw: 2.2 });
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.ellipse(x + 14, y + 12, 12, 5, -0.3, 0, TAU); ctx.fill();
    return;
  }
  if (ch === 'c' || ch === 'g') {
    ctx.fillStyle = '#4b4664'; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = (((tx + ty) % 2 === 0) ? '#524c6e' : '#474260'); ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.ellipse(x + 12 + h * 20, y + 12 + h * 16, 3, 2, 0, 0, TAU); ctx.fill();
    if (ch === 'g') {
      const g = ctx.createRadialGradient(x + 24, y + 26, 2, x + 24, y + 26, 24);
      g.addColorStop(0, 'rgba(123,232,255,0.35)'); g.addColorStop(1, 'rgba(123,232,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x, y, TILE, TILE);
      const c1 = (h > 0.5) ? '#7be8ff' : '#c58bff';
      cTri(ctx, [[x + 14, y + 36], [x + 20, y + 14], [x + 27, y + 36]], c1, { lw: 2 });
      cTri(ctx, [[x + 26, y + 38], [x + 34, y + 22], [x + 40, y + 38]], '#b79cff', { lw: 2 });
      cLine(ctx, x + 20, y + 18, x + 19, y + 34, 'rgba(255,255,255,0.6)', 1.6);
    }
    return;
  }
  if (ch === 's') {
    ctx.fillStyle = '#dcd6ec'; ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = '#c7bfe0'; ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 0.8, y + 0.8, TILE - 1.6, TILE - 1.6);
    if (h > 0.72) { ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(x + 12 + h * 22, y + 14 + h * 20, 1.8, 0, TAU); ctx.fill(); }
    return;
  }
  if (ch === 'r') {
    ctx.fillStyle = '#8e86ad'; ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = '#6f678c'; ctx.lineWidth = 2;
    ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
    ctx.beginPath(); ctx.moveTo(x, y + 24); ctx.lineTo(x + TILE, y + 24); ctx.moveTo(x + 26, y); ctx.lineTo(x + 26, y + 24); ctx.moveTo(x + 12, y + 24); ctx.lineTo(x + 12, y + TILE); ctx.stroke();
    ctx.fillStyle = '#7fc98f';
    ctx.beginPath(); ctx.ellipse(x + 34, y + 8, 10, 5, 0.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + 8, y + 38, 8, 5, -0.2, 0, TAU); ctx.fill();
    return;
  }
  if (ch === '~') {
    ctx.fillStyle = '#2c3b7c'; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = 'rgba(90,120,220,0.22)'; ctx.fillRect(x, y, TILE, 2);
    ctx.fillStyle = '#fff6b0';
    const sx = x + 8 + h * 26, sy = y + 8 + ((h * 71) % 28);
    ctx.beginPath(); ctx.arc(sx, sy, 1.6 + h, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(130,160,240,0.6)';
    ctx.beginPath(); ctx.arc(x + 36 - h * 10, y + 36, 2, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(120,150,230,0.5)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + 10, y + 26); ctx.quadraticCurveTo(x + 16, y + 23, x + 22, y + 26); ctx.stroke();
    return;
  }
  if (ch === 'p') {
    ctx.fillStyle = '#f3e2b8'; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x, y, TILE, 3);
    ctx.fillStyle = 'rgba(190,160,105,0.45)';
    ctx.beginPath(); ctx.arc(x + 10 + h * 24, y + 12 + h * 22, 1.8, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 32 - h * 14, y + 34 - h * 10, 1.4, 0, TAU); ctx.fill();
    return;
  }
  if (ch === 'm') {
    ctx.fillStyle = '#9fdcf8'; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x, y, TILE, 3);
    ctx.strokeStyle = '#d4f2ff'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const yy = y + 16 + h * 16;
    ctx.beginPath(); ctx.moveTo(x + 8, yy); ctx.quadraticCurveTo(x + 15, yy - 3, x + 22, yy); ctx.quadraticCurveTo(x + 29, yy + 3, x + 36, yy); ctx.stroke();
    cEll(ctx, x + 14, y + 34, 6, 4, 'rgba(214,238,252,0.8)', { lw: 1.6, stroke: '#7fb8d8', shade: false });
    cEll(ctx, x + 34, y + 30, 5, 3.4, 'rgba(214,238,252,0.8)', { lw: 1.6, stroke: '#7fb8d8', shade: false });
    return;
  }
  // 기본 풀 / 꽃 / 키 큰 풀
  if (ch === ',') {
    grassBase(ctx, x, y, kind);
    ctx.strokeStyle = '#4fae6b'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    const clumps = [[10, 36], [24, 38], [38, 36], [16, 24], [34, 22]];
    clumps.forEach((p, i) => {
      ctx.strokeStyle = i % 2 ? '#4fae6b' : '#63c47e';
      ctx.beginPath(); ctx.moveTo(x + p[0], y + p[1]); ctx.lineTo(x + p[0] - 3, y + p[1] - 11); ctx.moveTo(x + p[0], y + p[1]); ctx.lineTo(x + p[0] + 1, y + p[1] - 13); ctx.moveTo(x + p[0], y + p[1]); ctx.lineTo(x + p[0] + 4, y + p[1] - 10); ctx.stroke();
    });
    if (h > 0.8) { ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(x + 38, y + 16, 2.6, 0, TAU); ctx.fill(); }
    return;
  }
  if (ch === 'f') {
    grassBase(ctx, x, y, kind);
    [[14, 20, '#ffb7d0'], [34, 30, '#fff6b0'], [22, 38, '#c9b8ff']].forEach(p => {
      ctx.fillStyle = p[2]; for (let k = 0; k < 5; k++) { const a = k * TAU / 5; ctx.beginPath(); ctx.arc(x + p[0] + Math.cos(a) * 4, y + p[1] + Math.sin(a) * 4, 2.6, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#ff9c3b'; ctx.beginPath(); ctx.arc(x + p[0], y + p[1], 2.2, 0, TAU); ctx.fill();
    });
    return;
  }
  grassBase(ctx, x, y, kind);
}
function prerenderMap(rt) {
  const cv = document.createElement('canvas');
  cv.width = rt.w * TILE * RES; cv.height = rt.h * TILE * RES;
  const c = cv.getContext('2d');
  c.scale(RES, RES);
  for (let y = 0; y < rt.h; y++) for (let x = 0; x < rt.w; x++) drawTile(c, rt.tiles[y][x], x, y, rt.kind);
  rt.canvas = cv;
}

/* ───────────── 19. 월드 오브젝트 드로우 ───────────── */
function objState(o, key) {
  return {
    chestOpen: !!game.flags['chest:' + key + ':' + o.id],
    plateOn: !!game.flags['plate:' + key + ':' + o.id],
    gateOpen: o.group ? !!game.flags['gate:' + key + ':' + o.group] : true,
    bossDone: o.flag ? !!game.flags[o.flag] : false,
    barrierOpen: o.requiresSeal ? !!game.seals[o.requiresSeal] : false,
    portalOpen: o.requiresSeal ? !!game.seals[o.requiresSeal] : true,
  };
}
function drawObject(ctx, o, key, t) {
  const px = o.x * TILE, py = o.y * TILE, w = (o.w || 1) * TILE, h = (o.h || 1) * TILE;
  const st = objState(o, key);
  if (o.type === 'crack') {
    const broken = !!game.flags['broken:' + key + ':' + o.id];
    cEll(ctx, px + 24, py + 42, 18, 5, 'rgba(30,24,44,0.22)', { outline: false, shade: false });
    if (broken) {
      ctx.save(); ctx.globalAlpha = 0.85;
      cEll(ctx, px + 15, py + 35, 7, 5, '#a79fc9', { lw: 2.2 }); cEll(ctx, px + 33, py + 36, 6, 4, '#8f87b3', { lw: 2.2 });
      ctx.restore();
    } else {
      cEll(ctx, px + 24, py + 28, 19, 16, '#a79fc9', { lw: 3 });
      cEll(ctx, px + 17, py + 23, 6, 4, '#c9c2e0', { outline: false, shade: false });
      ctx.save(); ctx.strokeStyle = OL; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(px + 20, py + 15); ctx.lineTo(px + 26, py + 26); ctx.lineTo(px + 21, py + 34); ctx.lineTo(px + 28, py + 42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px + 26, py + 26); ctx.lineTo(px + 36, py + 24); ctx.stroke();
      ctx.restore();
      ctx.save(); ctx.globalAlpha = 0.55 + Math.sin(t * 4 + o.x) * 0.3; ctx.fillStyle = '#8a5a06'; ctx.font = 'bold 13px Jua'; ctx.textAlign = 'center'; ctx.fillText('✦', px + 39, py + 13); ctx.restore();
    }
    return;
  }
  if (o.type === 'exit') {
    const cyc = Math.sin(t * 4) * 4;
    ctx.save(); ctx.globalAlpha = 0.85; ctx.fillStyle = '#fff6b0'; ctx.strokeStyle = OL; ctx.lineWidth = 2.5;
    const cx = px + TILE / 2, cy = py + TILE / 2 + cyc * 0.4;
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = OL; ctx.font = 'bold 16px Pretendard'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const dirCh = o.dir === 'left' ? '←' : o.dir === 'up' ? '↑' : o.dir === 'down' ? '↓' : '→';
    ctx.fillText(dirCh, cx, cy + 1); ctx.restore();
    return;
  }
  if (o.type === 'spring') {
    ctx.save();
    ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.7; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(px + 4, py + 4, w - 8, h - 8, 12); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const ph = (t * 0.7 + i * 0.2) % 1;
      const sx = px + 16 + i * 20, sy = py + 10 - ph * 26;
      ctx.globalAlpha = (1 - ph) * 0.9; ctx.fillStyle = i % 2 ? '#fff6b0' : '#ffffff';
      ctx.beginPath(); ctx.arc(sx + Math.sin(t * 2 + i) * 4, sy, 2.6, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 0.8; ctx.fillStyle = '#ff8fa3';
    const hx = px + w / 2, hy = py - 4 - Math.abs(Math.sin(t * 1.6)) * 5;
    ctx.beginPath(); ctx.moveTo(hx, hy + 5); ctx.bezierCurveTo(hx - 9, hy - 3, hx - 3, hy - 9, hx, hy - 4); ctx.bezierCurveTo(hx + 3, hy - 9, hx + 9, hy - 3, hx, hy + 5); ctx.fill();
    ctx.restore();
    return;
  }
  if (o.type === 'shop' || o.type === 'arena' || o.type === 'mixlab') {
    const isArena = o.type === 'arena';
    const isMix = o.type === 'mixlab';
    ctx.save();
    // 건물 몸체
    cEll(ctx, px + w / 2, py + h, w * 0.44, 10, 'rgba(30,24,44,0.2)', { outline: false, shade: false });
    ctx.fillStyle = isArena ? '#efe2cf' : isMix ? '#f4eeff' : '#fff5e6'; ctx.strokeStyle = OL; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(px + 6, py + 24, w - 12, h - 14, 8); ctx.fill(); ctx.stroke();
    // 지붕
    ctx.fillStyle = isArena ? '#ff9a7a' : isMix ? '#b79cff' : '#57c9a8';
    ctx.beginPath(); ctx.moveTo(px - 2, py + 26); ctx.lineTo(px + 12, py - 4); ctx.lineTo(px + w - 12, py - 4); ctx.lineTo(px + w + 2, py + 26); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.moveTo(px + 12, py + 2); ctx.lineTo(px + w - 12, py + 2); ctx.lineTo(px + w - 18, py + 10); ctx.lineTo(px + 18, py + 10); ctx.closePath(); ctx.fill();
    // 문
    const dx = px + w / 2 - 15, dy = py + h - 34;
    ctx.fillStyle = isArena ? '#b06a4a' : isMix ? '#7a5fd0' : '#c98a5a'; ctx.beginPath(); ctx.roundRect(dx, dy, 30, 34, 5); ctx.fill(); ctx.stroke();
    cEll(ctx, dx + 23, dy + 18, 2.4, 2.4, '#ffd166', { outline: false, shade: false });
    // 창문
    ctx.fillStyle = isMix ? '#e6dcff' : '#bfeaff'; ctx.beginPath(); ctx.roundRect(px + 16, py + 34, 22, 20, 4); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(px + w - 38, py + 34, 22, 20, 4); ctx.fill(); ctx.stroke();
    // 간판
    ctx.fillStyle = '#fff8ea'; ctx.beginPath(); ctx.roundRect(px + w / 2 - 34, py + 26, 68, 20, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = OL; ctx.font = '12px Jua, Pretendard'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(isArena ? '🏆 투기장' : isMix ? '🔮 합성소' : '잡화 상점', px + w / 2, py + 37);
    if (isMix) {
      // 반짝이는 합성 오라
      const glow = 0.55 + Math.sin(t * 3.2) * 0.25;
      ctx.save(); ctx.globalAlpha = glow * 0.5; cEll(ctx, px + w / 2, py - 2, 26, 10, 'rgba(183,156,255,0.45)', { outline: false, shade: false }); ctx.restore();
      ctx.save(); ctx.globalAlpha = 0.6 + Math.sin(t * 5) * 0.3; ctx.fillStyle = '#fff6b0'; ctx.font = 'bold 13px Jua'; ctx.fillText('✦', px + w / 2, py - 18); ctx.restore();
    }
    if (isArena) {
      // 깃발
      [[px + 12, py - 8], [px + w - 12, py - 8]].forEach((p, i) => {
        cLine(ctx, p[0], p[1] + 8, p[0], p[1] - 14, OL, 2.6);
        ctx.fillStyle = i ? '#ffd166' : '#ff8b78';
        const fw = Math.sin(t * 4 + i) * 2;
        cTri(ctx, [[p[0], p[1] - 14], [p[0] + 14 + fw, p[1] - 10], [p[0], p[1] - 4]], i ? '#ffd166' : '#ff8b78', { lw: 2.2 });
      });
    }
    ctx.restore();
    return;
  }
  if (o.type === 'npc') {
    // 그림자 + 몸
    cEll(ctx, px + 24, py + 42, 15, 5, 'rgba(30,24,44,0.22)', { outline: false, shade: false });
    const bob = Math.sin(t * 2.2 + o.x) * 1.2;
    const pal = { grandma: ['#8fd3c0', '#d8d3e0'], clerk: ['#f6c26b', '#5fae8a'], kid: ['#ffb27a', '#6fa8dc'], mayor: ['#c58bff', '#5a4a9a'], moleLost: ['#8a6a55', '#ffd23f'], arenaStaff: ['#ff9a7a', '#b8452f'] }[o.variant] || ['#ffb27a', '#6fa8dc'];
    ctx.save(); ctx.translate(px + 24, py + 24 + bob);
    cEll(ctx, 0, 12, 11, 13, pal[0], { lw: 2.8 });
    cEll(ctx, 0, -5, 11.5, 11, '#ffe3c6', { lw: 2.8 });
    // 모자/머리
    if (o.variant === 'grandma') { cEll(ctx, 0, -14, 11, 7, '#d8d3e0', { lw: 2.6 }); cEll(ctx, 0, -19, 5, 4, '#b8b2c4', { lw: 2.4 }); }
    else if (o.variant === 'mayor') { cTri(ctx, [[-13, -13], [-10, -25], [10, -25], [13, -13]], '#5a4a9a', { lw: 2.6 }); cEll(ctx, 0, -25, 5, 4, '#ffd166', { lw: 2 }); cEll(ctx, 0, 17, 4, 4, '#ffd166', { lw: 2 }); }
    else if (o.variant === 'moleLost') { cEll(ctx, 0, -13, 13, 8, '#ffd23f', { lw: 2.6 }); cEll(ctx, 0, -1, 4, 3, '#ff9aa8', { lw: 2 }); }
    else { cEll(ctx, 0, -13, 12, 7, pal[1], { lw: 2.6 }); }
    // 얼굴
    cEll(ctx, -4, -5, 1.7, 2.2, OL, { outline: false, shade: false }); cEll(ctx, 4, -5, 1.7, 2.2, OL, { outline: false, shade: false });
    cArc(ctx, 0, -2, 3.5, 0.15 * Math.PI, 0.85 * Math.PI, OL, 1.8);
    ctx.restore();
    // 이름
    ctx.save(); ctx.font = '700 10px Pretendard'; ctx.textAlign = 'center';
    const label = o.name || ''; const tw = ctx.measureText(label).width + 10;
    ctx.fillStyle = 'rgba(20,34,48,0.78)'; ctx.beginPath(); ctx.roundRect(px + 24 - tw / 2, py - 16, tw, 15, 7); ctx.fill();
    ctx.fillStyle = '#fff7e6'; ctx.textBaseline = 'middle'; ctx.fillText(label, px + 24, py - 8);
    ctx.restore();
    return;
  }
  if (o.type === 'sign') {
    cLine(ctx, px + 24, py + 40, px + 24, py + 22, '#8a5a3c', 5);
    ctx.fillStyle = '#e8c79f'; ctx.strokeStyle = OL; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.roundRect(px + 6, py + 8, 36, 22, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = OL; ctx.font = 'bold 14px Pretendard'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', px + 24, py + 19);
    return;
  }
  if (o.type === 'chest') {
    cEll(ctx, px + 24, py + 42, 17, 5, 'rgba(30,24,44,0.22)', { outline: false, shade: false });
    if (st.chestOpen) {
      ctx.save(); ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#8a5a3c'; ctx.strokeStyle = OL; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.roundRect(px + 9, py + 22, 30, 18, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7a4a2c'; ctx.beginPath(); ctx.roundRect(px + 9, py + 6, 30, 12, 4); ctx.fill(); ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.fillStyle = '#c98a5a'; ctx.strokeStyle = OL; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.roundRect(px + 8, py + 20, 32, 20, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e0a86e'; ctx.beginPath(); ctx.roundRect(px + 8, py + 12, 32, 12, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.roundRect(px + 20, py + 18, 8, 10, 2); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 0.6 + Math.sin(t * 5) * 0.3; ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(px + 38, py + 10, 2.6, 0, TAU); ctx.fill();
    ctx.restore();
    return;
  }
  if (o.type === 'shrub') {
    const wob = Math.sin(t * 6 + o.x * 1.7) * 1.6;
    cEll(ctx, px + 24, py + 42, 17, 5, 'rgba(30,24,44,0.22)', { outline: false, shade: false });
    cEll(ctx, px + 15, py + 26, 11, 10, '#4fae6b', { lw: 2.6, rot: wob * 0.03 });
    cEll(ctx, px + 33, py + 26, 11, 10, '#4fae6b', { lw: 2.6, rot: -wob * 0.03 });
    cEll(ctx, px + 24, py + 20, 13, 12, '#63c47e', { lw: 2.6 });
    cEll(ctx, px + 19, py + 17, 4, 3, '#a8eeab', { outline: false, shade: false });
    cArc(ctx, px + 24, py + 8, 7, 0.15 * Math.PI, 0.85 * Math.PI, '#fff6b0', 2.2);
    cLine(ctx, px + 11, py + 10, px + 7, py + 6, '#fff6b0', 2.2); cLine(ctx, px + 37, py + 10, px + 41, py + 6, '#fff6b0', 2.2);
    return;
  }
  if (o.type === 'stairs') {
    const up = (o.to === 'cave2' || o.to === 'cave3' || o.to === 'abyss_next');
    ctx.save();
    ctx.fillStyle = '#6b6488'; ctx.strokeStyle = OL; ctx.lineWidth = 2.6;
    for (let i = 0; i < 3; i++) {
      const inset = 6 + i * 5, yy = py + 10 + i * 10;
      ctx.fillStyle = ['#a79fc9', '#8f87b3', '#77709c'][i];
      ctx.beginPath(); ctx.roundRect(px + inset, yy, TILE - inset * 2, 11, 3); ctx.fill(); ctx.stroke();
    }
    const cyc = Math.sin(t * 5) * 3;
    ctx.fillStyle = '#fff6b0'; ctx.font = 'bold 15px Pretendard'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(up ? '▲' : '▼', px + 24, py + 8 + (up ? -cyc : cyc) * 0.4);
    ctx.restore();
    return;
  }
  if (o.type === 'plate') {
    const on = st.plateOn;
    cEll(ctx, px + 24, py + 28, 18, 12, on ? '#7be8ff' : '#6b6488', { lw: 2.8 });
    cEll(ctx, px + 24, py + 26, 12, 8, on ? '#d4fbff' : '#857e9e', { lw: 2.2 });
    if (on) { ctx.save(); ctx.globalAlpha = 0.5 + Math.sin(t * 5) * 0.25; cEll(ctx, px + 24, py + 26, 20, 14, 'rgba(123,232,255,0.35)', { outline: false, shade: false }); ctx.restore(); }
    return;
  }
  if (o.type === 'gate') {
    ctx.save();
    if (st.gateOpen) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#7be8ff'; cTri(ctx, [[px + 6, py + 40], [px + 6, py + 16], [px + 14, py + 28]], '#7be8ff', { lw: 2.4 });
      cTri(ctx, [[px + 42, py + 40], [px + 42, py + 16], [px + 34, py + 28]], '#7be8ff', { lw: 2.4 });
    } else {
      const glow = 0.45 + Math.sin(t * 4) * 0.2;
      ctx.globalAlpha = glow; cEll(ctx, px + 24, py + 24, 22, 24, 'rgba(150,130,255,0.4)', { outline: false, shade: false });
      ctx.globalAlpha = 1;
      cTri(ctx, [[px + 8, py + 42], [px + 12, py + 8], [px + 22, py + 42]], '#9a8fce', { lw: 2.8 });
      cTri(ctx, [[px + 22, py + 42], [px + 32, py + 4], [px + 40, py + 42]], '#b7a8f0', { lw: 2.8 });
      cLine(ctx, px + 26, py + 14, px + 24, py + 36, 'rgba(255,255,255,0.6)', 1.8);
    }
    ctx.restore();
    return;
  }
  if (o.type === 'barrier') {
    const open = st.barrierOpen;
    ctx.save();
    if (!open) {
      const glow = 0.5 + Math.sin(t * 3.5) * 0.2;
      ctx.globalAlpha = glow; cEll(ctx, px + 24, py + 26, 26, 28, 'rgba(123,232,255,0.35)', { outline: false, shade: false });
      ctx.globalAlpha = 1;
      cTri(ctx, [[px + 4, py + 44], [px + 10, py + 4], [px + 24, py + 44]], '#7be8ff', { lw: 2.8 });
      cTri(ctx, [[px + 22, py + 44], [px + 36, py + 8], [px + 46, py + 44]], '#b7a8f0', { lw: 2.8 });
    } else {
      ctx.globalAlpha = 0.25;
      cTri(ctx, [[px + 4, py + 44], [px + 8, py + 30], [px + 14, py + 44]], '#7be8ff', { lw: 2 });
      cTri(ctx, [[px + 40, py + 44], [px + 42, py + 32], [px + 46, py + 44]], '#b7a8f0', { lw: 2 });
    }
    ctx.restore();
    return;
  }
  if (o.type === 'heal') {
    const pulse = 0.75 + Math.sin(t * 3) * 0.2;
    ctx.save();
    ctx.globalAlpha = pulse * 0.5; cEll(ctx, px + 24, py + 24, 26, 26, 'rgba(255,150,200,0.4)', { outline: false, shade: false });
    ctx.globalAlpha = 1;
    cEll(ctx, px + 24, py + 40, 17, 6, '#6b6488', { lw: 2.6 });
    cTri(ctx, [[px + 12, py + 40], [px + 24, py + 4], [px + 36, py + 40]], '#ff9ec7', { lw: 2.8 });
    cLine(ctx, px + 24, py + 12, px + 22, py + 34, 'rgba(255,255,255,0.75)', 2);
    cTri(ctx, [[px + 30, py + 40], [px + 38, py + 20], [px + 43, py + 40]], '#ffc2dd', { lw: 2.4 });
    ctx.restore();
    return;
  }
  if (o.type === 'shrine') {
    cEll(ctx, px + 24, py + 42, 20, 6, 'rgba(30,24,44,0.22)', { outline: false, shade: false });
    ctx.save();
    ctx.fillStyle = '#a79fc9'; ctx.strokeStyle = OL; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.roundRect(px + 8, py + 28, 32, 14, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#857e9e'; ctx.beginPath(); ctx.roundRect(px + 14, py + 18, 20, 12, 3); ctx.fill(); ctx.stroke();
    const done = st.bossDone;
    const glow = 0.6 + Math.sin(t * 4) * 0.3;
    ctx.globalAlpha = done ? 0.55 : glow;
    cEll(ctx, px + 24, py + 6, 11, 11, done ? '#c9c2e0' : '#ffd166', { lw: 2.6 });
    ctx.globalAlpha = 1;
    if (done) { ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Pretendard'; ctx.textAlign = 'center'; ctx.fillText('✓', px + 24, py + 10); }
    else {
      ctx.save(); ctx.globalAlpha = 0.45 + Math.sin(t * 5) * 0.2;
      cEll(ctx, px + 24, py + 6, 20, 20, 'rgba(255,209,102,0.4)', { outline: false, shade: false }); ctx.restore();
      ctx.fillStyle = OL; ctx.font = 'bold 12px Jua'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', px + 24, py + 6);
    }
    ctx.restore();
    return;
  }
  if (o.type === 'portal') {
    const open = st.portalOpen;
    ctx.save();
    ctx.translate(px + 24, py + 24);
    for (let i = 3; i >= 0; i--) {
      const rr = 6 + i * 6;
      ctx.globalAlpha = open ? 0.55 + i * 0.08 : 0.3;
      ctx.fillStyle = open ? ['#b79cff', '#8fb8ff', '#7be8ff', '#fff6b0'][i] : ['#6b6488', '#77709c', '#857e9e', '#9a93b5'][i];
      ctx.strokeStyle = OL; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * 0.78, t * (open ? (i % 2 ? 1.4 : -1.8) : 0), 0, Math.PI * 1.6); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.fillStyle = open ? '#fff' : '#aaa'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill();
    ctx.restore();
    return;
  }
}
function drawCostume(ctx, id, hx, hy, s, dir, t, partner) {
  if (!id) return;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const sw = 2.6 * Math.max(0.8, s);
  const cape = (fill, trim) => {
    ctx.fillStyle = fill; ctx.strokeStyle = OL; ctx.lineWidth = sw;
    const back = dir === 'left' ? 6 : dir === 'right' ? -6 : 0;
    ctx.beginPath(); ctx.moveTo(hx - 13 * s, hy + 6 * s); ctx.quadraticCurveTo(hx - 19 * s + back, hy + 22 * s, hx - 14 * s + back, hy + 32 * s);
    ctx.lineTo(hx + 14 * s + back, hy + 32 * s); ctx.quadraticCurveTo(hx + 19 * s + back, hy + 22 * s, hx + 13 * s, hy + 6 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (trim) { ctx.strokeStyle = trim; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.moveTo(hx - 11 * s + back, hy + 29 * s); ctx.lineTo(hx + 11 * s + back, hy + 29 * s); ctx.stroke(); }
  };
  const star = (x, y, r, col) => { ctx.fillStyle = col; ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const rr = i % 2 ? r * 0.42 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); };
  switch (id) {
    case 'starlight_cloak':
      cape('#3b3f8f', '#ffd166');
      star(hx - 6 * s, hy + 16 * s, 3 * s, '#ffe58a'); star(hx + 5 * s, hy + 23 * s, 2.4 * s, '#fff6b0'); star(hx + 1 * s, hy + 12 * s, 2 * s, '#ffd166');
      break;
    case 'explorer_goggles':
      cLine(ctx, hx - 12 * s, hy - 9 * s, hx + 12 * s, hy - 9 * s, '#7a5230', 4 * s);
      cEll(ctx, hx - 5 * s, hy - 9 * s, 4.6 * s, 4.6 * s, '#9fe0ff', { lw: 2 * s, shade: false });
      cEll(ctx, hx + 5 * s, hy - 9 * s, 4.6 * s, 4.6 * s, '#9fe0ff', { lw: 2 * s, shade: false });
      cLine(ctx, hx - 7 * s, hy - 11 * s, hx - 4 * s, hy - 11 * s, '#fff', 1.4 * s);
      break;
    case 'sakura_crown':
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * 0.85 + i * Math.PI * 0.175; const fx = hx + Math.cos(a) * 12 * s, fy = hy - 10 * s + Math.sin(a) * 5 * s;
        ctx.fillStyle = i % 2 ? '#ffb7d0' : '#ffd0e0';
        for (let k = 0; k < 5; k++) { const an = k * TAU / 5 + i; ctx.beginPath(); ctx.arc(fx + Math.cos(an) * 3 * s, fy + Math.sin(an) * 3 * s, 2.6 * s, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(fx, fy, 1.7 * s, 0, TAU); ctx.fill();
      }
      break;
    case 'royal_cloak':
      cape('#c94a4a', '#ffd166');
      cEll(ctx, hx - 8 * s, hy + 8 * s, 5 * s, 3.4 * s, '#fff7ea', { lw: 1.6 * s, shade: false }); cEll(ctx, hx + 8 * s, hy + 8 * s, 5 * s, 3.4 * s, '#fff7ea', { lw: 1.6 * s, shade: false });
      cTri(ctx, [[hx - 9 * s, hy - 12 * s], [hx - 10 * s, hy - 20 * s], [hx - 4 * s, hy - 16 * s], [hx, hy - 22 * s], [hx + 4 * s, hy - 16 * s], [hx + 10 * s, hy - 20 * s], [hx + 9 * s, hy - 12 * s]], '#ffcf3c', { lw: 2 * s });
      break;
    case 'winter_scarf':
      ctx.fillStyle = '#ff6b6b'; ctx.strokeStyle = OL; ctx.lineWidth = sw;
      ctx.beginPath(); ctx.roundRect(hx - 12 * s, hy + 7 * s, 24 * s, 8 * s, 4 * s); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffb3b3'; ctx.beginPath(); ctx.roundRect(hx + 5 * s, hy + 12 * s, 6 * s, 12 * s, 2 * s); ctx.fill(); ctx.stroke();
      cLine(ctx, hx - 6 * s, hy + 11 * s, hx - 1 * s, hy + 11 * s, '#fff7ea', 2 * s);
      break;
    case 'space_helmet':
      ctx.globalAlpha = 0.42; ctx.fillStyle = '#bfe6ff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4 * s;
      ctx.beginPath(); ctx.arc(hx, hy - 2 * s, 16 * s, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 0.85; cArc(ctx, hx, hy - 2 * s, 12 * s, Math.PI * 1.1, Math.PI * 1.45, '#fff', 2.4 * s);
      cLine(ctx, hx + 7 * s, hy - 19 * s, hx + 10 * s, hy - 24 * s, '#fff', 2 * s); cEll(ctx, hx + 10 * s, hy - 25 * s, 2.4 * s, 2.4 * s, '#ff8b78', { lw: 1.4 * s, shade: false });
      ctx.globalAlpha = 1;
      break;
    case 'knight_set':
      cape('#c94a4a', '#ffd166');
      cEll(ctx, hx, hy - 11 * s, 13 * s, 9 * s, '#c9d4e0', { lw: sw });
      cLine(ctx, hx - 9 * s, hy - 12 * s, hx + 9 * s, hy - 12 * s, OL, 2 * s);
      cLine(ctx, hx, hy - 19 * s, hx + 2 * s, hy - 26 * s, '#ffd166', 3 * s);
      cEll(ctx, hx + 3 * s, hy - 27 * s, 3.4 * s, 3 * s, '#ff8b78', { lw: 1.6 * s });
      break;
    case 'archer_set':
      cape('#3f9a5a', '#d4f5c8');
      cEll(ctx, hx, hy - 11 * s, 15 * s, 4.5 * s, '#3f8a4f', { lw: sw });
      cTri(ctx, [[hx - 8 * s, hy - 12 * s], [hx + 2 * s, hy - 24 * s], [hx + 8 * s, hy - 12 * s]], '#4fa862', { lw: sw });
      cLine(ctx, hx + 6 * s, hy - 16 * s, hx + 16 * s, hy - 24 * s, '#ffd166', 2.6 * s);
      cLine(ctx, hx - 15 * s, hy + 2 * s, hx - 20 * s, hy + 14 * s, '#8a5a3c', 3 * s);
      break;
    case 'shadow_set':
      ctx.fillStyle = '#3a3558'; ctx.strokeStyle = OL; ctx.lineWidth = sw;
      ctx.beginPath(); ctx.arc(hx, hy - 4 * s, 14 * s, Math.PI * 0.95, Math.PI * 2.05); ctx.lineTo(hx + 12 * s, hy + 4 * s); ctx.lineTo(hx - 12 * s, hy + 4 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#2b2338'; ctx.beginPath(); ctx.roundRect(hx - 11 * s, hy - 2 * s, 22 * s, 8 * s, 3 * s); ctx.fill();
      ctx.fillStyle = '#c58bff'; ctx.beginPath(); ctx.ellipse(hx - 4 * s, hy - 1 * s, 2.4 * s, 1.3 * s, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(hx + 4 * s, hy - 1 * s, 2.4 * s, 1.3 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#3a3558'; ctx.beginPath(); ctx.roundRect(hx + 8 * s, hy + 4 * s, 6 * s, 13 * s, 2 * s); ctx.fill(); ctx.stroke();
      break;
    case 'mage_hat':
      cEll(ctx, hx, hy - 11 * s, 15 * s, 4.5 * s, '#5a5fd0', { lw: sw });
      cTri(ctx, [[hx - 10 * s, hy - 12 * s], [hx + 3 * s, hy - 30 * s], [hx + 9 * s, hy - 12 * s]], '#6f7ae8', { lw: sw });
      star(hx + 1 * s, hy - 20 * s, 3.4 * s, '#ffe58a'); star(hx - 6 * s, hy - 14 * s, 2 * s, '#fff6b0');
      cArc(ctx, hx + 4 * s, hy - 15 * s, 2.6 * s, 0.3, 2.2, '#ffe58a', 1.6 * s);
      break;
    case 'necro_set':
      // 깃망토
      cape('#3a2f6e', '#7fe8d4');
      for (let i = 0; i < 3; i++) { cLine(ctx, hx - 8 * s + i * 7 * s, hy + 14 * s, hx - 10 * s + i * 8 * s, hy + 29 * s, i % 2 ? '#7fe8d4' : '#b79cff', 2.4 * s); }
      // 고깔 마법모자
      cEll(ctx, hx, hy - 11 * s, 16 * s, 4.6 * s, '#3d2f86', { lw: sw });
      ctx.fillStyle = '#4a3a9a'; ctx.strokeStyle = OL; ctx.lineWidth = sw;
      ctx.beginPath(); ctx.moveTo(hx - 11 * s, hy - 12 * s); ctx.quadraticCurveTo(hx + 2 * s, hy - 28 * s, hx + 12 * s, hy - 30 * s); ctx.quadraticCurveTo(hx + 6 * s, hy - 18 * s, hx + 10 * s, hy - 12 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
      // 꼬마 유령 문장
      cEll(ctx, hx + 1 * s, hy - 17 * s, 5.5 * s, 5 * s, '#e6dcff', { lw: 1.8 * s, shade: false });
      ctx.fillStyle = '#3d2f86'; ctx.beginPath(); ctx.arc(hx - 1 * s, hy - 17.5 * s, 1.2 * s, 0, TAU); ctx.arc(hx + 3 * s, hy - 17.5 * s, 1.2 * s, 0, TAU); ctx.fill();
      cEll(ctx, hx + 11 * s, hy - 30 * s, 3 * s, 3 * s, '#7fe8d4', { lw: 1.6 * s });
      break;
    case 'samurai_set':
      cape('#5b2a6e', '#ffb7d0');
      cEll(ctx, hx, hy - 22 * s, 6 * s, 5 * s, '#2b2338', { lw: 2 * s });
      cLine(ctx, hx - 12 * s, hy - 14 * s, hx + 12 * s, hy - 14 * s, '#ffb7d0', 3 * s);
      // 벚꽃 머리핀 + 칼자루
      for (let k = 0; k < 5; k++) { const an = k * TAU / 5; ctx.fillStyle = '#ffb7d0'; ctx.beginPath(); ctx.arc(hx - 15 * s + Math.cos(an) * 2.4 * s, hy - 9 * s + Math.sin(an) * 2.4 * s, 2.2 * s, 0, TAU); ctx.fill(); }
      cLine(ctx, hx - 16 * s, hy + 2 * s, hx - 22 * s, hy - 10 * s, '#e0e6f5', 3 * s);
      cLine(ctx, hx - 22 * s, hy - 10 * s, hx - 26 * s, hy - 16 * s, '#3a3558', 3.6 * s);
      break;
    case 'jester_set':
      // 양갈래 삐죽모자
      cTri(ctx, [[hx - 12 * s, hy - 11 * s], [hx - 22 * s, hy - 24 * s], [hx - 2 * s, hy - 16 * s]], '#7a5fd0', { lw: sw });
      cTri(ctx, [[hx + 12 * s, hy - 11 * s], [hx + 22 * s, hy - 24 * s], [hx + 2 * s, hy - 16 * s]], '#ffd166', { lw: sw });
      cEll(ctx, hx - 22 * s, hy - 25 * s, 3 * s, 3 * s, '#ffd166', { lw: 1.6 * s }); cEll(ctx, hx + 22 * s, hy - 25 * s, 3 * s, 3 * s, '#7a5fd0', { lw: 1.6 * s });
      cEll(ctx, hx, hy - 11 * s, 14 * s, 4 * s, '#fff', { lw: sw, shade: false });
      star(hx, hy - 15 * s, 2.6 * s, '#ff8b78');
      break;
    case 'gladiator_set':
      cape('#b8452f', '#ffd166');
      cEll(ctx, hx, hy - 11 * s, 14 * s, 10 * s, '#ffcf3c', { lw: sw });
      cLine(ctx, hx - 10 * s, hy - 12 * s, hx + 10 * s, hy - 12 * s, '#a06a10', 2.4 * s);
      cTri(ctx, [[hx - 2 * s, hy - 20 * s], [hx + 12 * s, hy - 27 * s], [hx + 3 * s, hy - 17 * s]], '#ff8b78', { lw: 2 * s });
      cEll(ctx, hx - 14 * s, hy + 4 * s, 5 * s, 4 * s, '#ffcf3c', { lw: 2 * s });
      break;
  }
  ctx.restore();
}
function drawExplorer(ctx, cx, cy, dir, walkT, moving, t, costume) {
  if (window.Pet3D) { Pet3D.drawTrainer(ctx, cx, cy - 6, 52, { dir, walkT, moving, t, costume }); return; }
  const bob = moving ? Math.abs(Math.sin(walkT * 12)) * 2.4 : Math.sin(t * 2.2) * 0.8;
  const legA = moving ? Math.sin(walkT * 12) * 4 : 0;
  ctx.save();
  cEll(ctx, cx, cy + 16, 16, 6, 'rgba(30,24,44,0.24)', { outline: false, shade: false });
  ctx.translate(cx, cy + 16 - bob);
  // 다리/부츠
  cEll(ctx, -6, -2 + (moving ? Math.max(0, legA) * -0.5 : 0), 5.5, 5, '#7a4a36', { lw: 2.4 });
  cEll(ctx, 6, -2 + (moving ? Math.max(0, -legA) * -0.5 : 0), 5.5, 5, '#7a4a36', { lw: 2.4 });
  // 몸통
  cEll(ctx, 0, -13, 11.5, 12, '#ff9a7a', { lw: 2.8 });
  cEll(ctx, 0, -12, 7, 8, '#fff3df', { outline: false, shade: false });
  if (dir === 'up') cEll(ctx, 0, -14, 9, 10, '#5fae8a', { lw: 2.6 });
  // 팔
  cEll(ctx, -12, -13, 4.2, 7, '#ff9a7a', { lw: 2.4, rot: 0.3 + legA * 0.03 });
  cEll(ctx, 12, -13, 4.2, 7, '#ff9a7a', { lw: 2.4, rot: -0.3 - legA * 0.03 });
  // 머리
  cEll(ctx, 0, -30, 12.5, 12, '#ffe3c6', { lw: 2.8 });
  // 탐험가 모자
  cEll(ctx, 0, -38, 15, 5, '#f2d391', { lw: 2.6 });
  cEll(ctx, 0, -42, 11.5, 8, '#ffe8b8', { lw: 2.8 });
  ctx.fillStyle = '#57c9a8'; ctx.beginPath(); ctx.roundRect(-11.5, -38, 23, 4.5, 2); ctx.fill();
  // 얼굴
  if (dir !== 'up') {
    const ox = dir === 'left' ? -2.5 : dir === 'right' ? 2.5 : 0;
    cEll(ctx, -4.5 + ox, -30, 1.9, 2.5, '#2b2338', { outline: false, shade: false });
    cEll(ctx, 4.5 + ox, -30, 1.9, 2.5, '#2b2338', { outline: false, shade: false });
    cEll(ctx, -5.2 + ox, -30.8, 0.7, 0.9, '#fff', { outline: false, shade: false });
    cEll(ctx, 3.8 + ox, -30.8, 0.7, 0.9, '#fff', { outline: false, shade: false });
    cArc(ctx, ox, -27, 3.2, 0.15 * Math.PI, 0.85 * Math.PI, '#2b2338', 1.8);
    blushAt(ctx, -9 + ox, -27, 3.2, 2); blushAt(ctx, 9 + ox, -27, 3.2, 2);
  }
  ctx.restore();
  drawCostume(ctx, costume, cx, cy + 16 - bob - 30, 1.05, dir, t, false);
}

/* ───────────── 20. 월드 이펙트 (특수효과) ───────────── */
function drawWisp(ctx, x, y, r, col, t, i) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = 0.92;
  const sw = Math.sin(t * 4 + i * 2) * 0.2;
  ctx.beginPath();
  ctx.moveTo(-r, r * 0.4);
  ctx.quadraticCurveTo(-r * 1.1, -r, 0, -r);
  ctx.quadraticCurveTo(r * 1.1, -r, r, r * 0.4);
  ctx.quadraticCurveTo(r * 0.7, r * 0.8, r * 0.5, r * 0.55);
  ctx.quadraticCurveTo(r * 0.2, r * 1.1 + sw * r, -r * 0.2, r * 0.6);
  ctx.quadraticCurveTo(-r * 0.6, r * 1.05, -r, r * 0.4);
  ctx.closePath();
  ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = OL; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#2b2338'; ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.1, r * 0.16, 0, TAU); ctx.arc(r * 0.3, -r * 0.1, r * 0.16, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(-r * 0.1, -r * 0.5, r * 0.2, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawWorldEffect(ctx, cx, cy, effId, t) {
  if (!effId) return;
  ctx.save();
  const feetY = cy + 14, headY = cy - 16;
  if (effId === 'rainbow_pillar') {
    ctx.save(); ctx.globalAlpha = 0.32;
    const cols = ['#ff8fa3', '#ffd166', '#8be17a', '#6fc3ff', '#c58bff'];
    cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(cx - 15 + i * 6, feetY - 78, 6, 78 + Math.sin(t * 3 + i) * 3); });
    ctx.restore();
    for (let i = 0; i < 4; i++) { const ph = (t * 0.6 + i * 0.25) % 1; ctx.globalAlpha = (1 - ph) * 0.9; ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(cx - 12 + i * 8, feetY - ph * 74, 2.2, 0, TAU); ctx.fill(); }
  } else if (effId === 'magic_circle') {
    ctx.save(); ctx.translate(cx, feetY); ctx.scale(1, 0.42); ctx.rotate(t * 0.8);
    ctx.globalAlpha = 0.85; ctx.strokeStyle = '#8fb8ff'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, 0, 28, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#ffe58a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.stroke();
    ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * TAU * 2 / 5; ctx.lineTo(Math.cos(a) * 22, Math.sin(a) * 22); } ctx.closePath(); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 3; i++) { const a = t * 1.4 + i * 2.1; ctx.globalAlpha = 0.9; ctx.fillStyle = i % 2 ? '#ffe58a' : '#b79cff'; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 24, feetY - 22 - Math.sin(t * 2 + i) * 8, 2.4, 0, TAU); ctx.fill(); }
  } else if (effId === 'spirit_aura') {
    for (let i = 0; i < 3; i++) {
      const a = t * 1.5 + i * TAU / 3;
      const wx = cx + Math.cos(a) * 27, wy = cy - 8 + Math.sin(a) * 10 - Math.abs(Math.sin(t * 2.2 + i)) * 6;
      ctx.globalAlpha = 0.35; ctx.fillStyle = i % 2 ? '#b79cff' : '#7fe8d4'; ctx.beginPath(); ctx.arc(wx, wy, 11, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      drawWisp(ctx, wx, wy, 7, i % 2 ? '#c9b6ff' : '#9ff0e0', t, i);
    }
  } else if (effId === 'blue_wave') {
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.8 + i / 3) % 1;
      ctx.globalAlpha = (1 - ph) * 0.8; ctx.strokeStyle = '#6fc3ff'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.ellipse(cx, feetY, 10 + ph * 22, (10 + ph * 22) * 0.4, 0, 0, TAU); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) { const ph = (t * 1.1 + i * 0.33) % 1; ctx.globalAlpha = (1 - ph) * 0.9; ctx.fillStyle = '#c9ecff'; ctx.beginPath(); ctx.arc(cx - 14 + i * 14, feetY - 12 - ph * 26, 2.2, 0, TAU); ctx.fill(); }
  } else if (effId === 'flame_ring' || effId === 'arena_flame') {
    const col1 = effId === 'arena_flame' ? '#ffd166' : '#ff8a4c', col2 = effId === 'arena_flame' ? '#fff1b8' : '#ffd166';
    ctx.globalAlpha = 0.85; ctx.strokeStyle = col1; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(cx, feetY, 22, 8, 0, 0, TAU); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const a = t * 4 + i * TAU / 5; const fx = cx + Math.cos(a) * 20, fy = feetY + Math.sin(a) * 7;
      const fh = 6 + Math.abs(Math.sin(t * 9 + i)) * 6;
      cTri(ctx, [[fx - 4, fy], [fx + Math.sin(t * 7 + i) * 2, fy - fh - 4], [fx + 4, fy]], i % 2 ? col1 : col2, { outline: false });
    }
    for (let i = 0; i < 3; i++) { const ph = (t * 1.3 + i * 0.33) % 1; ctx.globalAlpha = (1 - ph) * 0.9; ctx.fillStyle = col2; ctx.beginPath(); ctx.arc(cx - 10 + i * 10 + Math.sin(t * 6 + i) * 3, feetY - 10 - ph * 34, 2.4, 0, TAU); ctx.fill(); }
  } else if (effId === 'lightning_spark') {
    for (let i = 0; i < 4; i++) {
      const fl = Math.sin(t * 16 + i * 2.4) > 0.2;
      if (!fl) continue;
      const a = i * 1.7 + Math.floor(t * 2) * 0.5; const sx = cx + Math.cos(a) * (20 + i * 3), sy = cy - 12 + Math.sin(a) * 20;
      ctx.globalAlpha = 0.95; ctx.fillStyle = '#fff27a'; ctx.strokeStyle = OL; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(sx, sy - 8); ctx.lineTo(sx + 4, sy - 1); ctx.lineTo(sx, sy - 1); ctx.lineTo(sx + 4, sy + 7); ctx.lineTo(sx - 4, sy - 1); ctx.lineTo(sx, sy - 1); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  } else if (effId === 'golden_star' || effId === 'card_swirl' || effId === 'sakura_blade') {
    const cols = EFFECT_BY_ID[effId].colors;
    for (let i = 0; i < 6; i++) {
      const a = t * 1.2 + i * TAU / 6; const rad = 24 + Math.sin(t * 2 + i) * 4;
      const sx = cx + Math.cos(a) * rad, sy = cy - 6 + Math.sin(a) * 12;
      if (effId === 'card_swirl') {
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(t * 3 + i);
        ctx.fillStyle = cols[i % cols.length]; ctx.strokeStyle = OL; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.roundRect(-5, -7, 10, 14, 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, TAU); ctx.fill(); ctx.restore();
      } else if (effId === 'sakura_blade') {
        if (i < 3) { ctx.globalAlpha = 0.85; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy - 2, 20 + i * 4, t * 3 + i * 2, t * 3 + i * 2 + 1.1); ctx.stroke(); }
        ctx.globalAlpha = 0.95; ctx.fillStyle = cols[i % 2]; ctx.beginPath(); ctx.ellipse(sx, sy, 4, 2.4, a, 0, TAU); ctx.fill();
      } else {
        ctx.globalAlpha = 0.55 + Math.sin(t * 5 + i) * 0.4; ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath(); for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4; const rr = k % 2 ? 2 : 5; ctx.lineTo(sx + Math.cos(an) * rr, sy + Math.sin(an) * rr); } ctx.closePath(); ctx.fill();
      }
    }
  } else if (effId === 'sakura_petal' || effId === 'feather_arrow') {
    const cols = EFFECT_BY_ID[effId].colors;
    for (let i = 0; i < 6; i++) {
      const ph = (t * 0.45 + i / 6) % 1;
      const sx = cx + Math.sin(ph * 6 + i * 1.7) * 24 + (i - 2.5) * 3, sy = cy - 40 + ph * 74;
      ctx.globalAlpha = (1 - Math.abs(ph - 0.5) * 1.4) * 0.95; ctx.fillStyle = cols[i % cols.length];
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(ph * 5 + i);
      if (effId === 'sakura_petal') { ctx.beginPath(); ctx.ellipse(0, 0, 5, 3, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = 'rgba(43,35,56,0.5)'; ctx.lineWidth = 1.2; ctx.stroke(); }
      else { ctx.beginPath(); ctx.moveTo(-7, 0); ctx.quadraticCurveTo(0, -4, 7, 0); ctx.quadraticCurveTo(0, 4, -7, 0); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.stroke(); }
      ctx.restore();
    }
  } else if (effId === 'blade_wind') {
    for (let i = 0; i < 2; i++) {
      const a0 = t * 4 + i * Math.PI; ctx.globalAlpha = 0.85; ctx.strokeStyle = i ? '#fff' : '#c9deff'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy - 4, 26 - i * 5, a0, a0 + 1.2); ctx.stroke();
    }
    ctx.globalAlpha = 0.8; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + Math.cos(t * 3) * 26, cy - 4 + Math.sin(t * 3) * 12, 2.2, 0, TAU); ctx.fill();
  } else if (effId === 'shadow_mist') {
    for (let i = 0; i < 4; i++) {
      const ph = (t * 0.7 + i * 0.25) % 1;
      ctx.globalAlpha = (1 - ph) * 0.55; ctx.fillStyle = i % 2 ? '#7a5fd0' : '#2f2a55';
      ctx.beginPath(); ctx.arc(cx - 18 + i * 12 + Math.sin(t * 3 + i) * 4, feetY - 4 - ph * 34, 7 + ph * 6, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

/* ───────────── 21. 배틀 이펙트 파티클 + 배틀 렌더 ───────────── */
const fx = { parts: [], floaters: [] };
function spawnParts(x, y, colors, n, kind, power) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = (0.4 + Math.random() * 0.9) * (power || 1) * 160;
    fx.parts.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life: 0, max: 0.45 + Math.random() * 0.35,
      color: colors[Math.floor(Math.random() * colors.length)], size: 3 + Math.random() * 4.5, kind: kind || 'star',
      rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8, grav: kind === 'petal' || kind === 'feather' ? 60 : kind === 'heart' ? -90 : 220,
    });
  }
  if (fx.parts.length > 220) fx.parts.splice(0, fx.parts.length - 220);
}
function spawnFloater(x, y, text, color, dur) {
  fx.floaters.push({ x, y, text, color: color || '#fff', t: 0, dur: dur || 0.95 });
}
function spawnRing(x, y, color, max) {
  fx.parts.push({ x, y, vx: 0, vy: 0, life: 0, max: max || 0.32, color: color || '#fff', size: 1, kind: 'ring', rot: 0, vr: 0, grav: 0 });
  if (fx.parts.length > 260) fx.parts.splice(0, fx.parts.length - 260);
}
function spawnSkillFx(shape, x, y, color, soft, power) {
  fx.parts.push({ kind: 'skillfx', shape: shape || 'burst', x, y, vx: 0, vy: 0, life: 0, max: 0.55 + 0.12 * (power || 1), color: color || '#ffe58a', soft: soft || '#fff6b0', size: (power || 1), rot: Math.random() * TAU, vr: 0, grav: 0 });
  if (fx.parts.length > 300) fx.parts.splice(0, fx.parts.length - 300);
}
function spawnLootBurst(x, y, drops, target) {
  // drops: [{label, color, kind}] — 자석처럼 target으로 빨려 들어가는 드롭 이펙트
  const tx = target ? target.x : (view.w * 0.29), ty = target ? target.y : (view.h * 0.62);
  (drops || []).forEach((d, i) => {
    const a = -Math.PI / 2 + (i - (drops.length - 1) / 2) * 0.55 + (Math.random() - 0.5) * 0.3;
    const sp = 90 + Math.random() * 70;
    fx.parts.push({
      kind: 'loot', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 4,
      delay: 0.28 + i * 0.09, homeX: tx, homeY: ty, label: d.label, color: d.color || '#ffd166', dkind: d.kind || 'star',
      size: 7, rot: 0, vr: 0, grav: 0,
    });
  });
  if (fx.parts.length > 260) fx.parts.splice(0, fx.parts.length - 260);
}
function updateFx(dt) {
  for (let i = fx.parts.length - 1; i >= 0; i--) {
    const p = fx.parts[i]; p.life += dt;
    if (p.kind === 'loot') {
      if (p.life < p.delay) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 180 * dt; p.vx *= (1 - 2.2 * dt);
      } else {
        const dx = p.homeX - p.x, dy = p.homeY - p.y, d = Math.hypot(dx, dy) || 1;
        const sp = Math.min(d, (200 + (p.life - p.delay) * 1100)) * dt;
        p.x += dx / d * sp; p.y += dy / d * sp;
        if (d < 24) {
          spawnFloater(p.homeX, p.homeY - 34 - Math.random() * 12, p.label, p.color, 1.0);
          fx.parts.splice(i, 1); continue;
        }
      }
      if (p.life > 3.2) fx.parts.splice(i, 1);
      continue;
    }
    if (p.life >= p.max) { fx.parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.vx *= (1 - 1.6 * dt); p.rot += p.vr * dt;
  }
  for (let i = fx.floaters.length - 1; i >= 0; i--) {
    const f = fx.floaters[i]; f.t += dt; f.y -= 34 * dt;
    if (f.t >= f.dur) fx.floaters.splice(i, 1);
  }
}
function drawFx(ctx, t) {
  for (const p of fx.parts) {
    if (p.kind === 'loot') {
      const pop = p.life < p.delay ? 1 : 0.8;
      ctx.save(); ctx.translate(p.x, p.y);
      ctx.globalAlpha = 0.35; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, p.size * 1.9 * pop, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = p.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, p.size * pop, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(-p.size * 0.3 * pop, -p.size * 0.3 * pop, p.size * 0.28, 0, TAU); ctx.fill();
      ctx.restore(); continue;
    }
    if (p.kind === 'ring') {
      const rr = 8 + (p.life / p.max) * 40;
      ctx.save(); ctx.globalAlpha = clamp(1 - p.life / p.max, 0, 1) * 0.9; ctx.strokeStyle = p.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, TAU); ctx.stroke(); ctx.restore(); continue;
    }
    if (p.kind === 'skillfx') {
      // v2.0: 속성×직업 스킬 3D 이펙트 — 빛 기둥 / 번개 / 파도 / 치유·회복 링 / 별빛 폭발 / 참격
      const k = clamp(p.life / p.max, 0, 1), a = 1 - k, sz = p.size || 1;
      ctx.save();
      if (p.shape === 'beam' || p.shape === 'star') {
        const w = (22 + 16 * sz) * (1 - k * 0.55), h = (120 + 46 * sz) * (0.55 + 0.45 * Math.min(1, k * 3));
        const g = ctx.createLinearGradient(0, p.y - h, 0, p.y + 6);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.35, p.color); g.addColorStop(0.8, p.soft || '#fff6b0'); g.addColorStop(1, 'rgba(255,255,255,0.9)');
        ctx.globalAlpha = a * 0.78;
        ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y - h, w, h + 6, w / 2); ctx.fill();
        ctx.globalAlpha = a * 0.95; ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.roundRect(p.x - w * 0.2, p.y - h * 0.92, w * 0.4, h * 0.95, w * 0.2); ctx.fill();
        ctx.globalAlpha = a * 0.7; ctx.strokeStyle = p.soft || '#fff6b0'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 4, w * (0.9 + k * 1.4), w * 0.36 * (0.9 + k * 1.2), 0, 0, TAU); ctx.stroke();
        if (p.shape === 'star') {
          ctx.globalAlpha = a; ctx.fillStyle = '#fff6b0';
          ctx.translate(p.x, p.y - h * 0.55); ctx.rotate(p.rot + k * 2.4);
          ctx.beginPath(); for (let q = 0; q < 8; q++) { const an = q * Math.PI / 4; const rr = (q % 2 ? 0.42 : 1) * 20 * sz; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.closePath(); ctx.fill();
        }
      } else if (p.shape === 'bolt') {
        ctx.globalAlpha = a; ctx.strokeStyle = p.soft || '#fff6b0'; ctx.lineWidth = 5 * sz; ctx.shadowColor = p.color; ctx.shadowBlur = 14;
        ctx.beginPath(); let yy = p.y - 130, xx = p.x + (Math.sin(p.rot) * 14);
        ctx.moveTo(xx, yy);
        for (let q = 1; q <= 5; q++) { yy = p.y - 130 + q * 26; xx = p.x + Math.sin(p.rot + q * 2.4) * 16 * (1 - q / 7); ctx.lineTo(xx, yy); }
        ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 * sz; ctx.stroke();
      } else if (p.shape === 'wave') {
        ctx.globalAlpha = a * 0.9; ctx.strokeStyle = p.color; ctx.lineWidth = 4 * sz;
        for (let q = 0; q < 3; q++) { ctx.beginPath(); ctx.ellipse(p.x, p.y + 4, 16 + (k * 52 + q * 12) * sz, 7 + (k * 24 + q * 6) * sz, 0, 0, TAU); ctx.stroke(); }
        ctx.globalAlpha = a * 0.5; ctx.fillStyle = p.soft || '#bfe4ff';
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 14 + k * 40 * sz, 6 + k * 16 * sz, 0, 0, TAU); ctx.fill();
        for (let q = 0; q < 4; q++) { const an = p.rot + q * 1.57; ctx.globalAlpha = a * 0.9; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p.x + Math.cos(an) * 26 * k * sz, p.y - 12 - Math.sin(k * Math.PI) * 34 + Math.sin(an) * 8, 3.4 * sz, 0, TAU); ctx.fill(); }
      } else if (p.shape === 'ring') {
        ctx.globalAlpha = a * 0.9; ctx.strokeStyle = p.color; ctx.lineWidth = 4 * sz;
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 4, 14 + k * 56 * sz, 6 + k * 24 * sz, 0, 0, TAU); ctx.stroke();
        ctx.strokeStyle = p.soft || '#fff6b0'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 4, 8 + k * 38 * sz, 4 + k * 16 * sz, 0, 0, TAU); ctx.stroke();
        for (let q = 0; q < 5; q++) { const an = q * 1.256 + p.rot; ctx.globalAlpha = a; ctx.fillStyle = q % 2 ? p.color : (p.soft || '#fff6b0'); ctx.fillRect(p.x + Math.cos(an) * 30 * k * sz - 2, p.y - 16 - k * 46 + Math.sin(an) * 10 - 2, 4, 9); }
      } else { // burst — 별빛/참격 폭발
        ctx.translate(p.x, p.y - 6); ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        const R = (14 + k * 34) * sz;
        ctx.beginPath(); for (let q = 0; q < 12; q++) { const an = q * Math.PI / 6 + p.rot; const rr = (q % 2 ? 0.45 : 1) * R; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr * 0.8); } ctx.closePath(); ctx.fill();
        ctx.globalAlpha = a * 0.85; ctx.fillStyle = p.soft || '#fff6b0';
        ctx.beginPath(); for (let q = 0; q < 8; q++) { const an = q * Math.PI / 4 - p.rot; const rr = (q % 2 ? 0.4 : 0.72) * R; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr * 0.8); } ctx.closePath(); ctx.fill();
      }
      ctx.restore(); continue;
    }
    const a = clamp(1 - p.life / p.max, 0, 1);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.kind === 'petal' || p.kind === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, p.size * 1.3, p.size * 0.7, 0, 0, TAU); ctx.fill(); }
    else if (p.kind === 'heart') {   // v2.2.0: 호감도 하트 파티클
      const hr = p.size * 1.15;
      ctx.beginPath(); ctx.moveTo(0, hr * 0.9);
      ctx.bezierCurveTo(-hr * 1.4, hr * 0.1, -hr * 1.1, -hr * 1.0, 0, -hr * 0.35);
      ctx.bezierCurveTo(hr * 1.1, -hr * 1.0, hr * 1.4, hr * 0.1, 0, hr * 0.9);
      ctx.closePath(); ctx.fill();
    }
    else if (p.kind === 'ember') { ctx.beginPath(); ctx.arc(0, 0, p.size * 0.8, 0, TAU); ctx.fill(); }
    else if (p.kind === 'spark') { ctx.fillRect(-p.size * 0.9, -1.5, p.size * 1.8, 3); ctx.fillRect(-1.5, -p.size * 0.9, 3, p.size * 1.8); }
    else if (p.kind === 'card') { ctx.strokeStyle = '#2b2338'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.roundRect(-p.size, -p.size * 1.4, p.size * 2, p.size * 2.8, 2); ctx.fill(); ctx.stroke(); }
    else if (p.kind === 'slash') { ctx.fillRect(-p.size * 2, -1.2, p.size * 4, 2.4); }
    else { ctx.beginPath(); for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4; const rr = k % 2 ? p.size * 0.42 : p.size; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  for (const f of fx.floaters) {
    const a = clamp(1 - f.t / f.dur, 0, 1), pop = 1 + Math.max(0, 0.4 - f.t) * 1.2;
    ctx.save(); ctx.globalAlpha = a; ctx.font = 'bold ' + Math.round(22 * pop) + 'px Jua, Pretendard'; ctx.textAlign = 'center';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(43,35,56,0.85)'; ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); ctx.restore();
  }
}
function drawBattleBg(ctx, w, h, kind, t) {
  if (kind === 'meadow' || kind === 'arena' || kind === 'town') {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#bfe9ff'); g.addColorStop(0.55, '#e7f8e3'); g.addColorStop(1, '#a9e29e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 구름
    [[w * 0.2, h * 0.12, 1], [w * 0.8, h * 0.18, 0.8]].forEach((c, i) => {
      const ox = Math.sin(t * 0.3 + i) * 8; ctx.save(); ctx.globalAlpha = 0.9;
      cEll(ctx, c[0] + ox, c[1], 26 * c[2], 13 * c[2], '#fff', { lw: 2.4 }); cEll(ctx, c[0] - 18 * c[2] + ox, c[1] + 4 * c[2], 17 * c[2], 10 * c[2], '#fff', { lw: 2.4 }); cEll(ctx, c[0] + 18 * c[2] + ox, c[1] + 5 * c[2], 16 * c[2], 9 * c[2], '#fff', { lw: 2.4 }); ctx.restore();
    });
    ctx.fillStyle = '#8fd98a'; ctx.beginPath(); ctx.ellipse(w * 0.15, h * 0.62, w * 0.45, h * 0.16, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#9fe296'; ctx.beginPath(); ctx.ellipse(w * 0.9, h * 0.72, w * 0.5, h * 0.18, 0, 0, TAU); ctx.fill();
  } else if (kind === 'cave' || kind === 'abyss') {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, kind === 'abyss' ? '#171233' : '#1f1b36'); g.addColorStop(1, kind === 'abyss' ? '#2c2152' : '#3a3560');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 수정
    for (let i = 0; i < 5; i++) {
      const cx0 = w * (0.08 + i * 0.22), hh = 30 + (i % 3) * 16;
      ctx.save(); ctx.globalAlpha = 0.7 + Math.sin(t * 2 + i) * 0.2;
      cTri(ctx, [[cx0 - 12, h * 0.52], [cx0, h * 0.52 - hh], [cx0 + 12, h * 0.52]], i % 2 ? '#7be8ff' : '#b79cff', { lw: 2.2 }); ctx.restore();
    }
    // 횃불
    [0.1, 0.9].forEach((fx0, i) => {
      const gy = h * 0.24; const fl = Math.sin(t * 10 + i * 2) * 2;
      ctx.save(); ctx.globalAlpha = 0.28; ctx.fillStyle = '#ffb13b'; ctx.beginPath(); ctx.arc(w * fx0, gy, 34 + fl * 3, 0, TAU); ctx.fill(); ctx.restore();
      cLine(ctx, w * fx0, gy + 8, w * fx0, gy + 26, '#6a503f', 4);
      cEll(ctx, w * fx0, gy, 6, 9 + fl, '#ffb13b', { lw: 2.2 }); cEll(ctx, w * fx0, gy + 2, 3, 5, '#fff1b8', { outline: false, shade: false });
    });
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#101b3d'); g.addColorStop(0.55, '#2a3a7a'); g.addColorStop(1, '#1c2b5e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { const sx = (i * 97.3) % w, sy = (i * 53.7) % (h * 0.55); ctx.globalAlpha = 0.4 + Math.sin(t * 3 + i) * 0.35; ctx.fillStyle = '#fff6b0'; ctx.beginPath(); ctx.arc(sx, sy, 1.3 + (i % 3) * 0.4, 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.fillStyle = '#30479a'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.6, w * 0.6, h * 0.14, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(160,190,255,0.25)'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.58, w * 0.45, h * 0.07, 0, 0, TAU); ctx.fill();
  }
}
function renderBattle(ctx, w, h, t, dt) {
  const B = battle; if (!B) return;
  const A = B.anim;
  ctx.save();
  if (A.shake > 0) ctx.translate((Math.random() - 0.5) * A.shake * 14, (Math.random() - 0.5) * A.shake * 10);
  drawBattleBg(ctx, w, h, B.bgKind, t);
  const eX = w * 0.68, eY = h * 0.34, pX = w * 0.29, pY = h * 0.65;
  const eSize = B.enemyBoss ? 132 : 108, pSize = 112;
  // 발판
  ctx.save(); ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.ellipse(eX, eY + eSize * 0.42, eSize * 0.42, eSize * 0.12, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(pX, pY + pSize * 0.44, pSize * 0.44, pSize * 0.13, 0, 0, TAU); ctx.fill(); ctx.restore();
  // 적 스프라이트
  const foe = B.enemy;
  if (foe && !A.absorb) {
    const eProg = A.eLunge > 0 ? 1 - A.eLunge / (A.eLungeDur || 0.28) : 0;
    const eOff = A.eLunge > 0 ? Math.sin(eProg * Math.PI) * -42 : 0;
    const skip = A.eHurt > 0 && (Math.floor(A.eHurt * 26) % 2 === 1);
    if (!skip) {
      const bob = Math.sin(t * 2 + 1) * 3;
      drawCritter(ctx, foe.species, eX + eOff, eY + bob, eSize, { t, hurt: false, yaw: -1.05, lunge: A.eLunge > 0 ? (1 - A.eLunge / (A.eLungeDur || 0.28)) : 0, sizeScale: 1 });
      if (A.eHurt > 0) { ctx.save(); ctx.globalAlpha = 0.5 * (A.eHurt / 0.35); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(eX + eOff, eY, eSize * 0.42, 0, TAU); ctx.fill(); ctx.restore(); }
    }
  }
  // 내 스프라이트
  const me = activeC();
  if (me) {
    const pProg = A.pLunge > 0 ? 1 - A.pLunge / (A.pLungeDur || 0.28) : 0;
    const pOff = A.pLunge > 0 ? Math.sin(pProg * Math.PI) * 42 : 0;
    const skip = A.pHurt > 0 && (Math.floor(A.pHurt * 26) % 2 === 1);
    if (!skip) {
      const bob = Math.sin(t * 2) * 3;
      const px2 = pX + pOff;
      if (equipEffect() === 'magic_circle' || equipEffect() === 'rainbow_pillar') drawWorldEffectSmall(ctx, px2, pY, equipEffect(), t);
      drawCritter(ctx, me.species, px2, pY + bob, pSize, { t, critter: me, yaw: 1.05, hurt: A.pHurt > 0, lunge: A.pLunge > 0 ? (1 - A.pLunge / (A.pLungeDur || 0.28)) : 0, flash: false, scale: 1 });
      // 진화/변신 오라 (플라티3 왕관은 drawCritter 내장)
      if (A.pHurt > 0) { ctx.save(); ctx.globalAlpha = 0.45 * (A.pHurt / 0.35); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px2, pY, pSize * 0.42, 0, TAU); ctx.fill(); ctx.restore(); }
    }
  }
  // 우정 구슬 애니메이션
  if (A.ball) {
    const b = A.ball, it = ITEMS[b.key] || ITEMS.ballNormal;
    if (b.phase === 'fly') {
      const p = clamp(b.t / 0.5, 0, 1);
      const bx = lerp(pX, eX, p), by = lerp(pY - 20, eY, p) - Math.sin(p * Math.PI) * 62;
      drawBall(ctx, bx, by, 12, it, p * 8);
    } else {
      const shake = b.shake > 0 ? Math.sin(b.shake * 26) * 7 : 0;
      drawBall(ctx, eX + shake, eY + 6, 13, it, 0);
      ctx.save(); ctx.globalAlpha = 0.5; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(eX, eY + 16, 22, 7, 0, 0, TAU); ctx.stroke(); ctx.restore();
    }
  }
  // 배틀 입장 특수효과
  if (B.entryFx && B.entryT < 1) {
    const p = B.entryT;
    ctx.save(); ctx.globalAlpha = (1 - p) * 0.9;
    const cols = EFFECT_BY_ID[B.entryFx] ? EFFECT_BY_ID[B.entryFx].colors : ['#fff'];
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + p * 3, rad = 30 + p * 90;
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath(); ctx.arc(pX + Math.cos(a) * rad, pY - 10 + Math.sin(a) * rad * 0.6, 4.5 * (1 - p) + 1.5, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = cols[0]; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(pX, pY - 10, 20 + p * 80, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  updateAndDrawFx(ctx, t);
  ctx.restore();
}
function drawWorldEffectSmall(ctx, cx, cy, effId, t) {
  const feetY = cy + 34;
  if (effId === 'magic_circle') {
    ctx.save(); ctx.translate(cx, feetY); ctx.scale(1, 0.4); ctx.rotate(t * 0.8); ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#8fb8ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 46, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#ffe58a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(0, 0, 36, 0, TAU); ctx.stroke(); ctx.restore();
  } else if (effId === 'rainbow_pillar') {
    ctx.save(); ctx.globalAlpha = 0.25; ['#ff8fa3', '#ffd166', '#8be17a', '#6fc3ff', '#c58bff'].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(cx - 26 + i * 10, cy - 64, 10, 110); }); ctx.restore();
  }
}
function drawBall(ctx, x, y, r, it, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
  cEll(ctx, 0, 0, r, r, it.color, { lw: 2.6 });
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r - 1.5, 0, TAU); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(-r, -2, r * 2, 4); ctx.restore();
  cEll(ctx, 0, 0, r * 0.36, r * 0.36, '#fff', { lw: 2 });
  cEll(ctx, -r * 0.4, -r * 0.45, r * 0.22, r * 0.16, 'rgba(255,255,255,0.8)', { outline: false, shade: false });
  ctx.restore();
}
function updateAndDrawFx(ctx, t) {
  drawFx(ctx, t);
}

/* ───────────── 22. 월드 런타임 · 이동 · 상호작용 ───────────── */
const DIRV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const YAW_OF = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 };
function dirYaw(dir) { return YAW_OF[dir] !== undefined ? YAW_OF[dir] : 0; }
function lerpAngle(a, b, k) { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * k; }
function stepYaw(ent, target, dt, rate) { if (!ent) return; if (ent.yaw === undefined) ent.yaw = target; ent.yaw = lerpAngle(ent.yaw, target, Math.min(1, (rate || 12) * dt)); }
let curMap = null;
let worldT = 0;
const keys = { up: false, down: false, left: false, right: false };
const dpadHeld = { up: false, down: false, left: false, right: false };
// v1.1.1: 화면 터치 드래그 가상 조이스틱 (D-pad DOM 삭제 · 짧은 탭은 기존 탭 이동/상호작용 유지)
const joy = { active: false, id: null, cx: 0, cy: 0, dx: 0, dy: 0, moved: false, px: 0, py: 0 };
const JOY_DEAD = 10;     // 이 거리(px) 이상 드래그해야 조이스틱으로 이동 (미만은 탭)
const JOY_RADIUS = 42;   // 노브 최대 이동 반경
function joyDir() {
  if (!joy.active || !joy.moved) return null;
  const dx = joy.dx, dy = joy.dy;
  if (Math.hypot(dx, dy) < JOY_DEAD) return null;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}
function showJoy() {
  const el = $('joy'), st = $('stage'); if (!el || !st) return;
  const r = st.getBoundingClientRect();
  el.hidden = false; el.style.left = (joy.cx - r.left) + 'px'; el.style.top = (joy.cy - r.top) + 'px';
  updateJoyKnob();
}
function updateJoyKnob() {
  const k = $('joyKnob'); if (!k) return;
  const len = Math.hypot(joy.dx, joy.dy), k2 = len > JOY_RADIUS ? JOY_RADIUS / len : 1;
  k.style.transform = `translate(${(joy.dx * k2).toFixed(1)}px, ${(joy.dy * k2).toFixed(1)}px)`;
}
function hideJoy() { const el = $('joy'); if (el) el.hidden = true; const k = $('joyKnob'); if (k) k.style.transform = 'translate(0px, 0px)'; }
function joyReset() { joy.active = false; joy.id = null; joy.dx = 0; joy.dy = 0; joy.moved = false; hideJoy(); }
function joyStart(e) {
  if (joy.active) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  joy.active = true; joy.id = e.pointerId; joy.cx = e.clientX; joy.cy = e.clientY; joy.px = e.clientX; joy.py = e.clientY;
  joy.dx = 0; joy.dy = 0; joy.moved = false;
}
function joyMove(e) {
  if (!joy.active || e.pointerId !== joy.id) return;
  joy.dx = e.clientX - joy.cx; joy.dy = e.clientY - joy.cy; joy.px = e.clientX; joy.py = e.clientY;
  if (!joy.moved && Math.hypot(joy.dx, joy.dy) >= JOY_DEAD) { joy.moved = true; showJoy(); }
  if (joy.moved) updateJoyKnob();
}
function joyEnd(e) {
  if (!joy.active || (e && e.pointerId !== joy.id)) return;
  const wasMoved = joy.moved, tx = e ? e.clientX : joy.px, ty = e ? e.clientY : joy.py;
  const isUp = !e || e.type === 'pointerup';
  joyReset();
  if (!wasMoved && isUp && game.state === 'world') requestTapMove(tx, ty);   // 짧은 탭 = 기존 탭 이동/상호작용
}

function mapKeyOf(zone, abyssFloor) { return zone === 'abyss' ? 'abyss' + abyssFloor : zone; }
function equipCostume() { return game.equip && game.equip.costume && game.owned.costume[game.equip.costume] ? game.equip.costume : null; }
function equipEffect() { return game.equip && game.equip.effect && game.owned.effect[game.equip.effect] ? game.equip.effect : null; }

function buildAbyssDef(floor) {
  const baseId = ['cave1', 'cave2', 'cave3'][(floor - 1) % 3];
  const base = MAPS[baseId];
  const def = { id: 'abyss', kind: base.kind, w: base.w, h: base.h, rows: base.rows.slice(), objects: [] };
  const downObj = base.objects.find(o => o.type === 'stairs' && o.id.endsWith('down'));
  const upObj = base.objects.find(o => o.type === 'stairs' && o.id.endsWith('up')) || { x: 19, y: 4 };
  def.objects.push({
    type: 'stairs', id: 'abyssBack', x: downObj.x, y: downObj.y, to: floor <= 1 ? 'ruins' : 'abyss', toFloor: floor <= 1 ? 0 : floor - 1,
    tx: -1, ty: -1, dir: 'down', label: floor <= 1 ? '유적으로 돌아가기' : '이전 층으로',
  });
  def.objects.push({
    type: 'stairs', id: 'abyssNext', x: upObj.x, y: upObj.y, to: 'abyss', toFloor: floor + 1,
    tx: -1, ty: -1, dir: 'down', label: '더 깊은 층으로', bossGate: (floor % 5 === 0) ? ('abyssBoss' + floor) : null,
  });
  base.objects.filter(o => o.type === 'plate' || o.type === 'gate').forEach(o => def.objects.push(Object.assign({}, o)));
  const chestPos = baseId === 'cave1' ? [13, 5] : baseId === 'cave2' ? [5, 12] : [19, 12];
  const loot = [['gold', 150 + floor * 45], ['berry', 1]];
  if (floor % 3 === 0) loot.push(['ballBright', 1]);
  if (floor % 5 === 0) loot.push(['ballRainbow', 1]);
  def.objects.push({ type: 'chest', id: 'abyssChest', x: chestPos[0], y: chestPos[1], loot });
  if (floor % 5 === 0) {
    const spot = baseId === 'cave1' ? [16, 5] : baseId === 'cave2' ? [13, 4] : [15, 8];
    def.objects.push({
      type: 'shrine', id: 'abyssBoss', x: spot[0], y: spot[1], boss: (floor % 10 === 5) ? 'moleKing' : 'capySage',
      level: 15 + floor * 2, seal: null, flag: 'abyssBoss' + floor, name: '심층 제단', sub: '심층 수호자', abyss: true,
    });
  }
  return def;
}
function isGateOpen(o, key) { return !!game.flags['gate:' + key + ':' + o.group]; }
function objSolid(o, key) {
  switch (o.type) {
    case 'npc': case 'sign': case 'chest': case 'shrub': case 'heal': case 'shrine': case 'portal':
    case 'spring': case 'shop': case 'arena': case 'mixlab': return true;
    case 'crack': return !game.flags['broken:' + key + ':' + o.id];
    case 'gate': return !isGateOpen(o, key);
    case 'barrier': return !game.seals[o.requiresSeal];
    default: return false;
  }
}
function rebuildSolid(rt) {
  const s = new Uint8Array(rt.w * rt.h);
  for (let y = 0; y < rt.h; y++) for (let x = 0; x < rt.w; x++) if (BLOCK_TILES[rt.tiles[y][x]]) s[y * rt.w + x] = 1;
  for (const o of rt.objects) {
    if (!objSolid(o, rt.key)) continue;
    const w = o.w || 1, h = o.h || 1;
    for (let yy = o.y; yy < o.y + h; yy++) for (let xx = o.x; xx < o.x + w; xx++) {
      if (xx >= 0 && yy >= 0 && xx < rt.w && yy < rt.h) s[yy * rt.w + xx] = 1;
    }
  }
  rt.solid = s;
}
function loadMap() {
  let def;
  if (game.zone === 'abyss') def = buildAbyssDef(game.abyssFloor || 1); else def = MAPS[game.zone];
  const rt = {
    def, key: mapKeyOf(game.zone, game.abyssFloor || 0), zone: game.zone, abyssFloor: game.abyssFloor || 0,
    kind: def.kind, w: def.w, h: def.h, tiles: def.rows.map(r => r.split('')),
    objects: def.objects.map(o => Object.assign({}, o)), pxW: def.w * TILE, pxH: def.h * TILE,
  };
  prerenderMap(rt);
  rebuildSolid(rt);
  curMap = rt;
  return rt;
}
function zoneMeta(zone, floor) {
  if (zone === 'abyss') return { id: 'abyss', name: '무한 심층 ' + floor + '층', icon: '🌀', sub: '끝없이 깊어지는 심연 던전', kind: 'abyss', music: 'abyss' };
  return ZONES[zone] || ZONES.town;
}
function placePlayerInZone(zone, tx, ty, dir) {
  game.zone = zone;
  if (zone !== 'abyss') game.abyssFloor = 0;
  const rt = loadMap();
  const p = {
    x: tx, y: ty, px: tx * TILE + TILE / 2, py: ty * TILE + TILE / 2, dir: dir || 'down',
    moving: false, t: 0, fx: 0, fy: 0, toPx: 0, toPy: 0, nx: tx, ny: ty, walkT: 0, x0: tx, y0: ty,
    yaw: dirYaw(dir || 'down'),
  };
  game.player = p;
  resetFieldForMap(p, dir || 'down');
  game.pathQueue.length = 0;
  game.encCount = 0;
  // 카메라 즉시 스냅
  cam.x = clamp(p.px - view.w / 2, 0, Math.max(0, rt.pxW - view.w));
  cam.y = clamp(p.py - view.h / 2, 0, Math.max(0, rt.pxH - view.h));
  return rt;
}
function waterForm() { return !!game.transform && game.party[0] && SPECIES[game.party[0].species].type === 'water'; }
function canWalk(tx, ty) {
  const rt = curMap; if (!rt) return false;
  if (tx < 0 || ty < 0 || tx >= rt.w || ty >= rt.h) return false;
  const ch = rt.tiles[ty][tx];
  if (ch === 'm') return waterForm();
  return !rt.solid[ty * rt.w + tx];
}
function dirFromInput() {
  if (keys.left || dpadHeld.left) return 'left';
  if (keys.right || dpadHeld.right) return 'right';
  if (keys.up || dpadHeld.up) return 'up';
  if (keys.down || dpadHeld.down) return 'down';
  return null;
}
function tryStartMove(dir) {
  const p = game.player; const v = DIRV[dir]; if (!v) return false;
  p.dir = dir;
  const nx = p.x + v[0], ny = p.y + v[1];
  if (!canWalk(nx, ny)) return false;
  p.moving = true; p.t = 0; p.x0 = p.x; p.y0 = p.y; p.nx = nx; p.ny = ny;
  p.fx = p.px; p.fy = p.py; p.toPx = nx * TILE + TILE / 2; p.toPy = ny * TILE + TILE / 2;
  return true;
}
function findPath(sx, sy, tx, ty) {
  const rt = curMap;
  if (!rt || tx < 0 || ty < 0 || tx >= rt.w || ty >= rt.h) return null;
  const key = (x, y) => y * rt.w + x;
  const q = [[sx, sy]], prev = new Map(); prev.set(key(sx, sy), null);
  const dirs = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
  let head = 0;
  while (head < q.length) {
    const [x, y] = q[head++];
    if (x === tx && y === ty) {
      const out = []; let k = key(x, y);
      while (prev.get(k)) { const pr = prev.get(k); out.push(pr[2]); k = pr[0]; }
      return out.reverse();
    }
    for (const [d, dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= rt.w || ny >= rt.h) continue;
      const nch = rt.tiles[ny][nx];
      if (rt.solid[ny * rt.w + nx] && !(nch === 'm' && waterForm())) continue;
      const nk = key(nx, ny);
      if (prev.has(nk)) continue;
      prev.set(nk, [key(x, y), 0, d]);
      q.push([nx, ny]);
    }
  }
  return null;
}
function requestTapMove(clientX, clientY) {
  const rt = curMap, p = game.player; if (!rt || !p || game.state !== 'world' || p.moving) return;
  const rect = view.canvas.getBoundingClientRect();
  const wx = clientX - rect.left + cam.x, wy = clientY - rect.top + cam.y;
  let tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
  if (tx < 0 || ty < 0 || tx >= rt.w || ty >= rt.h) return;
  // 목적지가 막혀 있으면 근처 걸을 수 있는 타일 찾기
  let goal = null;
  if (canWalk(tx, ty)) goal = [tx, ty];
  else {
    const cand = [[tx, ty - 1], [tx, ty + 1], [tx - 1, ty], [tx + 1, ty], [tx - 1, ty - 1], [tx + 1, ty - 1], [tx - 1, ty + 1], [tx + 1, ty + 1]];
    goal = cand.find(c => canWalk(c[0], c[1])) || null;
  }
  if (!goal) return;
  const path = findPath(p.x, p.y, goal[0], goal[1]);
  if (!path || !path.length) { if (path && path.length === 0) { const o = findInteractable(); if (o) objInteract(o); } return; }
  game.pathQueue = path;
  game.tapAutoInteract = true;
  sfx('select');
}
function onArrive(x, y) {
  const rt = curMap; if (!rt) return;
  // 발판
  for (const o of rt.objects) if (o.type === 'plate' && o.x === x && o.y === y) { activatePlate(o, rt); break; }
  // 출구 (경계 길)
  for (const o of rt.objects) {
    if (o.type === 'exit' && o.x === x && o.y === y) { travelTo(o); return; }
  }
  // 단서 지점
  for (const o of rt.objects) {
    if (o.type === 'clue' && o.x === x && o.y === y && !o.done) { objInteract(o); return; }
  }
  // v1.1.1: 풀숲(,)·이끼(g)를 밟아도 턴제 전투 화면으로 전환하지 않는다 — 모든 일반 야생 전투는 맵 위 오픈필드 실시간 전투로만!
  const ch = rt.tiles[y] && rt.tiles[y][x];
  if (ch && ENCOUNTER_TILES[ch]) {
    spawnParts(x * TILE + 24, y * TILE + 20, ['#8be17a', '#c9f0a0', '#ffffff'], 3, 'petal', 0.55);
  }
  if (game.pathQueue.length === 0 && game.tapAutoInteract && game.state === 'world') {
    game.tapAutoInteract = false;
    const o = findInteractable();
    if (o) objInteract(o); else updateHint();
  } else updateHint();
}
function activatePlate(o, rt) {
  const flag = 'plate:' + rt.key + ':' + o.id;
  if (game.flags[flag]) return;
  game.flags[flag] = true;
  sfx('ok');
  const plates = rt.objects.filter(q => q.type === 'plate' && q.group === o.group);
  const on = plates.filter(q => game.flags['plate:' + rt.key + ':' + q.id]).length;
  if (on >= plates.length) {
    if (!game.flags['gate:' + rt.key + ':' + o.group]) {
      game.flags['gate:' + rt.key + ':' + o.group] = true;
      rebuildSolid(rt);
      showBanner('수정 문이 열렸다!', '발판 ' + on + '/' + plates.length + ' · 길이 열렸어요');
      sfx('chest');
    }
  } else {
    toast('발판이 켜졌다! (' + on + '/' + plates.length + ')');
  }
  autoSave();
  updateQuestChip();
}
function updatePartner(dt) {
  // v1.1.0: 최대 3마리 동행 펫(팔로우 + 실시간 필드 전투)을 한꺼번에 갱신
  const p = game.player; if (!p || !curMap) return;
  if (!field.pets) field.pets = [];
  const want = followTargets();
  if (field.pets.length !== want.length || field.pets.some((q, i) => q.uid !== want[i])) syncFieldPets(false);
  const tr = field.trail;
  const last = tr[0];
  if (!last || Math.hypot(last[0] - p.px, last[1] - p.py) > 5) { tr.unshift([p.px, p.py]); if (tr.length > 64) tr.length = 64; }
  const inWorld = game.state === 'world';
  // v2.2.0: 말풍선 2.4초 자동 페이드아웃 — 시간이 지나면 지운다
  if (field.bubble && worldT - field.bubble.t0 > field.bubble.dur) field.bubble = null;
  for (let i = 0; i < field.pets.length; i++) { updatePet(field.pets[i], i, dt, inWorld); stepYaw(field.pets[i], dirYaw(field.pets[i].dir), dt, 13); }
  game.partner = field.pets[0] || null;
  const zf = zoneMeta(game.zone, game.abyssFloor);
  musicSet(game.state === 'battle' ? 'battle' : zf.music);
}
function updateWorld(dt) {
  worldT += dt;
  const p = game.player; if (!p || !curMap) return;
  if (game.state === 'world') {
    game.playTime += dt;
    if (p.moving) {
      p.t += dt / (MOVE_TIME * (game.transform ? 0.62 : 1)); p.walkT += dt;
      const k = Math.min(1, p.t);
      p.px = lerp(p.fx, p.toPx, k); p.py = lerp(p.fy, p.toPy, k);
      if (p.t >= 1) {
        p.x = p.nx; p.y = p.ny; p.px = p.toPx; p.py = p.toPy; p.moving = false; p.t = 0;
        if (game._dash && game._dash.remaining && game._dash.remaining.length) {
          const nxt = game._dash.remaining.shift();
          p.moving = true; p.t = 0; p.nx = nxt[0]; p.ny = nxt[1]; p.fx = p.px; p.fy = p.py;
          p.toPx = p.nx * TILE + TILE / 2; p.toPy = p.ny * TILE + TILE / 2; p.dir = p.dir;
          const ch = curMap.tiles[nxt[1]][nxt[0]];
          if (game._dash.preStun && (ENCOUNTER_TILES[ch] || curMap.objects.some(o => o.type === 'shrub' && o.x === nxt[0] && o.y === nxt[1]))) {
            game._dash = null;
            const n = fieldStunNear(nxt[0] * TILE + 24, nxt[1] * TILE + 24, 3.4);
            if (n) toast(`⚡ 선제 기절! 주변 야생 몬스터 ${n}마리가 어질어질해졌어요!`, 1500);
            return;
          }
        } else {
          const wasDash = !!game._dash; game._dash = null;
          onArrive(p.x, p.y);
        }
      }
    } else {
      const dir = dirFromInput() || joyDir();   // v1.1.1: 키보드 방향키/WASD + 터치 드래그 조이스틱
      if (dir) { game.pathQueue.length = 0; game.tapAutoInteract = false; game.autoTarget = null; if (game.auto) { game.auto = false; updateAutoBtn(); toast('AUTO를 멈췄어요'); } tryStartMove(dir); }
      else if (game.pathQueue.length) {
        const nd = game.pathQueue[0];
        if (tryStartMove(nd)) game.pathQueue.shift(); else game.pathQueue.length = 0;
      }
      else if (game.auto) { autoHuntTick(); }
    }
    stepYaw(p, dirYaw(p.dir), dt, 14);
    // 자동 저장 타이머
    game._autosaveT = (game._autosaveT || 0) + dt;
    if (game._autosaveT > 30) { game._autosaveT = 0; saveGame(false); }
  }
  updatePartner(dt);
  updateField(dt);
  // 카메라
  const w = view.w, h = view.h;
  cam.x = clamp(p.px - w / 2, 0, Math.max(0, curMap.pxW - w));
  cam.y = clamp(p.py - h / 2, 0, Math.max(0, curMap.pxH - h));
  if (curMap.pxW < w) cam.x = -(w - curMap.pxW) / 2;
  if (curMap.pxH < h) cam.y = -(h - curMap.pxH) / 2;
}

/* ───────────── 23. 상호작용 · 대화 ───────────── */
function footprintHas(o, tx, ty) { const w = o.w || 1, h = o.h || 1; return tx >= o.x && tx < o.x + w && ty >= o.y && ty < o.y + h; }
function findInteractable() {
  const rt = curMap, p = game.player; if (!rt || !p) return null;
  // 1) 같은 타일 (계단 · 단서)
  for (const o of rt.objects) {
    if ((o.type === 'stairs' || o.type === 'clue') && o.x === p.x && o.y === p.y) return o;
  }
  // 2) 앞 타일 우선, 그다음 인접
  const fv = DIRV[p.dir] || [0, 1];
  const fx = p.x + fv[0], fy = p.y + fv[1];
  const list = [];
  for (const o of rt.objects) {
    if (o.type === 'exit' || o.type === 'plate' || o.type === 'stairs') continue;
    if (footprintHas(o, fx, fy)) list.push({ o, score: 0 });
    else if (footprintHas(o, p.x, p.y - 1) || footprintHas(o, p.x, p.y + 1) || footprintHas(o, p.x - 1, p.y) || footprintHas(o, p.x + 1, p.y)) list.push({ o, score: 1 });
  }
  if (!list.length) return null;
  list.sort((a, b) => a.score - b.score);
  return list[0].o;
}
function hintLabel(o) {
  switch (o.type) {
    case 'npc': return '대화';
    case 'shop': return '잡화 상점';
    case 'arena': return '투기장';
    case 'mixlab': return '펫 합성소';
    case 'spring': return '회복의 샘';
    case 'heal': return o.name || '회복 수정';
    case 'chest': return objState(o, curMap.key).chestOpen ? '빈 상자' : '상자 열기';
    case 'shrub': return '흔들리는 풀숲';
    case 'sign': return '읽기';
    case 'stairs': return o.label || '이동';
    case 'shrine': return objState(o, curMap.key).bossDone ? '제단 살펴보기' : (o.sub || '수호자 도전');
    case 'portal': return o.name || '심층 포탈';
    case 'gate': return '수정 문';
    case 'barrier': return o.name || '수정 장벽';
    case 'clue': return '수상한 흔적 조사';
    default: return '살펴보기';
  }
}
function updateHint() {
  const chip = $('hintChip');
  if (!chip) return;
  if (game.state !== 'world' || !curMap) { chip.hidden = true; return; }
  const o = findInteractable();
  if (!o) {
    if (game.transform) { chip.hidden = false; $('hintText').textContent = fieldActionLabel() + ' (변신 중)'; return; }
    chip.hidden = true; return;
  }
  chip.hidden = false;
  $('hintText').textContent = (game.transform && o.type === 'crack' && rockForm()) ? '바위 부수기' : hintLabel(o);
}
function pressA() {
  if (AU.ctx && AU.ctx.state === 'suspended') AU.ctx.resume().catch(() => {});
  if (game.state === 'dialog') { advanceDialog(); return; }
  if (game.state === 'battle') { advanceMessage(); return; }
  if (game.state === 'world') {
    const p = game.player;
    if (!p || p.moving) return;
    const o = findInteractable();
    if (o) objInteract(o);
    else if (game.transform) doFieldAction(null);
  }
}
function pressB() {
  if (game.state === 'dialog') {
    const d = game.dialog; if (!d) return;
    const onEnd = d.onEnd; game.dialog = null; $('dialogBox').hidden = true; game.state = 'world';
    sfx('cancel');
    if (onEnd) onEnd(); else updateHint();
    return;
  }
  if (game.state === 'battle') {
    if (battle && battle.phase !== 'busy' && battle.phase !== 'over' && battle.phase !== 'forceSwitch') {
      if (battle.phase !== 'menu') { sfx('cancel'); showMainMenu(); }
    }
    return;
  }
  if (game.state === 'world') { openMenu('party'); return; }
  if (game.state === 'menu' || game.state === 'shop') { closeModal(); return; }
}

function openDialog(speaker, lines, opts = {}) {
  const norm = lines.map(l => typeof l === 'string' ? { s: speaker, t: l } : l);
  game.dialog = { lines: norm, i: 0, onEnd: opts.onEnd || null };
  game.state = 'dialog';
  game.pathQueue.length = 0; game.tapAutoInteract = false;
  joyReset();
  $('hintChip').hidden = true;
  $('dialogBox').hidden = false;
  $('dlgSpeaker').textContent = norm[0].s || '';
  $('dlgText').textContent = norm[0].t;
  sfx('blip');
}
function advanceDialog() {
  const d = game.dialog; if (!d) return;
  d.i++;
  if (d.i >= d.lines.length) {
    const onEnd = d.onEnd; game.dialog = null; $('dialogBox').hidden = true;
    if (game.state === 'dialog') game.state = 'world';
    updateHint();
    if (onEnd) onEnd();
  } else {
    $('dlgSpeaker').textContent = d.lines[d.i].s || '';
    $('dlgText').textContent = d.lines[d.i].t;
    sfx('blip');
  }
}

function objInteract(o) {
  if (!o) return;
  game.pathQueue.length = 0;
  switch (o.type) {
    case 'npc': return npcTalk(o);
    case 'sign': return openDialog('표지판', o.lines);
    case 'shop': return openShopModal();
    case 'arena': sfx('ok'); return openMenu('arena');
    case 'mixlab': sfx('ok'); return openMenu('mix');
    case 'spring': return useHealSpot(o, true);
    case 'heal': return useHealSpot(o, false);
    case 'chest': return openChest(o);
    case 'shrub': return shakeShrub(o);
    case 'stairs': return useStairs(o);
    case 'gate': return openDialog(o.name || '수정 문', ['굳게 닫힌 수정 문이다. 어딘가의 발판을 모두 밟으면 열릴 것 같다.']);
    case 'barrier': return openDialog(o.name || '수정 장벽', ['수정 기운의 장벽이 길을 막고 있다.', '수정 동굴 3층의 수호자를 겨파면 인장의 힘으로 열릴 것이다.']);
    case 'shrine': return useShrine(o);
    case 'portal': return usePortal(o);
    case 'clue': return useClue(o);
    case 'crack': return useCrack(o);
    case 'plate': return;
  }
}
/* v1.1.1: 오픈필드 선제 기절 · 흔들리는 풀숲 (턴제 화면 없이 필드 야생 몬스터와 실시간 전투) */
function fieldStunNear(px, py, sec) {
  let n = 0;
  for (const m of field.mons) {
    if (m.hp <= 0 || m.spawnT > 0) continue;
    if (Math.hypot(m.px - px, m.py - py) <= TILE * 4.2) {
      m.stun = Math.max(m.stun || 0, sec);
      m.state = 'wander'; m.target = null; m.mt = 0.4;
      n++;
      spawnFloater(m.px, m.py - 36, '💫 기절', '#fff6b0', 0.9);
      spawnRing(m.px, m.py - 6, '#ffe14d', 0.3);
    }
  }
  return n;
}
function shakeShrub(o) {
  const sx = o.x * TILE + 24, sy = o.y * TILE + 16;
  sfx('encounter');
  spawnParts(sx, sy, ['#8be17a', '#c9f0a0', '#ffffff'], 14, 'petal', 1.0);
  spawnRing(sx, sy, '#8be17a', 0.35);
  const lt = leadType();
  if (game.transform && (lt === 'fire' || lt === 'electric')) {
    const n = fieldStunNear(game.player.px, game.player.py, 3.4);
    toast(n ? `⚡ 풀숲을 흔들어 주변 야생 몬스터 ${n}마리를 선제 기절시켰어요!` : '⚡ 풀숲을 흔들었지만 주변에 야생 몬스터가 없어요!', 1700);
    return;
  }
  // 풀숲에서 야생 몬스터를 흔들어 낸다 → 오픈필드에서 동행 펫이 바로 달려가 싸움
  let t = null;
  const cand = [[o.x, o.y + 1], [o.x, o.y - 1], [o.x + 1, o.y], [o.x - 1, o.y], [o.x, o.y + 2], [o.x, o.y - 2], [o.x + 2, o.y], [o.x - 2, o.y]];
  for (const c of cand) { if (c[0] >= 0 && c[1] >= 0 && c[0] < curMap.w && c[1] < curMap.h && canWalk(c[0], c[1]) && curMap.tiles[c[1]][c[0]] !== 'm') { t = c; break; } }
  if (!t) { toast('풀숲이 조용해요…'); return; }
  const pick = fieldPickWild();
  const m = makeWildMonster(pick.s, pick.level, t[0], t[1]);
  if (m) { m.spawnT = 0.2; m.state = 'chase'; m.mt = 0; }
  toast(`🌿 흔들리는 풀숲에서 야생 ${m && m.elite ? '★정예 ' : ''}${josa(SPECIES[pick.s].name, '이', '가')} 튀어나왔다!`, 1700);
}
function useHealSpot(o, isSpring) {
  const name = o.name || (isSpring ? '회복의 샘' : '회복 수정');
  const party = game.party;
  const need = party.some(c => c.hp < bossMaxHp(c) || c.status || c.moves.some(m => m.pp < MOVES[m.id].pp));
  if (!need) { openDialog(name, [isSpring ? '샘물이 반짝인다… 이미 기운이 넘쳐나!' : '수정이 은은하게 빛난다… 이미 기운이 가득해!']); return; }
  party.forEach(c => { c.hp = bossMaxHp(c); c.status = null; c.moves.forEach(m => m.pp = MOVES[m.id].pp); });
  sfx('heal');
  spawnWorldSparkle(game.player.px, game.player.py - 10, '#9ff0e0');
  toast(`💧 ${name}에서 파티가 회복됐다!`);
  showBanner(name, '파티의 체력과 상태가 모두 회복됐어요');
  updateHUD(); autoSave();
}
function spawnWorldSparkle(px, py, col) {
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * TAU, r = 10 + Math.random() * 26;
    fx.parts.push({ x: px + Math.cos(a) * r, y: py + Math.sin(a) * r * 0.6, vx: Math.cos(a) * 20, vy: -30 - Math.random() * 30, life: 0, max: 0.7 + Math.random() * 0.4, color: col || '#fff6b0', size: 3 + Math.random() * 3, kind: 'star', rot: 0, vr: 2, grav: -20 });
  }
}
function openChest(o) {
  const rt = curMap; const flag = 'chest:' + rt.key + ':' + o.id;
  if (game.flags[flag]) { openDialog('상자', ['텅 빈 상자다.']); return; }
  game.flags[flag] = true;
  sfx('fanfare');
  spawnWorldSparkle(o.x * TILE + 24, o.y * TILE + 16, '#ffe58a');
  spawnWorldSparkle(o.x * TILE + 24, o.y * TILE + 16, '#fff6b0');
  // v2.0: 보물상자 오픈 골드 분수 + 빛 기둥
  spawnParts(o.x * TILE + 24, o.y * TILE + 14, ['#ffd166', '#fff1b8', '#ffb13b'], 26, 'star', 1.5);
  spawnRing(o.x * TILE + 24, o.y * TILE + 16, '#ffd166', 0.6);
  spawnSkillFx('beam', o.x * TILE + 24, o.y * TILE + 18, '#ffd166', '#fff6b0', 1.15);
  const parts = [], drops = [];
  for (const [k, n] of o.loot) {
    if (k === 'gold') { addGold(n); parts.push('별가루 ' + n); drops.push({ label: '+' + n + ' ✦', color: '#ffd166' }); }
    else if (ITEMS[k]) { addItem(k, n); parts.push(ITEMS[k].name + ' ' + n); drops.push({ label: '+ ' + ITEMS[k].name + ' ×' + n, color: ITEMS[k].color || '#8be17a' }); }
  }
  spawnLootBurst(o.x * TILE + 24, o.y * TILE + 16, drops, { x: game.player.px, y: game.player.py - 10 });
  toast('📦 보물상자 오픈! ' + parts.join(' · '), 2200);
  updateHUD(); autoSave();
}
function useStairs(o) {
  if (o.bossGate && !game.flags[o.bossGate]) {
    openDialog('심층 제단', ['수호자의 기운이 계단을 막고 있다…', '이 층의 수호자를 먼저 겨파해야 더 깊이 내려갈 수 있다!']);
    return;
  }
  travelTo(o);
}
function usePortal(o) {
  if (!game.seals.final) { openDialog(o.name || '심층 포탈', ['아직 별빛 봉인이 깊다…', '황금 카피바라 현자의 시험을 통과하면 열릴 것 같다.']); return; }
  sfx('ok');
  travelTo({ to: 'abyss', toFloor: 1, tx: -1, ty: -1, dir: 'down' });
}
function useShrine(o) {
  const st = objState(o, curMap.key);
  if (st.bossDone) { openDialog(o.name || '제단', ['제단이 잠잠하다. 수호자의 기운이 편안해 보인다.']); return; }
  const intro = o.id === 'bossCave'
    ? [{ s: '수정 제단', t: '구슬이 쿵쾅쿵쾅! 제단 뒤에서 덩치 큰 그림자가 일어선다…' },
       { s: '대장 두더지 왕', t: '"쿵쾅! 내 동굴에서 무슨 소란이야! 수정 인장은 소중하니까 못 가져가!"' },
       { s: '대장 두더지 왕', t: '"흥… 실력으로 이기면 생각해 보지! 덤벼라, 꼬마 모험가!"' }]
    : o.id === 'bossFinal'
      ? [{ s: '별빛 제단', t: '수정들이 일제히 반짝이며 황금빛 물결이 일렁인다…' },
         { s: '황금 카피바라 현자', t: '"호호, 별빛 인장을 찾아온 어린 모험가여. 따뜻한 시험을 하나 내려 주지."' },
         { s: '황금 카피바라 현자', t: '"겁내지 말렴. 친구들과의 호흡을 보여 주면 돼. 자, 시작해 볼까?"' }]
      : [{ s: '심층 제단', t: '제단이 진동한다… 강한 수호자가 길을 막아섰다!' }];
  openDialog(o.sub || '수호자', intro, { onEnd: () => startBossBattle(o) });
}
function useClue(o) {
  const idx = game.story.idx;
  if (o.id === 'clueA') {
    if (game.story.idx === 2 && !game.flags.ch1_raccoon) {
      openDialog('수상한 발자국', [
        { s: '발자국', t: '줄무늬 꼬리 자국이 통통 튀며 이어져 있다… 뭔가 숨은 것 같은데?' },
        { s: '라쿤', t: '"히히, 들켰다! 나는 라쿤! 여기 풀숲은 내 놀이터야!"' },
      ], { onEnd: () => startEventBattle('raccoon', 5, 'ch1_raccoon') });
    } else if (game.flags.ch1_raccoon) openDialog('수상한 발자국', [{ s: '발자국', t: '라쿤이 찍고 간 장난 발자국. 이제는 평화롭다.' }]);
    else openDialog('수상한 발자국', [{ s: '발자국', t: '풀숲 깊은 곳에 발자국이 있지만… 지금은 쫓아갈 필요가 없어 보인다.' }]);
  } else if (o.id === 'clueB') {
    if (game.story.idx === 3 && !game.flags.ch1_fox) {
      openDialog('수상한 흔적', [
        { s: '수상한 흔적', t: '모래처럼 반짝이는 털… 큰 귀 그림자가 풀숲을 살금살금 지나갔다!' },
        { s: '사막여우', t: '"인장 조각? 내가 멋지게 보관 중이지! 가져가고 싶으면 한판 승부야!"' },
      ], { onEnd: () => startEventBattle('sandfox', 6, 'ch1_fox') });
    } else if (game.flags.ch1_fox) openDialog('수상한 흔적', [{ s: '수상한 흔적', t: '풀숲 인장을 찾았다! 사막여우가 "동굴 쪽이 수상해!"라고 알려 줬다.' }]);
    else openDialog('수상한 흔적', [{ s: '수상한 흔적', t: '풀숲 동쪽에도 무언가 흔적이 남아 있다. 지금은 그냥 지나가자.' }]);
  }
}

function rockForm() { return !!game.transform && game.party[0] && SPECIES[game.party[0].species].type === 'rock'; }
function leadType() { return game.party[0] ? SPECIES[game.party[0].species].type : 'water'; }
function fieldActionLabel() {
  const t = leadType();
  return { water: '물보라 대시 · 얕은 물길 통과', rock: '바위 부수기 · 땅파기', fire: '고속 대시 · 선제 기절', electric: '고속 대시 · 선제 기절', grass: '열매 채집' }[t] || '필드 액션';
}
function toggleTransform(force) {
  if (game.state !== 'world' || !game.player || game.player.moving) return false;
  const lead = game.party[0];
  if (!lead || lead.hp <= 0) { toast('대표 파트너가 지쳤어요! 회복의 샘에 들러 주세요'); return false; }
  game.transform = force !== undefined ? !!force : !game.transform;
  sfx('evolve'); flashScreen();
  spawnWorldSparkle(game.player.px, game.player.py - 6, TYPES[leadType()].deep);
  if (game.transform) { toast(`✨ 교감 변신! ${lead.name}(으)로 변신 — ${fieldActionLabel()}`, 2200); }
  else toast('✨ 변신을 풀었어요');
  updateTransformBtn(); updateHint();
  return game.transform;
}
function updateTransformBtn() {
  const b = $('btnTransform'); if (!b) return;
  b.classList.toggle('on', !!game.transform);
  const lb = b.querySelector('b'); if (lb) lb.textContent = game.transform ? '해제' : '변신';
  b.setAttribute('aria-pressed', game.transform ? 'true' : 'false');
}
function useCrack(o) {
  if (game.flags['broken:' + curMap.key + ':' + o.id]) { openDialog('균열 바위', [{ s: '균열 바위', t: '산산조각 난 바위 조각이다.' }]); return; }
  if (rockForm()) return breakCrack(o);
  openDialog('균열 바위', ['단단한 균열 바위가 길을 막고 있다.', '바위 속성 파트너로 ✨변신하면 부술 수 있을 것 같다!']);
}
function breakCrack(o) {
  const rt = curMap; const flag = 'broken:' + rt.key + ':' + o.id;
  if (game.flags[flag]) return;
  game.flags[flag] = true;
  rebuildSolid(rt);
  sfx('fanfare'); battleShakeSmall();
  spawnWorldSparkle(o.x * TILE + 24, o.y * TILE + 20, '#c9c2e0');
  spawnWorldSparkle(o.x * TILE + 24, o.y * TILE + 20, '#ffe58a');
  const parts = [], drops = [];
  for (const [k, n] of (o.loot || [])) {
    if (k === 'gold') { addGold(n); parts.push('별가루 ' + n); drops.push({ label: '+' + n + ' ✦', color: '#ffd166' }); }
    else if (ITEMS[k]) { addItem(k, n); parts.push(ITEMS[k].name + ' ' + n); drops.push({ label: '+ ' + ITEMS[k].name + ' ×' + n, color: ITEMS[k].color || '#8be17a' }); }
  }
  spawnLootBurst(o.x * TILE + 24, o.y * TILE + 20, drops, { x: game.player.px, y: game.player.py - 10 });
  toast('🪨 균열 바위를 부쉈다! ' + parts.join(' · '), 2200);
  updateHUD(); autoSave(); updateHint();
}
function battleShakeSmall() { const st = $('stage'); if (!st) return; st.style.transition = 'transform .08s'; st.style.transform = 'translateX(3px)'; setTimeout(() => { st.style.transform = 'translateX(-3px)'; }, 70); setTimeout(() => { st.style.transform = ''; st.style.transition = ''; }, 140); }
function dashForward(maxTiles, opts = {}) {
  const p = game.player; if (!p || p.moving) return 0;
  const v = DIRV[p.dir] || [0, 1];
  let steps = [];
  for (let i = 1; i <= maxTiles; i++) {
    const nx = p.x + v[0] * i, ny = p.y + v[1] * i;
    if (!canWalk(nx, ny)) break;
    steps.push([nx, ny]);
    const ch = curMap.tiles[ny][nx];
    // 풀숲/이끼에 진입하면 선제 기절 조우
    if (opts.preStun && (ENCOUNTER_TILES[ch] || curMap.objects.some(o => o.type === 'shrub' && o.x === nx && o.y === ny))) { steps = steps.slice(0, i); break; }
  }
  if (!steps.length) { sfx('cancel'); return 0; }
  game._dash = { steps, idx: 0, preStun: !!opts.preStun };
  // 대시는 updateWorld에서 빠르게 이동
  p.t = 0; p.moving = true; p.x0 = p.x; p.y0 = p.y; p.nx = steps[0][0]; p.ny = steps[0][1];
  p.fx = p.px; p.fy = p.py; p.toPx = p.nx * TILE + TILE / 2; p.toPy = p.ny * TILE + TILE / 2;
  game._dash.remaining = steps.slice(1);
  spawnWorldSparkle(p.px, p.py, TYPES[leadType()].deep);
  sfx('run');
  return steps.length;
}
function doFieldAction(target) {
  if (!game.transform) return;
  const t = leadType();
  const lead = game.party[0];
  if (t === 'water') {
    const n = dashForward(4, {});
    if (!n) toast('물보라 대시! (앞이 막혀 있어요)');
    else { toast('💧 물보라 대시!', 1200); spawnWorldSparkle(game.player.px, game.player.py, '#9fe0ff'); }
  } else if (t === 'rock') {
    if (target && target.type === 'crack') { breakCrack(target); return; }
    const rt = curMap, p = game.player;
    const key = 'dig:' + rt.key + ':' + p.x + ',' + p.y;
    if (!game.flags[key]) {
      game.flags[key] = true; addGold(20); battleShakeSmall();
      spawnWorldSparkle(p.px, p.py + 10, '#ffe58a');
      toast('⛏️ 땅을 파서 별가루 20개를 찾았다!', 1600); updateHUD(); autoSave();
    } else toast('여기엔 더 파낼 게 없어요. 다른 곳을 파 보자!');
  } else if (t === 'fire' || t === 'electric') {
    // v1.1.1: 앞쪽 풀숲/흔들리는 풀숲 → 턴제 화면 대신 주변 야생 몬스터를 오픈필드에서 선제 기절
    const p = game.player, v = DIRV[p.dir] || [0, 1];
    let hitShrub = null;
    for (const o of curMap.objects) {
      if (o.type === 'shrub' && (o.x === p.x + v[0] && o.y === p.y + v[1])) { hitShrub = o; break; }
    }
    const frontCh = curMap.tiles[p.y + v[1]] && curMap.tiles[p.y + v[1]][p.x + v[0]];
    if (hitShrub || ENCOUNTER_TILES[frontCh]) {
      const fx = (p.x + v[0]) * TILE + 24, fy = (p.y + v[1]) * TILE + 24;
      sfx(t === 'fire' ? 'encounter' : 'hit');
      spawnWorldSparkle(fx, fy, TYPES[t].deep);
      const n = fieldStunNear(fx, fy, 3.4);
      toast(n ? `⚡ 선제 기절! 주변 야생 몬스터 ${n}마리가 어질어질해졌어요!` : '⚡ 앞쪽 풀숲에 야생 몬스터가 없어요!', 1500);
      return;
    }
    const n = dashForward(4, { preStun: true });
    if (n) { toast(t === 'fire' ? '🔥 화염 대시!' : '⚡ 번개 대시!', 1200); spawnWorldSparkle(p.px, game.player.py, TYPES[t].deep); }
    else toast('앞이 막혀 있어요!');
  } else if (t === 'grass') {
    const rt = curMap, p = game.player;
    let found = null;
    for (let r = 1; r <= 2 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r && !found; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > r) continue;
        const tx = p.x + dx, ty = p.y + dy;
        if (tx < 0 || ty < 0 || tx >= rt.w || ty >= rt.h) continue;
        if (rt.tiles[ty][tx] !== 'f') continue;
        if (game.flags['gather:' + rt.key + ':' + tx + ',' + ty]) continue;
        found = [tx, ty];
      }
    }
    if (!found) { toast('주변에 채집할 꽃이 없어요'); return; }
    game.flags['gather:' + rt.key + ':' + found[0] + ',' + found[1]] = true;
    addItem('berry', 1); sfx('heal');
    spawnWorldSparkle(found[0] * TILE + 24, found[1] * TILE + 24, '#8be17a');
    toast('🍃 꽃에서 회복 열매 1개를 채집했다!', 1800);
    updateHUD(); autoSave();
  }
}

function toggleAuto(force) {
  if (game.state === 'title' || game.state === 'transition') return;
  game.auto = force !== undefined ? !!force : !game.auto;
  updateAutoBtn();
  if (game.auto) {
    if (game.zone === 'town') toast('🤖 AUTO 출격 ON! 이슬 풀숲으로 나가서 바로 필드 전투를 시작해요!', 2000);
    else toast('🤖 AUTO 사냥 ON! 동행 펫이 가까운 야생 몬스터에게 먼저 달려가요', 1800);
    if (game.state === 'world') { game.autoTarget = null; game.tapAutoInteract = false; game._autoNextT = 0; autoHuntTick(); }
    else if (game.state === 'battle' && battle && battle.phase === 'menu') scheduleAutoBattle();
  } else toast('🤖 AUTO 사냥 OFF');
  sfx('ok');
}
function updateAutoBtn() {
  const b = $('btnAuto'); if (!b) return;
  b.classList.toggle('on', !!game.auto);
  b.setAttribute('aria-pressed', game.auto ? 'true' : 'false');
  const lb = b.querySelector('b'); if (lb) lb.textContent = game.auto ? 'ON' : 'AUTO';
}
function autoHuntTick() {
  if (!game.auto || game.state !== 'world' || !curMap) return;
  const p = game.player; if (!p || p.moving || game.pathQueue.length) return;
  const lead = game.party[0]; if (!lead) return;
  // 안전장치: HP 30% 이하면 회복 열매 자동 사용, 없으면 회복의 샘 귀환
  const lowLead = lead.hp / bossMaxHp(lead) < 0.5;
  const danger = game.party.some(c => c.hp > 0 && c.hp / bossMaxHp(c) < 0.3);
  if (danger || (lowLead && (game.bag.berry || 0) > 0)) {
    if ((game.bag.berry || 0) > 0 && lowLead) {
      game.bag.berry--; lead.hp = Math.min(bossMaxHp(lead), lead.hp + ITEMS.berry.heal);
      sfx('heal'); spawnWorldSparkle(p.px, p.py - 8, '#8be17a');
      toast(`🍎 AUTO: ${lead.name}에게 회복 열매를 자동 사용!`, 1600); updateHUD(); updateModalCur();
      return;
    }
    if (danger) {
      game.auto = false; updateAutoBtn();
      healAll(game.party); updateHUD();
      toast('💧 파티가 지쳐 AUTO를 멈추고 회복의 샘으로 귀환했어요!', 2400);
      travelTo({ to: 'town', tx: 4, ty: 4, dir: 'up' });
      return;
    }
  }
  if (game.state !== 'world' || travelLock) return;
  // v1.1.0: 필드 교전(동행 펫이 몬스터와 싸우는 중)이면 그 싸움이 끝날 때까지 AUTO 이동을 잠시 멈춘다 — 함께 싸우기
  if (field.pets.some(q => q.target != null && q.state === 'chase')) return;
  // v1.1.1: 마을에서 AUTO ON → 사냥터(→ 이슬 풀숲) 출구로 자동 출격 → 필드 도착 후 오픈필드 전투!
  if (game.zone === 'town') {
    const exit = curMap.objects.find(o => o.type === 'exit' && o.to === 'meadow') || curMap.objects.find(o => o.type === 'exit');
    if (!exit) { game.auto = false; updateAutoBtn(); toast('이 구역에는 나갈 사냥터가 없어요!'); return; }
    if (p.x === exit.x && p.y === exit.y) { game.autoTarget = null; travelTo(exit); return; }
    if (worldT < (game._autoNextT || 0)) return; game._autoNextT = worldT + 0.12;
    const path = findPath(p.x, p.y, exit.x, exit.y);
    if (path && path.length) { game.pathQueue = path; game.autoTarget = { kind: 'exit', id: exit.id, x: exit.x, y: exit.y }; updateFieldGuide(); return; }
    game.auto = false; updateAutoBtn(); toast('사냥터 출구로 가는 길을 찾지 못했어요!'); return;
  }
  // v1.1.1: 필드에서는 가장 가까운 야생 몬스터에게 다가가 동행 펫과 함께 실시간 오픈필드 전투
  const mons = field.mons.filter(m => m.spawnT <= 0 && m.hp > 0);
  if (!mons.length) return; // 리스폰 대기
  let near = null, nd = Infinity;
  for (const m of mons) { const d = Math.hypot(m.px - p.px, m.py - p.py); if (d < nd) { nd = d; near = m; } }
  if (nd <= FIELD.PET_AGGRO * 0.92) { game.autoTarget = { kind: 'mon', id: near.id }; return; } // 동행 펫 탐지 반경 안 → 지켜만 봄
  if (worldT < (game._autoNextT || 0)) return; game._autoNextT = worldT + 0.12;
  const mtx = Math.floor(near.px / TILE), mty = Math.floor(near.py / TILE);
  let goal = null, best = Infinity;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const gx = mtx + dx, gy = mty + dy;
    if (!canWalk(gx, gy)) continue;
    const d = Math.abs(gx - p.x) + Math.abs(gy - p.y);
    if (d > 0 && d < best) { best = d; goal = [gx, gy]; }
  }
  if (goal) {
    const path = findPath(p.x, p.y, goal[0], goal[1]);
    if (path && path.length) { game.pathQueue = path; game.autoTarget = { kind: 'mon', id: near.id, x: goal[0], y: goal[1] }; }
  }
}

/* ───────────── 24. 장소 이동 ───────────── */
let travelLock = false;
async function travelTo(target) {
  if (travelLock || !target) return;
  travelLock = true;
  game.state = 'transition';
  game.pathQueue.length = 0; game.tapAutoInteract = false;
  joyReset();
  $('hintChip').hidden = true;
  const fade = $('travelFade'); fade.classList.add('on');
  sfx('select');
  await new Promise(r => setTimeout(r, 170));
  const to = target.to;
  if (to === 'abyss') { game.zone = 'abyss'; game.abyssFloor = Math.max(1, target.toFloor || 1); }
  else { game.zone = to; game.abyssFloor = 0; }
  if (to === 'ruins' && !game.flags.visitedRuins) { game.flags.visitedRuins = true; }
  const rt = loadMap();
  let tx = target.tx, ty = target.ty, dir = target.dir || 'down';
  if (tx < 0 || ty < 0) {
    const back = rt.objects.find(o => o.id === 'abyssBack');
    if (back) { tx = back.x; ty = back.y; dir = 'down'; }
    else { tx = 1; ty = 1; }
  }
  if (!canWalk(tx, ty)) {
    // 안전: 근처 걸을 수 있는 타일
    const cand = [[tx, ty + 1], [tx + 1, ty], [tx, ty - 1], [tx - 1, ty]];
    const ok = cand.find(c => canWalk(c[0], c[1])); if (ok) { tx = ok[0]; ty = ok[1]; }
  }
  const p = {
    x: tx, y: ty, px: tx * TILE + TILE / 2, py: ty * TILE + TILE / 2, dir,
    moving: false, t: 0, fx: 0, fy: 0, toPx: 0, toPy: 0, nx: tx, ny: ty, walkT: 0, x0: tx, y0: ty,
  };
  game.player = p;
  resetFieldForMap(p, dir);
  game.encCount = 0;
  cam.x = clamp(p.px - view.w / 2, 0, Math.max(0, rt.pxW - view.w));
  cam.y = clamp(p.py - view.h / 2, 0, Math.max(0, rt.pxH - view.h));
  const meta = zoneMeta(game.zone, game.abyssFloor);
  showZoneTitle(meta);
  musicSet(meta.music);
  updateHUD(); updateQuestChip();
  checkHiddenUnlocks();
  autoSave();
  await new Promise(r => setTimeout(r, 140));
  fade.classList.remove('on');
  game.state = 'world';
  travelLock = false;
  updateHint();
}
let zoneTitleTimer = null;
function showZoneTitle(meta) {
  const el = $('zoneTitle');
  $('zoneTitleIcon').textContent = meta.icon || '';
  $('zoneTitleName').textContent = meta.name;
  $('zoneTitleSub').textContent = meta.sub || '';
  el.hidden = false; el.classList.remove('fade');
  clearTimeout(zoneTitleTimer);
  zoneTitleTimer = setTimeout(() => el.classList.add('fade'), 1700);
}

/* ───────────── 25. 야생 조우 ───────────── */
function triggerWildEncounter(opts) {
  if (game.state !== 'world') return;
  let pick;
  if (game.zone === 'abyss') {
    const f = game.abyssFloor || 1;
    const s = ABYSS_SPECIES[Math.floor(Math.random() * ABYSS_SPECIES.length)];
    pick = { s, level: 14 + f * 2 + Math.floor(Math.random() * 3) };
  } else pick = pickFromTable(game.zone);
  startBattle(pick.s, pick.level, Object.assign({ wild: true }, opts || {}));
}

/* ───────────── 26. 턴제 배틀 ───────────── */
let battle = null;
let battleSpeed = 1;
const sleep = (ms) => new Promise(r => setTimeout(r, Math.max(0, ms / battleSpeed)));
function activeC() {
  if (!battle) return null;
  return game.party.find(c => c.uid === battle.activeUid) || game.party[0];
}
function resetMods(c) { c._atkMod = 1; c._defMod = 1; c._spdMod = 1; c._modTurns = 0; c._shield = 0; }
function modTurns(c, n) { c._modTurns = Math.max(c._modTurns || 0, n); }
function effSpd(c) {
  let s = statsOf(c).spd * (c._spdMod || 1);
  if (jobIdOf(c) === 'archer') s *= 1.25;
  return s;
}
function flashScreen() {
  const el = $('flashLayer'); if (!el) return;
  el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
}
function advanceMessage() { if (battle && battle.res) { const f = battle.res; battle.res = null; f(); } }
function promptMsg(text) {
  $('bMsgText').textContent = text;
  const adv = document.querySelector('#battleMsg .adv'); if (adv) adv.classList.add('off');
}
function say(text, ms = 620) {
  return new Promise(res => {
    if (!battle) { res(); return; }
    $('bMsgText').textContent = text;
    const adv = document.querySelector('#battleMsg .adv'); if (adv) adv.classList.remove('off');
    let done = false;
    const finish = () => {
      if (done) return; done = true; clearTimeout(tm);
      if (battle && battle.res === finish) battle.res = null;
      if (adv) adv.classList.add('off');
      res();
    };
    const tm = setTimeout(finish, ms / battleSpeed);
    battle.res = finish;
  });
}
function showBattleUI() {
  joyReset();
  $('battleOverlay').hidden = false;
  $('battlePanel').hidden = false;
  document.body.classList.add('in-battle');
  $('controls').style.display = 'none';
  $('hintChip').hidden = true;
  $('dialogBox').hidden = true;
}
function hideBattleUI() {
  $('battleOverlay').hidden = true;
  $('battlePanel').hidden = true;
  document.body.classList.remove('in-battle');
  $('controls').style.display = '';
  hideCombatPanels();
}
function hideCombatPanels() {
  $('panelMain').hidden = true; $('panelMoves').hidden = true; $('panelBag').hidden = true; $('panelParty').hidden = true;
}
function updateBattleCards() {
  if (!battle) return;
  const foe = battle.enemy, me = activeC();
  if (foe) {
    const sp = SPECIES[foe.species], ty = TYPES[sp.type], job = JOBS[sp.job];
    $('eName').textContent = foe.name; $('eLv').textContent = 'Lv.' + foe.level;
    const et = $('eType'); et.textContent = ty.name; et.style.color = ty.color; et.style.background = ty.soft;
    const ej = $('eJob'); if (ej) { ej.textContent = job.icon + ' ' + job.name; ej.style.color = job.color; ej.style.background = job.soft; }
    const mx = bossMaxHp(foe), pct = clamp(foe.hp / mx * 100, 0, 100);
    $('eHpFill').style.width = pct + '%';
    $('eHpFill').parentElement.className = 'hpbar' + (pct < 25 ? ' low' : pct < 52 ? ' mid' : '');
    $('eHpText').textContent = `${foe.hp}/${mx}` + (foe._shield > 0 ? ` 🛡${foe._shield}` : '');
    const es = $('eStatus'); if (foe.status) { es.hidden = false; es.textContent = STATUS_INFO[foe.status].name; es.className = 'status ' + STATUS_INFO[foe.status].cls; } else es.hidden = true;
  }
  if (me) {
    const sp = SPECIES[me.species], ty = TYPES[sp.type], job = jobOf(me);
    $('pName').textContent = me.name; $('pLv').textContent = 'Lv.' + me.level;
    const pt = $('pType'); pt.textContent = ty.name; pt.style.color = ty.color; pt.style.background = ty.soft;
    const pj = $('pJob'); if (pj) { pj.textContent = job.icon + ' ' + job.name; pj.style.color = job.color; pj.style.background = job.soft; }
    const mx = bossMaxHp(me), pct = clamp(me.hp / mx * 100, 0, 100);
    $('pHpFill').style.width = pct + '%';
    $('pHpFill').parentElement.className = 'hpbar' + (pct < 25 ? ' low' : pct < 52 ? ' mid' : '');
    $('pHpText').textContent = `${me.hp}/${mx}` + (me._shield > 0 ? ` 🛡${me._shield}` : '');
    const ps = $('pStatus'); if (me.status) { ps.hidden = false; ps.textContent = STATUS_INFO[me.status].name; ps.className = 'status ' + STATUS_INFO[me.status].cls; } else ps.hidden = true;
    $('pExpFill').style.width = clamp(me.exp / expNext(me.level) * 100, 0, 100) + '%';
  }
}
function showMainMenu() {
  if (!battle || battle.phase === 'over') return;
  battle.phase = 'menu';
  $('battlePanel').hidden = false;
  $('panelMain').hidden = false; $('panelMoves').hidden = true; $('panelBag').hidden = true; $('panelParty').hidden = true;
  const bagBtn = document.querySelector('#panelMain [data-cmd="bag"]');
  const partyBtn = document.querySelector('#panelMain [data-cmd="party"]');
  const movesBtn = document.querySelector('#panelMain [data-cmd="moves"]');
  const runBtn = document.querySelector('#panelMain [data-cmd="run"]');
  bagBtn.disabled = battle.mode === 'arena';
  partyBtn.disabled = battle.mode === 'arena' && battle.arena.mode === 'solo';
  movesBtn.disabled = false;
  runBtn.disabled = false;
  $('panelMain').querySelector('[data-cmd="run"] span').textContent = battle.mode === 'arena' ? '기권' : '도망';
  promptMsg('무엇을 할까?');
  updateBattleCards();
  if (game.auto && battle && !battle.autoHold && battle.mode === 'wild') scheduleAutoBattle();
}
function openMovesPanel() {
  if (!battle || battle.phase !== 'menu') return;
  battle.phase = 'moves';
  const me = activeC();
  const box = $('moveBtns'); box.innerHTML = '';
  me.moves.forEach((m, i) => {
    const mv = MOVES[m.id]; const ty = TYPES[moveType(mv, me)];
    const b = document.createElement('button'); b.className = 'move-btn'; b.dataset.move = i;
    b.disabled = m.pp <= 0;
    const tagTxt = mv.kind && mv.kind !== 'attack' ? ({ heal: '회복', buff: '강화', debuff: '약화', soul: '저주' }[mv.kind] || '변화') : ('위력 ' + mv.power + (mv.hits ? ' ×' + mv.hits : ''));
    b.innerHTML = `<span class="mname">${mv.name}<span class="mtag" style="color:${ty.color};background:${ty.soft}">${ty.name}</span></span><span class="mmeta">${tagTxt} · PP ${m.pp}/${mv.pp}</span>`;
    b.onclick = () => { sfx('ok'); playerUseMove(i); };
    box.appendChild(b);
  });
  $('panelMain').hidden = true; $('panelMoves').hidden = false;
  promptMsg(`${me.name}은(는) 어떤 기술을 쓸까?`);
}
function openBagPanel() {
  if (!battle || battle.phase !== 'menu') return;
  battle.phase = 'bag';
  const box = $('bagBtns'); box.innerHTML = '';
  const foe = battle.enemy, me = activeC();
  const keysList = ['ballNormal', 'ballBright', 'ballRainbow', 'ballGolden', 'berry', 'boost', 'ether'];
  if (battle.mode === 'arena') { toast('투기장에서는 가방을 쓸 수 없어요!'); battle.phase = 'menu'; return; }
  keysList.forEach(k => {
    const it = ITEMS[k]; const cnt = game.bag[k] || 0;
    const b = document.createElement('button'); b.className = 'list-btn'; b.dataset.item = k;
    let extra = '';
    if (it.kind === 'ball') extra = cnt > 0 ? '포획률 ' + Math.round(catchProb(foe, k) * 100) + '%' : '';
    else if (it.kind === 'heal') extra = 'HP +' + it.heal;
    else if (it.kind === 'boost') extra = '3턴 공격↑';
    else if (it.kind === 'pp') extra = 'PP +' + it.pp;
    b.innerHTML = `<span>${it.name}</span><span class="cnt">${extra ? extra + ' · ' : ''}×${cnt}</span>`;
    b.disabled = cnt <= 0 || (it.kind === 'heal' && me.hp >= bossMaxHp(me));
    b.onclick = () => { sfx('ok'); playerUseItem(k); };
    box.appendChild(b);
  });
  $('panelMain').hidden = true; $('panelBag').hidden = false;
  promptMsg('어떤 아이템을 쓸까?');
}
function openPartyPanel(forced) {
  if (!battle) return;
  if (!forced && battle.phase !== 'menu') return;
  if (!forced) battle.phase = 'party';
  const box = $('partyBtns'); box.innerHTML = '';
  const cur = activeC();
  game.party.forEach((c, i) => {
    const b = document.createElement('button'); b.className = 'list-btn'; b.dataset.party = i;
    const mx = bossMaxHp(c);
    b.innerHTML = `<span>${c.name} <small>Lv.${c.level}</small></span><span class="cnt">HP ${c.hp}/${mx}${c.status ? ' · ' + STATUS_INFO[c.status].name : ''}</span>`;
    b.disabled = c.hp <= 0 || (cur && c.uid === cur.uid);
    b.onclick = () => { sfx('ok'); playerSwitch(i, !!forced); };
    box.appendChild(b);
  });
  $('partyBack').hidden = !!forced;
  $('panelMain').hidden = true; $('panelParty').hidden = false;
  promptMsg(forced ? '다음에 나올 파트너를 골라 주세요!' : '누구와 교체할까?');
}
function catchProb(enemy, ballKey) {
  const sp = SPECIES[enemy.species];
  if (sp.boss) return 0;
  const ball = ITEMS[ballKey]; const mx = bossMaxHp(enemy);
  let p = ball.mult * (0.28 + 0.72 * (1 - enemy.hp / mx));
  if (enemy.status) p *= 1.3;
  const rar = RARITY[sp.rarity]; p *= (rar ? rar.mult : 1);
  return clamp(p, 0.03, 0.95);
}
let autoBattleTimer = null;
function scheduleAutoBattle() {
  clearTimeout(autoBattleTimer);
  autoBattleTimer = setTimeout(() => { autoBattleStep(); }, Math.max(60, 480 / Math.max(1, battleSpeed)));
}
function autoBattleStep() {
  if (!game.auto || !battle || battle.phase !== 'menu' || battle.autoHold) return;
  if (battle.mode !== 'wild') return;
  const me = activeC(), foe = battle.enemy; if (!me || !foe) return;
  const hpRatio = me.hp / bossMaxHp(me);
  if (hpRatio < 0.45 && (game.bag.berry || 0) > 0) { toast('🤖 AUTO: 회복 열매 자동 사용!', 1200); runTurn({ kind: 'heal', key: 'berry' }); return; }
  let best = -1, bestScore = -1;
  me.moves.forEach((m, i) => {
    if (m.pp <= 0) return;
    const mv = MOVES[m.id]; let score = 0;
    if (mv.kind === 'heal') score = hpRatio < 0.55 ? 90 : 0;
    else if (mv.kind === 'buff') score = (me._modTurns > 0 ? 0 : 26);
    else if (mv.kind === 'debuff' || mv.kind === 'soul') score = (foe._modTurns > 0 ? 0 : 24);
    else {
      const mult = typeMult(moveType(mv, me), SPECIES[foe.species].type);
      score = (mv.power || 10) * mult * (mv.hits || 1) * (mv.follow ? 1.45 : 1) * (mv.desperate ? (1 + (1 - hpRatio) * 0.8) : 1) * (mv.randMult ? 1.45 : 1) * (mv.drain ? 1.15 : 1) * (mv.crit ? 1.15 : 1);
    }
    if (score > bestScore) { bestScore = score; best = i; }
  });
  if (best < 0) { runTurn({ kind: 'run' }); return; }
  runTurn({ kind: 'move', index: best });
}
function playerUseMove(mi) {
  if (!battle || battle.phase !== 'moves') return;
  const me = activeC(); const slot = me.moves[mi];
  if (!slot || slot.pp <= 0) { toast('PP가 부족해요!'); return; }
  runTurn({ kind: 'move', index: mi });
}
function playerUseItem(key) {
  if (!battle || battle.phase !== 'bag') return;
  if ((game.bag[key] || 0) <= 0) return;
  const kind = ITEMS[key].kind;
  if (kind === 'ball') runTurn({ kind: 'ball', key });
  else if (kind === 'heal') runTurn({ kind: 'heal', key });
  else if (kind === 'boost') runTurn({ kind: 'boost', key });
  else if (kind === 'pp') runTurn({ kind: 'pp', key });
}
function playerSwitch(idx, forced) {
  const c = game.party[idx]; if (!c || !battle) return;
  if (c.hp <= 0) return;
  if (!forced && (battle.phase !== 'party' || c.uid === battle.activeUid)) return;
  if (forced) { onForcedSwitch(idx); return; }
  runTurn({ kind: 'switch', index: idx });
}
function playerRun() { if (battle && battle.phase === 'menu') runTurn({ kind: 'run' }); }

function decideOrder(pa, me, foe) {
  if (pa.kind !== 'move') return 'player';
  return effSpd(me) >= effSpd(foe) ? 'player' : 'enemy';
}
function pickEnemyMove() {
  const foe = battle.enemy;
  const all = foe.moves.map((m, i) => ({ m, i }));
  const usable = all.filter(x => x.m.pp > 0);
  if (!usable.length) return 0;
  if (battle.enemyBoss || SPECIES[foe.species].boss || (battle.mode === 'arena' && battle.arena.diff >= 2)) {
    const att = activeC();
    const atkType = SPECIES[att.species].type;
    let best = null, bestScore = -1;
    for (const u of usable) {
      const mv = MOVES[u.m.id];
      if (mv.kind === 'heal') { if (foe.hp < bossMaxHp(foe) * 0.4 && Math.random() < 0.75) return u.i; continue; }
      let sc = (mv.power || 16) * typeMult(moveType(mv, foe), atkType);
      if (sc > bestScore) { bestScore = sc; best = u.i; }
    }
    if (best !== null && Math.random() < 0.72) return best;
  }
  return usable[Math.floor(Math.random() * usable.length)].i;
}
function calcDamage(att, def, mv, mtype) {
  const aSt = statsOf(att), dSt = statsOf(def);
  const atk = aSt.atk * (att._atkMod || 1), df = dSt.def * (def._defMod || 1);
  const job = jobIdOf(att), dJob = jobIdOf(def);
  const base = (((2 * att.level / 5 + 2) * mv.power * (atk / Math.max(1, df))) / 8) + 2;
  const mult = typeMult(mtype, SPECIES[def.species].type);
  let stab = (SPECIES[att.species].type === mtype) ? 1.15 : 1;
  if (job === 'mage' && SPECIES[att.species].type === mtype) stab = 1.25;
  const rand = 0.88 + Math.random() * 0.12;
  let critRate = 0.06;
  if (job === 'assassin') critRate = 0.25; else if (job === 'samurai') critRate = 0.20;
  else if (job === 'archer' || job === 'jester') critRate = 0.15;
  if (mv.crit) critRate += mv.crit;
  critRate += bondBonusOf(att).crit;   // v2.2.0: 호감도 Lv.3~5 크리 보너스
  critRate += dexMasteryBonusFor(att).crit;   // v2.3.0: 도감 마스터리 크리 보너스 (20종 +3% ~ 28종 +8%)
  const crit = Math.random() < critRate;
  let dmg = base * mult * stab * rand * (crit ? 1.6 : 1);
  let rm = 1;
  if (mv.randMult) { rm = 0.8 + Math.random() * 1.7; dmg *= rm; }
  if (mv.desperate) { const miss = 1 - att.hp / bossMaxHp(att); dmg *= (1 + miss * 0.9); }
  if (def.status === 'wet') dmg *= 1.15;
  if (def.status === 'curse') dmg *= 1.1;
  if (dJob === 'warrior') dmg *= 0.92;
  if (dJob === 'samurai') dmg *= 0.95;
  if (att.status === 'burn') dmg *= 0.9;
  dmg = Math.max(1, Math.round(dmg));
  return { dmg, mult, crit, rm };
}
function injectDamage(def, dmg) {
  let endured = false, blocked = 0;
  if (def._shield > 0) { blocked = Math.min(def._shield, dmg); def._shield -= blocked; dmg -= blocked; }
  if (dmg > 0 && def.hp - dmg <= 0 && jobIdOf(def) === 'gladiator' && !def._endured) { def._endured = true; def.hp = 1; endured = true; }
  else def.hp = Math.max(0, def.hp - Math.max(0, dmg));
  updateBattleCards();
  return { endured, blocked };
}
async function dealDamage(att, def, mv, mtype, isPlayer) {
  const r = calcDamage(att, def, mv, mtype);
  const ty = TYPES[mtype];
  const defX = isPlayer ? view.w * 0.68 : view.w * 0.29, defY = view.h * (isPlayer ? 0.34 : 0.65);
  if (isPlayer) { battle.anim.eHurt = 0.35; battle.anim.shake = 0.7; } else { battle.anim.pHurt = 0.35; battle.anim.shake = 0.55; }
  sfx('hit');
  const pkind = ty.id === 'fire' ? 'ember' : ty.id === 'electric' ? 'spark' : ty.id === 'grass' ? 'petal' : 'star';
  spawnParts(defX, defY, [ty.deep, ty.soft, '#ffffff'], 12, pkind, 1.1);
  const eff = equipEffect();
  if (eff) spawnParts(defX, defY, EFFECT_BY_ID[eff].colors, 7, pkind, 0.9);
  const res = injectDamage(def, r.dmg);
  if (res.blocked > 0) spawnFloater(defX, defY - 20, '🛡 -' + res.blocked, '#8fb8ff', 0.8);
  spawnFloater(defX, defY - 48, (r.crit ? '급소! ' : '') + r.dmg, r.crit ? '#ffe14d' : r.mult > 1 ? '#ff9a7a' : '#ffffff');
  if (res.endured) await say('불굴의 투혼! 쓰러지지 않았다!', 720);
  if (r.crit) await say('급소에 맞았다!', 480);
  else if (r.rm >= 2.0) await say(`트릭 대성공! 위력 ${r.rm.toFixed(1)}배!`, 620);
  else if (r.rm <= 1.0) await say('트릭이 살짝 어긋났다…', 480);
  return r;
}
async function applyDamageTo(def, dmg, isPlayer) {
  const res = injectDamage(def, dmg);
  const defX = isPlayer ? view.w * 0.68 : view.w * 0.29, defY = view.h * (isPlayer ? 0.34 : 0.65);
  spawnFloater(defX, defY - 44, String(dmg), '#c9b6ff');
  if (res.endured) await say('불굴의 투혼! 쓰러지지 않았다!', 660);
}
async function execStatusMove(isPlayer, att, def, mv) {
  if (mv.kind === 'heal') {
    const mx = bossMaxHp(att); let ratio = mv.healRatio || 0.3;
    if (jobIdOf(att) === 'mage') ratio *= 1.25;
    const before = att.hp; att.hp = Math.min(mx, att.hp + Math.max(1, Math.floor(mx * ratio)));
    sfx('heal');
    const sx = isPlayer ? view.w * 0.29 : view.w * 0.68, sy = view.h * (isPlayer ? 0.65 : 0.34);
    spawnParts(sx, sy, ['#8be17a', '#b8ffd0', '#fff'], 14, 'star', 0.9);
    spawnFloater(sx, sy - 44, '+' + (att.hp - before), '#8be17a');
    await say(`${josa(att.name, '은', '는')} 체력을 ${att.hp - before} 회복했다!`, 720);
  } else if (mv.kind === 'buff') {
    att._defMod = 0.72; modTurns(att, 3);
    const sx = isPlayer ? view.w * 0.29 : view.w * 0.68, sy = view.h * (isPlayer ? 0.65 : 0.34);
    spawnParts(sx, sy, ['#ffd166', '#fff1b8', '#8fb8ff'], 12, 'star', 0.8);
    await say(`${josa(att.name, '은', '는')} 단단하게 몸을 감쌌다! (방어 ↑)`, 720);
  } else if (mv.kind === 'debuff') {
    def._atkMod = 0.8; modTurns(def, 3);
    const sx = isPlayer ? view.w * 0.68 : view.w * 0.29, sy = view.h * (isPlayer ? 0.34 : 0.65);
    spawnParts(sx, sy, ['#d9c7a8', '#b79cff'], 10, 'star', 0.8);
    await say(`${josa(def.name, '은', '는')} 기세가 꺾였다! (공격 ↓)`, 720);
  } else if (mv.kind === 'soul') {
    def._defMod = Math.min(def._defMod || 1, 0.8); def._spdMod = Math.min(def._spdMod || 1, 0.8); modTurns(def, 3);
    if (!def.status) def.status = 'curse';
    battle.anim.shake = 0.4; battle.anim.ghost = 0.8; battle.anim.ghostSide = isPlayer ? 'enemy' : 'player';
    const gx = isPlayer ? view.w * 0.68 : view.w * 0.29, gy = view.h * (isPlayer ? 0.34 : 0.65);
    spawnParts(gx, gy, ['#b79cff', '#7fe8d4', '#e6dcff'], 16, 'star', 1.1);
    await say(`영혼의 속삭임… ${josa(def.name, '은', '는')} 저주에 휩싸였다!`, 800);
  }
  updateBattleCards();
}
async function execItem(kind, key) {
  const me = activeC();
  if ((game.bag[key] || 0) <= 0) return;
  game.bag[key]--;
  if (kind === 'heal') {
    const before = me.hp; me.hp = Math.min(bossMaxHp(me), me.hp + ITEMS[key].heal);
    sfx('heal'); spawnParts(view.w * 0.29, view.h * 0.65, ['#8be17a', '#ff9db5'], 14, 'star', 0.9);
    spawnFloater(view.w * 0.29, view.h * 0.5, '+' + (me.hp - before), '#8be17a');
    await say(`${me.name}에게 ${josa(ITEMS[key].name, '을', '를')} 먹였다! HP가 ${me.hp - before} 회복됐다.`, 760);
  } else if (kind === 'boost') {
    me._atkMod = 1.35; modTurns(me, 3);
    sfx('ok'); spawnParts(view.w * 0.29, view.h * 0.65, ['#ff8a4c', '#ffd166'], 12, 'ember', 0.9);
    await say(`강화약을 썼다! ${me.name}의 공격력이 3턴 동안 올라간다!`, 760);
  } else if (kind === 'pp') {
    const slots = me.moves.filter(m => m.pp < MOVES[m.id].pp);
    const slot = slots.length ? slots[0] : me.moves[0];
    slot.pp = Math.min(MOVES[slot.id].pp, slot.pp + ITEMS[key].pp);
    sfx('ok');
    await say(`${MOVES[slot.id].name}의 PP가 ${ITEMS[key].pp} 회복됐다!`, 720);
  }
  updateBattleCards(); updateHUD();
}
async function execSwitch(idx, silent) {
  const old = activeC(), next = game.party[idx];
  if (!next) return;
  if (!silent) await say(`${old.name}, 돌아와! 가자, ${next.name}!`, 620);
  else await say(`가자, ${next.name}!`, 560);
  battle.activeUid = next.uid;
  resetMods(next);
  spawnParts(view.w * 0.29, view.h * 0.65, ['#ffe58a', '#fff'], 12, 'star', 0.9);
  updateBattleCards();
  await sleep(240);
}
async function execRun() {
  const me = activeC(), foe = battle.enemy;
  if (battle.mode === 'arena') { await say('기권했다… 다음엔 꼭 이기자!', 800); await finishArena(false); return true; }
  if (battle.boss || SPECIES[foe.species].boss) { await say('수호자 앞에서는 도망칠 수 없다!', 760); return false; }
  const chance = clamp(0.55 + (statsOf(me).spd - statsOf(foe).spd) * 0.02, 0.3, 0.9);
  if (Math.random() < chance) { sfx('run'); await say('무사히 도망쳤다!', 700); endBattle('ran'); return true; }
  await say('도망치지 못했다!', 700);
  return false;
}
async function execBall(key) {
  const foe = battle.enemy;
  if ((game.bag[key] || 0) <= 0) return false;
  game.bag[key]--;
  const ball = ITEMS[key];
  await say(`${josa(ball.name, '을', '를')} 던졌다!`, 520);
  sfx('throw');
  const A = battle.anim;
  A.ball = { key, t: 0, phase: 'fly', shake: 0 };
  await sleep(520);
  if (SPECIES[foe.species].boss) {
    A.ball = null;
    await say(`수호자에게는 ${ball.name}이(가) 통하지 않았다!`, 800);
    updateHUD();
    return false;
  }
  const p = catchProb(foe, key);
  const caught = Math.random() < p;
  A.ball.phase = 'absorb'; A.absorb = 1;
  await sleep(420);
  A.ball.phase = 'shake';
  const shakes = caught ? 3 : clamp(Math.round(p * 3.4), 0, 2);
  for (let i = 0; i < Math.max(1, shakes); i++) {
    A.ball.shake = 1; sfx('shake');
    await sleep(430);
    A.ball.shake = 0;
    await sleep(110);
  }
  if (caught) {
    sfx('catch');
    await say(`신난다! ${josa(foe.name, '을', '를')} 잡았다!`, 840);
    A.ball = null; A.absorb = 0;
    await registerCatch(foe);
    endBattle('caught');
    return true;
  }
  A.ball = null; A.absorb = 0;
  sfx('fail');
  await say(`아쉽다! ${josa(foe.name, '이', '가')} 빠져나왔다!`, 800);
  updateHUD();
  return false;
}
async function registerCatch(c) {
  c.hp = Math.max(1, c.hp); c.status = null; resetMods(c); c._shield = 0;
  dexMarkCaught(c.species);
  if (game.party.length < 6) { game.party.push(c); toast(`🎉 ${c.name}이(가) 파티에 합류했다!`, 1800); }
  else { game.box.push(c); toast(`📦 파티가 가득 차서 ${c.name}은(는) 보관함으로 갔다!`, 1800); }
  game.stats.catches++;
  const z = battle ? battle.zone : 'town';
  game.stats.catchesByZone[z] = (game.stats.catchesByZone[z] || 0) + 1;
  onCatchStory(z);
  if (battle && battle.event) completeEventBattle(battle.event);
  checkDexMilestones(); checkHiddenUnlocks();
  updateHUD(); updateQuestChip();
}
async function execMove(isPlayer, moveIdx) {
  const att = isPlayer ? activeC() : battle.enemy;
  const def = isPlayer ? battle.enemy : activeC();
  if (!att || !def || att.hp <= 0 || def.hp <= 0) return;
  const slot = att.moves[moveIdx];
  if (!slot) return;
  const mv = MOVES[slot.id];
  if (att.status === 'paralyze' && Math.random() < 0.25) { await say(`${josa(att.name, '은', '는')} 몸이 저려 움직이지 못했다!`, 760); return; }
  if (att.status === 'confuse' && Math.random() < 0.3) { await say(`${josa(att.name, '은', '는')} 어질어질… 스스로에게 휘둘렸다!`, 760); return; }
  const jesterFree = jobIdOf(att) === 'jester' && Math.random() < 0.2;
  if (!jesterFree) slot.pp = Math.max(0, slot.pp - 1);
  await say(`${att.name}, ${mv.name}!`, 380);
  if (mv.kind && mv.kind !== 'attack') { await execStatusMove(isPlayer, att, def, mv); return; }
  if (Math.random() > (mv.acc ?? 1)) { await say(`${att.name}의 공격은 빗나갔다!`, 700); return; }
  if (isPlayer) battle.anim.pLunge = battle.anim.pLungeDur = 0.28; else battle.anim.eLunge = battle.anim.eLungeDur = 0.28;
  await sleep(180);
  const mtype = moveType(mv, att);
  const hits = mv.hits || 1;
  let totalDmg = 0, lastMult = 1;
  for (let h = 0; h < hits; h++) {
    if (def.hp <= 0) break;
    // 암살자 회피
    if (jobIdOf(def) === 'assassin' && Math.random() < 0.08) { await say(`${josa(def.name, '은', '는')} 그림자처럼 피했다!`, 700); continue; }
    const r = await dealDamage(att, def, mv, mtype, isPlayer);
    totalDmg += r.dmg; lastMult = r.mult;
    if (hits > 1 && def.hp > 0) await sleep(150);
  }
  if (totalDmg <= 0 && hits === 1) return;
  if (lastMult > 1) { sfx('super'); await say('효과가 굉장했다!', 620); }
  else if (lastMult < 1) { sfx('weak'); await say('효과가 별로인 것 같다…', 620); }
  // 꼬마 유령 부르기 추가타
  if (mv.follow && def.hp > 0) {
    await sleep(120);
    spawnParts(isPlayer ? view.w * 0.68 : view.w * 0.29, view.h * (isPlayer ? 0.34 : 0.65), ['#7fe8d4', '#b79cff', '#ffffff'], 14, 'star', 1.1);
    const gd = calcDamage(att, def, Object.assign({}, mv, { power: mv.power * mv.follow, crit: 0, drain: 0, follow: 0, status: null }), mtype);
    await applyDamageTo(def, gd.dmg, isPlayer);
    await say(`${josa(def.name, '에게', '에게')} 꼬마 유령이 껌뻑하고 장난을 쳤다!`, 740);
  }
  // 생기 흡수
  if (mv.drain && totalDmg > 0 && att.hp > 0) {
    const heal = Math.max(1, Math.round(totalDmg * mv.drain));
    const mx = bossMaxHp(att); const before = att.hp;
    att.hp = Math.min(mx, att.hp + heal);
    const got = att.hp - before;
    if (got > 0) {
      spawnFloater(isPlayer ? view.w * 0.29 : view.w * 0.68, view.h * (isPlayer ? 0.5 : 0.2), '+' + got, '#8be17a');
      spawnParts(isPlayer ? view.w * 0.29 : view.w * 0.68, view.h * (isPlayer ? 0.65 : 0.34), ['#8be17a', '#b79cff'], 10, 'star', 0.8);
      await say(`${josa(att.name, '은', '는')} 생기를 ${got} 흡수했다!`, 700);
    }
  }
  // 네크로맨서 패시브
  if (jobIdOf(att) === 'necro' && !mv.follow && def.hp > 0 && Math.random() < 0.15) {
    spawnParts(isPlayer ? view.w * 0.68 : view.w * 0.29, view.h * (isPlayer ? 0.34 : 0.65), ['#7fe8d4', '#b79cff'], 12, 'star', 1);
    const gd = Math.max(1, Math.round(totalDmg * 0.25));
    await applyDamageTo(def, gd, isPlayer);
    await say('꼬마 유령이 슬쩍 장난을 쳤다!', 700);
  }
  // 보호막
  if (mv.shield && att.hp > 0) {
    att._shield = Math.floor(bossMaxHp(att) * mv.shield);
    updateBattleCards();
    await say(`${josa(att.name, '은', '는')} 투혼의 보호막을 두르렀다!`, 700);
  }
  // 상태이상 부여
  if (mv.status && def.hp > 0 && !def.status && Math.random() < (mv.statusChance ?? 0)) {
    const dt = SPECIES[def.species].type;
    const immune = (mv.status === 'burn' && dt === 'fire') || (mv.status === 'paralyze' && dt === 'electric') || (mv.status === 'wet' && dt === 'water');
    if (!immune) { def.status = mv.status; updateBattleCards(); await say(`${josa(def.name, '은', '는')} ${STATUS_INFO[mv.status].name} 상태가 되었다!`, 720); }
  }
  updateBattleCards();
}
async function handleEnemyDown() {
  const foe = battle.enemy;
  if (battle.mode === 'arena' && battle.enemyIdx < battle.enemyParty.length - 1) {
    battle.enemyIdx++;
    battle.enemy = battle.enemyParty[battle.enemyIdx];
    resetMods(battle.enemy);
    sfx('throw');
    await say(`${battle.arena.rival.name}이(가) ${josa(battle.enemy.name, '을', '를')} 내보냈다!`, 780);
    if (battle && battle.phase !== 'over') showMainMenu();
    return true;
  }
  await onEnemyFaint();
  return true;
}
async function afterActionCheck() {
  if (!battle) return true;
  const foe = battle.enemy, me = activeC();
  if (foe.hp <= 0) { await say(`${josa(foe.name, '이', '가')} 쓰러졌다!`, 720); await handleEnemyDown(); return true; }
  if (me.hp <= 0) { await say(`${josa(me.name, '은', '는')} 쓰러졌다!`, 720); await onPlayerFaint(); return true; }
  return false;
}
async function endTurnEffects() {
  if (!battle || battle.phase === 'over') return;
  const foe = battle.enemy, me = activeC();
  for (const [c, isP] of [[me, true], [foe, false]]) {
    if (!c || c.hp <= 0) continue;
    if (c.status === 'burn') {
      const dmg = Math.max(1, Math.floor(bossMaxHp(c) / 16));
      const res = injectDamage(c, dmg);
      spawnFloater(isP ? view.w * 0.29 : view.w * 0.68, view.h * (isP ? 0.52 : 0.26), '-' + dmg, '#ff8a4c');
      await say(`${josa(c.name, '은', '는')} 화상으로 ${dmg} 피해를 입었다!`, 640);
      if (res.endured) await say('불굴의 투혼! 쓰러지지 않았다!', 660);
    }
    if (c._modTurns > 0) { c._modTurns--; if (c._modTurns === 0) { c._atkMod = 1; c._defMod = 1; c._spdMod = 1; } }
  }
  if (!battle || battle.phase === 'over') return;
  if (battle.enemy.hp <= 0) { await say(`${josa(battle.enemy.name, '이', '가')} 쓰러졌다!`, 700); await handleEnemyDown(); return; }
  const m2 = activeC();
  if (m2.hp <= 0) { await say(`${josa(m2.name, '은', '는')} 쓰러졌다!`, 700); await onPlayerFaint(); return; }
}
async function runTurn(pa) {
  if (!battle || battle.phase === 'over') return;
  battle.phase = 'busy'; hideCombatPanels(); promptMsg('…');
  battle.turn++;
  const me0 = activeC();
  if (pa.kind === 'move') {
    const eMoveIdx = pickEnemyMove();
    if (decideOrder(pa, me0, battle.enemy) === 'player') {
      await execMove(true, pa.index); if (await afterActionCheck()) return;
      if (battle && battle.enemy.hp > 0) await execMove(false, eMoveIdx); if (await afterActionCheck()) return;
    } else {
      await execMove(false, eMoveIdx); if (await afterActionCheck()) return;
      if (battle && activeC().hp > 0) await execMove(true, pa.index); if (await afterActionCheck()) return;
    }
  } else if (pa.kind === 'ball') {
    const caught = await execBall(pa.key);
    if (caught || !battle || battle.phase === 'over') return;
    await execMove(false, pickEnemyMove()); if (await afterActionCheck()) return;
  } else if (pa.kind === 'heal' || pa.kind === 'boost' || pa.kind === 'pp') {
    await execItem(pa.kind, pa.key);
    if (battle && battle.phase !== 'over') await execMove(false, pickEnemyMove());
    if (await afterActionCheck()) return;
  } else if (pa.kind === 'switch') {
    await execSwitch(pa.index, false);
    await execMove(false, pickEnemyMove()); if (await afterActionCheck()) return;
  } else if (pa.kind === 'run') {
    const ok = await execRun();
    if (ok || !battle || battle.phase === 'over') return;
    await execMove(false, pickEnemyMove()); if (await afterActionCheck()) return;
  }
  if (!battle || battle.phase === 'over') return;
  await endTurnEffects();
  if (!battle || battle.phase === 'over' || battle.phase === 'forceSwitch') return;
  showMainMenu();
}
async function onPlayerFaint() {
  if (!battle) return;
  const isSoloArena = battle.mode === 'arena' && battle.arena.mode === 'solo';
  const aliveOthers = isSoloArena ? [] : game.party.filter(c => c.uid !== battle.activeUid && c.hp > 0);
  if (!aliveOthers.length) {
    if (battle.mode === 'arena') { await finishArena(false); return; }
    await onBlackout(); return;
  }
  battle.phase = 'forceSwitch';
  showPartyPanel(true);
}
async function onForcedSwitch(idx) {
  const c = game.party[idx]; if (!c || c.hp <= 0 || !battle) return;
  battle.phase = 'busy'; hideCombatPanels(); promptMsg('…');
  await execSwitch(idx, true);
  if (!battle || battle.phase === 'over') return;
  await endTurnEffects();
  if (battle && battle.phase !== 'over' && battle.phase !== 'forceSwitch') showMainMenu();
}
async function gainExpFlow(c, amt) {
  if (!c) return;
  await say(`${josa(c.name, '은', '는')} 경험치 ${amt}을(를) 얻었다!`, 600);
  c.exp += amt;
  let tbUps = 0;
  while (c.level < MAX_LEVEL && c.exp >= expNext(c.level)) {
    c.exp -= expNext(c.level);
    const oldMax = bossMaxHp(c);
    c.level++;
    const newMax = bossMaxHp(c);
    c.hp = Math.min(newMax, c.hp + Math.max(1, newMax - oldMax) + Math.floor(newMax * 0.08));
    sfx('levelup');
    spawnParts(view.w * 0.29, view.h * 0.65, ['#ffe58a', '#fff6b0', '#8be17a'], 18, 'star', 1.2);
    await say(`${josa(c.name, '이', '가')} Lv.${c.level}이(가) 되었다!`, 800);
    for (const [lv, mv] of SPECIES[c.species].learn) { if (lv === c.level) await learnMoveFlow(c, mv); }
    const evo = SPECIES[c.species].evolve;
    if (evo && c.level >= evo.level) await evolveFlow(c);
    tbUps++;
  }
  if (tbUps > 0) { dailyBump('levelup', tbUps); bondAdd(c, BOND_LEVELUP_GAIN * tbUps, {}); }   // v2.2.0: 레벨업 호감도 +3
  updateHUD(); updateBattleCards();
}
async function learnMoveFlow(c, mvId) {
  if (c.moves.some(m => m.id === mvId)) return;
  const mv = MOVES[mvId]; if (!mv) return;
  let oldName = null;
  if (c.moves.length >= 4) {
    let wi = 0, wp = 9999;
    c.moves.forEach((m, i) => { const p = (MOVES[m.id].power || 0) + (MOVES[m.id].kind === 'heal' ? 5 : 0); if (p < wp) { wp = p; wi = i; } });
    oldName = MOVES[c.moves[wi].id].name;
    c.moves[wi] = { id: mvId, pp: mv.pp };
  } else c.moves.push({ id: mvId, pp: mv.pp });
  sfx('ok');
  spawnParts(view.w * 0.29, view.h * 0.6, ['#8fb8ff', '#fff6b0'], 10, 'star', 0.8);
  if (oldName) await say(`${c.name}은(는) ${oldName}을(를) 잊고 「${mv.name}」을(를) 익혔다!`, 820);
  else await say(`새로운 기술 「${mv.name}」을(를) 익혔다!`, 780);
}
async function evolveFlow(c) {
  const sp = SPECIES[c.species]; const evo = sp.evolve; if (!evo) return;
  const oldName = sp.name, to = evo.to; const oldMax = bossMaxHp(c);
  c.species = to; applyCritterName(c); dexMarkCaught(to);
  const newMax = bossMaxHp(c);
  c.hp = Math.min(newMax, c.hp + Math.max(0, newMax - oldMax));
  game.stats.evolutions++;
  sfx('evolve'); flashScreen();
  showBanner('✨ 진화!', `${oldName} → ${c.name}`);
  spawnParts(view.w * 0.29, view.h * 0.65, ['#fff6b0', '#ffd166', '#b79cff', '#8be17a'], 30, 'star', 1.5);
  await sleep(1200);
  await say(`${oldName}은(는) ${SPECIES[to].name}(으)로 진화했다!`, 920);
  for (const [lv, mv] of SPECIES[to].learn) { if (lv <= c.level) await learnMoveFlow(c, mv); }
  $('banner').hidden = true;
  updateHUD(); updateBattleCards();
}
async function onEnemyFaint() {
  if (!battle || battle.phase === 'over') return;
  battle.phase = 'busy'; hideCombatPanels();
  const foe = battle.enemy;
  if (battle.mode === 'arena') { await finishArena(true); return; }
  const me = activeC();
  const isBoss = !!battle.boss;
  const exp = isBoss ? 150 + foe.level * 24 : 18 + foe.level * 12;
  const gold = isBoss ? 280 + foe.level * 14 : 14 + foe.level * 7 + Math.floor(Math.random() * 8);
  addGold(gold);
  sfx('fanfare');
  // 자동 드롭/줍기(자석 루팅): 승리 드롭이 플레이어에게 쏙 빨려 들어온다
  const drops = [{ label: '+' + gold + ' ✦', color: '#ffd166' }];
  if (Math.random() < 0.28) { addItem('berry', 1); drops.push({ label: '+ 회복 열매', color: '#ff8fa3' }); }
  if (Math.random() < 0.12 || isBoss) { addItem('boost', 1); drops.push({ label: '+ 강화약', color: '#ff9a5a' }); }
  if (Math.random() < 0.22 || isBoss) { const sn = isBoss ? 3 : 1; addShard(sn); drops.push({ label: '+ 별빛 조각 ×' + sn, color: '#b79cff' }); }
  // v2.1.2: 수호자(보스) 격파 → 알 확정 드랍 (무한 심층 10층 단위 수호자는 전설 알 · 나머지는 희귀 알)
  let bossEgg = null;
  if (isBoss) {
    bossEgg = (battle.abyssBoss && ((battle.abyssFloor || 0) % 10 === 0)) ? 'legend' : 'rare';
    addEgg(bossEgg, 1);
    drops.push({ label: '+ ' + EGG_INFO[bossEgg].name, color: EGG_INFO[bossEgg].color });
  }
  spawnLootBurst(view.w * 0.68, view.h * 0.34, drops, { x: view.w * 0.29, y: view.h * 0.60 });
  await say(`별가루 ${gold}개를 얻었다!`, 640);
  if (bossEgg) await say(`수호자 격파 보상! 🥚 ${josa(EGG_INFO[bossEgg].name, '을', '를')} 얻었다!`, 820);
  await gainExpFlow(me, exp);
  if (battle.flag) game.flags[battle.flag] = true;
  // v2.3.0: 수호자 격파 → 수호자 2종도 28종 도감 마스터리에 등록
  if (isBoss && SPECIES[foe.species] && SPECIES[foe.species].boss) {
    ensureDexSpecies(false);
    const first = !game.dex.species[foe.species];
    dexMarkCaught(foe.species);
    if (first) toast(`📖 수호자 도감 등록! ${foe.name} — 28종 도감 마스터리에 포함됐어요`, 2200);
  }
  if (battle.seal && !game.seals[battle.seal]) {
    game.seals[battle.seal] = true;
    sfx('fanfare');
    const sealNames = { meadow: '풀숲 인장', crystal: '수정 인장', final: '별빛 인장' };
    showBanner('✦ ' + sealNames[battle.seal] + ' 획득!', battle.seal === 'crystal' ? '수정 기운의 장벽이 열렸어요!' : battle.seal === 'final' ? '도전 완료! 심층 포탈이 열렸어요!' : '별빛 등대가 환하게 빛나요!');
    await sleep(1350);
    $('banner').hidden = true;
  }
  if (battle.flag && battle.flag.startsWith('abyssBoss')) addDiamonds(4, '심층 수호자 격파');
  if (battle.event) completeEventBattle(battle.event);
  advanceMainByFlag();
  checkHiddenUnlocks(); checkDexMilestones();
  // 보스 격파 후 짧은 스토리 연출
  let postDialog = null;
  if (battle.flag === 'bossCave') postDialog = ['대장 두더지 왕', [
    { s: '대장 두더지 왕', t: '쿵… 정말 강하구나! 내가 인장을 숨긴 줄 알았지?' },
    { s: '대장 두더지 왕', t: '사실 꼬마 두더지들이 길 잃을까 봐 내가 지키고 있었어. 미안하구나!' },
    { s: '대장 두더지 왕', t: '이 수정 인장, 네게 맡긴다! 이제 수정 장벽도 활짝 열릴 거야.' },
  ]];
  else if (battle.flag === 'bossFinal') postDialog = ['황금 카피바라 현자', [
    { s: '황금 카피바라 현자', t: '호호… 따뜻한 마음과 단단한 우정, 모두 통과야!' },
    { s: '황금 카피바라 현자', t: '별빛 인장의 진짜 주인은 바로 너로구나.' },
    { s: '황금 카피바라 현자', t: '이제 심층의 문도 열렸어. 언제든 다시 도전하렴!' },
  ]];
  await sleep(180);
  endBattle('win');
  if (postDialog) setTimeout(() => { if (game.state === 'world' && !game.dialog) openDialog(postDialog[0], postDialog[1]); }, 620);
}
async function onBlackout() {
  await say('눈앞이 깜깜해졌다…', 800);
  healAll(game.party);
  endBattle('lose');
  toast('회복의 샘으로 돌아왔다…', 1800);
  setTimeout(() => travelTo({ to: 'town', tx: 4, ty: 4, dir: 'down' }), 420);
}
function endBattle(result) {
  if (!battle) return;
  const idx = game.party.findIndex(c => c.uid === battle.activeUid);
  if (idx > 0 && battle.mode === 'wild') { const [c] = game.party.splice(idx, 1); game.party.unshift(c); }
  game.party.concat(game.box).forEach(c => { delete c._atkMod; delete c._defMod; delete c._spdMod; delete c._modTurns; delete c._shield; delete c._endured; });
  const wasArena = battle.mode === 'arena';
  battle.phase = 'over';
  battle = null;
  fx.parts.length = 0; fx.floaters.length = 0;
  hideBattleUI();
  $('banner').hidden = true;
  if (game.state !== 'transition') game.state = 'world';
  updateHUD(); updateQuestChip();
  autoSave();
  updateHint();
  if (!wasArena) musicSet(zoneMeta(game.zone, game.abyssFloor).music);
  // v1.1.1: 전투 1승 → 부화장 슬롯의 남은 부화 시간을 등급별로 단축!
  if (result === 'win') incubatorBattleWin();
  if (game.auto && game.state === 'world' && !game.dialog) setTimeout(() => { if (game.auto && game.state === 'world' && !battle) autoHuntTick(); }, 700);
}
function updateBattleAnim(dt) {
  if (!battle) return;
  const A = battle.anim, d = dt * battleSpeed;
  if (A.pLunge > 0) A.pLunge = Math.max(0, A.pLunge - d);
  if (A.eLunge > 0) A.eLunge = Math.max(0, A.eLunge - d);
  if (A.pHurt > 0) A.pHurt = Math.max(0, A.pHurt - d);
  if (A.eHurt > 0) A.eHurt = Math.max(0, A.eHurt - d);
  if (A.shake > 0) A.shake = Math.max(0, A.shake - d * 2.4);
  if (A.ghost > 0) A.ghost = Math.max(0, A.ghost - d);
  if (A.ball) A.ball.t += d;
  if (battle.entryT < 1) battle.entryT = Math.min(1, battle.entryT + d * 1.1);
  updateFx(d);
}
async function startBattle(speciesId, level, opts = {}) {
  if (game.state === 'battle' || game.state === 'transition') return;
  if (!game.party.some(c => c.hp > 0)) { toast('파티가 모두 지쳤어요! 회복의 샘에서 회복하세요'); return; }
  closeModal();
  $('dialogBox').hidden = true; $('hintChip').hidden = true;
  const enemy = opts.enemy || createCritter(speciesId, level);
  if (opts.wild) dexMarkSeen(speciesId);
  const enemyParty = opts.enemyParty && opts.enemyParty.length ? opts.enemyParty : [enemy];
  let leadIdx = game.party.findIndex(c => c.hp > 0);
  if (opts.arena && opts.arena.mode === 'solo') leadIdx = 0;
  if (leadIdx < 0) leadIdx = 0;
  const bgKind = opts.bgKind || zoneMeta(game.zone, game.abyssFloor).kind;
  battle = {
    mode: opts.arena ? 'arena' : 'wild', wild: !opts.arena, boss: !!opts.boss, abyssBoss: !!opts.abyssBoss,
    event: opts.event || null, seal: opts.seal || null, flag: opts.flag || null,
    arena: opts.arena || null, zone: game.zone, abyssFloor: game.abyssFloor, bgKind,
    enemyParty, enemyIdx: 0, enemy: enemyParty[0], enemyBoss: !!opts.boss || !!(opts.arena && opts.arena.diff >= 3),
    activeUid: game.party[leadIdx].uid, phase: 'intro', res: null, turn: 0,
    anim: { pLunge: 0, pLungeDur: 0.28, eLunge: 0, eLungeDur: 0.28, pHurt: 0, eHurt: 0, shake: 0, ghost: 0, ghostSide: 'enemy', ball: null, absorb: 0 },
    entryFx: equipEffect(), entryT: 0,
  };
  game.party.forEach(c => { resetMods(c); c._endured = false; });
  enemyParty.forEach(resetMods);
  if (opts.preStun && battle.enemy) { battle.enemy.status = 'paralyze'; battle.enemy.hp = Math.max(1, Math.floor(battle.enemy.hp * 0.8)); battle.preStun = true; }
  if (game.transform) { game.transform = false; updateTransformBtn(); }
  if (game.auto && opts.wild && !opts.event) {
    const esp = SPECIES[enemy.species];
    const caughtYet = !!game.dex.caught[esp.dex];
    const rare = esp.rarity === 'rare' || esp.rarity === 'legend';
    if (battle.boss) { battle.autoHold = true; toast('👑 수호자 등장! AUTO를 잠시 멈췄어요 — 직접 도전해 보세요!', 2800); }
    else if (rare || !caughtYet) { battle.autoHold = true; toast(`✨ ${caughtYet ? '희귀' : '새로운'} 친구 ${enemy.name} 조우! AUTO를 잠시 멈췄어요 — 직접 포획하거나 기술을 골라 보세요!`, 3000); }
  }
  fx.parts.length = 0; fx.floaters.length = 0;
  game.state = 'battle';
  game.pathQueue.length = 0;
  musicSet('battle');
  showBattleUI();
  updateBattleCards();
  sfx(battle.boss ? 'boss' : 'encounter');
  flashScreen();
  if (battle.entryFx) {
    const cols = EFFECT_BY_ID[battle.entryFx].colors;
    spawnParts(view.w * 0.29, view.h * 0.65, cols, 26, battle.entryFx === 'sakura_petal' ? 'petal' : battle.entryFx === 'card_swirl' ? 'card' : 'star', 1.5);
  }
  if (opts.arena) {
    const rv = opts.arena.rival;
    showBanner(opts.arena.mode === 'solo' ? '⚔️ 1:1 개인전' : '🛡️ 파티 팀전', `라이벌 ${rv.name}`);
    await sleep(1000);
    $('banner').hidden = true;
  }
  if (battle.boss) {
    showBanner('⚠ 던전 수호자 출현!', `${battle.enemy.name} Lv.${battle.enemy.level}`);
    await sleep(1300);
    $('banner').hidden = true;
  }
  await sleep(220);
  if (battle.mode === 'wild') {
    if (battle.preStun) { await say(`⚡ 선제 기절! ${josa(battle.enemy.name, '이', '가')} 어질어질하다!`, 900); }
    else if (battle.boss) await say(`${josa(battle.enemy.name, '이', '가')} 앞을 막아섰다!`, 820);
    else await say(`야생의 ${josa(battle.enemy.name, '이', '가')} 나타났다!`, 820);
  } else {
    await say(`${battle.arena.rival.name}의 ${josa(battle.enemy.name, '이', '가')} 승부를 걸어왔다!`, 820);
  }
  if (battle) showMainMenu();
}
function startBossBattle(o) {
  startBattle(o.boss, o.level, { boss: true, seal: o.seal || null, flag: o.flag, bgKind: zoneMeta(game.zone, game.abyssFloor).kind, abyssBoss: !!o.abyss });
}
function startEventBattle(species, level, eventKey) {
  startBattle(species, level, { wild: true, event: eventKey });
}

/* ───────────── 27. 투기장 · 랭킹 ───────────── */
function partyPowerForMode(mode, party) {
  if (mode === 'solo') return critterPower(party[0]);
  return party.reduce((a, c) => a + critterPower(c), 0);
}
function buildRival(mode, diff, myParty) {
  const cfg = ARENA_DIFFS.find(d => d.id === diff) || ARENA_DIFFS[0];
  const lead = myParty[0];
  const seed = hashStr(mode + '|' + diff + '|' + myParty.map(c => c.species + c.level + (c.jobOverride || '')).join(','));
  const rng = mulberry32(seed);
  const size = mode === 'solo' ? 1 : Math.max(1, Math.min(6, myParty.length));
  const pool = DEX_ORDER.slice();
  const leadType = SPECIES[lead.species].type;
  const picks = [];
  for (let i = 0; i < size; i++) {
    let sid = pool[Math.floor(rng() * pool.length)];
    const counters = pool.filter(id => TYPE_BEATS[SPECIES[id].type] === leadType);
    if (i === 0 && diff >= 2 && rng() < 0.6 && counters.length) sid = counters[Math.floor(rng() * counters.length)];
    if (picks.includes(sid)) { const rest = pool.filter(p => !picks.includes(p)); if (rest.length) sid = rest[Math.floor(rng() * rest.length)]; }
    picks.push(sid);
  }
  const avgLv = Math.max(1, Math.round(myParty.reduce((a, c) => a + c.level, 0) / myParty.length));
  const baseLv = clamp(Math.round(avgLv * cfg.levelFactor), 2, 60);
  const lvs = picks.map(() => clamp(baseLv + (rng() < 0.3 ? 1 : 0), 2, 60));
  const myPower = partyPowerForMode(mode, myParty);
  const target = myPower * cfg.mult;
  const makeTeam = () => picks.map((s, i) => createCritter(s, lvs[i], { noUid: true }));
  let team = makeTeam();
  const sum = (t) => t.reduce((a, c) => a + critterPower(c), 0);
  let p = sum(team), guard = 0;
  while (p < target * 0.88 && guard++ < 20) { for (let i = 0; i < lvs.length; i++) if (lvs[i] < 60) lvs[i]++; team = makeTeam(); p = sum(team); }
  while (p > target * 1.16 && guard++ < 40) { for (let i = 0; i < lvs.length; i++) if (lvs[i] > 2) lvs[i]--; team = makeTeam(); p = sum(team); }
  const nm = ARENA_NAMES[Math.floor(rng() * ARENA_NAMES.length)];
  const name = mode === 'solo' ? nm : (nm + ' ' + ['팀', '원정대', '결사대', '전대'][Math.floor(rng() * 4)]);
  return { name, mode, diff: cfg.id, team, power: p, leadSpecies: picks[0] };
}
function arenaPreview(mode, diff) {
  const key = mode + ':' + diff + ':' + game.party.map(c => c.species + ':' + c.level + ':' + (c.jobOverride || '')).join(',');
  if (!game._arenaPrev) game._arenaPrev = {};
  if (!game._arenaPrev[key]) game._arenaPrev[key] = buildRival(mode, diff, game.party);
  return game._arenaPrev[key];
}
function arenaRank(mode) {
  const myRp = game.arena[mode].rp;
  return 1 + RANK_RIVALS[mode].filter(r => r.rp > myRp).length;
}
function startArenaBattle(mode, diff) {
  const rec = game.arena[mode];
  if (!game.party.some(c => c.hp > 0)) { toast('파티가 모두 지쳤어요! 회복의 샘에 들러 주세요'); return; }
  if (mode === 'solo' && game.party[0].hp <= 0) { toast('대표 파트너가 지쳤어요! 먼저 회복하세요'); return; }
  const rival = arenaPreview(mode, diff);
  let enemyParty;
  if (mode === 'solo') enemyParty = [createCritter(rival.team[0].species, rival.team[0].level)];
  else enemyParty = rival.team.map(c => createCritter(c.species, c.level));
  closeModal();
  startBattle(enemyParty[0].species, enemyParty[0].level, {
    enemyParty, bgKind: 'arena',
    arena: { mode, diff, rival: { name: rival.name, power: rival.power, diff, lead: rival.leadSpecies } },
  });
}
function applyArenaResult(win, A) {
  const rec = game.arena[A.mode], cfg = ARENA_MODES[A.mode];
  const i = clamp((A.diff || 1) - 1, 0, 2);
  const beforeIdx = tierIndexOf(rec.rp);
  let rpDelta, coinsDelta = 0, goldDelta = 0;
  if (win) {
    rpDelta = cfg.rp[i]; coinsDelta = cfg.coins[i]; goldDelta = cfg.gold[i];
    rec.wins++; rec.rp += rpDelta; if (rec.rp > rec.best) rec.best = rec.rp;
    addCoins(coinsDelta); addGold(goldDelta); game.stats.arenaWins++;
    sfx('coin');
  } else {
    rpDelta = -Math.min(cfg.loss[i], rec.rp); rec.losses++; rec.rp = Math.max(0, rec.rp + rpDelta);
    game.stats.arenaLosses++;
  }
  const afterIdx = tierIndexOf(rec.rp);
  const tierUp = afterIdx > beforeIdx;
  const tierName = TIERS[afterIdx].name;
  dailyBump('arena', 1);
  let diamonds = 0;
  if (tierUp) { diamonds = TIER_UP_DIA[afterIdx] || 5; addDiamonds(diamonds, `시즌 1 티어 승급 (${tierName})`); sfx('levelup'); }
  updateQuestChip(); updateHUD();
  return { win, rpDelta, coinsDelta, goldDelta, rp: rec.rp, tierUp, tierName, diamonds, rank: arenaRank(A.mode) };
}
async function finishArena(win) {
  if (!battle || battle.mode !== 'arena') return;
  const A = battle.arena;
  battle.phase = 'busy'; hideCombatPanels();
  const res = applyArenaResult(win, A);
  if (win) {
    sfx('fanfare');
    spawnLootBurst(view.w * 0.68, view.h * 0.34, [
      { label: '+' + res.goldDelta + ' ✦', color: '#ffd166' },
      { label: '+' + res.coinsDelta + ' 명예 코인', color: '#ffcf3c' },
      { label: 'RP +' + res.rpDelta, color: '#8be17a' },
    ], { x: view.w * 0.29, y: view.h * 0.60 });
    await say(`라이벌 ${josa(A.rival.name, '을', '를')} 이겼다!`, 880);
    await say(`RP +${res.rpDelta} · 명예 코인 +${res.coinsDelta} · 별가루 +${res.goldDelta}`, 1150);
    if (res.tierUp) { showBanner('🎉 티어 승급!', `${res.tierName} 달성!`); await sleep(1250); $('banner').hidden = true; }
  } else {
    sfx('fail');
    await say('아쉽게도 패배했다…', 820);
    await say(`RP ${res.rpDelta} (현재 ${res.rp} RP · ${res.tierName})`, 950);
  }
  checkHiddenUnlocks();
  const info = { win, mode: A.mode, ...res, rival: A.rival.name };
  game._lastArena = info;
  endBattle(win ? 'win' : 'arena');   // v1.1.1: 투기장 승리도 부화 시간 단축에 포함
  const modeName = ARENA_MODES[A.mode].name;
  toast(`${win ? '🏆 승리' : '💧 패배'} · ${modeName} ${res.rp} RP · ${res.tierName} · ${res.rank}위`, 2400);
}

/* ───────────── 28. 스토리 · 퀘스트 · 히든 직업 ───────────── */
function mainQuest() { return MAIN_QUESTS[game.story.idx] || null; }
function mainProgress() {
  const q = mainQuest(); if (!q) return { prog: 1, target: 1 };
  switch (q.id) {
    case 'm0': return { prog: game.flags.talkedMayor ? 1 : 0, target: 1 };
    case 'm1': return { prog: Math.min(1, game.story.counters.catchMeadow || 0), target: 1 };
    case 'm2': return { prog: game.flags.ch1_raccoon ? 1 : 0, target: 1 };
    case 'm3': return { prog: game.flags.ch1_fox ? 1 : 0, target: 1 };
    case 'm4': return { prog: game.flags.moleHelped ? 1 : 0, target: 1 };
    case 'm5': return { prog: game.flags.bossCave ? 1 : 0, target: 1 };
    case 'm6': return { prog: game.flags.bossFinal ? 1 : 0, target: 1 };
    case 'm7': return { prog: game.flags.ending ? 1 : 0, target: 1 };
  }
  return { prog: 0, target: 1 };
}
function completeMainStep(expectId) {
  const q = mainQuest(); if (!q) return false;
  if (expectId && q.id !== expectId) return false;
  const was = q.id;
  game.story.idx++;
  sfx('fanfare');
  const next = mainQuest();
  // 배너 → 보상 토스트 순서
  const chapterBanners = {
    m1: ['제1장 · 이슬 풀숲', '첫 친구를 포획하고 흔적을 조사하자'],
    m4: ['제2장 · 수정 동굴', '길 잃은 두더지를 돕고 수호자를 만나자'],
    m6: ['제3장 · 별빛 연못 유적', '황금 카피바라 현자의 시험을 통과하자'],
    m7: ['세 인장을 모두 모았다!', '촌장님께 보고하러 가자'],
  };
  if (next && chapterBanners[next.id]) { showBanner(chapterBanners[next.id][0], chapterBanners[next.id][1]); }
  grantReward(q.reward);
  if (was === 'm3') toast('✦ 풀숲 인장을 손에 넣었다!', 2200);
  if (was === 'm5') toast('✦ 수정 인장을 손에 넣었다!', 2200);
  if (was === 'm6') toast('✦ 별빛 인장 완성! 도전 완료!', 2200);
  checkDexMilestones(); checkHiddenUnlocks();
  updateQuestChip(); updateHUD(); updateModalCur();
  autoSave();
  return true;
}
function completeEventBattle(key) {
  if (key === 'ch1_raccoon') {
    if (game.flags.ch1_raccoon) return;
    game.flags.ch1_raccoon = true;
    if (game.story.idx === 2) completeMainStep('m2');
    setTimeout(() => { if (game.state === 'world' && !game.dialog) openDialog('라쿤', [
      { s: '라쿤', t: '히히, 미안! 장난이 조금 심했지? 사실 난 그냥 친구가 되고 싶었어!' },
      { s: '라쿤', t: '풀숲 동쪽에 사막여우가 인장 조각을 물고 갔어. 내가 도와줄게!' },
    ]); }, 700);
  } else if (key === 'ch1_fox') {
    if (game.flags.ch1_fox) return;
    game.flags.ch1_fox = true;
    if (!game.seals.meadow) game.seals.meadow = true;
    if (game.story.idx === 3) completeMainStep('m3');
    setTimeout(() => { if (game.state === 'world' && !game.dialog) openDialog('사막여우', [
      { s: '사막여우', t: '하핫, 들켰다! 인장 조각은 사실 장난으로 가져온 거야.' },
      { s: '사막여우', t: '자, 풀숲 인장! 동굴 쪽이 수상하던데 가 볼래? 내가 알려 줄게.' },
    ]); }, 700);
  }
  autoSave(); updateQuestChip();
}
function advanceMainByFlag() {
  if (game.flags.bossCave && game.story.idx === 5) completeMainStep('m5');
  if (game.flags.bossFinal && game.story.idx === 6) completeMainStep('m6');
}
function onCatchStory(zone) {
  if (zone === 'meadow') {
    game.story.counters.catchMeadow = (game.story.counters.catchMeadow || 0) + 1;
    if (game.story.idx === 1) completeMainStep('m1');
  }
  updateQuestChip();
}
function sideProgress(sid) {
  switch (sid) {
    case 's1': return game.story.counters.boughtBallNormal || 0;
    case 's2': return game.arena.solo.wins;
    case 's3': return (game.equip.costume && game.owned.costume[game.equip.costume]) ? 1 : 0;
    case 's4': return dexCaughtCount();
  }
  return 0;
}
function checkDexMilestones() {
  const c = dexCaughtCount();
  for (const [need, dia] of [[8, 5], [16, 8], [24, 15]]) {
    const key = 'dexms:' + need;
    if (c >= need && !game.flags[key]) { game.flags[key] = true; addDiamonds(dia, '도감 ' + need + '종 달성'); sfx('fanfare'); }
  }
}
function hiddenProgress(id) {
  if (id === 'samurai') {
    const w = game.arena.solo.wins, boss = !!game.flags.bossCave;
    return { done: w >= 3 || boss, cur: Math.min(3, w), target: 3, pct: boss ? 1 : Math.min(1, w / 3), text: `1:1 개인전 ${Math.min(3, w)}/3승` + (boss ? ' · 수정 동굴 수호자 ✓' : ' 또는 수정 동굴 수호자 격파') };
  }
  if (id === 'jester') {
    const c = dexCaughtCount(), b = game.story.counters.shopBuys || 0;
    return { done: c >= 10 || b >= 3, cur: Math.min(10, c), target: 10, pct: Math.max(Math.min(1, c / 10), Math.min(1, b / 3)), text: `야생 친구 ${Math.min(10, c)}/10종 포획 또는 상점 ${Math.min(3, b)}/3회 이용` };
  }
  if (id === 'gladiator') {
    const w = game.arena.team.wins, r = !!game.flags.visitedRuins;
    return { done: w >= 3 || r, cur: Math.min(3, w), target: 3, pct: r ? 1 : Math.min(1, w / 3), text: `파티 팀전 ${Math.min(3, w)}/3승` + (r ? ' · 별빛 연못 유적 입장 ✓' : ' 또는 별빛 연못 유적 입장') };
  }
  return { done: false, cur: 0, target: 1, pct: 0, text: '' };
}
function checkHiddenUnlocks() {
  let any = false;
  for (const id of Object.keys(HIDDEN_JOBS)) {
    if (game.hiddenUnlocked[id]) continue;
    if (hiddenProgress(id).done) {
      game.hiddenUnlocked[id] = true; any = true;
      sfx('fanfare');
      toast(`🎉 히든 직업 「${HIDDEN_JOBS[id].name}」 해금! 파티 창에서 전직할 수 있어요`, 2600);
      if (!game._hiddenQueue) game._hiddenQueue = [];
      game._hiddenQueue.push(id);
    }
  }
  if (any) { updateHUD(); autoSave(); }
  if (game._hiddenQueue && game._hiddenQueue.length && (game.state === 'world')) {
    const id = game._hiddenQueue.shift();
    const hj = HIDDEN_JOBS[id];
    showBanner(`${hj.icon} 히든 직업 해금!`, `${hj.name} — ${hj.costume ? '전용 아바타·오라 해금' : ''}`);
  }
}
function changeJob(uid, jobId) {
  const c = game.party.find(x => x.uid === uid) || game.box.find(x => x.uid === uid);
  if (!c) return false;
  const orig = SPECIES[c.species].job;
  if (!jobId || jobId === orig) { c.jobOverride = null; }
  else if (HIDDEN_JOBS[jobId]) {
    if (!game.hiddenUnlocked[jobId]) { toast('아직 해금되지 않은 히든 직업이에요'); return false; }
    c.jobOverride = jobId;
    const sig = HIDDEN_JOBS[jobId].sig;
    if (!c.moves.some(m => m.id === sig)) {
      if (c.moves.length < 4) c.moves.push({ id: sig, pp: MOVES[sig].pp });
      else {
        let wi = 0, wp = 9999;
        c.moves.forEach((m, i) => { const p = MOVES[m.id].power || 0; if (p < wp) { wp = p; wi = i; } });
        c.moves[wi] = { id: sig, pp: MOVES[sig].pp };
      }
    }
    toast(`직업 변경: ${jobOf(c).icon} ${jobOf(c).name} — 시그니처 「${MOVES[sig].name}」`);
  } else return false;
  sfx('ok'); updateHUD(); updateQuestChip(); autoSave();
  return true;
}

function talkMayor(o) {
  const idx = game.story.idx;
  if (idx === 0) {
    openDialog(o.name, [
      { s: '촌장 할아버지', t: '오늘도 평화롭구나… 어? 아기 오리너구리! 마침 잘 왔어.' },
      { s: '촌장 할아버지', t: '마을 등대를 밝히던 「별빛 인장」 세 개가 어젯밤에 흩어져 버렸지 뭐야. 풀숲, 수정 동굴, 별빛 연못 유적에 하나씩!' },
      { s: '촌장 할아버지', t: '풀숲에선 라쿤이 장난을 치고, 동굴에선 두더지들이 길을 잃고, 연못에선 현자가 잠에서 깨어났다더군.' },
      { s: '촌장 할아버지', t: '이 우정 구슬을 가져가렴. 파트너 아기 오리너구리와 함께 별빛 등대를 다시 밝혀 주겠니?' },
    ], { onEnd: () => { game.flags.talkedMayor = true; completeMainStep('m0'); showBanner('프롤로그 완료', '이슬 풀숲으로 떠나 보자!'); } });
  } else if (idx === 7) {
    if (game.seals.meadow && game.seals.crystal && game.seals.final && !game.flags.ending) {
      openDialog(o.name, [
        { s: '촌장 할아버지', t: '별빛 등대가 다시 환하게 빛나는구나! 정말 해냈어!' },
        { s: '촌장 할아버지', t: '풀숲·수정·별빛 인장을 모두 되찾았으니, 이 마을의 주인공은 바로 너란다.' },
        { s: '촌장 할아버지', t: '투기장·도감 24종·히든 직업·무한 심층… 모험은 이제부터가 진짜야. 자, 축제를 시작하자!' },
      ], { onEnd: () => {
        game.flags.ending = true; completeMainStep('m7');
        showBanner('🎉 엔딩 · 별빛 등대 축제!', '모든 이야기를 완료했어요! 자유 모험 시작!', 2600);
        sfx('fanfare');
        const p = game.player; ['#ffd166', '#ff8fa3', '#8be17a', '#6fc3ff', '#c58bff'].forEach((c, i) => setTimeout(() => spawnWorldSparkle(p.px + (i - 2) * 14, p.py - 10, c), i * 120));
      } });
    } else openDialog(o.name, [{ s: '촌장 할아버지', t: '세 인장이 모두 모이면 다시 오렴. 별빛 등대가 기다리고 있단다.' }]);
  } else {
    const hints = {
      1: '풀숲(,)을 걸으면 야생 친구가 나타난단다. 우정 구슬로 한 마리 잡아 보렴!',
      2: '풀숲 서쪽에 수상한 발자국이 보였어. 라쿤이 장난치고 있단다.',
      3: '풀숲 동쪽에도 수상한 흔적이 있단다. 사막여우가 인장 조각을 물고 갔지.',
      4: '수정 동굴 1층에 길 잃은 두더지가 있단다. 발판 두 개로 수정 문을 열어 주렴.',
      5: '수정 동굴 3층의 대장 두더지 왕을 설득해 수정 인장을 되찾아 오렴.',
      6: '별빛 연못 유적의 황금 카피바라 현자가 마지막 시험을 기다린단다.',
    };
    openDialog(o.name, [hints[idx] || '힘내렴! 별빛 등대는 네 곁에 있단다.']);
  }
}
function talkMoleLost(o) {
  const idx = game.story.idx;
  if (idx < 4) { openDialog(o.name, [{ s: '길 잃은 두더지', t: '으앙… 수정 문이 닫혀서 2층 집에 못 가요!' }, { s: '길 잃은 두더지', t: '발판 두 개를 밟으면 문이 열린대요. 도와주세요!' }]); return; }
  if (idx === 4) {
    if (game.flags.moleHelped) { openDialog(o.name, [{ s: '길 잃은 두더지', t: '대장님은 사실 외로워서 장난을 치시는 거예요… 부탁해요!' }]); return; }
    if (!game.flags['gate:cave1:g1']) { openDialog(o.name, [{ s: '길 잃은 두더지', t: '수정 문이 아직 닫혀 있어요! 1층 구석구석의 발판 두 개를 밟아 주세요!' }]); return; }
    openDialog(o.name, [
      { s: '길 잃은 두더지', t: '와아! 수정 문이 열렸어요! 정말 고마워요!' },
      { s: '길 잃은 두더지', t: '3층의 대장님이 요즘 삐쳐 계세요. "내 수정 인장은 못 가져가!" 하시면서… 말로 잘 달래 주세요!' },
    ], { onEnd: () => { game.flags.moleHelped = true; completeMainStep('m4'); } });
    return;
  }
  openDialog(o.name, [{ s: '길 잃은 두더지', t: '고마워요! 덕분에 집에 갈 수 있었어요.' }]);
}
function talkArenaStaff(o) {
  const st = game.story.side.s2;
  if (st === 0) {
    openDialog(o.name, ['여기가 민트 마을 투기장이에요! 1:1 개인전과 파티 팀전이 있지요.', '1:1 개인전에서 1승만 거두면 명예 코인을 드릴게요! 도전해 볼래요?'], { onEnd: () => { game.story.side.s2 = 1; toast('📜 서브 퀘스트 수락: ' + SIDE_QUESTS[1].title); updateQuestChip(); autoSave(); openMenu('arena'); } });
  } else if (st === 1 && game.arena.solo.wins >= 1) {
    openDialog(o.name, ['우와, 1:1 개인전 첫 승리! 약속한 보상을 드릴게요!'], { onEnd: () => { game.story.side.s2 = 2; grantReward(SIDE_QUESTS[1].reward); updateQuestChip(); autoSave(); openMenu('arena'); } });
  } else if (st === 1) {
    openDialog(o.name, ['아직 1:1 개인전 승리가 없네요! 메뉴의 대전 탭에서 도전해 보세요.'], { onEnd: () => openMenu('arena') });
  } else openDialog(o.name, ['투기장은 언제나 열려 있어요! 시즌 1 랭킹 보드에도 도전해 보세요!'], { onEnd: () => openMenu('arena') });
}
function talkSideNpc(o, sid) {
  const q = SIDE_QUESTS.find(x => x.id === sid); const st = game.story.side[sid];
  if (st === 0) {
    const intro = {
      s1: ['어서 오세요! 상점에서 우정 구슬을 하나만 사 보시겠어요?', '사 주시면 별가루와 회복 열매를 드릴게요!'],
      s3: ['아침 산책 나왔니? 요즘 아바타 상점이 인기란다.', '메뉴의 상점 탭에서 코스튬을 사서 한 번 착용해 보렴. 별빛 다이아를 선물로 줄게!'],
      s4: ['도감을 5종까지 모아 보는 건 어때? 도감은 메뉴에서 볼 수 있어!', '5종을 모아 오면 별빛 다이아를 선물할게!'],
    }[sid] || [q.title];
    openDialog(o.name, intro, { onEnd: () => { game.story.side[sid] = 1; toast('📜 서브 퀘스트 수락: ' + q.title); updateQuestChip(); autoSave(); } });
    return;
  }
  if (st === 1) {
    const prog = sideProgress(sid), target = q.target || 1;
    if (prog >= target) {
      const lines = {
        s1: '우정 구슬을 샀네요! 고마워요. 약속한 보상이에요!',
        s3: '우와, 정말 멋지게 착용했구나! 별빛 다이아를 줄게!',
        s4: '도감 ' + dexCaughtCount() + '종이나 모았구나! 정말 대단해!',
      };
      openDialog(o.name, [lines[sid] || '완료했구나! 보상이야!'], { onEnd: () => { game.story.side[sid] = 2; grantReward(q.reward); updateQuestChip(); autoSave(); } });
    } else {
      const need = {
        s1: '아직 우정 구슬을 안 샀네요! 잡화 상점 문 앞에서 A를 눌러 사 보세요. (' + prog + '/' + target + ')',
        s3: '메뉴 상점 탭에서 코스튬을 산 뒤 「착용」을 눌러 보세요. (' + prog + '/' + target + ')',
        s4: '도감 진행: ' + prog + '/' + target + '종. 풀숲이나 마을 풀밭에서 친구를 모아 보세요!',
      };
      openDialog(o.name, [need[sid] || '진행 중이에요.']);
    }
    return;
  }
  const chat = {
    clerk: ['어서 오세요! 좋은 물건이 많이 있어요.'],
    guide: ['투기장과 상점은 메뉴(B)에서도 언제든 열 수 있단다.'],
    kid: ['히든 직업도 있다던데… 조건을 달성하면 파티 창에서 전직할 수 있대!'],
  }[o.id] || ['오늘도 좋은 하루 보내!'];
  openDialog(o.name, chat);
}
function npcTalk(o) {
  if (o.id === 'mayor') return talkMayor(o);
  if (o.id === 'moleLost') return talkMoleLost(o);
  if (o.id === 'arenaStaff') return talkArenaStaff(o);
  const sid = { clerk: 's1', guide: 's3', kid: 's4' }[o.id];
  if (sid) return talkSideNpc(o, sid);
  openDialog(o.name || '마을 친구', o.lines || ['안녕!']);
}
function updateQuestChip() {
  const el = $('questChip'); if (!el) return;
  const q = mainQuest();
  let txt;
  if (!q) txt = '📜 모든 이야기 완료! 자유 모험 중';
  else { const p = mainProgress(); txt = `📜 ${q.tracker} (${p.prog}/${p.target})`; }
  const readySide = SIDE_QUESTS.filter(s => game.story.side[s.id] === 1 && sideProgress(s.id) >= (s.target || 1)).length;
  if (readySide > 0) txt += ` · ❗보상 ${readySide}`;
  $('questChipText').textContent = txt;
}

/* ───────────── 29. 별빛 다이아 상점 (아바타 · 특수효과) ───────────── */
function buyCostume(id) {
  const c = COSTUME_BY_ID[id]; if (!c) return;
  if (c.hidden && c.job && !game.hiddenUnlocked[c.job]) { toast('🔒 히든 직업 「' + (HIDDEN_JOBS[c.job] ? HIDDEN_JOBS[c.job].name : '') + '」 해금 필요'); return; }
  if (game.owned.costume[id]) { equipToggle('costume', id); return; }
  if (game.diamonds < c.price) { toast('별빛 다이아가 부족해요! (필요 ' + c.price + ')'); return; }
  game.diamonds -= c.price; game.owned.costume[id] = true;
  sfx('coin'); toast(`🛍️ 「${c.name}」 구매 완료! 착용해 보세요`);
  equipToggle('costume', id);
}
function buyEffect(id) {
  const e = EFFECT_BY_ID[id]; if (!e) return;
  if (e.hidden && e.id) {
    const jobMap = { sakura_blade: 'samurai', card_swirl: 'jester', arena_flame: 'gladiator' };
    if (jobMap[e.id] && !game.hiddenUnlocked[jobMap[e.id]]) { toast('🔒 히든 직업 「' + HIDDEN_JOBS[jobMap[e.id]].name + '」 해금 필요'); return; }
  }
  if (game.owned.effect[id]) { equipToggle('effect', id); return; }
  if (game.diamonds < e.price) { toast('별빛 다이아가 부족해요! (필요 ' + e.price + ')'); return; }
  game.diamonds -= e.price; game.owned.effect[id] = true;
  sfx('coin'); toast(`✨ 「${e.name}」 구매 완료! 착용해 보세요`);
  equipToggle('effect', id);
}
function equipToggle(slot, id) {
  if (!game.owned[slot][id]) return;
  if (game.equip[slot] === id) { game.equip[slot] = null; toast('착용을 해제했어요'); }
  else { game.equip[slot] = id; toast('착용 완료: ' + (slot === 'costume' ? COSTUME_BY_ID[id].name : EFFECT_BY_ID[id].name)); }
  sfx('ok');
  updateHUD(); updateQuestChip(); autoSave();
  if (game.state === 'menu') renderMenu();
}
function buyHonorItem(key) {
  const item = HONOR_SHOP.find(h => h.key === key); if (!item) return;
  if (game.coins < item.cost) { toast('명예 코인이 부족해요! (필요 ' + item.cost + ')'); return; }
  game.coins -= item.cost; addItem(key, 1);
  sfx('coin'); toast(`🪙 ${item.name} 교환 완료!`);
  updateHUD(); updateModalCur(); if (game.state === 'menu') renderMenu(); autoSave();
}
function useBagItem(key) {
  const it = ITEMS[key]; if (!it) return;
  if (it.kind === 'charm') { useCharm(); return; }
  const lead = game.party[0]; if (!lead) return;
  if ((game.bag[key] || 0) <= 0) return;
  if (it.kind === 'heal') {
    const mx = bossMaxHp(lead);
    if (lead.hp >= mx) { toast(lead.name + '은(는) 이미 기력이 넘쳐요!'); return; }
    game.bag[key]--; lead.hp = Math.min(mx, lead.hp + it.heal);
    sfx('heal'); toast(`${lead.name}의 HP가 ${it.heal} 회복됐어요!`);
  } else if (it.kind === 'exp') {
    if (lead.level >= MAX_LEVEL) { toast('이미 만렙(Lv.' + MAX_LEVEL + ')이에요! 환생으로 ★초월에 도전해 보세요!'); return; }
    game.bag[key]--;
    lead.exp += it.exp; sfx('levelup');
    let ups = 0;
    while (lead.level < MAX_LEVEL && lead.exp >= expNext(lead.level)) {
      lead.exp -= expNext(lead.level); const oldMax = bossMaxHp(lead); lead.level++;
      const newMax = bossMaxHp(lead); lead.hp = Math.min(newMax, lead.hp + (newMax - oldMax));
      for (const [lv, mv] of SPECIES[lead.species].learn) if (lv === lead.level) addMoveSilent(lead, mv);
      const evo = SPECIES[lead.species].evolve;
      if (evo && lead.level >= evo.level) { lead.species = evo.to; lead.name = SPECIES[evo.to].name; dexMarkCaught(evo.to); game.stats.evolutions++; }
      ups++;
    }
    toast(`🍬 경험치 사탕! ${lead.name} 경험치 +${it.exp}${ups ? ' · Lv.' + lead.level + ' 달성!' : ''}`, 2200);
    if (ups) dailyBump('levelup', ups);
  } else if (it.kind === 'stat') {
    game.bag[key]--;
    lead.bonus = lead.bonus || { hp: 0, atk: 0, def: 0 };
    const oldMax = bossMaxHp(lead);
    lead.bonus.hp += 8; lead.bonus.atk += 2; lead.bonus.def += 2;
    const newMax = bossMaxHp(lead); lead.hp = Math.min(newMax, lead.hp + (newMax - oldMax));
    sfx('levelup');
    toast(`💪 ${lead.name} 영구 강화! 최대HP+8 · 공격+2 · 방어+2`, 2200);
  } else { toast('전투 중에만 사용할 수 있어요!'); return; }
  updateHUD(); updateQuestChip(); if (game.state === 'menu') renderMenu(); autoSave();
}

/* ───────────── 30. 캔버스 뷰 · 렌더 루프 ───────────── */
const view = { w: 390, h: 600, dpr: 2, canvas: null, ctx: null };
const cam = { x: 0, y: 0 };

function initTrail(px, py, dir) {
  const v = DIRV[dir] || [0, 1];
  const tr = [[px, py]];
  for (let i = 1; i <= 12; i++) tr.push([px - v[0] * 5 * i, py - v[1] * 5 * i]);
  return tr;
}
function setupCanvas() {
  view.canvas = $('cv'); view.ctx = view.canvas.getContext('2d');
  const stage = $('stage');
  const doResize = () => {
    const r = stage.getBoundingClientRect();
    view.w = Math.max(120, Math.round(r.width)); view.h = Math.max(120, Math.round(r.height));
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    view.canvas.width = Math.round(view.w * view.dpr); view.canvas.height = Math.round(view.h * view.dpr);
    view.ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  };
  doResize();
  if (window.ResizeObserver) new ResizeObserver(doResize).observe(stage);
  else window.addEventListener('resize', doResize);
  if (!view.canvas._boundTap) {
    view.canvas._boundTap = true;
    view.canvas.addEventListener('pointerdown', (e) => {
      if (game.state === 'battle') { advanceMessage(); return; }
      if (game.state === 'world') { joyStart(e); }   // v1.1.1: 드래그 = 조이스틱 이동 · 짧은 탭 = 기존 탭 이동
    });
  }
}
function npcMarkerFor(o) {
  if (o.type !== 'npc') return null;
  if (o.id === 'mayor') return (game.story.idx === 0 || (game.story.idx === 7 && !game.flags.ending)) ? '!' : null;
  if (o.id === 'moleLost') return (game.story.idx === 4 && !game.flags.moleHelped) ? (game.flags['gate:cave1:g1'] ? '?' : '!') : null;
  if (o.id === 'arenaStaff') { const st = game.story.side.s2; if (st === 0) return '!'; if (st === 1 && game.arena.solo.wins >= 1) return '?'; return null; }
  const sid = { clerk: 's1', guide: 's3', kid: 's4' }[o.id];
  if (sid) {
    const st = game.story.side[sid]; const q = SIDE_QUESTS.find(s => s.id === sid);
    if (st === 0) return '!';
    if (st === 1 && sideProgress(sid) >= (q.target || 1)) return '?';
  }
  return null;
}
function drawNpcMarkers(ctx, rt, t) {
  for (const o of rt.objects) {
    const m = npcMarkerFor(o); if (!m) continue;
    const x = o.x * TILE + 24, y = o.y * TILE - 20 + Math.sin(t * 4 + o.x) * 3;
    cEll(ctx, x, y, 11.5, 11.5, m === '!' ? '#ffd166' : '#8be17a', { lw: 2.6 });
    ctx.fillStyle = OL; ctx.font = 'bold 16px Jua, Pretendard'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(m, x, y + 1.5);
  }
}
function drawExitGuide(ctx, rt, t) {
  // v1.1.1: 민트 마을 → 이슬 풀숲 출구에 한눈에 보이는 말풍선 안내 (수동 플레이 동선)
  if (rt.zone !== 'town') return;
  const ex = rt.objects.find(o => o.type === 'exit' && o.to === 'meadow'); if (!ex) return;
  const x = ex.x * TILE + 24, y = ex.y * TILE + 24;
  const bob = Math.sin(t * 4) * 3;
  ctx.save();
  ctx.globalAlpha = 0.82 + Math.sin(t * 5) * 0.12;
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(x, y + 2, 20 + Math.sin(t * 5) * 2, 10 + Math.sin(t * 5) * 1.2, 0, 0, TAU); ctx.stroke();
  ctx.globalAlpha = 1;
  const bx = x - 108, by = y - 52 + bob;
  ctx.fillStyle = 'rgba(255, 209, 102, 0.95)'; ctx.strokeStyle = '#4a3b2c'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(bx, by, 98, 21, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#4a3b2c'; ctx.font = '800 10.5px Pretendard, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('→ 이슬 풀숲 · 필드 전투!', bx + 49, by + 11);
  ctx.restore();
}
function renderWorld(ctx, w, h, t) {
  const rt = curMap, p = game.player, pt = game.partner;
  ctx.fillStyle = rt.kind === 'cave' || rt.kind === 'abyss' ? '#1c1830' : rt.kind === 'ruins' ? '#241812' : '#6fb7a8';
  ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.translate(-cam.x, -cam.y);
  const vx0 = clamp(cam.x, 0, rt.pxW), vy0 = clamp(cam.y, 0, rt.pxH);
  const vx1 = clamp(cam.x + w, 0, rt.pxW), vy1 = clamp(cam.y + h, 0, rt.pxH);
  const art = mapArtFor(rt);
  if (art) {
    // v2.2: 2.5D 일러스트 맵은 항상 맵 좌표 0..pxW × 0..pxH 에 1:1로 그린다(충돌 타일과 정확히 같은 좌표계).
    //  화면이 맵보다 커도 이미지를 늘려 덮지 않는다 — 덮어 버리면 타일(용암·다리)과 그림이 어긋나므로 맵 밖은 배경색으로 둔다.
    const ax0 = Math.max(cam.x, 0), ax1 = Math.min(cam.x + w, rt.pxW);
    const ay0 = Math.max(cam.y, 0), ay1 = Math.min(cam.y + h, rt.pxH);
    if (ax1 > ax0 && ay1 > ay0) {
      const sx = ax0 / rt.pxW * art.naturalWidth, sy = ay0 / rt.pxH * art.naturalHeight;
      const sw = (ax1 - ax0) / rt.pxW * art.naturalWidth, sh = (ay1 - ay0) / rt.pxH * art.naturalHeight;
      ctx.drawImage(art, sx, sy, sw, sh, ax0, ay0, ax1 - ax0, ay1 - ay0);
    }
    // 은은한 햇살/깊이감 오버레이
    const ovx0 = ax0, ovy0 = ay0, ovx1 = ax1, ovy1 = ay1;
    if (ovx1 > ovx0 && ovy1 > ovy0) {
      if (rt.kind === 'town' || rt.kind === 'meadow') {
        const gg = ctx.createLinearGradient(ovx0, ovy0, ovx1, ovy1);
        gg.addColorStop(0, 'rgba(255,246,200,0.10)'); gg.addColorStop(0.5, 'rgba(255,255,255,0)'); gg.addColorStop(1, 'rgba(20,40,70,0.12)');
        ctx.fillStyle = gg; ctx.fillRect(ovx0, ovy0, ovx1 - ovx0, ovy1 - ovy0);
      } else {
        ctx.fillStyle = rt.zone === 'abyss' ? 'rgba(30,22,70,0.26)' : 'rgba(20,14,40,0.10)'; ctx.fillRect(ovx0, ovy0, ovx1 - ovx0, ovy1 - ovy0);
      }
    }
  } else if (vx1 > vx0 && vy1 > vy0) {
    ctx.drawImage(rt.canvas, vx0 * RES, vy0 * RES, (vx1 - vx0) * RES, (vy1 - vy0) * RES, vx0, vy0, vx1 - vx0, vy1 - vy0);
  }
  const draws = [];
  for (const o of rt.objects) {
    if (o.type === 'clue') {
      const active = (o.id === 'clueA' && game.story.idx === 2 && !game.flags.ch1_raccoon) || (o.id === 'clueB' && game.story.idx === 3 && !game.flags.ch1_fox);
      if (!o.done) {
        const ox = o.x * TILE + 24, oy = o.y * TILE + 24;
        ctx.save(); ctx.globalAlpha = active ? 0.95 : 0.45;
        const pulse = 1 + Math.sin(t * 4 + o.x) * 0.08;
        cEll(ctx, ox, oy, 15 * pulse, 8, active ? 'rgba(255,209,102,0.55)' : 'rgba(255,255,255,0.25)', { lw: 2, stroke: active ? '#a06a10' : '#8a9a90' });
        ctx.fillStyle = active ? '#5a3a10' : '#5a6a60'; ctx.font = 'bold 15px Jua'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(active ? '!' : '·', ox, oy + 1);
        ctx.restore();
      }
      continue;
    }
    draws.push({ y: (o.y + (o.h || 1)) * TILE, kind: 'obj', o });
  }
  for (const m of field.mons) draws.push({ y: m.py + 14, kind: 'fmon', m });
  for (const c of field.eggs) draws.push({ y: c.py + 8, kind: 'egg', c });
  for (const pet of field.pets) draws.push({ y: pet.py + 12, kind: 'fpet', pet });
  draws.push({ y: p.py + 15, kind: 'player' });
  draws.sort((a, b) => a.y - b.y);
  const eff = equipEffect();
  for (const d of draws) {
    if (d.kind === 'obj') { drawObject(ctx, d.o, rt.key, t); }
    else if (d.kind === 'fmon') drawFieldMonster(ctx, d.m, t);
    else if (d.kind === 'egg') drawFieldEgg(ctx, d.c, t);
    else if (d.kind === 'fpet') drawFieldPet(ctx, d.pet, t);
    else {
      if (eff) drawWorldEffect(ctx, p.px, p.py, eff, t);
      if (game.transform && game.party[0]) {
        const lead = game.party[0], ty = TYPES[SPECIES[lead.species].type];
        ctx.save(); ctx.globalAlpha = 0.55 + Math.sin(t * 6) * 0.2; ctx.strokeStyle = ty.deep; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(p.px, p.py + 15, 21, 8, 0, 0, TAU); ctx.stroke(); ctx.restore();
        const bob = p.moving ? Math.abs(Math.sin(p.walkT * 12)) * 2.4 : Math.sin(t * 2.4) * 1.2;
        drawCritter(ctx, lead.species, p.px, p.py - 2 - bob, 48, { t, critter: lead, yaw: p.yaw, moving: p.moving, walkT: p.walkT, shadow: true });
        drawCostume(ctx, equipCostume(), p.px, p.py - 18 - bob, 0.72, p.dir, t, false);
        ctx.save(); ctx.font = '700 10px Pretendard'; ctx.textAlign = 'center';
        const lbl = '✨ ' + lead.name + (bondLvOf(lead) >= 5 ? ' 💖 절친' : ''); const tw = ctx.measureText(lbl).width + 12;
        ctx.fillStyle = 'rgba(20,34,48,0.8)'; ctx.beginPath(); ctx.roundRect(p.px - tw / 2, p.py - 58 - bob, tw, 15, 7); ctx.fill();
        ctx.fillStyle = '#ffe58a'; ctx.textBaseline = 'middle'; ctx.fillText(lbl, p.px, p.py - 50 - bob); ctx.restore();
      } else {
        drawExplorer(ctx, p.px, p.py, p.dir, p.walkT, p.moving, t, equipCostume());
      }
    }
  }
  drawNpcMarkers(ctx, rt, t);
  drawExitGuide(ctx, rt, t);
  drawFx(ctx, t);
  drawPetBubble(ctx, t);   // v2.2.0: 동행 펫 1줄 말풍선 — 모든 월드 오브젝트·이펙트 위에 그린다
  ctx.restore();
  if (rt.kind === 'cave' || rt.kind === 'abyss') {
    const px = p.px - cam.x, py = p.py - cam.y - 6, rad = Math.max(w, h) * 0.85;
    const g = ctx.createRadialGradient(px, py, 64, px, py, rad);
    if (art) { g.addColorStop(0, 'rgba(10,8,24,0)'); g.addColorStop(0.6, 'rgba(10,8,24,0.06)'); g.addColorStop(1, 'rgba(10,8,24,0.42)'); }
    else { g.addColorStop(0, 'rgba(10,8,24,0)'); g.addColorStop(0.55, 'rgba(10,8,24,0.36)'); g.addColorStop(1, 'rgba(10,8,24,0.76)'); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
}
function renderFrame(t, dt) {
  const ctx = view.ctx; if (!ctx) return;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  if ((game.state === 'battle' || (game.state === 'transition' && battle)) && battle) { renderBattle(ctx, view.w, view.h, worldT, dt); return; }
  if (!curMap || !game.player) return;
  renderWorld(ctx, view.w, view.h, worldT);
}

/* ───────────── 31. HUD · 토스트 · 배너 ───────────── */
let toastTimer = null;
function toast(text, ms = 1800) {
  const el = $('toast'); if (!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
let bannerTimer = null;
function showBanner(main, sub, ms = 1800) {
  const el = $('banner'); if (!el) return;
  $('bannerMain').textContent = main; $('bannerSub').textContent = sub || '';
  el.hidden = false; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(bannerTimer);
  if (!battle) bannerTimer = setTimeout(() => { el.hidden = true; }, ms);
}
function updateHUD() {
  if (!game.party.length) return;
  const meta = zoneMeta(game.zone, game.abyssFloor);
  $('zoneIcon').textContent = meta.icon; $('zoneName').textContent = meta.name;
  const lead = game.party[0];
  $('miniName').textContent = lead.name; $('miniLv').textContent = 'Lv.' + lead.level + ((lead.transcend || 0) > 0 ? ' ★' + lead.transcend : '');
  const mx = bossMaxHp(lead); $('miniHpFill').style.width = clamp(lead.hp / mx * 100, 0, 100) + '%';
  $('goldVal').textContent = game.gold;
  const dv = $('dustVal'); if (dv) dv.textContent = game.stardust || 0;
  const hp2 = $('hudPower'); if (hp2) hp2.textContent = teamPower();
  const hs = $('hudStar'); if (hs) { const tr = lead.transcend || 0; hs.hidden = tr <= 0; hs.textContent = '★' + tr; hs.style.background = TRANSCEND_AURA[Math.max(0, Math.min(4, tr - 1))]; }
  const hf = $('hudFriend'); if (hf) hf.hidden = bondLvOf(lead) < 5;   // v2.2.1: Lv.5 절친이면 초상화에 💖 절친 배지
  // v1.1.1: 상단 알 배지 (보유 알 + 부화장 슬롯) · 클릭 시 부화장 탭 열기 · 부화 완료 시 반짝
  const eb = $('eggBadge'), bv = $('ballVal');
  if (bv) bv.textContent = eggsBadgeCount();
  const readyNow = incubatorReadyAny();
  if (eb) eb.classList.toggle('ready', readyNow);
  const ed = $('eggReadyDot'); if (ed) ed.hidden = !readyNow;
  drawMiniPortrait(lead);
  updateModalCur();
  ensureDaily();
  updateDailyBadge();
  $('questChip').hidden = false;
  updateFieldGuide();
}
let _guideKey = '';
function updateFieldGuide() {
  const el = $('fieldGuide'); if (!el) return;
  const zt = $('zoneTitle');
  const ztVisible = !!zt && !zt.hidden && !zt.classList.contains('fade');
  let key = 'hide', text = '';
  if (game.state === 'world' && curMap && game.zone === 'town' && !ztVisible) {
    if (game.auto) { key = 'auto'; text = '🤖 AUTO 출격! 이슬 풀숲으로 이동 중…'; }
    else { key = 'town'; text = '→ 이슬 풀숲으로 나가면 바로 필드 전투!'; }
  }
  if (key === _guideKey) return;
  _guideKey = key;
  if (key === 'hide') { el.hidden = true; el.dataset.kind = ''; return; }
  el.hidden = false; el.dataset.kind = key;
  const t = $('fieldGuideText'); if (t) t.textContent = text;
}
function drawMiniPortrait(c) {
  const cv = $('miniCv'); if (!cv) return;
  const ctx = cv.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  drawCritter(ctx, c.species, cv.width / 2, cv.height / 2 + 6, cv.width * 0.72, { t: worldT, critter: c, yaw: -0.85 + Math.sin(worldT * 0.9) * 0.45, shadow: false });
}

/* ───────────── 32. 모달 (메뉴 탭 · 상점 · 퀘스트) ───────────── */
const TABS = [
  { id: 'party', label: '파티' }, { id: 'eggs', label: '부화' }, { id: 'mix', label: '합성' }, { id: 'bag', label: '가방' }, { id: 'dex', label: '도감' },
  { id: 'arena', label: '대전' }, { id: 'shop', label: '상점' }, { id: 'save', label: '저장' },
];
let modalTab = 'party';
let modalMode = 'menu'; // menu | shop | quest
let _modalScrollKey = null;  // v2.2: 같은 모달(모드:탭)을 다시 그릴 때 보던 스크롤 위치를 유지하기 위한 기억
let _modalScrollTop = 0;     // v2.1.2: 부화 연출처럼 내용이 짧아져 scrollTop이 clamp(0)되는 순간에도 목표 스크롤 위치를 잃지 않도록 따로 기억
let _modalHatchView = false; // v2.1.2: 지금 모달 본문이 알 부화 연출/결과 화면인지 (길이 0 → 스크롤 clamp됨)
let giftOpenUid = null;      // v2.2.1: 🎁 선물 패널을 펼쳐 둔 펫 uid (재렌더에도 유지 · 탭 전환/재열기 시 초기화)
// v2.3.0: 도감 필터·검색 상태(searchDexQuery 등)는 8-H 절에 선언되어 있으며 모달을 새로 열 때 초기화한다
function modalKeepStart(body) {
  const key = modalMode + ':' + modalTab;
  let keep = 0;
  if (_modalScrollKey === key) {
    // v2.1.2: 부화 연출/결과 화면은 내용이 짧아 scrollTop이 0으로 clamp되므로 직전 목표 위치(_modalScrollTop)를 그대로 이어 간다
    keep = _modalHatchView ? _modalScrollTop : Math.max(0, body.scrollTop);
  }
  _modalScrollKey = key;
  _modalScrollTop = keep;
  _modalHatchView = false;
  body.innerHTML = '';
  return keep;
}
function modalKeepEnd(body, keep) {
  const key = _modalScrollKey;
  body.scrollTop = keep;
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (_modalScrollKey === key && !$('modal').hidden) body.scrollTop = keep; });
}

function openMenu(tab) {
  if (game.state === 'battle' || game.state === 'transition' || game.state === 'menu' || game.state === 'shop') return;
  if (game.state === 'dialog') { game.dialog = null; $('dialogBox').hidden = true; }
  game.state = 'menu'; game.pathQueue.length = 0; game.tapAutoInteract = false;
  joyReset();
  modalMode = 'menu'; modalTab = tab || 'party';
  _modalScrollKey = null;
  giftOpenUid = null;
  mixResetState(); hatchResetState();
  searchDexQuery = ''; dexFilterOwn = 'all'; dexFilterType = 'all'; dexFilterRarity = 'all';   // v2.3.0: 도감 필터·검색 초기화
  $('modal').hidden = false; $('modalTabs').hidden = false;
  $('hintChip').hidden = true;
  renderMenu();
  sfx('ok');
}
function openShopModal() {
  if (game.state === 'battle' || game.state === 'transition') return;
  game.state = 'menu'; game.pathQueue.length = 0; game.tapAutoInteract = false;
  modalMode = 'shop';
  $('modal').hidden = false; $('modalTabs').hidden = true; $('hintChip').hidden = true;
  renderShop();
  sfx('ok');
}
function closeModal() {
  if ($('modal').hidden) return;
  $('modal').hidden = true;
  if (mixBusy || mixAnimPhase) mixResetState();
  if (hatchAnim) hatchResetState();
  giftOpenUid = null;
  if (game.state === 'menu' || game.state === 'shop' || game.state === 'menu') { game.state = 'world'; }
  sfx('cancel');
  updateHUD(); updateHint(); updateQuestChip();
  saveGame(false);
}
function updateModalCur() {
  const el = $('modalCur'); if (!el) return;
  const balls = Object.keys(ITEMS).filter(k => ITEMS[k].kind === 'ball').reduce((a, k) => a + (game.bag[k] || 0), 0);
  el.innerHTML = `<span class="mcur gold">✦ ${game.gold}</span><span class="mcur coin">🪙 ${game.coins}</span><span class="mcur dia">💎 ${game.diamonds}</span><span class="mcur shard">별빛 조각 ${game.shards || 0}/10</span><span class="mcur orb">● ${balls}</span><span class="mcur dust">✨ ${game.stardust || 0}</span><span class="mcur charm">🍀 ${game.bag[CHARM_ITEM] || 0}</span><span class="mcur eggc">🥚 ${eggsBadgeCount()}</span>`;
}
function buildTabs() {
  const box = $('modalTabs'); box.innerHTML = '';
  TABS.forEach(t => {
    const b = document.createElement('button'); b.className = 'tab' + (t.id === modalTab ? ' on' : ''); b.textContent = t.label; b.dataset.tab = t.id;
    b.onclick = () => { modalTab = t.id; giftOpenUid = null; sfx('select'); renderMenu(); };
    box.appendChild(b);
  });
}
function renderMenu() {
  if (modalMode === 'shop') return renderShop();
  if (modalMode === 'quest') return renderQuestModal();
  if (modalMode === 'daily') return renderDailyModal();
  $('modalTabs').hidden = false;
  buildTabs(); updateModalCur();
  const titles = { party: '🐾 파티 · 직업', eggs: '🥚 부화장', mix: '🧬 펫 합성소', bag: '🎒 가방', dex: '📖 정령 도감 24종 · 도감 마스터리', arena: '🏆 대전 · 랭킹', shop: '✨ 아바타 · 특수효과 상점', save: '💾 저장 · 설정' };
  $('modalTitle').textContent = titles[modalTab] || '메뉴';
  const body = $('modalBody');
  // v2.2: 알 장착·합성·강화 후 다시 그릴 때 보던 스크롤 위치를 그대로 유지한다(맨 위로 튕김 방지). 탭을 옮길 때만 맨 위부터.
  const keepTop = modalKeepStart(body);
  if (modalTab === 'party') renderPartyTab(body);
  else if (modalTab === 'eggs') renderEggsTab(body);
  else if (modalTab === 'mix') renderMixTab(body);
  else if (modalTab === 'bag') renderBagTab(body);
  else if (modalTab === 'dex') renderDexTab(body);
  else if (modalTab === 'arena') renderArenaTab(body);
  else if (modalTab === 'shop') renderShopTab(body);
  else if (modalTab === 'save') renderSaveTab(body);
  modalKeepEnd(body, keepTop);
}
function makeThumb(speciesId, size, silhouette, critter) {
  const cv = document.createElement('canvas'); cv.width = size * 2; cv.height = size * 2;
  const ctx = cv.getContext('2d');
  if (silhouette) ctx.filter = 'brightness(0) opacity(0.32)';
  drawCritter(ctx, speciesId, size, size + 6, size * 1.42, { t: 0.3, yaw: -0.62, shadow: false, critter: critter || null });
  ctx.filter = 'none';
  cv.style.width = size + 'px'; cv.style.height = size + 'px';
  return cv;
}
function makeEl(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

function makeMonRow(c, opts = {}) {
  const sp = SPECIES[c.species], ty = TYPES[sp.type], job = jobOf(c), mx = bossMaxHp(c);
  const row = makeEl('div', 'card');
  const top = makeEl('div', 'pmon');
  top.appendChild(makeThumb(c.species, 46, false, c));
  const info = makeEl('div', 'grow');
  const tr = c.transcend || 0, tg = transStatGain(c);
  ensureBond(c);
  const blv = c.bondLv, bv = c.bond;
  info.innerHTML = `<div class="pname">${c.name}<span class="lv">Lv.${c.level}</span>${tr > 0 ? `<span class="star-tag" style="background:${TRANSCEND_AURA[Math.max(0, Math.min(4, tr - 1))]}">★${tr}</span>` : ''}${blv >= 5 ? '<span class="friend-badge">💖 절친</span>' : ''}<span class="tag" style="color:${ty.color};background:${ty.soft}">${ty.name}</span><span class="jobbadge" style="color:${job.color};background:${job.soft}">${job.icon} ${job.name}</span></div>
    <div class="psub">HP ${c.hp}/${mx}${c.status ? ' · ' + STATUS_INFO[c.status].name : ''} · EXP ${c.exp}/${expNext(c.level)}</div>
    ${tr > 0 ? `<div class="perm-line">영구 강화 <b>+${tg.pct}%</b> · HP +${tg.hp} · 공격 +${tg.atk} · 방어 +${tg.def} · 속도 +${tg.spd}</div>` : ''}
    <div class="hpbar mini ${c.hp / mx < 0.25 ? 'low' : c.hp / mx < 0.52 ? 'mid' : ''}"><i style="width:${clamp(c.hp / mx * 100, 0, 100)}%"></i></div>`;
  top.appendChild(info);
  const pw = makeEl('span', 'power-tag', '⚡' + critterPower(c));
  top.appendChild(pw);
  row.appendChild(top);
  // v2.2.0: 호감도 하트·Lv 게이지 (💖 Lv.X · 다음 레벨까지 진행도 · MAX 절친 배지)
  const bondRow = makeEl('div', 'bond-row');
  bondRow.dataset.bondCard = c.uid;
  const bPrev = BOND_LV_THRESHOLDS[Math.max(1, blv)] || 0, bNext = blv >= 5 ? BOND_MAX : BOND_LV_THRESHOLDS[blv + 1];
  const bPct = blv >= 5 ? 100 : clamp(Math.round((bv - bPrev) / Math.max(1, bNext - bPrev) * 100), 0, 100);
  bondRow.innerHTML = `<span class="bond-heart" aria-hidden="true">💖</span><b class="bond-lv">Lv.${blv}</b>${blv >= 5 ? '<span class="friend-badge">💖 절친</span>' : ''}<div class="bond-gauge" role="progressbar" aria-label="호감도" aria-valuemin="0" aria-valuemax="${BOND_MAX}" aria-valuenow="${bv}"><i style="width:${bPct}%"></i></div><span class="bond-num">${bv}/${BOND_MAX}</span>`;
  row.appendChild(bondRow);
  const btns = makeEl('div', 'rowline'); btns.style.marginTop = '7px'; btns.style.flexWrap = 'wrap';
  // v2.2.0: 💖 쓰다듬기(교감) 버튼 — 44px+ 터치 타깃 · 오늘 남은 횟수 표시 (펫당 3회 · 전체 10회 · KST 00:00 리셋)
  const bLeft = bondRemainingToday(c), bTotLeft = bondTotalRemainingToday();
  const bBtn = makeEl('button', 'btn sm bond-btn' + (bLeft > 0 ? '' : ' off'), bLeft > 0 ? `💖 쓰다듬기 (${bLeft}/${BOND_PET_DAILY})` : (bTotLeft <= 0 ? '💖 오늘 교감 완료' : '💖 오늘 완료'));
  bBtn.dataset.bondBtn = c.uid;
  bBtn.disabled = bLeft <= 0;
  bBtn.setAttribute('aria-label', `${c.name} 쓰다듬기 · 오늘 남은 횟수 ${bLeft}회`);
  bBtn.onclick = () => { petBond(c); };
  btns.appendChild(bBtn);
  // v2.2.1: 🎁 선물 버튼 — 누르면 카드 안에 인라인 선물 선택 패널이 펼쳐진다 (44px+)
  const gBtn = makeEl('button', 'btn sm gift-btn' + (giftOpenUid === c.uid ? ' open' : ''), giftOpenUid === c.uid ? '🎁 선물 닫기' : '🎁 선물');
  gBtn.dataset.giftBtn = c.uid;
  gBtn.setAttribute('aria-expanded', giftOpenUid === c.uid ? 'true' : 'false');
  gBtn.setAttribute('aria-label', `${c.name}에게 선물 주기`);
  gBtn.onclick = () => { giftOpenUid = giftOpenUid === c.uid ? null : c.uid; sfx('select'); renderMenu(); };
  btns.appendChild(gBtn);
  if (blv >= 5) {
    const ab = makeEl('button', 'btn sm bond-aura-btn', game.bondAura !== false ? '💖 오라 ON' : '💖 오라 OFF');
    ab.dataset.bondAura = '1';
    ab.setAttribute('aria-pressed', game.bondAura !== false ? 'true' : 'false');
    ab.onclick = () => { game.bondAura = !(game.bondAura !== false); sfx('select'); toast(game.bondAura ? '💖 절친 오라 스킨 ON' : '💖 절친 오라 스킨 OFF', 1400); renderMenu(); autoSave(); };
    btns.appendChild(ab);
  }
  if (opts.party && opts.idx > 0) {
    const b = makeEl('button', 'btn ghost sm', '대표로');
    b.onclick = () => { const [c2] = game.party.splice(opts.idx, 1); game.party.unshift(c2); sfx('ok'); toast(c2.name + '이(가) 대표 파트너가 되었다!'); updateHUD(); renderMenu(); autoSave(); };
    btns.appendChild(b);
  }
  if (opts.party && game.party.length > 1) {
    const b = makeEl('button', 'btn ghost sm', '보관함으로');
    b.onclick = () => { const [c2] = game.party.splice(opts.idx, 1); game.box.push(c2); sfx('ok'); updateHUD(); updateQuestChip(); renderMenu(); autoSave(); };
    btns.appendChild(b);
  }
  if (opts.box) {
    const b = makeEl('button', 'btn sm', '파티로');
    b.disabled = game.party.length >= 6;
    b.onclick = () => { if (game.party.length >= 6) return; const [c2] = game.box.splice(opts.idx, 1); game.party.push(c2); sfx('ok'); updateHUD(); renderMenu(); autoSave(); };
    btns.appendChild(b);
  }
  // v2.0 스킬창 버튼 (20레벨마다 해금 · ★전용스킬)
  const skBtn = makeEl('button', 'btn ghost sm sk-btn', '✦ 스킬');
  skBtn.dataset.skillBtn = c.uid;
  btns.appendChild(skBtn);
  // v2.0 환생(초월) 버튼 — Lv.100 만렙 도달 시 활성화
  if (tr < TRANSCEND_MAX) {
    const rb = makeEl('button', 'btn sm rebirth-btn' + (canRebirth(c) ? ' ready' : ''), canRebirth(c) ? '🌟 환생 (→★' + (tr + 1) + ')' : '🔒 환생 Lv.' + MAX_LEVEL);
    rb.dataset.rebirthBtn = c.uid;
    rb.disabled = !canRebirth(c);
    rb.onclick = () => { const r = doRebirth(c); if (!r.ok) { toast('🔒 ' + r.reason, 1900); sfx('cancel'); } };
    btns.appendChild(rb);
  } else {
    const mx5 = makeEl('span', 'btn ghost sm', '★최대 초월');
    mx5.style.pointerEvents = 'none';
    btns.appendChild(mx5);
  }
  if (btns.children.length) row.appendChild(btns);
  // 스킬 패널 (접힘 → 버튼 클릭 시 펼침)
  const skp = makeEl('div', 'skill-panel'); skp.hidden = true; skp.dataset.skillPanel = c.uid;
  skp.appendChild(buildSkillSlots(c));
  skBtn.onclick = () => {
    skp.hidden = !skp.hidden;
    sfx('select');
    if (!skp.hidden && skp.scrollIntoView) { try { skp.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {} }
  };
  row.appendChild(skp);
  if (giftOpenUid === c.uid) row.appendChild(buildGiftPanel(c));
  return row;
}
function buildGiftPanel(c) {
  // v2.2.1: 🎁 호감도 선물 선택 — 인라인 패널 · 재화 부족 시 버튼 비활성 + 부족 안내
  ensureBond(c);
  const gd = ensureGiftDaily();
  const left = giftRemainingToday(c), maxed = c.bond >= BOND_MAX;
  const wrap = makeEl('div', 'gift-panel');
  wrap.dataset.giftPanel = c.uid;
  wrap.appendChild(makeEl('div', 'gift-head', `🎁 <b>${c.name}</b>에게 선물 <small>오늘 남은 선물 ${left}/${BOND_GIFT_DAILY} · 💖 ${c.bond}/${BOND_MAX}</small>`));
  if (maxed) wrap.appendChild(makeEl('div', 'gift-note maxed', '💖 이미 절친 MAX — 더는 호감도를 올릴 수 없어요. 다른 동료에게 선물해 보세요!'));
  const grid = makeEl('div', 'gift-grid');
  BOND_GIFTS.forEach(g => {
    const have = giftOwnedCount(g);
    const afford = have >= g.cost, ok = afford && left > 0 && !maxed;
    const b = makeEl('button', 'gift-opt' + (ok ? '' : ' off'));
    b.dataset.giftOpt = g.id; b.dataset.giftPet = c.uid; b.disabled = !ok;
    let sub;
    if (maxed) sub = '💖 절친 MAX';
    else if (left <= 0) sub = '오늘 선물 완료 (3/3)';
    else if (afford) sub = `→ 💖 +${g.bond}`;
    else sub = giftShortageText(g, have);
    b.innerHTML = `<span class="gift-ic" aria-hidden="true">${g.icon}</span><span class="gift-tx"><b>${g.name}</b><small>${giftCurText(g)} · ${sub}</small></span>`;
    b.setAttribute('aria-label', `${g.name} 선물 — ${giftCurText(g)} · 호감도 +${g.bond}${ok ? '' : ' · ' + sub}`);
    b.onclick = () => { if (!b.disabled) petGift(c, g.id); };
    grid.appendChild(b);
  });
  wrap.appendChild(grid);
  const lack = BOND_GIFTS.filter(g => giftOwnedCount(g) < g.cost);
  if (!maxed && lack.length) wrap.appendChild(makeEl('div', 'gift-note', `재화가 부족한 선물은 잠겨 있어요 — ${lack.map(g => g.icon + ' ' + giftCurName(g)).join(' · ')}을(를) 모아 오세요!`));
  if (!maxed && left <= 0) wrap.appendChild(makeEl('div', 'gift-note', `🎁 오늘 선물 ${BOND_GIFT_DAILY}회를 모두 줬어요 — 00:00(KST)에 다시 충전돼요!`));
  return wrap;
}
function buildSkillSlots(c) {
  const list = petSkills(c), sp = SPECIES[c.species], job = JOB_SKILL[sp.job] || JOB_SKILL.warrior, el = ELEM_SKILL[sp.type] || ELEM_SKILL.water;
  const wrap = makeEl('div', 'skill-box');
  wrap.appendChild(makeEl('div', 'skill-head', `<b>${sp.name}</b> · <span style="color:${el.color}">${TYPES[sp.type].emoji} ${TYPES[sp.type].name}</span> · <span>${job.role}</span> · <small>Lv.${c.level} / ${MAX_LEVEL}</small>`));
  // v2.2.1: 스킬창 상단 — 현재 호감도 스킬 강화 보너스 (Lv.3 단짝 · Lv.5 절친)
  const skb = bondSkillOf(c);
  const bBanner = makeEl('div', 'skill-bond-banner ' + (skb.active ? (skb.lv >= 5 ? 'max' : 'on') : 'off'));
  bBanner.dataset.bondSkillBanner = c.uid;
  if (skb.active) bBanner.innerHTML = `💖 <b>${skb.title} 보너스</b>: 스킬 위력 <b>+${Math.round(skb.pow * 100)}%</b> · 쿨타임 <b>−${Math.round(skb.cd * 100)}%</b> <small>오픈필드 자동 스킬에 적용</small>`;
  else bBanner.innerHTML = `💖 <b>호감도 Lv.3 단짝</b>부터 오픈필드 스킬 강화: 위력 <b>+10%</b> · 쿨타임 <b>−12%</b> <small>(Lv.5 절친: 위력 +20% · 쿨타임 −20%)</small>`;
  wrap.appendChild(bBanner);
  list.forEach(sk => {
    const row = makeEl('div', 'skill-slot' + (sk.unlocked ? ' on' : ' locked') + (sk.sig ? ' sig' : ''));
    row.dataset.slot = sk.slot; row.dataset.unlocked = sk.unlocked ? '1' : '0'; row.dataset.skill = sk.name;
    const icon = sk.kind === 'heal' ? '💚' : sk.kind === 'buff' ? '🛡️' : sk.kind === 'passive' ? '✨' : sk.kind === 'drain' ? '🩸' : sk.sig ? '👑' : (sk.fx === 'bolt' ? '⚡' : sk.fx === 'beam' ? '🔥' : sk.fx === 'wave' ? '💧' : sk.fx === 'ring' ? '🌀' : sk.fx === 'star' ? '🌟' : '💥');
    row.innerHTML = `<span class="sk-ic" style="background:${sk.unlocked ? el.color : '#8b8378'}">${sk.unlocked ? icon : '🔒'}</span>
      <span class="sk-tx"><b>${sk.unlocked ? sk.name : 'Lv.' + sk.lv + ' 해금'}</b><small>${sk.unlocked ? sk.desc : '잠긴 스킬 — Lv.' + sk.lv + '에 해금돼요'}</small></span>
      <span class="sk-lv">${sk.sig ? '전용' : 'Lv.' + sk.lv}</span>`;
    wrap.appendChild(row);
  });
  const nx = list.find(sk => !sk.unlocked);
  wrap.appendChild(makeEl('div', 'skill-note', nx ? `다음 해금: Lv.${nx.lv} 「${nx.sig ? '전용스킬' : nx.name}」` : `모든 스킬 해금 완료! Lv.${MAX_LEVEL} 도달 시 [환생]으로 ★초월에 도전하세요!`));
  return wrap;
}
function renderPartyTab(body) {
  const lead = game.party[0];
  let totalPower = 0; game.party.forEach(c => totalPower += critterPower(c));
  // v2.1.0: 일일 출석·별빛 임무 바로가기 (상단 📅 배지와 같은 1탭 접근)
  const dailyAvailN = dailyAvailableCount();
  const dbn = makeEl('button', 'btn daily-banner' + (dailyAvailN > 0 ? ' ready' : ''), `📅 출석 보상 · 오늘의 별빛 임무${dailyAvailN > 0 ? ` <span class="daily-banner-dot">받을 보상 ${dailyAvailN}</span>` : ''}`);
  dbn.dataset.openDaily = '1';
  dbn.onclick = () => { sfx('select'); openDailyModal(); };
  body.appendChild(dbn);
  body.appendChild(makeEl('div', 'note', `파티 ${game.party.length}/6 · 합계 전투력 <b>${totalPower}</b> · 대표 파트너가 배틀 선두와 월드 동반자!`));
  // v2.2.0: 호감도 안내 — 오늘 남은 교감 횟수 포함
  body.appendChild(makeEl('div', 'note bond-note', `💖 <b>동료 호감도</b> — 함께 싸우고 레벨업하면 오르고, <b>💖 쓰다듬기</b>로 더 빨리 자라요 (오늘 남은 교감 <b>${bondTotalRemainingToday()}/${BOND_TOTAL_DAILY}</b>회 · 00:00 KST 리셋). Lv.2~5에서 공·방·크리 영구 보너스, <b>Lv.5 절친 MAX</b>는 전용 오라 스킨!`));
  const t0 = makeEl('div', 'sec-title', '내 파티 <small>최대 6마리</small>'); body.appendChild(t0);
  game.party.forEach((c, i) => body.appendChild(makeMonRow(c, { party: true, idx: i })));
  // v1.1.0: 오픈필드 동행 펫 (최대 3마리)
  body.appendChild(makeEl('div', 'sec-title', `🐾 필드 동행 펫 <small>최대 ${FIELD.MAX_FOLLOW}마리 · 오픈필드에서 함께 싸워요</small>`));
  const fuids = followTargets();
  const fgrid = makeEl('div', 'follow-grid');
  game.party.forEach(c => {
    const on = fuids.includes(c.uid);
    const b = makeEl('button', 'follow-chip' + (on ? ' on' : ''));
    b.dataset.follow = c.uid;
    b.innerHTML = `<b>${c.name}</b><small>Lv.${c.level}${on ? ' · 동행 중' : ''}</small>`;
    b.onclick = () => toggleFollow(c.uid);
    fgrid.appendChild(b);
  });
  body.appendChild(fgrid);
  body.appendChild(makeEl('div', 'note', '동행 펫은 맵에서 졸졸 따라다니며 가까운 야생 몬스터를 먼저 달려가 공격해요. 맵을 돌아다니기만 해도 코어·별가루·경험치가 쌓여요!'));
  // 숨은 직업 전직 UI
  const t1 = makeEl('div', 'sec-title', `🎭 직업 · 히든 전직 <small>대표 파트너: ${lead.name}</small>`); body.appendChild(t1);
  const curJob = jobOf(lead), origJob = JOBS[SPECIES[lead.species].job];
  if (lead.jobOverride) {
    const b = makeEl('button', 'btn ghost', `기본 직업으로 되돌리기 (${origJob.icon} ${origJob.name})`);
    b.style.marginBottom = '8px'; b.dataset.jobReset = '1';
    b.onclick = () => { changeJob(lead.uid, null); renderMenu(); };
    body.appendChild(b);
  }
  Object.keys(HIDDEN_JOBS).forEach(id => {
    const hj = HIDDEN_JOBS[id]; const pr = hiddenProgress(id); const un = !!game.hiddenUnlocked[id];
    const card = makeEl('div', 'card');
    const top = makeEl('div', 'rowline');
    if (un) {
      const ic = makeEl('span', '', hj.icon); ic.style.fontSize = '22px'; top.appendChild(ic);
    } else {
      const sc = makeThumb('raccoon', 38, true); top.appendChild(sc);
    }
    const info = makeEl('div', 'grow');
    info.innerHTML = `<div style="font-weight:800;font-size:13px">${un ? hj.name + ' <span class="jobbadge" style="color:' + hj.color + ';background:' + hj.soft + '">' + hj.icon + ' 히든</span>' : '??? 히든'}</div>
      <div class="dd" style="font-size:10.5px;color:#7a6855;margin-top:2px">${un ? hj.desc + ' · 시그니처 「' + hj.sigName + '」' : hj.unlockText}</div>`;
    top.appendChild(info);
    if (un) {
      const on = lead.jobOverride === id;
      const b = makeEl('button', 'btn sm ' + (on ? 'ghost' : ''), on ? '전직 중 ✓' : '전직');
      b.disabled = on; b.dataset.job = id;
      b.onclick = () => { if (changeJob(lead.uid, id)) renderMenu(); };
      top.appendChild(b);
    }
    card.appendChild(top);
    if (!un) {
      const bar = makeEl('div', 'dex-prog'); bar.style.marginTop = '6px'; bar.innerHTML = `<i style="width:${Math.round(pr.pct * 100)}%"></i>`;
      card.appendChild(bar);
      card.appendChild(makeEl('div', 'dd', `<span style="font-size:10px;color:#7a6855">${pr.text}</span>`));
    }
    body.appendChild(card);
  });
  if (game.box.length) {
    const t2 = makeEl('div', 'sec-title', `📦 보관함 <small>${game.box.length}마리</small>`); body.appendChild(t2);
    game.box.forEach((c, i) => body.appendChild(makeMonRow(c, { box: true, idx: i })));
  }
}
function renderBagTab(body) {
  body.appendChild(makeEl('div', 'note', '전투 중에는 가방에서 우정 구슬·회복 열매·강화약을 쓸 수 있어요.'));
  const t0 = makeEl('div', 'sec-title', '소지 아이템'); body.appendChild(t0);
  Object.keys(ITEMS).forEach(k => {
    const it = ITEMS[k], cnt = game.bag[k] || 0;
    const row = makeEl('div', 'shoprow');
    row.appendChild(makeEl('div', 'sinfo', `<div class="sname">${it.name} <span class="scost">×${cnt}</span></div><div class="sdesc">${it.desc}</div>`));
    if (['heal', 'exp', 'stat'].includes(it.kind)) {
      const b = makeEl('button', 'btn sm', '대표에게 사용');
      b.disabled = cnt <= 0; b.dataset.use = k;
      b.onclick = () => useBagItem(k);
      row.appendChild(b);
    } else if (it.kind === 'charm') {
      const b = makeEl('button', 'btn sm alt', charmActive() ? '🍀 적용 중' : '🍀 부적 사용');
      b.disabled = cnt <= 0 || charmActive(); b.dataset.useCharm = k;
      b.onclick = () => { useCharm(); };
      row.appendChild(b);
    }
    body.appendChild(row);
  });
}
function dexRewardLabel(r) {
  const p = [];
  if (r.gold) p.push('✦' + r.gold);
  if (r.stardust) p.push('✨' + r.stardust);
  if (r.eggs.common) p.push('🥚 일반 알');
  if (r.eggs.uncommon) p.push('🥚 드문 알');
  if (r.eggs.rare) p.push('🥚 희귀 알');
  if (r.eggs.legend) p.push('🥚 전설 알');
  if (r.luckyCharm) p.push('🍀 부적 ×' + r.luckyCharm);
  return p.join(' ');
}
function dexBonusText(o) {
  const p = [];
  if (o.hp) p.push('HP +' + Math.round(o.hp * 100) + '%');
  if (o.atk) p.push('공 +' + Math.round(o.atk * 100) + '%');
  if (o.def) p.push('방 +' + Math.round(o.def * 100) + '%');
  if (o.crit) p.push('크리 +' + Math.round(o.crit * 100) + '%');
  return p.length ? p.join(' · ') : '';
}
function applyDexFilters() {
  // v2.3.0: 카드 DOM은 그대로 두고 hidden만 바꿔 — 검색 입력 포커스와 모달 스크롤을 유지한다
  const body = $('modalBody'); if (!body) return 0;
  const cards = Array.from(body.querySelectorAll('.dex-card'));
  if (!cards.length) return 0;
  const q = String(searchDexQuery || '').trim().toLowerCase();
  let shown = 0;
  cards.forEach(card => {
    let ok = true;
    if (dexFilterOwn === 'owned' && card.dataset.caught !== '1') ok = false;
    if (dexFilterOwn === 'missing' && card.dataset.caught === '1') ok = false;
    if (dexFilterType !== 'all' && card.dataset.type !== dexFilterType) ok = false;
    if (dexFilterRarity !== 'all' && card.dataset.rarity !== dexFilterRarity) ok = false;
    if (q && !((card.dataset.name || '').toLowerCase().includes(q) || (card.dataset.en || '').toLowerCase().includes(q) || (card.dataset.dexId || '').toLowerCase().includes(q))) ok = false;
    card.hidden = !ok; if (ok) shown++;
  });
  const cnt = body.querySelector('[data-dex-result-count]');
  if (cnt) cnt.textContent = `표시 ${shown} / 24종`;
  const empty = body.querySelector('[data-dex-empty]'); if (empty) empty.hidden = shown > 0;
  const grid = body.querySelector('.dex-grid'); if (grid) grid.hidden = shown === 0;
  return shown;
}
function setDexFilter(kind, value) {
  // 칩을 다시 누르면 해제(전체로)
  if (kind === 'own') dexFilterOwn = (dexFilterOwn === value) ? 'all' : value;
  else if (kind === 'type') dexFilterType = (dexFilterType === value) ? 'all' : value;
  else if (kind === 'rarity') dexFilterRarity = (dexFilterRarity === value) ? 'all' : value;
  sfx('select');
  const body = $('modalBody');
  if (body) {
    body.querySelectorAll('[data-dex-chip]').forEach(b => {
      const parts = String(b.dataset.dexChip || '').split(':');
      const on = (parts[0] === 'own' && dexFilterOwn === parts[1]) || (parts[0] === 'type' && dexFilterType === parts[1]) || (parts[0] === 'rarity' && dexFilterRarity === parts[1]);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  return applyDexFilters();
}
function renderDexTab(body) {
  syncDexBest();
  const caught = dexCaughtCount(), seen = dexSeenCount();
  const top = makeEl('div', 'dex-top');
  top.appendChild(makeEl('div', 'grow', `<div style="font-weight:800;font-size:13px">도감 완성률 ${caught}/24종 <span style="font-weight:600;font-size:11px;color:#7a6855">· 발견 ${seen}/24</span></div>
    <div class="dex-prog" style="margin-top:5px"><i style="width:${Math.round(caught / 24 * 100)}%"></i></div>`));
  body.appendChild(top);

  // ── v2.3.0: 도감 마스터리 요약 카드 (등록 N/28 · 다음 티어 진행 바 · 적용 중 영구 보너스 · 속성 마스터리 · 보상 수령)
  const dm = dexMasteryState();
  const mcard = makeEl('div', 'card dex-mastery');
  mcard.dataset.dexMasteryCard = '1';
  const mhead = makeEl('div', 'dex-ms-head');
  mhead.innerHTML = `<b>📖 도감 마스터리</b><span class="dex-ms-count" data-dex-mastery-count>등록 ${dm.count} / ${dm.total}종</span>`;
  mcard.appendChild(mhead);
  mcard.appendChild(makeEl('div', 'dex-ms-bonus', dm.tier
    ? `현재 적용 중 <span data-dex-mastery-bonus>${dexBonusText(dm.overall)}</span> <small>(전체 수집 ${dm.tier}종 티어 · 내 파티 전체)</small>`
    : `현재 적용 중 <span data-dex-mastery-bonus>없음</span> <small>— 5종 등록 시 HP +3% · 공 +2%</small>`));
  const nx = dm.next;
  const nextPct = nx ? Math.round((dm.count - dm.prevCount) / Math.max(1, nx.count - dm.prevCount) * 100) : 100;
  const prog = makeEl('div', 'dex-ms-prog');
  prog.appendChild(makeEl('div', 'dex-prog', `<i style="width:${nextPct}%"></i>`));
  prog.appendChild(makeEl('div', 'dex-ms-next', nx
    ? `다음 ${nx.count}종까지 <b>${nx.count - dm.count}종</b> 남음 — 달성 시 <b>${dexBonusText(nx)}</b>`
    : `✨ 전체 ${dm.total}종 마스터리 달성! 최고 영구 보너스 적용 중`));
  mcard.appendChild(prog);
  const trow = makeEl('div', 'dex-ms-types');
  TYPE_ORDER.forEach(tid => {
    const ty = dm.types[tid], ti = TYPES[tid];
    const chip = makeEl('span', 'dex-type-chip' + (ty.tier ? ' on' : ''), `${ti.emoji} ${ti.name} <b>${ty.got}/${ty.total}</b>${ty.tier ? ` <em>+${Math.round(ty.atk * 100)}%</em>` : ''}`);
    chip.dataset.dexTypeMastery = tid;
    chip.title = `${ti.name} 속성 ${ty.got}종 등록 — 3종 +5% · 5종 +10% (해당 속성 파티원 공·방)`;
    trow.appendChild(chip);
  });
  mcard.appendChild(trow);
  const rgrid = makeEl('div', 'dex-ms-rewards');
  dm.rewards.forEach(r => {
    const box = makeEl('div', 'dex-ms-reward' + (r.claimable ? ' ready' : r.claimed ? ' done' : ' locked'));
    box.dataset.dexReward = r.count;
    box.appendChild(makeEl('div', 'dex-ms-rinfo', `<b>${r.count}종</b> <small>${dexRewardLabel(r)}</small>`));
    const b = makeEl('button', 'dex-claim-btn' + (r.claimable ? ' ready' : r.claimed ? ' done' : ''), r.claimed ? '✅ 받음' : (r.claimable ? '🎁 받기' : '🔒 잠김'));
    b.type = 'button'; b.dataset.dexClaim = r.count;
    b.disabled = !r.claimable;
    b.setAttribute('aria-label', r.claimed ? `${r.count}종 보상 받음` : `${r.count}종 마스터리 보상 받기 (${dexRewardLabel(r)})`);
    b.onclick = () => { if (!b.disabled) dexClaimMilestone(r.count); };
    box.appendChild(b);
    rgrid.appendChild(box);
  });
  mcard.appendChild(rgrid);
  body.appendChild(mcard);

  // ── v2.3.0: 도감 필터 & 검색 (44px+ 터치 타깃 · 실시간 · 필터 전환 시 스크롤 유지)
  const fwrap = makeEl('div', 'dex-filter');
  const sbox = makeEl('div', 'dex-search-wrap');
  const search = makeEl('input', 'dex-search');
  search.id = 'dexSearch'; search.type = 'search'; search.placeholder = '🔎 이름 검색 (한글 · 영문)';
  search.value = searchDexQuery || ''; search.dataset.dexSearch = '1';
  search.setAttribute('aria-label', '도감 이름 검색');
  search.oninput = () => { searchDexQuery = search.value || ''; applyDexFilters(); };
  search.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); search.blur(); } };
  sbox.appendChild(search);
  fwrap.appendChild(sbox);
  const mkRow = (label, chips) => {
    const row = makeEl('div', 'dex-chip-row');
    row.appendChild(makeEl('span', 'dex-chip-label', label));
    chips.forEach(c => {
      const b = makeEl('button', 'dex-chip' + (c.on ? ' on' : ''), c.label);
      b.type = 'button'; b.dataset.dexChip = c.key + ':' + c.value;
      b.setAttribute('aria-pressed', c.on ? 'true' : 'false');
      b.setAttribute('aria-label', c.aria || c.label);
      b.onclick = () => setDexFilter(c.key, c.value);
      row.appendChild(b);
    });
    return row;
  };
  fwrap.appendChild(mkRow('보유', [
    { key: 'own', value: 'all', label: '전체', on: dexFilterOwn === 'all' },
    { key: 'own', value: 'owned', label: '보유', on: dexFilterOwn === 'owned' },
    { key: 'own', value: 'missing', label: '미보유', on: dexFilterOwn === 'missing' },
  ]));
  fwrap.appendChild(mkRow('속성', [{ key: 'type', value: 'all', label: '전체', on: dexFilterType === 'all' }].concat(
    TYPE_ORDER.map(t => ({ key: 'type', value: t, label: `${TYPES[t].emoji} ${TYPES[t].name}`, on: dexFilterType === t })))));
  fwrap.appendChild(mkRow('등급', [{ key: 'rarity', value: 'all', label: '전체', on: dexFilterRarity === 'all' }].concat(
    RARITY_ORDER.map(r => ({ key: 'rarity', value: r, label: RARITY[r].name, on: dexFilterRarity === r })))));
  body.appendChild(fwrap);
  body.appendChild(makeEl('div', 'dex-result-line', `<span data-dex-result-count>표시 24 / 24종</span> <small>필터·검색으로 찾아보세요</small>`));
  // 속성 분포
  const tc = {}; DEX_ORDER.forEach(s => { const t = SPECIES[s].type; tc[t] = (tc[t] || 0) + 1; });
  body.appendChild(makeEl('div', 'note', '속성 분포 — ' + TYPE_ORDER.map(t => `${TYPES[t].emoji} ${TYPES[t].name} ${tc[t] || 0}`).join(' · ') + ' · 수호자 2종은 별도!'));
  const grid = makeEl('div', 'dex-grid'); grid.style.marginTop = '8px';
  for (let no = 1; no <= 24; no++) {
    const sid = DEX_BY_NO[no]; const sp = SPECIES[sid];
    const isSeen = !!game.dex.seen[no], isCaught = !!game.dex.caught[no];
    const ty = TYPES[sp.type], job = JOBS[sp.job], rar = RARITY[sp.rarity];
    const card = makeEl('div', 'dex-card ' + (isCaught ? 'caught' : isSeen ? 'seen' : 'locked'));
    card.dataset.dex = no; card.dataset.dexId = sid;
    card.dataset.name = sp.name; card.dataset.en = (DEX_NAME_EN[sid] || '').toLowerCase();
    card.dataset.type = sp.type; card.dataset.rarity = sp.rarity; card.dataset.caught = isCaught ? '1' : '0';
    card.appendChild(makeThumb(sid, 44, !isSeen));
    const din = makeEl('div', 'din');
    const hint = '힌트: ' + dexAcquireHint(sid);
    if (!isSeen) {
      din.innerHTML = `<div class="dn">??? <span class="rar ${rar.cls}">${rar.name}</span></div><div class="dd">아직 만나지 못했어요</div><div class="dd dex-hint">${hint}</div>`;
    } else if (!isCaught) {
      din.innerHTML = `<div class="dn">${sp.name} <span class="rar ${rar.cls}">${rar.name}</span></div><div class="dd"><span style="color:${ty.color};font-weight:800">${ty.name}</span> · ${job.icon} ${job.name} · 포획하면 완성!</div><div class="dd dex-hint">${hint}</div>`;
    } else {
      const best = dexBestFor(sid);
      const badges = [];
      if (best.lv > 0) badges.push(`<span class="dex-best lv${best.lv >= MAX_LEVEL ? ' max' : ''}">Lv.${best.lv}</span>`);
      if (best.star > 0) badges.push(`<span class="dex-best star">★${best.star}</span>`);
      if (best.bond >= 2) badges.push(`<span class="dex-best bond">💖 Lv.${best.bond}</span>`);
      din.innerHTML = `<div class="dn">${sp.name} <span class="rar ${rar.cls}">${rar.name}</span></div><div class="dd"><span style="color:${ty.color};font-weight:800">${ty.name}</span> · ${job.icon} ${job.name}</div>${badges.length ? `<div class="dex-badges">${badges.join('')}</div>` : ''}<div class="dd">${sp.desc}</div>${no === 1 ? `<div class="dd" style="color:#2f9d7e;font-weight:700">아기 오리너구리 → 꼬마 탐험가 오리 → 왕관 오리 수호자</div>` : ''}`;
    }
    card.appendChild(din);
    grid.appendChild(card);
  }
  body.appendChild(grid);
  const empty = makeEl('div', 'dex-empty', '🔍 조건에 맞는 도감이 없어요 — 필터를 바꾸거나 검색어를 지워 보세요.');
  empty.dataset.dexEmpty = '1'; empty.hidden = true;
  body.appendChild(empty);
  // v1.1.0: 조합 레시피 기록
  body.appendChild(mixRecipeBook());
  applyDexFilters();
}
function renderSaveTab(body) {
  const meta = zoneMeta(game.zone, game.abyssFloor);
  const d = new Date(game.lastSave || Date.now());
  const card = makeEl('div', 'card',
    `<div style="font-weight:800;font-size:13px">현재 모험 기록</div>
     <div class="dd" style="font-size:11px;color:#7a6855;line-height:1.6;margin-top:4px">
     장소: ${meta.icon} ${meta.name} · 플레이 시간 ${fmtTime(game.playTime)}<br>
     도감 ${dexCaughtCount()}/24종 · 전투력 ⚡${partyPowerForMode(game.arena.mode, game.party)}<br>
     투기장 — 1:1 ${game.arena.solo.rp} RP (${tierOf(game.arena.solo.rp).name}) / 팀전 ${game.arena.team.rp} RP (${tierOf(game.arena.team.rp).name})<br>
     마지막 저장: ${d.toLocaleTimeString('ko-KR')}<br>
     포포몽 v${GAME_VERSION}</div>`);
  body.appendChild(card);
  const row = makeEl('div', 'rowline'); row.style.gap = '8px'; row.style.flexWrap = 'wrap';
  const bs = makeEl('button', 'btn'); bs.textContent = '💾 지금 저장'; bs.onclick = () => { saveGame(true); sfx('ok'); renderMenu(); };
  const bm = makeEl('button', 'btn alt'); bm.textContent = game.sound ? '🔊 소리: 켜짐' : '🔇 소리: 꺼짐';
  bm.onclick = () => { game.sound = !game.sound; audioSetMuted(game.sound); sfx('ok'); updateHUD(); renderMenu(); autoSave(); };
  row.appendChild(bs); row.appendChild(bm);
  body.appendChild(row);
  body.appendChild(makeEl('div', 'note', '자동 저장: 장소 이동 · 배틀 종료 · 상점 구매 · 상점 퀘스트 완료 · 발판/상자/퀘스트 달성 시 자동으로 저장돼요.'));
}
function renderShop() {
  updateModalCur();
  $('modalTabs').hidden = true;
  $('modalTitle').textContent = '🛒 잡화 상점';
  const body = $('modalBody'); const keepTop = modalKeepStart(body);
  body.appendChild(makeEl('div', 'note', `별가루 <b>✦ ${game.gold}</b> — 배틀과 퀘스트로 모아요!`));
  SHOP_ITEMS.forEach(it => {
    const item = it.egg ? { name: EGG_INFO[it.egg].name, desc: '부화장에서 개봉! ' + EGG_ODDS_TEXT[it.egg] } : ITEMS[it.key];
    const cnt = it.egg ? game.eggs.filter(e => e.rarity === it.egg).length : (game.bag[it.key] || 0);
    const row = makeEl('div', 'shoprow');
    row.appendChild(makeEl('div', 'sinfo', `<div class="sname">${item.name} <span class="scost">보유 ${it.egg ? '알' : ''} ×${cnt}</span></div><div class="sdesc">${item.desc}</div>`));
    const b = makeEl('button', 'btn sm', `✦ ${it.price} 구매`);
    b.dataset.buy = it.key;
    b.disabled = game.gold < it.price;
    b.onclick = () => buyShopItem(it.key);
    row.appendChild(b);
    body.appendChild(row);
  });
  modalKeepEnd(body, keepTop);
}
function buyShopItem(key) {
  const it = SHOP_ITEMS.find(s => s.key === key); if (!it) return;
  if (game.gold < it.price) { toast('별가루가 부족해요!'); return; }
  game.gold -= it.price;
  if (it.egg) addEgg(it.egg, 1); else addItem(key, 1);
  game.stats.shopBuys = (game.stats.shopBuys || 0) + 1;
  if (key === 'ballNormal') game.story.counters.boughtBallNormal = (game.story.counters.boughtBallNormal || 0) + 1;
  dailyBump('buy', 1);
  const boughtName = it.egg ? EGG_INFO[it.egg].name : ITEMS[key].name;
  sfx('coin'); toast(`🛍️ ${boughtName} 구매 완료! (${it.egg ? '보유 알' : '보유'} ${it.egg ? game.eggs.filter(e => e.rarity === it.egg).length : game.bag[key]}개)`);
  updateHUD(); updateQuestChip(); checkHiddenUnlocks();
  if (modalMode === 'shop') renderShop(); else renderMenu();
  autoSave();
}
function renderArenaTab(body) {
  const mode = game.arena.mode || 'solo';
  const rec = game.arena[mode], cfg = ARENA_MODES[mode];
  const myPower = partyPowerForMode(mode, game.party);
  const tier = tierOf(rec.rp), tIdx = tierIndexOf(rec.rp), rank = arenaRank(mode);
  const lead = game.party[0];
  // 모드 전환
  const seg = makeEl('div', 'seg');
  Object.keys(ARENA_MODES).forEach(mid => {
    const m = ARENA_MODES[mid];
    const b = makeEl('button', mid === mode ? 'on' : '', `${m.icon} ${m.name}`);
    b.dataset.arenaMode = mid;
    b.onclick = () => { game.arena.mode = mid; sfx('select'); renderMenu(); };
    seg.appendChild(b);
  });
  body.appendChild(seg);
  body.appendChild(makeEl('div', 'note', '시즌 1 · 시범 아레나(라이벌 AI) — 오프라인 기록은 이 기기에만 저장됩니다. 주간 보상은 시즌 종료 시 지급 예정.'));
  // 내 현황
  const card = makeEl('div', 'card');
  const row = makeEl('div', 'rowline');
  row.appendChild(makeThumb(lead.species, 44));
  const inf = makeEl('div', 'grow', `<div style="font-weight:800;font-size:13px">${lead.name} <span class="lv">Lv.${lead.level}</span> <span class="tierchip" style="background:${tier.color}">${tier.name}</span></div>
    <div class="psub" style="font-size:10.5px;color:#7a6855;margin-top:2px">${cfg.name} · ${rec.rp} RP · <b>${rank}위</b> · ⚡${myPower}</div>
    <div class="psub" style="font-size:10px;color:#7a6855">전적 ${rec.wins}승 ${rec.losses}패 · 최고 ${rec.best} RP</div>`);
  row.appendChild(inf);
  card.appendChild(row);
  const stg = makeEl('div', 'statgrid');
  stg.innerHTML = `<div class="statbox"><b>${rec.rp}</b><small>RP</small></div><div class="statbox"><b>${rank}위</b><small>내 순위</small></div><div class="statbox"><b>${rec.wins}</b><small>승리</small></div><div class="statbox"><b>${myPower}</b><small>전투력</small></div>`;
  card.appendChild(stg);
  body.appendChild(card);
  // 도전 상대 3
  const t1 = makeEl('div', 'sec-title', `🎯 도전 상대 <small>${mode === 'solo' ? '대표 파트너 1마리' : '파티 ' + game.party.length + '마리'}로 도전</small>`); body.appendChild(t1);
  ARENA_DIFFS.forEach(diff => {
    const rv = arenaPreview(mode, diff.id);
    const dc = makeEl('div', 'card diffcard');
    const head = makeEl('div', 'dhead');
    head.innerHTML = `<span class="dtitle">${diff.name}</span><span class="tag" style="color:#7a6855;background:#f4ecdd">${diff.tag}</span><span class="power-tag" style="margin-left:auto">⚡${rv.power}</span>`;
    dc.appendChild(head);
    const pv = makeEl('div', 'rival-preview');
    rv.team.forEach(c => pv.appendChild(makeEl('span', 'rv-chip', `${c.name} Lv.${c.level} ${TYPES[SPECIES[c.species].type].emoji}`)));
    dc.appendChild(pv);
    dc.appendChild(makeEl('div', 'reward-line', `<b>${rv.name}</b> · 승리: RP <b>+${cfg.rp[diff.id - 1]}</b> · 명예 코인 <b>+${cfg.coins[diff.id - 1]}</b> · 별가루 +${cfg.gold[diff.id - 1]} / 패배: RP -${cfg.loss[diff.id - 1]}`));
    const bt = makeEl('button', 'btn alt'); bt.style.marginTop = '6px'; bt.style.width = '100%';
    bt.textContent = `⚔️ ${diff.name} 도전`;
    bt.dataset.challenge = diff.id;
    bt.disabled = mode === 'solo' ? lead.hp <= 0 : !game.party.some(c => c.hp > 0);
    bt.onclick = () => { sfx('ok'); startArenaBattle(mode, diff.id); };
    dc.appendChild(bt);
    body.appendChild(dc);
  });
  // 랭킹 보드
  const t2 = makeEl('div', 'sec-title', `🏅 랭킹 보드 · ${cfg.name} <small>상위 라이벌 10명 (AI)</small>`); body.appendChild(t2);
  const board = makeEl('div', 'card'); board.style.padding = '4px 6px';
  RANK_RIVALS[mode].forEach((r, i) => {
    const rtier = tierOf(r.rp);
    const rrow = makeEl('div', 'rankrow');
    rrow.innerHTML = `<span class="rk">${i + 1}</span><span class="rname">${r.name}</span><span class="ranimal">${r.animal}</span><span class="tierchip" style="background:${rtier.color}">${rtier.name}</span><span class="rrp">${r.rp} RP</span>`;
    board.appendChild(rrow);
  });
  const meRow = makeEl('div', 'rankrow me');
  meRow.innerHTML = `<span class="rk">${rank}</span><span class="rname">${lead.name} (나)</span><span class="ranimal">${lead.name}</span><span class="tierchip" style="background:${tier.color}">${tier.name}</span><span class="rrp">${rec.rp} RP</span>`;
  board.appendChild(meRow);
  body.appendChild(board);
  // 시즌 주간 보상
  const t3 = makeEl('div', 'sec-title', '🎁 시즌 1 주간 티어 보상 <small>기준 RP · 시즌 종료 시 지급 예정</small>'); body.appendChild(t3);
  const tc = makeEl('div', 'card'); tc.style.padding = '6px 8px';
  TIERS.forEach((t, i) => {
    const tr = makeEl('div', 'tierrow' + (i === tIdx ? ' cur' : ''));
    tr.innerHTML = `<span class="tierchip" style="background:${t.color}">${t.name}</span><span style="flex:1">${t.reward}</span><span style="font-family:Galmuri11;font-size:10px;color:#7a6855">${t.min}+ RP</span>`;
    tc.appendChild(tr);
  });
  body.appendChild(tc);
  // 명예 상점
  const t4 = makeEl('div', 'sec-title', `🪙 명예 상점 <small>보유 명예 코인 ${game.coins} · 대전 승리로 획득</small>`); body.appendChild(t4);
  HONOR_SHOP.forEach(h => {
    const row = makeEl('div', 'shoprow');
    row.appendChild(makeEl('div', 'sinfo', `<div class="sname">${h.name} <span class="scost">보유 ×${game.bag[h.key] || 0}</span></div><div class="sdesc">${h.desc}</div>`));
    const b = makeEl('button', 'btn sm alt', `🪙 ${h.cost} 교환`);
    b.dataset.honor = h.key;
    b.disabled = game.coins < h.cost;
    b.onclick = () => buyHonorItem(h.key);
    row.appendChild(b);
    body.appendChild(row);
  });
}
function renderShopTab(body) {
  const eqC = equipCostume(), eqE = equipEffect();
  body.appendChild(makeEl('div', 'note', '💎 <b>별빛 다이아</b> — 시범판 · 추후 충전 연동 (지금은 플레이로만 무료 획득!)<br>획득처: 던전 보스 첫 클리어 · 도감 달성 · 투기장 티어 승급 · 퀘스트 보상. <b>코스튬·특수효과는 순수 꾸미기</b>로 능력치에 영향이 없어요(공정한 승부).'));
  const t0 = makeEl('div', 'sec-title', `👗 아바타(코스튬) ${eqC ? '<small>착용 중: ' + COSTUME_BY_ID[eqC].name + '</small>' : '<small>미착용</small>'}`); body.appendChild(t0);
  COSTUMES.forEach(c => {
    const owned = !!game.owned.costume[c.id];
    const locked = c.hidden && c.job && !game.hiddenUnlocked[c.job];
    const row = makeEl('div', 'shoprow');
    row.appendChild(makeEl('div', 'sinfo', `<div class="sname">${locked ? '🔒 ??? 히든 — ' + HIDDEN_JOBS[c.job].name + ' 해금 필요' : c.name}</div><div class="sdesc">${c.desc}</div>`));
    const b = makeEl('button', 'btn sm ' + (owned ? (eqC === c.id ? 'ghost' : '') : 'alt'));
    b.dataset.costume = c.id;
    if (locked) { b.textContent = '🔒 잠김'; b.disabled = true; }
    else if (owned) { b.textContent = eqC === c.id ? '착용 중 ✓' : '착용'; }
    else { b.textContent = `💎 ${c.price}`; b.disabled = game.diamonds < c.price; }
    b.onclick = () => { buyCostume(c.id); renderMenu(); };
    row.appendChild(b);
    body.appendChild(row);
  });
  const t1 = makeEl('div', 'sec-title', `✨ 특수효과 (오라 · 이펙트) ${eqE ? '<small>착용 중: ' + EFFECT_BY_ID[eqE].name + '</small>' : '<small>미착용</small>'}`); body.appendChild(t1);
  EFFECTS.forEach(e => {
    const owned = !!game.owned.effect[e.id];
    const jobMap = { sakura_blade: 'samurai', card_swirl: 'jester', arena_flame: 'gladiator' };
    const locked = e.hidden && jobMap[e.id] && !game.hiddenUnlocked[jobMap[e.id]];
    const row = makeEl('div', 'shoprow');
    row.appendChild(makeEl('div', 'sinfo', `<div class="sname">${locked ? '🔒 ??? 히든 — ' + HIDDEN_JOBS[jobMap[e.id]].name + ' 해금 필요' : e.name}</div><div class="sdesc">${e.desc} · 맵 이동 시 발밑 파티클 + 배틀 입장/공격 이펙트</div>`));
    const b = makeEl('button', 'btn sm ' + (owned ? (eqE === e.id ? 'ghost' : '') : 'alt'));
    b.dataset.effect = e.id;
    if (locked) { b.textContent = '🔒 잠김'; b.disabled = true; }
    else if (owned) { b.textContent = eqE === e.id ? '착용 중 ✓' : '착용'; }
    else { b.textContent = `💎 ${e.price}`; b.disabled = game.diamonds < e.price; }
    b.onclick = () => { buyEffect(e.id); renderMenu(); };
    row.appendChild(b);
    body.appendChild(row);
  });
  body.appendChild(makeEl('div', 'note', '착용 상태와 보유 목록은 자동 저장돼요. 캐릭터와 파트너 오리너구리 모두에게 함께 그려져요!'));
}
function openQuestModal() {
  if (game.state === 'battle' || game.state === 'transition' || game.state === 'dialog') return;
  game.state = 'menu'; modalMode = 'quest'; game.pathQueue.length = 0;
  $('modal').hidden = false; $('modalTabs').hidden = true;
  renderQuestModal(); sfx('ok');
}
function renderQuestModal() {
  $('modalTabs').hidden = true; updateModalCur();
  $('modalTitle').textContent = '📜 퀘스트 · 스토리';
  const body = $('modalBody'); const keepTop = modalKeepStart(body);
  const storyCard = makeEl('div', 'card');
  storyCard.innerHTML = `<div class="rowline"><b style="font-family:Jua;font-size:14px;font-weight:400">「흩어진 별빛 인장을 찾아서」</b><span class="power-tag" style="margin-left:auto">${Math.min(game.story.idx, MAIN_QUESTS.length)}/${MAIN_QUESTS.length}</span></div>
    <div class="note" style="margin-top:5px">별빛 인장 3개 — 풀숲 ✦ ${game.seals.meadow ? '획득!' : '미획득'} · 수정 ✦ ${game.seals.crystal ? '획득!' : '미획득'} · 별빛 ✦ ${game.seals.final ? '획득!' : '미획득'}</div>`;
  body.appendChild(storyCard);
  body.appendChild(makeEl('div', 'sec-title', '메인 퀘스트 <small>8단계 · 스토리</small>'));
  MAIN_QUESTS.forEach((q, i) => {
    const isCur = i === game.story.idx, done = i < game.story.idx;
    const p = isCur ? mainProgress() : { prog: done ? 1 : 0, target: 1 };
    const card = makeEl('div', 'card'); card.style.opacity = done ? 0.7 : isCur ? 1 : 0.55;
    card.innerHTML = `<div class="rowline"><b style="font-size:12.5px">${done ? '✅' : isCur ? '📌' : '🔒'} ${i + 1}. ${q.title}</b><span style="margin-left:auto;font-family:Galmuri11;font-size:10.5px;color:#7a6855">${p.prog}/${p.target}</span></div>
      <div class="dd" style="font-size:10.5px;color:#7a6855;margin-top:3px">${isCur ? q.hint + ' · ' : ''}보상: ${q.rewardText}</div>`;
    body.appendChild(card);
  });
  body.appendChild(makeEl('div', 'sec-title', '서브 퀘스트 <small>4개 · NPC 머리 위 ! / ? 확인</small>'));
  SIDE_QUESTS.forEach(q => {
    const st = game.story.side[q.id] || 0;
    const prog = st === 0 ? 0 : sideProgress(q.id), target = q.target || 1;
    const status = st === 0 ? '미수락' : st === 2 ? '완료 ✓' : (prog >= target ? '보상 수령 대기 ❗' : '진행 중');
    const card = makeEl('div', 'card');
    card.innerHTML = `<div class="rowline"><b style="font-size:12.5px">${st === 2 ? '✅' : '📜'} ${q.title}</b><span style="margin-left:auto;font-family:Galmuri11;font-size:10.5px;color:#7a6855">${st === 2 ? '' : prog + '/' + target}</span></div>
      <div class="dd" style="font-size:10.5px;color:#7a6855;margin-top:3px">${status} · 보상: ${q.rewardText}</div>`;
    body.appendChild(card);
  });
  body.appendChild(makeEl('div', 'sec-title', '히든 직업 해금 진행률 <small>파티 탭에서 전직!</small>'));
  Object.keys(HIDDEN_JOBS).forEach(id => {
    const hj = HIDDEN_JOBS[id], pr = hiddenProgress(id), un = !!game.hiddenUnlocked[id];
    const card = makeEl('div', 'card');
    card.innerHTML = `<div class="rowline"><b style="font-size:12.5px">${un ? hj.icon + ' ' + hj.name : '❓ ??? 히든'}</b><span style="margin-left:auto;font-family:Galmuri11;font-size:10.5px;color:#7a6855">${un ? '해금 ✓' : pr.cur + '/' + pr.target}</span></div>
      <div class="dd" style="font-size:10.5px;color:#7a6855;margin-top:3px">${un ? hj.desc : hj.unlockText}${un ? '' : ' · ' + pr.text}</div>`;
    body.appendChild(card);
  });
  modalKeepEnd(body, keepTop);
}

/* ───────────── 33. 입력 · 시작 · 메인 루프 ───────────── */
let lastTs = 0, fpsAcc = 0, fpsN = 0, fpsAvg = 60;
function loop(ts) {
  requestAnimationFrame(loop);
  const t = ts / 1000;
  let dt = lastTs ? Math.min(0.05, t - lastTs) : 0.016;
  if (!(dt > 0)) dt = 0.016;
  lastTs = t;
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= 0.5) { fpsAvg = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  if (battle) updateBattleAnim(dt); else updateFx(dt);
  if (game.state === 'title') { worldT += dt; }
  else updateWorld(dt);
  renderFrame(t, dt);
  updateFieldGuide();
  if (game.state === 'menu' && modalTab === 'eggs') refreshIncubatorDom();
  musicTick();
}
function enterGame() {
  $('startScreen').hidden = true; $('game').hidden = false;
  game.state = 'world';
  setupCanvas();
  loadMap();
  const meta = zoneMeta(game.zone, game.abyssFloor);
  musicSet(meta.music);
  const p = game.player;
  cam.x = clamp(p.px - view.w / 2, 0, Math.max(0, curMap.pxW - view.w));
  cam.y = clamp(p.py - view.h / 2, 0, Math.max(0, curMap.pxH - view.h));
  updateHUD(); updateQuestChip(); updateHint();
  showZoneTitle(meta);
}
function keyDir(e, down) {
  const k = e.key;
  if (k === 'ArrowUp' || k === 'w' || k === 'W') keys.up = down;
  else if (k === 'ArrowDown' || k === 's' || k === 'S') keys.down = down;
  else if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = down;
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = down;
  else return false;
  return true;
}
function bindInput() {
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.key === 'c' || e.key === 'C' || e.key === 'Shift') { if (!e.repeat) toggleTransform(); return; }
    if (e.key === 'x' || e.key === 'X') { if (!e.repeat) toggleAuto(); return; }
    if (keyDir(e, true)) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const ae = document.activeElement; if (ae && ae.tagName === 'BUTTON' && ae.blur) ae.blur();
      if (!e.repeat) pressA();
    }
    else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B') { if (!e.repeat) pressB(); }
  });
  window.addEventListener('keyup', (e) => { keyDir(e, false); });
  window.addEventListener('blur', () => { keys.up = keys.down = keys.left = keys.right = false; joyReset(); });
  // v1.1.1: 터치 드래그 조이스틱 (포인터 이동·놓기·취소는 윈도우에서 추적)
  window.addEventListener('pointermove', joyMove);
  window.addEventListener('pointerup', joyEnd);
  window.addEventListener('pointercancel', (e) => { if (joy.active && e.pointerId === joy.id) joyReset(); });
  const bindPush = (el, fn) => {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('on'); fn(); });
    const off = () => el.classList.remove('on');
    el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off);
  };
  bindPush($('btnA'), pressA);
  bindPush($('btnB'), pressB);
  $('btnMenu').addEventListener('click', () => { if (game.state === 'world') openMenu('party'); });
  const bt = $('btnTransform'); if (bt) bt.addEventListener('click', () => { toggleTransform(); });
  const ba = $('btnAuto'); if (ba) ba.addEventListener('click', () => { toggleAuto(); });
  $('modalClose').addEventListener('click', closeModal);
  $('modalBackdrop').addEventListener('click', closeModal);
  $('questChip').addEventListener('click', () => { if (game.state === 'world') openQuestModal(); });
  const eb = $('eggBadge'); if (eb) eb.addEventListener('click', () => { if (game.state === 'world') { openMenu('eggs'); } });
  const dbdg = $('dailyBadge'); if (dbdg) dbdg.addEventListener('click', () => { if (game.state === 'world') { openDailyModal(); } });
  document.querySelectorAll('#panelMain .cmd').forEach(b => {
    b.addEventListener('click', () => {
      if (!battle || battle.phase !== 'menu') return;
      const cmd = b.dataset.cmd;
      if (cmd === 'moves') { sfx('select'); openMovesPanel(); }
      else if (cmd === 'bag') { sfx('select'); openBagPanel(); }
      else if (cmd === 'party') { sfx('select'); openPartyPanel(false); }
      else if (cmd === 'run') { sfx('select'); playerRun(); }
    });
  });
  document.querySelectorAll('.back-btn').forEach(b => {
    b.addEventListener('click', () => { if (!battle) return; if (battle.phase === 'forceSwitch') return; sfx('cancel'); showMainMenu(); });
  });
  $('btnNew').addEventListener('click', () => { audioInit(); newGame(); enterGame(); });
  $('btnContinue').addEventListener('click', () => { audioInit(); if (loadGame()) enterGame(); else { newGame(); enterGame(); } });
}

/* ───────────── 34. 맵 검증 · 로스터 시트 · 테스트 훅 ───────────── */
function validateAllMaps() {
  const issues = [];
  const starts = { town: [9, 7], meadow: [1, 10], cave1: [3, 12], cave2: [2, 12], cave3: [2, 12], ruins: [1, 9] };
  const solidTypes = ['npc', 'sign', 'chest', 'shrub', 'heal', 'shrine', 'portal', 'spring', 'shop', 'arena', 'mixlab'];
  for (const id of Object.keys(MAPS)) {
    const m = MAPS[id];
    if (m.rows.length !== m.h) issues.push(`${id}: row count ${m.rows.length} != h ${m.h}`);
    m.rows.forEach((r, y) => { if (r.length !== m.w) issues.push(`${id}: row ${y} length ${r.length} != ${m.w}`); });
    for (const o of m.objects) {
      const w = o.w || 1, h = o.h || 1;
      if (o.x < 0 || o.y < 0 || o.x + w > m.w || o.y + h > m.h) { issues.push(`${id}/${o.id}: out of bounds`); continue; }
      const ch = (m.rows[o.y] || '')[o.x];
      if (ch && BLOCK_TILES[ch] && !['gate', 'barrier', 'spring', 'shop', 'arena'].includes(o.type)) issues.push(`${id}/${o.id}(${o.type}): on block tile '${ch}' at ${o.x},${o.y}`);
    }
    const solid = new Uint8Array(m.w * m.h);
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (BLOCK_TILES[(m.rows[y] || '')[x]]) solid[y * m.w + x] = 1;
    for (const o of m.objects) {
      if (solidTypes.includes(o.type)) {
        for (let yy = o.y; yy < o.y + (o.h || 1); yy++) for (let xx = o.x; xx < o.x + (o.w || 1); xx++) if (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h) solid[yy * m.w + xx] = 1;
      }
    }
    const st = starts[id];
    if (solid[st[1] * m.w + st[0]]) issues.push(`${id}: spawn ${st} blocked`);
    const vis = new Uint8Array(m.w * m.h); const q = [[st[0], st[1]]]; vis[st[1] * m.w + st[0]] = 1;
    for (let hd = 0; hd < q.length; hd++) {
      const [x, y] = q[hd];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
        const k = ny * m.w + nx; if (vis[k] || solid[k]) continue; vis[k] = 1; q.push([nx, ny]);
      }
    }
    const reach = (tx, ty) => {
      if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return false;
      if (vis[ty * m.w + tx]) return true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = tx + dx, ny = ty + dy; if (nx >= 0 && ny >= 0 && nx < m.w && ny < m.h && vis[ny * m.w + nx]) return true; }
      return false;
    };
    for (const o of m.objects) if (!reach(o.x, o.y)) issues.push(`${id}/${o.id}(${o.type}) at ${o.x},${o.y}: unreachable`);
  }
  for (const f of [1, 2, 3, 5, 6, 10]) {
    const d = buildAbyssDef(f);
    if (d.rows.length !== d.h) issues.push(`abyss${f}: row count`);
    d.rows.forEach((r, y) => { if (r.length !== d.w) issues.push(`abyss${f}: row ${y} length ${r.length}`); });
    for (const o of d.objects) if (o.x < 0 || o.y < 0 || o.x >= d.w || o.y >= d.h) issues.push(`abyss${f}/${o.id}: out of bounds ${o.x},${o.y}`);
  }
  return issues;
}
function drawRosterSheet(canvas, W, H) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#fdf6e8'); g.addColorStop(1, '#e6f6ef');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#3f3227'; ctx.font = '400 34px Jua, Pretendard'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('포포몽 (PopoMong) — 귀염뽀짝 동물 친구 24종 + 수호자 2종', 34, 40);
  ctx.font = '600 15px Pretendard'; ctx.fillStyle = '#7a6855';
  ctx.fillText('물 5 · 풀 5 · 불 5 · 번개 4 · 바위 5  ｜  검사·궁수·암살자·마법사·네크로맨서 (+ 히든 직업 3종)', 36, 72);
  const cols = 6, cellW = (W - 48) / cols, top = 96, rows = 5, cellH = (H - top - 20) / rows;
  const list = DEX_ORDER.map(s => ({ s, boss: false }));
  list.push({ s: 'moleKing', boss: true }, { s: 'capySage', boss: true });
  list.forEach((it, i) => {
    const cx0 = 24 + (i % cols) * cellW, cy0 = top + Math.floor(i / cols) * cellH;
    const sp = SPECIES[it.s], ty = TYPES[sp.type], job = JOBS[sp.job], rar = RARITY[sp.rarity];
    cEll(ctx, cx0 + cellW / 2, cy0 + cellH * 0.5, cellW * 0.44, cellH * 0.46, it.boss ? '#fff0d6' : '#ffffff', { lw: 2.6, stroke: '#e2d2b8' });
    const size = Math.min(cellW * 0.72, cellH * 0.62);
    drawCritter(ctx, it.s, cx0 + cellW / 2, cy0 + cellH * 0.42, size, { t: 0.6, yaw: -0.55, shadow: true });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#3f3227'; ctx.font = '400 18px Jua, Pretendard';
    ctx.fillText(it.boss ? '👑 ' + sp.name : (sp.dex + '. ' + sp.name), cx0 + cellW / 2, cy0 + cellH * 0.80);
    ctx.font = '700 12px Pretendard';
    ctx.fillStyle = ty.color;
    ctx.fillText(`${ty.emoji} ${ty.name} · ${job.icon} ${job.name} · ${it.boss ? '수호자' : rar.name}`, cx0 + cellW / 2, cy0 + cellH * 0.90);
  });
}
/* ───────────── 35. v1.1.0 펫 합성소(합성) 시스템 — v2.2: 메인 1 + 재료 다중(최대 6마리) 일괄 합성 ───────────── */
const MIX_MAX_MATERIALS = 6;           // 재료 펫 최대 칸 수 (메인 1 + 재료 6)
const MIX_MUT_STEP = 0.04;             // 재료 1마리 추가마다 별빛 변이 확률 +4%p
const MIX_MUT_CAP = 0.30;              // 별빛 변이 확률 상한 (과도한 폭발 방지)
const MIX_EXTRA_SYNERGY_MUL = 0.5;     // 2번째 재료부터 속성 시너지 스탯 보너스 50%만 누적
let mixSel = [];                 // [0] = 메인 펫 uid, [1..] = 재료 펫 uid (최대 MIX_MAX_MATERIALS마리)
let mixBusy = false;
let mixAnimPhase = null;   // null | 'combine' | 'burst' | 'result'
let mixLast = null;
let mixT1 = null, mixT2 = null;

function mixResetState() {
  clearTimeout(mixT1); clearTimeout(mixT2);
  mixSel = []; mixBusy = false; mixAnimPhase = null; mixLast = null;
}
function coresTotal() { return Object.keys(game.cores || {}).reduce((a, k) => a + (game.cores[k] || 0), 0); }
function displayNameOf(c) {
  const sp = SPECIES[c.species]; if (!sp) return c.name || '';
  if (c.mix && c.mix.title) return (c.mix.mutation ? '별빛 ' : '') + c.mix.title + ' ' + sp.name;
  return (c.mix && c.mix.mutation) ? '별빛 ' + sp.name : sp.name;
}
function applyCritterName(c) { c.name = displayNameOf(c); return c.name; }
function partyCritter(uid) { return game.party.find(c => c.uid === uid) || null; }
function findCritter(uid) { return game.party.find(c => c.uid === uid) || game.box.find(c => c.uid === uid) || null; }
function allCritters() { return game.party.concat(game.box); }

function mixSynergyFor(typeA, typeB) {
  if (typeA === typeB) return MIX_SAME_SYNERGY;
  const k = [typeA, typeB].sort().join('|');
  return MIX_TYPE_SYNERGY[k] || MIX_SAME_SYNERGY;
}
function mixMatUids(matArg) {
  if (Array.isArray(matArg)) return matArg.slice();
  return matArg == null ? [] : [matArg];
}
/* v2.2: 메인 펫 1마리 + 재료 펫 1~6마리.
   · 결과는 메인 펫 계승(종·이름·속성 기준): 메인 Lv + 재료 수만큼 레벨업
   · 재료마다: 스탯 보너스 누적(보유 보너스 절반 이월 + 재료 보유 보너스 절반 누적) + 메인과의 속성 시너지(첫 재료 100%, 이후 50%)
   · 등급 점수 = 재료 등급이 메인보다 높으면 2 · 같으면 1 · 낮으면 0 → 1마리는 1점 이상, 여러 마리는 2점 이상이면 등급 ▲
   · 별빛 변이 확률 = 12% + (등급 점수≥1 ? 3%p : 0) + 재료 1마리당 +4%p (최대 30%)
   · 초월 ★ 은 메인·재료 중 가장 높은 값(Math.max)을 계승 */
function mixPlan(uidMain, matArg) {
  const matUids = mixMatUids(matArg);
  const a = findCritter(uidMain);
  if (!a) return { ok: false, reason: '합성할 메인 펫을 찾을 수 없어요' };
  if (!matUids.length) return { ok: false, reason: '재료 펫을 1마리 이상 넣어 주세요' };
  if (matUids.length > MIX_MAX_MATERIALS) return { ok: false, reason: `재료 펫은 최대 ${MIX_MAX_MATERIALS}마리까지 넣을 수 있어요` };
  if (matUids.includes(a.uid)) return { ok: false, reason: '메인 펫은 재료 칸에 넣을 수 없어요' };
  if (new Set(matUids).size !== matUids.length) return { ok: false, reason: '같은 펫을 재료로 두 번 넣을 수 없어요' };
  const spA = SPECIES[a.species];
  if (!spA) return { ok: false, reason: '알 수 없는 펫이에요' };
  if (spA.boss) return { ok: false, reason: '수호자는 합성할 수 없어요' };
  const mats = [];
  for (const u of matUids) {
    const c = findCritter(u); if (!c) return { ok: false, reason: '재료 펫을 찾을 수 없어요' };
    const sp = SPECIES[c.species]; if (!sp) return { ok: false, reason: '알 수 없는 펫이에요' };
    if (sp.boss) return { ok: false, reason: '수호자는 합성할 수 없어요' };
    mats.push(c);
  }
  // 실수 소모 방지 ①: 지금 동행 중인 펫(함께 싸우는 파티 펫)은 재료로 소모할 수 없다 — 메인으로만 (동행 해제 후에는 재료 가능)
  const following = followTargets();
  const fMat = mats.find(c => following.includes(c.uid));
  if (fMat) return { ok: false, reason: `🐾 ${fMat.name}은(는) 지금 동행 중이라 재료로 쓸 수 없어요 — 메인으로 골라 주세요` };
  // 실수 소모 방지 ②: 파티의 마지막 남은 펫은 재료로 소모할 수 없다
  const aInParty = game.party.some(c => c.uid === a.uid);
  const partyMatCount = mats.filter(c => game.party.some(p => p.uid === c.uid)).length;
  if (!aInParty && partyMatCount > 0 && partyMatCount >= game.party.length) return { ok: false, reason: '파티에 남은 마지막 펫은 재료로 쓸 수 없어요 — 메인으로 골라 주세요' };

  const n = mats.length;
  const rA = Math.max(0, RARITY_ORDER.indexOf(spA.rarity));
  const perMat = mats.map((c, i) => {
    const sp = SPECIES[c.species];
    const rB = Math.max(0, RARITY_ORDER.indexOf(sp.rarity));
    const syn = mixSynergyFor(spA.type, sp.type);
    const w = i === 0 ? 1 : MIX_EXTRA_SYNERGY_MUL;
    const pts = rB > rA ? 2 : rB === rA ? 1 : 0;
    return { c, sp, rB, syn, w, pts, sameRank: rB === rA, rarityName: RARITY[RARITY_ORDER[rB]].name };
  });
  const rankPoints = perMat.reduce((s, m) => s + m.pts, 0);
  const rankUp = n === 1 ? rankPoints >= 1 : rankPoints >= 2;
  const rarityIdx = Math.min(3, rA + (rankUp ? 1 : 0));

  const bA = a.bonus || { hp: 0, atk: 0, def: 0 };
  const bSum = { hp: bA.hp || 0, atk: bA.atk || 0, def: bA.def || 0 };
  const synBonus = { hp: 0, atk: 0, def: 0 };
  perMat.forEach(m => {
    const b = m.c.bonus || { hp: 0, atk: 0, def: 0 };
    bSum.hp += b.hp || 0; bSum.atk += b.atk || 0; bSum.def += b.def || 0;
    synBonus.hp += Math.round(m.syn.bonus.hp * m.w);
    synBonus.atk += Math.round(m.syn.bonus.atk * m.w);
    synBonus.def += Math.round(m.syn.bonus.def * m.w);
  });
  const baseBonus = { hp: Math.floor(bSum.hp / 2) + synBonus.hp, atk: Math.floor(bSum.atk / 2) + synBonus.atk, def: Math.floor(bSum.def / 2) + synBonus.def };
  const mutChance = Math.min(MIX_MUT_CAP, Math.round((MIX_MUTATION_CHANCE + (rankPoints >= 1 ? 0.03 : 0) + MIX_MUT_STEP * Math.max(0, n - 1)) * 1000) / 1000);

  // 시너지 칭호: 재료별 (메인 속성 × 재료 속성) 시너지를 순서대로 중복 제거해 합친다 — 1마리일 때는 기존과 완전히 동일
  const synList = [];
  perMat.forEach(m => { if (!synList.some(s => s.id === m.syn.id)) synList.push(m.syn); });
  const titles = synList.map(s => s.title);
  const title = titles.join('·');
  const mainSyn = perMat[0].syn;
  const moves = [];
  synList.forEach(s => { if (s.move && MOVES[s.move] && !moves.includes(s.move)) moves.push(s.move); });
  const speciesList = [a.species].concat(mats.map(c => c.species));
  // 레시피 키: 1마리일 때는 기존처럼 '종A+종B'(정렬), 여러 마리는 등장 종을 정렬해 '+'로 잇는다
  const recipeKey = speciesList.slice().sort().join('+');
  const rec = (game.mixRecipes || {})[recipeKey];
  const level = Math.min(MAX_LEVEL, a.level + n);   // 재료 1마리당 경험치 = 레벨 +1
  const sameType = perMat.every(m => m.sp.type === spA.type);
  const maxTranscend = Math.max(a.transcend || 0, ...mats.map(c => c.transcend || 0));
  return {
    ok: true, a, mats, n, spA, spR: spA, syn: mainSyn, synergyList: synList, titles, title,
    sameRank: perMat.every(m => m.sameRank), rankUp, rankPoints, perMat,
    resParent: a, species: a.species, resParentInParty: aInParty,
    level, baseBonus, synBonus, mutChance, maxTranscend,
    rarityFromIdx: rA, rarityIdx, recipeKey, recorded: !!rec, recipeCount: rec ? rec.count : 0,
    moves, prefixId: mainSyn.id, sameType, typeA: spA.type, typeB: perMat[0].sp.type, recipeSpecies: speciesList,
  };
}
function mixPreview(uidMain, matArg, opts = {}) {
  const P = mixPlan(uidMain, matArg); if (!P.ok) return P;
  let mut = false;
  if (opts.forceMutation !== undefined) mut = !!opts.forceMutation;
  else if (opts.roll) mut = Math.random() < P.mutChance;
  const bonus = {
    hp: P.baseBonus.hp + (P.rankUp ? 2 : 0) + (mut ? MIX_MUTATION.bonus.hp : 0),
    atk: P.baseBonus.atk + (P.rankUp ? 1 : 0) + (mut ? MIX_MUTATION.bonus.atk : 0),
    def: P.baseBonus.def + (P.rankUp ? 1 : 0) + (mut ? MIX_MUTATION.bonus.def : 0),
  };
  const title = P.title || '';
  const name = (mut ? '별빛 ' : '') + (title ? title + ' ' : '') + P.spR.name;
  const moves = P.moves.slice();
  if (mut && MIX_MUTATION.move && !moves.includes(MIX_MUTATION.move)) moves.push(MIX_MUTATION.move);
  const tier = ((P.a.mix && P.a.mix.tier) || 0) + P.mats.reduce((s, c) => s + ((c.mix && c.mix.tier) || 0), 0) + 1;
  const pvC = { species: P.species, level: P.level, bonus: Object.assign({}, bonus), mix: { tier } };
  const powerBefore = critterPower(P.a) + P.mats.reduce((s, c) => s + critterPower(c), 0);
  const powerStrong = Math.max(critterPower(P.a), ...P.mats.map(c => critterPower(c)));
  return Object.assign({}, P, {
    mutation: mut, bonus, name, title, colors: mut ? MIX_MUTATION.colors : P.syn.colors, aura: mut ? MIX_MUTATION.aura : P.syn.aura,
    moves, tier, powerBefore, powerStrong, powerAfter: critterPower(pvC),
    rarityFromName: RARITY[RARITY_ORDER[P.rarityFromIdx]].name, rarityName: RARITY[RARITY_ORDER[P.rarityIdx]].name,
    recipeLabel: P.a.name + ' + ' + P.mats.map(c => c.name).join(' + '),
  });
}
function doMix(uidMain, matArg, opts = {}) {
  const useForce = opts.forceMutation !== undefined;
  const pv = mixPreview(uidMain, matArg, { roll: !useForce && opts.roll !== false, forceMutation: opts.forceMutation });
  if (!pv.ok) return pv;
  const a = pv.a, mats = pv.mats;
  const res = createCritter(pv.species, pv.level, { jobOverride: a.jobOverride || null });
  res.bonus = { hp: pv.bonus.hp, atk: pv.bonus.atk, def: pv.bonus.def };
  // v2.0: 합성 시 부모의 초월(영구 강화)은 가장 높은 쪽을 계승 — 절대 초기화되지 않는다
  res.transcend = pv.maxTranscend;
  res.evolvedStage = res.transcend;
  res.bond = bondOf(a); res.bondLv = bondLvFor(res.bond);   // v2.2.0: 합성해도 메인 펫과의 호감도는 그대로 계승
  res.mix = { tier: pv.tier, rankUp: pv.rankUp, prefixId: pv.prefixId, title: pv.title, aura: pv.aura, colors: pv.colors,
    mutation: !!pv.mutation, recipeKey: pv.recipeKey, fusedFrom: pv.recipeSpecies.slice(), materials: pv.n, at: Date.now() };
  res.name = pv.name;
  pv.moves.forEach(mv => addMoveSilent(res, mv));
  res.hp = bossMaxHp(res);
  const rm = (uid) => { let i = game.party.findIndex(c => c.uid === uid); if (i >= 0) { game.party.splice(i, 1); return 'party'; } i = game.box.findIndex(c => c.uid === uid); if (i >= 0) { game.box.splice(i, 1); return 'box'; } return null; };
  const consumedUids = [a.uid].concat(mats.map(c => c.uid));
  consumedUids.forEach(rm);
  let slot;
  if (pv.resParentInParty) { game.party.unshift(res); slot = 'party'; } else { game.box.push(res); slot = 'box'; }
  game.followTeam = (game.followTeam || []).filter(u => !consumedUids.includes(u));
  const rec = (game.mixRecipes && game.mixRecipes[pv.recipeKey]) || { key: pv.recipeKey, speciesA: mats[0].species, speciesB: a.species, count: 0, bestPower: 0 };
  rec.count++; rec.nameA = a.name; rec.nameB = mats.map(c => c.name).join(' + '); rec.resultSpecies = pv.species; rec.resultName = pv.name;
  rec.prefix = pv.syn.title; rec.prefixes = pv.titles.slice(); rec.mutation = !!pv.mutation; rec.rankUp = pv.rankUp; rec.lastPower = critterPower(res);
  rec.materialCount = mats.length; rec.at = Date.now();
  rec.bestPower = Math.max(rec.bestPower || 0, rec.lastPower);
  game.mixRecipes[pv.recipeKey] = rec;
  game.stats.mixes = (game.stats.mixes || 0) + 1;
  game.mixCount = (game.mixCount || 0) + 1;
  dailyBump('mix', 1);
  dexMarkCaught(pv.species);
  syncFieldPets(false);
  checkDexMilestones(); checkHiddenUnlocks();
  updateHUD(); updateQuestChip();
  autoSave();
  return { ok: true, preview: pv, result: res, recipe: rec, slot, consumed: consumedUids.length, consumedUids };
}
/* ───────────── 36. v1.1.0 오픈필드: 동행 펫 · 야생 몬스터 · 영혼석 코어 ───────────── */
const field = { mons: [], eggs: [], pets: [], trail: [[0, 0]], zoneKey: null, spawnT: 2, uidSeq: 1, eggSeq: 1 };

function followTargets() {
  const t = (game.followTeam || []).filter(uid => game.party.some(c => c.uid === uid));
  const base = t.length ? t : game.party.slice(0, FIELD.MAX_FOLLOW).map(c => c.uid);
  return base.slice(0, FIELD.MAX_FOLLOW);
}
function syncFieldPets() {
  const p = game.player; if (!p) return;
  const want = followTargets();
  const prev = field.pets || [];
  const next = [];
  want.forEach((uid, i) => {
    let pet = prev.find(q => q.uid === uid);
    if (!pet) {
      const off = i === 0 ? [0, 6] : i === 1 ? [-22, 14] : [22, 14];
      pet = { uid, slot: i, px: p.px + off[0], py: p.py + off[1], dir: p.dir || 'down', bob: 0, state: 'follow', target: null,
        atkCd: 0.25 + i * 0.14, lunge: 0, hitT: 0, downT: 0, regenT: 0, kx: 0, ky: 0,
        yaw: dirYaw(p.dir || 'down'), movingNow: false, walkT: 0, skillReadyAt: 0, buffUntil: 0 };
    }
    pet.slot = i;
    next.push(pet);
  });
  field.pets = next;
  game.partner = next[0] || null;
}
function resetFieldForMap(p, dir) {
  if (!p) return;
  field.trail = initTrail(p.px, p.py, dir || 'down');
  field.pets = []; field.eggs = []; field.mons = [];
  syncFieldPets();
  field.zoneKey = curMap ? curMap.key : null;
  field.spawnT = FIELD.RESPAWN;
  spawnInitialMonsters();
}
function fieldMonCap() {
  if (!curMap || game.zone === 'town') return 0;
  return clamp(Math.round((curMap.w * curMap.h) / 85), 4, 6);   // v1.1.1: 필드마다 4~6마리
}
function fieldPickSpawnNear(p, minTiles, maxTiles) {
  // v1.1.1: 필드 입장 직후 플레이어 시야 안(가까운 거리)에 야생 몬스터가 이미 살아 움직이게
  const rt = curMap; if (!rt || !p) return null;
  const cands = [];
  for (let y = 0; y < rt.h; y++) for (let x = 0; x < rt.w; x++) {
    if (!canWalk(x, y)) continue;
    if (rt.tiles[y][x] === 'm') continue;
    const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
    if (d < minTiles || d > maxTiles) continue;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 4) continue;   // 화면(시야) 안
    if (field.mons.some(m => m.x === x && m.y === y)) continue;
    if (rt.objects.some(o => (o.type === 'exit' || o.type === 'stairs' || o.type === 'shrine' || o.type === 'portal' || o.type === 'clue' || o.type === 'plate' || o.type === 'chest') && o.x === x && o.y === y)) continue;
    cands.push([x, y]);
  }
  if (!cands.length) return null;
  return cands[Math.floor(Math.random() * cands.length)];
}
function fieldWalkable(px, py) {
  const rt = curMap; if (!rt) return false;
  if (px < 12 || py < 12 || px > rt.pxW - 12 || py > rt.pxH - 12) return false;
  const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
  if (tx < 0 || ty < 0 || tx >= rt.w || ty >= rt.h) return false;
  if (rt.solid[ty * rt.w + tx]) return false;
  if (rt.tiles[ty][tx] === 'm') return false;
  return true;
}
function fieldPickSpawn(minDist) {
  const rt = curMap, p = game.player; if (!rt || !p) return null;
  const cands = [];
  for (let y = 0; y < rt.h; y++) for (let x = 0; x < rt.w; x++) {
    if (!canWalk(x, y)) continue;
    if (rt.tiles[y][x] === 'm') continue;
    if (rt.objects.some(o => (o.type === 'exit' || o.type === 'stairs' || o.type === 'shrine' || o.type === 'portal' || o.type === 'clue' || o.type === 'plate' || o.type === 'chest') && o.x === x && o.y === y)) continue;
    if (Math.hypot(x - p.x, y - p.y) < minDist) continue;
    cands.push([x, y]);
  }
  if (!cands.length) return null;
  return cands[Math.floor(Math.random() * cands.length)];
}
function fieldPickWild() {
  if (game.zone === 'abyss') {
    const f = game.abyssFloor || 1;
    return { s: ABYSS_SPECIES[Math.floor(Math.random() * ABYSS_SPECIES.length)], level: 13 + f * 2 + Math.floor(Math.random() * 3) };
  }
  return pickFromTable(game.zone);
}
function makeFieldMonster(species, level, tx, ty, opts = {}) {
  const sp = SPECIES[species]; if (!sp) return null;
  const lv = clamp(level | 0 || 1, 1, MAX_LEVEL);
  const rar = sp.rarity || 'common';
  const hpMult = rar === 'legend' ? 1.0 : rar === 'rare' ? 0.9 : 0.8;
  const hp0 = Math.max(14, Math.round((sp.base.hp * (1 + 0.11 * (lv - 1)) + 6) * hpMult));
  const hp = opts.elite ? Math.round(hp0 * 1.4) : hp0;   // v2.1.2: ★정예는 HP ×1.4
  const m = {
    id: field.uidSeq++, species, level: lv, name: sp.name, type: sp.type, rarity: rar,
    px: tx * TILE + TILE / 2, py: ty * TILE + TILE / 2, x: tx, y: ty, homeX: tx, homeY: ty,
    tx: tx, ty: ty, dir: 'down', hp, maxHp: hp, state: 'wander', mt: 0, target: null,
    spawnT: 0.45, flashT: 0, hurtT: 0, kx: 0, ky: 0, atkCd: 0.4, bob: Math.random() * 6,
    stun: 0, eggForce: !!(opts.egg || opts.core), elite: !!opts.elite,
    size: rar === 'legend' ? 46 : rar === 'rare' ? 42 : rar === 'uncommon' ? 38 : 36,
    yaw: dirYaw('down'), movingNow: false, walkT: 0,
  };
  field.mons.push(m);
  return m;
}
function makeWildMonster(species, level, tx, ty) {
  // v2.1.2: 자연 출현 야생 몬스터는 10% 확률로 「★정예」 (금빛 오라 · HP ×1.4 · 알 드랍 ×3 · 별가루/경험치 ×1.5)
  return makeFieldMonster(species, level, tx, ty, { elite: Math.random() < EGG_DROP_ELITE_CHANCE });
}
function spawnInitialMonsters() {
  // v1.1.1: 필드 입장 직후 가까운 거리(시야 안)에 4~6마리가 이미 살아 움직이게 배치 → 나가자마자 동행 펫이 반응
  const cap = fieldMonCap(); if (!cap || !game.player) return;
  for (let i = 0; i < cap; i++) {
    const pick = fieldPickWild();
    let t = fieldPickSpawnNear(game.player, 1.7, i === 0 ? 3.0 : 4.2);
    if (!t) t = fieldPickSpawnNear(game.player, 1.2, 5.5);
    if (!t) t = fieldPickSpawn(3.0);
    if (t) { const m = makeWildMonster(pick.s, pick.level, t[0], t[1]); if (m) m.spawnT = 0.3; }
  }
}
/* v1.1.1: 처치 시 동료 즉시 합류 대신 등급별 「펫 알」이 떨어져 자석 루팅 → game.eggs 보관함 (부화장에서 가챠 부화!) */
function spawnEggDrop(eggRarity, px, py, opts = {}) {
  const info = EGG_INFO[eggRarity] || EGG_INFO.common;
  const egg = {
    id: field.eggSeq++, rarity: info.id, px, py, z: 14, vx: (Math.random() - 0.5) * 80, vy: -40 - Math.random() * 30,
    t: 0, grace: opts.grace !== undefined ? opts.grace : FIELD.CORE_GRACE, magnet: false, seed: Math.random() * 6,
  };
  field.eggs.push(egg);
  spawnFloater(px, py - 38, '🥚 ' + info.name + (opts.elite ? ' ★정예' : '') + '!', opts.elite ? '#ffe066' : '#fff1b8', 1.15);
  sfx('evolve');
  return egg;
}
function updateEggs(dt) {
  const p = game.player; if (!p) return;
  for (let i = field.eggs.length - 1; i >= 0; i--) {
    const c = field.eggs[i];
    c.t += dt;
    if (c.t < 0.5) {
      c.px += c.vx * dt; c.py += c.vy * dt; c.vx *= (1 - 2.2 * dt); c.vy *= (1 - 2.2 * dt);
      c.z = Math.max(0, 14 * (1 - c.t / 0.5));
    } else c.z = 0;
    if (c.t < c.grace) continue;
    const dx = p.px - c.px, dy = p.py - 8 - c.py, d = Math.hypot(dx, dy) || 1;
    const mag = FIELD.CORE_MAGNET * (game.auto ? 1.6 : 1);
    if (!c.magnet && (d < mag || c.t > 16)) c.magnet = true;
    if (c.magnet) {
      const sp = Math.min(d, (220 + (c.t - c.grace) * 260) * dt);
      c.px += dx / d * sp; c.py += dy / d * sp;
      if (d <= FIELD.CORE_PICK) collectEgg(c, i);
    }
  }
}
function collectEgg(egg, idx) {
  if (idx === undefined) idx = field.eggs.indexOf(egg);
  if (idx >= 0) field.eggs.splice(idx, 1);
  const info = EGG_INFO[egg.rarity] || EGG_INFO.common;
  if (game.eggs.length >= 60) { toast('알 보관함이 가득 찼어요! (최대 60개)', 1800); return; }
  game.eggs.push({ id: game.eggSeq++, rarity: info.id });
  game.stats.eggsFound = (game.stats.eggsFound || 0) + 1;
  game.stats.fieldCores = (game.stats.fieldCores || 0) + 1;   // 구 세이브 호환 카운터
  dailyBump('eggfind', 1);
  const p = game.player;
  sfx('catch');
  if (p) {
    spawnRing(p.px, p.py - 6, info.color, 0.4);
    spawnParts(p.px, p.py - 10, [info.color, info.glow, '#fff6b0'], 14, 'star', 1.1);
    spawnFloater(p.px, p.py - 46, '🥚 ' + info.name + ' 획득!', '#fff6b0', 1.4);
  }
  toast(`🥚 ${josa(info.name, '을', '를')} 주웠어요! 메뉴 「부화」 부화장에 넣어 부화시켜 보세요 (보유 알 ${eggsOwnedCount()})`, 2200);
  updateHUD(); updateQuestChip(); autoSave();
}
function fieldGainExp(c, amt) {
  if (!c || amt <= 0) return;
  c.exp += amt;
  let up = false, ups = 0;
  while (c.level < MAX_LEVEL && c.exp >= expNext(c.level)) {
    c.exp -= expNext(c.level);
    const oldMax = bossMaxHp(c); c.level++;
    const newMax = bossMaxHp(c);
    c.hp = Math.min(newMax, c.hp + Math.max(1, newMax - oldMax));
    up = true; ups++;
    for (const [lv, mv] of SPECIES[c.species].learn) { if (lv === c.level) addMoveSilent(c, mv); }
    const evo = SPECIES[c.species].evolve;
    if (evo && c.level >= evo.level) {
      const oldName = c.name, to = evo.to;
      c.species = to;
      applyCritterName(c);
      dexMarkCaught(to);
      const evoMax = bossMaxHp(c); c.hp = Math.min(evoMax, c.hp + Math.max(0, evoMax - newMax));
      game.stats.evolutions++;
      showBanner('✨ 진화!', `${oldName} → ${c.name}`);
      const p0 = game.player;
      if (p0) spawnParts(p0.px, p0.py - 14, ['#fff6b0', '#ffd166', '#b79cff', '#8be17a'], 22, 'star', 1.4);
      sfx('evolve');
    }
  }
  if (up) {
    dailyBump('levelup', ups);
    bondAdd(c, BOND_LEVELUP_GAIN * ups, {});   // v2.2.0: 레벨업 호감도 +3
    petSay(c, 'levelup');
    sfx('levelup');
    const p0 = game.player;
    if (p0) {
      spawnFloater(p0.px, p0.py - 52, 'Lv.' + c.level + '!', '#ffe58a', 1.1);
      spawnRing(p0.px, p0.py - 6, '#ffe58a', 0.55);
      spawnSkillFx('ring', p0.px, p0.py - 4, '#ffe58a', '#fff6b0', 1.1);
      if (SKILL_UNLOCKS.includes(c.level)) {
        const un = petSkillDefs(c.species).find(q => q.lv === c.level);
        spawnSkillFx('beam', p0.px, p0.py - 4, un ? un.color : '#ffe58a', '#fff6b0', 1.3);
        if (un) { showBanner('🔓 스킬 해금!', `${c.name} — ${un.name}`, 1700); spawnFloater(p0.px, p0.py - 72, '🔓 ' + un.name, un.soft || '#fff6b0', 1.4); }
      }
      if (c.level >= MAX_LEVEL && (c.transcend || 0) < TRANSCEND_MAX) {
        showBanner('🌟 만렙 달성!', `${c.name} Lv.${MAX_LEVEL} — 파티 창에서 [환생] 가능!`, 2200);
      }
    }
    updateHUD();
  }
}
function fieldPetHit(pet, c, m, mods) {
  mods = mods || {};
  const sp = SPECIES[c.species], ty = TYPES[sp.type];
  const mult = typeMult(sp.type, m.type);
  const jid = jobIdOf(c);
  const passive = unlockedPassive(c);
  const critCh = (jid === 'assassin' ? 0.25 : jid === 'archer' ? 0.15 : 0.08) + (passive ? 0.06 : 0) + (mods.critBonus || 0) + bondBonusOf(c).crit + dexMasteryBonusFor(c).crit;   // v2.3.0: 도감 마스터리 크리 보너스
  const crit = Math.random() < critCh;
  const base = statsOf(c).atk * 0.46 + c.level * 0.42;
  const mixM = 1 + Math.min(2, ((c.mix && c.mix.tier) || 0)) * 0.05;
  const buffM = pet && pet.buffUntil && worldT < pet.buffUntil ? (pet.buffPower || 1.25) : 1;   // v2.2.1: 호감도 스킬 강화 버프 배율
  const pasM = passive ? 1.10 : 1;
  const skM = mods.mult || 1;
  const dmg = Math.max(1, Math.round(base * mult * mixM * buffM * pasM * skM * (0.85 + Math.random() * 0.3) * (crit ? 1.5 : 1)));
  m.hp = Math.max(0, m.hp - dmg);
  m.flashT = 0.16; m.hurtT = 0.24;
  const a = Math.atan2(m.py - pet.py, m.px - pet.px);
  m.kx += Math.cos(a) * (mods.skill ? 150 : 90); m.ky += Math.sin(a) * (mods.skill ? 150 : 90);
  const pk = ty.id === 'fire' ? 'ember' : ty.id === 'electric' ? 'spark' : ty.id === 'grass' ? 'petal' : ty.id === 'rock' ? 'star' : 'star';
  spawnParts(m.px, m.py - 8, [ty.deep, ty.soft, '#ffffff'], crit ? 12 : 8, pk, crit ? 1.15 : 0.9);
  spawnRing(m.px, m.py - 6, ty.deep, crit ? 0.34 : 0.26);
  if (mods.skill) {
    // 속성×직업 스킬의 3D 전용 이펙트 (화염 기둥·번개·빙결·치유 링 등)
    spawnSkillFx(mods.skill.fx, m.px, m.py - 4, mods.skill.color, mods.skill.soft, skM >= 2 ? 1.35 : 1);
    spawnFloater(pet.px, pet.py - 54, mods.skill.name + (mods.bondPow ? ' 💖' : '') + '!', mods.skill.soft || '#fff6b0', 1.05);
  } else if (crit) {
    spawnSkillFx('burst', m.px, m.py - 6, '#ffe14d', '#fff6b0', 0.8);
  }
  spawnFloater(m.px + ((pet.slot || 0) - 1) * 12, m.py - 30, (crit ? '급소 ' : '') + dmg + (mult > 1 ? '!' : ''), crit ? '#ffe14d' : mult > 1 ? '#ff9a7a' : '#ffffff', 0.75);
  sfx('hit');
  if (m.hp <= 0) killFieldMonster(m, c);
  else if (m.state === 'wander') { m.state = 'chase'; m.mt = 0; }
}
function castFieldSkill(pet, c, tgt, sk) {
  const p = game.player;
  const bsk = bondSkillOf(c);            // v2.2.1: Lv.3 단짝 +10% · Lv.5 절친 +20% 스킬 위력
  const powM = bsk.powMult;
  if (bsk.active) {
    pet.bondSkillAt = worldT; pet.bondSkillTitle = bsk.title;
    spawnFloater(pet.px, pet.py - 70, `💖 ${bsk.title} 스킬 강화!`, '#ff8fb3', 1.05);
  }
  if (sk.kind === 'heal') {
    let healed = 0;
    game.party.forEach(q => { if (q.hp > 0) { const b = q.hp; q.hp = Math.min(bossMaxHp(q), q.hp + Math.round(bossMaxHp(q) * 0.16 * powM)); healed += q.hp - b; } });
    spawnSkillFx('ring', pet.px, pet.py - 4, sk.color, sk.soft, 1.2);
    spawnSkillFx('beam', pet.px, pet.py - 4, sk.color, sk.soft, 1.0);
    spawnFloater(pet.px, pet.py - 54, sk.name + '! +' + healed, '#b8f5c9', 1.15);
    if (p) spawnRing(p.px, p.py - 6, sk.color, 0.5);
    petSay(c, 'skill');
    updateHUD();
    return;
  }
  if (sk.kind === 'buff') {
    pet.buffUntil = worldT + 8;
    pet.buffPower = 1 + 0.25 * powM;    // 공격 피해 +25% → 단짝 +27.5% · 절친 +30%
    spawnSkillFx('ring', pet.px, pet.py - 4, sk.color, sk.soft, 1.25);
    spawnSkillFx('beam', pet.px, pet.py - 4, sk.color, sk.soft, 1.1);
    spawnFloater(pet.px, pet.py - 54, sk.name + '! 공격↑', sk.soft, 1.15);
    petSay(c, 'skill');
    return;
  }
  const targets = sk.kind === 'aoe'
    ? field.mons.filter(m => m.hp > 0 && m.spawnT <= 0 && Math.hypot(m.px - tgt.px, m.py - tgt.py) < 120).slice(0, 4)
    : [tgt];
  if (!targets.length) targets.push(tgt);
  targets.forEach((m, k) => fieldPetHit(pet, c, m, { mult: sk.mult * powM * (k ? 0.7 : 1), skill: sk, bondPow: bsk.active ? bsk.pow : 0 }));
  petSay(c, 'skill');   // v2.2.0: 스킬 시전 말풍선 (처치 승리 말풍선이 먼저 뜨면 승리 대사가 우선)
  if (sk.kind === 'drain') {
    const heal = Math.round(bossMaxHp(c) * 0.09 * powM);
    c.hp = Math.min(bossMaxHp(c), c.hp + heal);
    spawnFloater(pet.px, pet.py - 44, '흡수 +' + heal, '#ff9db5', 0.9);
    if (p) spawnSkillFx('ring', c && game.partner && game.partner.uid === c.uid ? c.hp * 0 + pet.px : pet.px, pet.py - 4, '#b79cff', '#fff6b0', 0.9);
  }
  updateHUD();
}
function killFieldMonster(m, killer) {
  m.hp = 0;
  const idx = field.mons.indexOf(m); if (idx >= 0) field.mons.splice(idx, 1);
  game.stats.fieldKills = (game.stats.fieldKills || 0) + 1;
  dailyBump('kill', 1);
  const gold = Math.round((6 + m.level * 3 + Math.floor(Math.random() * 5)) * (m.elite ? 1.5 : 1));
  addGold(gold);
  const exp = Math.round((6 + m.level * 2) * (m.elite ? 1.5 : 1));
  if (killer) {
    fieldGainExp(killer, exp);
    bondWinGain(killer);   // v2.2.0: 오픈필드 동행 전투 승리 → 호감도 +1 (펫당 8초 쿨다운)
    petSay(killer, 'win'); // 승리 말풍선 (펫당 18~30초 쿨다운 · 동시 1개)
  }
  const lead = game.party[0];
  if (lead && lead !== killer) fieldGainExp(lead, Math.floor(exp * 0.5));
  const ty = TYPES[m.type];
  spawnParts(m.px, m.py - 10, [ty.deep, ty.soft, '#fff6b0'], 16, 'star', 1.3);
  spawnRing(m.px, m.py - 8, ty.deep, 0.45);
  const dust = 1 + Math.max(0, RARITY_ORDER.indexOf(m.rarity));
  addStardust(dust);
  const drops = [{ label: '+' + gold + ' ✦', color: '#ffd166' }, { label: '+' + dust + ' ✨', color: '#c9b6ff' }];
  if (game.player) spawnLootBurst(m.px, m.py - 12, drops, { x: game.player.px, y: game.player.py - 16 });
  // v2.1.2: 알 드랍 밸런스 — 등급별 기본 확률 × 지역 배율 × 정예 ×3 (일반 야생 한 자리 수~10%대)
  const chance = m.eggForce ? 1 : eggDropChance(m.rarity, game.zone, { elite: !!m.elite });
  if (Math.random() < chance) spawnEggDrop(m.rarity, m.px, m.py, { elite: !!m.elite });
  incubatorBattleWin();   // v1.1.1: 필드 사냥 1승 → 부화장 슬롯 시간 단축!
  sfx('coin');
  updateHUD();
}
function monsterAttack(m, tgt) {
  let c = null, px = 0, py = 0;
  if (tgt.isPlayer) { c = game.party[0]; px = game.player.px; py = game.player.py; }
  else { c = partyCritter(tgt.uid); px = tgt.px; py = tgt.py; }
  if (!c || c.hp <= 0) return;
  const dmg = Math.max(1, Math.round(2 + m.level * 0.42 + Math.random() * 2));
  const before = c.hp;
  c.hp = Math.max(1, c.hp - dmg);
  const dealt = before - c.hp;
  spawnFloater(px, py - 34, '-' + dealt, '#ff8a7a', 0.75);
  spawnParts(px, py - 10, ['#ff8a7a', '#ffd166'], 6, 'star', 0.7);
  if (!tgt.isPlayer) {
    tgt.hitT = 0.22;
    const a = Math.atan2(tgt.py - m.py, tgt.px - m.px);
    const nx = tgt.px + Math.cos(a) * 8, ny = tgt.py + Math.sin(a) * 8;
    if (fieldWalkable(nx, ny)) { tgt.px = nx; tgt.py = ny; }
  }
  if (c.hp <= 1 && !tgt.isPlayer && tgt.downT <= 0) {
    tgt.downT = 5; tgt.state = 'down'; tgt.target = null;
    spawnFloater(px, py - 50, '💫 기절', '#fff6b0', 1.1);
    toast(`💫 ${c.name}이(가) 기절했어요! 잠시 후 일어나요`, 1400);
  }
  updateHUD();
}
function moveMonsterTowards(m, tx, ty, speed, dt) {
  const dx = tx - m.px, dy = ty - m.py, d = Math.hypot(dx, dy) || 1;
  const st = Math.min(d, speed * dt);
  const nx = m.px + dx / d * st, ny = m.py + dy / d * st;
  if (fieldWalkable(nx, ny)) { m.px = nx; m.py = ny; }
  else if (fieldWalkable(nx, m.py)) m.px = nx;
  else if (fieldWalkable(m.px, ny)) m.py = ny;
  else m.mt = 0;
  m.x = Math.floor(m.px / TILE); m.y = Math.floor(m.py / TILE);
  m.movingNow = true; m.walkT = (m.walkT || 0) + dt;
  if (Math.abs(dx) > Math.abs(dy)) m.dir = dx > 0 ? 'right' : 'left'; else m.dir = dy > 0 ? 'down' : 'up';
}
function updateField(dt) {
  if (!curMap || !game.player || game.state !== 'world') return;
  const p = game.player;
  if (field.zoneKey !== curMap.key) { field.zoneKey = curMap.key; field.mons = []; field.eggs = []; }
  field.spawnT -= dt;
  if (field.spawnT <= 0) {
    field.spawnT = FIELD.RESPAWN;
    const cap = fieldMonCap();
    if (cap && field.mons.length < cap) {
      const pick = fieldPickWild();
      const t = fieldPickSpawn(5.5);
      if (t) makeWildMonster(pick.s, pick.level, t[0], t[1]);
    }
  }
  for (let i = field.mons.length - 1; i >= 0; i--) {
    const m = field.mons[i];
    m.bob += dt; m.movingNow = false;
    stepYaw(m, dirYaw(m.dir), dt, 11);
    m.flashT = Math.max(0, m.flashT - dt);
    m.hurtT = Math.max(0, m.hurtT - dt);
    if (m.spawnT > 0) { m.spawnT -= dt; continue; }
    if (m.stun > 0) { m.stun = Math.max(0, m.stun - dt); continue; }   // v1.1.1: 선제 기절 중에는 멈춤
    if (Math.abs(m.kx) > 4 || Math.abs(m.ky) > 4) {
      const nx = m.px + m.kx * dt, ny = m.py + m.ky * dt;
      if (fieldWalkable(nx, m.py)) m.px = nx; else m.kx = 0;
      if (fieldWalkable(m.px, ny)) m.py = ny; else m.ky = 0;
      m.kx *= Math.max(0, 1 - 8 * dt); m.ky *= Math.max(0, 1 - 8 * dt);
      m.x = Math.floor(m.px / TILE); m.y = Math.floor(m.py / TILE);
      continue;
    }
    let tgt = null, best = FIELD.MON_AGGRO;
    for (const pet of field.pets) {
      if (pet.state === 'down' || pet.downT > 0) continue;
      const c = partyCritter(pet.uid); if (!c || c.hp <= 0) continue;
      const d = Math.hypot(pet.px - m.px, pet.py - m.py);
      if (d < best) { best = d; tgt = pet; }
    }
    if (!tgt) {
      const alive = field.pets.some(pet => pet.state !== 'down' && pet.downT <= 0);
      if (!alive) {
        const dp = Math.hypot(p.px - m.px, p.py - m.py);
        if (dp < FIELD.MON_AGGRO) { best = dp; tgt = { isPlayer: true, uid: -1, px: p.px, py: p.py }; }
      }
    }
    if (tgt) {
      m.state = 'chase'; m.target = tgt.isPlayer ? 'player' : tgt.uid;
      if (best > FIELD.MON_ATTACK_RANGE) moveMonsterTowards(m, tgt.px, tgt.py, FIELD.MON_CHASE_SPEED, dt);
      else {
        m.atkCd -= dt;
        if (m.atkCd <= 0) { m.atkCd = FIELD.MON_ATTACK_CD; monsterAttack(m, tgt); }
      }
      continue;
    }
    if (m.state !== 'wander') { m.state = 'wander'; m.target = null; m.tx = Math.floor(m.px / TILE); m.ty = Math.floor(m.py / TILE); m.mt = 0.6 + Math.random(); }
    m.mt -= dt;
    if (m.mt <= 0) {
      if (Math.random() < 0.16) { m.tx = Math.floor(m.px / TILE); m.ty = Math.floor(m.py / TILE); m.mt = 0.9 + Math.random() * 1.0; }
      else {
        for (let tn = 0; tn < 6; tn++) {
          const ox = m.homeX + Math.round((Math.random() - 0.5) * 6), oy = m.homeY + Math.round((Math.random() - 0.5) * 6);
          if (ox >= 0 && oy >= 0 && ox < curMap.w && oy < curMap.h && canWalk(ox, oy) && curMap.tiles[oy][ox] !== 'm') { m.tx = ox; m.ty = oy; break; }
        }
        m.mt = 1.9 + Math.random() * 1.9;
      }
    }
    const gx = m.tx * TILE + TILE / 2, gy = m.ty * TILE + TILE / 2;
    if (Math.hypot(gx - m.px, gy - m.py) > 6) moveMonsterTowards(m, gx, gy, FIELD.MON_SPEED, dt);
  }
  updateEggs(dt);
}
function updatePet(pet, i, dt, inWorld) {
  const p = game.player, c = partyCritter(pet.uid);
  pet.movingNow = false;
  pet.lunge = Math.max(0, pet.lunge - dt * 4); pet.hitT = Math.max(0, pet.hitT - dt);
  if (!c) return;
  if (pet.downT > 0) {
    pet.downT -= dt; pet.state = 'down'; pet.bob *= 0.8;
    if (pet.downT <= 0) {
      c.hp = Math.max(1, Math.floor(bossMaxHp(c) * 0.3));
      pet.state = 'follow';
      spawnParts(pet.px, pet.py - 14, ['#8be17a', '#ffffff'], 10, 'star', 0.7);
      spawnFloater(pet.px, pet.py - 44, '회복!', '#8be17a', 0.9);
    }
    return;
  }
  if (game.transform && game.party[0] && pet.uid === game.party[0].uid) {
    // 교감 변신 중 대표는 플레이어가 대신 그려지므로 전투에 뛰어들지 않는다
    pet.state = 'follow'; pet.target = null;
    const tp0 = field.trail[Math.min(4, field.trail.length - 1)] || [p.px, p.py];
    pet.px = lerp(pet.px, tp0[0], Math.min(1, dt * 8)); pet.py = lerp(pet.py, tp0[1], Math.min(1, dt * 8));
    return;
  }
  // v2.2.0: 오픈필드 말풍선 — 교감 직후 예약 대사 · 마을 산책 · 저체력
  if (inWorld) {
    if (pet.pendingSay) { const ln = pet.pendingSay; pet.pendingSay = null; sayPetNow(pet, c, ln); }
    if (game.zone === 'town') {
      pet.chatT = (pet.chatT || 0) + dt;
      if (pet.chatT >= 3.2) {
        pet.chatT = 0;
        if (p && p.moving) petSay(c, bondLvOf(c) >= 5 && Math.random() < 0.35 ? 'max' : 'walk');
      }
    }
    if (c.hp > 0 && c.hp / Math.max(1, bossMaxHp(c)) < 0.32) petSay(c, 'lowhp');
  }
  if (c.hp <= 0) c.hp = 1;
  if (inWorld && pet.state === 'follow' && c.hp < bossMaxHp(c)) {
    pet.regenT += dt;
    if (pet.regenT >= 1) { pet.regenT = 0; c.hp = Math.min(bossMaxHp(c), c.hp + Math.max(1, Math.round(bossMaxHp(c) * 0.01))); }
  }
  pet.atkCd = Math.max(0, pet.atkCd - dt);
  let tgt = pet.target != null ? field.mons.find(m => m.id === pet.target && m.hp > 0) : null;
  if (tgt && Math.hypot(tgt.px - p.px, tgt.py - p.py) > FIELD.PET_HUNT) tgt = null;
  if (inWorld && !tgt) {
    let best = FIELD.PET_HUNT, cand = null;
    for (const m of field.mons) {
      if (m.hp <= 0 || m.spawnT > 0) continue;
      const d = Math.hypot(m.px - p.px, m.py - p.py);
      if (d < best) { best = d; cand = m; }
    }
    if (cand && field.pets.some(q => q !== pet && q.target === cand.id)) {
      let best2 = FIELD.PET_HUNT, alt = null;
      for (const m of field.mons) {
        if (m.hp <= 0 || m.spawnT > 0 || m === cand) continue;
        if (field.pets.some(q => q !== pet && q.target === m.id)) continue;
        const d = Math.hypot(m.px - p.px, m.py - p.py);
        if (d < best2) { best2 = d; alt = m; }
      }
      if (alt) cand = alt;
    }
    tgt = cand;
  }
  pet.target = tgt ? tgt.id : null;
  if (tgt && inWorld) {
    const ang = i * 2.094 + 0.6;
    let gx = tgt.px + Math.cos(ang) * 30, gy = tgt.py + Math.sin(ang) * 20 + 4;
    if (!fieldWalkable(gx, gy)) { gx = tgt.px; gy = tgt.py; }   // v2.2: 사냥 자리도 용암·벽 타일에는 잡지 않는다
    const dx = gx - pet.px, dy = gy - pet.py, d = Math.hypot(dx, dy);
    if (d > 5) {
      const sp = Math.min(d, FIELD.PET_SPEED * dt);
      const nx = pet.px + dx / d * sp, ny = pet.py + dy / d * sp;
      if (fieldWalkable(nx, ny)) { pet.px = nx; pet.py = ny; }
      else if (fieldWalkable(nx, pet.py)) pet.px = nx;
      else if (fieldWalkable(pet.px, ny)) pet.py = ny;
      pet.movingNow = true; pet.walkT = (pet.walkT || 0) + dt;
      pet.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      pet.bob = Math.abs(Math.sin(worldT * 14 + i)) * 2.4;
    } else pet.bob *= 0.8;
    const dt2 = Math.hypot(tgt.px - pet.px, tgt.py - pet.py);
    if (dt2 <= FIELD.PET_ATTACK_RANGE && pet.atkCd <= 0) {
      pet.atkCd = FIELD.PET_ATTACK_CD * (game.auto ? 0.85 : 1) * (i === 0 ? 0.92 : 1);
      pet.lunge = 1;
      const sk = highestActiveSkill(c);
      if (sk && worldT >= (pet.skillReadyAt || 0)) {
        const cd = bondSkillCooldown(c, sk);   // v2.2.1: 단짝 −12% · 절친 −20%
        pet.skillReadyAt = worldT + cd;
        pet.lastSkillCd = cd; pet.lastSkillAt = worldT; pet.lastSkillName = sk.name; pet.lastSkillBondLv = bondLvOf(c);
        castFieldSkill(pet, c, tgt, sk);
      } else fieldPetHit(pet, c, tgt);
    }
    pet.state = 'chase';
    return;
  }
  pet.state = 'follow';
  const GAP = 8 + i * 7;
  const tp = field.trail[Math.min(GAP, field.trail.length - 1)] || [p.px, p.py];
  const perp = i === 1 ? -20 : i === 2 ? 20 : 0;
  let tx = tp[0], ty = tp[1];
  if (perp) {
    const older = field.trail[Math.min(GAP + 4, field.trail.length - 1)] || tp;
    const vx = tp[0] - older[0], vy = tp[1] - older[1], vl = Math.hypot(vx, vy) || 1;
    tx += (-vy / vl) * perp; ty += (vx / vl) * perp;
  }
  const dx = tx - pet.px, dy = ty - pet.py, d = Math.hypot(dx, dy);
  if (d > 2) {
    const fast = d > TILE * 2.2 ? 430 : (p.moving ? 290 : 200);
    const sp = Math.min(d, fast * dt);
    let nx = pet.px + dx / d * sp, ny = pet.py + dy / d * sp;
    if (!fieldWalkable(nx, ny)) {   // v2.2: 동행 펫도 용암·벽 타일 위로는 절대 못 간다
      if (fieldWalkable(nx, pet.py)) ny = pet.py;
      else if (fieldWalkable(pet.px, ny)) nx = pet.px;
      else { nx = pet.px; ny = pet.py; }
    }
    pet.px = nx; pet.py = ny; pet.movingNow = true; pet.walkT = (pet.walkT || 0) + dt;
    if (Math.abs(dx) > Math.abs(dy)) pet.dir = dx > 0 ? 'right' : 'left'; else pet.dir = dy > 0 ? 'down' : 'up';
    pet.bob = Math.abs(Math.sin(worldT * 11 + i * 1.3)) * 2.2;
  } else pet.bob *= 0.85;
  if (Math.hypot(pet.px - p.px, pet.py - p.py) > TILE * 9) { pet.px = p.px; pet.py = p.py; }
}
function toggleFollow(uid) {
  const cur = followTargets();
  let next;
  if (cur.includes(uid)) {
    if (cur.length <= 1) { toast('동행 펫은 최소 1마리 필요해요'); return; }
    next = cur.filter(u => u !== uid);
  } else {
    if (cur.length >= FIELD.MAX_FOLLOW) { toast(`동행 펫은 최대 ${FIELD.MAX_FOLLOW}마리까지예요`); return; }
    next = cur.concat([uid]);
  }
  game.followTeam = next;
  syncFieldPets();
  sfx('ok'); updateHUD(); autoSave();
  if (game.state === 'menu') renderMenu();
}

/* ───────────── 37. 오픈필드 드로우 (몬스터 · 코어 · 동행 펫) ───────────── */
function drawMixAura(ctx, x, y, color, t, strong) {
  ctx.save();
  const pulse = 0.55 + Math.sin(t * 4 + x * 0.05) * 0.2;
  ctx.globalAlpha = strong ? 0.5 * pulse + 0.25 : 0.32 * pulse + 0.12;
  ctx.strokeStyle = color; ctx.lineWidth = strong ? 3.2 : 2.4;
  ctx.beginPath(); ctx.ellipse(x, y, 23, 8.5, 0, 0, TAU); ctx.stroke();
  if (strong) {
    for (let i = 0; i < 3; i++) {
      const a = t * 2 + i * TAU / 3;
      ctx.globalAlpha = 0.85; ctx.fillStyle = i % 2 ? '#fff6b0' : color;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * 19, y - 18 + Math.sin(a * 1.3) * 6, 2.2, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}
function drawFieldFriendBadge(ctx, pet, c, size, t) {
  // v2.2.1: 오픈필드 이름표 — 호감도 Lv.5 💖 절친이면 선명한 분홍 배지
  pet.badgeRect = null;
  if (bondLvOf(c) < 5) return;
  const label = '💖 절친';
  ctx.save();
  ctx.font = '800 9.5px Pretendard, sans-serif';
  const tw = ctx.measureText(label).width;
  const bw = Math.ceil(tw + 12), bh = 15;
  const bx = Math.round(pet.px - bw / 2);
  const by = Math.round(pet.py - 4 - size * 0.56 - 22 + Math.sin(t * 3 + (pet.slot || 0)) * 1.2);
  pet.badgeRect = { x: bx, y: by, w: bw, h: bh };
  ctx.shadowColor = 'rgba(105, 20, 60, 0.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
  const gr = ctx.createLinearGradient(0, by, 0, by + bh);
  gr.addColorStop(0, '#ffe6f0'); gr.addColorStop(1, '#ffbdd7');
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 7.5); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#ff7cab'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 7.5); ctx.stroke();
  ctx.fillStyle = '#7a1038'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5);
  ctx.restore();
}
function drawFieldPet(ctx, pet, t) {
  const c = partyCritter(pet.uid); if (!c) return;
  if (game.transform && game.party[0] && pet.uid === game.party[0].uid) return;
  const size = pet.slot === 0 ? 38 : 34;
  ctx.save();
  if (pet.state === 'down') ctx.globalAlpha = 0.45;
  const bob = Math.sin(t * 2.4 + pet.slot * 1.3) * 1.4 - pet.bob;
  const hop = pet.lunge > 0 ? Math.sin(pet.lunge * Math.PI) * 5 : 0;
  if (c.mix && c.mix.aura) drawMixAura(ctx, pet.px, pet.py + 2, c.mix.aura, t, !!c.mix.mutation);
  drawCritter(ctx, c.species, pet.px, pet.py - 4 + bob - hop, size, { t, critter: c, yaw: pet.yaw, moving: !!pet.movingNow, walkT: pet.walkT || t, lunge: pet.lunge, shadow: true, hurt: pet.hitT > 0 });
  if (pet.slot === 0) drawCostume(ctx, equipCostume(), pet.px, pet.py - 17 + bob, 0.62, pet.dir, t, true);
  if (pet.hitT > 0) {
    ctx.save(); ctx.globalAlpha = 0.4 * (pet.hitT / 0.22); ctx.fillStyle = '#ff7a6a';
    ctx.beginPath(); ctx.arc(pet.px, pet.py - 4, size * 0.4, 0, TAU); ctx.fill(); ctx.restore();
  }
  const mx = bossMaxHp(c), pct = clamp(c.hp / mx, 0, 1);
  if (pct < 1 || pet.state === 'chase') {
    const bw = 24, bx = pet.px - bw / 2, by = pet.py - 4 - size * 0.56;
    ctx.fillStyle = 'rgba(18,22,32,0.72)'; ctx.beginPath(); ctx.roundRect(bx - 1, by - 1, bw + 2, 5, 2.5); ctx.fill();
    ctx.fillStyle = pct < 0.3 ? '#ff7a6a' : pct < 0.6 ? '#ffd166' : '#6fe08a';
    ctx.beginPath(); ctx.roundRect(bx, by, Math.max(2, bw * pct), 3, 1.5); ctx.fill();
  }
  if (pet.state === 'down') {
    ctx.font = 'bold 12px Pretendard'; ctx.textAlign = 'center';
    ctx.fillText('💫', pet.px, pet.py - size * 0.62 - 4 + Math.sin(t * 6) * 2);
  }
  drawFieldFriendBadge(ctx, pet, c, size, t);
  ctx.restore();
}
function drawFieldMonster(ctx, m, t) {
  const sp = SPECIES[m.species]; if (!sp) return;
  const sz = m.size || 36;
  ctx.save();
  if (m.spawnT > 0) {
    const k = clamp(1 - m.spawnT / 0.45, 0, 1);
    ctx.globalAlpha = k;
    ctx.save(); ctx.globalAlpha = (1 - k) * 0.8; ctx.strokeStyle = RARITY_AURA[m.rarity] || '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(m.px, m.py, 10 + k * 26, 0, TAU); ctx.stroke(); ctx.restore();
  }
  const auraCol = RARITY_AURA[m.rarity] || RARITY_AURA.common;
  ctx.save();
  ctx.globalAlpha = 0.55 + Math.sin(t * 3 + m.bob) * 0.18;
  ctx.strokeStyle = auraCol; ctx.lineWidth = m.rarity === 'legend' ? 3.2 : m.rarity === 'rare' ? 2.8 : 2.2;
  ctx.beginPath(); ctx.ellipse(m.px, m.py + 14, sz * 0.44, sz * 0.16, 0, 0, TAU); ctx.stroke();
  if (m.rarity === 'rare' || m.rarity === 'legend') {
    ctx.globalAlpha = 0.45; ctx.fillStyle = auraCol;
    ctx.beginPath(); ctx.ellipse(m.px, m.py + 14, sz * 0.44, sz * 0.16, 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
  if (m.elite) {
    // v2.1.2: ★정예 금빛 점선 링 — 일반 몬스터와 한눈에 구별
    ctx.save(); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.4; ctx.globalAlpha = 0.72 + Math.sin(t * 5 + m.bob) * 0.2;
    ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 18;
    ctx.beginPath(); ctx.ellipse(m.px, m.py + 14, sz * 0.58, sz * 0.23, 0, 0, TAU); ctx.stroke(); ctx.restore();
  }
  if (m.state === 'chase') {
    ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = '#ff6b5a'; ctx.font = 'bold 15px Jua, Pretendard'; ctx.textAlign = 'center';
    ctx.fillText('!', m.px, m.py - sz * 0.72 - 8 + Math.sin(t * 12) * 1.5); ctx.restore();
  }
  const bob = Math.sin(t * 2.8 + m.bob) * 1.5;
  const hurt = m.flashT > 0;
  if (!hurt || Math.floor(m.flashT * 40) % 2 === 0) drawCritter(ctx, m.species, m.px, m.py - 2 + bob, sz, { t, yaw: m.yaw, moving: !!m.movingNow, walkT: m.walkT || t, shadow: true, hurt });
  if (hurt) {
    ctx.save(); ctx.globalAlpha = 0.5 * (m.flashT / 0.16); ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(m.px, m.py - 2, sz * 0.42, 0, TAU); ctx.fill(); ctx.restore();
  }
  const pct = clamp(m.hp / m.maxHp, 0, 1);
  const near = game.player && Math.hypot(m.px - game.player.px, m.py - game.player.py) < TILE * 4.5;
  if (pct < 1 || m.state === 'chase' || near) {
    const bw = 30, bx = m.px - bw / 2, by = m.py - sz * 0.70 - 12;
    ctx.fillStyle = 'rgba(18,22,32,0.75)'; ctx.beginPath(); ctx.roundRect(bx - 1.5, by - 1.5, bw + 3, 7, 3.5); ctx.fill();
    ctx.fillStyle = pct < 0.3 ? '#ff7a6a' : pct < 0.6 ? '#ffd166' : '#6fe08a';
    ctx.beginPath(); ctx.roundRect(bx, by, Math.max(2, bw * pct), 4, 2); ctx.fill();
    ctx.font = '700 9px Pretendard'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const lbl = `${m.elite ? '★정예 ' : ''}${m.name} Lv.${m.level}`;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(18,22,32,0.82)'; ctx.strokeText(lbl, m.px, by - 4);
    ctx.fillStyle = '#fff7e6'; ctx.fillText(lbl, m.px, by - 4);
  }
  ctx.restore();
}
function drawFieldEgg(ctx, c, t) {
  const info = EGG_INFO[c.rarity] || EGG_INFO.common;
  const bob = Math.sin(t * 4 + c.seed) * 3;
  const x = c.px, y = c.py - 12 - (c.z || 0) + bob;
  ctx.save();
  ctx.globalAlpha = 0.3; ctx.fillStyle = '#1a2230';
  ctx.beginPath(); ctx.ellipse(c.px, c.py + 8, 10, 4, 0, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(x, y, 1, x, y, 26);
  g.addColorStop(0, info.glow); g.addColorStop(0.55, info.color); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha = 0.5; ctx.fillStyle = g; ctx.fillRect(x - 28, y - 28, 56, 56);
  ctx.globalAlpha = 1;
  // 달걀 모양 (등급별 색상 · 반점 · 광택)
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 2 + c.seed) * 0.16);
  ctx.beginPath(); ctx.ellipse(0, 0, 10.5, 13.5, 0, 0, TAU);
  ctx.fillStyle = '#fffaf0'; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.globalAlpha = 0.55; ctx.fillStyle = info.color; ctx.beginPath(); ctx.ellipse(0, 9, 12, 9, 0, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1; ctx.lineWidth = 2.6; ctx.strokeStyle = OL; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = info.color; ctx.beginPath(); ctx.ellipse(-4, 3, 2.6, 2.2, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4, 7, 2.2, 1.8, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(1, -5, 1.8, 1.5, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(-3, -6.5, 2, 0, TAU); ctx.fill();
  ctx.restore();
  for (let i = 0; i < 3; i++) {
    const a = t * 3 + i * 2.1 + c.seed;
    ctx.globalAlpha = 0.5 + Math.sin(t * 7 + i * 2) * 0.4;
    ctx.fillStyle = i % 2 ? '#fff6b0' : info.glow;
    const sx = x + Math.cos(a) * 17, sy = y + Math.sin(a * 1.4) * 13;
    ctx.beginPath(); for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4; const rr = k % 2 ? 1.1 : 3.2; ctx.lineTo(sx + Math.cos(an) * rr, sy + Math.sin(an * 1) * rr); } ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

/* ───────────── 38. 합성소 UI — v2.2: 왼쪽 메인 1칸 + 오른쪽 재료 여러 칸 ───────────── */
function makeMixThumb(c, size) {
  const cv = document.createElement('canvas'); cv.width = size * 2; cv.height = size * 2;
  const ctx = cv.getContext('2d');
  if (c.mix && c.mix.aura) {
    ctx.save(); ctx.globalAlpha = 0.3; ctx.fillStyle = c.mix.aura;
    ctx.beginPath(); ctx.arc(size, size, size * 0.92, 0, TAU); ctx.fill(); ctx.restore();
  }
  drawCritter(ctx, c.species, size, size + 6, size * 1.36, { t: 0.3, critter: c, yaw: -0.62, shadow: false });
  cv.style.width = size + 'px'; cv.style.height = size + 'px';
  return cv;
}
function mixPetRow(c, selected, selIdx) {
  const sp = SPECIES[c.species], ty = TYPES[sp.type], rar = RARITY[sp.rarity];
  const row = makeEl('button', 'mix-card' + (selected ? ' on' : '') + (selected === '메인' ? ' main' : ''));
  row.dataset.mixPet = c.uid;
  if (selected) row.dataset.mixRole = selected === '메인' ? 'main' : 'mat';
  row.appendChild(makeMixThumb(c, 40));
  const info = makeEl('div', 'minfo');
  const mixBadge = c.mix ? (c.mix.hatched
    ? `<span class="mixbadge" style="background:${c.mix.aura}">✦ 별빛 변이</span>`
    : `<span class="mixbadge" style="background:${c.mix.aura}">${c.mix.mutation ? '✦ ' : ''}합성 ${c.mix.tier}</span>`) : '';
  const followBadge = followTargets().includes(c.uid) ? '<span class="mixbadge follow">🐾 동행</span>' : '';
  const tr = c.transcend || 0;
  info.innerHTML = `<div class="mname">${c.name}${mixBadge}${followBadge}</div><div class="msub">Lv.${c.level}${tr > 0 ? ` · ★${tr}` : ''} · <b style="color:${ty.color}">${ty.emoji} ${ty.name}</b> · ${rar.name} · ⚡${critterPower(c)}</div>`;
  row.appendChild(info);
  if (selected) row.appendChild(makeEl('span', 'msel' + (selected === '메인' ? ' main' : ''), selected));
  row.onclick = () => mixToggleSelect(c.uid);
  return row;
}
function mixToggleSelect(uid) {
  if (mixBusy) return;
  const c = findCritter(uid); if (!c) return;
  sfx('select');
  const i = mixSel.indexOf(uid);
  if (i >= 0) mixSel.splice(i, 1);
  else if (mixSel.length === 0) mixSel.push(uid);                    // 첫 선택 = 메인
  else if (followTargets().includes(uid)) {                         // 동행 중인 펫은 재료로 소모 불가(실수 방지)
    toast('🐾 동행 중인 펫은 재료로 넣을 수 없어요 — 메인으로 골라 주세요 (해제는 파티 탭에서)', 2000); return;
  } else if (mixSel.length >= 1 + MIX_MAX_MATERIALS) {
    toast(`재료 칸이 가득 찼어요! (최대 ${MIX_MAX_MATERIALS}마리 · 넣은 재료를 탭하면 빼기)`, 1800); return;
  } else mixSel.push(uid);                                           // 이후 선택 = 재료 칸에 차례로
  mixAnimPhase = null; mixLast = null;
  renderMenu();
}
function mixAutoFill() {
  if (mixBusy) return;
  const mainC = mixSel.length ? findCritter(mixSel[0]) : null;
  if (!mainC) { toast('먼저 왼쪽 메인 칸에 펫을 골라 주세요'); return; }
  const rar = SPECIES[mainC.species].rarity;
  const following = followTargets();
  const inBox = (c) => game.box.some(b => b.uid === c.uid);
  const cands = allCritters()
    .filter(c => c.uid !== mainC.uid && !mixSel.includes(c.uid) && !SPECIES[c.species].boss && !following.includes(c.uid) && SPECIES[c.species].rarity === rar)
    .sort((x, y) => (x.level - y.level) || ((inBox(x) ? 0 : 1) - (inBox(y) ? 0 : 1)));
  let added = 0;
  for (const c of cands) {
    if (mixSel.length >= 1 + MIX_MAX_MATERIALS) break;
    mixSel.push(c.uid); added++;
  }
  sfx(added ? 'ok' : 'cancel');
  toast(added ? `✨ 같은 등급(${RARITY[rar].name}) 재료 ${added}마리를 자동으로 담았어요!` : `같은 등급(${RARITY[rar].name})의 재료 펫이 없어요`, 1700);
  mixAnimPhase = null; mixLast = null;
  renderMenu();
}
function mixClearMaterials() {
  if (mixBusy) return;
  if (mixSel.length <= 1) { toast('비울 재료가 없어요'); return; }
  mixSel = mixSel.slice(0, 1);
  mixAnimPhase = null; mixLast = null;
  sfx('cancel'); renderMenu();
}
function mixSlotEl(role, c, idx) {
  const el = makeEl('button', 'mx-slot ' + role + (c ? ' has' : ' empty'));
  el.dataset.mixSlot = role === 'main' ? 'main' : 'mat' + idx;
  if (!c) {
    el.innerHTML = `<div class="mxempty"><b>＋</b><small>${role === 'main' ? '메인 펫' : '재료 ' + (idx + 1)}</small></div>`;
    el.onclick = () => { if (role === 'main') toast('아래 목록에서 펫을 탭하면 메인으로 들어와요'); };
    return el;
  }
  const sp = SPECIES[c.species], ty = TYPES[sp.type], rar = RARITY[sp.rarity], tr = c.transcend || 0;
  el.appendChild(makeMixThumb(c, role === 'main' ? 56 : 34));
  el.appendChild(makeEl('div', 'mxn', c.name));
  if (role === 'main') {
    el.appendChild(makeEl('div', 'mxs', `Lv.${c.level}${tr > 0 ? ' · ★' + tr : ''} · ${ty.emoji}${ty.name} · ${rar.name}`));
    el.appendChild(makeEl('div', 'mxs', `메인 유지 · 재료 ${MIX_MAX_MATERIALS}칸`));
  } else {
    el.appendChild(makeEl('div', 'mxs', `Lv.${c.level} · ${rar.name}`));
  }
  el.appendChild(makeEl('span', 'mxx', '✕'));
  el.title = '탭해서 빼기';
  el.onclick = () => mixToggleSelect(c.uid);
  return el;
}
function renderMixBoard() {
  const mainC = mixSel.length ? findCritter(mixSel[0]) : null;
  const mats = mixSel.slice(1).map(u => findCritter(u)).filter(Boolean);
  const board = makeEl('div', 'mix-board');
  board.dataset.mixBoard = '1';
  const mainCol = makeEl('div', 'mx-maincol');
  mainCol.appendChild(makeEl('div', 'mx-colhead', '메인 <small>1마리</small>'));
  mainCol.appendChild(mixSlotEl('main', mainC));
  const matCol = makeEl('div', 'mx-matcol');
  matCol.appendChild(makeEl('div', 'mx-colhead', `재료 <small>${mats.length}/${MIX_MAX_MATERIALS}</small>`));
  const grid = makeEl('div', 'mx-matgrid');
  for (let i = 0; i < MIX_MAX_MATERIALS; i++) grid.appendChild(mixSlotEl('mat', mats[i] || null, i));
  matCol.appendChild(grid);
  const acts = makeEl('div', 'mx-acts');
  const af = makeEl('button', 'btn sm alt', '✨ 같은 등급 자동 담기');
  af.dataset.mixAuto = '1'; af.onclick = mixAutoFill;
  const cl = makeEl('button', 'btn sm mx-clear', '🧹 비우기');
  cl.dataset.mixClear = '1'; cl.onclick = mixClearMaterials; cl.disabled = mats.length === 0;
  acts.appendChild(af); acts.appendChild(cl);
  matCol.appendChild(acts);
  // v2.1.2: 합성 버튼을 보드 안(슬롯 바로 아래)으로 — 메인 1마리 + 재료 1마리 이상이면 바로 활성화!
  //  (예전에는 펫 목록·미리보기 아래 맨 끝에 있어서 재료를 1마리만 올리면 버튼이 안 보였다)
  const plan = mainC && mats.length ? mixPlan(mainC.uid, mats.map(c => c.uid)) : null;
  let goTxt, goOk = false, goTitle = '';
  if (!mainC) { goTxt = '🧬 메인 펫을 먼저 골라 주세요'; }
  else if (!mats.length) { goTxt = '🧬 합성 시작! · 재료 펫 1마리 이상 골라 주세요'; }
  else if (plan && plan.ok) { goOk = true; goTxt = `🧬 합성 시작! (재료 ${plan.n}마리)`; }
  else { goTxt = '🧬 합성 조건 확인'; goTitle = (plan && plan.reason) || ''; }
  const go = makeEl('button', 'btn alt mx-go', goTxt);
  go.dataset.doMix = '1';
  go.disabled = !goOk;
  if (goTitle) go.title = goTitle;
  go.style.cssText = 'width:100%;margin-top:8px';
  go.onclick = () => startMixFlow();
  const cols = makeEl('div', 'mx-cols');
  cols.appendChild(mainCol); cols.appendChild(matCol);
  board.appendChild(cols); board.appendChild(go);
  return board;
}
function startMixFlow() {
  if (mixBusy) return;
  if (mixSel.length < 2) { toast('재료 펫을 1마리 이상 넣어 주세요'); return; }
  const res = doMix(mixSel[0], mixSel.slice(1), {});
  if (!res.ok) { toast(res.reason || '합성할 수 없어요'); return; }
  mixLast = res;
  mixSel = [];
  mixBusy = true; mixAnimPhase = 'combine';
  renderMenu();
  sfx('evolve');
  clearTimeout(mixT1); clearTimeout(mixT2);
  mixT1 = setTimeout(() => {
    if (!mixLast) return;
    mixAnimPhase = 'burst';
    if (game.state === 'menu' && modalTab === 'mix') renderMenu();
    sfx('levelup');
  }, 440);
  mixT2 = setTimeout(() => {
    if (!mixLast) return;
    mixAnimPhase = 'result'; mixBusy = false;
    if (game.state === 'menu' && modalTab === 'mix') renderMenu();
    sfx('fanfare');
  }, 900);
}
function renderMixStage() {
  const res = mixLast, pv = res ? res.preview : null;
  const wrap = makeEl('div', 'mix-stage ' + (mixAnimPhase || 'combine'));
  if (pv) {
    const n = pv.n || 1;
    const sz = n <= 1 ? 66 : n <= 3 ? 52 : 42;
    const a = makeMixThumb(pv.a, sz); a.classList.add('mpet', 'a');
    wrap.appendChild(a); wrap.appendChild(makeEl('span', 'mix-plus', '+'));
    pv.mats.forEach((c, i) => {
      const m = makeMixThumb(c, sz); m.classList.add('mpet', i === 0 ? 'b' : 'c');
      wrap.appendChild(m);
    });
    if (mixAnimPhase === 'burst') wrap.appendChild(makeEl('div', 'mix-burst'));
  }
  return wrap;
}
function renderMixResult(res) {
  const pv = res.preview, c = res.result, ty = TYPES[SPECIES[c.species].type];
  const wrap = makeEl('div', 'mix-result');
  wrap.dataset.mixResult = c.uid;
  wrap.dataset.materials = String(pv.n);
  const head = makeEl('div', 'mix-res-head');
  head.innerHTML = `<span class="mix-tag" style="background:${pv.aura}">${c.mix.mutation ? '✦ 히든 변이!' : pv.rankUp ? '▲ 등급 상승!' : '합성 완료'}</span>` +
    (pv.title ? `<span class="mix-prefix">${pv.title}</span>` : '') +
    `<span class="mix-tier">합성 ${c.mix.tier}단계</span>`;
  wrap.appendChild(head);
  const main = makeEl('div', 'mix-res-main');
  const th = makeMixThumb(c, 96); th.classList.add('mix-res-thumb');
  main.appendChild(th);
  const info = makeEl('div', 'rnfo');
  const tr = c.transcend || 0;
  info.innerHTML = `<div class="rn">${c.name}</div>
    <div class="rs">Lv.${c.level}${tr > 0 ? ` · ★${tr}` : ''} · <b style="color:${ty.color}">${ty.emoji} ${ty.name}</b> · ${pv.rankUp ? `<s>${pv.rarityFromName}</s> → <b>${pv.rarityName}</b>` : pv.rarityName}</div>
    <div class="rs">능력치 보너스 <b>HP +${pv.bonus.hp} · ATK +${pv.bonus.atk} · DEF +${pv.bonus.def}</b> (메인 Lv.${pv.a.level} + 재료 ${pv.n}마리 → Lv.${pv.level})</div>
    <div class="rs">추가 기술 ${pv.moves.length ? pv.moves.map(m => '「' + MOVES[m].name + '」').join(' ') : '없음'}</div>
    <div class="rs">전투력(강한 재료 대비) ⚡${pv.powerStrong} → <b>⚡${critterPower(c)}</b> · ${res.slot === 'party' ? '파티 합류!' : '보관함 합류!'}</div>`;
  main.appendChild(info);
  wrap.appendChild(main);
  wrap.appendChild(makeEl('div', 'mix-rec-line', `🧬 소모한 펫: 메인 ${pv.a.name} + 재료 ${pv.n}마리 (${pv.mats.map(x => x.name).join(', ')}) → 결과 1마리`));
  const rec = res.recipe;
  wrap.appendChild(makeEl('div', 'mix-rec-line', `📖 레시피 기록 [${pv.recipeLabel}] → ${rec.resultName} · ${rec.count}회 조합 · 최고 ⚡${rec.bestPower}`));
  return wrap;
}
function mixRecipeBook() {
  const wrap = makeEl('div', '');
  const recs = game.mixRecipes || {};
  const keys = Object.keys(recs);
  wrap.appendChild(makeEl('div', 'sec-title', `📖 조합 레시피 북 <small>발견 ${keys.length}개 · 보유 알 🥚${eggsBadgeCount()}</small>`));
  wrap.appendChild(makeEl('div', 'note', `같은 등급 2마리 → 등급 한 단계 ▲ · 다른 속성 2마리 → 시너지 칭호(폭풍의 · 심해 · 새벽 · 화산의 …)와 전용 기술 · 메인 1 + 재료 여러 마리를 한 번에 넣으면 재료마다 레벨 +1 · 스탯 누적 · 별빛 변이 확률 +4%p(최대 30%)!`));
  if (!keys.length) wrap.appendChild(makeEl('div', 'card', '<div style="font-size:11px;color:#7a6855">아직 기록된 조합이 없어요. 첫 합성을 하면 여기에 레시피가 기록돼요!</div>'));
  keys.sort((x, y) => (recs[y].count || 0) - (recs[x].count || 0)).forEach(k => {
    const r = recs[k];
    const card = makeEl('div', 'mix-recipe');
    card.dataset.recipe = k;
    card.innerHTML = `<span class="rx">${r.nameA || ''} + ${r.nameB || ''}</span><b>→ ${r.resultName || ''}</b><small>×${r.count}${r.mutation ? ' · ✦변이' : ''}${r.bestPower ? ' · 최고 ⚡' + r.bestPower : ''}</small>`;
    wrap.appendChild(card);
  });
  wrap.appendChild(makeEl('div', 'sec-title', '✨ 속성 시너지 도감 <small>메인 속성 × 재료 속성 조합</small>'));
  const sg = makeEl('div', 'syn-grid');
  Object.keys(MIX_TYPE_SYNERGY).forEach(pair => {
    const s = MIX_TYPE_SYNERGY[pair];
    const [t1, t2] = pair.split('|');
    const seen = keys.some(k => recs[k] && (recs[k].prefix === s.title || (recs[k].prefixes || []).includes(s.title) || recs[k].prefix === undefined));
    const chip = makeEl('div', 'syn-chip' + (seen ? ' on' : ''));
    chip.innerHTML = `<i style="background:${s.aura}"></i><b>${s.title}</b><small>${TYPES[t1].emoji}${TYPES[t1].name} + ${TYPES[t2].emoji}${TYPES[t2].name}${seen ? ' ✓' : ''}</small>`;
    sg.appendChild(chip);
  });
  wrap.appendChild(sg);
  return wrap;
}
function renderMixTab(body) {
  const all = allCritters();
  mixSel = mixSel.filter(uid => all.some(c => c.uid === uid));
  if (mixAnimPhase === 'combine' || mixAnimPhase === 'burst') {
    body.appendChild(renderMixStage());
    body.appendChild(makeEl('div', 'note', '✨ 두 펫의 기운이 하나로 합쳐지는 중…'));
    return;
  }
  if (mixAnimPhase === 'result' && mixLast) {
    body.appendChild(renderMixResult(mixLast));
    const again = makeEl('button', 'btn alt', '🧬 다시 합성하기');
    again.style.cssText = 'width:100%;margin:8px 0 4px';
    again.dataset.mixAgain = '1';
    again.onclick = () => { mixAnimPhase = null; mixLast = null; mixSel = []; sfx('select'); renderMenu(); };
    body.appendChild(again);
    body.appendChild(mixRecipeBook());
    return;
  }
  body.appendChild(makeEl('div', 'note', `🧬 <b>펫 합성소</b> — 왼쪽 <b>메인 펫 1마리</b>와 오른쪽 <b>재료 펫 여러 마리(최대 ${MIX_MAX_MATERIALS}마리)</b>를 골라 한 번에 합성! 메인은 그대로 유지·강화되고, 같은 등급이면 <b>등급 한 단계 ▲</b>, 재료 속성에 따라 <b>시너지 칭호</b>와 전용 기술이 붙어요.<br>보유 알 🥚${eggsBadgeCount()} · 합성 ${game.stats.mixes || 0}회 · 레시피 ${Object.keys(game.mixRecipes || {}).length}개 발견`));
  body.appendChild(renderMixBoard());
  body.appendChild(makeEl('div', 'sec-title', `펫 선택 <small>탭: 첫 번째 = 메인 · 다음부터 = 재료 ${Math.max(0, mixSel.length - 1)}/${MIX_MAX_MATERIALS} · 파티 ${game.party.length} · 보관함 ${game.box.length}</small>`));
  const grid = makeEl('div', 'mix-grid');
  all.forEach(c => {
    const i = mixSel.indexOf(c.uid);
    grid.appendChild(mixPetRow(c, i === 0 ? '메인' : i > 0 ? String(i) : '', i));
  });
  body.appendChild(grid);
  if (mixSel.length >= 2) {
    const pv = mixPreview(mixSel[0], mixSel.slice(1));
    const card = makeEl('div', 'mix-preview');
    if (!pv.ok) card.innerHTML = `<div class="rs" style="color:#a0452f">${pv.reason || '합성할 수 없어요'}</div>`;
    else {
      card.innerHTML = `<div class="sec-title" style="margin-top:0">조합 미리보기 <small>${pv.a.name} + 재료 ${pv.n}마리</small></div>
        <div class="pv-row"><div class="pv-side"><b>${pv.a.name}</b><small>Lv.${pv.a.level} · 메인 · ${pv.spA.name}</small></div><span class="mix-plus">+</span><div class="pv-side"><b>재료 ${pv.n}마리</b><small>${pv.mats.map(m => m.name + ' Lv.' + m.level).join(' · ')}</small></div></div>
        <div class="pv-arrow">▼</div>
        <div class="pv-res">
          <div class="rn">${pv.name}</div>
          <div class="rs">Lv.${pv.level} (메인 Lv.${pv.a.level} + 재료 ${pv.n}마리) · ${TYPES[pv.spR.type].emoji} ${TYPES[pv.spR.type].name} · ${pv.rankUp ? `<s>${RARITY[RARITY_ORDER[pv.rarityFromIdx]].name}</s> → <b>${RARITY[RARITY_ORDER[pv.rarityIdx]].name}</b> (등급 ▲)` : RARITY[RARITY_ORDER[pv.rarityIdx]].name}</div>
          <div class="rs">칭호 <b style="color:${pv.aura}">${pv.title || '없음'}</b>${pv.sameType ? ' (같은 속성 · 황금 결합)' : ' (속성 시너지)'} · 스탯 HP+${pv.baseBonus.hp} ATK+${pv.baseBonus.atk} DEF+${pv.baseBonus.def}${pv.rankUp ? ' +등급 보너스' : ''}</div>
          <div class="rs">재료 누적 보너스 HP+${pv.synBonus.hp} ATK+${pv.synBonus.atk} DEF+${pv.synBonus.def} · 보유 보너스 이월 포함 · 초월 ★${pv.maxTranscend} 계승</div>
          <div class="rs">추가 기술 ${pv.moves.length ? pv.moves.map(m => '「' + MOVES[m].name + '」').join(' ') : '없음'} · 히든 변이 확률 ${Math.round(pv.mutChance * 100)}%${pv.n > 1 ? ` (재료 ${pv.n}마리 보너스 +${Math.round(MIX_MUT_STEP * 100 * (pv.n - 1))}%p · 최대 ${Math.round(MIX_MUT_CAP * 100)}%)` : ''}</div>
          <div class="rs">전투력(강한 재료 대비) ⚡${pv.powerStrong} → <b>⚡${pv.powerAfter}</b> · 재료 합계 ⚡${pv.powerBefore}${pv.recorded ? ` · 기존 레시피 ×${pv.recipeCount}` : ' · 새 레시피!'}</div>
          <div class="rs">🧬 펫 ${pv.n + 1}마리(메인 1 + 재료 ${pv.n}) → 결과 1마리로 합쳐요</div>
        </div>`;
    }
    body.appendChild(card);
  } else {
    body.appendChild(makeEl('div', 'note', mixSel.length === 1 ? `🧬 재료 펫을 <b>1마리 이상</b>(최대 ${MIX_MAX_MATERIALS}마리) 더 골라 주세요 — 1마리만 올려도 위 <b>[🧬 합성 시작!]</b> 버튼으로 바로 합성할 수 있어요.` : '아래 목록에서 메인 펫 1마리와 재료 펫을 골라 주세요. 첫 탭 = 메인 · 다음 탭부터 = 재료!'));
  }
  body.appendChild(mixRecipeBook());
}

/* ───────────── 39. v1.1.1 펫 알 · 부화장(올 랜덤 가챠 · 시간/전투 부화 · 별빛 가루 즉시 부화) ───────────── */
let hatchAnim = null;   // null | { slot, egg:{id,rarity}, phase:'shake'|'glow'|'result', outcome, result }
let hatchT1 = null, hatchT2 = null;
let _incTickT = 0, _incLastReady = '';
function hatchResetState() {
  clearTimeout(hatchT1); clearTimeout(hatchT2);
  hatchAnim = null;
}
function eggsOwnedCount() { return (game.eggs || []).length; }
function eggsInSlotsCount() { return (game.incubatorSlots || []).filter(Boolean).length; }
function eggsBadgeCount() { return eggsOwnedCount() + eggsInSlotsCount(); }
function eggRemainingMs(slot, now) {
  if (!slot) return 0;
  const n = now === undefined ? Date.now() : now;
  return Math.max(0, slot.total - (n - slot.startAt));
}
function incubatorReadyAny() { return (game.incubatorSlots || []).some(s => s && eggRemainingMs(s) <= 0); }
function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function eggEquip(eggId) {
  const i = (game.eggs || []).findIndex(e => e.id === eggId); if (i < 0) return -1;
  if (!Array.isArray(game.incubatorSlots)) game.incubatorSlots = [null, null, null];
  const free = game.incubatorSlots.findIndex(s => !s);
  if (free < 0) { toast('부화장 슬롯이 가득 찼어요! (3칸 모두 사용 중)', 1700); return -1; }
  const egg = game.eggs.splice(i, 1)[0];
  const totalMs = eggTimeMs(egg.rarity);
  game.incubatorSlots[free] = { id: egg.id, rarity: egg.rarity, startAt: Date.now(), total: totalMs };
  const info = EGG_INFO[egg.rarity];
  sfx('ok');
  const lvNow = incubatorLvOf();
  toast(`🥚 ${josa(info.name, '을', '를')} 부화장 ${free + 1}번 슬롯에 넣었어요! ⏱ ${Math.round(totalMs / 1000)}초${lvNow > 1 ? ` (강화 Lv.${lvNow} −${Math.round((1 - incubatorTimeMul(lvNow)) * 100)}%)` : ''} · 전투 1승 −${info.reduce}초`, 2000);
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
  return free;
}
function eggUnequip(slotIdx) {
  const s = game.incubatorSlots[slotIdx]; if (!s) return false;
  game.incubatorSlots[slotIdx] = null;
  game.eggs.push({ id: s.id, rarity: s.rarity });
  sfx('cancel'); toast('🥚 알을 슬롯에서 꺼내 보관함에 넣었어요');
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
  return true;
}
function eggInstant(slotIdx) {
  const s = game.incubatorSlots[slotIdx]; if (!s) return false;
  if (eggRemainingMs(s) <= 0) return true;
  const info = EGG_INFO[s.rarity];
  if ((game.stardust || 0) < info.powder) {
    toast(`✨ 별빛 가루가 부족해요! (필요 ${info.powder} · 보유 ${game.stardust || 0}) — 필드 사냥·퀘스트로 모아요!`, 1900);
    sfx('cancel'); return false;
  }
  addStardust(-info.powder);
  s.startAt = Date.now() - s.total;
  sfx('levelup');
  toast(`✨ 별빛 가루 ${info.powder}개로 즉시 부화 준비 완료! 「🥚 깨우기」를 눌러 주세요!`, 2000);
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
  return true;
}
function incubatorBattleWin() {
  const slots = game.incubatorSlots || [];
  let any = false, becameReady = false, reduced = 0;
  const now = Date.now();
  for (const s of slots) {
    if (!s) continue;
    const rem = eggRemainingMs(s, now);
    if (rem <= 0) continue;
    const info = EGG_INFO[s.rarity];
    s.startAt -= Math.min(rem, info.reduce * 1000);
    any = true; reduced = Math.max(reduced, info.reduce);
    if (eggRemainingMs(s, now) <= 0) becameReady = true;
  }
  if (any && game.player) spawnFloater(game.player.px, game.player.py - 62, '🥚 -' + reduced + '초', '#ffe58a', 1.0);
  if (becameReady) toast('🥚 알이 부화할 준비가 됐어요! 상단 알 배지 → 부화장에서 「🥚 깨우기」를 눌러 주세요!', 2300);
  if (any) { updateHUD(); autoSave(); if (game.state === 'menu' && modalTab === 'eggs') renderMenu(); }
}
function eggOutcomeRarity(grade, rand, lv, charmOn) {
  const table = effectiveEggOdds(grade, lv, charmOn); if (!table || !table.length) return 'common';
  const r = clamp(rand(), 0, 0.999999); let acc = 0, out = table[table.length - 1].r;
  for (const row of table) { acc += row.p; if (r < acc - 1e-9) { out = row.r; break; } }
  return out;
}
function eggPoolFor(rarity) { return DEX_ORDER.filter(s => SPECIES[s] && SPECIES[s].rarity === rarity); }
/* ── v2.1.0: 부화장 강화(Lv.1~5) · 행운 부적 버프 계산 — 실제 추첨과 UI 확률표가 「같은 함수」를 쓴다! ── */
function incubatorLvOf(lv) { const v = lv === undefined ? (game.incubatorLv || 1) : lv; return clamp(v | 0, 1, INCUBATOR_MAX_LV); }
function incubatorTimeMul(lv) { return +(1 - INCUBATOR_TIME_STEP * (incubatorLvOf(lv) - 1)).toFixed(6); }
function charmActive() { return (game.charmLeft || 0) > 0; }
function incubatorLuckWeight(lv, charmOn) { return +(1 + INCUBATOR_LUCK_STEP * (incubatorLvOf(lv) - 1) + (charmOn ? CHARM_LUCK_BONUS : 0)).toFixed(6); }
function eggMutationChance(lv, charmOn) { return +(EGG_MUTATION_CHANCE + INCUBATOR_MUT_STEP * (incubatorLvOf(lv) - 1) + (charmOn ? CHARM_MUT_BONUS : 0)).toFixed(6); }
function eggTimeMs(rarity, lv) { return Math.max(1000, Math.round(EGG_INFO[rarity].time * 1000 * incubatorTimeMul(lv))); }
function pctStr(p) { return String(Math.round(p * 1000) / 10) + '%'; }
function effectiveEggOdds(grade, lv, charmOn) {
  const base = EGG_ODDS[grade]; if (!base) return [];
  const w = incubatorLuckWeight(lv, charmOn);
  if (w === 1) return base.map(r => ({ r: r.r, p: r.p }));
  const rows = base.map(r => ({ r: r.r, p: r.p * ((r.r === 'rare' || r.r === 'legend') ? w : 1) }));
  const tot = rows.reduce((a, b) => a + b.p, 0);
  return rows.map(r => ({ r: r.r, p: r.p / tot }));
}
function effectiveEggOddsText(grade, lv, charmOn) {
  if (incubatorLuckWeight(lv, charmOn) === 1) return EGG_ODDS_TEXT[grade];
  return effectiveEggOdds(grade, lv, charmOn).map(r => `${RARITY[r.r].name} ${pctStr(r.p)}`).join(' · ');
}
// 올 랜덤 가챠 추첨: 알 등급 → 결과 희귀도 확률표(강화·부적 반영) → 24종 풀 균등 → 별빛 변이(기본 3% + 강화/부적) (+ 행운 게이지 천장)
function rollEggHatch(grade, opts = {}) {
  const rand = opts.rand || Math.random;
  const lv = incubatorLvOf(opts.lv !== undefined ? opts.lv : undefined);
  const charmOn = opts.charm !== undefined ? !!opts.charm : charmActive();
  let rarity = opts.forceRarity || eggOutcomeRarity(grade, rand, lv, charmOn);
  let pityHit = false;
  const pity = opts.pity !== undefined ? opts.pity : (game.hatchPity || 0);
  if (!opts.forceRarity && pity >= EGG_PITY_MAX - 1 && (rarity === 'common' || rarity === 'uncommon')) { rarity = 'rare'; pityHit = true; }
  const pool = eggPoolFor(rarity);
  const species = opts.forceSpecies || pool[Math.floor(clamp(rand(), 0, 0.999999) * pool.length) % pool.length] || 'quokka';
  const mutChance = eggMutationChance(lv, charmOn);
  const mutation = opts.forceMutation !== undefined ? !!opts.forceMutation : (rand() < mutChance);
  return { rarity, species, mutation, pityHit, incubatorLv: lv, charm: charmOn, mutChance };
}
function incubatorInfo() {
  const lv = incubatorLvOf(); const charmOn = charmActive();
  const nextLv = lv < INCUBATOR_MAX_LV ? lv + 1 : null;
  const nextCost = nextLv ? INCUBATOR_UPGRADE_COST[nextLv] : null;
  const odds = {}, oddsText = {};
  EGG_ORDER.forEach(g => { odds[g] = effectiveEggOdds(g, lv, charmOn); oddsText[g] = effectiveEggOddsText(g, lv, charmOn); });
  return {
    level: lv, maxLevel: INCUBATOR_MAX_LV, timeMul: incubatorTimeMul(lv), timeReducePct: Math.round((1 - incubatorTimeMul(lv)) * 100),
    luckWeight: incubatorLuckWeight(lv, charmOn), luckWeightNoCharm: incubatorLuckWeight(lv, false),
    mutChance: eggMutationChance(lv, charmOn), mutChanceNoCharm: eggMutationChance(lv, false), mutChanceBase: EGG_MUTATION_CHANCE,
    charmLeft: game.charmLeft || 0, charmActive: charmOn, charmHatches: CHARM_HATCHES, charms: game.bag[CHARM_ITEM] || 0,
    nextLevel: nextLv, nextCost, canUpgrade: !!nextLv && game.gold >= nextCost.gold && (game.stardust || 0) >= nextCost.stardust,
    next: nextLv ? { level: nextLv, timeReducePct: Math.round((1 - incubatorTimeMul(nextLv)) * 100), timeMul: incubatorTimeMul(nextLv), luckWeight: incubatorLuckWeight(nextLv, charmOn), mutChance: eggMutationChance(nextLv, charmOn) } : null,
    odds, oddsText,
  };
}
function upgradeIncubator() {
  const lv = incubatorLvOf();
  if (lv >= INCUBATOR_MAX_LV) { toast(`🔨 부화장이 이미 최고 레벨(MAX Lv.${INCUBATOR_MAX_LV})이에요!`, 1700); sfx('cancel'); return { ok: false, reason: 'max', level: lv }; }
  const cost = INCUBATOR_UPGRADE_COST[lv + 1];
  if (game.gold < cost.gold || (game.stardust || 0) < cost.stardust) {
    toast(`🔨 강화 재료가 부족해요! (필요 ✦${cost.gold} · ✨${cost.stardust} / 보유 ✦${game.gold} · ✨${game.stardust || 0})`, 1900); sfx('cancel');
    return { ok: false, reason: 'cost', level: lv, cost };
  }
  game.gold -= cost.gold; addStardust(-cost.stardust);
  game.incubatorLv = lv + 1;
  // 부화 중인 알에도 즉시 적용 — 진행률(남은 비율)은 그대로 유지하며 전체 시간만 짧아진다
  const now = Date.now();
  (game.incubatorSlots || []).forEach(s => {
    if (!s) return;
    const rem = eggRemainingMs(s, now); const frac = s.total > 0 ? clamp(rem / s.total, 0, 1) : 0;
    const nt = eggTimeMs(s.rarity, game.incubatorLv);
    s.total = nt; s.startAt = now - nt * (1 - frac);
  });
  const inf = incubatorInfo();
  sfx('levelup');
  toast(`🔨 부화장 강화 Lv.${game.incubatorLv}! 부화 시간 −${inf.timeReducePct}% · 희귀·전설 가중치 ×${inf.luckWeightNoCharm.toFixed(2)} · 별빛 변이 ${pctStr(inf.mutChanceNoCharm)}`, 2300);
  hatchResetState();
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
  return { ok: true, level: game.incubatorLv, timeMul: inf.timeMul, timeReducePct: inf.timeReducePct, luckWeight: inf.luckWeightNoCharm, mutChance: inf.mutChanceNoCharm, cost };
}
function useCharm() {
  const have = game.bag[CHARM_ITEM] || 0;
  if (charmActive()) { toast(`🍀 이미 행운 부적이 적용 중이에요! (남은 부화 ${game.charmLeft}회)`, 1700); sfx('cancel'); return { ok: false, reason: 'active', charmLeft: game.charmLeft }; }
  if (have <= 0) { toast('🍀 보유한 행운 부적이 없어요! 잡화 상점(✦ 280)·일일 출석·별빛 임무 보상으로 모아 보세요!', 1900); sfx('cancel'); return { ok: false, reason: 'none' }; }
  game.bag[CHARM_ITEM] = have - 1;
  game.charmLeft = CHARM_HATCHES;
  const inf = incubatorInfo();
  sfx('levelup');
  toast(`🍀 행운 부적 사용! 다음 ${CHARM_HATCHES}회 부화 동안 희귀·전설 가중치 ×${(1 + CHARM_LUCK_BONUS).toFixed(1)} · 별빛 변이 ${pctStr(inf.mutChance)} (기본 ${pctStr(EGG_MUTATION_CHANCE)})`, 2400);
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
  return { ok: true, charmLeft: game.charmLeft, mutChance: inf.mutChance, luckWeight: inf.luckWeight };
}
function eggReadySlot(slotIdx) {
  const s = game.incubatorSlots[slotIdx];
  if (!s) { toast('슬롯에 알이 없어요'); return null; }
  if (eggRemainingMs(s) > 0) { toast('⏳ 아직 부화 중이에요! (남은 시간 ' + fmtClock(eggRemainingMs(s)) + ' · 전투 1승 −' + EGG_INFO[s.rarity].reduce + '초 / ✨ 별빛 가루 즉시 부화)', 2000); return null; }
  return s;
}
function startHatchFlow(slotIdx) {
  if (hatchAnim) return false;
  const s = eggReadySlot(slotIdx); if (!s) return false;
  hatchAnim = { slot: slotIdx, egg: { id: s.id, rarity: s.rarity }, phase: 'shake', outcome: null, result: null };
  sfx('evolve');
  if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
  clearTimeout(hatchT1); clearTimeout(hatchT2);
  hatchT1 = setTimeout(() => {
    if (!hatchAnim) return;
    hatchAnim.phase = 'glow';
    hatchAnim.outcome = rollEggHatch(hatchAnim.egg.rarity);
    if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
    sfx('levelup');
  }, 700);
  hatchT2 = setTimeout(() => {
    if (!hatchAnim) return;
    if (!hatchAnim.outcome) hatchAnim.outcome = rollEggHatch(hatchAnim.egg.rarity);
    hatchAnim.result = performHatch(hatchAnim.slot, hatchAnim.outcome);
    hatchAnim.phase = 'result';
    if (game.state === 'menu' && modalTab === 'eggs') renderMenu();
    sfx('fanfare');
  }, 1450);
  return true;
}
function performHatch(slotIdx, outcome) {
  const s = game.incubatorSlots[slotIdx]; if (!s) return null;
  const out = outcome || rollEggHatch(s.rarity);
  const sp = SPECIES[out.species]; if (!sp) return null;
  game.incubatorSlots[slotIdx] = null;
  // v2.1.0: 행운 부적은 실제 부화 1회마다 1회씩 소모 (추첨 시 부적 효과가 적용된 부화)
  if ((game.charmLeft || 0) > 0) game.charmLeft = Math.max(0, game.charmLeft - 1);
  const wasCaught = !!game.dex.caught[sp.dex];
  const info = EGG_INFO[s.rarity];
  const c = createCritter(out.species, info.hatchLevel);
  c.bond = BOND_HATCH_BONUS; c.bondLv = bondLvFor(c.bond);   // v2.2.0: 알 부화 직후 첫 교감 보너스 (+10)
  if (out.mutation) {
    c.bonus = { hp: (c.bonus.hp || 0) + MIX_MUTATION.bonus.hp, atk: (c.bonus.atk || 0) + MIX_MUTATION.bonus.atk, def: (c.bonus.def || 0) + MIX_MUTATION.bonus.def };
    c.mix = { tier: 0, rankUp: false, prefixId: 'starlight', title: '', aura: MIX_MUTATION.aura, colors: MIX_MUTATION.colors, mutation: true, hatched: true, hatchedFrom: s.rarity, at: Date.now() };
    addMoveSilent(c, MIX_MUTATION.move);
    c.hp = bossMaxHp(c);
  }
  applyCritterName(c);
  if (game.box.length < 80) game.box.push(c); else game.box[game.box.length - 1] = c;
  dexMarkCaught(out.species);
  game.stats.catches = (game.stats.catches || 0) + 1;
  game.stats.eggsHatched = (game.stats.eggsHatched || 0) + 1;
  const z = game.zone;
  game.stats.catchesByZone[z] = (game.stats.catchesByZone[z] || 0) + 1;
  let dupDust = 0;
  if (wasCaught) { dupDust = EGG_DUP_DUST[out.rarity] || 4; addStardust(dupDust); }
  if (out.rarity === 'rare' || out.rarity === 'legend') game.hatchPity = 0;
  else game.hatchPity = Math.min(EGG_PITY_MAX, (game.hatchPity || 0) + 1);
  onCatchStory(z);   // 이슬 풀숲에서 알 부화 → 「알 부화로 친구 만나기」 퀘스트 카운트!
  dailyBump('hatch', 1);
  checkDexMilestones(); checkHiddenUnlocks();
  updateHUD(); updateQuestChip(); updateModalCur(); autoSave();
  return { species: out.species, name: c.name, level: c.level, rarity: out.rarity, mutation: !!out.mutation, duplicate: wasCaught, dupDust, uid: c.uid, pityHit: !!out.pityHit, slot: slotIdx, eggRarity: s.rarity, charmLeft: game.charmLeft || 0, bond: c.bond };
}
function refreshIncubatorDom() {
  if (hatchAnim) return;
  const now = Date.now();
  if (now - _incTickT < 250) return; _incTickT = now;
  const slots = game.incubatorSlots || [];
  const readyKey = slots.map(s => (s && eggRemainingMs(s, now) <= 0) ? '1' : '0').join('');
  if (readyKey !== _incLastReady) { _incLastReady = readyKey; renderMenu(); return; }
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]; if (!s) continue;
    const rem = eggRemainingMs(s, now);
    const te = document.querySelector(`[data-inc-time="${i}"]`);
    if (te) te.textContent = rem <= 0 ? '✨ 부화 완료!' : '⏳ ' + fmtClock(rem);
    const bar = document.querySelector(`[data-inc-bar="${i}"]`);
    if (bar) bar.style.width = (clamp(1 - rem / s.total, 0, 1) * 100).toFixed(1) + '%';
  }
}
function eggShellHtml(info, cls) {
  return `<div class="inc-egg ${cls || ''}" style="--egg:${info.color};--eggGlow:${info.glow}"><i></i><i></i><i></i></div>`;
}
function renderHatchStage(H) {
  const info = EGG_INFO[H.egg.rarity];
  if (H.phase === 'result' && H.result) return renderHatchResult(H);
  const stage = makeEl('div', 'hatch-stage ' + H.phase);
  stage.dataset.hatchPhase = H.phase;
  if (H.outcome) stage.dataset.outcome = H.outcome.rarity;
  if (H.phase === 'glow') {
    const fl = EGG_INFO[H.outcome ? H.outcome.rarity : 'common'].flash;
    const glow = makeEl('div', 'hatch-burst');
    glow.style.background = `radial-gradient(circle, #ffffff 0%, ${fl[0]} 28%, ${fl[1]} 52%, rgba(255,255,255,0) 72%)`;
    stage.appendChild(glow);
  }
  const egg = makeEl('div', 'hatch-egg');
  egg.style.cssText = `--egg:${info.color};--eggGlow:${info.glow}`;
  egg.innerHTML = '<i></i><i></i><i></i>';
  stage.appendChild(egg);
  const or = H.outcome ? H.outcome.rarity : null;
  const cap = H.phase === 'shake' ? '🥚 알이 흔들흔들…!'
    : or === 'legend' ? '🌟 황금빛이 터져 나온다…!'
    : or === 'rare' ? '💜 보랏빛이 번쩍…!'
    : or === 'uncommon' ? '💙 파란빛이 반짝…!'
    : (H.phase === 'glow' ? '✨ 빛이 새어 나온다…!' : '✨ 두근두근…!');
  stage.appendChild(makeEl('div', 'hatch-cap', cap));
  return stage;
}
function renderHatchResult(H) {
  const r = H.result, sp = SPECIES[r.species], ty = TYPES[sp.type], job = JOBS[sp.job], rar = RARITY[r.rarity];
  const c = findCritter(r.uid) || game.box[game.box.length - 1];
  const wrap = makeEl('div', 'hatch-result');
  wrap.dataset.hatchResult = r.species;
  wrap.dataset.rarity = r.rarity;
  const head = makeEl('div', 'hatch-res-head');
  head.innerHTML = `<span class="rar ${rar.cls}">${rar.name}</span><b class="hatch-pang">팡! 부화 성공!</b>${r.mutation ? '<span class="hatch-mut">✦ 별빛 변이!</span>' : ''}${r.pityHit ? '<span class="hatch-pity">🍀 행운 보장!</span>' : ''}`;
  wrap.appendChild(head);
  const main = makeEl('div', 'hatch-res-main');
  if (c) { const th = makeMixThumb(c, 92); th.classList.add('hatch-res-thumb'); main.appendChild(th); }
  const info = makeEl('div', 'rnfo');
  info.innerHTML = `<div class="rn">${r.name}</div>
    <div class="rs">Lv.${r.level} · <b style="color:${ty.color}">${ty.emoji} ${ty.name}</b> · ${job.icon} ${job.name} · ⚡${c ? critterPower(c) : '-'}</div>
    <div class="rs">${EGG_INFO[r.eggRarity].name} → <b>${rar.name}</b>${r.mutation ? ' · 별빛 변이(+HP' + MIX_MUTATION.bonus.hp + '/ATK' + MIX_MUTATION.bonus.atk + '/DEF' + MIX_MUTATION.bonus.def + ' · 「' + MOVES[MIX_MUTATION.move].name + '」)' : ''}</div>
    <div class="rs">📦 보관함에 새 동료 합류! · 📖 도감 등록!</div>
    <div class="rs hatch-bond">💖 첫 만남 호감도 +${r.bond || BOND_HATCH_BONUS}! (파티 창에서 💖 쓰다듬기로 더 키워 보세요)</div>
    ${r.duplicate ? `<div class="rs dup">🔁 중복 보너스 ✨ 별빛 가루 +${r.dupDust} · 합성소 재료로 딱!</div>` : ''}`;
  main.appendChild(info);
  wrap.appendChild(main);
  const ok = makeEl('button', 'btn alt', '🥚 확인');
  ok.style.cssText = 'width:100%;margin-top:8px';
  ok.dataset.hatchClose = '1';
  ok.onclick = () => { hatchAnim = null; sfx('select'); renderMenu(); };
  wrap.appendChild(ok);
  return wrap;
}
function renderEggsTab(body) {
  if (hatchAnim) {
    const st = renderHatchStage(hatchAnim);
    if (st) { body.appendChild(st); _modalHatchView = true; return; }
  }
  const lv = incubatorLvOf(), charmOn = charmActive(), buffed = lv > 1 || charmOn;
  const info2 = incubatorInfo();
  body.appendChild(makeEl('div', 'note', `🥚 <b>부화장</b> — 알을 슬롯(3칸)에 넣으면 시간이 흐르며 부화해요! <b>필드 사냥·배틀 1승</b>마다 남은 시간이 줄고, <b>✨ 별빛 가루</b>로 즉시 부화할 수 있어요.<br>✨ 별빛 가루 <b>${game.stardust || 0}</b> · 보유 알 <b>${eggsOwnedCount()}</b>개 · 부화 누적 <b>${game.stats.eggsHatched || 0}</b>회 · 🍀 행운 부적 <b>${game.bag[CHARM_ITEM] || 0}</b>개`));

  /* ── v2.1.0: 부화장 강화(Lv.1~5) 패널 ── */
  const up = makeEl('div', 'card inc-up-panel');
  up.dataset.incLevel = String(lv);
  up.dataset.canUpgrade = info2.canUpgrade ? '1' : '0';
  const pips = Array.from({ length: INCUBATOR_MAX_LV }, (_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('');
  up.appendChild(makeEl('div', 'up-head', `<span class="up-title">🔨 부화장 강화 <b class="up-lv" data-inc-lv>Lv.${lv}</b></span><span class="up-pips" aria-label="강화 레벨 ${lv}/${INCUBATOR_MAX_LV}">${pips}</span>`));
  up.appendChild(makeEl('div', 'up-effects', `<span>⏱ 부화 시간 <b>−${info2.timeReducePct}%</b></span><span>🍀 희귀·전설 가중치 <b>×${info2.luckWeightNoCharm.toFixed(2)}</b></span><span>✦ 별빛 변이 <b>${pctStr(info2.mutChanceNoCharm)}</b></span>`));
  if (info2.nextLevel) {
    up.appendChild(makeEl('div', 'up-next', `다음 <b>Lv.${info2.nextLevel}</b> → 부화 시간 <b>−${info2.next.timeReducePct}%</b> · 가중치 <b>×${info2.next.luckWeight.toFixed(2)}</b> · 변이 <b>${pctStr(info2.next.mutChance)}</b>${charmOn ? ' <small>(🍀 부적 적용 기준)</small>' : ''}`));
    const ub = makeEl('button', 'btn alt up-btn', `🔨 강화하기 · ✦ ${info2.nextCost.gold} · ✨ ${info2.nextCost.stardust}`);
    ub.dataset.incUpgrade = '1';
    ub.disabled = !info2.canUpgrade;
    ub.onclick = () => { upgradeIncubator(); };
    up.appendChild(ub);
  } else {
    up.appendChild(makeEl('div', 'up-next up-max', `🌟 <b>MAX Lv.${INCUBATOR_MAX_LV}</b> — 부화장 강화를 모두 마쳤어요!`));
  }
  body.appendChild(up);

  /* ── v2.1.0: 행운 부적 패널 ── */
  const ch = makeEl('div', 'card charm-panel');
  ch.dataset.charmActive = charmOn ? '1' : '0';
  const chHave = game.bag[CHARM_ITEM] || 0;
  ch.appendChild(makeEl('div', 'charm-head', `<span class="charm-ic">🍀</span><div class="grow"><b>행운 부적</b> <span class="scost">보유 ×${chHave}</span>
      <div class="charm-desc">사용하면 다음 <b>${CHARM_HATCHES}회 부화</b> 동안 희귀·전설 가중치 <b>×${(1 + CHARM_LUCK_BONUS).toFixed(1)}</b> · 별빛 변이 <b>+3%p</b></div>
      <div class="charm-state">${charmOn ? `🍀 적용 중 — 남은 부화 <b>${game.charmLeft}회</b> · 현재 별빛 변이 <b>${pctStr(info2.mutChance)}</b>` : '미사용 · 잡화 상점(✦ 280) · 일일 출석 · 별빛 임무 보상으로 획득!'}</div></div>`));
  const cb = makeEl('button', 'btn alt charm-btn', charmOn ? `🍀 행운 부적 적용 중 (${game.charmLeft}회 남음)` : '🍀 행운 부적 사용');
  cb.dataset.charmUse = '1';
  cb.disabled = charmOn || chHave <= 0;
  cb.onclick = () => { useCharm(); };
  ch.appendChild(cb);
  body.appendChild(ch);

  /* ── 확률표: 강화 + 부적 반영 실제 확률 (실제 추첨과 같은 계산식) ── */
  body.appendChild(makeEl('div', 'sec-title', `🥚 부화 확률표 <small>${buffed ? `✨ 실시간 반영: 강화 Lv.${lv}${charmOn ? ' + 🍀 부적' : ''} · 실제 추첨과 동일` : '올 랜덤 가챠 · 24종 균등 · 별빛 변이 3%'}</small>`));
  const odds = makeEl('div', 'odds-card');
  odds.dataset.buffed = buffed ? '1' : '0';
  EGG_ORDER.forEach(g => {
    const info = EGG_INFO[g];
    const line = makeEl('div', 'odds-row');
    line.dataset.odds = g;
    line.dataset.oddsText = info2.oddsText[g];
    line.innerHTML = `<span class="rar ${RARITY[g].cls}">${RARITY[g].name}</span><b>${info.name}</b><small>${info2.oddsText[g]}</small>`;
    odds.appendChild(line);
  });
  const mutTxt = buffed
    ? `✦ 별빛 변이 확률 ${pctStr(info2.mutChance)} (기본 ${pctStr(EGG_MUTATION_CHANCE)}${charmOn ? ' + 🍀 부적 ' + pctStr(CHARM_MUT_BONUS) : ''}${lv > 1 ? ' + 강화 Lv.' + lv + ' ' + pctStr(INCUBATOR_MUT_STEP * (lv - 1)) : ''}) — 「별빛」 오라 + 스탯 보너스(HP+${MIX_MUTATION.bonus.hp}·ATK+${MIX_MUTATION.bonus.atk}·DEF+${MIX_MUTATION.bonus.def}) + 전용 기술 「${MOVES[MIX_MUTATION.move].name}」으로 태어나요! · 확률은 실제 추첨 로직과 동일합니다. · 현금 결제 없는 인게임 성장형 가챠예요.`
    : `✦ 별빛 변이 확률 3% — 「별빛」 오라 + 스탯 보너스(HP+${MIX_MUTATION.bonus.hp}·ATK+${MIX_MUTATION.bonus.atk}·DEF+${MIX_MUTATION.bonus.def}) + 전용 기술 「${MOVES[MIX_MUTATION.move].name}」으로 태어나요! · 확률은 실제 추첨 로직과 동일합니다. · 현금 결제 없는 인게임 성장형 가챠예요.`;
  odds.appendChild(makeEl('div', 'odds-note', mutTxt));
  body.appendChild(odds);

  /* ── v2.1.2: 알 드랍 확률 안내 (지역 평균 · 정예 ×3 · 수호자 확정) ── */
  const dropNames = [['meadow', '이슬 풀숲'], ['cave1', '광산 1층'], ['cave2', '광산 2층'], ['cave3', '광산 3층'], ['ruins', '용암 다리'], ['abyss', '무한 심층']];
  const dropRows = dropNames.map(([z, nm]) => `${nm} <b>${(eggDropZoneRate(z) * 100).toFixed(1).replace(/\.0$/, '')}%</b>`).join(' · ');
  const bpct = (v) => String(+(v * 100).toFixed(2)) + '%';
  const dropNote = makeEl('div', 'note egg-drop-note', `🎯 <b>필드 알 드랍 확률</b> (야생 1마리 처치당 평균) — ${dropRows}<br>★정예 몬스터는 <b>×${EGG_DROP_ELITE_MULT}</b> · 등급별 기본: 일반 ${bpct(EGG_DROP_BASE.common)} · 드문 ${bpct(EGG_DROP_BASE.uncommon)} · 희귀 ${bpct(EGG_DROP_BASE.rare)} · 전설 ${bpct(EGG_DROP_BASE.legend)}(지역 배율 적용) · <b>수호자 격파 시 알 확정</b>(무한 심층 10층 단위는 전설 알)!`);
  dropNote.dataset.eggDropNote = '1';
  body.appendChild(dropNote);

  body.appendChild(makeEl('div', 'sec-title', `부화 슬롯 <small>기본 ${EGG_SLOT_MAX}칸 · 시간 + 전투로 부화${lv > 1 ? ` · 강화 Lv.${lv} (−${info2.timeReducePct}%)` : ''}</small>`));
  const grid = makeEl('div', 'inc-grid');
  const now = Date.now();
  for (let i = 0; i < EGG_SLOT_MAX; i++) {
    const s = game.incubatorSlots[i];
    const card = makeEl('div', 'inc-slot ' + (s ? 'on' : 'empty'));
    card.dataset.slot = i;
    if (!s) {
      card.innerHTML = `<div class="inc-empty"><b>＋</b><small>빈 슬롯 ${i + 1}</small></div>`;
    } else {
      const info = EGG_INFO[s.rarity];
      const rem = eggRemainingMs(s, now), ready = rem <= 0;
      const pct = clamp(1 - rem / s.total, 0, 1) * 100;
      card.dataset.ready = ready ? '1' : '0';
      card.innerHTML = `<span class="inc-lvbadge" aria-label="부화장 강화 Lv.${lv}">Lv.${lv}</span><div class="inc-eggwrap">${eggShellHtml(info)}</div>
        <div class="inc-name">${info.name}</div>
        <div class="inc-time" data-inc-time="${i}">${ready ? '✨ 부화 완료!' : '⏳ ' + fmtClock(rem)}</div>
        <div class="inc-bar"><i data-inc-bar="${i}" style="width:${pct.toFixed(1)}%"></i></div>
        ${ready
          ? `<button class="btn sm alt wake" data-wake="${i}">🥚 깨우기!</button>`
          : `<button class="btn sm" data-instant="${i}" ${((game.stardust || 0) < info.powder) ? 'disabled' : ''}>✨ 즉시 부화 · ${info.powder}</button>`}
        <button class="inc-out" data-unequip="${i}">슬롯에서 빼기</button>`;
    }
    grid.appendChild(card);
  }
  body.appendChild(grid);
  body.querySelectorAll('[data-wake]').forEach(b => { b.onclick = () => { sfx('select'); startHatchFlow(+b.dataset.wake); }; });
  body.querySelectorAll('[data-instant]').forEach(b => { b.onclick = () => { eggInstant(+b.dataset.instant); }; });
  body.querySelectorAll('[data-unequip]').forEach(b => { b.onclick = () => { eggUnequip(+b.dataset.unequip); }; });
  body.appendChild(makeEl('div', 'note', `🍀 <b>행운 게이지</b> ${Math.min(EGG_PITY_MAX, game.hatchPity || 0)}/${EGG_PITY_MAX} — 20회 안에 희귀 이상 1회 보장! (희귀·전설이 나오면 0으로 초기화)`));
  body.appendChild(makeEl('div', 'sec-title', `보유 알 <small>${eggsOwnedCount()}개 · 알을 슬롯에 장착</small>`));
  if (!game.eggs.length) body.appendChild(makeEl('div', 'card', '<div style="font-size:11px;color:#7a6855">보유한 알이 없어요. 필드에서 야생 몬스터를 쓰러뜨리거나 상점·퀘스트 보상으로 알을 모아 보세요!</div>'));
  const freeSlot = game.incubatorSlots.findIndex(s => !s);
  game.eggs.forEach(e => {
    const info = EGG_INFO[e.rarity];
    const row = makeEl('div', 'egg-row');
    row.dataset.eggId = e.id;
    row.innerHTML = `${eggShellHtml(info, 'mini')}
      <div class="grow"><div class="egg-name">${info.name} <span class="rar ${RARITY[e.rarity].cls}">${RARITY[e.rarity].name}</span></div>
      <div class="egg-desc">${info2.oddsText[e.rarity]}</div>
      <div class="egg-desc">⏱ ${Math.round(eggTimeMs(e.rarity) / 1000)}초${lv > 1 ? ` (기본 ${info.time}초 −${info2.timeReducePct}%)` : ''} · 전투 1승 −${info.reduce}초 · ✨ 즉시 ${info.powder}</div></div>`;
    const b = makeEl('button', 'btn sm', freeSlot < 0 ? '슬롯 가득' : '슬롯에 넣기');
    b.dataset.equipEgg = e.id; b.disabled = freeSlot < 0;
    b.onclick = () => eggEquip(e.id);
    row.appendChild(b);
    body.appendChild(row);
  });
  _incLastReady = game.incubatorSlots.map(s => (s && eggRemainingMs(s, now) <= 0) ? '1' : '0').join('');
}

/* ───────────── 8-F. v2.1.0 일일 출석 보상(7일 루프) · 별빛 임무 보드(오늘의 3종 · KST 날짜 시드) ───────────── */
let _dayOverride = null;   // 테스트용 날짜 오버라이드 (평소 null → 실제 KST 날짜)
function liveDayKey() { return _dayOverride || kstDayKey(); }
function ensureDaily(dayKey) {
  const key = dayKey || liveDayKey();
  if (!game.daily || typeof game.daily !== 'object') game.daily = { day: '', missions: [], progress: {}, claimed: [false, false, false], bonusClaimed: false };
  const d = game.daily;
  if (!d.progress || typeof d.progress !== 'object') d.progress = {};
  if (!Array.isArray(d.claimed)) d.claimed = [false, false, false];
  const validMissions = Array.isArray(d.missions) && d.missions.length === DAILY_MISSION_COUNT && d.missions.every(id => DAILY_MISSIONS[id]);
  if (d.day !== key || !validMissions) {
    d.day = key; d.missions = dailyMissionPick(key); d.progress = {}; d.claimed = [false, false, false]; d.bonusClaimed = false;
  }
  return d;
}
function attendanceInfo(nowMs) {
  if (!game.attendance || typeof game.attendance !== 'object') game.attendance = { lastClaim: '', cycle: 0, total: 0 };
  const a = game.attendance;
  const today = nowMs !== undefined ? kstDayKey(nowMs) : liveDayKey();
  const cycle = clamp(a.cycle | 0, 0, 6);
  return { today, lastClaim: a.lastClaim || '', claimable: a.lastClaim !== today, cycle, total: a.total || 0,
    todayIdx: cycle, todayDay: cycle + 1, todayReward: ATTENDANCE_REWARDS[cycle], rewards: ATTENDANCE_REWARDS };
}
function rewardText(rw) {
  const parts = [];
  if (rw.gold) parts.push(`✦ 골드 ${rw.gold}`);
  if (rw.stardust) parts.push(`✨ 별빛 가루 ${rw.stardust}`);
  if (rw.luckyCharm) parts.push(`🍀 행운 부적 ${rw.luckyCharm}`);
  ['eggCommon', 'eggUncommon', 'eggRare', 'eggLegend'].forEach(k => { if (rw[k]) parts.push(`🥚 ${EGG_INFO[EGG_REWARD[k]].name} ${rw[k]}`); });
  return parts.join(' · ');
}
function attRewardParts(rw) {
  const p = [];
  if (rw.gold) p.push('✦' + rw.gold);
  if (rw.stardust) p.push('✨' + rw.stardust);
  if (rw.luckyCharm) p.push('🍀' + rw.luckyCharm);
  if (rw.eggCommon) p.push('🥚일');
  if (rw.eggUncommon) p.push('🥚드');
  if (rw.eggRare) p.push('🥚희');
  if (rw.eggLegend) p.push('🥚전');
  return p;
}
function attendanceClaim(nowMs) {
  const info = attendanceInfo(nowMs);
  if (!info.claimable) { toast('📅 오늘 출석 보상은 이미 받았어요! 내일 또 만나요 ✨', 1700); sfx('cancel'); return { ok: false, reason: 'already', today: info.today }; }
  const a = game.attendance;
  const rw = ATTENDANCE_REWARDS[info.cycle];
  a.lastClaim = info.today; a.cycle = (info.cycle + 1) % 7; a.total = (a.total || 0) + 1;
  grantReward(rw, 'attendance');
  sfx('fanfare');
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalMode === 'daily') renderDailyModal();
  return { ok: true, day: info.cycle + 1, today: info.today, reward: rw, nextCycle: a.cycle, total: a.total };
}
function dailyAvailableCount() {
  const d = ensureDaily(); const a = attendanceInfo();
  let n = a.claimable ? 1 : 0;
  d.missions.forEach((id, i) => { if (!d.claimed[i] && (d.progress[id] | 0) >= DAILY_MISSIONS[id].target) n++; });
  if (d.claimed.every(Boolean) && !d.bonusClaimed) n++;
  return n;
}
function dailyBump(metric, n) {
  if (!DAILY_MISSIONS[metric]) return false;
  const d = ensureDaily();
  const i = d.missions.indexOf(metric);
  if (i < 0) return false;
  const def = DAILY_MISSIONS[metric];
  const cur = Math.max(0, d.progress[metric] | 0);
  if (cur >= def.target) return false;
  d.progress[metric] = Math.min(def.target, cur + Math.max(1, n || 1));
  if (d.progress[metric] >= def.target && game.state === 'world' && !battle) {
    toast(`⭐ 오늘의 별빛 임무 완료! 「${def.title}」 — 상단 📅 배지에서 보상을 받아요!`, 2200);
  }
  if (typeof updateDailyBadge === 'function') updateDailyBadge();
  autoSave();
  return true;
}
function dailyClaim(i) {
  const d = ensureDaily(); const id = d.missions[i]; const def = DAILY_MISSIONS[id];
  if (!def) return { ok: false, reason: 'invalid' };
  if (d.claimed[i]) return { ok: false, reason: 'claimed' };
  if ((d.progress[id] | 0) < def.target) return { ok: false, reason: 'progress', progress: d.progress[id] | 0, target: def.target };
  d.claimed[i] = true;
  grantReward(def.reward, 'daily');
  sfx('fanfare');
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalMode === 'daily') renderDailyModal();
  return { ok: true, id, reward: def.reward, claimedCount: d.claimed.filter(Boolean).length };
}
function dailyBonusClaim() {
  const d = ensureDaily();
  if (!d.claimed.every(Boolean)) return { ok: false, reason: 'progress' };
  if (d.bonusClaimed) return { ok: false, reason: 'claimed' };
  d.bonusClaimed = true;
  grantReward(DAILY_BONUS, 'bonus');
  sfx('fanfare');
  updateHUD(); updateModalCur(); autoSave();
  if (game.state === 'menu' && modalMode === 'daily') renderDailyModal();
  return { ok: true, reward: DAILY_BONUS };
}
function dailyInfo() {
  const d = ensureDaily(); const a = attendanceInfo();
  const claimedToday = !a.claimable;
  const claimedCount = claimedToday ? ((a.cycle + 6) % 7) + 1 : a.cycle;
  return {
    today: d.day, missions: d.missions.map((id, i) => Object.assign({ id, index: i, progress: Math.min(DAILY_MISSIONS[id].target, Math.max(0, d.progress[id] | 0)), claimed: !!d.claimed[i], done: (d.progress[id] | 0) >= DAILY_MISSIONS[id].target }, DAILY_MISSIONS[id])),
    claimedCount: d.claimed.filter(Boolean).length, bonusClaimed: !!d.bonusClaimed, bonus: DAILY_BONUS, allDone: d.claimed.every(Boolean),
    bonusClaimable: d.claimed.every(Boolean) && !d.bonusClaimed, attendance: a, attendanceClaimedCount: claimedCount,
    available: dailyAvailableCount(),
  };
}
function updateDailyBadge() {
  const b = $('dailyBadge'), dot = $('dailyBadgeDot'); if (!b) return;
  const n = dailyAvailableCount();
  b.classList.toggle('ready', n > 0);
  b.dataset.count = String(n);
  if (dot) { dot.hidden = n <= 0; dot.textContent = n > 0 ? String(n) : ''; }
}
function openDailyModal() {
  if (game.state === 'battle' || game.state === 'transition' || game.state === 'dialog') return;
  game.state = 'menu'; modalMode = 'daily'; game.pathQueue.length = 0; game.tapAutoInteract = false;
  joyReset();
  $('modal').hidden = false; $('modalTabs').hidden = true; $('hintChip').hidden = true;
  renderDailyModal(); sfx('ok');
}
function renderDailyModal() {
  $('modalTabs').hidden = true; updateModalCur();
  $('modalTitle').textContent = '📅 출석 · 별빛 임무';
  const body = $('modalBody'); const keepTop = modalKeepStart(body);
  const d = ensureDaily(); const a = attendanceInfo();
  const claimedToday = !a.claimable;
  const claimedCount = claimedToday ? ((a.cycle + 6) % 7) + 1 : a.cycle;
  body.appendChild(makeEl('div', 'note', '📅 <b>매일 00:00 (KST)</b>에 출석 보상과 오늘의 별빛 임무 3종이 새로워져요. 출석은 <b>7일 주기</b>로 반복되고, 임무는 날짜 시드로 매일 3종이 자동 선정돼요.'));
  body.appendChild(makeEl('div', 'sec-title', `📅 7일 출석 보상 <small>${claimedToday ? `오늘 ${claimedCount}일차 수령 완료 ✓ · 내일 ${a.todayDay}일차` : `오늘은 ${a.todayDay}일차 — 아직 안 받았어요!`}</small>`));
  const grid = makeEl('div', 'att-grid');
  ATTENDANCE_REWARDS.forEach((rw, k) => {
    const dayNo = k + 1;
    let state = 'locked';
    if (dayNo <= claimedCount) state = 'done';
    else if (!claimedToday && dayNo === claimedCount + 1) state = 'today';
    else if (claimedToday && dayNo === claimedCount + 1) state = 'next';
    const cell = makeEl('div', 'att-day ' + state + (claimedToday && dayNo === claimedCount ? ' today' : ''));
    cell.dataset.attDay = String(dayNo); cell.dataset.state = state;
    cell.innerHTML = `<b>${dayNo}일</b><span class="att-rew">${attRewardParts(rw).map(p => `<i>${p}</i>`).join('')}</span>${state === 'done' ? '<em class="att-chk">✓</em>' : state === 'today' ? '<em class="att-now">오늘</em>' : ''}`;
    grid.appendChild(cell);
  });
  body.appendChild(grid);
  const ab = makeEl('button', 'btn alt att-claim', claimedToday ? `✅ 오늘 출석 보상 완료! (${claimedCount}일차) 내일 또 만나요` : `📅 오늘의 출석 보상 받기 (${a.todayDay}일차) — ${rewardText(a.todayReward)}`);
  ab.dataset.attClaim = '1';
  ab.disabled = claimedToday;
  ab.onclick = () => { attendanceClaim(); };
  body.appendChild(ab);

  const doneCount = d.missions.filter((id, i) => d.claimed[i]).length;
  body.appendChild(makeEl('div', 'sec-title', `⭐ 오늘의 별빛 임무 <small>${d.day} KST · 3종 자동 선정 · 완료 ${doneCount}/3</small>`));
  d.missions.forEach((id, i) => {
    const m = DAILY_MISSIONS[id]; const pr = Math.min(m.target, Math.max(0, d.progress[id] | 0));
    const done = pr >= m.target, claimed = !!d.claimed[i];
    const card = makeEl('div', 'card daily-mission' + (done ? ' done' : '') + (claimed ? ' claimed' : ''));
    card.dataset.dailyCard = String(i); card.dataset.mission = id;
    card.innerHTML = `<div class="dm-top"><span class="dm-ic">${m.icon}</span><div class="dm-info"><b>${m.title}</b><small>보상: ${rewardText(m.reward)}</small></div><span class="dm-prog">${pr}/${m.target}</span></div>
      <div class="dex-prog dm-bar"><i style="width:${Math.round(pr / m.target * 100)}%"></i></div>`;
    const cb = makeEl('button', 'btn sm alt dm-claim', claimed ? '✅ 수령 완료' : (done ? '🎁 보상 받기' : '진행 중'));
    cb.dataset.dailyClaim = String(i); cb.disabled = claimed || !done;
    cb.onclick = () => { dailyClaim(i); };
    card.appendChild(cb);
    body.appendChild(card);
  });
  const bonus = makeEl('div', 'card daily-bonus' + (d.claimed.every(Boolean) ? ' done' : '') + (d.bonusClaimed ? ' claimed' : ''));
  bonus.dataset.dailyBonusCard = '1';
  bonus.innerHTML = `<div class="dm-top"><span class="dm-ic">🎁</span><div class="dm-info"><b>3종 올클리어 보너스</b><small>보상: ${rewardText(DAILY_BONUS)}</small></div><span class="dm-prog">${doneCount}/3</span></div>`;
  const bb = makeEl('button', 'btn alt dm-claim', d.bonusClaimed ? '✅ 올클리어 보너스 수령 완료' : (d.claimed.every(Boolean) ? '🎁 올클리어 보너스 받기' : '3종 임무를 모두 완료하면 열려요'));
  bb.dataset.dailyBonus = '1'; bb.disabled = d.bonusClaimed || !d.claimed.every(Boolean);
  bb.onclick = () => { dailyBonusClaim(); };
  bonus.appendChild(bb);
  body.appendChild(bonus);
  body.appendChild(makeEl('div', 'note', '🕛 임무 진행은 오픈필드 처치 · 알 부화 · 합성 · 투기장 도전 · 레벨업 · 알 줍기 · 상점 구매로 쌓여요. 보상은 그날 안에 받아 주세요!'));
  const back = makeEl('button', 'btn ghost daily-back', '← 메뉴로 돌아가기');
  back.dataset.dailyBack = '1';
  back.onclick = () => { modalMode = 'menu'; modalTab = 'party'; sfx('select'); renderMenu(); };
  body.appendChild(back);
  modalKeepEnd(body, keepTop);
}

/* ───────────── 8-G. v2.2.0 동료 호감도(유대) · 교감 대화 말풍선 · MAX 전용 오라 스킨 ───────────── */
const _bondWinAt = {};   // 펫 uid별 마지막 필드 승리 호감도 획득 시각(worldT) — 저장 안 함
const PET_SAY = {
  walk: ['오늘도 힘내자!', '반짝이는 알 찾고 싶어!', '산책 기분 좋아~', '어디로 갈까?', '바람이 솔솔~', '좋은 날이야!'],
  win: ['멋진 승리였어!', '내가 해냈어!', '한 마리 더 가자!', '이 정도는 식은죽 먹기야!', '으쓱!'],
  skill: ['내 필살기야!', '고개를 숙여라~!', '봤지? 이게 내 기술!', '받아랏!', '한 방이야!'],
  levelup: ['나 더 강해졌어!', '한 뼘 더 성장!', '레벨 업이야!', '힘이 솟아나!'],
  bond: ['쓰다듬어줘서 고마워~', '기분 최고야!', '또 만져줘~', '너랑 있어서 행복해!', '헤헤, 좋아!'],
  lowhp: ['조금 지쳤어…', '힘내야 해!', '쉬고 싶어…', '으으, 아파…'],
  max: ['우린 절친이야!', '너는 내 최고의 동료!', '평생 같이 있어!', '어디든 같이 가자!'],
  idle: ['졸졸~', '따라갈게!', '심심해~'],
};
function bondLvFor(v) {
  const b = clamp(Number.isFinite(v) ? Math.round(v) : 0, 0, BOND_MAX);
  let lv = 1;
  for (let i = 2; i <= 5; i++) if (b >= BOND_LV_THRESHOLDS[i]) lv = i;
  return lv;
}
function bondOf(c) { return c ? clamp(Number.isFinite(c.bond) ? c.bond : 0, 0, BOND_MAX) : 0; }
function bondLvOf(c) { if (!c || !c.bond) return 1; return bondLvFor(c.bond); }
function bondBonusOf(c) { return BOND_LV_BONUS[bondLvOf(c)] || BOND_LV_BONUS[1]; }
function bondNextAt(c) { const lv = bondLvOf(c); return lv >= 5 ? BOND_MAX : BOND_LV_THRESHOLDS[lv + 1]; }
function bondBonusText(lv) {
  const b = BOND_LV_BONUS[lv] || BOND_LV_BONUS[1];
  const p = [];
  if (b.atk) p.push(`공·방 +${Math.round(b.atk * 100)}%`);
  if (b.crit) p.push(`크리 +${Math.round(b.crit * 100)}%`);
  if (lv >= 5) p.push('💖 절친 · 전용 오라 해금');
  return p.length ? p.join(' · ') : '효과 없음';
}
function ensureBond(c) {
  if (!c) return 1;
  c.bond = clamp(Math.round(Number.isFinite(c.bond) ? c.bond : 0), 0, BOND_MAX);
  c.bondLv = bondLvFor(c.bond);
  return c.bondLv;
}
function ensureBondDaily(dayKey) {
  const key = dayKey || liveDayKey();
  if (!game.bondDaily || typeof game.bondDaily !== 'object') game.bondDaily = { day: '', byPet: {}, total: 0 };
  const bd = game.bondDaily;
  if (!bd.byPet || typeof bd.byPet !== 'object') bd.byPet = {};
  if (bd.day !== key) { bd.day = key; bd.byPet = {}; bd.total = 0; }
  return bd;
}
function bondPetUsedToday(uid) { const bd = ensureBondDaily(); return Math.max(0, bd.byPet[uid] | 0); }
function bondTotalRemainingToday() { const bd = ensureBondDaily(); return Math.max(0, BOND_TOTAL_DAILY - (bd.total | 0)); }
function bondRemainingToday(c) {
  if (!c) return 0;
  const bd = ensureBondDaily();
  return Math.max(0, Math.min(BOND_PET_DAILY - (bd.byPet[c.uid] | 0), BOND_TOTAL_DAILY - (bd.total | 0)));
}
function bondLevelUpFx(c, fromLv, toLv) {
  const nm = BOND_LV_NAME[toLv] || '';
  sfx('evolve');
  showBanner('💖 호감도 Lv.' + toLv + ' · ' + nm, `${c.name} — ${bondBonusText(toLv)}`, 2200);
  toast(toLv >= 5 ? `💖 ${c.name} 절친 MAX 달성! 공·방 +${Math.round(BOND_LV_BONUS[5].atk * 100)}% · 크리 +${Math.round(BOND_LV_BONUS[5].crit * 100)}% · 전용 오라 스킨 해금!` : `💖 ${c.name} 호감도 Lv.${toLv} (${nm}) 달성! ${bondBonusText(toLv)}`, 2400);
  const p = game.player;
  if (p) { spawnParts(p.px, p.py - 26, ['#ff8fb3', '#ffd166', '#ffc2d6', '#ffffff'], 18, 'heart', 1.2); spawnRing(p.px, p.py - 6, '#ff9ec7', 0.55); }
  const pet = (field.pets || []).find(q => q.uid === c.uid);
  if (pet) spawnParts(pet.px, pet.py - 20, ['#ff8fb3', '#ffd166', '#ffc2d6'], 14, 'heart', 1.1);
}
function bondAdd(c, amount, opts = {}) {
  if (!c || !Number.isFinite(amount) || amount === 0) return { ok: false, gained: 0 };
  ensureBond(c);
  const before = c.bond, beforeLv = c.bondLv;
  c.bond = clamp(Math.round(before + amount), 0, BOND_MAX);
  c.bondLv = bondLvFor(c.bond);
  const gained = c.bond - before, lvUp = c.bondLv > beforeLv;
  if (lvUp) bondLevelUpFx(c, beforeLv, c.bondLv);
  if (opts.save) autoSave();
  return { ok: gained !== 0 || lvUp, gained, bond: c.bond, lv: c.bondLv, lvUp, beforeLv, max: c.bondLv >= 5 && beforeLv < 5 };
}
function bondWinGain(c) {
  // 오픈필드 동행 전투 승리 → 호감도 +1 (펫당 8초 쿨다운으로 도배 방지)
  if (!c) return false;
  const now = worldT;
  if (_bondWinAt[c.uid] !== undefined && now - _bondWinAt[c.uid] < BOND_WIN_CD) return false;
  _bondWinAt[c.uid] = now;
  const r = bondAdd(c, BOND_WIN_GAIN, {});
  if (r.gained > 0) {
    const pet = (field.pets || []).find(q => q.uid === c.uid);
    if (pet) spawnFloater(pet.px, pet.py - 52, '💖 +' + r.gained, '#ff8fb3', 0.85);
  }
  return r.gained > 0;
}
function petBond(c, opts = {}) {
  // 💖 쓰다듬기(교감): 펫당 하루 3회 · 전체 하루 10회 · KST 00:00 리셋 · +8~12 호감도 + 작은 골드/별빛 가루
  if (!c) return { ok: false, reason: 'no-pet' };
  ensureBond(c);
  const bd = ensureBondDaily();
  if (bondRemainingToday(c) <= 0) {
    const totalOut = (bd.total | 0) >= BOND_TOTAL_DAILY;
    toast(totalOut ? `💖 오늘의 교감은 모두 ${BOND_TOTAL_DAILY}회 마쳤어요! 내일 00:00(KST)에 다시 충전돼요` : `💖 ${c.name}은(는) 오늘 교감을 ${BOND_PET_DAILY}번 다 나눴어요! 내일 또 만나요`, 1800);
    if (!opts.quiet) sfx('cancel');
    return { ok: false, reason: totalOut ? 'total' : 'pet', remaining: 0, totalRemaining: bondTotalRemainingToday() };
  }
  const atMax = c.bond >= BOND_MAX;
  bd.byPet[c.uid] = (bd.byPet[c.uid] | 0) + 1;
  bd.total = (bd.total | 0) + 1;
  const gain = BOND_PET_GAIN_MIN + Math.floor(Math.random() * (BOND_PET_GAIN_MAX - BOND_PET_GAIN_MIN + 1));
  const before = c.bond, beforeLv = bondLvOf(c);
  const r = bondAdd(c, gain, {});
  const goldGain = 8 + Math.floor(Math.random() * 9);   // ✦8~16
  const dustGain = 1 + Math.floor(Math.random() * 2);   // ✨1~2
  addGold(goldGain); addStardust(dustGain);
  const line = PET_SAY.bond[Math.floor(Math.random() * PET_SAY.bond.length)];
  sfx('ok');
  // 하트 파티클 + 교감 직후 대사(필드 동행 중이면 말풍선, 메뉴면 토스트 + 복귀 시 말풍선 예약)
  const pet = (field.pets || []).find(q => q.uid === c.uid);
  const p = game.player;
  if (pet) {
    spawnParts(pet.px, pet.py - 22, ['#ff8fb3', '#ffd166', '#ffc2d6', '#ffffff'], 10, 'heart', 0.9);
    spawnFloater(pet.px, pet.py - 46, r.gained > 0 ? '💖 +' + r.gained : '💖 MAX', '#ff8fb3', 0.95);
    if (game.state === 'world') sayPetNow(pet, c, line); else pet.pendingSay = line;
  } else if (p) {
    spawnParts(p.px, p.py - 24, ['#ff8fb3', '#ffd166', '#ffc2d6', '#ffffff'], 10, 'heart', 0.9);
  }
  if (r.gained > 0) toast(`“${line}” 💖 호감도 +${r.gained} (${c.bond}/${BOND_MAX}) · ✦${goldGain} ✨${dustGain} 보너스!`, 1900);
  else toast(`“${line}” 💖 이미 절친 MAX! ✦${goldGain} ✨${dustGain} 선물을 받았어요`, 1900);
  updateHUD(); updateModalCur();
  if (game.state === 'menu' && (modalMode === 'menu' || modalMode === 'daily')) renderMenu();
  if (game.state === 'menu') bondCardFx(c.uid);
  autoSave();
  return { ok: true, gain: r.gained, bond: c.bond, lv: c.bondLv, lvUp: r.lvUp, max: r.max, before, beforeLv, gold: goldGain, dust: dustGain, line, remaining: bondRemainingToday(c), totalRemaining: bondTotalRemainingToday(), atMax };
}
function bondCardFx(uid) {
  // 카드 위로 💖 하트가 퐁퐁 — DOM 파티클(포지션만 잡고 리렌더 없이 레이어로 띄운다)
  try {
    const card = document.querySelector('[data-bond-card="' + uid + '"]');
    if (!card) return;
    const host = card.closest('.card') || card;
    host.classList.add('bond-fx-host');
    host.classList.remove('bond-pop'); void host.offsetWidth; host.classList.add('bond-pop');
    for (let i = 0; i < 6; i++) {
      const h = document.createElement('span'); h.className = 'bond-heart-pop';
      h.textContent = i % 2 ? '💖' : '💗';
      h.style.left = (26 + Math.random() * 46) + '%';
      h.style.setProperty('--dx', (Math.random() * 46 - 23).toFixed(0) + 'px');
      h.style.animationDelay = (i * 55) + 'ms';
      host.appendChild(h);
      setTimeout(() => { if (h.parentNode) h.parentNode.removeChild(h); }, 1400);
    }
  } catch (e) {}
}
/* ── v2.2.1 오픈필드 스킬 강화 — Lv.3 단짝(쿨 −12% · 위력 +10%) · Lv.5 절친(쿨 −20% · 위력 +20%) ── */
function bondSkillOf(c) {
  const lv = bondLvOf(c);
  const b = BOND_SKILL_BONUS[lv] || BOND_SKILL_BONUS[1];
  return { lv, cd: b.cd, pow: b.pow, cdMult: 1 - b.cd, powMult: 1 + b.pow, active: b.cd > 0 || b.pow > 0, title: lv >= 5 ? '절친' : (lv >= 3 ? '단짝' : '') };
}
function bondSkillCdBase(sk) { return sk && sk.sig ? BOND_SKILL_CD.sig : BOND_SKILL_CD.normal; }
function bondSkillCooldown(c, sk) { return Math.round(bondSkillCdBase(sk) * bondSkillOf(c).cdMult * 100) / 100; }
function bondSkillText(c) {
  const b = bondSkillOf(c);
  if (!b.active) return '';
  return `💖 ${b.title} 보너스: 스킬 위력 +${Math.round(b.pow * 100)}% · 쿨타임 −${Math.round(b.cd * 100)}%`;
}
function bondSkillFloatText(c) {
  const b = bondSkillOf(c);
  return b.active ? `💖 ${b.title} 스킬 강화!` : '';
}
/* ── v2.2.1 🎁 호감도 선물 — 보유 골드·별빛 가루·알로 선물 · 하루 펫당 3회(KST 00:00 리셋) ── */
function ensureGiftDaily(dayKey) {
  const key = dayKey || liveDayKey();
  if (!game.bondGift || typeof game.bondGift !== 'object') game.bondGift = { day: '', byPet: {} };
  const gd = game.bondGift;
  if (!gd.byPet || typeof gd.byPet !== 'object') gd.byPet = {};
  if (gd.day !== key) { gd.day = key; gd.byPet = {}; }
  return gd;
}
function giftUsedToday(uid) { const gd = ensureGiftDaily(); return Math.max(0, gd.byPet[uid] | 0); }
function giftRemainingToday(c) { if (!c) return 0; return Math.max(0, BOND_GIFT_DAILY - giftUsedToday(c.uid)); }
function giftById(id) { return BOND_GIFTS.find(g => g.id === id) || null; }
function giftOwnedCount(g) {
  if (!g) return 0;
  if (g.cur === 'gold') return Math.max(0, game.gold | 0);
  if (g.cur === 'dust') return Math.max(0, game.stardust | 0);
  if (g.cur === 'egg') return (game.eggs || []).filter(e => e.rarity === g.egg).length;
  return 0;
}
function giftCurText(g) { return g.cur === 'gold' ? `✦${g.cost}` : g.cur === 'dust' ? `✨${g.cost}` : `🥚${g.cost}개`; }
function giftCurName(g) { return g.cur === 'gold' ? '골드' : g.cur === 'dust' ? '별빛 가루' : ((EGG_INFO[g.egg] && EGG_INFO[g.egg].name) || '알'); }
function giftShortageText(g, have) {
  if (g.cur === 'gold') return `✦ 골드 부족 (${have}/${g.cost})`;
  if (g.cur === 'dust') return `✨ 별빛 가루 부족 (${have}/${g.cost})`;
  return `${(EGG_INFO[g.egg] && EGG_INFO[g.egg].name) || '알'} 없음 (${have}/${g.cost})`;
}
function petGift(c, giftId, opts = {}) {
  if (!c) return { ok: false, reason: 'no-pet' };
  const g = giftById(giftId);
  if (!g) return { ok: false, reason: 'no-gift' };
  ensureBond(c);
  if (c.bond >= BOND_MAX) {
    toast(`💖 ${c.name}은(는) 이미 절친 MAX — 더 줄 선물이 없어요!`, 1700);
    if (!opts.quiet) sfx('cancel');
    return { ok: false, reason: 'max', bond: c.bond };
  }
  const gd = ensureGiftDaily();
  if (giftRemainingToday(c) <= 0) {
    toast(`🎁 ${c.name}에게는 오늘 선물을 모두 ${BOND_GIFT_DAILY}번 줬어요! 내일 00:00(KST)에 다시 줄 수 있어요`, 1800);
    if (!opts.quiet) sfx('cancel');
    return { ok: false, reason: 'daily', remaining: 0 };
  }
  const have = giftOwnedCount(g);
  if (have < g.cost) {
    toast(`🎁 ${g.name} 선물에는 ${giftCurText(g)} ${giftCurName(g)}이(가) 필요해요 — ${giftShortageText(g, have)}`, 1800);
    if (!opts.quiet) sfx('cancel');
    return { ok: false, reason: g.cur === 'egg' ? 'egg' : g.cur, need: g.cost, have };
  }
  // 재화 차감 (음수 불가 · 알은 실제 보유 목록에서 1개 제거)
  let spent = 0;
  if (g.cur === 'gold') { game.gold = Math.max(0, game.gold - g.cost); spent = g.cost; }
  else if (g.cur === 'dust') { game.stardust = Math.max(0, (game.stardust || 0) - g.cost); spent = g.cost; }
  else if (g.cur === 'egg') {
    const i = (game.eggs || []).findIndex(e => e.rarity === g.egg);
    if (i < 0) { toast(`🎁 ${giftCurName(g)}이(가) 없어요!`, 1600); if (!opts.quiet) sfx('cancel'); return { ok: false, reason: 'egg', need: g.cost, have: 0 }; }
    game.eggs.splice(i, 1); spent = 1;
  }
  gd.byPet[c.uid] = (gd.byPet[c.uid] | 0) + 1;
  const before = c.bond, beforeLv = bondLvOf(c);
  const r = bondAdd(c, g.bond, {});
  const line = g.lines[Math.floor(Math.random() * g.lines.length)];
  sfx('ok');
  // 오픈필드 말풍선 트리거 + 하트·반짝이 파티클
  const pet = (field.pets || []).find(q => q.uid === c.uid);
  const p = game.player;
  if (pet) {
    spawnParts(pet.px, pet.py - 22, ['#ff8fb3', '#ffd166', '#ffc2d6', '#ffffff', '#c9b6ff'], 14, 'heart', 1.05);
    spawnFloater(pet.px, pet.py - 46, r.gained > 0 ? '🎁 💖 +' + r.gained : '💖 MAX', '#ff8fb3', 1.05);
    if (game.state === 'world') sayPetNow(pet, c, line); else pet.pendingSay = line;
  } else if (p) {
    spawnParts(p.px, p.py - 24, ['#ff8fb3', '#ffd166', '#ffc2d6', '#ffffff', '#c9b6ff'], 12, 'heart', 1.0);
  }
  toast(r.max ? `“${line}” ${g.icon} ${g.name} 선물! 💖 호감도 +${r.gained} · ${c.name} 절친 MAX 달성! (${c.bond}/${BOND_MAX})` : `“${line}” ${g.icon} ${g.name} 선물! 💖 호감도 +${r.gained} (${c.bond}/${BOND_MAX})`, 2100);
  updateHUD(); updateModalCur();
  if (game.state === 'menu' && (modalMode === 'menu' || modalMode === 'daily')) renderMenu();
  if (game.state === 'menu') giftCardFx(c.uid, g);
  autoSave();
  return { ok: true, gift: g.id, name: g.name, icon: g.icon, gain: r.gained, bond: c.bond, lv: c.bondLv, lvUp: r.lvUp, max: r.max, before, beforeLv, spent, cur: g.cur, line, remaining: giftRemainingToday(c), usedToday: giftUsedToday(c.uid) };
}
function giftCardFx(uid, g) {
  // 선물 직후 카드 위로 하트·반짝이가 퐁퐁 (DOM 파티클 · 리렌더 없이 레이어로 띄운다)
  try {
    const card = document.querySelector('[data-bond-card="' + uid + '"]');
    if (!card) return;
    const host = card.closest('.card') || card;
    host.classList.add('gift-fx-host');
    host.classList.remove('gift-pop'); void host.offsetWidth; host.classList.add('gift-pop');
    const ics = ['💖', '✨', (g && g.icon) || '🎁', '💗', '🌟', '✨'];
    for (let i = 0; i < 7; i++) {
      const h = document.createElement('span'); h.className = 'gift-pop-ic';
      h.textContent = ics[i % ics.length];
      h.style.left = (20 + Math.random() * 56) + '%';
      h.style.setProperty('--dx', (Math.random() * 52 - 26).toFixed(0) + 'px');
      h.style.animationDelay = (i * 50) + 'ms';
      host.appendChild(h);
      setTimeout(() => { if (h.parentNode) h.parentNode.removeChild(h); }, 1500);
    }
  } catch (e) {}
}
/* ── v2.2.0 오픈필드 말풍선 — 펫당 18~30초 쿨다운 · 동시 1개 · 2.4초 자동 페이드아웃 ── */
function sayPetNow(pet, c, text) {
  if (!pet || !text || !curMap || game.state !== 'world') return false;
  const cd = BOND_BUBBLE_CD_MIN + Math.random() * (BOND_BUBBLE_CD_MAX - BOND_BUBBLE_CD_MIN);
  pet.sayCdAt = worldT + cd;
  field.bubble = { uid: pet.uid, text: String(text).slice(0, 40), t0: worldT, dur: BOND_BUBBLE_DUR, rect: null };
  return true;
}
function petSay(c, cat, opts = {}) {
  if (!c || !curMap || game.state !== 'world' || battle) return false;
  const pet = (field.pets || []).find(q => q.uid === c.uid);
  if (!pet || pet.state === 'down') return false;
  const now = worldT;
  if (!opts.force) {
    if (field.bubble && now - field.bubble.t0 < field.bubble.dur) return false;        // 동시 1개만
    if (pet.sayCdAt !== undefined && now < pet.sayCdAt) return false;                  // 펫당 18~30초 쿨다운
  }
  let text = opts.text;
  if (!text) { const pool = PET_SAY[cat] || PET_SAY.idle; text = pool[Math.floor(Math.random() * pool.length)]; }
  return sayPetNow(pet, c, text);
}
function drawPetBubble(ctx, t) {
  const b = field.bubble; if (!b || !curMap) return;
  const age = worldT - b.t0;
  if (age < 0 || age >= b.dur) return;
  const pet = (field.pets || []).find(q => q.uid === b.uid); if (!pet) return;
  const text = b.text || '';
  ctx.save();
  ctx.font = '800 11px Pretendard, sans-serif';
  const tw = ctx.measureText(text).width;
  const padX = 9, bh = 24, bw = Math.ceil(tw + padX * 2);
  const size = pet.slot === 0 ? 38 : 34;
  const px0 = pet.px - bw / 2;
  const py0 = pet.py - size * 0.90 - bh - 9 + Math.sin(t * 5 + (pet.slot || 0)) * 1.4;
  // 캔버스(뷰포트) 경계 안으로 clamp — 말풍선이 잘리지 않게
  const vx0 = cam.x + 4, vy0 = cam.y + 4, vx1 = cam.x + view.w - 4, vy1 = cam.y + view.h - 4;
  const bx = clamp(px0, vx0, Math.max(vx0, vx1 - bw));
  const by = clamp(py0, vy0 + 7, Math.max(vy0 + 7, vy1 - bh - 8));
  b.rect = { x: Math.round(bx), y: Math.round(by), w: bw, h: bh, clamped: bx !== px0 || by !== py0 };
  const fadeIn = clamp(age / 0.16, 0, 1), fadeOut = clamp((b.dur - age) / 0.45, 0, 1);
  const lift = (1 - clamp(age / 0.2, 0, 1)) * 3;
  ctx.globalAlpha = Math.min(fadeIn, fadeOut);
  ctx.translate(0, lift);
  // 꼬리 (펫 쪽을 향한다)
  const tailX = clamp(pet.px, bx + 13, bx + bw - 13);
  if (pet.py > by + bh) {
    ctx.fillStyle = '#fff7fb'; ctx.strokeStyle = '#ff8fb3'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(tailX - 6, by + bh - 1); ctx.lineTo(tailX + 6, by + bh - 1); ctx.lineTo(tailX, by + bh + 7); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  // 말풍선 몸통
  ctx.fillStyle = '#fff7fb'; ctx.strokeStyle = '#ff8fb3'; ctx.lineWidth = 2;
  ctx.shadowColor = 'rgba(60, 20, 45, 0.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 11); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.stroke();
  ctx.fillStyle = '#6b2145'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
  ctx.restore();
}

function makeHooks() {
  window.__PQ = {
    game,
    get battle() { return battle; },
    get map() { return curMap; },
    get view() { return view; },
    setSpeed(n) { battleSpeed = n; },
    getSpeed() { return battleSpeed; },
    teleport(zone, x, y, dir) { if (game.dialog) { game.dialog = null; $('dialogBox').hidden = true; if (game.state === 'dialog') game.state = 'world'; } if (game.auto) { game.auto = false; updateAutoBtn(); } game.autoTarget = null; if (zone === 'ruins') game.flags.visitedRuins = true; placePlayerInZone(zone, x, y, dir || 'down'); updateHUD(); updateQuestChip(); updateHint(); checkHiddenUnlocks(); },
    enterAbyss(floor) { return travelTo({ to: 'abyss', toFloor: floor || 1, tx: -1, ty: -1, dir: 'down' }); },
    travel(target) { return travelTo(target); },
    forceBattle(species, level, opts) { return startBattle(species, level, Object.assign({ wild: true }, opts || {})); },
    forceEncounter() { triggerWildEncounter(); },
    startArena(mode, diff) { startArenaBattle(mode, diff); },
    buildRival(mode, diff) { return buildRival(mode, diff, game.party); },
    arenaInfo() {
      return {
        mode: game.arena.mode,
        solo: Object.assign({}, game.arena.solo, { tier: tierOf(game.arena.solo.rp).name, rank: arenaRank('solo') }),
        team: Object.assign({}, game.arena.team, { tier: tierOf(game.arena.team.rp).name, rank: arenaRank('team') }),
        coins: game.coins, last: game._lastArena || null,
      };
    },
    setEnemyHp(hp) { if (battle && battle.enemy) { battle.enemy.hp = hp; updateBattleCards(); } },
    setPartyHp(hp) { if (battle) { activeC().hp = hp; updateBattleCards(); } },
    healParty() { healAll(game.party); updateHUD(); },
    addItem, addGold, addDiamonds, addCoins,
    setDiamonds(n) { game.diamonds = n; updateModalCur(); },
    setCoins(n) { game.coins = n; updateModalCur(); },
    setLevel(uid, lv) { const c = (uid && game.party.find(x => x.uid === uid)) || game.party[0]; c.level = lv; c.hp = bossMaxHp(c); updateHUD(); if (game.state === 'menu') renderMenu(); },
    giveExp(n) { const c = game.party[0]; c.exp += n; updateHUD(); },
    lead() { return game.party[0]; },
    state() { return game.state; },
    flags() { return game.flags; },
    seals() { return Object.assign({}, game.seals); },
    questInfo() {
      return {
        idx: game.story.idx, cur: mainQuest() ? mainQuest().id : null, progress: mainProgress(),
        side: Object.assign({}, game.story.side), hidden: Object.assign({}, game.hiddenUnlocked), seals: Object.assign({}, game.seals),
        ending: !!game.flags.ending, counters: Object.assign({}, game.story.counters),
      };
    },
    hiddenProgress(id) { return hiddenProgress(id); },
    changeJob, buyCostume, buyEffect, equipToggle, useBagItem, buyHonorItem, buyShopItem,
    dexInfo() { return { caught: dexCaughtCount(), seen: dexSeenCount(), seenMap: Object.assign({}, game.dex.seen), caughtMap: Object.assign({}, game.dex.caught) }; },
    speciesInfo() {
      const types = {}, jobs = {}, rarities = {};
      DEX_ORDER.forEach(s => { const sp = SPECIES[s]; types[sp.type] = (types[sp.type] || 0) + 1; jobs[sp.job] = (jobs[sp.job] || 0) + 1; rarities[sp.rarity] = (rarities[sp.rarity] || 0) + 1; });
      return {
        order: DEX_ORDER.slice(), count: DEX_ORDER.length, types, jobs, rarities,
        list: DEX_ORDER.map(s => ({ id: s, dex: SPECIES[s].dex, name: SPECIES[s].name, type: SPECIES[s].type, job: SPECIES[s].job, rarity: SPECIES[s].rarity })),
        bosses: ['moleKing', 'capySage'].map(s => ({ id: s, name: SPECIES[s].name, type: SPECIES[s].type, job: SPECIES[s].job })),
        hiddenJobs: Object.keys(HIDDEN_JOBS).map(k => ({ id: k, name: HIDDEN_JOBS[k].name, sig: HIDDEN_JOBS[k].sigName })),
        typeChart: Object.assign({}, TYPE_BEATS),
      };
    },
    habitats() { return JSON.parse(JSON.stringify(HABITATS)); },
    validateMaps: validateAllMaps,
    npcMarker(id) { const o = curMap && curMap.objects.find(q => q.id === id); return o ? npcMarkerFor(o) : null; },
    equipState() { return { owned: JSON.parse(JSON.stringify(game.owned)), equip: Object.assign({}, game.equip), diamonds: game.diamonds }; },
    drawRosterSheet,
    pressA, pressB, toggleTransform, toggleAuto, autoHuntTick,
    transformInfo() { return { on: !!game.transform, type: leadType(), label: fieldActionLabel(), moveTime: MOVE_TIME * (game.transform ? 0.62 : 1), rock: rockForm(), water: waterForm() }; },
    autoInfo() { return { on: !!game.auto, hold: !!(battle && battle.autoHold), phase: battle ? battle.phase : null }; },
    canWalkAt(x, y) { return canWalk(x, y); },
    checkHiddenUnlocks, typeMult,
    setLead(species, level) { const c = createCritter(species, level || 5); game.party[0] = c; updateHUD(); if (game.state === 'menu') renderMenu(); return c; },
    prepLead(level, expLeft) { const c = game.party[0]; c.level = level; c.exp = Math.max(0, expNext(level) - (expLeft || 0)); c.hp = bossMaxHp(c); updateHUD(); return { level: c.level, exp: c.exp, hp: c.hp }; },
    markCaught(speciesId) { dexMarkCaught(speciesId); },
    fxLootCount() { return fx.parts.filter(p => p.kind === 'loot').length; },
    worldFxCount() { return fx.parts.length; },
    openChestById(id) { const o = curMap && curMap.objects.find(q => q.id === id); if (o) objInteract(o); },
    saveGame, loadGame, newGame, hasSave, deleteSave,
    fps() { return fpsAvg; },
    version() { return GAME_VERSION; },
    eggDropChance(rarity, zone, opts) { return eggDropChance(rarity || 'common', zone || game.zone, opts || {}); },
    eggDropZoneRate(zone) { const o = {}; Object.keys(EGG_DROP_ZONE).forEach(z => { o[z] = eggDropZoneRate(z); }); return zone ? eggDropZoneRate(zone) : o; },
    eggDropInfo() { return { version: GAME_VERSION, base: Object.assign({}, EGG_DROP_BASE), zone: Object.assign({}, EGG_DROP_ZONE), eliteChance: EGG_DROP_ELITE_CHANCE, eliteMult: EGG_DROP_ELITE_MULT, cap: EGG_DROP_CAP, zoneRate: Object.keys(EGG_DROP_ZONE).reduce((o, z) => { o[z] = eggDropZoneRate(z); return o; }, {}) }; },
    eggDropSample(zone, n, seed) {
      // 실제 처치 드랍 공식(등급·지역·정예)으로 n마리 처치를 시뮬레이션
      const rng = mulberry32(seed || 12345); const out = { n: n | 0, drops: 0, elites: 0, common: 0, uncommon: 0, rare: 0, legend: 0 };
      for (let i = 0; i < out.n; i++) {
        const pick = pickFromTable(zone || game.zone, rng); const rar = (SPECIES[pick.s] && SPECIES[pick.s].rarity) || 'common';
        const elite = rng() < EGG_DROP_ELITE_CHANCE; if (elite) out.elites++;
        if (rng() < eggDropChance(rar, zone || game.zone, { elite })) { out.drops++; out[rar]++; }
      }
      out.rate = out.n ? out.drops / out.n : 0;
      return out;
    },
    lootChest(id) { if (!curMap) return; const o = curMap.objects.find(q => q.id === id); if (o) openChest(o); },
    // ── v1.1.0 오픈필드 · 합성 훅 ──
    field,
    fieldInfo() {
      return {
        zone: game.zone, key: curMap ? curMap.key : null, cap: fieldMonCap(),
        mons: field.mons.map(m => ({ id: m.id, species: m.species, name: m.name, level: m.level, hp: m.hp, maxHp: m.maxHp, x: Math.round(m.px), y: Math.round(m.py), fx: m.px, fy: m.py, state: m.state, rarity: m.rarity, stun: m.stun || 0, eggForce: m.eggForce, elite: !!m.elite })),
        eggDrops: field.eggs.map(c => ({ id: c.id, rarity: c.rarity, x: Math.round(c.px), y: Math.round(c.py), fx: c.px, fy: c.py, magnet: !!c.magnet, t: c.t })),
        pets: field.pets.map(p => { const c = partyCritter(p.uid); return { uid: p.uid, name: c ? c.name : null, x: Math.round(p.px), y: Math.round(p.py), fx: p.px, fy: p.py, state: p.state, target: p.target, downT: p.downT, hp: c ? c.hp : 0, maxHp: c ? bossMaxHp(c) : 0 }; }),
        kills: game.stats.fieldKills || 0, eggsOwned: eggsOwnedCount(), eggsInSlots: eggsInSlotsCount(), stardust: game.stardust || 0,
        boxLen: game.box.length, partyLen: game.party.length,
      };
    },
    fieldClear() { field.mons = []; field.eggs = []; },
    fieldSpawn(species, level, tx, ty, opts) { const m = makeFieldMonster(species, level, tx, ty, opts || {}); return m ? { id: m.id, hp: m.hp, maxHp: m.maxHp, x: m.px, y: m.py } : null; },
    fieldSpawnEgg(rarity, grace) { const p = game.player; const e = spawnEggDrop(rarity || 'common', p.px + 54, p.py - 6, { grace: grace !== undefined ? grace : 1.2 }); return e.id; },
    // ── v1.1.1 알 · 부화장 훅 ──
    eggInfo() {
      const now = Date.now();
      return {
        stardust: game.stardust || 0, pity: game.hatchPity || 0, pityMax: EGG_PITY_MAX, mutationChance: EGG_MUTATION_CHANCE,
        incubatorLv: incubatorLvOf(), charmLeft: game.charmLeft || 0, charms: game.bag[CHARM_ITEM] || 0, charmActive: charmActive(),
        eggs: game.eggs.map(e => ({ id: e.id, rarity: e.rarity })),
        slots: game.incubatorSlots.map(s => s ? { id: s.id, rarity: s.rarity, total: s.total, remainingMs: eggRemainingMs(s, now), ready: eggRemainingMs(s, now) <= 0, progress: clamp(1 - eggRemainingMs(s, now) / s.total, 0, 1) } : null),
        found: game.stats.eggsFound || 0, hatched: game.stats.eggsHatched || 0, readyAny: incubatorReadyAny(),
        odds: JSON.parse(JSON.stringify(EGG_ODDS)), oddsText: Object.assign({}, EGG_ODDS_TEXT), info: JSON.parse(JSON.stringify(EGG_INFO)),
      };
    },
    addEgg(rarity, n) { const r = addEgg(rarity, n); updateHUD(); updateModalCur(); if (game.state === 'menu' && modalTab === 'eggs') renderMenu(); return r; },
    addStardust(n) { addStardust(n); updateHUD(); updateModalCur(); if (game.state === 'menu' && modalTab === 'eggs') renderMenu(); return game.stardust; },
    eggEquip(eggId) { return eggEquip(eggId); },
    eggUnequip(slotIdx) { return eggUnequip(slotIdx); },
    eggInstant(slotIdx) { return eggInstant(slotIdx); },
    eggSetRemaining(slotIdx, ms) { const s = game.incubatorSlots[slotIdx]; if (!s) return false; s.startAt = Date.now() - (s.total - Math.max(0, ms)); return true; },
    hatchStart(slotIdx) { return startHatchFlow(slotIdx); },
    hatchNow(slotIdx, opts) { const s = game.incubatorSlots[slotIdx]; if (!s) return null; return performHatch(slotIdx, opts ? rollEggHatch(s.rarity, opts) : undefined); },
    hatchOpen() { if (hatchAnim) return true; if (game.state !== 'world') return false; openMenu('eggs'); return true; },
    hatchState() { return hatchAnim ? { slot: hatchAnim.slot, phase: hatchAnim.phase, eggRarity: hatchAnim.egg.rarity, outcome: hatchAnim.outcome ? { rarity: hatchAnim.outcome.rarity, species: hatchAnim.outcome.species, mutation: hatchAnim.outcome.mutation, pityHit: !!hatchAnim.outcome.pityHit } : null, result: hatchAnim.result || null } : null; },
    eggOdds() { const inf = incubatorInfo(); return { odds: JSON.parse(JSON.stringify(EGG_ODDS)), text: Object.assign({}, EGG_ODDS_TEXT), mutation: EGG_MUTATION_CHANCE, pityMax: EGG_PITY_MAX, info: JSON.parse(JSON.stringify(EGG_INFO)), incubatorLv: inf.level, charmActive: inf.charmActive, charmLeft: inf.charmLeft, effective: JSON.parse(JSON.stringify(inf.odds)), effectiveText: Object.assign({}, inf.oddsText), effectiveMutation: inf.mutChance, timeMul: inf.timeMul }; },
    rollEgg(grade, opts) { return rollEggHatch(grade, opts || {}); },
    incubatorBattleWin() { incubatorBattleWin(); },
    fieldKills() { return game.stats.fieldKills || 0; },
    followUids() { return followTargets(); },
    toggleFollow(uid) { toggleFollow(uid); },
    mixPlan(uidA, uidB) { const p = mixPlan(uidA, uidB); return p.ok ? { ok: true, species: p.species, level: p.level, baseBonus: p.baseBonus, rankUp: p.rankUp, rankPoints: p.rankPoints, n: p.n, mats: p.mats.map(c => ({ uid: c.uid, name: c.name, species: c.species, level: c.level })), titles: p.titles, synBonus: p.synBonus, maxTranscend: p.maxTranscend, rarityFromIdx: p.rarityFromIdx, rarityIdx: p.rarityIdx, rarityFromName: RARITY[RARITY_ORDER[p.rarityFromIdx]].name, rarityName: RARITY[RARITY_ORDER[p.rarityIdx]].name, title: p.title, prefixId: p.prefixId, mutChance: p.mutChance, moves: p.moves, recipeKey: p.recipeKey, recorded: p.recorded, sameType: p.sameType } : p; },
    mixPreview(uidA, uidB, opts) {
      const p = mixPreview(uidA, uidB, opts || {});
      if (!p.ok) return p;
      return { ok: true, name: p.name, species: p.species, level: p.level, bonus: p.bonus, rankUp: p.rankUp, n: p.n, tier: p.tier, titles: p.titles, synBonus: p.synBonus, baseBonus: p.baseBonus, maxTranscend: p.maxTranscend, mats: p.mats.map(c => ({ uid: c.uid, name: c.name, level: c.level })), rarityName: p.rarityName, rarityFromName: p.rarityFromName, mutationChance: p.mutChance, mutation: p.mutation, moves: p.moves, recipeKey: p.recipeKey, recorded: p.recorded, powerBefore: p.powerBefore, powerStrong: p.powerStrong, powerAfter: p.powerAfter, title: p.title, prefixId: p.prefixId, aura: p.aura, sameType: p.sameType };
    },
    doMix(uidA, uidB, opts) {
      const r = doMix(uidA, uidB, opts || {});
      if (!r.ok) return r;
      return { ok: true, uid: r.result.uid, name: r.result.name, species: r.result.species, level: r.result.level, bonus: r.result.bonus, mix: r.result.mix, hp: r.result.hp, power: critterPower(r.result), slot: r.slot, recipe: r.recipe, moves: r.result.moves.map(m => m.id), consumed: r.consumed, consumedUids: r.consumedUids, transcend: r.result.transcend || 0,
        preview: { n: r.preview.n, tier: r.preview.tier, rankUp: r.preview.rankUp, mutation: r.preview.mutation, mutChance: r.preview.mutChance, title: r.preview.title, bonus: r.preview.bonus, level: r.preview.level, powerAfter: r.preview.powerAfter, synBonus: r.preview.synBonus, baseBonus: r.preview.baseBonus, recipeKey: r.preview.recipeKey } };
    },
    mixState() { return { recipes: JSON.parse(JSON.stringify(game.mixRecipes || {})), mixCount: game.mixCount || 0, mixes: game.stats.mixes || 0, cores: Object.assign({}, game.cores) }; },
    mixForTest(speciesA, levelA, speciesB, levelB) { const a = createCritter(speciesA, levelA || 5); const b = createCritter(speciesB, levelB || 5); game.box.push(a); game.box.push(b); return [a.uid, b.uid]; },
    uiMixSelect(uids) { mixSel = (uids || []).slice(0, 1 + MIX_MAX_MATERIALS); if (game.state === 'menu' && modalTab === 'mix') renderMenu(); },
    uiMixStart() { startMixFlow(); },
    uiMixAuto() { mixAutoFill(); },
    uiMixClear() { mixClearMaterials(); },
    mixMaxMaterials() { return MIX_MAX_MATERIALS; },
    modalScroll() { const b = $('modalBody'); return { top: b ? b.scrollTop : -1, max: b ? (b.scrollHeight - b.clientHeight) : -1, tab: modalTab }; },
    mixSel() { return mixSel.slice(); },
    mixUiState() { return { busy: mixBusy, phase: mixAnimPhase, hasResult: !!mixLast, sel: mixSel.slice() }; },
    addToBox(species, level) { const c = createCritter(species, level || 5); game.box.push(c); return c.uid; },
    addToParty(species, level) { const c = createCritter(species, level || 5); game.party.push(c); syncFieldPets(); return c.uid; },
    // ── v2.0 3D · 스킬 · 환생 훅 ──
    maxLevel() { return MAX_LEVEL; },
    transcendMax() { return TRANSCEND_MAX; },
    transcendBonus() { return TRANSCEND_BONUS.slice(); },
    teamPower() { return teamPower(); },
    hudInfo() { return { power: ($('hudPower') || {}).textContent, dust: ($('dustVal') || {}).textContent, lv: ($('miniLv') || {}).textContent, star: ($('hudStar') || {}).textContent, starHidden: ($('hudStar') || {}).hidden, friendHidden: ($('hudFriend') || {}).hidden, friendText: ($('hudFriend') || {}).textContent }; },
    pet3d() { return { version: window.Pet3D ? Pet3D.version : null, usage: window.Pet3D ? Object.assign({}, Pet3D.usage) : null, missing: window.Pet3D ? Pet3D.missing(Object.keys(SPECIES)) : ['no-pet3d'], roster: window.Pet3D ? Pet3D.roster() : [], allIds: Object.keys(SPECIES) }; },
    pet3dInfo(id) { return window.Pet3D ? Pet3D.info(id) : null; },
    mapArt() { const o = {}; Object.keys(MAP_ART_SRC).forEach(k => { const im = MAP_ART.imgs[k]; o[k] = { src: MAP_ART_SRC[k], loaded: !!(im && im.complete && im.naturalWidth > 0), w: im ? im.naturalWidth : 0, h: im ? im.naturalHeight : 0 }; }); return o; },
    camInfo() { return { x: cam.x, y: cam.y, w: view.w, h: view.h, dpr: view.dpr, pxW: curMap ? curMap.pxW : 0, pxH: curMap ? curMap.pxH : 0, zone: game.zone }; },
    tileInfo(x, y) { if (!curMap) return null; return { ch: curMap.tiles[y] && curMap.tiles[y][x], walk: canWalk(x, y), solid: curMap.solid ? !!curMap.solid[y * curMap.w + x] : null }; },
    skillCoverage,
    skillCombos() {
      const out = [];
      Object.keys(ELEM_SKILL).forEach(el => Object.keys(JOB_SKILL).forEach(job => {
        const e = ELEM_SKILL[el], j = JOB_SKILL[job];
        out.push({ element: el, job, role: j.role, fx: e.fx, color: e.color, color2: e.soft,
          names: [e.word[0] + ' ' + j.basic].concat(j.tiers.map((t, i) => e.word[i] + ' ' + t)), kinds: j.kinds.slice(), mult: j.mult.slice(1) });
      }));
      return out;
    },
    petSkills(uid) { const c = typeof uid === 'number' ? findCritter(uid) : (uid ? { species: uid, level: 100 } : game.party[0]); return petSkills(c); },
    petSkillDefs,
    transInfo(uid) {
      const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return null;
      const g = transStatGain(c);
      return { uid: c.uid, name: c.name, level: c.level, maxLevel: MAX_LEVEL, transcend: c.transcend || 0, evolvedStage: c.evolvedStage || 0,
        bonusPct: g.pct, bonusStats: { hp: g.hp, atk: g.atk, def: g.def, spd: g.spd }, stats: statsOf(c), power: critterPower(c), canRebirth: canRebirth(c) };
    },
    canRebirth(uid) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; return canRebirth(c); },
    setLevelMax(uid) { const c = findCritter(uid) || game.party[0]; c.level = MAX_LEVEL; c.exp = 0; c.hp = bossMaxHp(c); updateHUD(); if (game.state === 'menu') renderMenu(); return c.level; },
    rebirth(uid) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; return doRebirth(c); },
    castSkill(uid) { const pet = field.pets.find(q => q.uid === (uid !== undefined ? uid : (field.pets[0] || {}).uid)); const c = pet ? partyCritter(pet.uid) : game.party[0]; if (!pet || !c) return null; const sk = highestActiveSkill(c); const tgt = field.mons.find(m => m.hp > 0); if (!sk || !tgt) return null; castFieldSkill(pet, c, tgt, sk); return sk.name; },
    // ── v2.1.0 부화장 강화 · 행운 부적 · 일일 출석/별빛 임무 훅 ──
    incubatorInfo,
    upgradeIncubator() { return upgradeIncubator(); },
    useCharm() { return useCharm(); },
    charmCount() { return game.bag[CHARM_ITEM] || 0; },
    giveCharm(n) { addItem(CHARM_ITEM, Math.max(1, n | 0 || 1)); updateHUD(); updateModalCur(); if (game.state === 'menu' && modalTab === 'eggs') renderMenu(); return game.bag[CHARM_ITEM]; },
    setIncubatorLv(lv) { game.incubatorLv = clamp(lv | 0, 1, INCUBATOR_MAX_LV); updateHUD(); updateModalCur(); if (game.state === 'menu' && modalTab === 'eggs') renderMenu(); return game.incubatorLv; },
    setCharmLeft(n) { game.charmLeft = Math.max(0, n | 0); updateHUD(); updateModalCur(); if (game.state === 'menu' && modalTab === 'eggs') renderMenu(); return game.charmLeft; },
    effectiveOdds(grade, lv, charmOn) {
      const l = lv === undefined ? incubatorLvOf() : lv; const ch = charmOn === undefined ? charmActive() : !!charmOn;
      return { grade, lv: incubatorLvOf(l), charm: ch, odds: effectiveEggOdds(grade, l, ch), text: effectiveEggOddsText(grade, l, ch), mutation: eggMutationChance(l, ch), luckWeight: incubatorLuckWeight(l, ch), timeMul: incubatorTimeMul(l) };
    },
    sampleEggOdds(grade, n, seed, opts) {
      const rng = mulberry32(seed || 12345); const out = { common: 0, uncommon: 0, rare: 0, legend: 0, mutation: 0, total: n | 0 };
      const o = Object.assign({ rand: rng, pity: 0 }, opts || {});
      for (let i = 0; i < out.total; i++) { const r = rollEggHatch(grade, o); out[r.rarity] = (out[r.rarity] || 0) + 1; if (r.mutation) out.mutation++; }
      return out;
    },
    dailyInfo() { return dailyInfo(); },
    dailyAvailable() { return dailyAvailableCount(); },
    attendanceClaim(nowMs) { return attendanceClaim(nowMs); },
    dailyClaim(i) { return dailyClaim(i); },
    dailyBonusClaim() { return dailyBonusClaim(); },
    dailyBump(metric, n) { return dailyBump(metric, n); },
    dailySetDay(dayKey) { _dayOverride = dayKey || null; if (game.daily) game.daily.day = ''; updateHUD(); if (game.state === 'menu' && modalMode === 'daily') renderDailyModal(); return dailyInfo(); },
    setDay(dayKey) { _dayOverride = dayKey || null; ensureDaily(); return liveDayKey(); },
    liveDay() { return liveDayKey(); },
    dailyPick(dayKey) { return dailyMissionPick(dayKey); },
    dailyPool() { return DAILY_MISSION_ORDER.slice(); },
    missionDef(id) { return DAILY_MISSIONS[id] ? Object.assign({ id }, DAILY_MISSIONS[id]) : null; },
    kstDay(nowMs) { return kstDayKey(nowMs); },
    openDailyModal() { openDailyModal(); return modalMode; },
    dailyModalState() { return { modalMode, tabsHidden: $('modalTabs').hidden, title: $('modalTitle').textContent, open: !$('modal').hidden }; },
    badgeInfo() { const b = $('dailyBadge'), d = $('dailyBadgeDot'); return b ? { count: b.dataset.count || '0', ready: b.classList.contains('ready'), dotHidden: d ? d.hidden : null, dotText: d ? d.textContent : null, rect: b.getBoundingClientRect().toJSON() } : null; },
    // ── v2.2.0 동료 호감도 · 교감 말풍선 · MAX 오라 훅 ──
    bondInfo(uid) {
      const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return null;
      ensureBond(c);
      const lv = c.bondLv, b = BOND_LV_BONUS[lv] || BOND_LV_BONUS[1];
      const bd = ensureBondDaily();
      return {
        uid: c.uid, name: c.name, bond: c.bond, lv, lvName: BOND_LV_NAME[lv], max: BOND_MAX, next: bondNextAt(c),
        bonus: { atk: b.atk, def: b.def, crit: b.crit }, remaining: bondRemainingToday(c), totalRemaining: bondTotalRemainingToday(),
        perDay: BOND_PET_DAILY, totalPerDay: BOND_TOTAL_DAILY, day: bd.day, usedToday: bondPetUsedToday(c.uid), totalUsedToday: bd.total | 0,
        auraUnlocked: lv >= 5, auraOn: lv >= 5 && game.bondAura !== false, isFriend: lv >= 5, auraSetting: game.bondAura !== false,
      };
    },
    bondLevels() {
      return { thresholds: BOND_LV_THRESHOLDS.slice(), bonus: JSON.parse(JSON.stringify(BOND_LV_BONUS)), names: BOND_LV_NAME.slice(), max: BOND_MAX,
        constants: { win: BOND_WIN_GAIN, winCd: BOND_WIN_CD, levelup: BOND_LEVELUP_GAIN, hatch: BOND_HATCH_BONUS, petMin: BOND_PET_GAIN_MIN, petMax: BOND_PET_GAIN_MAX, bubbleDur: BOND_BUBBLE_DUR, bubbleCdMin: BOND_BUBBLE_CD_MIN, bubbleCdMax: BOND_BUBBLE_CD_MAX, petDaily: BOND_PET_DAILY, totalDaily: BOND_TOTAL_DAILY } };
    },
    petBond(uid, opts) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; return petBond(c, opts || {}); },
    setBond(uid, v) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return null; c.bond = clamp(Math.round(v), 0, BOND_MAX); c.bondLv = bondLvFor(c.bond); updateHUD(); if (game.state === 'menu') renderMenu(); return { bond: c.bond, lv: c.bondLv }; },
    bondAddTo(uid, n) { const c = findCritter(uid); return c ? bondAdd(c, n, {}) : null; },
    bondWinGain(uid) { const c = findCritter(uid); return c ? bondWinGain(c) : false; },
    bondStats(uid) { const c = findCritter(uid) || game.party[0]; return { stats: statsOf(c), bonus: bondBonusOf(c), lv: bondLvOf(c), power: critterPower(c), bond: bondOf(c) }; },
    bondDaily() { const bd = ensureBondDaily(); return { day: bd.day, byPet: Object.assign({}, bd.byPet), total: bd.total | 0, totalRemaining: bondTotalRemainingToday() }; },
    resetBondDaily() { game.bondDaily = { day: '', byPet: {}, total: 0 }; return bondTotalRemainingToday(); },
    bondAuraSetting() { return game.bondAura !== false; },
    toggleBondAura(force) { game.bondAura = force === undefined ? !(game.bondAura !== false) : !!force; if (game.state === 'menu') renderMenu(); return game.bondAura; },
    fieldGainExp(uid, amt) { const c = findCritter(uid); if (!c) return null; fieldGainExp(c, amt); return { level: c.level, bond: c.bond, lv: bondLvOf(c) }; },
    bubbleInfo() {
      const b = field.bubble; const ci = { x: cam.x, y: cam.y, w: view.w, h: view.h };
      if (!b) return { active: false, cam: ci, count: 0 };
      const age = worldT - b.t0, r = b.rect;
      const inCanvas = !!(r && r.x >= ci.x && r.y >= ci.y && r.x + r.w <= ci.x + ci.w && r.y + r.h <= ci.y + ci.h);
      return { active: age >= 0 && age < b.dur, uid: b.uid, text: b.text, age, dur: b.dur, rect: r, clamped: !!(r && r.clamped), inCanvas, cam: ci, count: 1 };
    },
    forceBubble(uid, cat, text) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return false; return petSay(c, cat || 'idle', { force: true, text }); },
    trySay(uid, cat) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return false; return petSay(c, cat || 'idle', {}); },
    clearBubble() { field.bubble = null; return true; },
    petSayPool() { return JSON.parse(JSON.stringify(PET_SAY)); },
    petFieldState(uid) { const p = (field.pets || []).find(q => q.uid === uid); return p ? { uid: p.uid, px: p.px, py: p.py, sayCdAt: p.sayCdAt || 0, pendingSay: p.pendingSay || null, slot: p.slot } : null; },
    bondCardInfo(uid) {
      const row = document.querySelector('[data-bond-card="' + uid + '"]'); if (!row) return null;
      const card = row.closest('.card');
      const btn = card ? card.querySelector('[data-bond-btn]') : null;
      const air = card ? card.querySelector('[data-bond-aura]') : null;
      const br = btn ? btn.getBoundingClientRect() : null;
      return { text: row.innerText.replace(/\s+/g, ' ').trim(), hasFriend: !!row.querySelector('.friend-badge'), inPname: !!(card && card.querySelector('.pname .friend-badge')), gauge: row.querySelector('.bond-gauge i') ? row.querySelector('.bond-gauge i').style.width : null,
        btnText: btn ? btn.innerText.trim() : null, btnDisabled: btn ? btn.disabled : null, btnRect: br ? { w: Math.round(br.width), h: Math.round(br.height) } : null, hasAuraBtn: !!air, auraText: air ? air.innerText.trim() : null };
    },
    // ── v2.2.1 🎁 호감도 선물 · ✨ 단짝·절친 스킬 강화 훅 ──
    bondSkillLevels() {
      return { bonus: JSON.parse(JSON.stringify(BOND_SKILL_BONUS)), cd: Object.assign({}, BOND_SKILL_CD), giftDaily: BOND_GIFT_DAILY,
        gifts: BOND_GIFTS.map(g => ({ id: g.id, name: g.name, icon: g.icon, cur: g.cur, egg: g.egg || null, cost: g.cost, bond: g.bond })) };
    },
    bondSkillInfo(uid) {
      const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return null;
      ensureBond(c);
      const b = bondSkillOf(c);
      return { uid: c.uid, name: c.name, lv: b.lv, title: b.title, active: b.active, cd: b.cd, pow: b.pow, cdMult: b.cdMult, powMult: b.powMult,
        text: bondSkillText(c), cdNormal: bondSkillCooldown(c, { sig: false }), cdSig: bondSkillCooldown(c, { sig: true }),
        baseNormal: BOND_SKILL_CD.normal, baseSig: BOND_SKILL_CD.sig };
    },
    giftInfo(uid) {
      const c = uid !== undefined ? findCritter(uid) : game.party[0]; if (!c) return null;
      ensureBond(c);
      const gd = ensureGiftDaily();
      return { uid: c.uid, name: c.name, bond: c.bond, lv: bondLvOf(c), atMax: c.bond >= BOND_MAX, perDay: BOND_GIFT_DAILY,
        usedToday: giftUsedToday(c.uid), remaining: giftRemainingToday(c), day: gd.day, gold: game.gold, dust: game.stardust || 0,
        eggs: { common: (game.eggs || []).filter(e => e.rarity === 'common').length, uncommon: (game.eggs || []).filter(e => e.rarity === 'uncommon').length },
        gifts: BOND_GIFTS.map(g => ({ id: g.id, name: g.name, cur: g.cur, egg: g.egg || null, cost: g.cost, bond: g.bond, have: giftOwnedCount(g), afford: giftOwnedCount(g) >= g.cost })) };
    },
    petGift(uid, giftId, opts) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; return petGift(c, giftId, opts || {}); },
    giftDaily() { const gd = ensureGiftDaily(); return { day: gd.day, byPet: Object.assign({}, gd.byPet), total: Object.values(gd.byPet).reduce((a, b) => a + (b | 0), 0) }; },
    resetGiftDaily() { game.bondGift = { day: '', byPet: {} }; return true; },
    giftCardInfo(uid) {
      const card = document.querySelector('[data-bond-card="' + uid + '"]'); const host = card ? card.closest('.card') : null; if (!host) return null;
      const gb = host.querySelector('[data-gift-btn]'), panel = host.querySelector('[data-gift-panel]');
      const r = gb ? gb.getBoundingClientRect() : null;
      const opts = [...host.querySelectorAll('[data-gift-opt]')].map(b => { const br = b.getBoundingClientRect(); return { id: b.dataset.giftOpt, text: b.innerText.replace(/\s+/g, ' ').trim(), disabled: b.disabled, rect: { w: Math.round(br.width), h: Math.round(br.height) }, off: b.classList.contains('off') }; });
      return { hasBtn: !!gb, btnText: gb ? gb.innerText.trim() : null, btnRect: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null, expanded: gb ? gb.getAttribute('aria-expanded') : null,
        panelOpen: !!panel, panelText: panel ? panel.innerText.replace(/\s+/g, ' ').trim() : null, options: opts, pops: host.querySelectorAll('.gift-pop-ic').length };
    },
    bondSkillBanner(uid) {
      const el = document.querySelector('[data-bond-skill-banner="' + uid + '"]'); if (!el) return null;
      const r = el.getBoundingClientRect(); return { text: el.innerText.replace(/\s+/g, ' ').trim(), cls: el.className, rect: { w: Math.round(r.width), h: Math.round(r.height) } };
    },
    fieldPetSkillState(uid) {
      const p = (field.pets || []).find(q => q.uid === uid); if (!p) return null;
      return { uid: p.uid, lastCd: p.lastSkillCd || null, lastSkillAt: p.lastSkillAt || null, lastSkillName: p.lastSkillName || null, lastSkillBondLv: p.lastSkillBondLv || null,
        readyAt: p.skillReadyAt || 0, cdLeft: Math.max(0, (p.skillReadyAt || 0) - worldT), worldT, bondSkillAt: p.bondSkillAt || null, bondSkillTitle: p.bondSkillTitle || null, badgeRect: p.badgeRect || null, bubble: field.bubble ? { active: worldT - field.bubble.t0 < field.bubble.dur, text: field.bubble.text } : null };
    },
    fieldBadgeInfo(uid) {
      const p = (field.pets || []).find(q => q.uid === uid); if (!p) return null;
      const ci = { x: cam.x, y: cam.y, w: view.w, h: view.h }, r = p.badgeRect;
      const inCanvas = !!(r && r.x >= ci.x && r.y >= ci.y && r.x + r.w <= ci.x + ci.w && r.y + r.h <= ci.y + ci.h);
      return { uid, rect: r || null, inCanvas, cam: ci };
    },
    // ── v2.3.0 📖 도감 마스터리 · 필터·검색 훅 ──
    dexMastery() { syncDexBest(); return JSON.parse(JSON.stringify(dexMasteryState())); },
    dexMasteryBonus(uid) { const c = uid !== undefined ? findCritter(uid) : game.party[0]; return Object.assign({}, dexMasteryBonusFor(c)); },
    dexClaim(count) { return dexClaimMilestone(count); },
    dexDamageProbe(attUid, defSpecies, defLevel, moveId, rng) {
      // v2.3.0 테스트용: 턴제 calcDamage에 도감 마스터리 크리·스탯 보너스가 실제 반영되는지 결정적(random 고정)으로 확인
      const att = findCritter(attUid) || game.party[0];
      const def = createCritter(defSpecies || 'quokka', defLevel || 5);
      const oldR = Math.random; let i = 0; const seq = rng || [0.5, 0.5, 0.5];
      Math.random = () => (i < seq.length ? seq[i++] : 0.5);
      try { const mv = MOVES[moveId || 'splash']; return calcDamage(att, def, mv, moveType(mv, att)); }
      finally { Math.random = oldR; }
    },
    dexClaimed() { return (game.dexClaimed || []).slice(); },
    dexBest(speciesId) { syncDexBest(); return Object.assign({}, dexBestFor(speciesId)); },
    dexSetFilter(kind, value) { return setDexFilter(kind, value); },
    dexSetSearch(q) { searchDexQuery = q || ''; const inp = document.getElementById('dexSearch'); if (inp) inp.value = searchDexQuery; return applyDexFilters(); },
    dexUiState() {
      const body = $('modalBody'); if (!body) return null;
      const cards = Array.from(body.querySelectorAll('.dex-card'));
      const visible = cards.filter(c => !c.hidden).map(c => Number(c.dataset.dex));
      const chips = Array.from(body.querySelectorAll('[data-dex-chip]')).map(b => { const r = b.getBoundingClientRect(); return { key: b.dataset.dexChip, on: b.classList.contains('on'), text: b.innerText.trim(), rect: { w: Math.round(r.width), h: Math.round(r.height) } }; });
      const btns = Array.from(body.querySelectorAll('[data-dex-claim]')).map(b => { const r = b.getBoundingClientRect(); return { count: Number(b.dataset.dexClaim), text: b.innerText.trim(), disabled: b.disabled, ready: b.classList.contains('ready'), done: b.classList.contains('done'), rect: { w: Math.round(r.width), h: Math.round(r.height) } }; });
      const s = document.getElementById('dexSearch'); const sr = s ? s.getBoundingClientRect() : null;
      const mcard = body.querySelector('[data-dex-mastery-card]');
      const ec = body.querySelector('[data-dex-empty]');
      return {
        tab: modalTab, countText: (body.querySelector('[data-dex-mastery-count]') || {}).textContent || null,
        bonusText: (body.querySelector('[data-dex-mastery-bonus]') || {}).textContent || null,
        masteryCard: !!mcard, masteryCardRect: mcard ? (() => { const r = mcard.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
        resultText: (body.querySelector('[data-dex-result-count]') || {}).textContent || null,
        emptyShown: !!(ec && !ec.hidden), emptyText: ec ? ec.innerText.trim() : null,
        cards: cards.length, visible, chips, btns,
        search: s ? { value: s.value, rect: { w: Math.round(sr.width), h: Math.round(sr.height) } } : null,
        searchValue: searchDexQuery, own: dexFilterOwn, type: dexFilterType, rarity: dexFilterRarity,
        typeMastery: Array.from(body.querySelectorAll('[data-dex-type-mastery]')).map(e => ({ type: e.dataset.dexTypeMastery, text: e.innerText.trim(), on: e.classList.contains('on') })),
        scrollTop: body.scrollTop, scrollMax: body.scrollHeight - body.clientHeight,
        badgeCount: body.querySelectorAll('.dex-best').length, hintCount: body.querySelectorAll('.dex-hint').length,
      };
    },
  };
}

function init() {
  bindInput();
  makeHooks();
  loadImages(); loadMapArt();
  if (hasSave()) $('btnContinue').hidden = false;
  // 시작 화면에서도 render loop 시작 (타이틀 배경용)
  requestAnimationFrame(loop);
}
init();
})();
