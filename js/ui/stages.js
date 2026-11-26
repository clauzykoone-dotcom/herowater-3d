// The list of the seven stages. One stage is highlighted at a time:
//   – the one the camera is passing (set by the journey), or
//   – the one the visitor points at, focuses or taps.
// Works on its own too (no WebGL): then it simply keeps the stage the visitor chose.

export function initStages() {
  const buttons = [...document.querySelectorAll('#stage-list .stage')];
  const figures = [...document.querySelectorAll('.dg-st')];
  let markers = [];
  let scrollStage = 0;   // from the camera
  let hover = 0;         // pointer over a row or a marker
  let focus = 0;         // keyboard focus
  let chosen = 0;        // tapped / clicked; stays until the camera moves on
  let pick = null;
  let shown = -1;
  const listeners = [];

  const active = () => hover || focus || chosen || scrollStage;

  function render() {
    const a = active();
    if (a === shown) return;
    shown = a;
    for (const b of buttons) {
      const on = Number(b.dataset.stage) === a;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    }
    for (const f of figures) f.classList.toggle('is-active', Number(f.dataset.stage) === a);
    for (const m of markers) m.classList.toggle('is-active', Number(m.dataset.stage) === a);
    for (const fn of listeners) fn(a);
  }

  function bind(el, k) {
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hover = k; render(); } });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && hover === k) { hover = 0; render(); } });
    el.addEventListener('focus', () => { focus = k; render(); });
    el.addEventListener('blur', () => { if (focus === k) { focus = 0; render(); } });
    el.addEventListener('click', () => {
      chosen = k;
      render();
      if (pick) pick(k);
    });
  }
  buttons.forEach((b) => bind(b, Number(b.dataset.stage)));
  for (const f of figures) f.addEventListener('click', () => { chosen = Number(f.dataset.stage); render(); });

  // nothing drives the list when there is no camera: start with the first stage
  if (!document.documentElement.classList.contains('is-3d')) chosen = 1;
  render();

  return {
    bind,
    addMarkers(els) { markers = els; shown = -1; render(); },
    setScrollStage(k) {
      if (k === scrollStage) return;
      scrollStage = k;
      // the camera has moved on: let the list follow it again
      if (document.documentElement.classList.contains('is-3d')) chosen = 0;
      render();
    },
    setPickHandler(fn) { pick = fn; },
    onChange(fn) { listeners.push(fn); },
    active,
  };
}
