// Trees: larch forest on the valley sides (thicker on the shady side, as on a Mongolian summer hillside),
// birch on the meadow, willow and low bushes along the stream and around the pool.
// The broad-leaved ones wear their foliage as many small cards of leaves that tremble in the breeze;
// every kind is a handful of instanced meshes.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng, makeSimplex } from './noise.js';
import { LAKE, cx, halfWidth, height, groundBase, shoreDist, forestMask } from './world.js';

// —— geometry helpers ——
function mergeParts(parts) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.geo.attributes.position.count; ni += p.geo.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), tree = new Float32Array(nv * 3), card = new Float32Array(nv * 4);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const p of parts) {
    const g = p.geo, n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    if (g.attributes.card) card.set(g.attributes.card.array, vo * 4);
    const sh = g.attributes.shade;
    for (let i = 0; i < n; i++) {
      const y = g.attributes.position.getY(i);
      tree[(vo + i) * 3] = p.kind;
      tree[(vo + i) * 3 + 1] = sh ? sh.getX(i) : p.shade ? p.shade(g.attributes.position.getX(i), y, g.attributes.position.getZ(i)) : 1;
      tree[(vo + i) * 3 + 2] = y;
    }
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    vo += n; io += g.index.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('aTree', new THREE.BufferAttribute(tree, 3));   // kind (0 dark bark, 0.25 pale bark, 0.75 inside of a crown, 1 leaves), shade, height in the tree (0…1)
  out.setAttribute('aCard', new THREE.BufferAttribute(card, 4));   // leaf card: u, v, its own time, 1 (all 0 elsewhere)
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// a limb from a to b, thinner at b
function limb(a, b, r0, r1, sides = 5) {
  const dir = new THREE.Vector3().subVectors(b, a), len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// the dark inside of a crown: one soft irregular clump
function clump(c, n, seg) {
  const g = new THREE.SphereGeometry(1, seg, Math.max(4, seg - 2));
  const p = g.attributes.position, nrm = g.attributes.normal;
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
    const k = (1 + 0.24 * n(x * 1.9 + c.x * 9, z * 1.9 + y * 1.5) + 0.10 * n(x * 4.5 + 3, y * 4.5 + z * 4.5)) * 0.80;
    p.setXYZ(v, c.x + x * c.rx * k, c.y + y * c.ry * k, c.z + z * c.rz * k);
    nrm.setXYZ(v, x, y, z);
  }
  return g;
}

// leaf cards: small squares of foliage standing all over the crowns
function leafCards(crowns, count, size, rnd, mid) {
  const pos = new Float32Array(count * 12), nor = new Float32Array(count * 12), card = new Float32Array(count * 16), shade = new Float32Array(count * 4);
  const idx = new Uint16Array(count * 6);
  const total = crowns.reduce((s, c) => s + c.w, 0);
  let ext = 0.01;
  for (const c of crowns) ext = Math.max(ext, Math.hypot(c.x, c.z) + c.rx, Math.abs(c.y - mid.y) + c.ry);
  const n = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), r = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    let pick = rnd() * total, c = crowns[0];
    for (const k of crowns) { pick -= k.w; if (pick <= 0) { c = k; break; } }
    // a point on the crown, mostly near its surface, few underneath
    const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const dx = s * Math.cos(th), dz = s * Math.sin(th);
    let dy = u;
    if (dy < -0.3) dy = -0.3 + (dy + 0.3) * 0.35;
    const rr = 0.74 + 0.38 * rnd();
    const px = c.x + dx * c.rx * rr, py = c.y + dy * c.ry * rr - (c.droop || 0) * Math.max(0, -dy + 0.2) * rnd(), pz = c.z + dz * c.rz * rr;
    // it faces outwards and a little up, never quite the same way as its neighbour
    n.set(dx + (rnd() - 0.5) * 1.3, dy * 0.8 + 0.35 + (rnd() - 0.5) * 1.1, dz + (rnd() - 0.5) * 1.3).normalize();
    r.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5);
    t1.crossVectors(n, r).normalize();
    t2.crossVectors(n, t1);
    const h = size * (0.72 + 0.56 * rnd());
    // lit as part of the whole crown, not as a flat square
    const lx = px - mid.x, ly = (py - mid.y) * 1.15, lz = pz - mid.z, ll = Math.hypot(lx, ly, lz) || 1;
    const depth = Math.min(1, Math.hypot(px - mid.x, (py - mid.y) * 1.1, pz - mid.z) / ext);
    const sh = 0.46 + 0.54 * Math.min(1, depth * 0.72 + Math.max(0, (py - mid.y) / ext) * 0.5);
    const q = Math.floor(rnd() * 4), u0 = (q % 2) * 0.5 + 0.004, v0 = Math.floor(q / 2) * 0.5 + 0.004, ph = rnd();
    const corners = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    for (let k = 0; k < 4; k++) {
      const [a, b, cu, cv] = corners[k], o = (i * 4 + k) * 3, f = (i * 4 + k) * 4;
      pos[o] = px + (t1.x * a + t2.x * b) * h; pos[o + 1] = py + (t1.y * a + t2.y * b) * h; pos[o + 2] = pz + (t1.z * a + t2.z * b) * h;
      nor[o] = lx / ll; nor[o + 1] = ly / ll; nor[o + 2] = lz / ll;
      card[f] = u0 + cu * 0.492; card[f + 1] = v0 + cv * 0.492; card[f + 2] = ph; card[f + 3] = 1;
      shade[i * 4 + k] = sh;
    }
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('card', new THREE.BufferAttribute(card, 4));
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// a larch: a thin trunk and tiers of drooping branches; the unit tree is 1 high
function coniferGeometry(tiers, radial, seed) {
  const ph = rng(seed)() * 6.283;
  const parts = [];
  parts.push({ geo: new THREE.CylinderGeometry(0.010, 0.034, 0.9, 5, 1, true).translate(0, 0.45, 0), kind: 0 });
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y0 = 0.20 + f * 0.56, h = 0.30 - f * 0.08, r = 0.215 - f * 0.150;
    const g = new THREE.ConeGeometry(r, h, radial, 2, true);
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) {
      let x = p.getX(v), y = p.getY(v) + h / 2, z = p.getZ(v);
      const rr = Math.hypot(x, z);
      if (rr > 1e-4) {
        // ragged skirt: every other branch reaches further and hangs lower
        const a = Math.atan2(z, x), k = 1 + 0.22 * Math.sin(a * radial * 0.5 + i * 1.7) + 0.07 * Math.sin(a * 2 + ph + i * 2.3);
        x *= k; z *= k;
        y -= (rr / r) * 0.035 * (1 + Math.sin(a * 3 + i));
      }
      p.setXYZ(v, x, y + y0, z);
    }
    // normals of a soft cone around the trunk rather than of each facet: the tree is lit as one volume
    const nrm = g.attributes.normal;
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), z = p.getZ(v), l = Math.hypot(x, z);
      if (l > 1e-4) nrm.setXYZ(v, x / l * 0.86, 0.5, z / l * 0.86); else nrm.setXYZ(v, 0, 1, 0);
    }
    const yTop = y0 + h;
    parts.push({ geo: g, kind: 1, shade: (x, y, z) => 0.50 + 0.50 * Math.min(1, Math.hypot(x, z) / r) * (0.75 + 0.25 * (1 - (yTop - y) / h)) });
  }
  return mergeParts(parts);
}

