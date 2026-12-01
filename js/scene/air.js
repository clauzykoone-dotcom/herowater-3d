// The air of the valley: seeds and pollen drifting in the morning light,
// and the fine spray that hangs below every cascade.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng } from './noise.js';
import { CASCADES, cx, halfWidth, lipShift, cascadeBottom } from './world.js';

export function makeAir(U, { amount }) {
  const rnd = rng(1618);
  const px = { value: 800 };   // how many pixels one metre covers at a distance of one metre
  const group = new THREE.Group();
  group.name = 'air';

  // —— seeds and pollen: a cloud of small lights that stays around the camera ——
  const N = Math.round(440 * amount);
  const seed = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) seed[i] = rnd();
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  mGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const motes = new THREE.Points(mGeo, new THREE.ShaderMaterial({
    name: 'Motes',
    uniforms: { ...U, uPx: px },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      ${COMMON}
      uniform float uPx;
      attribute vec4 aSeed;   // a place in the cloud (x, y, z), how big it is
      varying float vA;
      void main() {
        const vec3 BOX = vec3(26.0, 9.0, 26.0);
        vec3 q = aSeed.xyz * BOX;
        // they ride on the breeze, rising and sinking as they go
        q.xz += uWind * uTime * (0.20 + 0.30 * aSeed.w);
        q.x += sin(uTime * 0.37 + aSeed.z * 31.0) * 0.4;
        q.y += sin(uTime * 0.21 + aSeed.x * 40.0) * 0.5 + uTime * 0.03 * (aSeed.w - 0.35);
        // the cloud wraps around the camera, so there are always some in sight
        vec3 c = cameraPosition + vec3(0.0, 2.5, 0.0);
        vec3 rel = mod(q - c + BOX * 0.5, BOX) - BOX * 0.5;
        vec3 wp = c + rel;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float dist = max(-mv.z, 0.05);
        float size = mix(0.010, 0.028, aSeed.w * aSeed.w);
        gl_PointSize = clamp(size * uPx / dist, 1.3, 6.0);
        // against the low sun they light up; elsewhere they are barely there
        vec3 dir = normalize(wp - cameraPosition);
        float sd = max(dot(dir, uSunDir), 0.0);
        float edge = (1.0 - smoothstep(9.0, 13.0, length(rel.xz))) * smoothstep(0.7, 2.4, dist);
        vA = edge * (0.07 + 0.80 * sd * sd * sd) * (0.5 + 0.5 * sin(uTime * 1.7 + aSeed.y * 60.0) * sin(uTime * 0.9 + aSeed.x * 23.0));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = dot(q, q);
        if (r > 1.0) discard;
        float a = (1.0 - r) * (1.0 - r) * vA;
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.78), a);
        ${TAIL}
      }`,
  }));
  motes.frustumCulled = false;
  motes.renderOrder = 30;
  motes.layers.set(1);
  group.add(motes);

  // —— spray: soft puffs that rise from the foot of each cascade and drift off with the air ——
  const per = Math.max(8, Math.round(34 * amount));
  const base = new Float32Array(7 * per * 4), sp = new Float32Array(7 * per * 4);
  for (let k = 0; k < 7; k++) {
    const c = CASCADES[k], z0 = c.z + 1.2, xc = cx(z0), hw = halfWidth(z0);
    for (let i = 0; i < per; i++) {
      const o = (k * per + i) * 4;
      const across = rnd() * 2 - 1, x = xc + across * hw * 0.92;
      base[o] = x; base[o + 1] = cascadeBottom(k); base[o + 2] = c.z - lipShift(x) + 1.05; base[o + 3] = 0.6 + rnd() * 0.8;
      sp[o] = rnd(); sp[o + 1] = rnd(); sp[o + 2] = rnd(); sp[o + 3] = 1 / (2.6 + rnd() * 2.4);
    }
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(7 * per * 3), 3));
  sGeo.setAttribute('aBase', new THREE.BufferAttribute(base, 4));
  sGeo.setAttribute('aSeed', new THREE.BufferAttribute(sp, 4));
  const spray = new THREE.Points(sGeo, new THREE.ShaderMaterial({
    name: 'Spray',
    uniforms: { ...U, uPx: px },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      ${COMMON}
      uniform float uPx;
      attribute vec4 aBase;   // the foot of the fall (x, y, z), how big this puff grows
      attribute vec4 aSeed;   // sideways drift, how high it rises, its own time, how fast it lives
      varying float vA; varying vec3 vWorld;
      void main() {
        float u = fract(aSeed.z + uTime * aSeed.w);
        vec3 wp = aBase.xyz;
        wp.y += 0.04 + u * (0.35 + 1.25 * aSeed.y);
        wp.z += 0.15 + u * 1.5;                                  // carried on by the stream
        wp.x += (aSeed.x - 0.5) * u * 0.9;
        wp.xz += uWind * u * u * 1.3 * uWindAmt;                 // and away with the breeze
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float dist = max(-mv.z, 0.05);
        float size = (0.30 + 0.95 * u) * aBase.w;                // the puff grows as it thins
        gl_PointSize = clamp(size * uPx / dist, 2.0, 110.0);
        vA = sin(3.14159 * u) * (1.0 - 0.55 * u) * 0.17 * smoothstep(0.8, 3.0, dist);
        vWorld = wp;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying float vA; varying vec3 vWorld;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = dot(q, q);
        if (r > 1.0) discard;
        float a = (1.0 - r) * (1.0 - r) * vA;
        vec3 dir = normalize(vWorld - cameraPosition);
        float sd = max(dot(dir, uSunDir), 0.0);
        float sh = treeShade(vWorld.xz) * cloudShade(vWorld.xz);
        // lit from behind by the low sun, the spray glows
        vec3 col = vec3(0.93, 0.96, 1.0) * (uSunCol * (0.20 + 0.50 * sd * sd) * sh + uSkyAmb * 0.85);
        gl_FragColor = vec4(applyFog(col, vWorld), a);
        ${TAIL}
      }`,
  }));
  spray.frustumCulled = false;
  spray.renderOrder = 14;   // over the water it rises from
  spray.layers.set(1);
  group.add(spray);

  return {
    group,
    update(camera, bufferHeight) {
      px.value = bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    },
  };
}
