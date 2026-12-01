// The valley: renderer, scene and the frame loop.
import * as THREE from 'three';
import { makeTextures } from './textures.js';
import { makeAtmosphere } from './atmosphere.js';
import { makeSky } from './sky.js';
import { makeTerrain } from './terrain.js';
import { makeWater } from './water.js';
import { makeRocks } from './rocks.js';
import { makeTrees, makeShadowTexture } from './trees.js';
import { makeGrass } from './grass.js';
import { makeMembrane } from './membrane.js';
import { makeLife } from './life.js';
import { makeAir } from './air.js';
import { makeJourney } from './journey.js';

// how much of everything a device gets
const QUALITY = {
  high: { terrain: 1.0, grass: 1.0, grassFar: 95, trees: 1.0, life: 1.0, air: 1.0, shadow: 1024, reflect: 0.5, pixels: 2.4e6, dpr: 2 },
  mid: { terrain: 0.72, grass: 0.5, grassFar: 80, trees: 0.7, life: 0.7, air: 0.6, shadow: 1024, reflect: 0.4, pixels: 1.5e6, dpr: 1.75 },
  low: { terrain: 0.55, grass: 0.24, grassFar: 62, trees: 0.5, life: 0.45, air: 0.35, shadow: 512, reflect: 0, pixels: 1.0e6, dpr: 1.5 },
};

function pickTier(params) {
  const asked = params.get('tier');
  if (asked && QUALITY[asked]) return asked;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600 || window.matchMedia('(pointer: coarse)').matches;
  const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
  if (mem <= 2 || cores <= 2) return 'low';
  if (small || mem <= 4 || cores <= 4) return 'mid';
  return 'high';
}

// the breeze rises and falls: calm moments, then a gust that runs through the grass and the leaves
export const breeze = (t) => Math.max(0.35, 0.80 + 0.30 * Math.sin(t * 0.113) + 0.20 * Math.sin(t * 0.049 + 1.7) + 0.10 * Math.sin(t * 0.37 + 0.4));

// give the browser a breath between the building steps (a frame, or 60 ms when frames are not coming)
const nextFrame = () => new Promise((r) => {
  let done = false;
  const go = () => { if (!done) { done = true; r(); } };
  requestAnimationFrame(go);
  setTimeout(go, 60);
});

