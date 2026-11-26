// Stones: the ledges of the cascades, boulders in the stream, the shore of the pool, a few on the meadow.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng, makeSimplex } from './noise.js';
import { CASCADES, LAKE, cx, halfWidth, level, height, shoreDist, lipShift, cascadeTop, cascadeBottom } from './world.js';

function rockGeometry(w, h) {
  const geo = new THREE.SphereGeometry(1, w, h);
  const n = makeSimplex(909);
  const n3 = (x, y, z) => (n(x, y) + n(y + 31.4, z) + n(z + 12.7, x + 5.3)) / 3;
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let r = 1 + 0.36 * n3(x * 1.1, y * 1.1, z * 1.1) + 0.14 * n3(x * 2.9 + 7, y * 2.9, z * 2.9);
    // flatter below, a little angular on top
    const yy = y < 0 ? y * 0.7 : y;
    p.setXYZ(i, x * r, yy * r * 0.82, z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

// where the stones lie: { x, y, z, sx, sy, sz, yaw, tilt, roll, water, tone, moss }
function placeRocks() {
  const rnd = rng(4242);
  const R = [];
  const put = (x, y, z, s, water, o = {}) => {
    const sx = s * (0.8 + rnd() * 0.5), sz = s * (0.8 + rnd() * 0.5), sy = s * (o.flat ? 0.5 + rnd() * 0.2 : 0.62 + rnd() * 0.3);
    R.push({ x, y, z, sx, sy, sz, yaw: rnd() * Math.PI * 2, tilt: (rnd() - 0.5) * 0.5, roll: (rnd() - 0.5) * 0.5, water, tone: rnd(), moss: o.moss == null ? rnd() : o.moss, fine: !!o.fine || s > 0.9 });
  };
  const side = (z) => { const s = cx(z + 0.5) - cx(z - 0.5); return Math.sqrt(1 + s * s); };

  // cascades: wings of the ledge, boulders that split the falling water, stones below
  CASCADES.forEach((c, k) => {
    const up = cascadeTop(k), down = cascadeBottom(k);
    for (const sgn of [-1, 1]) {
      const n = 5 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const z = c.z - 1.4 + rnd() * 3.4, hw = halfWidth(z);
        const off = sgn * (hw - 0.5 + rnd() * rnd() * 4.2);
        const x = cx(z) + off * side(z), s = 0.4 + rnd() * 0.62;
        put(x, height(x, z) + s * 0.12, z, s, level(x, z), { moss: 0.3 + rnd() * 0.7, fine: true });
      }
    }
    const nl = 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < nl; i++) {
      const u = (i + 0.5 + (rnd() - 0.5) * 0.7) / nl * 2 - 1;
      const z0 = c.z, hw = halfWidth(z0), x = cx(z0) + u * (hw - 1.0) * side(z0);
      const z = c.z - lipShift(x) + 0.1 + rnd() * 0.5, s = 0.36 + rnd() * 0.34;
      put(x, up - s * 0.30 + rnd() * 0.10, z, s, up, { moss: rnd() * 0.25, fine: true });
    }
    const nb = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < nb; i++) {
      const z = c.z + 1.8 + rnd() * 3.4, hw = halfWidth(z), u = (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.65);
      const x = cx(z) + u * (hw - 0.3) * side(z), s = 0.26 + rnd() * 0.42;
      put(x, down - s * 0.30 + rnd() * 0.1, z, s, down, { moss: rnd() * 0.2, fine: true });
    }
  });

  // along the banks of the stream
  for (let z = -210; z < -2; z += 0.9 + rnd() * 2.2) {
    for (const sgn of [-1, 1]) {
      if (rnd() < 0.42) continue;
      const hw = halfWidth(z), off = sgn * (hw - 0.7 + rnd() * 1.9);
      const x = cx(z) + off * side(z), s = 0.22 + rnd() * rnd() * 0.75;
      const h = height(x, z), w = level(x, z);
      put(x, Math.max(h, w - s * 0.5) + s * 0.1, z, s, w, { moss: rnd() * 0.6 });
    }
  }
  // the shore of the pool
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2, r = 0.8 + rnd() * 0.5;
    let x = LAKE.x + Math.cos(a) * LAKE.rx * r, z = LAKE.z + Math.sin(a) * LAKE.rz * r;
    if (z > 62) continue;
    // walk to the water's edge
    for (let it = 0; it < 6; it++) {
      const d = shoreDist(x, z), ux = (LAKE.x - x), uz = (LAKE.z - z), l = Math.hypot(ux, uz) || 1;
      x += ux / l * d; z += uz / l * d;
    }
    const jx = (rnd() - 0.5) * 2.4, jz = (rnd() - 0.5) * 2.4, s = 0.2 + rnd() * rnd() * 0.9;
    const h = height(x + jx, z + jz);
    put(x + jx, Math.max(h, -s * 0.5) + s * 0.1, z + jz, s, 0, { moss: rnd() * 0.5, flat: rnd() < 0.4 });
  }
  // boulders left on the meadow and the valley sides
  for (let i = 0; i < 190; i++) {
    const z = -330 + rnd() * 400, x = cx(z) + (rnd() - 0.5) * 2 * (20 + rnd() * 190);
    if (shoreDist(x, z) < 3.5) continue;
    const s = 0.3 + rnd() * rnd() * 1.9;
    put(x, height(x, z) - s * 0.2, z, s, -99, { moss: 0.4 + rnd() * 0.6 });
  }
  return R;
}

