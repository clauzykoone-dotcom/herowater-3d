// The valley as plain functions of (x, z): ground height, the stream, its seven cascades and the pool.
// Everything else (terrain mesh, water, grass, trees, rocks, camera path) asks this file where things are.
//
// Axes: +Y up, the stream runs towards +Z, the camera mostly looks up the valley (towards -Z).
// Units are metres. The surface of the pool is y = 0.
import { makeSimplex, fbm, ridged, clamp, lerp, smoothstep } from './noise.js';

const nA = makeSimplex(1107), nB = makeSimplex(2203), nC = makeSimplex(3301);

// —— the seven cascades: №1 is the highest, №7 falls into the pool ——
export const CASCADES = [
  { z: -93.0, drop: 1.25 }, { z: -80.0, drop: 1.15 }, { z: -66.5, drop: 1.40 }, { z: -53.0, drop: 1.50 },
  { z: -40.5, drop: 1.20 }, { z: -27.0, drop: 1.30 }, { z: -14.5, drop: 1.45 },
];
const FACE = 0.9;          // half length of a cascade face
const Z_TOP = -99;         // upstream of this the valley floor climbs towards the mountains
const Z_MOUTH = 1;         // the stream ends here and the pool begins
export const LAKE = { x: 2, z: 33, rx: 60, rz: 42 };
const CARVE = 13;          // how far from the water the banks are shaped by the stream

const rise = (z) => {
  if (z >= Z_TOP) return 0;
  const d = Z_TOP - z;
  return 0.004 * d + 0.000012 * d * d;
};

// water surface along the stream: level pools, and at each cascade a short fall —
// the water bends over the lip slowly and comes down steeply
function levelRaw(z) {
  let w = 0;
  for (let i = 0; i < 7; i++) {
    const c = CASCADES[i];
    if (z >= c.z + FACE) continue;
    if (z <= c.z - FACE) { w += c.drop; continue; }
    const u = Math.pow((z - c.z + FACE) / (2 * FACE), 1.45);
    w += c.drop * (1 - u * u * (3 - 2 * u));
  }
  return w + rise(z);
}
// the lip of a cascade is not a ruler-straight line
export const lipShift = (x) => 0.55 * Math.sin(x * 0.83 + 1.3) + 0.3 * Math.sin(x * 2.1 + 0.4) + 0.14 * Math.sin(x * 4.7 + 2.2);
export const level = (x, z) => levelRaw(z + lipShift(x));
export const levelAt = levelRaw;

// The valley floor comes down from the upper valley to the pool as one smooth ramp; only the stream itself
// goes down in steps, so every pool is cut a little into the slope and its banks stand above the water.
const DROP_SUM = CASCADES.reduce((s, c) => s + c.drop, 0);
function floorLevel(z) {
  const r = clamp((z + 99) / 108);
  const f = r - Math.sin(2 * Math.PI * r) / (2 * Math.PI) * 0.8;
  return DROP_SUM * (1 - f) + rise(z);
}

// —— centre line of the stream ——
export function cx(z) {
  const far1 = smoothstep(-130, -360, z), far2 = smoothstep(-320, -1000, z);
  return 6.5 * Math.sin(z / 36 + 0.4) + 2.6 * Math.sin(z / 15.5 + 2.0)
    + far1 * 34 * Math.sin((z + 130) / 105)
    + far2 * 90 * Math.sin(z / 330 + 1.0);
}
const cxd = (z) => cx(z + 0.5) - cx(z - 0.5);
// the valley itself follows only the large bends
function axis(z) {
  const far1 = smoothstep(-130, -360, z), far2 = smoothstep(-320, -1000, z);
  return far1 * 29 * Math.sin((z + 130) / 105) + far2 * 90 * Math.sin(z / 330 + 1.0);
}

const gauss = (d, s) => Math.exp(-(d * d) / (2 * s * s));

