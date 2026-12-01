// The land: one height-field mesh from the pool to the mountains.
// The grid follows the stream (columns bend with its centre line) and is fine near the water, coarse far away.
import * as THREE from 'three';
import { COMMON, BED, MEADOW, TAIL } from './atmosphere.js';
import { cx, height, level, shoreDist, ledge, forestMask, clamp, smoothstep } from './world.js';

// offsets across the valley, measured from the stream
function columns(q) {
  const pos = [0];
  let x = 0, step = 0.75 / q;
  const g = 1 + 0.05 / q;
  while (x < 3300) {
    if (x >= 14) step *= g;
    x += step;
    pos.push(x);
  }
  const out = [];
  for (let i = pos.length - 1; i > 0; i--) out.push(-pos[i]);
  return out.concat(pos);
}
// rows along the valley: finest where the cascades are
function rows(q) {
  const s0 = 0.55 / q, out = [];
  for (let z = -97; z <= -5 + 1e-6; z += s0) out.push(z);
  let z = -97, step = s0;
  while (z > -3400) {
    if (z > -170) step = Math.min(step * (1 + 0.02 / q), 2 / q);
    else if (z < -260) step *= 1 + 0.04 / q;
    z -= step;
    out.unshift(z);
  }
  z = out[out.length - 1]; step = s0;
  while (z < 420) {
    if (z < 40) step = Math.min(step * (1 + 0.03 / q), 1.8 / q);
    else if (z > 92) step *= 1.25;
    z += step;
    out.push(z);
  }
  return out;
}

