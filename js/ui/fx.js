// Hero effects, drawn cell by cell on a small canvas so they stay pixel art:
// muscle cracks, the power and rage auras, and the scene that plays once a workout is logged.
import { h } from '../dom.js';
import { heroSrc } from './common.js';

const N = 32, PAD = 8, W = N + PAD * 2;        // sprite cells, margin for the aura, cells with margin
const cache = new Map();                        // src -> { cv, mask, dist, ready, waiters }

// Small repeatable noise: the same cell and frame always give the same value.
function rnd(a, b, c = 0) {
  let x = Math.imul(a + 11, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 3, 2246822519);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function sprite(src, cb) {
  let c = cache.get(src);
  if (!c) {
    c = { ready: false, waiters: [] };
    cache.set(src, c);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas'); cv.width = cv.height = N;
      const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data, mask = new Uint8Array(N * N);
      for (let i = 0; i < N * N; i++) mask[i] = d[i * 4 + 3] > 127 ? 1 : 0;
      // distance of every cell (with margin) to the body, for the aura
      const dist = new Uint8Array(W * W).fill(99), q = [];
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (mask[y * N + x]) { const k = (y + PAD) * W + x + PAD; dist[k] = 0; q.push(k); }
      for (let i = 0; i < q.length; i++) {
        const k = q[i], x = k % W, y = (k - x) / W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= W) continue;
          const nk = ny * W + nx; if (dist[nk] > dist[k] + 1) { dist[nk] = dist[k] + 1; q.push(nk); }
        }
      }
      Object.assign(c, { cv, mask, dist, ready: true });
      c.waiters.splice(0).forEach((f) => f());
    };
    img.src = src;
  }
  if (!c.ready && cb && !c.waiters.includes(cb)) c.waiters.push(cb);   // the caller checks .ready; cb only fires once the image arrives
  return c;
}

// Crack i on a body: a short broken line running down through solid cells. Same body, same cracks.
const crackCache = new Map();
function cracksFor(src, mask, n) {
  let all = crackCache.get(src);
  if (!all) { all = []; crackCache.set(src, all); }
  const solid = []; for (let y = 9; y < N - 2; y++) for (let x = 0; x < N; x++) if (mask[y * N + x] && mask[y * N + x - 1] && mask[y * N + x + 1]) solid.push([x, y]);
  while (all.length < n && solid.length) {
    // spread the starts over the body: each new crack begins in the next sixth of it, top to bottom and back
    const i = all.length, band = Math.floor(solid.length / 6), part = [0, 3, 1, 4, 2, 5][i % 6], cells = [];
    let [x, y] = solid[Math.min(solid.length - 1, part * band + Math.floor(rnd(i, 1, 5) * band))];
    if (i % 2) x = N - 1 - x;                                  // the body is symmetric: every other crack goes to the other side
    const len = 5 + Math.floor(rnd(i, 2, 5) * 4), lean = i % 2 ? 1 : -1;
    for (let k = 0; k < len; k++) {
      if (!mask[y * N + x]) break;
      cells.push([x, y]);
      const r = rnd(i, k, 9); x += r < 0.55 ? lean : r < 0.75 ? -lean : 0; y += rnd(i, k, 13) < 0.8 ? 1 : 0;   // a jagged line running down
    }
    all.push(cells);
  }
  return all.slice(0, n);
}

const AURA = {
  power: ['#EAF6FF', '#7FD0FF', '#4F6FC4'],
  rage: ['#FFE08A', '#E8632A', '#8E1F2B'],
  forge: ['#F2EFE8', '#E8B93A', '#8A6A1C'],
};

