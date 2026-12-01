// HERO WATER · 3D valley — entry point.
// The page works without any of this (plain HTML + CSS); the scripts add the plan picker, the stage highlight
// and, when WebGL is available, the living valley behind the page.
import { initStages } from './ui/stages.js';
import { initPlans } from './ui/plans.js';
import { initAmbience } from './audio/ambience.js';

const root = document.documentElement;
const stages = initStages();
initPlans();

// which section is on screen → mark its link in the header
const links = [...document.querySelectorAll('.hdr__nav a')];
if (links.length && 'IntersectionObserver' in window) {
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const a = byId.get(e.target.id);
      if (a) { if (e.isIntersecting) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
    }
  }, { rootMargin: '-45% 0px -45% 0px' });
  for (const id of byId.keys()) { const el = document.getElementById(id); if (el) io.observe(el); }
}

// the sound of the valley follows the journey and the breeze when there is a valley; otherwise it simply plays
let valley = null;
const ambience = initAmbience({
  button: document.getElementById('sound'),
  state: () => (valley ? { place: valley.journey.place, wind: valley.wind } : { place: -1, wind: 0.8 }),
});
if (new URLSearchParams(location.search).has('debug')) window.__sound = ambience;   // ?debug — a handle for checks

function noValley(err) {
  valley = null;
  if (err) console.warn('[valley] 3D scene is off:', err);
  root.classList.remove('is-3d', 'is-3d-still', 'is-ready', 'is-live');
  root.classList.add('no-webgl');
}

const mode = root.classList.contains('is-3d') ? 'motion' : root.classList.contains('is-3d-still') ? 'still' : 'none';
if (mode !== 'none') {
  import('./scene/app.js')
    .then((m) => m.start({
      canvas: document.getElementById('scene3d'),
      marks: document.getElementById('marks'),
      veil: document.getElementById('veil'),
      mode, stages,
      onLost: noValley,
    }))
    .then((api) => { valley = api; })
    .catch(noValley);
}
