// What lives in the valley: birds of prey circling high above it, swallows hunting low over the water,
// a flight of cranes crossing the far sky, and butterflies over the flowers of the meadow.
// Each kind is one instanced mesh; every path and every wing beat is worked out in the vertex shader,
// so a living thing costs a handful of triangles and nothing on the CPU.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng } from './noise.js';
import { CASCADES, LAKE, cx, cascadeBottom, height } from './world.js';

// —— birds ——
// the unit bird: wing tips at x = ±0.5, it flies towards +z
function birdGeometry() {
  const P = [
    [0, 0, 0.26], [-0.045, 0, 0.06], [0.045, 0, 0.06], [-0.035, 0, -0.16], [0.035, 0, -0.16], [-0.075, 0, -0.34], [0.075, 0, -0.34],
    [-0.045, 0, 0.09], [-0.045, 0, -0.09], [-0.26, 0, 0.11], [-0.26, 0, -0.07], [-0.5, 0, -0.03],
    [0.045, 0, 0.09], [0.045, 0, -0.09], [0.26, 0, 0.11], [0.26, 0, -0.07], [0.5, 0, -0.03],
  ];
  const T = [[0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4], [4, 5, 6], [7, 8, 9], [8, 10, 9], [9, 10, 11], [12, 13, 14], [13, 15, 14], [14, 15, 16]];
  const idx = [];
  for (const [a, b, c] of T) {
    // every triangle faces up, so "front" is the back of the bird
    const ux = P[b][0] - P[a][0], uz = P[b][2] - P[a][2], vx = P[c][0] - P[a][0], vz = P[c][2] - P[a][2];
    if (uz * vx - ux * vz > 0) idx.push(a, b, c); else idx.push(a, c, b);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3));
  g.setIndex(idx);
  return g;
}

