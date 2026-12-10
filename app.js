/* 청기백기 챌린지 — 카메라 동작 인식 반응속도 게임
   구성: 저장소 · 그림 · 소리 · 음성 · 포즈 인식 · 카메라 · 추적 · 무대 그리기 · 계측 · 지시 생성 · 게임 · 화면들 */
(() => {
'use strict';

/* ================= 기본 도구 ================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const now = () => performance.now();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const fmt = n => Math.round(n || 0).toLocaleString('ko-KR');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const isHttp = /^https?:$/.test(location.protocol);
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const DEBUG = /[?&]debug/.test(location.search);
const VERSION = '1.0.0';

/* ================= 설정값 ================= */
const MP = { local: 'vendor/mediapipe', cdn: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3' };
const MODEL = {
  local: 'models/pose_landmarker_lite.task',
  remote: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
};
const DIFF = {
  easy:   { label: '쉬움',   w0: 3.4, wMin: 2.3, gap: 950, desc: '‘올려’, ‘내려’만 나와요. 아이들이나 처음 하는 분께 좋아요.' },
  normal: { label: '보통',   w0: 2.5, wMin: 1.5, gap: 750, desc: '‘청기 올리지 마’ 같은 함정 지시가 섞여요. 움찔하면 실패!' },
  hard:   { label: '어려움', w0: 1.9, wMin: 1.1, gap: 560, desc: '빨라지고, ‘올리지 말고 내리지 마’ 같은 이중 함정까지 나와요.' }
};
const SENS = { low: { up: 0.72, down: 0.28 }, normal: { up: 0.62, down: 0.38 }, high: { up: 0.55, down: 0.45 } };
const DEF_CAL = { L: { down: -1.5, up: 1.6 }, R: { down: -1.5, up: 1.6 } };
const FLINCH_MS = 300;
const PCOL = ['#ff5d8f', '#ff9f1c'];
const PCOL_D = ['#d63a6b', '#cf7700'];
const AVATARS = ['cat', 'bear', 'rabbit', 'frog', 'chick', 'panda', 'fox', 'pig'];
const AV_NAMES = { cat: '고양이', bear: '곰', rabbit: '토끼', frog: '개구리', chick: '병아리', panda: '판다', fox: '여우', pig: '돼지' };

/* ================= 저장소 ================= */
const KEY = 'cbg-data-v1';
const DEF_SET = {
  voiceURI: '', rate: 1.1, pitch: 1.2, sfx: 0.8, bgmOn: true, bgm: 0.35,
  mirror: 'auto', skeleton: true, sens: 'normal', diff: 'normal', rounds: 20,
  flagMode: 'arm', input: 'camera', camId: '', facing: 'user', twoP: true, lastP: []
};
function loadDB() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { d = {}; }
  return {
    players: Array.isArray(d.players) ? d.players : [],
    history: Array.isArray(d.history) ? d.history : [],
    settings: Object.assign({}, DEF_SET, d.settings || {})
  };
}
const DB = loadDB();
const SET = DB.settings;
let saveFailed = false;
function saveDB() {
  try { localStorage.setItem(KEY, JSON.stringify(DB)); saveFailed = false; return true; }
  catch (e) { if (!saveFailed) toast('이 브라우저에서는 기록을 저장할 수 없어요 (저장 공간·사생활 보호 모드 확인)'); saveFailed = true; return false; }
}
const emptyStats = () => ({ games: 0, wins: 0, best: 0, correct: 0, total: 0, bestCombo: 0, rtSum: 0, rtN: 0 });
function newPlayer(name, avatar) {
  const p = { id: uid(), name, avatar, created: Date.now(), heightCm: null, blueHand: 'R', calib: null, stats: emptyStats(), lastPlayed: 0 };
  DB.players.push(p); return p;
}
const playerById = id => DB.players.find(p => p.id === id);
const playerByName = n => DB.players.find(p => p.name.trim().toLowerCase() === n.trim().toLowerCase());

/* ================= 그림 (SVG) ================= */
const INK = '#2a2540';
function avatarSVG(kind) {
  const D = INK;
  const eyes = (y = 54, g = 12) => `<ellipse cx="${50 - g}" cy="${y}" rx="5" ry="6" fill="${D}"/><ellipse cx="${50 + g}" cy="${y}" rx="5" ry="6" fill="${D}"/><circle cx="${51.8 - g}" cy="${y - 2.3}" r="1.9" fill="#fff"/><circle cx="${51.8 + g}" cy="${y - 2.3}" r="1.9" fill="#fff"/>`;
  const blush = (y = 64) => `<ellipse cx="28" cy="${y}" rx="6.5" ry="3.8" fill="#ff7aa2" opacity=".45"/><ellipse cx="72" cy="${y}" rx="6.5" ry="3.8" fill="#ff7aa2" opacity=".45"/>`;
  const smile = (y = 66) => `<path d="M44 ${y} q3 4 6 0 q3 4 6 0" fill="none" stroke="${D}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  const head = (c, st = 'rgba(0,0,0,.07)') => `<circle cx="50" cy="56" r="36" fill="${c}" stroke="${st}" stroke-width="2"/>`;
  let s;
  switch (kind) {
    case 'bear': s = `<circle cx="23" cy="28" r="12" fill="#c98f5e"/><circle cx="77" cy="28" r="12" fill="#c98f5e"/><circle cx="23" cy="28" r="6" fill="#eab98c"/><circle cx="77" cy="28" r="6" fill="#eab98c"/>${head('#c98f5e')}<ellipse cx="50" cy="69" rx="14" ry="10.5" fill="#f3d8b9"/><ellipse cx="50" cy="64" rx="5" ry="3.6" fill="${D}"/>${eyes(52)}${blush(64)}<path d="M46 71 q4 4 8 0" fill="none" stroke="${D}" stroke-width="2.2" stroke-linecap="round"/>`; break;
    case 'rabbit': s = `<ellipse cx="37" cy="20" rx="9" ry="22" fill="#fff" stroke="#e5dcf2" stroke-width="2"/><ellipse cx="63" cy="20" rx="9" ry="22" fill="#fff" stroke="#e5dcf2" stroke-width="2"/><ellipse cx="37" cy="21" rx="4" ry="15" fill="#ffc2d4"/><ellipse cx="63" cy="21" rx="4" ry="15" fill="#ffc2d4"/>${head('#fff', '#e5dcf2')}${eyes(54)}${blush(64)}<path d="M47 62 h6 l-3 3.5z" fill="#ff8fab"/>${smile(67)}`; break;
    case 'frog': s = `<circle cx="32" cy="30" r="14" fill="#8edb6f"/><circle cx="68" cy="30" r="14" fill="#8edb6f"/>${head('#8edb6f')}<circle cx="32" cy="29" r="9" fill="#fff"/><circle cx="68" cy="29" r="9" fill="#fff"/><circle cx="33" cy="30" r="5" fill="${D}"/><circle cx="69" cy="30" r="5" fill="${D}"/><circle cx="34.5" cy="28" r="1.8" fill="#fff"/><circle cx="70.5" cy="28" r="1.8" fill="#fff"/>${blush(62)}<path d="M33 66 Q50 82 67 66" fill="#ff8fab" stroke="${D}" stroke-width="2.4" stroke-linejoin="round"/>`; break;
    case 'chick': s = `<path d="M47 22 q2 -12 7 -2 q4 -9 6 3" fill="#ffd21f" stroke="#e8b400" stroke-width="2" stroke-linejoin="round"/>${head('#ffe066')}${eyes(52)}${blush(63)}<path d="M43 61 L57 61 L50 70 Z" fill="#ff9f1c" stroke="#e07b00" stroke-width="1.6" stroke-linejoin="round"/>`; break;
    case 'panda': s = `<circle cx="24" cy="28" r="11" fill="${D}"/><circle cx="76" cy="28" r="11" fill="${D}"/>${head('#fff', '#e4e4ee')}<ellipse cx="37" cy="54" rx="9" ry="11" transform="rotate(-20 37 54)" fill="${D}"/><ellipse cx="63" cy="54" rx="9" ry="11" transform="rotate(20 63 54)" fill="${D}"/><circle cx="38" cy="53" r="3.6" fill="#fff"/><circle cx="62" cy="53" r="3.6" fill="#fff"/><ellipse cx="50" cy="65" rx="4.5" ry="3.2" fill="${D}"/>${blush(68)}<path d="M46 70 q4 4 8 0" fill="none" stroke="${D}" stroke-width="2.2" stroke-linecap="round"/>`; break;
    case 'fox': s = `<path d="M17 44 L22 10 L44 28Z" fill="#ff8f3f"/><path d="M83 44 L78 10 L56 28Z" fill="#ff8f3f"/><path d="M22 30 L24 16 L35 26Z" fill="${D}"/><path d="M78 30 L76 16 L65 26Z" fill="${D}"/>${head('#ff8f3f')}<path d="M16 60 Q30 86 50 90 Q70 86 84 60 Q66 72 50 66 Q34 72 16 60Z" fill="#fff"/>${eyes(52)}<ellipse cx="50" cy="66" rx="4.5" ry="3.2" fill="${D}"/>${blush(62)}`; break;
    case 'pig': s = `<path d="M18 36 L24 14 L42 26Z" fill="#ff9ab4"/><path d="M82 36 L76 14 L58 26Z" fill="#ff9ab4"/>${head('#ffb6c8')}${eyes(50)}${blush(60)}<ellipse cx="50" cy="66" rx="12.5" ry="8.5" fill="#ff8fae" stroke="#e7708f" stroke-width="1.6"/><ellipse cx="45.5" cy="66" rx="2.4" ry="3.4" fill="#c4587a"/><ellipse cx="54.5" cy="66" rx="2.4" ry="3.4" fill="#c4587a"/><path d="M45 79 q5 3.5 10 0" fill="none" stroke="${D}" stroke-width="2.2" stroke-linecap="round"/>`; break;
    default: s = `<path d="M18 42 L24 11 L44 28Z" fill="#ffc27a"/><path d="M82 42 L76 11 L56 28Z" fill="#ffc27a"/><path d="M24 32 L27 18 L36 27Z" fill="#ff9fb4"/><path d="M76 32 L73 18 L64 27Z" fill="#ff9fb4"/>${head('#ffc27a')}<path d="M44 32 l2 8 M50 30 v9 M56 32 l-2 8" stroke="#e8a052" stroke-width="3" stroke-linecap="round"/>${eyes(54)}${blush(64)}<path d="M47.5 61 h5 l-2.5 3z" fill="#ff8fab"/>${smile(65)}<path d="M12 60h15M13 67l14-2M88 60H73M87 67l-14-2" stroke="#b07a42" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  return `<svg class="av" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${s}</svg>`;
}
function mascotSVG(color) {
  const blue = color === 'b';
  const cloth = blue ? '#2a6af0' : '#ffffff', edge = blue ? '#1946b5' : '#c3d0e6', eyeC = blue ? '#fff' : INK;
  return `<svg viewBox="0 0 130 172" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<rect x="12" y="10" width="8" height="158" rx="4" fill="#b8814f"/><rect x="12" y="10" width="3" height="158" rx="1.5" fill="#dcaa78"/>
<circle cx="16" cy="10" r="7" fill="#ffd23f" stroke="#e0a400" stroke-width="2"/>
<path d="M20 18 C52 4 78 30 122 14 L122 92 C80 108 54 80 20 96Z" fill="${cloth}" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/>
<path d="M28 25 C52 15 74 35 112 23" fill="none" stroke="${blue ? '#6b98ff' : '#eef3fb'}" stroke-width="5" stroke-linecap="round" opacity=".7"/>
<ellipse cx="58" cy="52" rx="5" ry="6.5" fill="${eyeC}"/><ellipse cx="86" cy="49" rx="5" ry="6.5" fill="${eyeC}"/>
<circle cx="59.6" cy="49.5" r="1.9" fill="${blue ? '#2a6af0' : '#fff'}"/><circle cx="87.6" cy="46.5" r="1.9" fill="${blue ? '#2a6af0' : '#fff'}"/>
<ellipse cx="48" cy="65" rx="6" ry="3.5" fill="#ff7aa2" opacity=".65"/><ellipse cx="97" cy="61" rx="6" ry="3.5" fill="#ff7aa2" opacity=".65"/>
<path d="M64 63 q8 10 16 -1 z" fill="#ff8fab" stroke="${eyeC}" stroke-width="2.6" stroke-linejoin="round"/>
</svg>`;
}
function flagIcon(color, up = 1) {
  const cloth = color === 'b' ? '#2a6af0' : '#fff', edge = color === 'b' ? '#1946b5' : '#8fa1bd';
  return `<svg viewBox="0 0 32 32" aria-hidden="true"><g${up ? '' : ' transform="rotate(180 16 16)"'}><rect x="6" y="3" width="3.2" height="27" rx="1.6" fill="#b8814f"/><path d="M9 4 L27 6 L27 17 L9 16Z" fill="${cloth}" stroke="${edge}" stroke-width="2" stroke-linejoin="round"/></g></svg>`;
}
const CROWN = `<svg class="crown" viewBox="0 0 40 30" aria-hidden="true"><path d="M3 26 L6 8 L14 17 L20 4 L26 17 L34 8 L37 26Z" fill="#ffd23f" stroke="#e0a400" stroke-width="2.5" stroke-linejoin="round"/><circle cx="20" cy="4" r="3" fill="#ff5d8f"/></svg>`;
const MARK_O = `<svg class="mk" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="37" fill="rgba(255,255,255,.35)" stroke="#17b866" stroke-width="15"/><circle cx="50" cy="50" r="37" fill="none" stroke="#7ff0b4" stroke-width="3" stroke-dasharray="40 200" stroke-linecap="round"/></svg>`;
const MARK_X = `<svg class="mk" viewBox="0 0 100 100" aria-hidden="true"><path d="M22 22 L78 78 M78 22 L22 78" stroke="#ff4757" stroke-width="17" stroke-linecap="round"/><path d="M26 24 L44 42" stroke="#ffb3ba" stroke-width="4" stroke-linecap="round"/></svg>`;

const avImgCache = {};
function avatarImg(kind) {
  if (avImgCache[kind]) return avImgCache[kind];
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(avatarSVG(kind));
  avImgCache[kind] = img; return img;
}
function drawBunting() {
  const W = Math.max(320, innerWidth), n = Math.max(8, Math.round(W / 66));
  const cols = ['#ff5d8f', '#ffd23f', '#2a6af0', '#ffffff', '#17b866', '#ff9f1c', '#9b6bff'];
  const y0 = 6, c = y0 + 90;
  let s = `<svg viewBox="0 0 ${W} 90" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><path d="M0 ${y0} Q${W / 2} ${c} ${W} ${y0}" fill="none" stroke="#7a5a3a" stroke-width="2"/>`;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = t * W;
    const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * c + t * t * y0;
    const dy = 2 * (1 - t) * (c - y0) + 2 * t * (y0 - c);
    const ang = Math.atan2(dy, W) * 180 / Math.PI;
    s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${ang.toFixed(1)})"><path d="M-16 0 L16 0 L0 28Z" fill="${cols[i % cols.length]}" stroke="rgba(0,0,0,.08)"/></g>`;
  }
  $('#bunting').innerHTML = s + '</svg>';
}

