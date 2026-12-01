// The sound of the valley, made in the browser: running water, a breeze in the leaves, birds.
// No sound file is downloaded, and nothing plays until the visitor asks for it.
//
//   buildValleySound(ctx)  the whole instrument on any audio context (also an offline one, for checks)
//   initAmbience({ … })    the button in the header and the link to the journey

// mulberry32: the same small generator the landscape uses
function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// —— raw material ——
// noise that can be looped without a click: the tail is folded into the beginning
function noiseBuffer(ctx, seconds, pink, seed) {
  const sr = ctx.sampleRate, n = Math.floor(sr * seconds), fold = Math.floor(sr * 0.08);
  const x = new Float32Array(n + fold), rnd = rng(seed);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n + fold; i++) {
    const w = rnd() * 2 - 1;
    if (pink) {   // Paul Kellet's economy filter: equal energy in every octave
      b0 = 0.99765 * b0 + w * 0.0990460;
      b1 = 0.96300 * b1 + w * 0.2965164;
      b2 = 0.57000 * b2 + w * 1.0526913;
      x[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    } else x[i] = w;
  }
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = x[i];
  for (let i = 0; i < fold; i++) {
    const u = i / fold;
    d[i] = x[i] * Math.sqrt(u) + x[n + i] * Math.sqrt(1 - u);
  }
  return buf;
}
// a slowly wandering value between -1 and 1 (it closes on itself, so it loops);
// kept at a low sample rate: it only steers filters and volumes
function wanderBuffer(ctx, seconds, perSecond, seed) {
  const sr = 8000, n = Math.floor(sr * seconds), rnd = rng(seed);
  const K = Math.max(2, Math.round(seconds * perSecond)), knots = new Float32Array(K + 1);
  for (let k = 0; k < K; k++) knots[k] = rnd() * 2 - 1;
  knots[K] = knots[0];
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const u = i / n * K, k = Math.floor(u), c = (1 - Math.cos(Math.PI * (u - k))) / 2;
    d[i] = knots[k] * (1 - c) + knots[k + 1] * c;
  }
  return buf;
}
// the echo of an open valley: a short, soft tail
function echoBuffer(ctx, seconds, seed) {
  const sr = ctx.sampleRate, n = Math.floor(sr * seconds), rnd = rng(seed);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = (rnd() * 2 - 1) * Math.exp(-t * 4.2) * (t < 0.012 ? t / 0.012 : 1);
    }
  }
  return buf;
}

// how loud the valley is at its fullest: a quiet background, never the main thing on the page
export const LEVEL = 0.42;