function makeBirds(U, amount) {
  const rnd = rng(5150);
  const A = [], B = [], C = [];
  const add = (a, b, c) => { A.push(...a); B.push(...b); C.push(...c); };
  // birds of prey: slow wide circles above the valley, each on its own height
  const kites = Math.max(2, Math.round(5 * amount));
  for (let i = 0; i < kites; i++) {
    const z = -60 - rnd() * 240, x = cx(z) + (rnd() - 0.5) * 150;
    const r = 34 + rnd() * 46, dirn = rnd() < 0.5 ? -1 : 1;
    add([x, 62 + rnd() * 70, z, rnd()], [r, r * (0.8 + rnd() * 0.4), dirn * (9 + rnd() * 3) / r, 2.3 + rnd() * 0.9], [0, 5 + rnd() * 6, 2.4 + rnd() * 0.5, rnd()]);
  }
  // swallows: quick figures of eight low over the stream and the pool
  const swallows = Math.max(3, Math.round(11 * amount));
  for (let i = 0; i < swallows; i++) {
    let x, y, z, rx, rz;
    if (i % 3 === 2) {                          // over the pool
      x = LAKE.x + (rnd() - 0.5) * 40; z = LAKE.z + (rnd() - 0.6) * 34; y = 1.6 + rnd() * 2.2;
      rx = 13 + rnd() * 14; rz = 8 + rnd() * 9;
    } else {                                    // along the cascades
      const k = Math.floor(rnd() * 7), c = CASCADES[k];
      z = c.z + 5 + rnd() * 5; x = cx(z) + (rnd() - 0.5) * 4; y = cascadeBottom(k) + 1.5 + rnd() * 2.2;
      rx = 8 + rnd() * 9; rz = 5 + rnd() * 6;
    }
    add([x, y, z, rnd()], [rx, rz, (rnd() < 0.5 ? -1 : 1) * (0.42 + rnd() * 0.22), 0.36 + rnd() * 0.10], [1, 0.5 + rnd() * 0.7, 7.5 + rnd() * 2, rnd()]);
  }
  // a flight of cranes in a loose wedge, far up the valley; it comes back every few minutes
  const cranes = amount > 0.4 ? 9 : 5;
  const track = 1500, heading = 0.25, speed = 15;
  const fx = Math.cos(heading), fz = Math.sin(heading);
  for (let i = 0; i < cranes; i++) {
    const side = i === 0 ? 0 : i % 2 ? 1 : -1, row = Math.ceil(i / 2);
    const back = row * 5.2 + rnd() * 1.2, out = side * row * 4.4 + (rnd() - 0.5);
    add([-60 - fx * back + fz * out, 98 + rnd() * 3 - row * 0.4, -420 - fz * back - fx * out, i / cranes],
      [heading, track, speed, 2.4 + rnd() * 0.3], [2, 0.7, 1.55 + rnd() * 0.1, rnd()]);
  }

  const geo = birdGeometry();
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
  geo.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array(C), 4));
  geo.instanceCount = A.length / 4;
  const mat = new THREE.ShaderMaterial({
    name: 'Birds',
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${COMMON}
      attribute vec4 iA;   // where its flight is centred (x, y, z), its own time (0…1)
      attribute vec4 iB;   // prey & swallow: reach across, reach along, turn speed, wing span — crane: heading, length of the track, speed, wing span
      attribute vec4 iC;   // kind (0 bird of prey, 1 swallow, 2 crane), rise and fall, wing beats per second, tone
      varying vec3 vWorld; varying vec3 vUp; varying vec3 vInfo;
      void main() {
        float kind = iC.x;
        float a = uTime * iB.z + iA.w * 6.2832;
        vec3 p; vec3 vel; float bank = 0.0; float show = 1.0;
        if (kind < 0.5) {
          p = iA.xyz + vec3(iB.x * cos(a), iC.y * sin(a * 0.37 + iA.w * 9.0), iB.y * sin(a));
          vel = vec3(-iB.x * sin(a), iC.y * 0.37 * cos(a * 0.37 + iA.w * 9.0), iB.y * cos(a)) * sign(iB.z);
          bank = -0.42 * sign(iB.z);   // the centre of the circle is on its left when it turns that way
        } else if (kind < 1.5) {
          p = iA.xyz + vec3(iB.x * sin(a), iC.y * sin(a * 2.3 + iA.w * 5.0), iB.y * sin(a * 2.0 + iA.w * 3.0));
          vel = vec3(iB.x * cos(a), iC.y * 2.3 * cos(a * 2.3 + iA.w * 5.0), iB.y * 2.0 * cos(a * 2.0 + iA.w * 3.0)) * sign(iB.z);
          bank = 0.65 * sin(a * 2.0 + iA.w * 3.0) * sign(iB.z);
        } else {
          float u = fract(uTime * iB.z / iB.y + 0.30);
          vec2 dir = vec2(cos(iB.x), sin(iB.x));
          p = iA.xyz + vec3(dir.x, 0.0, dir.y) * (u - 0.5) * iB.y;
          p.y += iC.y * sin(uTime * 0.5 + iA.w * 20.0);
          vel = vec3(dir.x, 0.0, dir.y);
          show = smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.95, 1.0, u));
        }
        vec3 f = normalize(vel);
        vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
        vec3 up = cross(f, r);
        // it leans into its turn
        float cb = cos(bank), sb = sin(bank);
        vec3 r2 = r * cb - up * sb;
        up = up * cb + r * sb;

        // wings: the birds of prey glide and beat only now and then; swallows flutter and glide in turns; cranes row steadily
        float beat = uTime * iC.z * 6.2832 + iA.w * 50.0;
        float busy = kind < 0.5 ? smoothstep(0.62, 0.96, sin(uTime * 0.29 + iA.w * 40.0))
                   : kind < 1.5 ? smoothstep(-0.25, 0.45, sin(uTime * 1.9 + iA.w * 31.0)) : 1.0;
        float amp = kind < 0.5 ? mix(0.04, 0.46, busy) : kind < 1.5 ? mix(0.08, 0.90, busy) : 0.50;
        float lift = kind < 0.5 ? 0.17 : 0.04;
        float a1 = lift + amp * sin(beat);
        float a2 = a1 + amp * 0.75 * sin(beat - 1.1);
        float u = abs(position.x), sgn = sign(position.x);
        float ui = min(u, 0.26), uo = max(u - 0.26, 0.0);
        vec3 lp = vec3(sgn * (ui * cos(a1) + uo * cos(a2)), ui * sin(a1) + uo * sin(a2), position.z);
        lp.z -= uo * (kind > 0.5 && kind < 1.5 ? 0.85 : 0.0);          // a swallow's wings are swept back
        lp.z *= kind > 1.5 ? 1.55 : 1.0;                                 // a crane is long: neck out, legs trailing
        // a bird that would brush past the lens draws aside instead of filling the picture
        float span = iB.w * show * smoothstep(1.4, 3.2, distance(p, cameraPosition));
        vec3 wp = p + (r2 * lp.x + up * lp.y + f * lp.z) * span;
        wp.y -= sin(beat) * amp * 0.035 * span;                          // the body rises and sinks with each beat
        vWorld = wp;
        vUp = up;
        vInfo = vec3(kind, u, iC.w);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vWorld; varying vec3 vUp; varying vec3 vInfo;
      void main() {
        if (vWorld.y < uClipY) discard;
        vec3 N = normalize(vUp) * (gl_FrontFacing ? 1.0 : -1.0);
        float under = gl_FrontFacing ? 0.0 : 1.0;
        float kind = vInfo.x, u = vInfo.y;
        vec3 col;
        if (kind < 0.5) col = mix(vec3(0.150, 0.110, 0.080), mix(vec3(0.290, 0.235, 0.180), vec3(0.090, 0.075, 0.065), smoothstep(0.30, 0.46, u)), under);
        else if (kind < 1.5) col = mix(vec3(0.035, 0.050, 0.110), mix(vec3(0.700, 0.660, 0.580), vec3(0.060, 0.070, 0.110), smoothstep(0.05, 0.16, u)), under);
        else col = mix(vec3(0.250, 0.262, 0.290), vec3(0.060, 0.060, 0.070), smoothstep(0.34, 0.44, u));
        col *= 0.85 + 0.30 * vInfo.z;
        vec3 lit = col * (uSunCol * clamp(dot(N, uSunDir) * 0.6 + 0.4, 0.0, 1.0) * cloudShade(vWorld.xz) + hemi(N));
        gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
        ${TAIL}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'birds';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// —— butterflies ——
function makeButterflies(U, amount, flowers) {
  const rnd = rng(2718);
  const want = Math.round(34 * amount);
  const A = [], B = [];
  const homes = [];
  // they keep to the flowers; where the meadow has none near the path, a few fly over the grass of the banks
  const nf = flowers.length / 3;
  for (let tries = 0; tries < want * 30 && homes.length < want && nf > 0; tries++) {
    const i = Math.floor(rnd() * nf), x = flowers[i * 3], y = flowers[i * 3 + 1], z = flowers[i * 3 + 2];
    if (homes.some((h) => Math.hypot(h[0] - x, h[2] - z) < 4.5)) continue;
    homes.push([x, y, z]);
  }
  for (let tries = 0; tries < 400 && homes.length < want; tries++) {
    const z = -150 + rnd() * 175, x = cx(Math.min(z, 3)) + (rnd() < 0.5 ? -1 : 1) * (7 + rnd() * 12);
    if (homes.some((h) => Math.hypot(h[0] - x, h[2] - z) < 4.5)) continue;
    homes.push([x, height(x, z) + 0.3, z]);
  }
  for (const [x, y, z] of homes) {
    const k = rnd();
    const kind = k < 0.36 ? 0 : k < 0.62 ? 1 : k < 0.84 ? 2 : 3;   // white, yellow, orange, blue
    A.push(x, y + 0.30 + rnd() * 0.45, z, rnd());
    B.push(1.1 + rnd() * 1.3, (kind === 3 ? 0.044 : 0.060) + rnd() * 0.020, 6.5 + rnd() * 3, kind);
  }
  if (!A.length) return null;
  const geo = new THREE.InstancedBufferGeometry();
  // two wings hinged along the body; x = how far out on the wing, z = along the body
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0, 0, 0.5, -1, 0, 0.72, -1, 0, -0.62, 0, 0, -0.5, 0, 0, 0.5, 1, 0, 0.72, 1, 0, -0.62], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0.09, 0, 0.84, 1, 1, 1, 0, 0, 0.09, 0, 0.84, 1, 1, 1, 0], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]);
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
  geo.instanceCount = A.length / 4;
  const mat = new THREE.ShaderMaterial({
    name: 'Butterflies',
    uniforms: { ...U },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      ${COMMON}
      attribute vec4 iA;   // home (x, y, z), its own time
      attribute vec4 iB;   // how far it wanders, wing length, wing beats per second, kind
      varying vec3 vWorld; varying vec2 vUv; varying float vKind;
      void main() {
        float ph = iA.w * 6.2832, t = uTime;
        // a wandering, unhurried flight around its flowers
        vec3 w = vec3(sin(t * 0.31 + ph) + 0.45 * sin(t * 1.13 + ph * 2.7), 0.0, cos(t * 0.27 + ph * 1.9) + 0.45 * sin(t * 0.97 + ph * 3.3)) * iB.x;
        vec2 dw = vec2(0.31 * cos(t * 0.31 + ph) + 0.5085 * cos(t * 1.13 + ph * 2.7), -0.27 * sin(t * 0.27 + ph * 1.9) + 0.4365 * cos(t * 0.97 + ph * 3.3));
        float flap = sin(t * iB.z * 6.2832 + ph * 7.0);
        vec3 p = iA.xyz + w;
        p.y += 0.26 * sin(t * 0.83 + ph * 4.0) + 0.09 * sin(t * 2.9 + ph) - flap * 0.03;
        vec2 f2 = normalize(dw + vec2(1e-4, 0.0));
        vec3 f = vec3(f2.x, 0.0, f2.y);
        vec3 r = vec3(f.z, 0.0, -f.x);
        float ang = 0.22 + 1.08 * (0.5 + 0.5 * flap);
        float u = abs(position.x), sgn = sign(position.x);
        vec3 lp = vec3(sgn * u * cos(ang), u * sin(ang), position.z) * iB.y * smoothstep(0.45, 1.1, distance(p, cameraPosition));
        vec3 wp = p + r * lp.x + vec3(0.0, lp.y, 0.0) + f * lp.z;
        vWorld = wp; vUv = uv; vKind = iB.w;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vWorld; varying vec2 vUv; varying float vKind;
      void main() {
        // the outline of a fore wing and a hind wing
        float fore = length((vUv - vec2(0.50, 0.66)) / vec2(0.52, 0.34));
        float hind = length((vUv - vec2(0.40, 0.27)) / vec2(0.42, 0.28));
        float d = min(fore, hind);
        if (d > 1.0) discard;
        vec3 base = vKind < 0.5 ? vec3(0.900, 0.890, 0.820) : vKind < 1.5 ? vec3(0.930, 0.760, 0.150) : vKind < 2.5 ? vec3(0.880, 0.400, 0.080) : vec3(0.300, 0.450, 0.900);
        float margin = smoothstep(0.60, 0.96, d) * (vKind < 1.5 ? 0.35 : 0.85);
        vec3 col = mix(base, vec3(0.060, 0.050, 0.045), margin);
        col = mix(col, vec3(0.050, 0.045, 0.040), 1.0 - smoothstep(0.030, 0.075, vUv.x));   // the body
        vec3 V = normalize(cameraPosition - vWorld);
        float back = pow(max(dot(-V, uSunDir), 0.0), 2.0);
        float sh = treeShade(vWorld.xz) * cloudShade(vWorld.xz);
        vec3 lit = col * (uSunCol * (0.42 + 0.50 * back) * sh + uSkyAmb * 0.95);
        gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
        ${TAIL}
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'butterflies';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.layers.set(1);   // too small to matter in the mirror image of the valley
  return mesh;
}

export function makeLife(U, { amount, flowers }) {
  const group = new THREE.Group();
  group.name = 'life';
  const birds = makeBirds(U, amount);
  group.add(birds);
  const butterflies = makeButterflies(U, amount, flowers || []);
  if (butterflies) group.add(butterflies);
  return { group, birds: birds.geometry.instanceCount, butterflies: butterflies ? butterflies.geometry.instanceCount : 0 };
}
