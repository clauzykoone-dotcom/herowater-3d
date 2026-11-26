// Grass: tufts of three blades, drawn as instances, bending in waves of wind that cross the meadow.
// It is dense where the camera passes and thins out with distance; beyond that the ground itself is green.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng } from './noise.js';
import { cx, height, level, shoreDist, ledge } from './world.js';

const Z0 = -330, Z1 = 52, BAND = 22;

// one tuft: three blades, 5 vertices each; y = 0…1 along the blade
function tuftGeometry() {
  const pos = [], blade = [], lean = [], idx = [];
  const B = 3;
  for (let b = 0; b < B; b++) {
    const a = b * 2.2 + 0.4, ca = Math.cos(a), sa = Math.sin(a);
    const ox = ca * 0.035, oz = sa * 0.035;          // where the blade stands in the tuft
    const wx = -sa, wz = ca;                          // across the blade
    const lx = ca * (0.16 + b * 0.07), lz = sa * (0.16 + b * 0.07);   // it leans outwards
    const rows = [[0, 0.020], [0.5, 0.014], [1, 0]];
    const base = pos.length / 3;
    for (const [t, w] of rows) {
      const n = w > 0 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const sgn = n === 1 ? 0 : k === 0 ? -1 : 1;
        pos.push(ox + wx * w * sgn, t, oz + wz * w * sgn);
        blade.push(t, b / B);
        lean.push(lx * t * t, lz * t * t);
      }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  return {
    position: new THREE.Float32BufferAttribute(pos, 3),
    aBlade: new THREE.Float32BufferAttribute(blade, 2),
    aLean: new THREE.Float32BufferAttribute(lean, 2),
    index: new THREE.Uint16BufferAttribute(idx, 1),
  };
}

// tufts per m² as a function of the distance to the path of the camera
function density(d) {
  if (d < 9) return 13;
  if (d < 22) return 13 - (d - 9) / 13 * 8.5;
  if (d < 45) return 4.5 - (d - 22) / 23 * 3.2;
  if (d < 85) return 1.3 - (d - 45) / 40 * 0.95;
  if (d < 150) return 0.35 - (d - 85) / 65 * 0.27;
  return 0;
}
// the camera stays close to the stream from above the first cascade down to the pool
function pathDistance(x, z) {
  const zc = Math.max(-90, Math.min(36, z));
  return Math.hypot(x - cx(Math.min(zc, 3)), z - zc);
}

export function makeGrass(U, amount, far) {
  const rnd = rng(60606);
  const bands = [];
  for (let z = Z0; z < Z1; z += BAND) bands.push({ a: [], b: [] });
  const CELL = 2;
  for (let bz = Z0; bz < Z1; bz += CELL) {
    for (let bx = -170; bx < 170; bx += CELL) {
      const d = pathDistance(bx + 1, bz + 1);
      const want = density(d) * CELL * CELL * amount;
      if (want <= 0) continue;
      let n = Math.floor(want);
      if (rnd() < want - n) n++;
      for (let i = 0; i < n; i++) {
        const x = bx + rnd() * CELL, z = bz + rnd() * CELL;
        const y = height(x, z);
        const sd = shoreDist(x, z);
        if (sd < 0.3) continue;
        if (sd < 4) {
          if (y - level(x, z) < 0.16 + rnd() * 0.22) continue;       // pebbles at the water's edge stay bare
          if (z > -112 && ledge(x, z) > 0.3 + rnd() * 0.4) continue;  // and so does the rock of the cascades
        }
        const reed = sd < 2.6 && rnd() < 0.35;
        // here and there a small white or yellow flower stands among the blades
        const flower = !reed && d < 30 && sd > 1.5 && rnd() < 0.04 ? (rnd() < 0.6 ? 2 : 3) : 0;
        const grow = 1 + d / 110;
        const h = (reed ? 0.5 + rnd() * 0.4 : flower ? 0.34 + rnd() * 0.2 : 0.24 + rnd() * rnd() * 0.42) * grow;
        const band = bands[Math.min(bands.length - 1, Math.floor((z - Z0) / BAND))];
        band.a.push(x, y - 0.02, z, rnd() * Math.PI * 2);
        band.b.push(h, (0.9 + rnd() * 0.5) * (1 + d / 70), rnd(), reed ? 1 : flower);
      }
    }
  }

  const mat = new THREE.ShaderMaterial({
    name: 'Grass',
    uniforms: { ...U, uGrassFar: { value: far } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${COMMON}
      uniform float uGrassFar;
      attribute vec2 aBlade;   // height along the blade (0…1), which blade
      attribute vec2 aLean;
      attribute vec4 iA;       // x, y, z, turn
      attribute vec4 iB;       // height, width, seed, kind (0 grass, 1 reed, 2 white flower, 3 yellow flower)
      varying vec3 vCol;
      void main() {
        float t = aBlade.x;
        // a flower: the third blade becomes a thin stem with a small head on top
        float head = step(1.5, iB.w) * step(0.6, aBlade.y);
        float petal = head * step(0.25, t);
        float open = head * step(0.25, t) * (1.0 - step(0.75, t));
        t = mix(t, 0.78, open);
        float c = cos(iA.w), s = sin(iA.w);
        mat2 rot = mat2(c, -s, s, c);
        float dcam = distance(iA.xyz, cameraPosition);
        float fade = 1.0 - smoothstep(uGrassFar * 0.70, uGrassFar, dcam);
        float tall = iB.x * fade;
        float wide = iB.y * (1.0 + dcam * 0.045);
        vec3 wp = iA.xyz;
        wp.xz += rot * position.xz * mix(wide, iB.y * 2.1, head) + rot * aLean * tall * (1.0 - head * 0.6);
        wp.y += t * tall;

        // wind: broad slow waves, smaller gusts inside them, a little flutter of each tuft
        vec2 wuv = iA.xz * 0.011 - uWind * uTime * 0.034;
        float gust = texture2D(uNoise, wuv).r;
        float gust2 = texture2D(uNoise, wuv * 3.7 + 0.5).g;
        float flutter = sin(uTime * 2.4 + iB.z * 37.0 + iA.x * 0.9);
        float bend = ((gust - 0.32) * 1.0 + (gust2 - 0.5) * 0.4 + flutter * 0.05) * uWindAmt;
        wp.xz += uWind * bend * t * t * tall * 0.85;
        wp.y -= abs(bend) * t * t * tall * 0.22;

        // colour: dark between the blades, fresh at the tips; the same patches as the ground below
        vec2 p = iA.xz;
        float nB = texture2D(uNoise, p * 0.023 + 0.37).r;
        float nA = texture2D(uNoise, p * 0.0037).g;
        vec3 tip = mix(vec3(0.085, 0.250, 0.036), vec3(0.200, 0.360, 0.055), smoothstep(0.30, 0.70, nB));
        tip = mix(tip, vec3(0.300, 0.350, 0.090), smoothstep(0.52, 0.82, nA) * 0.55);
        tip = mix(tip, vec3(0.150, 0.270, 0.075), step(0.5, iB.w) * (1.0 - step(1.5, iB.w)) * 0.7);
        tip *= 0.80 + 0.40 * iB.z;
        vec3 col = mix(tip * 0.42, tip, t * (0.6 + 0.4 * t));
        col = mix(col, mix(vec3(0.70, 0.70, 0.64), vec3(0.78, 0.54, 0.06), step(2.5, iB.w)), petal);
        float sh = treeShade(p) * cloudShade(p);
        vec3 V = normalize(cameraPosition - wp);
        float back = pow(max(dot(-V, uSunDir), 0.0), 2.5);
        // a wave of wind shows as a lighter band running over the grass
        float sheen = 1.0 + 0.22 * (gust - 0.4) * t;
        vec3 light = uSunCol * (0.30 + 0.62 * max(uSunDir.y, 0.0) + back * 0.55 * t) * sh * sheen + mix(uGroundAmb, uSkyAmb, 0.35 + 0.65 * t);
        vCol = applyFog(col * light, wp);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main() {
        gl_FragColor = vec4(vCol, 1.0);
        ${TAIL}
      }`,
  });

  const base = tuftGeometry();
  const group = new THREE.Group();
  group.name = 'grass';
  const chunks = [];
  let total = 0;
  for (const band of bands) {
    const n = band.a.length / 4;
    if (!n) continue;
    // shuffle, so that drawing fewer instances thins the meadow evenly
    const A = new Float32Array(band.a), B = new Float32Array(band.b);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      for (let k = 0; k < 4; k++) {
        let t = A[i * 4 + k]; A[i * 4 + k] = A[j * 4 + k]; A[j * 4 + k] = t;
        t = B[i * 4 + k]; B[i * 4 + k] = B[j * 4 + k]; B[j * 4 + k] = t;
      }
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', base.position);
    geo.setAttribute('aBlade', base.aBlade);
    geo.setAttribute('aLean', base.aLean);
    geo.setIndex(base.index);
    geo.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
    geo.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4));
    geo.instanceCount = n;
    const box = new THREE.Box3();
    for (let i = 0; i < n; i++) box.expandByPoint(new THREE.Vector3(A[i * 4], A[i * 4 + 1], A[i * 4 + 2]));
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    geo.boundingSphere.radius += 2;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.layers.set(1);
    group.add(mesh);
    chunks.push({ mesh, geo, n, sphere: geo.boundingSphere });
    total += n;
  }

  let share = 1;
  return {
    group, total,
    // hide the bands that are too far to show a single blade
    update(camera) {
      for (const c of chunks) c.mesh.visible = c.sphere.center.distanceTo(camera.position) - c.sphere.radius < far;
    },
    // draw only a share of the tufts (used when a device is too slow)
    setShare(s) {
      share = s;
      for (const c of chunks) c.geo.instanceCount = Math.max(1, Math.floor(c.n * s));
    },
    get share() { return share; },
  };
}