/* ================= 효과음 · 배경음악 (Web Audio) ================= */
const Snd = (() => {
  let ctx = null, sfxG = null, bgmG = null, timer = null, step = 0, nextT = 0;
  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      sfxG = ctx.createGain(); sfxG.connect(ctx.destination);
      bgmG = ctx.createGain(); bgmG.connect(ctx.destination);
      apply();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function apply() { if (!ctx) return; sfxG.gain.value = SET.sfx; bgmG.gain.value = SET.bgmOn ? SET.bgm * 0.55 : 0; }
  function tone(f, t, d, type = 'sine', v = 0.3, dest = sfxG, to = null) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + d + 0.03);
  }
  let noiseBuf = null;
  function noise(t, d, v, dest, hp) {
    if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate); const a = noiseBuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t); s.stop(t + d + 0.02);
  }
  const play = fn => { const c = ensure(); if (c) fn(c.currentTime); };
  const sfx = {
    cue: () => play(t => { tone(988, t, 0.07, 'square', 0.1); tone(1480, t + 0.06, 0.09, 'square', 0.1); }),
    ok: () => play(t => { tone(784, t, 0.12, 'triangle', 0.32); tone(988, t + 0.08, 0.12, 'triangle', 0.32); tone(1319, t + 0.16, 0.24, 'triangle', 0.32); }),
    ng: () => play(t => { tone(220, t, 0.34, 'sawtooth', 0.14, sfxG, 150); tone(233, t, 0.34, 'square', 0.07, sfxG, 160); }),
    tick: () => play(t => tone(1046, t, 0.08, 'square', 0.12)),
    pop: () => play(t => tone(500, t, 0.08, 'sine', 0.25, sfxG, 1100)),
    step: () => play(t => { tone(660, t, 0.08, 'triangle', 0.25); tone(990, t + 0.07, 0.12, 'triangle', 0.25); }),
    whistle: () => play(t => {
      const o = ctx.createOscillator(), l = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.frequency.value = 2650; l.frequency.value = 26; lg.gain.value = 190; l.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.02); g.gain.setValueAtTime(0.22, t + 0.42); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g); g.connect(sfxG); o.start(t); l.start(t); o.stop(t + 0.62); l.stop(t + 0.62);
    }),
    fever: () => play(t => { [523, 659, 784, 1046, 1319].forEach((f, i) => tone(f, t + i * 0.06, 0.14, 'square', 0.1)); }),
    fanfare: () => play(t => {
      [[523, 0], [523, .12], [523, .24], [659, .36], [784, .6], [659, .78], [784, .9]].forEach(([f, d]) => tone(f, t + d, 0.2, 'square', 0.12));
      [523, 659, 784, 1046].forEach(f => tone(f, t + 1.1, 0.9, 'triangle', 0.14));
    }),
    combo: n => play(t => { const b = 600 + Math.min(n, 12) * 45; tone(b, t, 0.08, 'triangle', 0.22); tone(b * 1.5, t + 0.07, 0.14, 'triangle', 0.22); })
  };
  // 신나는 운동회 배경음악 (132bpm, 4마디 반복)
  const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5 };
  const _ = 0;
  const MEL = [
    N.C5, _, N.E5, _, N.G5, _, N.E5, _, N.A5, _, N.G5, _, N.E5, _, N.D5, _,
    N.C5, _, N.D5, _, N.E5, _, N.G5, _, N.E5, _, N.D5, _, N.C5, _, _, _,
    N.G5, _, N.A5, _, N.G5, _, N.E5, _, N.C6, _, N.A5, _, N.G5, _, _, _,
    N.E5, _, N.G5, _, N.A5, _, N.G5, _, N.E5, _, N.D5, _, N.C5, _, _, _
  ];
  const BASS = [130.81, 98.0, 110.0, 98.0];
  const SPB = 60 / 132 / 4;
  function schedule() {
    while (nextT < ctx.currentTime + 0.15) {
      const s = step % 64, t = nextT;
      if (s % 4 === 0) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14); o.connect(g); g.connect(bgmG); o.start(t); o.stop(t + 0.16); }
      if (s % 8 === 4) noise(t, 0.09, 0.16, bgmG, 1400);
      if (s % 2 === 1) noise(t, 0.03, 0.05, bgmG, 7500);
      if (s % 4 === 0) { const r = BASS[(s >> 4) % 4]; tone(s % 8 === 0 ? r : r * 2, t, 0.18, 'triangle', 0.22, bgmG); }
      if (MEL[s]) { tone(MEL[s], t, 0.14, 'square', 0.05, bgmG); tone(MEL[s] * 2, t, 0.1, 'sine', 0.03, bgmG); }
      nextT += SPB; step++;
    }
  }
  function startBgm() { const c = ensure(); if (!c || timer || !SET.bgmOn) return; step = 0; nextT = c.currentTime + 0.1; timer = setInterval(schedule, 40); }
  function stopBgm() { clearInterval(timer); timer = null; }
  function duck(on) { if (!ctx) return; const v = SET.bgmOn ? SET.bgm * 0.55 * (on ? 0.3 : 1) : 0; bgmG.gain.setTargetAtTime(v, ctx.currentTime, 0.06); }
  return { ensure, sfx, startBgm, stopBgm, duck, apply, get bgmOn() { return !!timer; } };
})();

/* ================= 음성 지시 (Web Speech) ================= */
const Voice = (() => {
  const syn = window.speechSynthesis;
  let list = [], cur = null;
  function load() {
    if (!syn) return [];
    list = syn.getVoices().filter(v => /^ko/i.test(v.lang) || /korean|한국/i.test(v.name));
    return list;
  }
  function score(v) {
    const n = v.name; let s = 0;
    if (/natural/i.test(n)) s += 60; if (/premium/i.test(n)) s += 50; if (/enhanced|향상/i.test(n)) s += 35;
    if (/google/i.test(n)) s += 30; if (/online/i.test(n)) s += 15; if (/sunhi|yuna|유나|선희/i.test(n)) s += 10;
    return s;
  }
  function best() { if (!list.length) load(); return [...list].sort((a, b) => score(b) - score(a))[0] || null; }
  function pick() { if (!list.length) load(); return list.find(v => v.voiceURI === SET.voiceURI) || best(); }
  const est = text => text.replace(/[\s!~,.?]/g, '').length * 175 / SET.rate + 300;
  function speak(text, o = {}) {
    let done = false;
    const fin = () => { if (done) return; done = true; Snd.duck(false); o.onend && o.onend(); };
    if (!syn) { setTimeout(fin, est(text)); return; }
    try { syn.cancel(); } catch (e) {}
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR'; const v = pick(); if (v) u.voice = v;
    u.rate = clamp(o.rate || SET.rate, 0.5, 2); u.pitch = clamp(o.pitch || SET.pitch, 0.1, 2); u.volume = 1;
    u.onstart = () => Snd.duck(true);
    u.onend = fin; u.onerror = fin;
    cur = u; // 일부 브라우저에서 참조가 없으면 onend가 오지 않음
    setTimeout(fin, est(text) * 1.7 + 1500);
    syn.speak(u);
  }
  function cancel() { try { syn && syn.cancel(); } catch (e) {} Snd.duck(false); }
  function unlock() { if (!syn) return; try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'ko-KR'; syn.speak(u); } catch (e) {} }
  if (syn) { load(); syn.addEventListener ? syn.addEventListener('voiceschanged', () => { load(); renderVoiceSelect(); }) : (syn.onvoiceschanged = () => { load(); renderVoiceSelect(); }); }
  return { load, pick, best, speak, cancel, unlock, est, get list() { return list; }, get ok() { return !!syn; }, _cur: () => cur };
})();

/* ================= 포즈 인식 (MediaPipe Pose Landmarker) ================= */
const Pose = (() => {
  let lm = null, loading = null, lastTs = 0, info = '';
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = () => rej(new Error('script ' + src)); document.head.appendChild(s); });
  const exists = url => fetch(url, { method: 'HEAD', cache: 'no-store' }).then(r => r.ok, () => null);
  async function fetchModel(onP) {
    const urls = isHttp ? [MODEL.local, MODEL.remote] : [MODEL.remote];
    let err;
    for (const url of urls) {
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const total = +r.headers.get('content-length') || 5777746;
        if (!r.body || !r.body.getReader) return new Uint8Array(await r.arrayBuffer());
        const rd = r.body.getReader(); const parts = []; let got = 0;
        for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onP && onP(Math.min(1, got / total)); }
        if (got < 100000) throw new Error('model too small');
        const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
        info += (url === MODEL.local ? ' · 모델: 내장' : ' · 모델: 온라인');
        return out;
      } catch (e) { err = e; }
    }
    throw err || new Error('model');
  }
  async function init(onP) {
    if (lm) return lm;
    if (loading) return loading;
    loading = (async () => {
      onP && onP(0.02, '인식 엔진 불러오는 중');
      let base = MP.cdn;
      if (!window.Vision) {
        let ok = false;
        if (isHttp) { try { await loadScript(MP.local + '/vision_bundle.js'); ok = true; } catch (e) {} }
        if (!ok) await loadScript(MP.cdn + '/vision_bundle.js');
      }
      if (isHttp) { const ex = await exists(MP.local + '/vision_wasm_internal.wasm'); if (ex !== false) base = new URL(MP.local, location.href).href; }
      info = base === MP.cdn ? '엔진: 온라인' : '엔진: 내장';
      const V = window.Vision;
      const fileset = await V.FilesetResolver.forVisionTasks(base);
      onP && onP(0.08, '인식 모델 받는 중');
      const model = await fetchModel(p => onP && onP(0.08 + p * 0.82, '인식 모델 받는 중'));
      onP && onP(0.93, '인식 준비 중');
      const opts = d => ({ baseOptions: { modelAssetBuffer: model.slice(), delegate: d }, runningMode: 'VIDEO', numPoses: 2, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
      try { lm = await V.PoseLandmarker.createFromOptions(fileset, opts('GPU')); info += ' · GPU'; }
      catch (e) { lm = await V.PoseLandmarker.createFromOptions(fileset, opts('CPU')); info += ' · CPU'; }
      onP && onP(1, '준비 완료');
      return lm;
    })();
    try { return await loading; } catch (e) { loading = null; throw e; }
  }
  function detect(video, t) {
    if (!lm) return null;
    const ts = Math.max(lastTs + 1, Math.round(t)); lastTs = ts;
    return lm.detectForVideo(video, ts);
  }
  return { init, detect, get ready() { return !!lm; }, get info() { return info; } };
})();

