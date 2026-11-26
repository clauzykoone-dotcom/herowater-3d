// The journey: the scroll position becomes a place in the valley.
//   0      above the wide valley, looking up the river
//   1…7    low over the stream, just below cascade №1 … №7
//   8      close to the water at the membrane
//   9…12   the calm pool (products, instalments, service, contact)
// Everything is a pure function of the (smoothed) scroll position, so the page can be scrolled both ways.
import * as THREE from 'three';
import { CASCADES, cx, cascadeTop, cascadeBottom, clamp, lerp, smoothstep } from './world.js';

const IDS = ['top', 'shat', 'membran', 'buteegdehuun', 'lizing', 'uilchilgee', 'holboo'];
export const SHEET_Z = 3.2;              // where the membrane sheet stands, just inside the pool
const HOLD = 0.4;                        // rest before the first and after the last cascade, in "stage" units
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

// camera places; `tall` = portrait screens, where the text panel sits at the bottom
function makeKeys(tall) {
  const K = [];
  const add = (p, q, fx, fy, veil = 0) => K.push({ p: new THREE.Vector3(...p), q: new THREE.Vector3(...q), fx, fy, veil });
  const top = cascadeTop(0);
  add([cx(-84) + 1.6, top + 5.6, -84], [cx(-150), top + 1.0, -150], tall ? 0.5 : 0.58, tall ? 0.70 : 0.5);
  for (let k = 0; k < 7; k++) {
    const c = CASCADES[k], zc = c.z + (tall ? 10.0 : 9.5);
    add([cx(zc) + 1.0, cascadeBottom(k) + (tall ? 2.9 : 2.5), zc], [cx(c.z - 1), cascadeTop(k) - 0.45, c.z - 1], tall ? 0.5 : 0.64, tall ? 0.35 : 0.56);
  }
  const sx = cx(SHEET_Z);
  if (tall) add([sx + 1.15, 0.66, SHEET_Z + 1.85], [sx - 0.05, 0.16, SHEET_Z - 0.1], 0.5, 0.38);
  else add([sx + 1.95, 0.66, SHEET_Z + 1.55], [sx - 0.15, 0.15, SHEET_Z - 0.1], 0.31, 0.56);
  add([sx + 1.0, 1.9, 26], [cx(-40), 4.2, -40], tall ? 0.5 : 0.68, tall ? 0.34 : 0.50, 1);
  add([sx + 8.0, 1.5, 21], [sx - 12, 0.6, -16], tall ? 0.5 : 0.32, tall ? 0.36 : 0.50, 1);
  add([sx - 5.0, 3.2, 30], [cx(-45), 5.0, -45], tall ? 0.5 : 0.66, tall ? 0.34 : 0.50, 1);
  add([sx + 2.0, 1.25, 34], [cx(-40), 6.5, -40], tall ? 0.5 : 0.34, tall ? 0.36 : 0.50, 0.75);
  return K;
}

