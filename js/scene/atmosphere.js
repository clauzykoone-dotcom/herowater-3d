// Light and air shared by every material of the valley: one sun, one sky, one haze, one morning mist.
// The uniform objects are shared by reference, so setting a value once updates every shader.
import * as THREE from 'three';

const deg = THREE.MathUtils.degToRad;
// An early summer morning: the sun stands low, ahead and to the left of the journey,
// so the grass and the leaves glow against the light and the water glitters towards the camera.
const SUN_LEFT = deg(31), SUN_UP = deg(20);

export function makeAtmosphere(tex) {
  const sun = new THREE.Vector3(-Math.sin(SUN_LEFT) * Math.cos(SUN_UP), Math.sin(SUN_UP), -Math.cos(SUN_LEFT) * Math.cos(SUN_UP)).normalize();
  const wind = new THREE.Vector2(0.86, 0.5).normalize();
  return {
    uTime: { value: 0 },
    uSunDir: { value: sun },
    uSunCol: { value: new THREE.Vector3(1.0, 0.86, 0.67).multiplyScalar(3.05) },
    uSkyAmb: { value: new THREE.Vector3(0.40, 0.51, 0.72).multiplyScalar(1.0) },
    uGroundAmb: { value: new THREE.Vector3(0.23, 0.26, 0.14).multiplyScalar(0.85) },
    uFogDensity: { value: 0.00042 },
    uMist: { value: 1 },          // how much morning mist lies in the valley (0 … 1)
    uClipY: { value: -1e5 },
    uNoise: { value: tex.noise },
    uCells: { value: tex.cells },
    uRipples: { value: tex.ripples },
    uLeaves: { value: tex.leaves },
    uShadowTex: { value: null },
    uShadowRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uWind: { value: wind },
    uWindAmt: { value: 1 },       // the breeze rises and falls (set every frame)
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
uniform float uMist;
uniform float uClipY;
uniform sampler2D uNoise;
uniform sampler2D uCells;
uniform sampler2D uRipples;
uniform sampler2D uShadowTex;
uniform vec4 uShadowRect;
uniform vec2 uWind;
uniform float uWindAmt;

// morning sky: soft blue overhead, pale at the horizon and warm where the sun has just risen
vec3 skyBase(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  float sd = max(dot(d, uSunDir), 0.0);
  float toward = dot(normalize(d.xz + vec2(1e-5)), normalize(uSunDir.xz)) * 0.5 + 0.5;
  vec3 zen = vec3(0.075, 0.225, 0.590);
  vec3 mid = vec3(0.215, 0.440, 0.790);
  vec3 hor = mix(vec3(0.610, 0.745, 0.880), vec3(0.990, 0.860, 0.690), toward * toward * toward * 0.88);
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.30, h));
  c = mix(c, zen, smoothstep(0.18, 0.95, h));
  float low = 1.0 - h * 0.7;
  c += vec3(1.0, 0.80, 0.54) * (pow(sd, 4.0) * 0.20 * low + pow(sd, 26.0) * 0.30);
  return c;
}
// the colour of the haze in a given direction = the sky just above the horizon there
vec3 fogColor(vec3 d) {
  vec2 h = normalize(d.xz + vec2(1e-5));
  return skyBase(normalize(vec3(h.x, 0.05, h.y)));
}
// the floor of the valley at a given z, as one plain ramp: the mist lies on it
float valleyFloor(float z) {
  float up = max(0.0, -99.0 - z);
  return 9.25 * (1.0 - smoothstep(-99.0, 9.0, z)) + 0.004 * up + 0.000012 * up * up;
}
vec3 applyFog(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float dist = length(v);
  vec3 dir = v / max(dist, 1e-4);
  float hm = max(0.0, (wp.y + cameraPosition.y) * 0.5);
  float f = 1.0 - exp(-dist * uFogDensity * exp(-hm * 0.0016));
  vec3 haze = fogColor(dir);
  col = mix(col, haze, f);

  // morning mist: thick near the ground, gone a few metres up; the sight line is followed through it
  const float H = 5.5;
  float hc = abs(cameraPosition.y - valleyFloor(cameraPosition.z));   // (the mirror camera stands below the ground)
  float hf = max(0.0, wp.y - valleyFloor(wp.z));
  float dh = (hf - hc) / H;
  float ec = exp(-hc / H);
  float mean = abs(dh) > 0.02 ? (ec - exp(-hf / H)) / dh : ec;
  // it lies in patches that drift slowly with the air
  float lying = texture2D(uNoise, wp.xz * 0.0042 + uTime * vec2(0.0021, 0.0008)).r;
  float tau = dist * 0.0039 * mean * (0.40 + 1.25 * lying) * uMist;
  float m = (1.0 - exp(-tau)) * 0.84;
  float sd = max(dot(dir, uSunDir), 0.0);
  vec3 mist = mix(haze * 1.04, vec3(1.06, 0.96, 0.82), 0.22 + 0.62 * sd * sd * sd);
  return mix(col, mist, m);
}
vec3 hemi(vec3 n) { return mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5); }
// slow shadows of the clouds drifting over the valley
float cloudShade(vec2 xz) {
  float n = texture2D(uNoise, xz * 0.0011 + uTime * vec2(0.0040, 0.0015)).r;
  return mix(0.64, 1.0, smoothstep(0.34, 0.58, 1.0 - n));
}
// baked soft shadows of trees and rocks (1 = lit)
float treeShade(vec2 xz) {
  vec2 uv = (xz - uShadowRect.xy) * uShadowRect.zw;
  vec2 e = min(uv, 1.0 - uv);
  float inside = step(0.0, min(e.x, e.y));
  return 1.0 - texture2D(uShadowTex, uv).r * 0.62 * inside;
}
`;

// Soft morning clouds on the sky dome; also what the calm water reflects.
export const CLOUDS = /* glsl */`
float cloudDensity(vec3 d) {
  vec2 p = d.xz / (d.y + 0.14) * 0.36 + uTime * vec2(0.0030, 0.0011);
  float n = texture2D(uNoise, p * 0.31).r * 0.56
          + texture2D(uNoise, p * 0.83 + vec2(0.31, 0.17)).g * 0.30
          + texture2D(uNoise, p * 2.30 - uTime * vec2(0.0016, 0.0)).b * 0.14;
  return smoothstep(0.52, 0.78, n) * smoothstep(0.012, 0.14, d.y);
}
vec3 skyColor(vec3 d) {
  vec3 c = skyBase(d);
  if (d.y > 0.0) {
    float dens = cloudDensity(d);
    float sd = max(dot(d, uSunDir), 0.0);
    // the low sun lights the clouds from the side: warm where it reaches, cool blue-grey in their shade
    vec3 lit = vec3(1.0, 0.955, 0.885) * (0.90 + 0.60 * pow(sd, 4.0));
    vec3 shade = vec3(0.60, 0.66, 0.79);
    vec3 cc = mix(lit, shade, smoothstep(0.30, 1.0, dens) * 0.62);
    cc = mix(skyBase(normalize(vec3(d.x, 0.03, d.z))) * 1.08, cc, smoothstep(0.0, 0.26, d.y));
    c = mix(c, cc, dens * 0.90);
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

// The meadow's colours, shared by the ground and by the blades that stand on it:
// fresh green, olive, sun-dried straw on the dry rises, darker blue-green where the ground stays damp.
export const MEADOW = /* glsl */`
vec3 meadowColor(vec2 p, float nFresh, vec4 nBroad) {
  vec3 g = mix(vec3(0.062, 0.128, 0.030), vec3(0.150, 0.222, 0.048), smoothstep(0.28, 0.72, nFresh));
  g = mix(g, vec3(0.285, 0.262, 0.092), smoothstep(0.54, 0.84, nBroad.g) * 0.62);
  g = mix(g, vec3(0.040, 0.104, 0.046), smoothstep(0.58, 0.88, nBroad.b) * 0.50);
  return g;
}
`;

export const TAIL = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