/* ================= 카메라 ================= */
const Cam = {
  stream: null, video: $('#cam'), w: 1280, h: 720, mirror: true,
  async start() {
    this.stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { const e = new Error('nomedia'); e.name = window.isSecureContext === false ? 'Insecure' : 'NoMedia'; throw e; }
    const v = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    if (SET.camId) v.deviceId = { exact: SET.camId }; else v.facingMode = SET.facing;
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: v }); }
    catch (e) {
      if (e.name === 'OverconstrainedError' || (e.name === 'NotFoundError' && SET.camId)) { SET.camId = ''; s = await navigator.mediaDevices.getUserMedia({ audio: false, video: true }); }
      else throw e;
    }
    this.stream = s;
    const vd = this.video; vd.srcObject = s; vd.muted = true;
    try { await vd.play(); } catch (e) {}
    await new Promise(r => { if (vd.videoWidth) return r(); vd.onloadedmetadata = () => r(); setTimeout(r, 3000); });
    this.sync();
    const tr = s.getVideoTracks()[0];
    const fm = tr && tr.getSettings ? tr.getSettings().facingMode : '';
    this.mirror = SET.mirror === 'on' ? true : SET.mirror === 'off' ? false : (fm ? fm !== 'environment' : (SET.camId ? true : SET.facing !== 'environment'));
    listCameras();
  },
  sync() { const vd = this.video; if (vd.videoWidth) { this.w = vd.videoWidth; this.h = vd.videoHeight; } },
  stop() { if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; } this.video.srcObject = null; },
  get on() { return !!this.stream; }
};
async function listCameras() {
  const sel = $('#setCam'); if (!sel) return;
  let devs = [];
  try { devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch (e) {}
  sel.innerHTML = `<option value="">자동 (휴대폰 앞/뒤 설정 따름)</option>` + devs.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || '카메라 ' + (i + 1))}</option>`).join('');
  sel.value = devs.some(d => d.deviceId === SET.camId) ? SET.camId : '';
}

/* ================= 몸 추적 ================= */
const SIDES = { L: { sh: 11, el: 13, wr: 15 }, R: { sh: 12, el: 14, wr: 16 } };
const other = s => (s === 'L' ? 'R' : 'L');
function newTrack() {
  return { lm: null, seen: 0, S: 1, arm: { L: { r: null, h: null, up: null }, R: { r: null, h: null, up: null } }, cr: { L: { b: 0, w: 0 }, R: { b: 0, w: 0 } }, cseen: { L: 0, R: 0 }, calib: null, blueHand: 'R' };
}
const tracks = [newTrack(), newTrack()];
function armR(tr, side) {
  const L = tr.lm, ix = SIDES[side], sh = L[ix.sh], el = L[ix.el], wr = L[ix.wr];
  if (wr.v > 0.25) return (sh.y - wr.y) / tr.S;
  if (el.v > 0.25) return 2 * (sh.y - el.y) / tr.S;
  return null;
}
function updateTrack(tr, pose, t) {
  if (!pose) {
    if (t - tr.seen > 450) { tr.lm = null; for (const s of ['L', 'R']) Object.assign(tr.arm[s], { r: null, h: null, up: null }); }
    return;
  }
  const pts = pose.map(p => ({ x: p.x * Cam.w, y: p.y * Cam.h, v: p.visibility == null ? 1 : p.visibility }));
  if (tr.lm && t - tr.seen < 300) {
    const a = 0.6;
    for (let i = 0; i < pts.length; i++) { const o = tr.lm[i]; o.x += a * (pts[i].x - o.x); o.y += a * (pts[i].y - o.y); o.v = pts[i].v; }
  } else tr.lm = pts;
  tr.seen = t;
  const L = tr.lm;
  tr.S = Math.max(8, dist(L[11], L[12]));
  const th = SENS[SET.sens] || SENS.normal;
  for (const side of ['L', 'R']) {
    const a = tr.arm[side], c = (tr.calib || DEF_CAL)[side];
    const r = armR(tr, side); a.r = r;
    if (r == null) { a.h = null; a.up = null; continue; }
    a.h = (r - c.down) / (c.up - c.down);
    if (a.up == null) a.up = a.h > 0.5 ? 1 : 0;
    else if (a.up === 0 && a.h > th.up) a.up = 1;
    else if (a.up === 1 && a.h < th.down) a.up = 0;
  }
}
// 사람이 둘 이상 잡히면 화면 왼쪽 사람이 1P, 오른쪽 사람이 2P
function assignPoses(poses, n) {
  const items = (poses || []).map(l => {
    const cx = (l[11].x + l[12].x) / 2, dx = Cam.mirror ? 1 - cx : cx;
    const sw = Math.hypot((l[11].x - l[12].x) * Cam.w, (l[11].y - l[12].y) * Cam.h);
    return { l, dx, sw };
  });
  if (n === 1) { items.sort((a, b) => (b.sw - Math.abs(b.dx - 0.5) * 200) - (a.sw - Math.abs(a.dx - 0.5) * 200)); return [items[0] ? items[0].l : null, null]; }
  const out = [null, null];
  if (items.length >= 2) { items.sort((a, b) => a.dx - b.dx); out[0] = items[0].l; out[1] = items[items.length - 1].l; }
  else if (items.length === 1) out[items[0].dx < 0.5 ? 0 : 1] = items[0].l;
  return out;
}
// 깃발 색 확인: 손목 바깥쪽 영역의 파랑/흰색 비율
const colCan = document.createElement('canvas'); colCan.width = 192; colCan.height = 108;
const colCtx = colCan.getContext('2d', { willReadFrequently: true });
function classify(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, v = mx / 255, s = mx ? d / mx : 0;
  if (s < 0.2 && v > 0.72) return 2;
  if (s > 0.33 && v > 0.18 && d > 0) {
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
    if (h >= 192 && h <= 258) return 1;
  }
  return 0;
}
function sampleColors(n, t) {
  const W = colCan.width, H = Math.max(40, Math.round(W * Cam.h / Cam.w));
  if (colCan.height !== H) colCan.height = H;
  colCtx.drawImage(Cam.video, 0, 0, W, H);
  let img; try { img = colCtx.getImageData(0, 0, W, H).data; } catch (e) { return; }
  const sx = W / Cam.w, sy = H / Cam.h;
  for (let k = 0; k < n; k++) {
    const tr = tracks[k]; if (!tr.lm) continue;
    for (const side of ['L', 'R']) {
      const ix = SIDES[side], el = tr.lm[ix.el], wr = tr.lm[ix.wr];
      if (wr.v < 0.2) { tr.cr[side].b = tr.cr[side].w = 0; continue; }
      let dx = wr.x - el.x, dy = wr.y - el.y; const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      const cx = (wr.x + dx * 0.5 * tr.S) * sx, cy = (wr.y + dy * 0.5 * tr.S) * sy, hs = Math.max(3, 0.55 * tr.S * sx);
      const x0 = clamp(Math.round(cx - hs), 0, W - 1), x1 = clamp(Math.round(cx + hs), 0, W - 1);
      const y0 = clamp(Math.round(cy - hs), 0, H - 1), y1 = clamp(Math.round(cy + hs), 0, H - 1);
      let nb = 0, nw = 0, tot = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = (y * W + x) * 4, c = classify(img[i], img[i + 1], img[i + 2]);
        tot++; if (c === 1) nb++; else if (c === 2) nw++;
      }
      const cr = tr.cr[side]; cr.b = tot ? nb / tot : 0; cr.w = tot ? nw / tot : 0;
      const want = side === tr.blueHand ? cr.b > 0.06 : cr.w > 0.1;
      if (want) tr.cseen[side] = t;
    }
  }
}
// 플레이어 k의 현재 깃발 상태 {b,w}: 1=올림, 0=내림, 'x'=팔은 올렸지만 깃발이 안 보임, null=몸이 안 보임
function effState(k) {
  if (G.mode === 'touch') return { ...G.manual[k] };
  const tr = tracks[k];
  if (!tr.lm) return { b: null, w: null };
  const out = {};
  for (const f of ['b', 'w']) {
    const side = f === 'b' ? tr.blueHand : other(tr.blueHand), up = tr.arm[side].up;
    if (up == null) { out[f] = null; continue; }
    out[f] = (up === 1 && G.flagMode === 'color' && now() - tr.cseen[side] > 700) ? 'x' : up;
  }
  return out;
}

/* ================= 무대 그리기 ================= */
const stage = $('#stage'), sctx = stage.getContext('2d');
let SW = innerWidth, SH = innerHeight, DPR = 1;
function resizeStage() { DPR = Math.min(2, devicePixelRatio || 1); SW = innerWidth; SH = innerHeight; stage.width = Math.round(SW * DPR); stage.height = Math.round(SH * DPR); }
function vrect() { const vw = Cam.w || 16, vh = Cam.h || 9, s = Math.min(SW / vw, SH / vh), w = vw * s, h = vh * s; return { x: (SW - w) / 2, y: (SH - h) / 2, w, h }; }
function toScr(p, R) { const nx = p.x / Cam.w, ny = p.y / Cam.h; return { x: R.x + (Cam.mirror ? 1 - nx : nx) * R.w, y: R.y + ny * R.h }; }
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
function line(c, a, b) { c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function pill(c, text, x, y, size, fg, bg, img) {
  c.font = `${size}px Jua, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  const tw = c.measureText(text).width, ih = img ? size * 1.5 : 0, pad = size * 0.55, w = tw + pad * 2 + (img ? ih + 4 : 0), h = size * 1.7;
  c.fillStyle = bg; roundRect(c, x - w / 2, y - h / 2, w, h, h / 2); c.fill();
  if (img && img.complete) c.drawImage(img, x - w / 2 + pad * 0.5, y - ih / 2, ih, ih);
  c.fillStyle = fg; c.textAlign = 'left'; c.textBaseline = 'middle';
  c.fillText(text, x - w / 2 + pad + (img ? ih + 4 - pad * 0.3 : 0), y + size * 0.05);
}
function drawFlag(c, a, b, color, lw, outward) {
  c.lineCap = 'round';
  c.strokeStyle = '#8a5a2e'; c.lineWidth = lw * 0.9; line(c, a, b);
  const ux = b.x - a.x, uy = b.y - a.y, ul = Math.hypot(ux, uy) || 1;
  let nx = -uy / ul, ny = ux / ul; if (nx * outward < 0) { nx = -nx; ny = -ny; }
  const cl = ul * 0.6, cw = ul * 0.55, bx = b.x - ux / ul * cl, by = b.y - uy / ul * cl;
  c.beginPath(); c.moveTo(b.x, b.y);
  c.quadraticCurveTo(b.x + nx * cw * 0.5 + ux / ul * 6, b.y + ny * cw * 0.5 + uy / ul * 6, b.x + nx * cw, b.y + ny * cw);
  c.lineTo(bx + nx * cw * 0.95, by + ny * cw * 0.95); c.lineTo(bx, by); c.closePath();
  c.fillStyle = color === 'b' ? '#2a6af0' : '#ffffff'; c.fill();
  c.strokeStyle = color === 'b' ? '#1946b5' : '#8fa1bd'; c.lineWidth = Math.max(2, lw * 0.4); c.stroke();
}
function drawPlayer(c, k, R, t) {
  const tr = tracks[k], gp = G.players[k];
  const fs = Math.round(clamp(R.h * 0.04, 14, 28));
  if (!tr.lm) {
    const cx = G.n === 2 ? R.x + R.w * (k ? 0.75 : 0.25) : R.x + R.w / 2;
    pill(c, `${gp ? gp.p.name : (k + 1) + 'P'} 자리예요`, cx, R.y + R.h * 0.55, fs, '#fff', PCOL[k] + 'dd', gp ? avatarImg(gp.p.avatar) : null);
    return;
  }
  const L = tr.lm, P = i => toScr(L[i], R), lw = clamp(R.h * 0.012, 3, 9), S = tr.S * R.w / Cam.w;
  c.save();
  if (G.n === 2) { c.beginPath(); c.rect(k ? R.x + R.w / 2 : R.x, R.y, R.w / 2, R.h); c.clip(); } // 둘이 할 때는 자기 쪽 화면에만 그림
  c.lineCap = 'round'; c.lineJoin = 'round';
  if (SET.skeleton) {
    for (const [a, b] of BONES) { if (L[a].v < 0.3 || L[b].v < 0.3) continue; c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = lw + 4; line(c, P(a), P(b)); c.strokeStyle = PCOL[k]; c.lineWidth = lw; line(c, P(a), P(b)); }
  }
  // 기준선 (신체 계측 결과로 만든 올림선·내림선)
  const cal = tr.calib || DEF_CAL, th = SENS[SET.sens] || SENS.normal;
  for (const side of ['L', 'R']) {
    const ix = SIDES[side], sh = L[ix.sh], os = L[SIDES[other(side)].sh], out = Math.sign(sh.x - os.x) || 1, cs = cal[side];
    const isB = side === tr.blueHand, up = tr.arm[side].up === 1;
    const yU = sh.y - (cs.down + th.up * (cs.up - cs.down)) * tr.S, yD = sh.y - (cs.down + th.down * (cs.up - cs.down)) * tr.S;
    const x0 = sh.x - out * 0.1 * tr.S, x1 = sh.x + out * 1.2 * tr.S;
    const colr = isB ? '#2a6af0' : '#ffffff';
    for (const [yy, dash, on] of [[yU, [], up], [yD, [10, 8], !up]]) {
      const a = toScr({ x: x0, y: yy }, R), b = toScr({ x: x1, y: yy }, R);
      c.setLineDash(dash); c.strokeStyle = 'rgba(34,48,77,.55)'; c.lineWidth = (on ? 7 : 5); line(c, a, b);
      c.strokeStyle = colr; c.lineWidth = on ? 4.5 : 2.5; line(c, a, b);
    }
    c.setLineDash([]);
    const lab = toScr({ x: sh.x + out * 0.75 * tr.S, y: yU }, R);
    c.font = `${Math.round(fs * 0.62)}px Jua, sans-serif`; c.textBaseline = 'bottom'; c.textAlign = 'center';
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.85)'; c.strokeText(isB ? '청기 올림선' : '백기 올림선', lab.x, lab.y - 5);
    c.fillStyle = isB ? '#1946b5' : '#22304d'; c.fillText(isB ? '청기 올림선' : '백기 올림선', lab.x, lab.y - 5);
  }
  // 손의 깃발 (팔 동작 모드: 가상 깃발 / 색 확인 모드: 인식 표시)
  const cxs = (P(11).x + P(12).x) / 2;
  for (const side of ['L', 'R']) {
    const ix = SIDES[side], el = L[ix.el], wr = L[ix.wr];
    if (wr.v < 0.25) continue;
    const color = side === tr.blueHand ? 'b' : 'w';
    const a = P(ix.wr);
    if (G.flagMode === 'color') {
      const ok = t - tr.cseen[side] < 700;
      c.beginPath(); c.arc(a.x, a.y, S * 0.32, 0, Math.PI * 2);
      c.strokeStyle = ok ? '#17b866' : 'rgba(255,255,255,.85)'; c.lineWidth = ok ? 5 : 3; c.setLineDash(ok ? [] : [6, 6]); c.stroke(); c.setLineDash([]);
      if (ok) { c.fillStyle = '#17b866'; c.beginPath(); c.arc(a.x + S * 0.3, a.y - S * 0.3, S * 0.12 + 4, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); const q = S * 0.07 + 2; c.moveTo(a.x + S * 0.3 - q, a.y - S * 0.3); c.lineTo(a.x + S * 0.3 - q * 0.2, a.y - S * 0.3 + q * 0.8); c.lineTo(a.x + S * 0.3 + q, a.y - S * 0.3 - q * 0.7); c.stroke(); }
    } else if (SET.skeleton) {
      let dx = wr.x - el.x, dy = wr.y - el.y; const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      const tip = toScr({ x: wr.x + dx * 0.85 * tr.S, y: wr.y + dy * 0.85 * tr.S }, R);
      drawFlag(c, a, tip, color, lw, a.x - cxs);
    }
  }
  c.restore();
  // 이름표
  if (L[0].v > 0.3) {
    const hp = toScr({ x: L[0].x, y: L[0].y - 0.95 * tr.S }, R);
    pill(c, gp ? gp.p.name : (k + 1) + 'P', hp.x, Math.max(R.y + fs, hp.y), fs, '#fff', PCOL[k], gp ? avatarImg(gp.p.avatar) : null);
  }
}
let puppetBox = { t: 0, top: 150, bottom: 450 };
function drawPuppets(c, t) {
  if (t - puppetBox.t > 400) { // 지시 말풍선 아래 ~ 버튼/점수판 위 공간에 맞춤
    puppetBox.t = t;
    const cw = $('.cmd-wrap').getBoundingClientRect(), pads = $('#pads').getBoundingClientRect(), hb = $('.hud-bot').getBoundingClientRect();
    puppetBox.top = (cw.bottom || 140) + 6;
    const side = innerHeight <= 500;
    puppetBox.bottom = (side || !pads.height ? hb.top + 20 : pads.top) - 4;
  }
  const avail = Math.max(120, puppetBox.bottom - puppetBox.top);
  const s = clamp(Math.min(avail / 420, SW / (G.n === 2 ? 2 : 1) / 330), 0.28, 1.2);
  G.players.forEach((gp, k) => {
    const st = G.manual[k], cx = G.n === 2 ? SW * (k ? 0.7 : 0.3) : SW / 2, by = puppetBox.top + 205 * s, bob = Math.sin(t / 260 + k) * 3 * s;
    c.fillStyle = 'rgba(34,48,77,.12)'; c.beginPath(); c.ellipse(cx, by + 150 * s, 90 * s, 16 * s, 0, 0, 7); c.fill();
    c.fillStyle = PCOL[k]; roundRect(c, cx - 52 * s, by - 10 * s + bob, 104 * s, 150 * s, 40 * s); c.fill();
    const shY = by + 10 * s + bob;
    for (const [f, dir] of [['b', -1], ['w', 1]]) {
      const up = st[f] === 1, sx = cx + dir * 46 * s, hx = cx + dir * 92 * s, hy = up ? shY - 100 * s : shY + 96 * s;
      c.strokeStyle = PCOL_D[k]; c.lineCap = 'round'; c.lineWidth = 20 * s; line(c, { x: sx, y: shY }, { x: hx, y: hy });
      c.fillStyle = '#ffe0c2'; c.beginPath(); c.arc(hx, hy, 13 * s, 0, 7); c.fill();
      drawFlag(c, { x: hx, y: hy }, { x: hx + dir * 8 * s, y: hy + (up ? -110 : 110) * s }, f, 8 * s, dir);
    }
    const img = avatarImg(gp.p.avatar); if (img.complete) c.drawImage(img, cx - 70 * s, by - 150 * s + bob, 140 * s, 140 * s);
  });
}
function drawStage(t) {
  const c = sctx; c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = c.createLinearGradient(0, 0, 0, SH); g.addColorStop(0, '#7fd0ff'); g.addColorStop(1, '#d9f3ff');
  c.fillStyle = g; c.fillRect(0, 0, SW, SH);
  if (Cam.on && Cam.video.readyState >= 2) {
    const R = vrect();
    c.save();
    if (Cam.mirror) { c.translate(R.x + R.w, R.y); c.scale(-1, 1); c.drawImage(Cam.video, 0, 0, R.w, R.h); }
    else c.drawImage(Cam.video, R.x, R.y, R.w, R.h);
    c.restore();
    const vg = c.createLinearGradient(0, R.y, 0, R.y + R.h * 0.3); vg.addColorStop(0, 'rgba(20,40,80,.3)'); vg.addColorStop(1, 'rgba(20,40,80,0)');
    c.fillStyle = vg; c.fillRect(R.x, R.y, R.w, R.h * 0.3);
    if (G.n === 2) { c.setLineDash([14, 12]); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 3; line(c, { x: R.x + R.w / 2, y: R.y }, { x: R.x + R.w / 2, y: R.y + R.h }); c.setLineDash([]); }
    for (let k = 0; k < G.n; k++) drawPlayer(c, k, R, t);
  } else if (G.mode === 'touch' && G.players.length) drawPuppets(c, t);
}