export function buildValleySound(ctx, seed = 2026) {
  const rnd = rng(seed);
  const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filter = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; return b; };
  const pan = (p) => {
    if (!ctx.createStereoPanner) return gain(1);
    const s = ctx.createStereoPanner(); s.pan.value = p; return s;
  };
  const sources = [];
  const loop = (buf, rate, offset) => {
    const s = ctx.createBufferSource();
    s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.start(0, offset * buf.duration);
    sources.push(s);
    return s;
  };

  const white = noiseBuffer(ctx, 2.5, false, seed + 1);
  const pink = noiseBuffer(ctx, 5, true, seed + 2);
  const quick = wanderBuffer(ctx, 16, 11, seed + 3);   // the pitch of a bubble
  const slow = wanderBuffer(ctx, 16, 1.4, seed + 4);   // how a trickle comes and goes

  // —— out: everything → a gentle limiter → the level the visitor hears ——
  const out = gain(0);
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -16; limit.knee.value = 14; limit.ratio.value = 3.5; limit.attack.value = 0.008; limit.release.value = 0.28;
  limit.connect(out);

  // —— water ——
  const water = gain(0.5);
  water.connect(limit);
  // the body of the stream: a soft rush, deeper near a cascade
  const rush = gain(0.3);
  loop(pink, 1, 0).connect(filter('lowpass', 1500, 0.4)).connect(filter('highpass', 140, 0.5)).connect(rush).connect(water);
  const roar = gain(0);   // the weight of falling water, only close to a cascade
  loop(pink, 0.83, 0.37).connect(filter('lowpass', 420, 0.5)).connect(roar).connect(water);
  // the babble: a handful of broad voices, each in its own register; the loudness of each comes and goes
  // (slowly, as a trickle does, and quickly, as bubbles do) and its pitch wanders a little
  const voices = [[420, 2.2, 0.95, -0.4], [760, 3.0, 1.05, 0.3], [1250, 3.5, 1.0, -0.15], [2000, 4.0, 0.78, 0.55], [3100, 4.5, 0.48, -0.6], [4600, 4.5, 0.26, 0.15]];
  const babble = gain(1);
  babble.connect(water);
  const wsrc = loop(white, 1, 0);
  for (const [f, q, level, where] of voices) {
    const bp = filter('bandpass', f, q);
    const fm = gain(f * 0.22);
    loop(quick, 0.8 + rnd() * 0.5, rnd()).connect(fm).connect(bp.frequency);
    const vg = gain(level);
    const am1 = gain(level * 0.48), am2 = gain(level * 0.40);
    loop(slow, 0.7 + rnd() * 0.7, rnd()).connect(am1).connect(vg.gain);
    loop(quick, 0.45 + rnd() * 0.5, rnd()).connect(am2).connect(vg.gain);
    wsrc.connect(bp).connect(vg).connect(pan(where)).connect(babble);
  }

  // —— breeze: a low breath of air and the rustle of leaves above it ——
  const air = gain(0.05), leaves = gain(0.012);
  loop(pink, 0.71, 0.6).connect(filter('bandpass', 360, 0.5)).connect(air).connect(limit);
  const rustle = filter('highpass', 2600, 0.5);
  loop(white, 0.9, 0.4).connect(rustle).connect(filter('lowpass', 7500, 0.5)).connect(leaves);
  // the rustle shimmers a little by itself
  const shimmer = gain(1);
  const sm = gain(0.45);
  loop(slow, 1.9, rnd()).connect(sm).connect(shimmer.gain);
  leaves.connect(shimmer).connect(limit);

  // —— birds ——
  const birds = gain(1.4);
  birds.connect(limit);
  const far = ctx.createConvolver();
  far.buffer = echoBuffer(ctx, 1.5, seed + 5);
  const farLevel = gain(0.55);
  birds.connect(far).connect(farLevel).connect(limit);

  // one note of a song: a pure tone that glides from f0 to f1
  function note(t, f0, f1, dur, vol, dest, tremble) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const rise = Math.min(0.014, dur * 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + rise);
    g.gain.setValueAtTime(vol, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (tremble) {
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = tremble; lg.gain.value = f0 * 0.035;
      l.connect(lg).connect(o.frequency);
      l.start(t); l.stop(t + dur + 0.03);
    }
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.03);
  }
  // songs: each returns how long it lasts
  const SONGS = {
    // a small bird in the willows: a few quick rising or falling notes
    tweet(t, dest, r) {
      const n = 3 + Math.floor(r() * 4), base = 2700 + r() * 1500;
      let at = t;
      for (let i = 0; i < n; i++) {
        const f = base * (0.9 + r() * 0.3), up = r() < 0.6 ? 1.18 + r() * 0.2 : 0.78 + r() * 0.1, d = 0.06 + r() * 0.05;
        note(at, f, f * up, d, 0.10 + r() * 0.05, dest);
        at += d + 0.06 + r() * 0.09;
      }
      return at - t;
    },
    // a dry rapid trill, one pitch
    trill(t, dest, r) {
      const n = 9 + Math.floor(r() * 8), f = 4100 + r() * 1300, step = 0.052 + r() * 0.012;
      for (let i = 0; i < n; i++) note(t + i * step, f * (1 - i * 0.004), f * (1 - i * 0.004) * 0.94, 0.032, 0.07 * (0.6 + 0.4 * Math.sin(Math.PI * (i + 0.5) / n)), dest);
      return n * step;
    },
    // a lark high above the meadow: a long tumbling run of notes
    lark(t, dest, r) {
      const n = 16 + Math.floor(r() * 14);
      let at = t, f = 3300 + r() * 900;
      for (let i = 0; i < n; i++) {
        f = Math.min(5400, Math.max(2600, f * (0.8 + r() * 0.45)));
        const d = 0.045 + r() * 0.05;
        note(at, f, f * (0.86 + r() * 0.3), d, 0.065 + r() * 0.03, dest, r() < 0.3 ? 38 : 0);
        at += d + 0.025 + r() * 0.05;
      }
      return at - t;
    },
    // two notes, see-saw, three or four times
    seesaw(t, dest, r) {
      const n = 3 + Math.floor(r() * 2), hi = 4300 + r() * 500, lo = hi * 0.79;
      for (let i = 0; i < n; i++) {
        note(t + i * 0.32, hi, hi * 0.985, 0.11, 0.085, dest);
        note(t + i * 0.32 + 0.15, lo, lo * 0.98, 0.12, 0.085, dest);
      }
      return n * 0.32;
    },
    // a cuckoo somewhere on the wooded side of the valley
    cuckoo(t, dest, r) {
      const n = 2 + Math.floor(r() * 3), hi = 588 * (0.985 + r() * 0.03), lo = hi * 0.794;
      for (let i = 0; i < n; i++) {
        const at = t + i * 1.12;
        note(at, hi * 1.012, hi, 0.21, 0.21, dest);
        note(at, hi * 2.024, hi * 2, 0.19, 0.022, dest);
        note(at + 0.31, lo * 1.008, lo * 0.992, 0.33, 0.21, dest);
        note(at + 0.31, lo * 2.016, lo * 1.984, 0.30, 0.020, dest);
      }
      return n * 1.12;
    },
  };
  // two singers, each with its own place between the ears and its own favourite songs
  const singers = [
    { where: pan(-0.55), songs: ['tweet', 'tweet', 'trill', 'seesaw', 'lark'], next: 1.2, gap: [2.5, 9], r: rng(seed + 11) },
    { where: pan(0.5), songs: ['tweet', 'lark', 'seesaw', 'trill', 'tweet'], next: 4.5, gap: [4, 13], r: rng(seed + 12) },
    { where: pan(0.15), songs: ['cuckoo'], next: 11, gap: [18, 50], r: rng(seed + 13) },
  ];
  // the cuckoo calls from far away: softer, duller
  const distant = filter('lowpass', 1500, 0.5);
  const distantLevel = gain(0.55);
  distant.connect(distantLevel).connect(singers[2].where);
  for (const s of singers) s.where.connect(birds);
  let started = null;

  return {
    output: out,
    // 0 … 1: how loud the whole valley is (fades in and out)
    fade(level, seconds = 0.9) {
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setTargetAtTime(level * LEVEL, t, seconds / 3);
    },
    // how the valley sounds from where the visitor stands:
    //   water 0 … 1 (far from the cascades … right below one), wind as the breeze blows (about 0.35 … 1.4)
    set({ water: w = 0.5, wind = 0.8 }) {
      const t = ctx.currentTime, k = 0.5;
      water.gain.setTargetAtTime(0.16 + 0.52 * w, t, k);
      roar.gain.setTargetAtTime(0.55 * w * w * w, t, k);
      const b = Math.max(0, wind - 0.3);
      air.gain.setTargetAtTime(0.028 + 0.085 * b, t, k);
      leaves.gain.setTargetAtTime(0.006 + 0.030 * b * b, t, k);
      birds.gain.setTargetAtTime(1.8 - 0.7 * w, t, k);
    },
    // let the singers sing: call now and then; `lively` 0 … 1 thins or thickens the chorus
    sing(lively = 1) {
      const now = ctx.currentTime;
      if (started == null) { started = now; for (const s of singers) s.next += now; }
      for (const s of singers) {
        if (now < s.next) continue;
        const name = s.songs[Math.floor(s.r() * s.songs.length)];
        const dest = name === 'cuckoo' ? distant : s.where;
        const len = SONGS[name](now + 0.06, dest, s.r);
        s.next = now + len + (s.gap[0] + s.r() * (s.gap[1] - s.gap[0])) / Math.max(0.25, lively);
      }
    },
    stop() { for (const s of sources) { try { s.stop(); } catch (e) { /* already stopped */ } } },
  };
}

