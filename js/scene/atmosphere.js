// Light and air shared by every material of the valley: one sun, one sky, one haze.
// The uniform objects are shared by reference, so setting a value once updates every shader.
import * as THREE from 'three';

const deg = THREE.MathUtils.degToRad;
// The sun stands ahead and to the left of the journey, so the water glitters towards the camera.
const SUN_LEFT = deg(33), SUN_UP = deg(31);

export function makeAtmosphere(tex) {
  const sun = new THREE.Vector3(-Math.sin(SUN_LEFT) * Math.cos(SUN_UP), Math.sin(SUN_UP), -Math.cos(SUN_LEFT) * Math.cos(SUN_UP)).normalize();
  const wind = new THREE.Vector2(0.86, 0.5).normalize();
  return {
    uTime: { value: 0 },
    uSunDir: { value: sun },
    uSunCol: { value: new THREE.Vector3(1.0, 0.93, 0.80).multiplyScalar(2.55) },
    uSkyAmb: { value: new THREE.Vector3(0.36, 0.50, 0.74).multiplyScalar(1.0) },
    uGroundAmb: { value: new THREE.Vector3(0.21, 0.27, 0.13).multiplyScalar(0.85) },
    uFogDensity: { value: 0.00040 },
    uClipY: { value: -1e5 },
    uNoise: { value: tex.noise },
    uCells: { value: tex.cells },
    uRipples: { value: tex.ripples },
    uShadowTex: { value: null },
    uShadowRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uWind: { value: wind },
    uWindAmt: { value: 1 },
  };
}

// GLSL: declarations + helpers. Safe to include in vertex and fragment shaders.
export const COMMON = /* glsl */`
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform float uFogDensity;
uniform float uClipY;
uniform sampler2D uNoise;
uniform sampler2D uCells;
uniform sampler2D uRipples;
uniform sampler2D uShadowTex;
uniform vec4 uShadowRect;
uniform vec2 uWind;
uniform float uWindAmt;

// clear summer sky: deep blue overhead, pale haze at the horizon, warm glow around the sun
vec3 skyBase(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  vec3 zen = vec3(0.050, 0.200, 0.610);
  vec3 mid = vec3(0.150, 0.390, 0.800);
  vec3 hor = vec3(0.530, 0.720, 0.890);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.24, h));
  c = mix(c, zen, smoothstep(0.16, 0.95, h));
  float sd = max(dot(d, uSunDir), 0.0);
  float low = 1.0 - h * 0.7;
  c += vec3(1.0, 0.86, 0.64) * (pow(sd, 5.0) * 0.13 * low + pow(sd, 32.0) * 0.26);
  return c;
}
// the colour of the haze in a given direction = the sky just above the horizon there
vec3 fogColor(vec3 d) {
  vec2 h = normalize(d.xz + vec2(1e-5));
  return skyBase(normalize(vec3(h.x, 0.05, h.y)));
}
vec3 applyFog(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float dist = length(v);
  float hm = max(0.0, (wp.y + cameraPosition.y) * 0.5);
  float f = 1.0 - exp(-dist * uFogDensity * exp(-hm * 0.0016));
  return mix(col, fogColor(v / max(dist, 1e-4)), f);
}
vec3 hemi(vec3 n) { return mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5); }
// slow shadows of the clouds drifting over the valley
float cloudShade(vec2 xz) {
  float n = texture2D(uNoise, xz * 0.0011 + uTime * vec2(0.0040, 0.0015)).r;
  return mix(0.62, 1.0, smoothstep(0.36, 0.60, 1.0 - n));
}
// baked soft shadows of trees and rocks (1 = lit)
float treeShade(vec2 xz) {
  vec2 uv = (xz - uShadowRect.xy) * uShadowRect.zw;
  vec2 e = min(uv, 1.0 - uv);
  float inside = step(0.0, min(e.x, e.y));
  return 1.0 - texture2D(uShadowTex, uv).r * 0.58 * inside;
}
`;

// Soft cumulus on the sky dome; also what the calm water reflects.
export const CLOUDS = /* glsl */`
float cloudDensity(vec3 d) {
  vec2 p = d.xz / (d.y + 0.14) * 0.36 + uTime * vec2(0.0030, 0.0011);
  float n = texture2D(uNoise, p * 0.31).r * 0.56
          + texture2D(uNoise, p * 0.83 + vec2(0.31, 0.17)).g * 0.30
          + texture2D(uNoise, p * 2.30 - uTime * vec2(0.0016, 0.0)).b * 0.14;
  return smoothstep(0.50, 0.74, n) * smoothstep(0.012, 0.14, d.y);
}
vec3 skyColor(vec3 d) {
  vec3 c = skyBase(d);
  if (d.y > 0.0) {
    float dens = cloudDensity(d);
    float sd = max(dot(d, uSunDir), 0.0);
    vec3 lit = vec3(1.0, 0.985, 0.95) * (0.90 + 0.55 * pow(sd, 5.0));
    vec3 shade = vec3(0.60, 0.69, 0.82);
    vec3 cc = mix(lit, shade, smoothstep(0.30, 1.0, dens) * 0.6);
    cc = mix(skyBase(normalize(vec3(d.x, 0.03, d.z))) * 1.08, cc, smoothstep(0.0, 0.26, d.y));
    c = mix(c, cc, dens * 0.93);
  }
  return c;
}
`;

// Pebbles and sand: the shore, and the bed seen through clear water, use the same stones.
export const BED = /* glsl */`
vec3 bedColor(vec2 xz) {
  vec4 c1 = texture2D(uCells, xz * 0.62);
  vec4 c2 = texture2D(uCells, xz * 0.21 + vec2(0.4, 0.1));
  vec3 sand = vec3(0.36, 0.31, 0.22);
  vec3 stone = mix(vec3(0.20, 0.19, 0.18), vec3(0.50, 0.46, 0.40), c1.g);
  float peb = smoothstep(0.04, 0.16, c1.b);
  float big = smoothstep(0.05, 0.14, c2.b) * step(0.55, c2.g);
  vec3 c = mix(sand * 0.8, stone * (0.8 + 0.4 * (1.0 - c1.r)), peb);
  c = mix(c, mix(vec3(0.24, 0.23, 0.22), vec3(0.44, 0.42, 0.38), c2.g), big * 0.8);
  return c;
}
`;

export const TAIL = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
