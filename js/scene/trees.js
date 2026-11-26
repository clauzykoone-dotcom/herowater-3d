// Trees: larch forest on the valley sides (thicker on the shady side, as on a Mongolian summer hillside),
// birch and willow along the stream and around the pool. All of them are instances of four small meshes.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng, makeSimplex } from './noise.js';
import { LAKE, cx, halfWidth, height, groundBase, shoreDist, forestMask } from './world.js';

// —— geometry helpers ——
function mergeParts(parts) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.geo.attributes.position.count; ni += p.geo.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), tree = new Float32Array(nv * 3), idx = new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const p of parts) {
    const g = p.geo, n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    for (let i = 0; i < n; i++) {
      const y = g.attributes.position.getY(i);
      tree[(vo + i) * 3] = p.kind;
      tree[(vo + i) * 3 + 1] = p.shade ? p.shade(g.attributes.position.getX(i), y, g.attributes.position.getZ(i)) : 1;
      tree[(vo + i) * 3 + 2] = y;
    }
    for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo;
    vo += n; io += g.index.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('aTree', new THREE.BufferAttribute(tree, 3));   // kind (0 dark bark, 0.25 pale bark, 1 leaves), shade, height in the tree (0…1)
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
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

// a birch or willow: a pale trunk and an irregular canopy of soft clumps
function broadleafGeometry(clumps, seg, seed) {
  const rnd = rng(seed);
  const n = makeSimplex(seed);
  const parts = [];
  parts.push({ geo: new THREE.CylinderGeometry(0.014, 0.028, 0.5, 5, 1, true).translate(0, 0.25, 0), kind: 0.25 });
  const blobs = [[0.02, 0.60, 0, 0.24, 0.25]];
  for (let i = 1; i < clumps; i++) {
    const a = i * 2.4 + rnd() * 0.8, d = 0.12 + rnd() * 0.12, up = i % 3 === 0;
    blobs.push([Math.cos(a) * d, (up ? 0.72 : 0.44) + rnd() * 0.14, Math.sin(a) * d, 0.13 + rnd() * 0.08, 0.13 + rnd() * 0.07]);
  }
  const cy = 0.56;   // the middle of the canopy
  for (const [bx, by, bz, r, rh] of blobs) {
    const g = new THREE.SphereGeometry(1, seg, Math.max(4, seg - 2));
    const p = g.attributes.position, nrm = g.attributes.normal;
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
      const k = 1 + 0.26 * n(x * 1.9 + bx * 9, z * 1.9 + y * 1.5) + 0.12 * n(x * 4.5 + 3, y * 4.5 + z * 4.5);
      const px = bx + x * r * k, py = by + y * rh * k, pz = bz + z * r * k;
      p.setXYZ(v, px, py, pz);
      // half the clump's own roundness, half the roundness of the whole canopy
      const ox = px, oy = (py - cy) * 1.2, oz = pz, ol = Math.hypot(ox, oy, oz) || 1;
      const mx = x * 0.5 + ox / ol * 0.5, my = y * 0.5 + oy / ol * 0.5, mz = z * 0.5 + oz / ol * 0.5, ml = Math.hypot(mx, my, mz) || 1;
      nrm.setXYZ(v, mx / ml, my / ml, mz / ml);
    }
    parts.push({ geo: g, kind: 1, shade: (x, y, z) => 0.42 + 0.58 * Math.min(1, Math.max(0, (y - 0.36) / 0.46) * 0.65 + Math.hypot(x, z) / 0.34 * 0.45) });
  }
  return mergeParts(parts);
}

// —— where the trees stand ——
function placeTrees(amount) {
  const rnd = rng(8080);
  const conifers = [], leafy = [];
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
  // birch and willow along the stream
  for (let z = -340; z < -10; z += 5 + rnd() * 9) {
    for (const sgn of [-1, 1]) {
      if (rnd() < 0.5) continue;
      const n = 1 + Math.floor(rnd() * rnd() * 3.2);
      const base = halfWidth(z) + (z > -112 ? 15 : 7) + rnd() * 17;
      for (let i = 0; i < n; i++) {
        const pz = z + (rnd() - 0.5) * 7, px = cx(pz) + sgn * (base + (rnd() - 0.5) * 6);
        if (shoreDist(px, pz) < 3.5) continue;
        leafy.push({ x: px, y: height(px, pz), z: pz, h: 5.5 + rnd() * 5.5, w: 0.9 + rnd() * 0.5, far: 0, tone: rnd() });
      }
    }
  }
  // around the pool
  for (let i = 0; i < 46 * amount; i++) {
    const a = Math.PI * (0.62 + rnd() * 1.76), r = 1.14 + rnd() * 0.5;
    const px = LAKE.x + Math.cos(a) * LAKE.rx * r, pz = LAKE.z + Math.sin(a) * LAKE.rz * r;
    if (pz > 70 || shoreDist(px, pz) < 5 || (Math.abs(px - cx(pz)) < 20 && pz < 12)) continue;
    leafy.push({ x: px, y: height(px, pz), z: pz, h: 5 + rnd() * 6, w: 0.9 + rnd() * 0.5, far: 0, tone: rnd() });
  }
  // a few alone on the meadow
  for (let i = 0; i < 40 * amount; i++) {
    const pz = -300 + rnd() * 330, px = cx(pz) + (rnd() < 0.5 ? -1 : 1) * (28 + rnd() * 90);
    if (shoreDist(px, pz) < 6) continue;
    const t = { x: px, y: height(px, pz), z: pz, h: 6 + rnd() * 6, w: 0.9 + rnd() * 0.4, far: 0, tone: rnd() };
    if (rnd() < 0.45) leafy.push(t); else conifers.push({ ...t, h: t.h * 1.3 });
  }
  return { conifers, leafy };
}

