// Every texture of the valley is computed here at start-up: no image files are downloaded.
import * as THREE from 'three';
import { rng } from './noise.js';

function dataTexture(data, size, maxAniso) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

// tileable gradient noise, several octaves, stretched to the full 0…1 range
function periodicFbm(size, basePeriod, octaves, seed) {
  const rnd = rng(seed);
  const out = new Float32Array(size * size);
  let amp = 1;
  for (let o = 0; o < octaves; o++) {
    const P = basePeriod << o;
    if (P > size / 2) break;
    const gx = new Float32Array(P * P), gy = new Float32Array(P * P);
    for (let i = 0; i < P * P; i++) { const a = rnd() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    const cell = size / P;
    for (let y = 0; y < size; y++) {
      const fy = y / cell, y0 = Math.floor(fy), ty = fy - y0, y1 = (y0 + 1) % P;
      const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
      for (let x = 0; x < size; x++) {
        const fx = x / cell, x0 = Math.floor(fx), tx = fx - x0, x1 = (x0 + 1) % P;
        const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
        const a = gx[y0 * P + x0] * tx + gy[y0 * P + x0] * ty;
        const b = gx[y0 * P + x1] * (tx - 1) + gy[y0 * P + x1] * ty;
        const c = gx[y1 * P + x0] * tx + gy[y1 * P + x0] * (ty - 1);
        const d = gx[y1 * P + x1] * (tx - 1) + gy[y1 * P + x1] * (ty - 1);
        const top = a + (b - a) * sx, bot = c + (d - c) * sx;
        out[y * size + x] += amp * (top + (bot - top) * sy);
      }
    }
    amp *= 0.5;
  }
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < out.length; i++) { if (out[i] < mn) mn = out[i]; if (out[i] > mx) mx = out[i]; }
  const k = 1 / (mx - mn);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) * k;
  return out;
}

// R, G, B, A: four independent tileable noises (broad, medium, fine, broad)
function makeNoise(size, aniso) {
  const ch = [periodicFbm(size, 4, 5, 101), periodicFbm(size, 6, 4, 202), periodicFbm(size, 16, 3, 303), periodicFbm(size, 3, 6, 404)];
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(ch[c][i] * 255);
  return dataTexture(data, size, aniso);
}

// Ripples: a sum of sine waves with whole-number wave vectors, so the tile repeats without a seam.
// RG = slope of the surface, B = height, A = a second, coarser height.
function makeRipples(size, aniso) {
  const rnd = rng(77);
  const N = 44;
  const waves = [];
  for (let i = 0; i < N; i++) {
    const mag = 2 + Math.pow(rnd(), 1.6) * 22, ang = rnd() * Math.PI * 2;
    let kx = Math.round(Math.cos(ang) * mag), ky = Math.round(Math.sin(ang) * mag);
    if (kx === 0 && ky === 0) kx = 2;
    const k = Math.hypot(kx, ky);
    waves.push({ kx, ky, a: 1 / Math.pow(k, 1.12), ph: rnd() * Math.PI * 2, low: k < 6 });
  }
  const tabs = waves.map((w) => {
    const sx = new Float32Array(size), cxx = new Float32Array(size), sy = new Float32Array(size), cy = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const ax = 2 * Math.PI * w.kx * i / size + w.ph, ay = 2 * Math.PI * w.ky * i / size;
      sx[i] = Math.sin(ax); cxx[i] = Math.cos(ax); sy[i] = Math.sin(ay); cy[i] = Math.cos(ay);
    }
    return { sx, cx: cxx, sy, cy };
  });
  const H = new Float32Array(size * size), HL = new Float32Array(size * size), DX = new Float32Array(size * size), DY = new Float32Array(size * size);
  for (let n = 0; n < N; n++) {
    const w = waves[n], t = tabs[n];
    for (let y = 0; y < size; y++) {
      const s2 = t.sy[y], c2 = t.cy[y], row = y * size;
      for (let x = 0; x < size; x++) {
        const s = t.sx[x] * c2 + t.cx[x] * s2, c = t.cx[x] * c2 - t.sx[x] * s2;
        H[row + x] += w.a * s;
        if (w.low) HL[row + x] += w.a * s;
        DX[row + x] += w.a * w.kx * c;
        DY[row + x] += w.a * w.ky * c;
      }
    }
  }
  const stat = (a) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; };
  const mh = stat(H), ml = stat(HL), md = Math.max(stat(DX), stat(DY));
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.round((DX[i] / md * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((DY[i] / md * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round((H[i] / mh * 0.5 + 0.5) * 255);
    data[i * 4 + 3] = Math.round((HL[i] / ml * 0.5 + 0.5) * 255);
  }
  return dataTexture(data, size, aniso);
}

// Pebbles and light: tileable cell patterns.
// R = distance to the cell centre, G = a tone per cell, B = distance to the cell border, A = bright net of lines (caustics).
function makeCells(size, aniso) {
  const cells = (G, seed) => {
    const rnd = rng(seed);
    const px = new Float32Array(G * G), py = new Float32Array(G * G), tone = new Float32Array(G * G);
    for (let i = 0; i < G * G; i++) { px[i] = rnd(); py[i] = rnd(); tone[i] = rnd(); }
    const f1 = new Float32Array(size * size), f2 = new Float32Array(size * size), tn = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size * G, v = y / size * G, cu = Math.floor(u), cv = Math.floor(v);
      let a = 9, b = 9, t = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const gu = cu + i, gv = cv + j, id = ((gv + G) % G) * G + ((gu + G) % G);
        const d = Math.hypot(gu + px[id] - u, gv + py[id] - v);
        if (d < a) { b = a; a = d; t = tone[id]; } else if (d < b) b = d;
      }
      f1[y * size + x] = a; f2[y * size + x] = b; tn[y * size + x] = t;
    }
    return { f1, f2, tn };
  };
  const p = cells(13, 505), c = cells(7, 606);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.round(Math.min(1, p.f1[i]) * 255);
    data[i * 4 + 1] = Math.round(p.tn[i] * 255);
    data[i * 4 + 2] = Math.round(Math.min(1, (p.f2[i] - p.f1[i]) * 1.6) * 255);
    const e = Math.max(0, 1 - (c.f2[i] - c.f1[i]) * 3.2);
    data[i * 4 + 3] = Math.round(Math.pow(e, 3) * 255);
  }
  return dataTexture(data, size, aniso);
}

export function makeTextures(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return {
    noise: makeNoise(256, aniso),
    ripples: makeRipples(256, aniso),
    cells: makeCells(256, aniso),
  };
}