/* ================= 반짝이 효과 ================= */
const FX = { parts: [], run: false, cv: $('#fx') };
FX.ctx = FX.cv.getContext('2d');
function burst(x, y, colors, n = 18) {
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7; FX.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, g: 0.28, life: 1, dec: 0.016 + Math.random() * 0.012, sz: 6 + Math.random() * 8, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, col: colors[i % colors.length], kind: 'star' }); }
  runFx();
}
function confetti() {
  const cols = ['#ff5d8f', '#ffd23f', '#2a6af0', '#ffffff', '#17b866', '#ff9f1c', '#9b6bff'];
  for (let i = 0; i < 170; i++) FX.parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.6, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, g: 0.05, life: 1, dec: 0.0035 + Math.random() * 0.003, sz: 7 + Math.random() * 7, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.25, col: cols[i % cols.length], kind: 'rect' });
  runFx();
}
function star(c, r) { c.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r, a = i * Math.PI / 5 - Math.PI / 2; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); }
function runFx() {
  if (FX.run) return; FX.run = true;
  const step = () => {
    const d = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight, c = FX.ctx;
    if (FX.cv.width !== Math.round(W * d)) { FX.cv.width = Math.round(W * d); FX.cv.height = Math.round(H * d); }
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H);
    FX.parts = FX.parts.filter(p => p.life > 0 && p.y < H + 40);
    for (const p of FX.parts) {
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.dec;
      c.save(); c.globalAlpha = clamp(p.life * 1.4, 0, 1); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.col;
      if (p.kind === 'star') { star(c, p.sz); c.fill(); c.strokeStyle = 'rgba(0,0,0,.12)'; c.lineWidth = 1; c.stroke(); }
      else { c.fillRect(-p.sz / 2, -p.sz / 4, p.sz, p.sz / 2); }
      c.restore();
    }
    if (FX.parts.length) requestAnimationFrame(step); else { c.clearRect(0, 0, W, H); FX.run = false; }
  };
  requestAnimationFrame(step);
}

/* ================= 메인 루프 ================= */
let raf = 0, lastVT = -1, frameN = 0, lastT = 0, fakePoses = null, lastUi = 0;
function loop() {
  raf = requestAnimationFrame(loop);
  const t = now(), dt = Math.min(100, t - (lastT || t)); lastT = t;
  if (Cam.on && Pose.ready) {
    const vd = Cam.video;
    if (vd.readyState >= 2 && (vd.currentTime !== lastVT || fakePoses)) {
      lastVT = vd.currentTime; Cam.sync();
      let poses = [];
      if (fakePoses) poses = fakePoses;
      else { try { const r = Pose.detect(vd, t); poses = r && r.landmarks ? r.landmarks : []; } catch (e) { if (DEBUG) console.warn(e); } }
      const as = assignPoses(poses, G.n);
      for (let k = 0; k < 2; k++) updateTrack(tracks[k], k < G.n ? as[k] : null, t);
      const needColor = G.flagMode === 'color' || (screenNow === 'calib' && CAL.phase === 'up');
      if (needColor && frameN % 2 === 0 && !fakePoses) sampleColors(G.n, t);
      frameN++;
    }
  }
  if (screenNow === 'calib') calibTick(t, dt);
  if (screenNow === 'game') gameTick(t);
  drawStage(t);
  if (t - lastUi > 90) { lastUi = t; if (screenNow === 'game') updateFlagStates(); if (screenNow === 'calib') renderCalibCards(); }
}
function startLoop() { if (!raf) { lastT = 0; raf = requestAnimationFrame(loop); } }
function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