// half width of the water
export function halfWidth(z) {
  let w = 3.0;
  for (let i = 0; i < 7; i++) {
    const d = z - CASCADES[i].z;
    if (d > -8 && d < 16) w += -0.55 * gauss(d, 1.6) + 1.5 * gauss(d - 4.5, 2.4);
  }
  w += 3.8 * gauss(z + 128, 26);                       // the broad calm reach above the first cascade
  if (z < -200) w += Math.min(7, (-200 - z) * 0.006);  // far away the river is wider, so it still reads
  return w;
}
const plunge = (z) => {
  let p = 0;
  for (let i = 0; i < 7; i++) { const d = z - CASCADES[i].z - 3.2; if (d > -8 && d < 9) p += gauss(d, 2.2); }
  return p;
};
// 0 above the first cascade … 1 below the seventh: the water gets clearer step by step
export function clarity(z) {
  let c = 0;
  for (let i = 0; i < 7; i++) c += smoothstep(CASCADES[i].z - 0.6, CASCADES[i].z + 2.6, z);
  return c / 7;
}
// how steeply the water falls here (0 level … 1 on a cascade face)
export function faceAmount(x, z) {
  const zz = z + lipShift(x);
  return clamp((levelRaw(zz - 0.12) - levelRaw(zz + 0.12)) / 0.24 / 0.9);
}
// white water below a cascade, fading downstream
export function foamBelow(x, z) {
  const zz = z + lipShift(x);
  let f = 0;
  for (let i = 0; i < 7; i++) {
    const d = zz - CASCADES[i].z - FACE * 0.55;
    if (d > 0 && d < 14) f = Math.max(f, Math.exp(-d / 2.8));
  }
  return f;
}
export function flowSpeed(z) {
  let face = 0, base = 0;
  for (let i = 0; i < 7; i++) {
    const d = z - CASCADES[i].z;
    if (d > -FACE * 1.6 && d < FACE) face = Math.max(face, 1 - Math.abs(d / (FACE * 1.6)));
    if (d >= FACE && d < 12) base = Math.max(base, Math.exp(-(d - FACE) / 3));
  }
  return 0.34 * (3.2 / halfWidth(z)) + 2.3 * face + 0.8 * base;
}

// —— shoreline ——
function lakeDist(x, z) {
  const px = (x - LAKE.x) / LAKE.rx, pz = (z - LAKE.z) / LAKE.rz;
  const r = Math.hypot(px, pz) + 1e-6;
  const th = Math.atan2(pz, px);
  const wob = 1 + 0.10 * Math.sin(2 * th + 0.8) + 0.07 * Math.sin(3 * th + 2.6) + 0.045 * Math.sin(5 * th + 1.1) + 0.03 * Math.sin(8 * th + 4.0);
  const c = px / r;
  return (r - wob) * lerp(LAKE.rz, LAKE.rx, c * c);
}

// What depends on z alone is remembered for the last z asked: the meshes are built row by row,
// so most questions about a row are answered from here.
let _z = NaN, _zcx = 0, _zk = 1, _zhw = 3, _zax = 0, _zfh = 34, _zfloor = 0;
function row(z) {
  if (z === _z) return;
  _z = z;
  _zcx = cx(z);
  const s = cxd(z);
  _zk = Math.sqrt(1 + s * s);
  _zhw = halfWidth(z);
  _zax = axis(z);
  _zfh = 34 + 50 * smoothstep(-70, 6, z) + 12 * nB(z / 170, 3.7);
  _zfloor = floorLevel(z);
}

let _mix = 1, _hw = 3;   // set by shoreDist: 1 = the stream decides, 0 = the pool decides
const FAR_SHORE = 34;    // "far from any water": beyond this the exact distance does not matter to anyone
// signed distance to the water's edge: negative in the water
export function shoreDist(x, z) {
  row(z);
  const hw = _zhw;
  _hw = hw;
  let ds = Math.abs(x - _zcx) / _zk - hw;
  if (ds > FAR_SHORE && (z < -70 || Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) > 1.8)) { _mix = 1; return FAR_SHORE; }
  if (ds < 30) ds -= 0.42 * nB(x * 0.16, z * 0.16) * smoothstep(-260, -200, z);
  if (z < -70) {
    _mix = 1;
    return z < -450 ? ds + (-450 - z) * 0.09 : ds;   // far up the valley the channel closes: the river is lost in the haze there
  }
  if (z > Z_MOUTH) ds += (z - Z_MOUTH) * 1.15;
  let dk = lakeDist(x, z);
  if (dk < 30) dk -= 1.1 * nB(x * 0.09 + 7.7, z * 0.09);
  const k = 5;
  const h = clamp(0.5 + 0.5 * (dk - ds) / k);
  _mix = h;
  return lerp(dk, ds, h) - k * h * (1 - h);
}

