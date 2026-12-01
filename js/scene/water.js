// The water: a ribbon for the stream (it follows the cascades) and a sheet for the pool, one shader for both.
// Per vertex the mesh knows how deep the water is, how fast it runs and how clear it is; the shader turns that into
// a surface with ripples, a mirror of the valley (Fresnel), the bed seen through the water, sun glitter and foam.
import * as THREE from 'three';
import { COMMON, CLOUDS, BED, TAIL } from './atmosphere.js';
import { LAKE, cx, halfWidth, level, levelAt, height, clarity, faceAmount, foamBelow, flowSpeed, smoothstep } from './world.js';

const Z_FAR = -560, Z_END = 4.5;   // further up the valley the river is lost in the haze

function attrs(n) {
  return { pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), flow: new Float32Array(n * 4), water: new Float32Array(n * 4) };
}
function toGeometry(a, idx) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(a.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(a.nor, 3));
  geo.setAttribute('aFlow', new THREE.BufferAttribute(a.flow, 4));
  geo.setAttribute('aWater', new THREE.BufferAttribute(a.water, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}
function gridIndex(nx, nz) {
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let t = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const p0 = j * nx + i, p1 = p0 + 1, p2 = p0 + nx, p3 = p2 + 1;
    idx[t++] = p0; idx[t++] = p2; idx[t++] = p1;
    idx[t++] = p1; idx[t++] = p2; idx[t++] = p3;
  }
  return idx;
}

// the stream: rows across the flow, from far up the valley down to the mouth
function streamGeometry(q) {
  const zs = [];
  const fine = 0.4 / q;
  for (let z = Z_END; z >= -97; z -= fine) zs.push(z);
  let z = zs[zs.length - 1], step = fine;
  while (z > Z_FAR) { step = Math.min(step * 1.03, 12); z -= step; zs.push(z); }
  zs.reverse();
  const NC = 17, nz = zs.length, a = attrs(NC * nz);
  let tau = 0;
  for (let j = 0; j < nz; j++) {
    const zz = zs[j];
    if (j > 0) tau += (zz - zs[j - 1]) / flowSpeed((zz + zs[j - 1]) * 0.5);
    const c = cx(zz), s = cx(zz + 0.5) - cx(zz - 0.5), k = Math.sqrt(1 + s * s);
    const hw = halfWidth(zz), speed = flowSpeed(zz), clar = clarity(zz);
    const fade = (1 - smoothstep(-3, 4, zz)) * smoothstep(Z_FAR, Z_FAR + 230, zz);
    for (let i = 0; i < NC; i++) {
      const u = i / (NC - 1) * 2 - 1;
      const off = u * (hw + 1.7);
      const x = c + off * k;
      const y = level(x, zz);
      const o = (j * NC + i) * 3, f = (j * NC + i) * 4;
      a.pos[o] = x; a.pos[o + 1] = y; a.pos[o + 2] = zz;
      const dx = (level(x + 0.2, zz) - level(x - 0.2, zz)) / 0.4, dz = (level(x, zz + 0.2) - level(x, zz - 0.2)) / 0.4;
      const l = Math.hypot(dx, 1, dz);
      a.nor[o] = -dx / l; a.nor[o + 1] = 1 / l; a.nor[o + 2] = -dz / l;
      a.flow[f] = off; a.flow[f + 1] = tau * (1 + 0.3 * u * u); a.flow[f + 2] = speed * (1 - 0.35 * u * u); a.flow[f + 3] = clar;
      a.water[f] = y - height(x, zz);
      a.water[f + 1] = faceAmount(x, zz); a.water[f + 2] = foamBelow(x, zz); a.water[f + 3] = fade;
    }
  }
  return toGeometry(a, gridIndex(NC, nz));
}