// A hero on a canvas. opts: stage, size (css px), cls, cracks, aura ('power' | 'rage' | 'forge' | null), pad (leave room without an aura).
// Returns the canvas; canvas.paint({ stage, flex, cracks, fresh, f, white, shake, aura }) redraws it.
export function heroFx(opts) {
  const pad = opts.aura || opts.pad ? PAD : 0, cells = N + pad * 2;
  const cv = h('canvas', { class: 'px ' + (opts.cls || ''), width: cells, height: cells, role: 'img', 'aria-label': 'Your hero', style: `width:${opts.size}px;height:${opts.size}px` });
  const g = cv.getContext('2d');
  let state = { stage: opts.stage, flex: false, cracks: opts.cracks || 0, fresh: false, f: 0, white: false, shake: false, aura: opts.aura || null }, key = '';
  const draw = () => {
    const st = Math.min(6, Math.max(1, state.stage)), base = sprite(heroSrc(st, false), draw), cur = state.flex ? sprite(heroSrc(st, true), draw) : base;
    if (!base.ready || !cur.ready) return;
    const k = JSON.stringify(state); if (k === key) return; key = k;
    const pal = AURA[state.aura], f = state.f, sx = state.shake ? (f % 2 ? 1 : -1) : 0;
    g.clearRect(0, 0, cells, cells);
    if (pal && pad) {
      const hot = state.aura === 'rage';
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        const d = cur.dist[y * W + x]; if (d < 1 || d > 7) continue;
        const reach = hot ? 1.5 + rnd(x, y + f, 7) * 4.5 : 1.2 + rnd(x >> 1, y + (f >> 1), 7) * 2.6;   // the pattern climbs as f grows
        if (d <= reach) { g.fillStyle = pal[d <= 1 ? 0 : d <= 2 ? 1 : 2]; g.fillRect(x, y, 1, 1); }
      }
      // tongues of flame (rage) or slow motes (power, forge) rising above the body
      for (let x = PAD - 3; x < PAD + N + 3; x++) {
        if (hot) {
          let top = -1; for (let y = 0; y < W; y++) if (cur.dist[y * W + x] === 0) { top = y; break; }
          if (top < 0) continue;
          const hgt = Math.floor(rnd(x, f, 21) * 7);
          for (let j = 1; j <= hgt; j++) { g.fillStyle = pal[j <= 2 ? 0 : j <= 4 ? 1 : 2]; if (top - j >= 0) g.fillRect(x, top - j, 1, 1); }
        } else if (rnd(x, 3, 31) < 0.35) {
          const y = W - 1 - ((f + Math.floor(rnd(x, 5, 31) * W)) % W);
          if (cur.dist[y * W + x] > 0) { g.fillStyle = pal[0]; g.fillRect(x, y, 1, 1); }
        }
      }
    }
    if (state.white) {
      g.fillStyle = '#FFFFFF';
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (cur.mask[y * N + x]) g.fillRect(x + pad + sx, y + pad, 1, 1);
      return;
    }
    g.drawImage(cur.cv, pad + sx, pad);
    if (state.aura === 'rage') { g.fillStyle = 'rgba(232,99,42,.22)'; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (cur.mask[y * N + x]) g.fillRect(x + pad + sx, y + pad, 1, 1); }
    if (state.aura === 'power') { g.fillStyle = 'rgba(127,208,255,.16)'; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (cur.mask[y * N + x]) g.fillRect(x + pad + sx, y + pad, 1, 1); }
    const cr = cracksFor(heroSrc(st, false), base.mask, state.cracks);
    cr.forEach((cellsOf, i) => {
      const hot = state.fresh && i === cr.length - 1;
      for (const [x, y] of cellsOf) {
        if (!cur.mask[y * N + x]) continue;
        g.fillStyle = hot ? '#FFFFFF' : '#1A1014'; g.fillRect(x + pad + sx, y + pad, 1, 1);
        const ex = x + (i % 2 ? -1 : 1);
        if (!hot && cur.mask[y * N + ex] && cur.mask[y * N + ex + (i % 2 ? -1 : 1)]) { g.fillStyle = '#8E1F2B'; g.fillRect(ex + pad + sx, y + pad, 1, 1); }   // raw edge beside the split
      }
    });
  };
  cv.paint = (o) => { state = { ...state, ...o }; draw(); };
  draw();
  return cv;
}

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Full-screen layer over the app. Returns { box, close }. A tap closes it once `open` allows.
function layer(children, canClose) {
  const box = h('div', { class: 'scene', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Hero scene' }, children);
  let iv = null;
  const close = () => { clearInterval(iv); box.remove(); };
  box.addEventListener('click', () => { if (canClose()) close(); });
  document.body.append(box);
  return { box, close, every: (ms, fn) => { iv = setInterval(() => { if (!box.isConnected) return clearInterval(iv); fn(); }, ms); } };
}

// The scene after a logged workout: the cracked hero shakes, turns to white light, and comes back whole and bigger.
// o: { from, to, cracks, kicker, title, lines: [..], sound() }
export function forgeScene(o) {
  const man = heroFx({ stage: o.from, size: 256, cracks: o.cracks, pad: true });
  const title = h('div', { class: 'h1 gold center' }, 'EVERY FIBRE TORN.'), sub = h('div', { class: 'stack center', style: 'gap:6px;min-height:84px' });
  const cont = h('button', { class: 'btn gold', style: 'visibility:hidden;max-width:320px' }, 'CONTINUE');
  let done = false;
  const L = layer([h('div', { class: 'label center' }, o.kicker || ''), man, title, sub, cont], () => done);
  const t0 = Date.now();
  let sounded = false;
  const finish = () => {
    done = true; L.box.classList.remove('white');
    man.paint({ stage: o.to, flex: true, cracks: 0, white: false, shake: false, aura: 'forge', f: Math.floor(Date.now() / 160) });
    title.textContent = o.title; sub.replaceChildren(...o.lines.map((t, i) => h('div', { class: i ? 'mute' : '' }, t)));
    cont.style.visibility = 'visible';
  };
  const step = () => {
    const el = Date.now() - t0, f = Math.floor(el / 90);
    if (still() || el >= 4300) { if (!sounded && o.sound) { sounded = true; o.sound(); } return finish(); }
    if (el < 1300) return man.paint({ stage: o.from, cracks: o.cracks, shake: true, f, fresh: f % 3 === 0 });
    if (el < 3900) {
      const period = el < 2300 ? 280 : el < 3200 ? 170 : 90, alt = Math.floor(el / period) % 2 === 1;
      title.textContent = '';
      if (!sounded && o.sound) { sounded = true; o.sound(); }
      return man.paint({ stage: alt ? o.to : o.from, flex: alt, white: true, shake: false, aura: 'forge', f });
    }
    L.box.classList.add('white');
  };
  step(); L.every(60, step);
  cont.addEventListener('click', (e) => { e.stopPropagation(); L.close(); });
  return L;
}

// Try-outs for Settings, like the bell test. Tap anywhere to close.
export function fxPreview(kind, stage) {
  if (kind === 'power' || kind === 'rage') {
    const man = heroFx({ stage, size: 256, aura: kind, cracks: 3 });
    const L = layer([h('div', { class: 'big center ' + kind }, kind === 'power' ? 'POWER SET' : 'RAGE SET'), man,
      h('div', { class: 'center' }, kind === 'power' ? 'Five more at the same weight.' : 'Five at the next weight up.'), h('div', { class: 'mute small center' }, 'Tap to close')], () => true);
    const paint = () => man.paint({ f: Math.floor(Date.now() / 110), flex: Math.floor(Date.now() / 440) % 2 === 1, shake: kind === 'rage' });
    paint(); L.every(110, paint);
    return L;
  }
  const man = heroFx({ stage, size: 256, cracks: 0, pad: true }), count = h('div', { class: 'center' }, 'No lift finished yet');
  const L = layer([h('div', { class: 'big gold center' }, 'MUSCLE CRACKS'), man, count, h('div', { class: 'mute small center' }, 'One more for every lift you finish. Tap to close')], () => true);
  const t0 = Date.now();
  const paint = () => {
    const el = Date.now() - t0, n = Math.min(12, Math.floor(el / 700));
    man.paint({ cracks: n, fresh: n > 0 && el % 700 < 260 && Math.floor(el / 90) % 2 === 0, f: n });
    count.textContent = n ? `${n} ${n === 1 ? 'lift' : 'lifts'} finished` : 'No lift finished yet';
  };
  paint(); L.every(90, paint);
  return L;
}