// —— the land without the stream ——
export function groundBase(x, z) {
  row(z);
  const u = x - _zax, au = Math.abs(u);
  const F = _zfh + (u < 0 ? 5 : 0);   // half width of the flat valley floor
  const t = Math.max(0, au - F);
  const wallRaw = (t * t) / (t + 85) * (u < 0 ? 0.50 : 0.40);
  const wall = 150 * (1 - Math.exp(-wallRaw / 150));
  const D = Math.hypot(x, z + 40);
  // fewer octaves far away: the mesh is coarse there and fine noise would only make spikes
  const hills = fbm(nA, x / 210 + 3.1, z / 210 - 1.7, D < 500 ? 4 : D < 1100 ? 3 : 2)
    * (0.45 + Math.min(t, 420) * 0.15) * (1 - 0.6 * smoothstep(900, 2200, D));
  const open = smoothstep(-2100, -1250, z);
  const Fw = F + 240 * smoothstep(-220, -1200, z);   // the valley widens up-river, so its head is a broad notch
  const corridor = lerp(1, smoothstep(Fw * 0.8, Fw + 560, au), open);
  const m = smoothstep(320, 1900, D) * corridor;
  let mount = 0;
  if (m > 0.001) {
    // broad green massifs with a few crests: old, rounded mountains
    const broad = fbm(nC, x / 1700 + 0.7, z / 1700 + 2.2, 3) * 0.5 + 0.5;
    const crest = ridged(nC, x / 1150 + 4.1, z / 1150 - 1.3, 3);
    mount = ((broad * 0.55 + crest * 0.45 * (0.4 + 0.6 * broad)) * 340 + 60) * m;
  }
  const micro = D < 700 ? fbm(nB, x / 29, z / 29, 3) * 0.5 * smoothstep(0, 26, au) : 0;
  return _zfloor + 1.15 + wall + hills + mount + micro;
}

// —— the land as it is: ground, banks and the bed under the water ——
export function height(x, z) {
  const g = groundBase(x, z);
  const sd = shoreDist(x, z);
  if (sd >= CARVE) return g;
  const W = level(x, z);
  if (sd <= 0) {
    const L = lerp(24, _hw, _mix);
    const dm = lerp(4.2, 0.62 + 0.55 * plunge(z) + 0.5 * gauss(z + 128, 26), _mix);
    const q = 1 - Math.min(-sd / L, 1);
    return W - dm * (1 - q * q);
  }
  const bank = W + 0.6 * (1 - Math.exp(-sd / 1.4)) + 0.022 * sd;
  return lerp(bank, g, smoothstep(0, CARVE, sd));
}
// where forest stands on the valley sides (0 … 1)
export function forestMask(x, z) {
  row(z);
  const u = x - _zax, t = Math.abs(u) - _zfh - (u < 0 ? 5 : 0);
  if (t < 8) return 0;
  const n = fbm(nC, x / 250 + 5.2, z / 250 - 3.3, 3);
  return smoothstep(0.0, 0.3, n + (u < 0 ? 0.24 : -0.06)) * smoothstep(8, 46, t);
}
// how rocky the ground is at a cascade (0 … 1)
export function ledge(x, z) {
  let r = 0;
  for (let i = 0; i < 7; i++) { const d = z - CASCADES[i].z; if (d > -7 && d < 8) r = Math.max(r, gauss(d - 0.3, 2.1)); }
  if (r < 0.01) return 0;
  row(z);
  const dl = Math.abs(x - _zcx) / _zk - _zhw;
  return r * (1 - smoothstep(1.2, 6.5, dl));
}

export const cascadeTop = (k) => { let w = 0; for (let i = k; i < 7; i++) w += CASCADES[i].drop; return w; };   // k = 0…6
export const cascadeBottom = (k) => cascadeTop(k) - CASCADES[k].drop;
export { clamp, lerp, smoothstep };