// the pool: a flat sheet, deeper towards the middle
function lakeGeometry(q) {
  const cell = 0.8 / q;
  const x0 = LAKE.x - LAKE.rx * 1.28, x1 = LAKE.x + LAKE.rx * 1.28, z0 = -7, z1 = LAKE.z + LAKE.rz * 1.28;
  const nx = Math.ceil((x1 - x0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1, a = attrs(nx * nz);
  for (let j = 0; j < nz; j++) {
    const zz = z0 + j * cell;
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * cell, o = (j * nx + i) * 3, f = (j * nx + i) * 4;
      a.pos[o] = x; a.pos[o + 1] = 0; a.pos[o + 2] = zz;
      a.nor[o + 1] = 1;
      const mouth = Math.exp(-Math.hypot(x - cx(1), zz - 1) / 9);   // the current of the stream dies out in the pool
      a.flow[f] = x; a.flow[f + 1] = zz / 0.36; a.flow[f + 2] = 0.04 + 0.34 * mouth; a.flow[f + 3] = 1;
      a.water[f] = -height(x, zz); a.water[f + 1] = 0; a.water[f + 2] = 0; a.water[f + 3] = 1;
    }
  }
  return toGeometry(a, gridIndex(nx, nz));
}

export function makeWater(U, renderer, q, reflectScale) {
  const uniforms = {
    ...U,
    uReflTex: { value: null },
    uReflMatrix: { value: new THREE.Matrix4() },
    uReflY: { value: 0 },
    uReflOn: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    name: 'Water',
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec4 aFlow;    // across (m), travel time (s), speed (m/s), clarity
      attribute vec4 aWater;   // depth (m), cascade face, foam below a cascade, fade
      uniform mat4 uReflMatrix;
      uniform float uReflY;
      varying vec3 vWorld; varying vec3 vNormal; varying vec4 vFlow; varying vec4 vWater; varying vec4 vRefl;
      void main() {
        vWorld = position; vNormal = normal; vFlow = aFlow; vWater = aWater;
        // the mirror image is rendered for one water level; other levels look it up along the same ray
        vec3 m = position; m.y += 2.0 * (uReflY - position.y);
        vRefl = uReflMatrix * vec4(m, 1.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      ${CLOUDS}
      ${BED}
      uniform sampler2D uReflTex;
      uniform float uReflOn;
      varying vec3 vWorld; varying vec3 vNormal; varying vec4 vFlow; varying vec4 vWater; varying vec4 vRefl;

      void main() {
        float depth = vWater.x;
        float alpha = smoothstep(0.0, 0.07, depth) * vWater.w;
        if (alpha < 0.004) discard;

        vec2 p = vWorld.xz;
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = distance(cameraPosition, vWorld);
        float speed = vFlow.z, clar = vFlow.w, face = vWater.y, foamB = vWater.z;
        float turb = 1.0 - clar;

        // —— surface: wind ripples (fixed to the land) + ripples carried by the current ——
        vec2 w1 = texture2D(uRipples, p * 0.071 + uTime * vec2(0.010, 0.006)).rg - 0.5;
        vec2 w2 = texture2D(uRipples, p * 0.23 + uTime * vec2(-0.017, 0.021)).rg - 0.5;
        vec2 w3 = texture2D(uRipples, p * 0.83 + uTime * vec2(0.031, -0.024)).rg - 0.5;
        vec2 a = vec2(vFlow.x * 0.21, (vFlow.y - uTime) * 0.20);
        vec2 f1 = texture2D(uRipples, a).rg - 0.5;
        vec2 f2 = texture2D(uRipples, a * vec2(2.3, 2.1) + vec2(0.37, uTime * 0.07)).rg - 0.5;
        float flowAmt = clamp(speed * 0.9, 0.0, 1.6);
        float calm = 1.0 / (1.0 + flowAmt * 1.2);
        float nearK = 1.0 - smoothstep(4.0, 60.0, dist);
        vec2 slope = (w1 * 0.16 + w2 * 0.20 + w3 * 0.20 * nearK) * (0.55 + 0.45 * calm) + (f1 * 0.42 + f2 * 0.34) * flowAmt;
        slope *= 1.0 - 0.45 * smoothstep(150.0, 900.0, dist);
        vec3 Ng = normalize(vNormal);
        vec3 N = normalize(Ng + vec3(slope.x, 0.0, slope.y));

        float shade = treeShade(p) * cloudShade(p);
        float sunDown = max(uSunDir.y, 0.0);

        // —— mirror ——
        float ndv = max(dot(N, V), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 R = reflect(-V, N); R.y = abs(R.y); R = normalize(R);
        vec3 refl = skyColor(R);
        // without the mirror image: the banks and hills still darken the water near the horizon
        refl = mix(refl, vec3(0.045, 0.105, 0.040) * (uSunCol * 0.35 + uSkyAmb), (1.0 - smoothstep(0.03, 0.17, R.y)) * 0.7 * (1.0 - uReflOn));
        if (uReflOn > 0.0 && vRefl.w > 0.0) {
          vec2 ruv = vRefl.xy / vRefl.w + slope * vec2(0.07, 0.13);
          vec3 img = texture2D(uReflTex, clamp(ruv, 0.002, 0.998)).rgb;
          refl = mix(refl, img, uReflOn);
        }

        // —— through the water: the bed, lit by the sun and its dancing net of light ——
        vec3 Vr = refract(-V, N, 0.75);
        float path = depth / max(-Vr.y, 0.3);
        vec2 bxz = p + Vr.xz * path;
        vec3 bed = bedColor(bxz);
        // the net of light: bright curves where two slowly moving ripple fields meet
        vec2 cuv = bxz * 0.17;
        vec4 r1 = texture2D(uRipples, cuv + uTime * vec2(0.012, 0.007));
        vec4 r2 = texture2D(uRipples, cuv * 1.37 + vec2(0.31, 0.57) - uTime * vec2(0.010, -0.011));
        float cd = abs((r1.b * 0.6 + r1.a * 0.4) - (r2.b * 0.6 + r2.a * 0.4));
        float caust = pow(max(0.0, 1.0 - cd * 2.6), 5.0) * (1.0 - smoothstep(9.0, 30.0, dist));
        vec3 bedLit = bed * (uSunCol * sunDown * shade * (0.66 + 0.60 * caust * clar * smoothstep(0.02, 0.35, depth)) + uSkyAmb * 0.7);
        // clear water takes the red light first; cloudy water hides the bed
        vec3 ext = mix(vec3(0.46, 0.085, 0.050), vec3(2.5, 2.2, 2.4), pow(turb, 1.5));
        vec3 T = exp(-ext * (path + depth * 0.5));
        vec3 body = mix(vec3(0.012, 0.150, 0.230), vec3(0.215, 0.280, 0.225), turb) * (uSunCol * sunDown * 0.36 * shade + uSkyAmb * 0.78);
        vec3 refr = bedLit * T + body * (1.0 - T);

        vec3 col = mix(refr, refl, fres);

        // —— sun glitter ——
        vec2 g = texture2D(uRipples, p * 2.1 + uTime * vec2(0.05, -0.04)).rg - 0.5;
        vec3 Ns = normalize(N + vec3(g.x, 0.0, g.y) * 0.30 * (1.0 - smoothstep(10.0, 140.0, dist)));
        float nh = max(dot(Ns, normalize(uSunDir + V)), 0.0);
        col += uSunCol * (pow(nh, 380.0) * 7.0 + pow(nh, 48.0) * 0.22) * shade;
        // around the glitter the low sun scatters small sparks that come and go with the ripples
        float tw = texture2D(uNoise, p * 4.3 + uTime * vec2(0.23, -0.19)).b * texture2D(uNoise, p * 1.37 - uTime * vec2(0.11, 0.07)).g;
        float sparks = smoothstep(0.36, 0.54, tw) * pow(nh, 22.0) * (1.0 - smoothstep(25.0, 150.0, dist));
        col += uSunCol * sparks * 1.5 * shade;

        // —— white water ——
        // falling water: long streaks carried down the face, glassy water between them
        vec2 fw = vec2(vFlow.x, vFlow.y - uTime);
        float s1 = texture2D(uNoise, vec2(fw.x * 0.50, fw.y * 0.30)).g;
        float s2 = texture2D(uNoise, vec2(fw.x * 1.30 + 0.3, fw.y * 0.50)).r;
        float faceFoam = smoothstep(0.12, 0.55, face) * smoothstep(0.30, 0.60, s1 * 0.6 + s2 * 0.4 + face * 0.20);
        // below a cascade: churned white, breaking into patches that drift away and melt
        vec2 pw = p * 0.33 + vec2(0.0, -uTime * 0.21);
        float b1 = texture2D(uNoise, pw).g;
        float b2 = texture2D(uNoise, pw * 2.7 + vec2(0.2, -uTime * 0.10)).b;
        float churn = b1 * 0.62 + b2 * 0.38;
        float fine = texture2D(uNoise, p * 2.9 + vec2(0.0, -uTime * 0.5)).a;
        float baseFoam = smoothstep(0.78 - foamB * 0.60, 1.06 - foamB * 0.52, churn + foamB * 0.16) * smoothstep(0.03, 0.22, foamB) * (0.55 + 0.45 * smoothstep(0.25, 0.7, fine)) * (0.45 + 0.55 * foamB);
        // a thin white line where moving water meets stones and banks
        float edgeFoam = (1.0 - smoothstep(0.02, 0.17, depth)) * smoothstep(0.50, 0.75, b1) * clamp(speed * 1.6, 0.10, 1.0) * 0.7;
        float foam = clamp(faceFoam * 0.92 + baseFoam + edgeFoam, 0.0, 1.0);
        vec3 foamCol = vec3(0.86, 0.90, 0.93) * (uSunCol * 0.27 * shade + uSkyAmb * 0.80) * (0.90 + 0.20 * b2);
        col = mix(col, foamCol, foam);

        gl_FragColor = vec4(applyFog(col, vWorld), alpha);
        ${TAIL}
      }`,
  });

  const stream = new THREE.Mesh(streamGeometry(q), mat);
  stream.name = 'stream';
  const lake = new THREE.Mesh(lakeGeometry(q), mat);
  lake.name = 'pool';
  lake.renderOrder = 10;
  stream.renderOrder = 11;
  for (const m of [stream, lake]) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); }

  // —— mirror image of the valley, rendered from below the water ——
  let rt = null;
  const mirror = new THREE.PerspectiveCamera();
  mirror.layers.set(0);   // the land, trees, rocks and sky; not the water itself, not the grass
  const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _t = new THREE.Vector3();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  let enabled = reflectScale > 0, scale = reflectScale;

  function resize(w, h) {
    if (!enabled) return;
    const rw = Math.max(64, Math.round(w * scale)), rh = Math.max(64, Math.round(h * scale));
    if (rt && rt.width === rw && rt.height === rh) return;
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(rw, rh, { colorSpace: THREE.SRGBColorSpace, depthBuffer: true, generateMipmaps: false });
    uniforms.uReflTex.value = rt.texture;
  }

  function renderMirror(scene, camera) {
    if (!enabled || !rt) { uniforms.uReflOn.value = 0; return; }
    const y = levelAt(camera.position.z);
    uniforms.uReflY.value = y;
    mirror.position.set(camera.position.x, 2 * y - camera.position.y, camera.position.z);
    _f.set(0, 0, -1).applyQuaternion(camera.quaternion); _f.y = -_f.y;
    _u.set(0, 1, 0).applyQuaternion(camera.quaternion); _u.y = -_u.y;
    mirror.up.copy(_u);
    mirror.lookAt(_t.copy(mirror.position).add(_f));
    mirror.fov = camera.fov; mirror.aspect = camera.aspect; mirror.near = camera.near; mirror.far = camera.far;
    const v = camera.view;
    if (v && v.enabled) mirror.setViewOffset(v.fullWidth, v.fullHeight, -v.offsetX, v.offsetY, v.width, v.height);
    else { mirror.clearViewOffset(); mirror.updateProjectionMatrix(); }
    mirror.updateMatrixWorld(true);
    mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
    uniforms.uReflMatrix.value.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

    U.uClipY.value = y - 0.04;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(scene, mirror);
    renderer.setRenderTarget(prev);
    U.uClipY.value = -1e5;
    uniforms.uReflOn.value = 1;
  }

  return {
    stream, lake, resize, renderMirror,
    get mirrorOn() { return enabled; },
    setMirror(on) { enabled = on && reflectScale > 0; if (!enabled) uniforms.uReflOn.value = 0; },
  };
}