// a birch (tall, pale trunk, a light airy crown) or a willow (low and broad, its outer twigs hanging)
function broadleafGeometry(form, cards, seg, seed) {
  const rnd = rng(seed);
  const n = makeSimplex(seed);
  const willow = form === 'willow';
  const parts = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const fork = willow ? 0.26 : 0.40;
  parts.push({ geo: limb(V(0, 0, 0), V(0.012, fork, -0.008), willow ? 0.036 : 0.026, willow ? 0.026 : 0.017, 6), kind: willow ? 0 : 0.25 });
  // the crowns: one in the middle, others around and above it
  const crowns = [];
  if (willow) {
    crowns.push({ x: 0, y: 0.58, z: 0, rx: 0.30, ry: 0.20, rz: 0.30, w: 3.0, droop: 0.16 });
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + rnd() * 0.9, d = 0.20 + rnd() * 0.10;
      crowns.push({ x: Math.cos(a) * d, y: 0.46 + rnd() * 0.10, z: Math.sin(a) * d, rx: 0.19, ry: 0.15, rz: 0.19, w: 1.5, droop: 0.20 });
    }
    crowns.push({ x: 0.03, y: 0.76, z: -0.02, rx: 0.18, ry: 0.13, rz: 0.18, w: 1.2, droop: 0.05 });
  } else {
    crowns.push({ x: 0, y: 0.64, z: 0, rx: 0.20, ry: 0.20, rz: 0.20, w: 2.6, droop: 0.04 });
    for (let i = 0; i < 3; i++) {
      const a = i * 2.09 + rnd() * 0.8, d = 0.13 + rnd() * 0.07;
      crowns.push({ x: Math.cos(a) * d, y: 0.50 + rnd() * 0.10, z: Math.sin(a) * d, rx: 0.14, ry: 0.13, rz: 0.14, w: 1.3, droop: 0.08 });
    }
    crowns.push({ x: -0.02, y: 0.85, z: 0.02, rx: 0.12, ry: 0.13, rz: 0.12, w: 1.2, droop: 0 });
  }
  const mid = { x: 0, y: willow ? 0.56 : 0.66, z: 0 };
  // limbs reach from the fork into the crowns
  for (let i = 1; i < crowns.length; i++) {
    const c = crowns[i];
    parts.push({ geo: limb(V(0.012, fork - 0.02, -0.008), V(c.x * 0.8, c.y - c.ry * 0.2, c.z * 0.8), 0.014, 0.006, 4), kind: willow ? 0 : 0.25 });
  }
  for (const c of crowns) {
    parts.push({ geo: clump(c, n, seg), kind: 0.75, shade: (x, y, z) => 0.30 + 0.34 * Math.min(1, Math.max(0, (y - mid.y + 0.2) / 0.5)) });
  }
  parts.push({ geo: leafCards(crowns, cards, willow ? 0.105 : 0.088, rnd, mid), kind: 1 });
  return mergeParts(parts);
}