function treeMaterial(U) {
  return new THREE.ShaderMaterial({
    name: 'Trees',
    uniforms: { ...U },
    vertexShader: /* glsl */`
      ${COMMON}
      attribute vec3 aTree;
      attribute vec4 aTint;   // colour, phase
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vTree; varying vec3 vTint; varying vec3 vLocal;
      void main() {
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        float tall = length(instanceMatrix[1].xyz);
        vLocal = position * tall + aTint.a * 17.0;
        float gust = texture2D(uNoise, wp.xz * 0.004 - uWind * uTime * 0.018).r;
        float sway = sin(uTime * 1.05 + aTint.a * 6.283 + wp.x * 0.05) * 0.6 + sin(uTime * 2.2 + aTint.a * 11.0) * 0.3;
        wp.xz += uWind * (sway * 0.012 + gust * 0.03) * aTree.z * aTree.z * tall * uWindAmt;
        vWorld = wp.xyz;
        vNormal = normalize(mat3(instanceMatrix) * normal);
        vTree = aTree; vTint = aTint.rgb;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vTree; varying vec3 vTint; varying vec3 vLocal;
      void main() {
        vec3 N = normalize(vNormal);
        float leaves = step(0.5, vTree.x);
        float sh = cloudShade(vWorld.xz);
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 col;
        if (leaves > 0.5) {
          // clusters of leaves: light and dark flecks instead of a smooth shell,
          // and a ragged outline where the shell turns away from the eye
          float n1 = texture2D(uNoise, vLocal.xz * 0.50 + vLocal.y * 0.31).b;
          float n2 = texture2D(uNoise, vLocal.xy * 1.7 + vLocal.z * 1.3).g;
          float n3 = texture2D(uNoise, vLocal.zy * 0.9 + vLocal.x * 0.7).r;
          float dist = distance(cameraPosition, vWorld);
          float rim = 1.0 - abs(dot(N, V));
          float hole = smoothstep(0.30, 0.95, rim) * 0.75 + 0.10;
          if (dist < 140.0 && n2 * 0.6 + n3 * 0.4 < hole * (1.0 - smoothstep(90.0, 140.0, dist))) discard;
          col = vTint * (0.60 + 0.52 * n1 + 0.40 * (n2 - 0.5));
          float ndl = dot(N, uSunDir);
          float wrap = clamp((ndl + 0.5) / 1.5, 0.0, 1.0);
          float back = pow(max(dot(-V, uSunDir), 0.0), 2.0) * 0.45;
          vec3 light = uSunCol * (wrap * (0.55 + 0.45 * vTree.y) + back * vTree.y) * sh + hemi(N) * (0.35 + 0.65 * vTree.y);
          col *= light;
        } else {
          vec3 bark = mix(vec3(0.110, 0.085, 0.065), vec3(0.560, 0.540, 0.500), step(0.2, vTree.x));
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
  const { conifers, leafy } = placeTrees(amount);
  const near = conifers.filter((t) => t.far < 300), far = conifers.filter((t) => t.far >= 300);
  const mat = treeMaterial(U);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const larch = (t) => mix([0.050, 0.125, 0.040], [0.115, 0.215, 0.050], t.tone);
  const birch = (t) => mix([0.110, 0.230, 0.045], [0.185, 0.270, 0.085], t.tone);
  const group = new THREE.Group();
  group.name = 'trees';
  if (near.length) group.add(instances(coniferGeometry(5, 9, 31), mat, near, larch, 'larch-near'));
  if (far.length) group.add(instances(coniferGeometry(3, 6, 32), mat, far, larch, 'larch-far'));
  if (leafy.length) group.add(instances(broadleafGeometry(7, 8, 33), mat, leafy, birch, 'birch'));
  const shadows = [];
  for (const t of conifers) if (t.far < 300) shadows.push({ x: t.x, z: t.z, h: t.h * 0.9, r: t.h * t.w * 0.17 });
  for (const t of leafy) shadows.push({ x: t.x, z: t.z, h: t.h * 0.85, r: t.h * t.w * 0.27 });
  return { group, shadows, count: conifers.length + leafy.length };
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
    const len = Math.min(it.h * cot, 34), along = len * 0.5 + it.r * 0.7, across = it.r * 1.05;
    const px = (it.x + dx * len * 0.5 - rect.x0) * k, pz = (it.z + dz * len * 0.5 - rect.z0) * k;
    if (px < -60 || pz < -60 || px > size + 60 || pz > size + 60) continue;
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(ang);
    ctx.scale(along * k, across * k);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(255,255,255,0.80)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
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