/* ================= 신체 계측 ================= */
const CAL = { phase: 'find', per: [] };
const CAL_TXT = {
  find: ['화면 안에 서 주세요', '머리부터 손끝, 가능하면 발까지 보이게 뒤로 물러나 주세요'],
  down: ['차렷! 두 팔을 쭉 내려요', '깃발을 든 채로 가만히 있어요'],
  up: ['만세! 두 팔을 번쩍 올려요', '깃발이 카메라에 잘 보이게 쭉 펴 주세요'],
  done: ['계측 완료!', '몸에 맞춘 기준선이 화면에 보여요. 올림선 위로 올리면 ‘올림’이에요']
};
function calibStart() {
  CAL.phase = 'find';
  CAL.per = G.players.map(() => ({ hold: 0, done: {}, smp: { L: [], R: [] }, arm: [], hgt: [], col: { L: { b: 0, w: 0, n: 0 }, R: { b: 0, w: 0, n: 0 } }, down: null, up: null, res: null }));
  G.players.forEach((gp, k) => { tracks[k].blueHand = gp.p.blueHand || 'R'; });
  setInstr('find');
  $('#calibGo').disabled = true;
  $('#calibLast').hidden = !G.players.every(gp => gp.p.calib);
  renderCalibCards(true);
  Voice.speak(G.n === 2 ? '신체 계측을 시작할게요. 두 사람 모두 화면 안에 서 주세요.' : '신체 계측을 시작할게요. 화면 안에 서 주세요.');
}
function setInstr(ph) {
  let sub = CAL_TXT[ph][1];
  if (ph === 'find' && G.n === 2) sub = '1P는 왼쪽, 2P는 오른쪽에 서요. ' + (SW < SH ? '휴대폰을 가로로 두면 더 잘 보여요' : '머리부터 손끝까지 보이게 해 주세요');
  if (ph === 'up' && G.flagMode !== 'color') sub = '손끝까지 화면 안에 들어오게 해 주세요';
  $('#calibInstr').innerHTML = `${esc(CAL_TXT[ph][0])}<small>${esc(sub)}</small>`;
}
function calibTick(t, dt) {
  const ph = CAL.phase; if (ph === 'done') return;
  G.players.forEach((gp, k) => {
    const c = CAL.per[k], tr = tracks[k];
    if (c.done[ph]) return;
    let cond = false;
    const L = tr.lm;
    if (L) {
      const vis = L[11].v > 0.5 && L[12].v > 0.5;
      const rL = armR(tr, 'L'), rR = armR(tr, 'R');
      if (ph === 'find') cond = vis && (L[15].v > 0.3 || L[13].v > 0.3) && (L[16].v > 0.3 || L[14].v > 0.3);
      else if (ph === 'down') cond = vis && rL != null && rR != null && rL < -0.55 && rR < -0.55;
      else if (ph === 'up') cond = vis && rL != null && rR != null && rL > 0.45 && rR > 0.45;
      if (cond && ph !== 'find') {
        c.smp.L.push(rL); c.smp.R.push(rR);
        if (ph === 'down') {
          const al = s => { const ix = SIDES[s]; return dist(L[ix.sh], L[ix.el]) + dist(L[ix.el], L[ix.wr]); };
          c.arm.push((al('L') + al('R')) / 2 / tr.S);
          if (L[27].v > 0.5 && L[28].v > 0.5 && L[0].v > 0.5) c.hgt.push(((L[27].y + L[28].y) / 2 - L[0].y) / 0.88 / tr.S);
        }
        if (ph === 'up') for (const s of ['L', 'R']) { c.col[s].b += tr.cr[s].b; c.col[s].w += tr.cr[s].w; c.col[s].n++; }
      }
    }
    if (cond) c.hold += dt;
    else { c.hold = Math.max(0, c.hold - dt * 2); if (!c.hold) { c.smp.L.length = 0; c.smp.R.length = 0; } }
    const need = ph === 'find' ? 700 : 1300;
    if (c.hold >= need) {
      c.done[ph] = true; c.hold = 0;
      if (ph === 'down') c.down = { L: median(c.smp.L), R: median(c.smp.R) };
      if (ph === 'up') { c.up = { L: median(c.smp.L), R: median(c.smp.R) }; finalizeCalib(k); }
      c.smp.L = []; c.smp.R = [];
      Snd.sfx.step();
    }
  });
  if (G.players.every((gp, k) => CAL.per[k].done[ph])) {
    const nx = { find: 'down', down: 'up', up: 'done' }[ph];
    CAL.phase = nx; setInstr(nx); renderCalibCards(true);
    if (nx === 'down') Voice.speak('좋아요! 차렷! 두 팔을 쭉 내려 주세요.');
    if (nx === 'up') Voice.speak(G.flagMode === 'color' ? '이번엔 만세! 깃발이 잘 보이게 번쩍 들어 주세요.' : '이번엔 만세! 두 팔을 머리 위로 쭉 올려 주세요.');
    if (nx === 'done') { $('#calibGo').disabled = false; Snd.sfx.ok(); Voice.speak('계측 완료! 게임 시작을 눌러 주세요.'); }
  }
}
function finalizeCalib(k) {
  const c = CAL.per[k], gp = G.players[k], tr = tracks[k], p = gp.p;
  const cal = {};
  for (const s of ['L', 'R']) { const d = c.down[s], u = Math.max(c.up[s], d + 1.2); cal[s] = { down: +d.toFixed(3), up: +u.toFixed(3) }; }
  const armRatio = median(c.arm) || null, hRatio = median(c.hgt) || null;
  const armCm = p.heightCm && armRatio && hRatio ? Math.round(p.heightCm * armRatio / hRatio) : null;
  let blue = null, whiteOk = null;
  if (G.flagMode === 'color') {
    const b = s => c.col[s].n ? c.col[s].b / c.col[s].n : 0, w = s => c.col[s].n ? c.col[s].w / c.col[s].n : 0;
    const bl = b('L'), br = b('R');
    if (Math.max(bl, br) > 0.04 && Math.max(bl, br) > Math.min(bl, br) * 1.5) { blue = bl > br ? 'L' : 'R'; p.blueHand = blue; tr.blueHand = blue; }
    whiteOk = w(other(tr.blueHand)) > 0.06;
  }
  p.calib = { L: cal.L, R: cal.R, armRatio: armRatio && +armRatio.toFixed(2), armCm, at: Date.now() };
  tr.calib = p.calib;
  c.res = { armRatio, armCm, reach: ((cal.L.up - cal.L.down) + (cal.R.up - cal.R.down)) / 2, blue, whiteOk };
  saveDB();
}
function renderCalibCards(force) {
  if (screenNow !== 'calib' && !force) return;
  const ph = CAL.phase;
  const steps = [['find', '보이기'], ['down', '차렷'], ['up', '만세']];
  $('#calibCards').innerHTML = G.players.map((gp, k) => {
    const c = CAL.per[k]; if (!c) return '';
    const cur = steps.find(s => !c.done[s[0]]);
    const need = ph === 'find' ? 700 : 1300;
    const pct = cur && cur[0] === ph ? clamp(c.hold / need * 100, 0, 100) : (cur ? 0 : 100);
    let res = '';
    if (c.res) {
      const r = c.res, hand = tracks[k].blueHand === 'R' ? '오른손' : '왼손';
      res = `<div class="cres">팔 길이: 어깨너비의 <b>${r.armRatio ? r.armRatio.toFixed(1) : '–'}배</b>${r.armCm ? ` (약 <b>${r.armCm}cm</b>)` : ''}<br>올림선·내림선을 몸에 맞췄어요`;
      if (G.flagMode === 'color') res += `<br>${r.blue ? `청기 → <b>${hand}</b> 확인!` : `청기 색을 못 찾았어요 (청기 ${hand}으로 할게요)`}${r.whiteOk === false ? ' · 백기가 잘 안 보여요' : ''}`;
      res += '</div>';
    } else if (!tracks[k].lm) res = `<div class="cres">아직 ${G.n === 2 ? (k ? '오른쪽' : '왼쪽') + '에 ' : ''}안 보여요</div>`;
    return `<div class="ccard" data-k="${k}"><div class="who">${avatarSVG(gp.p.avatar)}${esc(gp.p.name)}</div>
      <div class="steps">${steps.map(s => `<span class="${c.done[s[0]] ? 'done' : (cur && cur[0] === s[0] ? 'now' : '')}">${s[1]}</span>`).join('')}</div>
      <div class="cbar"><i style="width:${pct}%"></i></div>${res}</div>`;
  }).join('');
}

/* ================= 지시 만들기 ================= */
const TK = { b: ['b', '청기'], w: ['w', '백기'], both: ['', '둘 다'] };
const VB = { up: ['up', '올려'], dn: ['dn', '내려'], upA: ['up', '올리고'], dnA: ['dn', '내리고'], noUp: ['noup', '올리지 마'], noDn: ['nodn', '내리지 마'], noUpA: ['noup', '올리지 말고'], noDnA: ['nodn', '내리지 말고'] };
function genCommand(st, diff, last, rnd = Math.random) {
  const C = [];
  const add = (parts, target, kind, w) => C.push({ parts, target, kind, w });
  for (const f of ['b', 'w']) {
    const o = f === 'b' ? 'w' : 'b', up = st[f] === 1, oup = st[o] === 1;
    add([TK[f], up ? VB.dn : VB.up], { ...st, [f]: up ? 0 : 1 }, 'move', 10);
    if (diff !== 'easy') {
      add([TK[f], up ? VB.noDn : VB.noUp], { ...st }, 'hold', diff === 'hard' ? 5 : 4);
      add([TK[o], oup ? VB.noDnA : VB.noUpA, TK[f], up ? VB.dn : VB.up], { ...st, [f]: up ? 0 : 1 }, 'move', diff === 'hard' ? 7 : 4);
    }
  }
  if (st.b === st.w) add([TK.both, st.b ? VB.dn : VB.up], { b: 1 - st.b, w: 1 - st.w }, 'move', diff === 'easy' ? 6 : 5);
  else if (diff !== 'easy') add([TK.b, st.b ? VB.dnA : VB.upA, TK.w, st.w ? VB.dn : VB.up], { b: 1 - st.b, w: 1 - st.w }, 'move', 5);
  if (diff === 'hard') add([TK.b, st.b ? VB.noDnA : VB.noUpA, TK.w, st.w ? VB.noDn : VB.noUp], { ...st }, 'hold', 3);
  const key = c => c.parts.map(p => p[1]).join(' ');
  let pool = C.filter(c => !last || key(c) !== key(last));
  if (last && last.kind === 'hold') pool = pool.filter(c => c.kind === 'move');
  if (!pool.length) pool = C;
  let r = rnd() * pool.reduce((a, c) => a + c.w, 0), pickd = pool[0];
  for (const c of pool) { r -= c.w; if (r <= 0) { pickd = c; break; } }
  pickd.say = key(pickd) + '!';
  return pickd;
}
function cmdHTML(cmd) {
  return cmd.parts.map(([k, t]) => {
    if (k === 'noup' || k === 'nodn') { const m = t.match(/^(\S+)\s(마|말고)$/); return `<span class="${k === 'noup' ? 'w-up' : 'w-dn'}">${m[1]}</span> <span class="w-no">${m[2]}</span>`; }
    return `<span class="w-${k || 'x'}">${t}</span>`;
  }).join(' ') + '!';
}
const stateTxt = s => `청기${s.b ? '↑' : '↓'} 백기${s.w ? '↑' : '↓'}`;

/* ================= 게임 ================= */
const G = { on: false, n: 1, N: 20, diff: 'normal', i: 0, st: { b: 0, w: 0 }, R: null, players: [], last: null, paused: false, timers: new Set(), feverAt: 99, feverShown: false, leader: -1, manual: [{ b: 0, w: 0 }, { b: 0, w: 0 }], mode: 'camera', flagMode: 'arm' };
function later(fn, ms) { const id = setTimeout(() => { G.timers.delete(id); fn(); }, ms); G.timers.add(id); return id; }
function clearLater() { G.timers.forEach(clearTimeout); G.timers.clear(); }
function windowSec(i) { const d = DIFF[G.diff], p = G.N > 1 ? i / (G.N - 1) : 0; return d.w0 - (d.w0 - d.wMin) * p; }