// a low bush of the stream bank; the unit bush is 1 high
function bushGeometry(cards, seg, seed) {
  const rnd = rng(seed);
  const n = makeSimplex(seed);
  const crowns = [
    { x: 0, y: 0.46, z: 0, rx: 0.52, ry: 0.42, rz: 0.52, w: 3, droop: 0.08 },
    { x: 0.30, y: 0.34, z: 0.16, rx: 0.34, ry: 0.30, rz: 0.34, w: 1.4, droop: 0.06 },
    { x: -0.26, y: 0.36, z: -0.22, rx: 0.36, ry: 0.32, rz: 0.36, w: 1.5, droop: 0.06 },
  ];
  const mid = { x: 0, y: 0.34, z: 0 };
  const parts = [];
  for (const c of crowns) parts.push({ geo: clump(c, n, seg), kind: 0.75, shade: (x, y) => 0.28 + 0.36 * Math.min(1, Math.max(0, y / 0.7)) });
  parts.push({ geo: leafCards(crowns, cards, 0.20, rnd, mid), kind: 1 });
  return mergeParts(parts);
}

// —— where the trees stand ——
function placeTrees(amount) {
  const rnd = rng(8080);
  const conifers = [], birches = [], willows = [], bushes = [];
  const leafy = (t, sd) => (sd < 11 && rnd() < 0.8 ? willows : birches).push(t);
  const slopeOk = (x, z) => {
    const h = groundBase(x, z), dx = groundBase(x + 3, z) - h, dz = groundBase(x, z + 3) - h;
    return dx * dx + dz * dz < 9 * 0.62;
  };
  // forest on the valley sides; sparser in the distance, where a tree is a few pixels
  for (let z = -1500; z < 150; z += 9) {
    for (let x = -760; x < 760; x += 9) {
      const px = x + (rnd() - 0.5) * 8, pz = z + (rnd() - 0.5) * 8;
      const far = Math.hypot(px, pz + 60);
      const keep = far < 260 ? 0.9 : far < 520 ? 0.5 : far < 900 ? 0.24 : 0.12;
      if (rnd() > keep * amount) continue;
      const m = forestMask(px, pz);
      if (m < 0.06 || rnd() > m * 0.95) continue;
      if (!slopeOk(px, pz)) continue;
      const y = groundBase(px, pz);
      if (y > 300) continue;
      const big = far < 260 ? 1 : far < 520 ? 1.25 : 1.6;
      conifers.push({ x: px, y, z: pz, h: (8 + rnd() * 8) * big, w: (0.85 + rnd() * 0.4) * big, far, tone: rnd() });
    }
  }
  // willow and birch along the stream
  for (let z = -340; z < -10; z += 5 + rnd() * 9) {
    for (const sgn of [-1, 1]) {
      if (rnd() < 0.5) continue;
      const n = 1 + Math.floor(rnd() * rnd() * 3.2);
      const base = halfWidth(z) + (z > -112 ? 15 : 7) + rnd() * 17;
      for (let i = 0; i < n; i++) {
        const pz = z + (rnd() - 0.5) * 7, px = cx(pz) + sgn * (base + (rnd() - 0.5) * 6);
        const sd = shoreDist(px, pz);
        if (sd < 3.5) continue;
        leafy({ x: px, y: height(px, pz), z: pz, h: 5.5 + rnd() * 5.5, w: 0.9 + rnd() * 0.5, far: 0, tone: rnd() }, sd);
      }
    }
  }
  // around the pool
  for (let i = 0; i < 46 * amount; i++) {
    const a = Math.PI * (0.62 + rnd() * 1.76), r = 1.14 + rnd() * 0.5;
    const px = LAKE.x + Math.cos(a) * LAKE.rx * r, pz = LAKE.z + Math.sin(a) * LAKE.rz * r;
    const sd = shoreDist(px, pz);
    if (pz > 70 || sd < 5 || (Math.abs(px - cx(pz)) < 20 && pz < 12)) continue;
    leafy({ x: px, y: height(px, pz), z: pz, h: 5 + rnd() * 6, w: 0.9 + rnd() * 0.5, far: 0, tone: rnd() }, sd);
  }
  // a few alone on the meadow
  for (let i = 0; i < 40 * amount; i++) {
    const pz = -300 + rnd() * 330, px = cx(pz) + (rnd() < 0.5 ? -1 : 1) * (28 + rnd() * 90);
    if (shoreDist(px, pz) < 6) continue;
    const t = { x: px, y: height(px, pz), z: pz, h: 6 + rnd() * 6, w: 0.9 + rnd() * 0.4, far: 0, tone: rnd() };
    if (rnd() < 0.45) birches.push(t); else conifers.push({ ...t, h: t.h * 1.3 });
  }
  // bushes: in small groups on the banks of the stream, around the pool and at the foot of the lone trees
  const bush = (px, pz, big) => {
    const sd = shoreDist(px, pz);
    if (sd < 1.6) return;
    const h = (0.8 + rnd() * rnd() * 1.9) * big;
    bushes.push({ x: px, y: height(px, pz), z: pz, h, w: 1.0 + rnd() * 0.7, far: 0, tone: rnd() });
  };
  for (let z = -300; z < -4; z += 3.5 + rnd() * 9) {
    for (const sgn of [-1, 1]) {
      if (rnd() > 0.42 * Math.min(1, amount + 0.25)) continue;
      const n = 1 + Math.floor(rnd() * 3);
      // the journey passes on the right bank below every cascade: keep its line of sight open there
      const open = sgn > 0 && z > -100 ? 5.5 : 2.2;
      const base = halfWidth(z) + open + rnd() * rnd() * 12;
      for (let i = 0; i < n; i++) {
        const pz = z + (rnd() - 0.5) * 4.5;
        bush(cx(pz) + sgn * (base + (rnd() - 0.5) * 3.4), pz, 1);
      }
    }
  }
  for (let i = 0; i < 70 * amount; i++) {
    const a = Math.PI * (0.55 + rnd() * 1.9), r = 1.06 + rnd() * 0.42;
    const px = LAKE.x + Math.cos(a) * LAKE.rx * r, pz = LAKE.z + Math.sin(a) * LAKE.rz * r;
    if (pz > 66 || (Math.abs(px - cx(Math.min(pz, 3))) < 12 && pz < 26)) continue;   // the views over the pool stay open
    bush(px, pz, 1.1);
  }
  for (const t of birches.concat(willows)) {
    if (rnd() < 0.45) bush(t.x + (rnd() - 0.5) * 7, t.z + (rnd() - 0.5) * 7, 0.9);
  }
  return { conifers, birches, willows, bushes };
}