function catmull(a, b, c, d, t, out) {
  const t2 = t * t, t3 = t2 * t;
  out.x = 0.5 * (2 * b.x + (c.x - a.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (3 * b.x - a.x - 3 * c.x + d.x) * t3);
  out.y = 0.5 * (2 * b.y + (c.y - a.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (3 * b.y - a.y - 3 * c.y + d.y) * t3);
  out.z = 0.5 * (2 * b.z + (c.z - a.z) * t + (2 * a.z - 5 * b.z + 4 * c.z - d.z) * t2 + (3 * b.z - a.z - 3 * c.z + d.z) * t3);
  return out;
}

export function makeJourney({ camera, canvas, stagesUI, marks, veil, motion, invalidate }) {
  const els = IDS.map((id) => document.getElementById(id));
  const view = { w: 1, h: 1 };
  let keys = makeKeys(false), tall = false;
  let stops = [{ y: 0, T: 0 }, { y: 1, T: 12 }];   // scroll position → place
  let pin = { top: 0, len: 1 };                     // the pinned stretch of the stages section
  let tops = [0, 0, 0, 0, 0, 0, 0];

  // —— layout: read once per resize, never during scroll ——
  function measure() {
    view.w = canvas.clientWidth || window.innerWidth;
    view.h = canvas.clientHeight || window.innerHeight;
    const nowTall = view.w / view.h < 0.9;
    if (nowTall !== tall || !keys) { tall = nowTall; keys = makeKeys(tall); }
    const sy0 = window.scrollY, vh = window.innerHeight;
    const r = els.map((el) => { const b = el.getBoundingClientRect(); return { top: b.top + sy0, h: b.height }; });
    tops = r.map((s) => s.top);
    const maxY = Math.max(1, document.documentElement.scrollHeight - vh);
    const pinLen = (i) => {
      const inner = els[i].querySelector('.pin__inner');
      return inner && getComputedStyle(inner).position === 'sticky' ? Math.max(0, r[i].h - inner.offsetHeight) : 0;
    };
    const d2 = pinLen(1), d3 = pinLen(2);
    pin = { top: r[1].top, len: d2 };
    stops = [{ y: 0, T: 0 }, { y: r[1].top, T: 1 }];
    if (d2 > 0) stops.push({ y: r[1].top + d2, T: 7 });
    stops.push({ y: r[2].top, T: 8 });
    if (d3 > 0) stops.push({ y: r[2].top + d3, T: 8 });
    stops.push({ y: r[3].top, T: 9 }, { y: r[4].top, T: 10 }, { y: r[5].top, T: 11 }, { y: Math.max(maxY, r[5].top + 1), T: 12 });
    snap = true;
    invalidate();
  }

  // place on the journey for a scroll position
  function placeOf(y) {
    if (pin.len > 0 && y >= pin.top && y <= pin.top + pin.len) {
      const u = (y - pin.top) / pin.len * (6 + 2 * HOLD);
      if (u <= HOLD) return 1;
      const v = Math.min(6, u - HOLD), i = Math.min(5, Math.floor(v));
      return 1 + i + smoothstep(0.1, 0.9, v - i);
    }
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i], b = stops[i + 1];
      if (y <= b.y || i === stops.length - 2) {
        const f = clamp((y - a.y) / Math.max(1, b.y - a.y));
        return lerp(a.T, b.T, f * f * (3 - 2 * f));
      }
    }
    return 12;
  }
  // scroll position at which cascade k (1…7) is reached
  const scrollOfStage = (k) => pin.top + pin.len * (HOLD + (k - 1)) / (6 + 2 * HOLD);

  const P = { p: new THREE.Vector3(), q: new THREE.Vector3(), fx: 0.5, fy: 0.5, veil: 0 };
  function poseAt(T) {
    const n = keys.length - 1;
    const t = clamp(T, 0, n), i = Math.min(n - 1, Math.floor(t)), f = t - i;
    const a = keys[Math.max(0, i - 1)], b = keys[i], c = keys[i + 1], d = keys[Math.min(n, i + 2)];
    catmull(a.p, b.p, c.p, d.p, f, P.p);
    catmull(a.q, b.q, c.q, d.q, f, P.q);
    const s = f * f * (3 - 2 * f);
    P.fx = lerp(b.fx, c.fx, s); P.fy = lerp(b.fy, c.fy, s); P.veil = lerp(b.veil, c.veil, s);
    return P;
  }

  // —— №1…№7 markers ——
  const markEls = [], anchors = [];
  for (let k = 1; k <= 7; k++) {
    const c = CASCADES[k - 1];
    anchors.push(new THREE.Vector3(cx(c.z), cascadeTop(k - 1) + 0.55, c.z - 0.6));
    const el = document.createElement('div');
    el.className = 'mk'; el.textContent = '№' + k; el.dataset.stage = String(k);
    marks.appendChild(el); markEls.push(el);
    stagesUI.bind(el, k);
  }
  stagesUI.addMarkers(markEls);
  const markState = markEls.map(() => ({ a: -1 }));

  stagesUI.setPickHandler((k) => {
    if (!motion) { invalidate(); return; }
    if (pin.len > 0) window.scrollTo({ top: scrollOfStage(k), behavior: 'smooth' });
  });

  // —— pointer: the view leans a little towards the cursor ——
  let mx = 0, my = 0, lx = 0, ly = 0;
  if (motion && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    window.addEventListener('pointermove', (e) => {
      mx = (e.clientX / window.innerWidth) * 2 - 1;
      my = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });
  }

  let scrollY = window.scrollY;
  window.addEventListener('scroll', () => { scrollY = window.scrollY; if (!motion) invalidate(); }, { passive: true });

  let sy = scrollY, snap = true, place = 0, lastStage = -1, lastVeil = -1, marksOn = null;
  const _v = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _f = new THREE.Vector3();

  function update(t, dt) {
    let T;
    if (motion) {
      sy = snap ? scrollY : damp(sy, scrollY, 5.2, dt);
      if (Math.abs(sy - scrollY) < 0.4) sy = scrollY;
      T = placeOf(sy);
    } else {
      // still views: one picture per section; inside the stages section the chosen cascade
      const mid = scrollY + window.innerHeight * 0.5;
      let i = 0;
      for (let k = 1; k < tops.length; k++) if (mid >= tops[k]) i = k;
      T = [0, stagesUI.active() || 7, 8, 9, 10, 11, 12][i];
    }
    snap = false;
    place = T;
    const pose = poseAt(T);

    // camera
    _q.copy(pose.q);
    if (motion) {
      lx = damp(lx, mx, 2.2, dt); ly = damp(ly, my, 2.2, dt);
      _f.subVectors(pose.q, pose.p);
      const dist = _f.length();
      _r.set(-_f.z, 0, _f.x).normalize();
      const sway = Math.sin(t * 0.21) * 0.004;
      _q.addScaledVector(_r, dist * (lx * 0.014 + sway));
      _q.y += dist * (-ly * 0.008 + Math.sin(t * 0.17 + 1.3) * 0.002);
    }
    camera.position.copy(pose.p);
    camera.up.set(0, 1, 0);
    camera.lookAt(_q);
    camera.setViewOffset(view.w, view.h, (0.5 - pose.fx) * view.w, (0.5 - pose.fy) * view.h, view.w, view.h);
    camera.updateMatrixWorld();

    // list ↔ cascades
    const st = T > 0.55 && T < 7.45 ? clamp(Math.round(T), 1, 7) : 0;
    if (st !== lastStage) { lastStage = st; stagesUI.setScrollStage(st); }

    // dimming behind the content cards
    if (veil && Math.abs(pose.veil - lastVeil) > 0.004) { lastVeil = pose.veil; veil.style.opacity = pose.veil.toFixed(3); }

    // markers
    const ma = smoothstep(0.35, 0.9, T) * (1 - smoothstep(7.25, 7.8, T));
    const on = ma > 0.01;
    if (on !== marksOn) { marksOn = on; marks.classList.toggle('is-off', ma < 0.5); }
    const active = stagesUI.active();
    for (let k = 0; k < 7; k++) {
      const el = markEls[k], ms = markState[k];
      let a = 0, x = 0, y = 0, s = 1;
      if (on) {
        _v.copy(anchors[k]);
        const dist = _v.distanceTo(camera.position);
        _v.project(camera);
        if (_v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.2) {
          x = (_v.x * 0.5 + 0.5) * view.w; y = (-_v.y * 0.5 + 0.5) * view.h;
          s = clamp(13 / dist, 0.46, 1) * (k + 1 === active ? 1.12 : 1);
          a = ma * (1 - 0.55 * smoothstep(22, 80, dist)) * (1 - smoothstep(110, 170, dist)) * smoothstep(3.0, 5.5, dist);
          if (k + 1 === active) a = Math.max(a, ma * 0.95);
        }
      }
      if (a < 0.01) {
        if (ms.a !== 0) { ms.a = 0; el.style.opacity = '0'; el.style.visibility = 'hidden'; }
        continue;
      }
      if (ms.a <= 0) el.style.visibility = 'visible';
      if (Math.abs(a - ms.a) > 0.01) { ms.a = a; el.style.opacity = a.toFixed(2); }
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(3)})`;
      el.style.zIndex = String(10 + k + (k + 1 === active ? 20 : 0));   // nearer cascades on top
    }
    return { T, settled: !motion || sy === scrollY };
  }

  return {
    measure, update,
    get place() { return place; }, get view() { return view; }, get tall() { return tall; },
    // where the camera stands at place T (for checks)
    sample(T) { const p = poseAt(T); return { x: p.p.x, y: p.p.y, z: p.p.z, tx: p.q.x, ty: p.q.y, tz: p.q.z }; },
  };
}