// how much water is heard at place T of the journey (see js/scene/journey.js); -1 = no journey
function waterAt(T) {
  if (!(T >= 0)) return 0.5;
  if (T < 1) return 0.34 + 0.50 * T;                          // coming down to the first cascade
  if (T <= 7) return 0.84 + 0.10 * Math.cos(2 * Math.PI * T);   // right below a cascade it is loudest
  if (T < 8) return 0.94 - 0.42 * (T - 7);                    // the mouth of the stream
  if (T < 9) return 0.52 - 0.26 * (T - 8);
  return 0.26;                                                // the calm pool: the cascades are behind us
}

export function initAmbience({ button, state }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!button || !AC) return null;   // without Web Audio the button stays hidden
  button.hidden = false;
  const root = document.documentElement;
  let ctx = null, sound = null, on = false, timer = 0, sleep = 0;

  function show() {
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Байгалийн дууг унтраах' : 'Байгалийн дууг асаах');
    root.classList.toggle('snd-on', on);
  }
  function follow() {
    if (!on || !sound) return;
    const s = (state && state()) || {};
    const w = waterAt(s.place);
    sound.set({ water: w, wind: s.wind == null ? 0.8 : s.wind });
    sound.sing(1 - 0.45 * w);
  }
  function start() {
    try {
      if (!ctx) {
        ctx = new AC();
        sound = buildValleySound(ctx);
        sound.output.connect(ctx.destination);
      }
      clearTimeout(sleep);
      if (ctx.state !== 'running') ctx.resume();
    } catch (e) {
      console.warn('[valley] sound is off:', e);
      button.hidden = true;
      return;
    }
    on = true;
    show();
    follow();
    sound.fade(1, 1.4);
    clearInterval(timer);
    timer = setInterval(follow, 220);
  }
  function stop() {
    on = false;
    show();
    clearInterval(timer);
    if (!sound) return;
    sound.fade(0, 0.5);
    clearTimeout(sleep);
    sleep = setTimeout(() => { if (!on && ctx && ctx.state === 'running') ctx.suspend(); }, 1200);
  }
  button.addEventListener('click', () => (on ? stop() : start()));
  // a hidden page is a silent page
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !on) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });
  show();
  return { get on() { return on; }, get context() { return ctx; }, get sound() { return sound; } };
}