function treeMaterial(U) {
  return new THREE.ShaderMaterial({
    name: 'Trees',
    uniforms: { ...U },
    vertexShader: /* glsl */`
      ${COMMON}
      attribute vec3 aTree;
      attribute vec4 aCard;
      attribute vec4 aTint;   // colour, phase
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vTree; varying vec3 vTint; varying vec3 vLocal; varying vec3 vCard;
      void main() {
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        float tall = length(instanceMatrix[1].xyz);
        vLocal = position * tall + aTint.a * 17.0;
        // the whole tree sways; a gust leans it further
        float gust = texture2D(uNoise, wp.xz * 0.004 - uWind * uTime * 0.018).r;
        float sway = sin(uTime * 1.05 + aTint.a * 6.283 + wp.x * 0.05) * 0.6 + sin(uTime * 2.2 + aTint.a * 11.0) * 0.3;
        wp.xz += uWind * (sway * 0.012 + gust * 0.03) * aTree.z * aTree.z * tall * uWindAmt;
        // and its leaves tremble, every card in its own time
        float ph = aCard.z * 43.0 + aTint.a * 17.0;
        float tremble = (0.30 + gust) * uWindAmt * aCard.w * min(tall, 9.0);
        vec2 corner = step(0.25, fract(aCard.xy * 2.0)) - 0.5;
        wp.xyz += vec3(sin(uTime * 2.3 + ph), sin(uTime * 3.1 + ph * 1.7) * 0.6, cos(uTime * 2.7 + ph * 1.3)) * 0.0055 * tremble;
        wp.y += corner.x * sin(uTime * 4.3 + ph * 2.1) * 0.0090 * tremble;
        vWorld = wp.xyz;
        vNormal = normalize(mat3(instanceMatrix) * normal);
        vTree = aTree; vTint = aTint.rgb;
        vCard = vec3(aCard.xy, aCard.w);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      uniform sampler2D uLeaves;
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vTree; varying vec3 vTint; varying vec3 vLocal; varying vec3 vCard;
      void main() {
        if (vWorld.y < uClipY) discard;
        vec3 N = normalize(vNormal);
        float sh = cloudShade(vWorld.xz);
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = distance(cameraPosition, vWorld);
        vec3 col;
        if (vTree.x > 0.5) {
          float n1 = texture2D(uNoise, vLocal.xz * 0.50 + vLocal.y * 0.31).b;
          if (vCard.z > 0.5) {
            // a card of leaves: only the leaves are drawn; far away the card closes into a soft fleck
            vec4 lf = texture2D(uLeaves, vCard.xy);
            if (lf.a < mix(0.40, 0.10, smoothstep(50.0, 210.0, dist))) discard;
            col = vTint * (0.42 + 0.86 * lf.r) * (0.80 + 0.40 * n1);
          } else if (vTree.x < 0.9) {
            // the inside of a crown: dark, it only closes the gaps between the cards
            col = vTint * (0.50 + 0.30 * n1);
          } else {
            // larch: light and dark flecks instead of a smooth shell,
            // and a ragged outline where the shell turns away from the eye
            float n2 = texture2D(uNoise, vLocal.xy * 1.7 + vLocal.z * 1.3).g;
            float n3 = texture2D(uNoise, vLocal.zy * 0.9 + vLocal.x * 0.7).r;
            float rim = 1.0 - abs(dot(N, V));
            float hole = smoothstep(0.30, 0.95, rim) * 0.75 + 0.10;
            if (dist < 140.0 && n2 * 0.6 + n3 * 0.4 < hole * (1.0 - smoothstep(90.0, 140.0, dist))) discard;
            col = vTint * (0.60 + 0.52 * n1 + 0.40 * (n2 - 0.5));
          }
          float ndl = dot(N, uSunDir);
          float wrap = clamp((ndl + 0.5) / 1.5, 0.0, 1.0);
          // the low sun shines through the leaves on the far side of the crown
          float back = pow(max(dot(-V, uSunDir), 0.0), 2.0);
          vec3 light = uSunCol * wrap * (0.50 + 0.50 * vTree.y) * sh + hemi(N) * (0.30 + 0.70 * vTree.y);
          vec3 through = vec3(1.16, 1.05, 0.46) * uSunCol * back * 0.50 * vTree.y * sh * (1.0 - 0.45 * wrap);
          col *= light + through;
        } else {
          // bark: dark on larch and willow, pale with dark scars on birch
          float scar = smoothstep(0.62, 0.70, texture2D(uNoise, vec2(vLocal.y * 0.9, vLocal.x * 0.3 + vLocal.z * 0.3)).g);
          vec3 bark = mix(vec3(0.110, 0.085, 0.065), mix(vec3(0.600, 0.580, 0.540), vec3(0.120, 0.105, 0.090), scar), step(0.2, vTree.x));
          col = bark * (uSunCol * clamp(dot(N, uSunDir) * 0.5 + 0.5, 0.0, 1.0) * sh * 0.8 + hemi(N) * 0.8);
        }
        gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
        ${TAIL}
      }`,
    side: THREE.DoubleSide,
  });
}