export function makeRocks(U) {
  const list = placeRocks();
  const mat = new THREE.ShaderMaterial({
    name: 'Rocks',
    uniforms: { ...U },
    vertexShader: /* glsl */`
      attribute vec4 aRock;   // water level beside the stone, tone, moss, size
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal; varying vec4 vRock;
      void main() {
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormal = normalize(mat3(instanceMatrix) * normal);
        vLocal = position * aRock.w;
        vRock = aRock;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vWorld; varying vec3 vNormal; varying vec3 vLocal; varying vec4 vRock;
      void main() {
        if (vWorld.y < uClipY) discard;
        vec3 N = normalize(vNormal);
        vec4 nA = texture2D(uNoise, vLocal.xz * 0.21 + vLocal.y * 0.13);
        vec4 nB = texture2D(uNoise, vLocal.xy * 0.9 + vLocal.z * 0.5);
        // grey-beige stone with strata, cracks from the cell pattern
        vec3 col = mix(vec3(0.215, 0.200, 0.180), vec3(0.470, 0.440, 0.390), clamp(vRock.y * 0.6 + nA.r * 0.55, 0.0, 1.0));
        col *= 0.78 + 0.44 * nB.b;
        float crack = texture2D(uCells, vLocal.xz * 0.35 + vLocal.y * 0.27).b;
        col *= 0.74 + 0.26 * smoothstep(0.0, 0.12, crack);
        // the surface is rough: let the light catch it
        N = normalize(N + (vec3(nB.r, nB.g, nB.a) - 0.5) * 0.55);
        // moss and lichen on top
        float mossM = smoothstep(0.42, 0.80, N.y + (nA.g - 0.5) * 0.7) * vRock.z;
        col = mix(col, mix(vec3(0.085, 0.150, 0.035), vec3(0.200, 0.230, 0.070), nB.r), mossM * 0.85);
        // wet and dark at the waterline
        float wet = 1.0 - smoothstep(0.03, 0.26, vWorld.y - vRock.x + (nB.g - 0.5) * 0.10);
        col *= mix(1.0, 0.50, wet);

        float ndl = dot(N, uSunDir);
        float sh = cloudShade(vWorld.xz) * mix(1.0, treeShade(vWorld.xz), 0.7);
        vec3 lit = col * (uSunCol * clamp((ndl + 0.18) / 1.18, 0.0, 1.0) * sh + hemi(N) * (0.85 + 0.25 * N.y));
        // wet stone shines
        vec3 V = normalize(cameraPosition - vWorld);
        float spec = pow(max(dot(N, normalize(uSunDir + V)), 0.0), 60.0) * wet;
        lit += uSunCol * spec * 0.35 * sh;
        gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
        ${TAIL}
      }`,
  });
  // stones close to the journey get a rounder mesh; the many small and far ones a simple one
  const build = (items, geo, name) => {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const extra = new Float32Array(items.length * 4);
    const d = new THREE.Object3D();
    items.forEach((r, i) => {
      d.position.set(r.x, r.y, r.z);
      d.rotation.set(r.tilt, r.yaw, r.roll);
      d.scale.set(r.sx, r.sy, r.sz);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      extra[i * 4] = r.water; extra[i * 4 + 1] = r.tone; extra[i * 4 + 2] = r.moss; extra[i * 4 + 3] = (r.sx + r.sy + r.sz) / 3;
    });
    geo.setAttribute('aRock', new THREE.InstancedBufferAttribute(extra, 4));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    return mesh;
  };
  const group = new THREE.Group();
  group.name = 'rocks';
  const fine = list.filter((r) => r.fine), plain = list.filter((r) => !r.fine);
  if (fine.length) group.add(build(fine, rockGeometry(18, 12), 'rocks-fine'));
  if (plain.length) group.add(build(plain, rockGeometry(9, 6), 'rocks-plain'));
  return { mesh: group, list };
}