function startGame() {
  show('game');
  Object.assign(G, { on: true, paused: false, i: 0, st: { b: 0, w: 0 }, last: null, R: null, feverShown: false, leader: -1, manual: [{ b: 0, w: 0 }, { b: 0, w: 0 }] });
  G.N = +SET.rounds || 20; G.diff = SET.diff; G.flagMode = SET.flagMode;
  G.feverAt = G.N - Math.max(3, Math.round(G.N * 0.2));
  G.players.forEach(gp => Object.assign(gp, { score: 0, combo: 0, maxCombo: 0, correct: 0, total: 0, rts: [], flinch: 0 }));
  document.body.classList.toggle('one', G.n === 1);
  document.body.classList.toggle('touch', G.mode === 'touch');
  $('#feverTag').classList.remove('on');
  renderPads(); renderCards(); setRound(); timerBar(0);
  clearStamps(); layoutPads();
  wakeLock(true);
  Snd.ensure(); Snd.startBgm();
  intro();
}
function intro() {
  $('#cmdText').innerHTML = `두 깃발 모두 <span class="w-dn">내리고</span> 준비!`;
  $('#cmd').classList.remove('pop'); void $('#cmd').offsetWidth; $('#cmd').classList.add('pop');
  Voice.speak(G.N === 10 ? '청기 백기 게임! 두 깃발 내리고, 준비!' : '청기 백기 게임 시작합니다! 두 깃발 모두 내리고, 준비!');
  countdown(2300, nextRound);
}
function countdown(delay, then) {
  let c = 3;
  const tick = () => {
    if (!G.on || G.paused) return;
    if (c > 0) { showCount(c); Snd.sfx.tick(); c--; later(tick, 750); }
    else { showCount('시작!'); Snd.sfx.whistle(); later(() => { hideCount(); then(); }, 800); }
  };
  later(tick, delay);
}
function showCount(v) { const el = $('#count'); el.textContent = v; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
function hideCount() { $('#count').classList.remove('show'); }
function nextRound() {
  if (!G.on || G.paused) return;
  if (G.i >= G.N) return finish();
  const i = G.i;
  if (i === G.feverAt && !G.feverShown) {
    G.feverShown = true; $('#feverTag').classList.add('on');
    banner('피버 타임!<br>점수 2배', 'fever'); Snd.sfx.fever(); Voice.speak('피버 타임! 점수 두 배!');
    return later(nextRound, 2000);
  }
  clearStamps();
  const cmd = genCommand(G.st, G.diff, G.last); G.last = cmd;
  const W = windowSec(i);
  const R = G.R = { i, cmd, prev: { ...G.st }, target: cmd.target, t0: now(), speechEnd: null, deadline: null, W, fever: i >= G.feverAt, ended: false,
    ps: G.players.map(() => ({ stable: null, matched: null, dev: { b: null, w: null }, okSeen: { b: false, w: false }, flinch: false, pre: null })) };
  setRound();
  $('#cmdText').innerHTML = cmdHTML(cmd);
  const cm = $('#cmd'); cm.classList.remove('pop'); void cm.offsetWidth; cm.classList.add('pop');
  Snd.sfx.cue(); timerBar(1);
  const say = (i === G.N - 1 ? '마지막! ' : '') + cmd.say;
  const endSpeech = () => { if (G.R === R && !R.speechEnd) { R.speechEnd = now(); R.deadline = R.speechEnd + W * 1000; } };
  later(() => Voice.speak(say, { rate: SET.rate * (G.diff === 'hard' ? 1.08 : 1), onend: endSpeech }), 90);
}
function gameTick(t) {
  const R = G.R; if (!G.on || G.paused || !R || R.ended) return;
  G.players.forEach((gp, k) => {
    const st = effState(k), ps = R.ps[k];
    const match = st.b === R.target.b && st.w === R.target.w;
    if (ps.pre == null) ps.pre = match; // 지시가 나오기 전부터 이미 맞는 자세였는지 (속도 점수 없음)
    if (match) { if (ps.stable == null) ps.stable = t; if (ps.matched == null && t - ps.stable >= 120) ps.matched = ps.stable; }
    else { ps.stable = null; ps.matched = null; }
    for (const f of ['b', 'w']) {
      if (R.target[f] !== R.prev[f]) continue; // 움직이면 안 되는 깃발만 ‘움찔’ 검사
      const v = st[f];
      if (v === R.target[f]) { ps.okSeen[f] = true; ps.dev[f] = null; continue; }
      // 앞 문제에서 틀린 자세를 바로잡는 중이면 움찔로 치지 않음 — 한 번 맞춘 뒤 흔들릴 때만
      const devi = ps.okSeen[f] && v != null && (R.target[f] === 0 ? v !== 0 : v === 0);
      if (devi) { if (ps.dev[f] == null) ps.dev[f] = t; else if (t - ps.dev[f] > FLINCH_MS) ps.flinch = true; }
      else ps.dev[f] = null;
    }
  });
  if (R.deadline) {
    const left = R.deadline - t;
    timerBar(clamp(left / (R.W * 1000), 0, 1));
    if (left <= 0) return judge();
    if (R.cmd.kind === 'move' && R.ps.every(ps => ps.matched != null && !ps.flinch && t - ps.matched > 450)) return judge();
  }
}
function judge() {
  const R = G.R; if (!R || R.ended) return; R.ended = true;
  const t = now(), span = Math.max(900, (R.deadline || t) - R.t0);
  const res = G.players.map((gp, k) => {
    const ps = R.ps[k], st = effState(k);
    const final = st.b === R.target.b && st.w === R.target.w;
    const ok = final && !ps.flinch;
    return { ok, rt: ok && R.cmd.kind === 'move' && !ps.pre ? (ps.matched != null ? ps.matched : t) - R.t0 : null, pre: ok && ps.pre && R.cmd.kind === 'move', flinch: ps.flinch, missing: st.b == null || st.w == null, noflag: st.b === 'x' || st.w === 'x', pts: 0 };
  });
  let fastest = -1;
  if (G.n === 2 && res[0].rt != null && res[1].rt != null && Math.abs(res[0].rt - res[1].rt) > 60) fastest = res[0].rt < res[1].rt ? 0 : 1;
  res.forEach((r, k) => {
    const gp = G.players[k]; gp.total++;
    if (r.ok) {
      const speed = r.rt != null ? Math.round(100 * clamp(1 - (r.rt - 350) / Math.max(700, span - 350), 0, 1)) : r.pre ? 0 : 60;
      let pts = Math.round((100 + speed) * (1 + 0.1 * Math.min(gp.combo, 10)));
      if (R.fever) pts *= 2;
      if (k === fastest) pts += 30;
      gp.combo++; gp.maxCombo = Math.max(gp.maxCombo, gp.combo); gp.correct++;
      if (r.rt != null) gp.rts.push(r.rt);
      gp.score += pts; r.pts = pts; r.bolt = k === fastest;
    } else { gp.combo = 0; if (r.flinch) gp.flinch++; }
    showStamp(k, r, R);
    updateCard(k, r.ok);
  });
  if (DEBUG) (G.log || (G.log = [])).push({ i: R.i, say: R.cmd.say, target: R.target, st: G.players.map((gp, k) => effState(k)), res: res.map(r => ({ ok: r.ok, rt: r.rt && Math.round(r.rt), fl: r.flinch, pre: r.pre })), early: !!(R.deadline && t < R.deadline), dl: R.deadline ? Math.round(R.deadline - R.t0) : null });
  if (res.some(r => r.ok)) Snd.sfx.ok(); else Snd.sfx.ng();
  if (res.some(r => r.ok) && res.some(r => !r.ok)) setTimeout(() => Snd.sfx.ng(), 260);
  G.st = { ...R.target };
  // 콤보·역전 알림
  let msg = '';
  G.players.forEach(gp => { if ([5, 10, 15, 20].includes(gp.combo)) { msg = `${gp.p.name} ${gp.combo}연속!`; Snd.sfx.combo(gp.combo); } });
  if (G.n === 2) {
    const a = G.players[0].score, b = G.players[1].score, ld = a > b ? 0 : b > a ? 1 : -1;
    if (ld !== -1 && G.leader !== -1 && ld !== G.leader) msg = '역전!';
    if (ld !== -1) G.leader = ld;
    $('#pc0').classList.toggle('lead', ld === 0); $('#pc1').classList.toggle('lead', ld === 1);
  }
  if (msg) banner(esc(msg));
  timerBar(0);
  G.i++;
  later(nextRound, DIFF[G.diff].gap + 600);
}
function finish() {
  G.on = false; clearLater(); Snd.stopBgm(); wakeLock(false); G.R = null; Voice.cancel();
  const res = G.players.map((gp, k) => ({ k, gp, score: gp.score, acc: gp.total ? gp.correct / gp.total : 0, avgRt: gp.rts.length ? gp.rts.reduce((a, b) => a + b, 0) / gp.rts.length : null }));
  res.forEach(r => { r.rank = 1 + res.filter(o => o.score > r.score).length; });
  const tie = G.n === 2 && res[0].score === res[1].score;
  res.forEach(r => {
    const p = r.gp.p, st = p.stats || (p.stats = emptyStats());
    r.newBest = r.score > (st.best || 0) && r.score > 0 && st.games > 0;
    st.games++; if (G.n === 2 && r.rank === 1 && !tie) st.wins++;
    st.best = Math.max(st.best || 0, r.score); st.correct += r.gp.correct; st.total += r.gp.total;
    st.bestCombo = Math.max(st.bestCombo || 0, r.gp.maxCombo);
    r.gp.rts.forEach(x => { st.rtSum += x; st.rtN++; });
    p.lastPlayed = Date.now();
  });
  DB.history.unshift({ id: uid(), at: Date.now(), diff: G.diff, N: G.N, mode: G.mode, flag: G.flagMode, tie,
    res: res.map(r => ({ pid: r.gp.p.id, name: r.gp.p.name, avatar: r.gp.p.avatar, score: r.score, correct: r.gp.correct, total: r.gp.total, avgRt: r.avgRt ? Math.round(r.avgRt) : null, maxCombo: r.gp.maxCombo, rank: r.rank })) });
  if (DB.history.length > 500) DB.history.length = 500;
  saveDB();
  renderResult(res, tie);
  show('result');
  Snd.sfx.fanfare(); confetti();
  const w = res.find(r => r.rank === 1);
  setTimeout(() => Voice.speak(tie ? '무승부! 둘 다 정말 잘했어요!' : G.n === 2 ? `${w.gp.p.name} 승리! 축하해요!` : (w.newBest ? `최고 기록! ${fmt(w.score)}점! 축하해요!` : `${fmt(w.score)}점! 수고했어요!`)), 700);
}
function pauseGame() {
  if (!G.on || G.paused) return;
  G.paused = true; clearLater(); Voice.cancel(); Snd.stopBgm(); G.R = null; hideCount(); timerBar(0);
  dialog('잠깐 쉬어요', '<p>다시 시작하면 3, 2, 1 뒤에 다음 지시가 나와요.</p>', [{ label: '그만하기', value: 'quit', cls: '' }, { label: '계속하기', value: 'go', cls: 'yellow' }]).then(v => {
    if (v === 'quit') { G.on = false; G.paused = false; wakeLock(false); goHome(); return; }
    G.paused = false; Snd.startBgm(); $('#cmdText').textContent = '다시 준비!'; countdown(400, nextRound);
  });
}

/* ----- 게임 화면 요소 ----- */
function setRound() { $('#roundNo').textContent = G.i >= G.N - 1 && G.R ? '마지막!' : `${Math.min(G.i + 1, G.N)} / ${G.N}`; }
function timerBar(f) { const b = $('#timerBar'); b.style.width = (f * 100).toFixed(1) + '%'; b.classList.toggle('low', f < 0.35); }
function renderCards() {
  [0, 1].forEach(k => {
    const el = $('#pc' + k), gp = G.players[k];
    el.classList.remove('lead');
    if (!gp) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="avw">${CROWN}${avatarSVG(gp.p.avatar)}</div><div class="info"><div class="nm">${esc(gp.p.name)}</div><div class="sc" id="sc${k}">0</div><span class="cb" id="cb${k}"></span></div><div class="fs" id="fs${k}"></div>`;
  });
}
function updateCard(k, ok) {
  const gp = G.players[k], sc = $('#sc' + k), cb = $('#cb' + k);
  sc.textContent = fmt(gp.score);
  if (ok) { sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump'); }
  cb.textContent = `${gp.combo}콤보`; cb.classList.toggle('show', gp.combo >= 2);
}
function updateFlagStates() {
  G.players.forEach((gp, k) => {
    const el = $('#fs' + k); if (!el) return;
    const st = effState(k);
    const one = (f, name) => {
      const v = st[f];
      if (v == null) return `<span class="miss">${flagIcon(f, 1)}<em>안 보여요</em></span>`;
      if (v === 'x') return `<span class="miss">${flagIcon(f, 1)}<em>깃발?</em></span>`;
      return `<span>${flagIcon(f, v)}${name} ${v ? '올림' : '내림'}</span>`;
    };
    const h = one('b', '청기') + one('w', '백기');
    if (el._h !== h) { el.innerHTML = h; el._h = h; }
  });
}
function clearStamps() { [0, 1].forEach(k => { const s = $('#st' + k); s.className = 'stamp'; s.innerHTML = ''; }); }
function showStamp(k, r, R) {
  const s = $('#st' + k);
  let lab, extra = '';
  if (r.ok) {
    lab = r.bolt ? '번개!' : (R.cmd.kind === 'hold' ? '잘 참았어요!' : '정답!');
    extra = `<span class="pts">+${fmt(r.pts)}</span>` + (r.bolt ? '<span class="bonus">더 빨랐어요 +30</span>' : '') + (r.rt != null ? `<span class="ans">${(r.rt / 1000).toFixed(2)}초</span>` : '');
  } else {
    lab = r.missing ? '안 보여요' : r.flinch ? '움찔!' : r.noflag ? '깃발이 안 보여요' : '땡!';
    extra = `<span class="ans">정답: ${stateTxt(R.target)}</span>`;
  }
  s.className = 'stamp ' + (r.ok ? 'ok' : 'ng');
  s.innerHTML = (r.ok ? MARK_O : MARK_X) + `<span class="lab">${lab}</span>` + extra;
  void s.offsetWidth; s.classList.add('show');
  if (r.ok) { const b = s.getBoundingClientRect(); burst(b.left + b.width / 2, b.top + Math.min(90, b.height / 3), ['#ffd23f', '#ffffff', PCOL[k], '#2a6af0'], r.bolt ? 26 : 16); }
}
function banner(html, cls = '') { const b = $('#banner'); b.className = 'banner ' + cls; b.innerHTML = html; void b.offsetWidth; b.classList.add('show'); }
function renderPads() {
  const keys = [['Q', 'W'], ['O', 'P']];
  $('#pads').innerHTML = G.players.map((gp, k) => `<div class="pad" data-k="${k}">
    <button class="pb" data-k="${k}" data-f="b">${flagIcon('b', 1)}청기<small>${G.n === 1 ? 'Q 또는 O' : keys[k][0]}</small></button>
    <button class="pw" data-k="${k}" data-f="w">${flagIcon('w', 1)}백기<small>${G.n === 1 ? 'W 또는 P' : keys[k][1]}</small></button></div>`).join('');
}
function layoutPads() {
  const p = $('#pads'); if (!p) return;
  p.style.bottom = innerHeight > 500 ? ($('.hud-bot').offsetHeight + 12) + 'px' : '';
  puppetBox.t = 0;
}
function toggleManual(k, f) {
  if (!G.on || G.mode !== 'touch') return;
  G.manual[k][f] = G.manual[k][f] ? 0 : 1;
  const b = $(`#pads button[data-k="${k}"][data-f="${f}"]`); if (b) b.classList.toggle('up', !!G.manual[k][f]);
  Snd.sfx.pop();
}

/* ================= 결과 화면 ================= */
function renderResult(res, tie) {
  const one = G.n === 1;
  $('#resTitle').textContent = tie ? '무승부!' : one ? '경기 끝!' : `${res.find(r => r.rank === 1).gp.p.name} 승리!`;
  $('#podium').innerHTML = res.map(r => {
    const gp = r.gp, rk = one ? (r.newBest ? '최고 기록!' : '수고했어요') : tie ? '공동 1등' : r.rank === 1 ? '1등' : '2등';
    return `<div class="pres ${r.rank === 1 && !one ? 'win' : ''}" data-k="${r.k}"><span class="rk">${rk}</span>${avatarSVG(gp.p.avatar)}
      <div class="nm">${esc(gp.p.name)}</div><div class="big" data-to="${r.score}">0</div>
      ${r.newBest ? '<span class="new">개인 최고 기록 경신!</span>' : ''}
      <div class="stats">
        <div><b>${gp.correct} / ${gp.total}</b><span>정답 (${Math.round(r.acc * 100)}%)</span></div>
        <div><b>${r.avgRt ? (r.avgRt / 1000).toFixed(2) + '초' : '–'}</b><span>평균 반응 속도</span></div>
        <div><b>${gp.maxCombo}</b><span>최고 연속 정답</span></div>
        <div><b>${fmt(gp.p.stats.best)}</b><span>나의 최고 점수</span></div>
      </div></div>`;
  }).join('');
  $$('#podium .big').forEach(el => {
    const to = +el.dataset.to, t0 = now(), d = 1200;
    const f = () => { const p = clamp((now() - t0) / d, 0, 1); el.textContent = fmt(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
}

/* ================= 화면 전환 ================= */
let screenNow = 'home';
function show(name) {
  if (name !== 'result' && screenNow === 'result') FX.parts = [];
  screenNow = name;
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 's-' + name));
  document.body.dataset.screen = name;
  if (name === 'calib' || name === 'game') { resizeStage(); startLoop(); } else stopLoop();
  if (name === 'home') renderHall();
  if (name === 'records') renderRecords();
  if (name === 'settings') renderSettings();
  if (name === 'setup') renderSetup();
}
function goHome() { Cam.stop(); show('home'); }

/* ================= 홈 ================= */
function renderHall() {
  const top = DB.players.filter(p => p.stats && p.stats.best > 0).sort((a, b) => b.stats.best - a.stats.best).slice(0, 3);
  $('#hall').innerHTML = top.length ? top.map((p, i) => `<span class="hall-chip"><span class="medal m${i + 1}">${i + 1}</span>${avatarSVG(p.avatar)}${esc(p.name)} <b>${fmt(p.stats.best)}점</b></span>`).join('') : '';
}

/* ================= 선수 선택 ================= */
const SL = [{ pid: null, name: '', avatar: 'cat', hand: 'R', height: '' }, { pid: null, name: '', avatar: 'rabbit', hand: 'R', height: '' }];
let setupInit = false;
function fillSlotFromPlayer(k, p) { Object.assign(SL[k], { pid: p.id, name: p.name, avatar: p.avatar, hand: p.blueHand || 'R', height: p.heightCm || '' }); }
function renderSetup() {
  if (!setupInit) {
    setupInit = true;
    (SET.lastP || []).forEach((id, k) => { const p = playerById(id); if (p && k < 2) fillSlotFromPlayer(k, p); });
  }
  segSet('#segMode', SET.twoP ? '2' : '1'); segSet('#segDiff', SET.diff); segSet('#segRounds', String(SET.rounds)); segSet('#segFlag', SET.flagMode); segSet('#segInput', SET.input);
  $('#diffDesc').textContent = DIFF[SET.diff].desc;
  $('#flagDesc').textContent = SET.flagMode === 'color' ? '파란 깃발(청기)과 흰 깃발(백기)을 들고 하세요. 카메라가 깃발 색을 보고 어느 손에 청기가 있는지 찾고, 깃발이 안 보이면 올린 것으로 치지 않아요. 밝은 곳에서, 흰 벽 앞은 피해 주세요.' : '깃발이 없어도 돼요. 손목 위치로 올림·내림을 판정해요. 깃발을 들고 해도 좋아요.';
  $('#inputDesc').textContent = SET.input === 'camera' ? '휴대폰은 내장 카메라, PC는 내장 또는 USB 카메라로 몸 동작을 인식해요. 카메라는 설정에서 고를 수 있어요.' : '카메라 없이 화면 버튼(또는 키보드 Q·W / O·P)으로 깃발을 올리고 내려요.';
  $('#goStart').textContent = SET.input === 'camera' ? '신체 계측하고 시작' : '바로 시작';
  renderSlots();
}
function slotHTML(k) {
  const n = SET.twoP ? 2 : 1;
  const others = DB.players.slice().sort((a, b) => (b.lastPlayed || b.created) - (a.lastPlayed || a.created)).slice(0, 12);
  const sl = SL[k], p = sl.pid && playerById(sl.pid), otherPid = SL[1 - k].pid;
  return `<div class="slot" data-k="${k}">
      <div class="slot-head"><span class="ptag">${k + 1}P</span><div class="slot-av">${avatarSVG(sl.avatar)}</div>
        <input class="name-in" data-k="${k}" maxlength="10" placeholder="이름을 써 주세요" value="${esc(sl.name)}" autocomplete="off" enterkeyhint="done" aria-label="${k + 1}P 이름"></div>
      ${others.length ? `<div class="chips">${others.map(o => `<button class="chip ${o.id === sl.pid ? 'on' : ''}" data-k="${k}" data-pid="${esc(o.id)}" ${n === 2 && o.id === otherPid ? 'disabled' : ''}>${avatarSVG(o.avatar)}${esc(o.name)}</button>`).join('')}</div>` : ''}
      <div class="av-pick">${AVATARS.map(a => `<button data-k="${k}" data-av="${a}" class="${a === sl.avatar ? 'on' : ''}" aria-label="${AV_NAMES[a]}">${avatarSVG(a)}</button>`).join('')}</div>
      <div class="slot-row"><div class="seg hand" data-k="${k}"><button data-v="R" class="${sl.hand === 'R' ? 'on' : ''}">청기는 오른손</button><button data-v="L" class="${sl.hand === 'L' ? 'on' : ''}">청기는 왼손</button></div></div>
      <div class="slot-row"><label>키 <input type="number" class="ht-in" data-k="${k}" min="70" max="230" inputmode="numeric" value="${esc(sl.height)}" placeholder="선택"> cm</label><span class="slot-meta">${esc(slotMeta(k))}</span></div>
    </div>`;
}
function slotMeta(k) {
  const sl = SL[k], p = sl.pid && playerById(sl.pid);
  return p ? `최고 ${fmt(p.stats.best)}점 · ${p.stats.games}판${p.calib ? ' · 계측 기록 있음' : ''}` : (sl.name.trim() ? '새 선수로 등록돼요' : '');
}
function renderSlots() { $('#slots').innerHTML = [0, 1].slice(0, SET.twoP ? 2 : 1).map(slotHTML).join(''); }
// 한 칸만 다시 그려서 다른 칸에서 입력 중인 내용과 포커스를 지킨다
function renderSlot(k) {
  const el = $(`.slot[data-k="${k}"]`); if (!el) return renderSlots();
  el.outerHTML = slotHTML(k);
  $$('#slots .chip').forEach(c => { const kk = +c.dataset.k; c.disabled = SET.twoP && c.dataset.pid === SL[1 - kk].pid; c.classList.toggle('on', c.dataset.pid === SL[kk].pid); });
}
function bindSetup() {
  const slots = $('#slots');
  slots.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip) { const p = playerById(chip.dataset.pid); if (p) { fillSlotFromPlayer(+chip.dataset.k, p); renderSlot(+chip.dataset.k); Snd.sfx.pop(); } return; }
    const av = e.target.closest('[data-av]');
    if (av) { SL[+av.dataset.k].avatar = av.dataset.av; renderSlot(+av.dataset.k); Snd.sfx.pop(); return; }
    const hb = e.target.closest('.hand button');
    if (hb) { const k = +hb.closest('.hand').dataset.k; SL[k].hand = hb.dataset.v; renderSlot(k); }
  });
  slots.addEventListener('input', e => {
    const k = +e.target.dataset.k;
    if (e.target.classList.contains('name-in')) {
      SL[k].name = e.target.value;
      const p = SL[k].pid && playerById(SL[k].pid);
      if (p && p.name !== e.target.value) SL[k].pid = null;
    }
    if (e.target.classList.contains('ht-in')) SL[k].height = e.target.value;
  });
  slots.addEventListener('change', e => {
    if (!e.target.classList.contains('name-in')) return;
    const k = +e.target.dataset.k, p = playerByName(e.target.value);
    if (p && p.id !== SL[k].pid && p.id !== SL[1 - k].pid) { const h = SL[k].height; fillSlotFromPlayer(k, p); if (h && !p.heightCm) SL[k].height = h; renderSlot(k); }
    else { const m = $(`.slot[data-k="${k}"] .slot-meta`); if (m) m.textContent = slotMeta(k); }
  });
  segBind('#segMode', v => { SET.twoP = v === '2'; saveDB(); renderSetup(); });
  segBind('#segDiff', v => { SET.diff = v; saveDB(); renderSetup(); });
  segBind('#segRounds', v => { SET.rounds = +v; saveDB(); renderSetup(); });
  segBind('#segFlag', v => { SET.flagMode = v; saveDB(); renderSetup(); });
  segBind('#segInput', v => { SET.input = v; saveDB(); renderSetup(); });
  $('#goStart').addEventListener('click', onStart);
}
function onStart() {
  Snd.ensure(); Voice.unlock();
  const n = SET.twoP ? 2 : 1;
  for (let k = 0; k < n; k++) {
    if (!SL[k].name.trim()) { toast(`${k + 1}P 이름을 써 주세요`); $(`.name-in[data-k="${k}"]`)?.focus(); return; }
  }
  if (n === 2 && SL[0].name.trim().toLowerCase() === SL[1].name.trim().toLowerCase()) { toast('두 사람 이름이 같아요. 다르게 써 주세요'); return; }
  G.players = [];
  for (let k = 0; k < n; k++) {
    const sl = SL[k], name = sl.name.trim().slice(0, 10);
    let p = (sl.pid && playerById(sl.pid)) || playerByName(name);
    if (p && k === 1 && G.players[0] && G.players[0].p.id === p.id) p = null;
    if (!p) p = newPlayer(name, sl.avatar);
    p.name = name; p.avatar = sl.avatar; p.blueHand = sl.hand;
    const h = parseInt(sl.height, 10); p.heightCm = h >= 70 && h <= 230 ? h : null;
    sl.pid = p.id;
    G.players.push({ p });
  }
  G.n = n; SET.lastP = G.players.map(gp => gp.p.id); saveDB();
  G.mode = SET.input; G.flagMode = SET.flagMode;
  G.players.forEach((gp, k) => { tracks[k] = newTrack(); tracks[k].blueHand = gp.p.blueHand; tracks[k].calib = gp.p.calib || null; });
  if (G.mode === 'touch') { Cam.stop(); startGame(); return; }
  if (isMobile && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  beginCamera();
}
async function beginCamera() {
  if (!window.isSecureContext && !DEBUG) { return cameraError({ name: 'Insecure' }); }
  loader(true, '카메라 켜는 중', 0.02);
  try {
    await Cam.start();
    await Pose.init((p, txt) => loader(true, txt, p));
    loader(false);
    show('calib'); calibStart();
  } catch (e) {
    loader(false); cameraError(e);
  }
}
function cameraError(e) {
  const n = e && e.name;
  const msg = n === 'NotAllowedError' || n === 'SecurityError' ? '카메라 사용이 허용되지 않았어요. 주소창 옆 카메라 아이콘이나 브라우저 설정에서 ‘허용’으로 바꾼 뒤 다시 해 주세요.'
    : n === 'NotFoundError' || n === 'DevicesNotFoundError' ? '연결된 카메라를 찾지 못했어요. USB 카메라라면 연결을 확인해 주세요.'
    : n === 'NotReadableError' || n === 'TrackStartError' ? '다른 프로그램이 카메라를 쓰고 있어요. 화상회의 앱 등을 닫고 다시 해 주세요.'
    : n === 'Insecure' ? '카메라는 https 주소(또는 PC의 내 컴퓨터 파일)에서만 켜져요. 함께 드린 안내서의 ‘휴대폰에서 실행하기’를 따라 https 주소로 열어 주세요.'
    : n === 'NoMedia' ? '이 브라우저는 카메라를 지원하지 않아요. 크롬, 사파리, 엣지 최신 버전으로 열어 주세요.'
    : '동작 인식을 준비하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.' + (e && e.message ? ` (${esc(e.message).slice(0, 80)})` : '');
  Cam.stop();
  dialog('카메라를 켤 수 없어요', `<p>${msg}</p>`, [{ label: '닫기', value: 'x' }, { label: '터치로 하기', value: 'touch' }, { label: '다시 시도', value: 'retry', cls: 'yellow' }]).then(v => {
    if (v === 'retry') beginCamera();
    if (v === 'touch') { SET.input = 'touch'; G.mode = 'touch'; saveDB(); startGame(); }
  });
}

/* ================= 기록 ================= */
let recTab = 'players';
const dateTxt = ts => { const d = new Date(ts); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function renderRecords() {
  segSet('#segRec', recTab);
  const box = $('#recList');
  if (recTab === 'players') {
    const ps = DB.players.slice().sort((a, b) => (b.stats.best || 0) - (a.stats.best || 0));
    if (!ps.length) { box.innerHTML = '<div class="empty">아직 선수가 없어요. 게임을 시작하면 이름과 기록이 저장돼요.</div>'; return; }
    box.innerHTML = ps.map(p => {
      const st = p.stats, games = DB.history.filter(h => h.res.some(r => r.pid === p.id));
      const last = games.slice(0, 8).reverse().map(h => h.res.find(r => r.pid === p.id).score);
      const mx = Math.max(1, ...last);
      const acc = st.total ? Math.round(st.correct / st.total * 100) + '%' : '–';
      const avg = st.rtN ? (st.rtSum / st.rtN / 1000).toFixed(2) + '초' : '–';
      return `<div class="rcard" data-pid="${esc(p.id)}">
        <div class="top">${avatarSVG(p.avatar)}<div><div class="nm">${esc(p.name)}</div><div class="best">최고 ${fmt(st.best)}점${p.calib ? ' · 계측 완료' : ''}</div></div></div>
        <div class="rgrid"><div><b>${st.games}</b><span>경기</span></div><div><b>${st.wins}</b><span>대결 승리</span></div><div><b>${acc}</b><span>정답률</span></div>
          <div><b>${avg}</b><span>평균 반응</span></div><div><b>${st.bestCombo}</b><span>최고 연속</span></div><div><b>${p.heightCm ? p.heightCm + 'cm' : '–'}</b><span>키</span></div></div>
        ${last.length ? `<div class="spark" aria-label="최근 점수">${last.map(s => `<i style="height:${Math.max(6, s / mx * 100)}%" title="${fmt(s)}점"></i>`).join('')}</div><div class="spark-cap"><span>최근 ${last.length}경기 점수</span><span>마지막 ${fmt(last[last.length - 1])}점</span></div>` : ''}
        <div class="hist"><ul>${games.slice(0, 40).map(h => { const me = h.res.find(r => r.pid === p.id), op = h.res.find(r => r.pid !== p.id); const res = op ? (h.tie ? '무승부' : me.rank === 1 ? '승' : '패') : ''; return `<li><span>${dateTxt(h.at).slice(5)} · ${DIFF[h.diff] ? DIFF[h.diff].label : ''}</span><span>${fmt(me.score)}점 (${me.correct}/${me.total})${op ? ` · vs ${esc(op.name)} <span class="${res === '승' ? 'w' : ''}">${res}</span>` : ''}</span></li>`; }).join('') || '<li>경기 기록이 없어요</li>'}</ul></div>
        <div class="acts"><button class="btn small" data-act="open">경기 내역</button><button class="btn small danger" data-act="del">삭제</button></div>
      </div>`;
    }).join('');
  } else {
    const hs = DB.history.slice(0, 60);
    if (!hs.length) { box.innerHTML = '<div class="empty">아직 경기 기록이 없어요.</div>'; return; }
    box.innerHTML = hs.map(h => `<div class="gcard"><div class="when"><span>${dateTxt(h.at)}</span><span>${DIFF[h.diff] ? DIFF[h.diff].label : ''} · ${h.N}문제${h.mode === 'touch' ? ' · 터치' : ''}</span></div>
      ${h.res.slice().sort((a, b) => a.rank - b.rank).map(r => `<div class="gp">${avatarSVG(r.avatar)}${esc(r.name)}${r.rank === 1 && h.res.length > 1 && !h.tie ? CROWN.replace('class="crown"', 'class="cr"') : ''}<span class="s">${fmt(r.score)}점</span></div>`).join('')}</div>`).join('');
  }
}
function bindRecords() {
  segBind('#segRec', v => { recTab = v; renderRecords(); });
  $('#recList').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const card = b.closest('.rcard'), pid = card.dataset.pid, p = playerById(pid);
    if (b.dataset.act === 'open') { card.classList.toggle('open'); b.textContent = card.classList.contains('open') ? '접기' : '경기 내역'; }
    if (b.dataset.act === 'del' && p) dialog(`${p.name} 선수를 지울까요?`, '<p>이 선수의 이름과 계측값이 지워져요. 지난 경기 목록에는 이름이 남아요.</p>', [{ label: '취소', value: 0 }, { label: '지우기', value: 1, cls: 'danger' }]).then(v => {
      if (!v) return; DB.players = DB.players.filter(x => x.id !== pid); SL.forEach(s => { if (s.pid === pid) s.pid = null; }); saveDB(); renderRecords();
    });
  });
  $('#bkSave').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'cheonggi-baekgi', v: 1, at: Date.now(), players: DB.players, history: DB.history }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); const d = new Date();
    a.href = URL.createObjectURL(blob); a.download = `청기백기_기록_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('백업 파일을 저장했어요');
  });
  $('#bkLoad').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.players) || !Array.isArray(d.history)) throw new Error('형식');
      let np = 0, nh = 0;
      d.players.forEach(p => { if (p && p.id && p.name && !playerById(p.id)) { p.stats = Object.assign(emptyStats(), p.stats || {}); DB.players.push(p); np++; } });
      const ids = new Set(DB.history.map(h => h.id));
      d.history.forEach(h => { if (h && h.id && Array.isArray(h.res) && !ids.has(h.id)) { DB.history.push(h); nh++; } });
      DB.history.sort((a, b) => b.at - a.at); saveDB(); renderRecords();
      toast(`선수 ${np}명, 경기 ${nh}개를 불러왔어요`);
    } catch (err) { toast('백업 파일을 읽지 못했어요'); }
  });
}

/* ================= 설정 ================= */
function renderVoiceSelect() {
  const sel = $('#setVoice'); if (!sel) return;
  const list = Voice.list, b = Voice.best();
  sel.innerHTML = `<option value="">자동${b ? ` (${esc(b.name)})` : ''}</option>` + list.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)}</option>`).join('');
  sel.value = list.some(v => v.voiceURI === SET.voiceURI) ? SET.voiceURI : '';
  $('#voiceHint').textContent = !Voice.ok ? '이 브라우저는 음성 읽기를 지원하지 않아요. 지시는 화면 글자로 보여요.'
    : !list.length ? '이 기기에 한국어 음성이 없어요. 안드로이드는 ‘Google 텍스트 음성 변환’에서, 아이폰은 설정 › 손쉬운 사용 › 읽기 및 말하기 › 음성에서 한국어 음성을 받아 주세요.'
    : 'PC에서는 Microsoft Edge의 ‘SunHi(Natural)’, 안드로이드는 Google, 아이폰은 ‘유나(향상됨)’ 목소리가 가장 또렷해요.';
}
function renderSettings() {
  renderVoiceSelect(); listCameras();
  $('#setRate').value = SET.rate; $('#outRate').textContent = (+SET.rate).toFixed(2);
  $('#setPitch').value = SET.pitch; $('#outPitch').textContent = (+SET.pitch).toFixed(2);
  $('#setSfx').value = SET.sfx; $('#setBgm').value = SET.bgm;
  segSet('#segBgm', SET.bgmOn ? '1' : '0'); segSet('#segFacing', SET.facing); segSet('#segMirror', SET.mirror); segSet('#segSens', SET.sens); segSet('#segSkel', SET.skeleton ? '1' : '0');
  $('#verInfo').textContent = `청기백기 챌린지 ${VERSION}${Pose.info ? ' · ' + Pose.info : ''}`;
}
function bindSettings() {
  $('#setVoice').addEventListener('change', e => { SET.voiceURI = e.target.value; saveDB(); });
  $('#setRate').addEventListener('input', e => { SET.rate = +e.target.value; $('#outRate').textContent = SET.rate.toFixed(2); saveDB(); });
  $('#setPitch').addEventListener('input', e => { SET.pitch = +e.target.value; $('#outPitch').textContent = SET.pitch.toFixed(2); saveDB(); });
  $('#voiceTest').addEventListener('click', () => { Snd.ensure(); Voice.speak('청기 올려! 백기 내리지 마!'); });
  $('#setSfx').addEventListener('input', e => { SET.sfx = +e.target.value; Snd.apply(); saveDB(); });
  $('#setSfx').addEventListener('change', () => Snd.sfx.ok());
  $('#setBgm').addEventListener('input', e => { SET.bgm = +e.target.value; Snd.apply(); saveDB(); });
  segBind('#segBgm', v => { SET.bgmOn = v === '1'; Snd.apply(); saveDB(); });
  $('#setCam').addEventListener('change', e => { SET.camId = e.target.value; saveDB(); });
  segBind('#segFacing', v => { SET.facing = v; SET.camId = ''; $('#setCam').value = ''; saveDB(); });
  segBind('#segMirror', v => { SET.mirror = v; saveDB(); });
  segBind('#segSens', v => { SET.sens = v; saveDB(); });
  segBind('#segSkel', v => { SET.skeleton = v === '1'; saveDB(); });
  $('#resetAll').addEventListener('click', () => dialog('모든 기록을 지울까요?', '<p>선수, 신체 계측값, 경기 기록이 모두 지워지고 되돌릴 수 없어요. 먼저 기록 보관함에서 백업 파일을 저장해 두면 안전해요.</p>', [{ label: '취소', value: 0 }, { label: '모두 지우기', value: 1, cls: 'danger' }]).then(v => {
    if (!v) return; DB.players = []; DB.history = []; SET.lastP = []; SL.forEach(s => { s.pid = null; s.name = ''; }); saveDB(); toast('모든 기록을 지웠어요');
  }));
}

