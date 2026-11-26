// The sky: one box around the camera, painted per pixel (gradient, sun, drifting clouds).
import * as THREE from 'three';
import { COMMON, CLOUDS, TAIL } from './atmosphere.js';

export function makeSky(U) {
  const mat = new THREE.ShaderMaterial({
    name: 'Sky',
    uniforms: { ...U },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;   // always at the far plane, whatever the camera does
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      ${CLOUDS}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = skyColor(d);
        float sd = max(dot(d, uSunDir), 0.0);
        float veil = d.y > 0.0 ? cloudDensity(d) : 0.0;
        float disc = smoothstep(0.99972, 0.99990, sd);
        c += vec3(1.0, 0.95, 0.84) * (disc * 5.0 + pow(sd, 700.0) * 1.3 + pow(sd, 90.0) * 0.32) * (1.0 - veil * 0.85);
        gl_FragColor = vec4(c, 1.0);
        ${TAIL}
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;   // after the land: most of it is hidden behind hills
  return mesh;
}