function instances(geo, mat, list, tintOf, name) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const tint = new Float32Array(list.length * 4);
  const d = new THREE.Object3D();
  const rnd = rng(list.length + 17);
  list.forEach((t, i) => {
    d.position.set(t.x, t.y - 0.15, t.z);
    d.rotation.set(0, rnd() * Math.PI * 2, 0);
    d.scale.set(t.h * t.w, t.h, t.h * t.w);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    const c = tintOf(t);
    tint[i * 4] = c[0]; tint[i * 4 + 1] = c[1]; tint[i * 4 + 2] = c[2]; tint[i * 4 + 3] = rnd();
  });
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function makeTrees(U, amount) {
  const { conifers, birches, willows, bushes } = placeTrees(amount);
  const near = conifers.filter((t) => t.far < 300), far = conifers.filter((t) => t.far >= 300);
  const mat = treeMaterial(U);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const larch = (t) => mix([0.052, 0.112, 0.040], [0.118, 0.190, 0.054], t.tone);
  const birch = (t) => mix([0.092, 0.168, 0.038], [0.176, 0.232, 0.062], t.tone);
  const willow = (t) => mix([0.094, 0.150, 0.062], [0.160, 0.205, 0.092], t.tone);
  const shrub = (t) => mix([0.066, 0.128, 0.036], [0.130, 0.186, 0.052], t.tone);
  // fewer leaf cards on the devices that get fewer trees
  const cards = amount > 0.85 ? 1 : amount > 0.6 ? 0.75 : 0.55;
  const group = new THREE.Group();
  group.name = 'trees';
  if (near.length) group.add(instances(coniferGeometry(5, 9, 31), mat, near, larch, 'larch-near'));
  if (far.length) group.add(instances(coniferGeometry(3, 6, 32), mat, far, larch, 'larch-far'));
  if (birches.length) group.add(instances(broadleafGeometry('birch', Math.round(150 * cards), 7, 33), mat, birches, birch, 'birch'));
  if (willows.length) group.add(instances(broadleafGeometry('willow', Math.round(170 * cards), 7, 34), mat, willows, willow, 'willow'));
  if (bushes.length) group.add(instances(bushGeometry(Math.round(54 * cards), 6, 35), mat, bushes, shrub, 'bushes'));
  const shadows = [];
  for (const t of conifers) if (t.far < 300) shadows.push({ x: t.x, z: t.z, h: t.h * 0.9, r: t.h * t.w * 0.17 });
  for (const t of birches) shadows.push({ x: t.x, z: t.z, h: t.h * 0.85, r: t.h * t.w * 0.24 });
  for (const t of willows) shadows.push({ x: t.x, z: t.z, h: t.h * 0.78, r: t.h * t.w * 0.33 });
  for (const t of bushes) shadows.push({ x: t.x, z: t.z, h: t.h * 0.7, r: t.h * t.w * 0.5 });
  return { group, shadows, count: conifers.length + birches.length + willows.length + bushes.length };
}