export async function start({ canvas, marks, veil, mode, stages, onLost }) {
  const t0 = performance.now(), steps = [];
  const step = (name) => steps.push(name + ' ' + Math.round(performance.now() - t0));
  const motion = mode === 'motion';
  const params = new URLSearchParams(location.search);
  let tier = pickTier(params);

  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: false, stencil: false, powerPreference: 'high-performance',
    antialias: params.has('aa') ? params.get('aa') === '1' : Math.min(window.devicePixelRatio || 1, 2) < 1.75,
  });
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu) && !params.get('tier')) tier = 'low';
  const Q = { ...QUALITY[tier] };
  document.documentElement.classList.toggle('tier-low', tier === 'low');

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x9cc9ef, 1);

  const tex = makeTextures(renderer);
  const U = makeAtmosphere(tex);
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = true;
  const camera = new THREE.PerspectiveCamera(48, 1, 0.25, 9000);

  // frame state (declared before anything can ask for a frame)
  let time = motion ? 0 : 14.0, last = 0, raf = 0, running = false, lost = false, ready = false;
  let needsFrame = true;
  const invalidate = () => { needsFrame = true; if (!motion && ready) schedule(); };

  scene.add(makeSky(U));
  step('textures');
  await nextFrame();
  const terrain = makeTerrain(U, Q.terrain);
  scene.add(terrain.mesh);
  step('terrain');
  await nextFrame();
  const rocks = makeRocks(U);
  scene.add(rocks.mesh);
  const trees = makeTrees(U, Q.trees);
  scene.add(trees.group);
  makeShadowTexture(U, trees.shadows.concat(rocks.list.map((r) => ({ x: r.x, z: r.z, h: r.sy * 1.1, r: (r.sx + r.sz) * 0.5 }))), Q.shadow);
  step('rocks+trees');
  await nextFrame();
  const grass = makeGrass(U, Q.grass, Q.grassFar);
  scene.add(grass.group);
  step('grass');
  await nextFrame();
  const life = makeLife(U, { amount: Q.life, flowers: grass.flowers });
  scene.add(life.group);
  const air = makeAir(U, { amount: Q.air });
  scene.add(air.group);
  step('life');
  const water = makeWater(U, renderer, Q.terrain, Q.reflect);
  scene.add(water.lake, water.stream);
  camera.layers.enable(1);   // layer 1 = things the mirror image leaves out (water, grass)
  const membrane = makeMembrane(U, Q.grass);
  scene.add(membrane.root);
  step('water');
  await nextFrame();

  const journey = makeJourney({ camera, canvas, stagesUI: stages, marks, veil, motion, invalidate });
  if (!motion) stages.onChange(() => invalidate());

  // —— size ——
  let scale = 1;   // lowered by the frame-time watch below
  let sized = '';
  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    const budget = Math.sqrt(Q.pixels / (w * h));
    const pr = Math.max(0.6, Math.min(window.devicePixelRatio || 1, Q.dpr, budget) * scale);
    const key = w + 'x' + h + '@' + pr.toFixed(3);
    if (key !== sized) {   // a phone's address bar sliding away fires "resize" without changing the canvas
      sized = key;
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      water.resize(Math.round(w * pr), Math.round(h * pr));
    }
    const aspect = w / h;
    camera.aspect = aspect;
    // portrait screens get a taller lens so the valley keeps its width
    const base = 48, wantH = THREE.MathUtils.degToRad(40);
    camera.fov = aspect >= 1.15 ? base : THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(wantH / 2) / aspect)), base, 70);
    camera.updateProjectionMatrix();
    journey.measure();
    invalidate();
  }
  let resizeTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 120); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { journey.measure(); });
  window.addEventListener('load', () => journey.measure());
  resize();

  // —— frame ——
  function render(dt) {
    U.uTime.value = time;
    U.uWindAmt.value = breeze(time);
    journey.update(time, dt);
    membrane.update(time, journey.place, camera, renderer.domElement.height);
    air.update(camera, renderer.domElement.height);
    grass.update(camera);
    water.renderMirror(scene, camera);
    renderer.render(scene, camera);
  }

  // Frame-time watch: if the device cannot keep up, first drop the mirror image of the valley in the water,
  // then draw fewer tufts of grass, then give it fewer pixels.
  // Gaps longer than a quarter of a second are not slow frames (tab in the background, a pause), so they do not count.
  let slow = 0, fast = 0, warm = 90;
  const adaptive = !params.has('noadapt');
  function watch(dt) {
    if (!adaptive) return;
    if (warm > 0) { warm--; return; }
    if (dt > 0.25) return;
    if (dt > 0.029) slow++; else fast++;
    if (slow + fast < 90) return;
    if (slow > 50) {
      if (water.mirrorOn) water.setMirror(false);
      else if (grass.share > 0.6) grass.setShare(0.6);
      else if (scale > 0.62) { scale = Math.max(0.62, scale * 0.85); resize(); }
      warm = 60;
    }
    slow = fast = 0;
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    const raw = (now - last) / 1000;
    last = now;
    time += dt;
    render(dt);
    watch(raw);
  }
  function schedule() {
    if (motion || raf || lost) return;
    raf = requestAnimationFrame(() => { raf = 0; if (needsFrame) { needsFrame = false; render(0); } });
  }
  function run() {
    if (!motion || running || lost) return;
    running = true; last = performance.now(); warm = 30;
    raf = requestAnimationFrame(loop);
  }
  function pause() {
    running = false;
    cancelAnimationFrame(raf); raf = 0;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else if (motion) run(); else invalidate(); });

  // The browser may take the graphics context away (driver reset, memory pressure) and usually gives it back.
  // Meanwhile the still picture shows through; if the context does not return, the page stays in its plain form.
  const root = document.documentElement;
  // Fade the valley in over the still picture; the picture is switched off only once the fade has really ended
  // (in a background tab that can be much later than the clock says).
  function reveal() {
    root.classList.add('is-ready');
    if (!(parseFloat(getComputedStyle(canvas).transitionDuration) > 0)) { root.classList.add('is-live'); return; }
    canvas.addEventListener('transitionend', () => { if (!lost) root.classList.add('is-live'); }, { once: true });
  }
  let lostTimer = 0, gaveUp = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    lost = true; pause();
    root.classList.remove('is-ready', 'is-live');
    clearTimeout(lostTimer);
    lostTimer = setTimeout(() => { if (lost) { gaveUp = true; if (onLost) onLost('graphics context lost'); } }, 6000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(lostTimer);
    if (gaveUp) return;
    lost = false;
    render(0);
    reveal();
    if (motion) { if (!document.hidden) run(); } else invalidate();
  });

  // compile the shaders before the first frame, then fade the valley in over the still picture
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
  step('shaders');
  render(0);   // also builds the shader variants of the mirror pass, before anything is shown
  render(0);
  step('first frames');
  await nextFrame();
  ready = true;
  const bootMs = Math.round(performance.now() - t0);
  reveal();
  if (motion) { if (!document.hidden) run(); } else invalidate();

  const api = {
    renderer, scene, camera, journey, U, Q, tier, gpu, bootMs, steps, terrain, water, grass, trees, rocks, life, air, frame: render,
    get scale() { return scale; },
    get wind() { return U.uWindAmt.value; },   // the sound of the valley follows the same breeze
  };
  if (params.has('debug')) {
    // ?debug — handles for looking at one place of the journey and for timing a frame
    api.go = (y, frames = 70) => {
      window.scrollTo({ top: y, behavior: 'instant' });
      window.dispatchEvent(new Event('scroll'));
      for (let i = 0; i < frames; i++) render(0.1);
      return { y: Math.round(window.scrollY), place: Number(journey.place.toFixed(2)) };
    };
    api.at = (t) => { time = t; render(0); return Number(time.toFixed(2)); };   // look at a given moment
    api.stage = (k) => {
      const el = document.getElementById('shat'), len = el.offsetHeight - window.innerHeight;
      return api.go(el.offsetTop + len * (0.4 + (k - 1)) / 6.8 + 2);
    };
    api.section = (id, add = 0) => api.go(document.getElementById(id).offsetTop + add);
    api.bench = (n = 30) => {
      const px = new Uint8Array(4), ts = [];
      for (let i = 0; i < n; i++) {
        const t0 = performance.now();
        render(0.016);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        ts.push(performance.now() - t0);
      }
      ts.splice(0, 6); ts.sort((a, b) => a - b);
      return { median: Number(ts[ts.length >> 1].toFixed(1)), max: Number(ts[ts.length - 1].toFixed(1)), triangles: renderer.info.render.triangles };
    };
    window.__valley = api;
  }
  return api;
}