export function makeTerrain(U, q) {
  const xs = columns(q), zs = rows(q);
  const nx = xs.length, nz = zs.length, n = nx * nz;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), info = new Float32Array(n * 4);

  for (let j = 0; j < nz; j++) {
    const z = zs[j], c = cx(z);
    for (let i = 0; i < nx; i++) {
      const off = xs[i];
      const x = off + c * (1 - smoothstep(60, 400, Math.abs(off)));
      const h = height(x, z);
      const o = (j * nx + i) * 3;
      pos[o] = x; pos[o + 1] = h; pos[o + 2] = z;
      const k = (j * nx + i) * 4;
      const near = Math.abs(off) < 90 && z > -1500;
      const sd = near ? shoreDist(x, z) : 99;
      info[k] = clamp(sd, -8, 40);
      info[k + 1] = near ? clamp(h - level(x, z), -6, 6) : 6;
      info[k + 2] = near && z > -110 ? ledge(x, z) : 0;
      info[k + 3] = forestMask(x, z);
    }
  }
  // normals from the neighbours on the grid
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let j = 0; j < nz; j++) {
    const j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1);
      const l = (j * nx + i0) * 3, r = (j * nx + i1) * 3, d = (j0 * nx + i) * 3, u = (j1 * nx + i) * 3;
      a.set(pos[r] - pos[l], pos[r + 1] - pos[l + 1], pos[r + 2] - pos[l + 2]);
      b.set(pos[u] - pos[d], pos[u + 1] - pos[d + 1], pos[u + 2] - pos[d + 2]);
      c.crossVectors(b, a).normalize();
      const o = (j * nx + i) * 3;
      nor[o] = c.x; nor[o + 1] = c.y; nor[o + 2] = c.z;
    }
  }
  // rows nearest to the journey first: what lies behind a hill is then rejected early by the depth test
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let t = 0;
  for (let j = nz - 2; j >= 0; j--) for (let i = 0; i < nx - 1; i++) {
    const p0 = j * nx + i, p1 = p0 + 1, p2 = p0 + nx, p3 = p2 + 1;
    idx[t++] = p0; idx[t++] = p2; idx[t++] = p1;
    idx[t++] = p1; idx[t++] = p2; idx[t++] = p3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    name: 'Terrain',
    uniforms: { ...U },
    vertexShader: /* glsl */`
      attribute vec4 aInfo;
      varying vec3 vWorld; varying vec3 vNormal; varying vec4 vInfo;
      void main() {
        vWorld = position; vNormal = normal; vInfo = aInfo;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      ${BED}
      ${MEADOW}
      varying vec3 vWorld; varying vec3 vNormal; varying vec4 vInfo;
      void main() {
        if (vWorld.y < uClipY) discard;
        vec3 Ng = normalize(vNormal);
        vec2 p = vWorld.xz;
        float dist = distance(cameraPosition, vWorld);
        vec4 nA = texture2D(uNoise, p * 0.0037);
        vec4 nB = texture2D(uNoise, p * 0.023 + 0.37);
        vec4 nC = texture2D(uNoise, p * 0.17 + 0.11);
        vec4 nD = texture2D(uNoise, p * 1.3);

        // fine relief for the light: a meadow is never a smooth sheet
        float fade = 1.0 - smoothstep(50.0, 240.0, dist);
        vec3 N = normalize(Ng + (vec3(nC.r - 0.5, 0.0, nC.g - 0.5) * 0.34 + vec3(nD.g - 0.5, 0.0, nD.b - 0.5) * 0.30) * fade);

        // meadow: the same living mix of greens as the blades that stand on it;
        // far away the patches come from a broad, turned sample, so that no pattern repeats on the slopes
        vec4 nF = texture2D(uNoise, vec2(p.x * 0.00083 - p.y * 0.00031, p.y * 0.00083 + p.x * 0.00031) + 0.21);
        float farK = smoothstep(110.0, 420.0, dist);
        float fresh = mix(nB.r, clamp(0.5 + (nF.g - 0.5) * 1.3 + (nA.r - 0.5) * 0.5, 0.0, 1.0), farK);
        vec4 broad = mix(nA, vec4(nA.r, mix(nA.g, nF.r, 0.5), mix(nA.b, nF.b, 0.6), nA.a), farK);
        vec3 grass = meadowColor(p, fresh, broad);
        grass *= (0.80 + 0.40 * nC.b) * (0.88 + 0.24 * nD.a);
        // here and there the earth shows between the tufts
        grass = mix(grass, vec3(0.150, 0.118, 0.078), smoothstep(0.80, 0.96, nC.a) * 0.45 * (1.0 - smoothstep(30.0, 110.0, dist)));
        vec3 woods = vec3(0.030, 0.070, 0.030) * (0.8 + 0.4 * nC.r);
        grass = mix(grass, woods, vInfo.w * 0.85);

        // rock: steep ground, the ledges of the cascades, high crests
        float steep = 1.0 - Ng.y;
        float rockM = smoothstep(0.20, 0.36, steep + (nC.r - 0.5) * 0.16);
        float ledgeM = smoothstep(0.34, 0.72, vInfo.z + (nC.g - 0.5) * 0.3);
        rockM = max(rockM, ledgeM);
        float alt = smoothstep(240.0, 520.0, vWorld.y + (nB.g - 0.5) * 140.0);
        vec3 rock = mix(vec3(0.165, 0.150, 0.130), vec3(0.330, 0.310, 0.275), nC.g) * (0.78 + 0.44 * nD.r);
        rock *= 0.72 + 0.28 * smoothstep(0.0, 0.10, texture2D(uCells, p * 0.16 + vWorld.y * 0.21).b);   // cracks
        vec3 scree = mix(vec3(0.22, 0.24, 0.20), vec3(0.36, 0.36, 0.32), nB.b);
        vec3 col = mix(grass, mix(grass, scree, 0.7), alt * 0.8);
        col = mix(col, rock, rockM);

        // shore: pebbles and sand along the water, dark and wet at the very edge
        float above = vInfo.y;
        float shoreM = (1.0 - smoothstep(0.08, 0.40, above + (nC.g - 0.5) * 0.26)) * (1.0 - smoothstep(1.2, 4.0, vInfo.x)) * (1.0 - ledgeM * 0.9);
        col = mix(col, bedColor(p), shoreM);
        col *= mix(1.0, 0.60, (1.0 - smoothstep(0.0, 0.11, above)) * shoreM);

        float ndl = dot(N, uSunDir);
        float wrap = clamp((ndl + 0.22) / 1.22, 0.0, 1.0);
        float sh = treeShade(p) * cloudShade(p);
        vec3 lit = col * (uSunCol * wrap * sh + hemi(N) * (0.72 + 0.28 * sh));
        // grass lights up when the low sun stands behind it
        vec3 V = normalize(cameraPosition - vWorld);
        float back = pow(max(dot(-V, uSunDir), 0.0), 3.0) * (1.0 - rockM) * (1.0 - shoreM);
        lit += grass * vec3(1.15, 1.0, 0.55) * uSunCol * back * 0.30 * sh;

        gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
        ${TAIL}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return { mesh, vertices: n };
}