/* ================= 공용 UI ================= */
function segSet(sel, v) { $$(sel + ' button').forEach(b => b.classList.toggle('on', b.dataset.v === String(v))); }
function segBind(sel, fn) { $(sel).addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; segSet(sel, b.dataset.v); fn(b.dataset.v); }); }
function dialog(title, body, buttons) {
  return new Promise(res => {
    $('#mTitle').textContent = title; $('#mBody').innerHTML = body;
    $('#mBtns').innerHTML = buttons.map((b, i) => `<button class="btn small ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('');
    $('#modal').hidden = false;
    $('#mBtns').onclick = e => { const bt = e.target.closest('button'); if (!bt) return; $('#modal').hidden = true; res(buttons[+bt.dataset.i].value); };
    const last = $('#mBtns button:last-child'); last && last.focus();
  });
}
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function loader(on, text, p) { $('#loader').hidden = !on; if (on) { if (text) $('#loaderText').textContent = text; if (p != null) $('#loaderBar').style.width = Math.round(p * 100) + '%'; } }
let wl = null;
async function wakeLock(on) {
  try { if (on && 'wakeLock' in navigator && !wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } if (!on && wl) { await wl.release(); wl = null; } } catch (e) {}
}

/* ================= 시작 ================= */
function init() {
  drawBunting(); resizeStage();
  $('#mascotB').innerHTML = mascotSVG('b'); $('#mascotW').innerHTML = mascotSVG('w'); $('#loaderFlag').innerHTML = mascotSVG('b');
  AVATARS.forEach(avatarImg);
  let rt = 0; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { drawBunting(); resizeStage(); if (screenNow === 'game') layoutPads(); }, 120); });
  $('#goPlay').addEventListener('click', () => { Snd.ensure(); Voice.unlock(); show('setup'); });
  $('#goRecords').addEventListener('click', () => show('records'));
  $('#goSettings').addEventListener('click', () => show('settings'));
  $$('[data-go]').forEach(b => b.addEventListener('click', () => show(b.dataset.go)));
  bindSetup(); bindRecords(); bindSettings();
  $('#calibBack').addEventListener('click', () => { Voice.cancel(); Cam.stop(); show('setup'); });
  $('#calibRedo').addEventListener('click', () => { G.players.forEach((gp, k) => { tracks[k].calib = null; }); calibStart(); });
  $('#calibSkip').addEventListener('click', () => { G.players.forEach((gp, k) => { tracks[k].calib = null; }); startGame(); });
  $('#calibLast').addEventListener('click', () => { G.players.forEach((gp, k) => { tracks[k].calib = gp.p.calib; tracks[k].blueHand = gp.p.blueHand; }); startGame(); });
  $('#calibGo').addEventListener('click', startGame);
  $('#btnPause').addEventListener('click', pauseGame);
  $('#pads').addEventListener('pointerdown', e => { const b = e.target.closest('button[data-f]'); if (!b) return; e.preventDefault(); toggleManual(+b.dataset.k, b.dataset.f); });
  addEventListener('keydown', e => {
    if (screenNow !== 'game') return;
    if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); pauseGame(); return; }
    if (G.mode !== 'touch' || e.repeat) return;
    const m = { q: [0, 'b'], w: [0, 'w'], o: [1, 'b'], p: [1, 'w'] }[e.key.toLowerCase()];
    if (!m) return;
    toggleManual(G.n === 1 ? 0 : m[0], m[1]);
  });
  $('#resAgain').addEventListener('click', () => {
    Snd.ensure(); Voice.unlock();
    G.players.forEach((gp, k) => { tracks[k].blueHand = gp.p.blueHand; if (gp.p.calib) tracks[k].calib = gp.p.calib; });
    if (G.mode === 'camera' && !Cam.on) beginCamera(); else startGame();
  });
  $('#resPlayers').addEventListener('click', () => { Cam.stop(); show('setup'); });
  $('#resHome').addEventListener('click', goHome);
  document.addEventListener('visibilitychange', () => { if (document.hidden && screenNow === 'game' && G.on) pauseGame(); });
  renderHall(); renderVoiceSelect();
  if (isHttp && 'serviceWorker' in navigator && !DEBUG) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (DEBUG) window.__CBG = { G, DB, SET, tracks, genCommand, effState, judge, sampleColors, classify, setFakePoses: p => { fakePoses = p; }, CAL, Cam, Pose, show, startGame, cmdHTML, updateTrack };
}
init();
})();