// Soft shadows of trees and stones, drawn once into a canvas and looked up by the ground, the grass and the water.
export function makeShadowTexture(U, items, size) {
  const rect = { x0: -190, z0: -335, w: 390 };
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const sun = U.uSunDir.value;
  const hl = Math.hypot(sun.x, sun.z), dx = -sun.x / hl, dz = -sun.z / hl;   // where shadows fall
  const cot = hl / sun.y, k = size / rect.w, ang = Math.atan2(dz, dx);
  for (const it of items) {
    // the morning sun is low: the shadows are long, soft at their far end
    const len = Math.min(it.h * cot, 30), along = len * 0.5 + it.r * 0.7, across = it.r * 1.05;
    const px = (it.x + dx * len * 0.5 - rect.x0) * k, pz = (it.z + dz * len * 0.5 - rect.z0) * k;
    if (px < -90 || pz < -90 || px > size + 90 || pz > size + 90) continue;
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(ang);
    ctx.scale(along * k, across * k);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,255,255,0.74)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.48)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  // nothing may leak past the border: outside the picture the ground is simply lit
  ctx.clearRect(0, 0, size, 2); ctx.clearRect(0, size - 2, size, 2); ctx.clearRect(0, 0, 2, size); ctx.clearRect(size - 2, 0, 2, size);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, 2); ctx.fillRect(0, size - 2, size, 2); ctx.fillRect(0, 0, 2, size); ctx.fillRect(size - 2, 0, 2, size);
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  U.uShadowTex.value = tex;
  U.uShadowRect.value.set(rect.x0, rect.z0, 1 / rect.w, 1 / rect.w);
  return tex;
}
