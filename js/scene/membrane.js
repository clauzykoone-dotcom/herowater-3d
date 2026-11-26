// The membrane idea, shown on the water where the stream enters the pool:
// a thin translucent sheet stands across the current; dull grey-beige specks drift up to it and are held back,
// small blue beads slip through and go on. Nothing here is a picture of the device — it is only the principle.
import * as THREE from 'three';
import { COMMON, TAIL } from './atmosphere.js';
import { rng } from './noise.js';
import { cx } from './world.js';
import { SHEET_Z } from './journey.js';

const HALF = 1.3, TALL = 0.5;     // the sheet: 2.6 m wide, 0.5 m above the water
const UP = 3.6, DOWN = 2.6;       // how far up and down the current the particles travel

export function makeMembrane(U, quality) {
  const sx = cx(SHEET_Z);
  const root = new THREE.Group();
  root.name = 'membrane';
  root.visible = false;
  const show = { value: 0 };
  const rnd = rng(1234);

  // —— the sheet ——
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, TALL).translate(sx, TALL / 2 + 0.004, SHEET_Z),
    new THREE.ShaderMaterial({
      name: 'MembraneSheet',
      uniforms: { ...U, uShow: show },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        varying vec2 vUv; varying vec3 vWorld;
        void main() {
          vUv = uv; vWorld = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */`
        ${COMMON}
        uniform float uShow;
        varying vec2 vUv; varying vec3 vWorld;
        void main() {
          vec3 V = normalize(cameraPosition - vWorld);
          float ends = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          float top = 1.0 - smoothstep(0.60, 1.0, vUv.y);
          // fine pores in staggered rows
          vec2 g = vUv * vec2(${(HALF * 2).toFixed(2)}, ${TALL.toFixed(2)}) * 52.0;
          g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5;
          float pore = smoothstep(0.36, 0.22, length(fract(g) - 0.5));
          float poreVis = 1.0 - smoothstep(2.5, 7.0, distance(cameraPosition, vWorld));
          float glance = pow(1.0 - abs(V.z), 2.0);
          float shimmer = 0.92 + 0.08 * sin(vUv.x * 40.0 + uTime * 0.7);
          vec3 col = mix(vec3(0.60, 0.86, 1.0), vec3(1.0), 0.40 + 0.4 * glance) * (uSunCol * 0.24 + uSkyAmb * 0.86);
          float a = (0.44 + 0.30 * glance) * (1.0 - pore * 0.55 * poreVis) * shimmer;
          // a bright line where the sheet meets the water, a fine light edge on top
          float foot = 1.0 - smoothstep(0.0, 0.06, vUv.y);
          float rim = smoothstep(0.50, 0.56, vUv.y) * (1.0 - smoothstep(0.56, 0.62, vUv.y));
          a += foot * 0.45 + rim * 0.5;
          col += vec3(0.5, 0.8, 1.0) * foot * 0.25 + vec3(0.6) * rim;
          gl_FragColor = vec4(applyFog(col, vWorld), clamp(a, 0.0, 0.94) * ends * top * uShow);
          ${TAIL}
        }`,
    })
  );
  sheet.renderOrder = 20;
  sheet.frustumCulled = false;
  root.add(sheet);

  // —— what is held back: dull grey-beige specks floating on the water ——
  const N1 = quality > 0.6 ? 72 : 44;
  const specks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.ShaderMaterial({
      name: 'MembraneSpecks',
      uniforms: { ...U, uShow: show },
      vertexShader: /* glsl */`
        varying vec3 vWorld; varying vec3 vNormal; varying float vTone;
        attribute float aTone;
        void main() {
          vec4 wp = instanceMatrix * vec4(position, 1.0);
          vWorld = wp.xyz; vNormal = normalize(mat3(instanceMatrix) * normal); vTone = aTone;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${COMMON}
        varying vec3 vWorld; varying vec3 vNormal; varying float vTone;
        void main() {
          if (vWorld.y < uClipY) discard;
          vec3 N = normalize(vNormal);
          vec3 col = mix(vec3(0.270, 0.245, 0.200), vec3(0.430, 0.395, 0.330), vTone);
          col *= mix(0.55, 1.0, smoothstep(0.0, 0.03, vWorld.y));   // wet below
          vec3 lit = col * (uSunCol * clamp(dot(N, uSunDir) * 0.6 + 0.4, 0.0, 1.0) + hemi(N));
          gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
          ${TAIL}
        }`,
    }),
    N1
  );
  specks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  specks.frustumCulled = false;
  const tone = new Float32Array(N1), grains = [];
  for (let i = 0; i < N1; i++) {
    const size = 0.020 + rnd() * rnd() * 0.040;
    tone[i] = rnd();
    grains.push({
      size, x: sx + (rnd() * 2 - 1) * (HALF - 0.12),
      stop: -(0.03 + size + rnd() * rnd() * 0.75),      // most of them pile up close to the sheet
      phase: rnd(), rate: 1 / (17 + rnd() * 10), slide: (rnd() - 0.5) * 0.25,
      sx: 0.8 + rnd() * 0.5, sy: 0.55 + rnd() * 0.3, rx: rnd() * 6.3, ry: rnd() * 6.3, spin: (rnd() - 0.5) * 0.6,
    });
  }
  specks.geometry.setAttribute('aTone', new THREE.InstancedBufferAttribute(tone, 1));
  root.add(specks);
  const d = new THREE.Object3D();
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  // —— what passes: small blue beads ——
  const N2 = quality > 0.6 ? 120 : 70;
  const seed = new Float32Array(N2 * 4);
  for (let i = 0; i < N2; i++) {
    seed[i * 4] = sx + (rnd() * 2 - 1) * (HALF - 0.1);
    seed[i * 4 + 1] = rnd();
    seed[i * 4 + 2] = 1 / (9 + rnd() * 6);
    seed[i * 4 + 3] = 0.011 + rnd() * 0.009;
  }
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N2 * 3), 3));
  bGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const beadU = { ...U, uShow: show, uPx: { value: 600 } };
  const beads = new THREE.Points(bGeo, new THREE.ShaderMaterial({
    name: 'MembraneBeads',
    uniforms: beadU,
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      uniform float uTime, uPx;
      attribute vec4 aSeed;   // x, phase, rate, radius
      varying float vSide; varying float vFade;
      void main() {
        float p = fract(aSeed.y + uTime * aSeed.z);
        float z = mix(${(SHEET_Z - UP).toFixed(2)}, ${(SHEET_Z + DOWN).toFixed(2)}, p);
        vSide = smoothstep(${(SHEET_Z - 0.05).toFixed(2)}, ${(SHEET_Z + 0.35).toFixed(2)}, z);
        vFade = smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.88, 1.0, p));
        float bob = sin(uTime * 1.3 + aSeed.y * 40.0) * 0.004;
        vec3 wp = vec3(aSeed.x + sin(uTime * 0.4 + aSeed.y * 23.0) * 0.03, aSeed.w * 0.9 + 0.006 + bob, z);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_PointSize = max(1.5, aSeed.w * mix(0.85, 1.25, vSide) * 2.0 * uPx / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uShow;
      varying float vSide; varying float vFade;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = length(q);
        if (r > 1.0) discard;
        // a small glossy bead: deep blue rim, clean-water blue body, a white glint
        vec3 col = mix(vec3(0.045, 0.250, 0.700), vec3(0.040, 0.500, 0.940), 1.0 - r * r);
        col = mix(col * 0.72, col * 1.15, vSide);
        float glint = smoothstep(0.34, 0.0, length(q - vec2(-0.32, -0.34)));
        col = mix(col, vec3(1.0), glint * 0.85);
        gl_FragColor = vec4(col, smoothstep(1.0, 0.82, r) * vFade * uShow * mix(0.80, 1.0, vSide));
        ${TAIL}
      }`,
  }));
  beads.frustumCulled = false;
  beads.renderOrder = 21;
  beads.layers.set(1);
  root.add(beads);

  function update(t, place, camera, bufferHeight) {
    const s = 1 - Math.min(1, Math.max(0, (Math.abs(place - 8) - 0.45) / 0.55));
    const on = s > 0.001;
    if (on !== root.visible) root.visible = on;
    if (!on) return;
    show.value = s * s * (3 - 2 * s);
    beadU.uPx.value = bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (let i = 0; i < N1; i++) {
      const g = grains[i];
      const p = (g.phase + t * g.rate) % 1;
      let z, x = g.x, y = g.size * g.sy * 0.25, sc = g.size;
      if (p < 0.38) {                       // drifting in with the current
        const k = ease(p / 0.38);
        z = -UP + (g.stop + UP) * k;
        sc *= Math.min(1, p / 0.04);
      } else if (p < 0.88) {                // held back at the sheet
        const k = (p - 0.38) / 0.5;
        z = g.stop + Math.sin(t * 0.9 + i) * 0.006;
        x += g.slide * k;
      } else {                              // sinking away
        const k = (p - 0.88) / 0.12;
        z = g.stop; x += g.slide;
        y -= k * k * 0.08; sc *= 1 - k;
      }
      d.position.set(x, y + Math.sin(t * 1.1 + i * 1.7) * 0.003, SHEET_Z + z);
      const still = p < 0.38 ? 1 : 0.12;
      d.rotation.set(g.rx + t * g.spin * still, g.ry + t * g.spin * 0.7 * still, 0);
      d.scale.set(sc * g.sx * show.value, sc * g.sy * show.value, sc * show.value);
      d.updateMatrix();
      specks.setMatrixAt(i, d.matrix);
    }
    specks.instanceMatrix.needsUpdate = true;
  }

  return { root, update };
}
