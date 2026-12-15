import * as THREE from 'three';
import { pointAt, canalX, waterLevel, mapAt } from './terrain.js';

// Procedural sound avoids loop seams, audio downloads and device codec dependencies.
export function createSoundscape(camera, scene) {
  let ctx, master, ambiance, water, wood, egret, insects, brook, lake;
  let audible = false,
    night = 0,
    nextBird = 0,
    nextInsect = 0,
    nextBucket = 0,
    nextDrop = 0;
  let nextEgret = 0,
    nextRooster = 0,
    egretMesh,
    lastToggle = 0;
  const scratch = new THREE.Vector3(),
    forward = new THREE.Vector3(),
    vertical = new THREE.Vector3();
  const matrix = new THREE.Matrix4(),
    emitters = new Set();
  const sfxCache = new Map();
  const sfxLoading = new Set();
  const ambientLoops = [];
  let bgmGain = null,
    musicianGain = null,
    dialogueDuck = 1.0;

  function sfxUrl(file) {
    return globalThis.jinlinArt?.['sfx/' + file] || new URL('./art/sfx/' + file, import.meta.url).href;
  }
  function loadSfx(file, onReady = null) {
    if (!ctx || typeof fetch !== 'function') return;
    if (sfxCache.has(file)) {
      onReady?.(sfxCache.get(file));
      return;
    }
    if (sfxLoading.has(file)) return;
    sfxLoading.add(file);
    fetch(sfxUrl(file))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab && ctx.decodeAudioData ? ctx.decodeAudioData(ab.slice(0)) : null))
      .then((buf) => {
        if (buf) {
          sfxCache.set(file, buf);
          onReady?.(buf);
        }
      })
      .catch(() => {})
      .finally(() => sfxLoading.delete(file));
  }
  function startLoopBuffer(file, output, volume = 0.14) {
    loadSfx(file, (buf) => {
      if (!ctx || !output) return;
      const src = ctx.createBufferSource();
      const g = gain(output, volume);
      src.buffer = buf;
      src.loop = true;
      src.connect(g);
      src.start(clock(), between(0, Math.max(0.1, buf.duration * 0.5)));
      ambientLoops.push({ file, src, g, baseVol: volume });
      if (file === 'bgmusic.m4a') bgmGain = g;
      if (file === 'musician.m4a') musicianGain = g;
    });
  }
  function playSfx(file, volume = 0.28, rate = 1.0, offset = 0, duration = null, playWhenReady = false) {
    if (!audible || !ctx || ctx.state !== 'running') return false;
    const buf = sfxCache.get(file);
    if (!buf) {
      loadSfx(file, playWhenReady ? () => playSfx(file, volume, rate, offset, duration, false) : null);
      return playWhenReady;
    }
    const src = ctx.createBufferSource();
    const g = gain(master, volume);
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.connect(g);
    const now = clock();
    const startAt = Math.min(offset, Math.max(0, buf.duration - 0.12));
    if (duration !== null) {
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), now + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      src.start(now, startAt, duration + 0.02);
    } else {
      src.start(now, startAt);
    }
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    return true;
  }
  const SFX_PRELOAD = [
    'quest.m4a', 'quest-complete.m4a', 'title.m4a',
    'bubble-starts.m4a', 'bubble-ends.m4a',
    'jump-start.m4a', 'jump-land.m4a',
    'footsteps.m4a', 'footsteps-water.m4a',
    'emoji1.m4a', 'emoji2.m4a',
    'whoosh2.m4a', 'zoom-in-5.m4a', 'zoom-off-5.m4a',
    'click2.m4a', 'hover2.m4a', 'openbox-checklist.m4a', 'paper1.m4a',
    'step_dog_walk_stone.m4a', 'step_dog_run_stone.m4a',
    'step_cat_walk_soft.m4a', 'step_cat_run_soft.m4a',
    'step_paw_grass.m4a', 'step_paw_dirt.m4a',
    'step_paw_bridge.m4a', 'step_paw_water.m4a', 'step_paw_paddy.m4a',
    'pet_shiba_bark.m4a', 'pet_shiba_happy.m4a', 'pet_shiba_sniff.m4a', 'pet_shiba_roll.m4a',
    'pet_husky_awoo.m4a', 'pet_husky_bark.m4a',
    'pet_cat_meow.m4a', 'pet_cat_chirp.m4a', 'pet_cat_purr.m4a', 'pet_wet_shake.m4a',
    'sfx_spirit_fox.m4a', 'sfx_spirit_owl.m4a',
    'sfx_ball_bounce.m4a', 'sfx_ball_score.m4a', 'sfx_fw_launch.m4a', 'sfx_fw_burst.m4a',
    'sfx_koi_feed.m4a', 'sfx_oar_stroke.m4a', 'sfx_shutter.m4a',
    'sfx_animal_goose.m4a', 'sfx_animal_duck.m4a', 'sfx_animal_rooster.m4a',
    'sfx_animal_frog.m4a', 'sfx_animal_buffalo.m4a',
  ];
  const clock = () => ctx.currentTime;
  const between = (a, b) => a + Math.random() * (b - a);
  function gain(output, value = 1) {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(output);
    return node;
  }
  function filter(type, freq, q) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = freq;
    node.Q.value = q;
    return node;
  }
  function panner(radius, max = 160) {
    const node = ctx.createPanner();
    node.panningModel = 'HRTF';
    node.distanceModel = 'inverse';
    node.refDistance = radius;
    node.maxDistance = max;
    node.rolloffFactor = 1.65;
    node.connect(master);
    return node;
  }
  function locate(node, p) {
    if (node.positionX) {
      node.positionX.value = p.x;
      node.positionY.value = p.y;
      node.positionZ.value = p.z;
    } else node.setPosition(p.x, p.y, p.z);
  }
  function fixedAt(x, z, h, radius) {
    const node = panner(radius);
    locate(node, pointAt(x, z, h));
    return node;
  }
  let noise;
  function noiseBuffer() {
    // Construct a periodic texture, including its wrap segment, for continuous beds.
    const length = Math.floor(ctx.sampleRate * 3.8),
      buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const white = 2 * Math.random() - 1;
        prev = (prev + 0.1 * white) / 1.05;
        data[i] = prev * 1.65 + white * 0.2;
      }
      const overlap = Math.floor(ctx.sampleRate * 0.018);
      const gap = data[length - 1] - data[0];
      for (let i = 0; i < overlap; i++) {
        data[i] += gap * (1 - i / overlap) ** 2;
      }
    }
    return buffer;
  }
  function loop(output, freq, gainValue, rate, type = 'lowpass') {
    const source = ctx.createBufferSource(),
      f = filter(type, freq, 0.6),
      bus = gain(output, gainValue);
    source.buffer = noise;
    source.loop = true;
    source.playbackRate.value = rate;
    source.connect(f);
    f.connect(bus);
    source.start(0, between(0, 3));
    return bus;
  }
  function burst(output, when, duration, freq, volume, type = 'bandpass', q = 1.3) {
    const source = ctx.createBufferSource(),
      f = filter(type, freq, q),
      env = gain(output, 0);
    source.buffer = noise;
    env.gain.setValueAtTime(0.00001, when);
    env.gain.exponentialRampToValueAtTime(volume, when + Math.min(0.012, duration * 0.18));
    env.gain.exponentialRampToValueAtTime(0.00001, when + duration);
    source.connect(f);
    f.connect(env);
    source.start(when, between(0, 2));
    source.stop(when + duration + 0.015);
    source.onended = () => {
      source.disconnect();
      f.disconnect();
      env.disconnect();
    };
  }
  function tone(output, when, duration, from, to, volume, type = 'sine', rise = 0.13) {
    const oscillator = ctx.createOscillator(),
      env = gain(output, 0);
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, when);
    oscillator.frequency.exponentialRampToValueAtTime(to, when + duration);
    env.gain.setValueAtTime(0.00001, when);
    env.gain.exponentialRampToValueAtTime(volume, when + duration * rise);
    env.gain.exponentialRampToValueAtTime(0.00001, when + duration);
    oscillator.connect(env);
    oscillator.start(when);
    oscillator.stop(when + duration + 0.01);
    oscillator.onended = () => {
      oscillator.disconnect();
      env.disconnect();
    };
  }
  function init() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return false;
    ctx = new Context({ latencyHint: 'interactive' });
    master = gain(ctx.destination, 0);
    noise = noiseBuffer();
    ambiance = loop(master, 420, 0.13, 0.67);
    // Average a few distinct shore sources. The closest point of the long canal follows
    // the listener, so crossing either bridge or walking along the towpath sounds continuous.
    lake = fixedAt(-33, -52, 0.23, 6.5);
    brook = panner(4.7);
    water = loop(brook, 1310, 0.26, 1.02, 'bandpass');
    loop(lake, 740, 0.27, 0.77, 'bandpass');
    const pond = fixedAt(6, 38, 0.24, 5);
    loop(pond, 525, 0.21, 0.72, 'bandpass');
    wood = fixedAt(-72.1, 10.75, 1.1, 5.0);
    loop(wood, 1560, 0.28, 1.17, 'bandpass');
    egret = panner(7.5);
    insects = gain(master, 0);
    nextBird = nextEgret = clock() + 0.4;
    nextRooster = clock() + 3.5;
    nextDrop = nextBucket = nextInsect = clock();
    // Start real Abeto Messenger cozy acoustic BGM + lush ambient soundscapes first (avoid flooding slow networks!)
    startLoopBuffer('bgmusic.m4a', master, 0.16);
    startLoopBuffer('amb-base.m4a', master, 0.11);
    startLoopBuffer('amb-forest.m4a', master, 0.085);
    startLoopBuffer('amb-waterfalls.m4a', wood, 0.22);
    const musicianSpot = fixedAt(-9.8, -53.2, 0.8, 7.5);
    startLoopBuffer('musician.m4a', musicianSpot, 0.30);
    // Stagger SFX preloads in small batches so BGM and on-demand NPC voices load immediately
    const prioritySfx = SFX_PRELOAD.filter((f) => /^(step_|jump-|click2|paper1|pet_shiba_bark)/.test(f));
    const restSfx = SFX_PRELOAD.filter((f) => !prioritySfx.includes(f));
    for (const f of prioritySfx) loadSfx(f);
    let batchIdx = 0;
    const loadNextBatch = () => {
      if (!ctx || batchIdx >= restSfx.length) return;
      for (let k = 0; k < 4 && batchIdx < restSfx.length; k++) loadSfx(restSfx[batchIdx++]);
      if (batchIdx < restSfx.length) setTimeout(loadNextBatch, 750);
    };
    setTimeout(loadNextBatch, 1200);
    return true;
  }
  let userMutedManually = false;
  let nextPentatonic = 0;
  async function toggle() {
    if (!ctx && !init()) return false;
    const request = ++lastToggle;
    audible = !audible;
    userMutedManually = !audible;
    if (audible) {
      try {
        await ctx.resume();
      } catch {
        if (request === lastToggle) audible = false;
      }
      if (request === lastToggle && audible) master.gain.setTargetAtTime(0.64, clock(), 0.075);
    } else {
      master.gain.setTargetAtTime(0.00001, clock(), 0.025);
      setTimeout(() => {
        if (!audible && request === lastToggle && ctx.state === 'running')
          ctx.suspend().catch(() => {});
      }, 230);
    }
    return audible;
  }
  async function ensureEnabled() {
    if (userMutedManually) return false;
    if (audible && ctx?.state === 'running') return true;
    return toggle();
  }
  function syncListener() {
    const l = ctx.listener,
      p = camera.position;
    camera.getWorldDirection(forward);
    vertical.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (l.positionX && l.forwardX) {
      l.positionX.value = p.x;
      l.positionY.value = p.y;
      l.positionZ.value = p.z;
      l.forwardX.value = forward.x;
      l.forwardY.value = forward.y;
      l.forwardZ.value = forward.z;
      l.upX.value = vertical.x;
      l.upY.value = vertical.y;
      l.upZ.value = vertical.z;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(forward.x, forward.y, forward.z, vertical.x, vertical.y, vertical.z);
    }
    // Reproject using the same azimuthal chart as the camera and the actual channels.
    const mapZ = mapAt(p).z;
    const streamZ = THREE.MathUtils.clamp(mapZ, -105, 42),
      streamX = canalX(streamZ);
    locate(brook, pointAt(streamX, streamZ, waterLevel(streamX, streamZ) + 0.09, scratch));
    if (!egretMesh) egretMesh = scene.getObjectByName('白鹭 · 湖面与稻田');
    if (egretMesh?.count) {
      let best = Infinity,
        bestIndex = 0;
      for (let i = 0; i < egretMesh.count; i++) {
        egretMesh.getMatrixAt(i, matrix);
        const d = scratch.setFromMatrixPosition(matrix).distanceToSquared(p);
        if (d < best) {
          best = d;
          bestIndex = i;
        }
      }
      egretMesh.getMatrixAt(bestIndex, matrix);
      locate(egret, scratch.setFromMatrixPosition(matrix).applyMatrix4(egretMesh.matrixWorld));
    }
  }
  function update(dt, time, nightFactor = 0, morningFactor = 0) {
    night = THREE.MathUtils.clamp(nightFactor, 0, 1);
    const morning = THREE.MathUtils.clamp(morningFactor, 0, 1);
    if (!audible || !ctx || ctx.state !== 'running') return;
    syncListener();
    const now = clock();
    ambiance.gain.value =
      0.095 +
      0.033 *
        (0.5 + 0.5 * Math.sin(time * 0.4 + 0.75 * Math.sin(time * 0.23))) *
        (1 - 0.28 * night);
    water.gain.value = 0.22 + 0.038 * Math.sin(time * 1.1);
    insects.gain.value = night;
    if (bgmGain) {
      const targetBgm = (0.145 - 0.045 * night) * dialogueDuck;
      bgmGain.gain.setTargetAtTime(targetBgm, now, 0.22);
    }
    if (musicianGain) {
      musicianGain.gain.setTargetAtTime((0.28 - 0.12 * night) * dialogueDuck, now, 0.22);
    }
    if (now >= nextBird) {
      nextBird = now + between(2.9, 7.1);
      const base = between(1850, 2500),
        strength = 0.029 * (1 - night);
      if (strength > 0.001)
        for (let i = 0; i < 3; i++) {
          const t = now + i * 0.125,
            high = base * between(1.15, 1.41);
          tone(master, t, 0.068, base, high, strength, 'sine', 0.32);
          tone(master, t + 0.063, 0.051, high, base * 0.93, strength * 0.56);
        }
    }
    if (now >= nextEgret) {
      nextEgret = now + between(7, 15);
      if (night < 0.65 && egretMesh) {
        burst(egret, now, 0.26, 1120, 0.15 * (1 - night), 'bandpass', 2.7);
        tone(egret, now + 0.016, 0.22, 570, 340, 0.036 * (1 - night), 'triangle');
      }
    }
    if (now >= nextInsect) {
      nextInsect = now + between(0.75, 1.9);
      if (night > 0.08) {
        // Softer, warmer summer-night cricket chorus.
        const start = between(3050, 3480);
        for (let i = 0; i < 5; i++)
          tone(insects, now + i * 0.052, 0.042, start, start * 1.03, 0.017, 'sine', 0.38);
      }
    }
    if (now >= nextRooster) {
      nextRooster = now + between(13, 24);
      if (morning > 0.35 && night < 0.2) {
        // Distant early-morning rural rooster crow (er-er-er-errr) through soft lowpass.
        const dist = filter('lowpass', 1450, 0.7);
        dist.connect(master);
        const vol = 0.022 * morning;
        tone(dist, now, 0.11, 520, 690, vol, 'sawtooth', 0.25);
        tone(dist, now + 0.13, 0.12, 600, 820, vol * 1.05, 'sawtooth', 0.22);
        tone(dist, now + 0.28, 0.14, 710, 950, vol * 1.12, 'sawtooth', 0.2);
        tone(dist, now + 0.45, 0.42, 910, 620, vol * 0.95, 'triangle', 0.15);
        emitters.add({ node: dist, end: now + 1.1 });
      }
    }
    if (now >= nextBucket) {
      nextBucket = now + between(0.89, 1.11);
      burst(wood, now, 0.49, 800, 0.22);
      tone(wood, now, 0.11, 151, 94, 0.092, 'triangle');
      tone(wood, now + 0.18, 0.27, 313, 257, 0.024, 'triangle', 0.48);
    }
    if (now >= nextDrop) {
      nextDrop = now + between(0.23, 0.81);
      tone(lake, now, 0.12, between(510, 730), between(870, 1160), 0.044);
      burst(brook, now + 0.08, 0.2, between(1200, 1900), 0.08);
    }
    // Phase 4 (A4): Sparse Lingnan pentatonic guzheng / bamboo wind-chime ambient accents (D-E-F#-A-B)
    if (now >= nextPentatonic) {
      nextPentatonic = now + between(4.5, 9.5);
      const scale = night > 0.45
        ? [293.66, 329.63, 440.0, 587.33, 659.25]
        : morning > 0.35
          ? [587.33, 659.25, 739.99, 880.0, 987.77]
          : [369.99, 440.0, 493.88, 587.33, 739.99];
      const f = scale[Math.floor(Math.random() * scale.length)];
      const vol = 0.022 * dialogueDuck;
      tone(master, now, 1.05, f, f * 0.996, vol, 'triangle', 0.015);
      tone(master, now, 0.55, f * 2, f * 1.995, vol * 0.35, 'sine', 0.015);
    }
    for (const item of emitters)
      if (now > item.end) {
        item.node.disconnect();
        emitters.delete(item);
      }
  }
  const stepPanPool = [];
  let stepPanIdx = 0;
  function getStepPanner(radius = 4.5) {
    if (stepPanPool.length < 4) {
      const node = ctx.createPanner();
      node.panningModel = 'equalpower';
      node.distanceModel = 'inverse';
      node.refDistance = radius;
      node.maxDistance = 120;
      node.rolloffFactor = 1.65;
      node.connect(master);
      stepPanPool.push(node);
    }
    const node = stepPanPool[stepPanIdx % stepPanPool.length];
    stepPanIdx++;
    return node;
  }
  function step(surface, position, event = 'step', strength = 1, onBridge = false, opts = {}) {
    if (!audible || !ctx || ctx.state !== 'running') return;
    const out = getStepPanner(4.5),
      now = clock();
    locate(out, position);
    const pet = opts?.pet === 'cat' ? 'cat' : opts?.pet === 'husky' ? 'husky' : 'dog';
    const isRun = opts?.gait === 'run' || strength > 1.0;
    const petVol = pet === 'cat' ? 0.78 : pet === 'husky' ? 1.08 : 0.96;
    const v = THREE.MathUtils.clamp(strength, 0.35, 1.35) * (event === 'land' ? 1.24 : 1) * petVol;
    const rateRange = pet === 'cat' ? [1.06, 1.20] : pet === 'husky' ? [0.86, 0.96] : [0.95, 1.07];
    const playStepSlice = (candidates, vol, sliceDur, rateMin = rateRange[0], rateMax = rateRange[1]) => {
      for (const file of candidates) {
        const buf = sfxCache.get(file);
        if (!buf) {
          loadSfx(file);
          continue;
        }
        const dur = Math.min(sliceDur, Math.max(0.14, buf.duration - 0.04));
        const off = between(0, Math.max(0, buf.duration - dur - 0.04));
        return playSfx(file, vol, between(rateMin, rateMax), off, dur);
      }
      return false;
    };
    const sliceDur = event === 'land' ? 0.34 : isRun ? 0.22 : 0.28;
    if (event === 'jump') {
      playSfx('jump-start.m4a', 0.25 * v, between(0.94, 1.08));
      return;
    }
    if (event === 'land') playSfx('jump-land.m4a', 0.20 * v, between(0.92, 1.06));
    if (surface === 'water') {
      if (playStepSlice(['step_paw_water.m4a', 'footsteps-water.m4a'], 0.42 * v, sliceDur + 0.06)) return;
      burst(out, now, 0.21, 1550, 0.22 * v);
      for (let i = 0; i < 3; i++)
        tone(out, now + 0.022 + i * 0.021, 0.084, between(410, 720), between(950, 1400), 0.045 * v);
    } else if (onBridge) {
      if (playStepSlice(['step_paw_bridge.m4a', 'step_dog_walk_stone.m4a', 'footsteps.m4a'], 0.40 * v, sliceDur)) return;
      tone(out, now + 0.004, 0.145, between(185, 225), 116, 0.16 * v, 'triangle', 0.12);
      burst(out, now + 0.054, 0.075, 680, 0.095 * v, 'bandpass', 1.8);
    } else if (surface === 'paddy') {
      if (playStepSlice(['step_paw_paddy.m4a', 'step_paw_grass.m4a', 'footsteps.m4a'], 0.40 * v, sliceDur + 0.05)) return;
      burst(out, now, 0.16, between(1100, 1900), 0.14 * v);
    } else if (surface === 'earth') {
      if (playStepSlice(['step_paw_dirt.m4a', 'step_paw_grass.m4a', 'footsteps.m4a'], 0.36 * v, sliceDur)) return;
      burst(out, now, 0.11, between(520, 880), 0.14 * v);
    } else if (surface === 'stone') {
      const picks = pet === 'cat'
        ? (isRun ? ['step_cat_run_soft.m4a', 'step_cat_walk_soft.m4a', 'footsteps.m4a'] : ['step_cat_walk_soft.m4a', 'step_cat_run_soft.m4a', 'footsteps.m4a'])
        : (isRun ? ['step_dog_run_stone.m4a', 'step_dog_walk_stone.m4a', 'footsteps.m4a'] : ['step_dog_walk_stone.m4a', 'step_dog_run_stone.m4a', 'footsteps.m4a']);
      if (playStepSlice(picks, (pet === 'cat' ? 0.32 : 0.38) * v, sliceDur, pet === 'cat' ? 0.96 : rateRange[0], pet === 'cat' ? 1.06 : rateRange[1])) return;
      burst(out, now, 0.045, between(1300, 2050), 0.16 * v, 'highpass');
      tone(out, now + 0.003, 0.075, between(170, 220), 84, 0.08 * v, 'triangle');
    } else {
      const gVol = (pet === 'cat' ? 0.28 : 0.36) * v;
      if (playStepSlice(pet === 'cat' ? ['step_paw_grass.m4a', 'step_cat_walk_soft.m4a', 'footsteps.m4a'] : ['step_paw_grass.m4a', 'footsteps.m4a'], gVol, sliceDur)) return;
      burst(out, now, 0.13, between(640, 1030), 0.14 * v);
      burst(out, now + 0.025, 0.16, between(2600, 3800), 0.10 * v, 'highpass');
    }
  }
  function chime(mode = 'discover') {
    if (!audible || !ctx || ctx.state !== 'running') return;
    const now = clock();
    if (mode === 'night') {
      // Gentle pentatonic wind-chime + warm guzheng pluck when entering lantern night.
      const notes = [587.33, 659.25, 880.0];
      notes.forEach((f, i) => {
        tone(master, now + i * 0.14, 0.85, f, f * 0.996, 0.042, 'sine', 0.03);
        tone(master, now + i * 0.14, 0.42, f * 2, f * 1.99, 0.014, 'triangle', 0.02);
      });
    } else {
      // Crisp pentatonic guzheng arpeggio + Abeto Messenger cozy quest chime!
      playSfx(mode === 'quest' ? 'quest-complete.m4a' : 'quest.m4a', 0.26, 1.0);
      const notes = [392.0, 440.0, 493.88, 587.33];
      notes.forEach((f, i) => {
        tone(master, now + i * 0.085, 0.65, f, f * 0.997, 0.046, 'triangle', 0.025);
        tone(master, now + i * 0.085, 0.48, f * 2, f * 1.995, 0.016, 'sine', 0.02);
      });
    }
  }
  // Phase 4 (A2): Bespoke multi-formant emotional vocalizations & action SFX for Shiba, Husky, and Cat!
  function collarBell(when, vol = 0.032) {
    tone(master, when, 0.22, 2637, 2625, vol, 'sine', 0.01);
    tone(master, when, 0.14, 3951, 3930, vol * 0.45, 'sine', 0.01);
  }
  function petVocal(pet = 'shiba', emotion = 'call') {
    if (!audible || !ctx || ctx.state !== 'running') return;
    if (pet === 'cat') {
      const catFile = emotion === 'roll' || emotion === 'purr'
        ? 'pet_cat_purr.m4a'
        : emotion === 'wave_paw' || emotion === 'chirp' || emotion === 'happy'
          ? 'pet_cat_chirp.m4a'
          : 'pet_cat_meow.m4a';
      if (playSfx(catFile, 0.44, between(0.96, 1.04))) return;
    } else if (pet === 'husky') {
      const hFile = emotion === 'call' || emotion === 'happy' || emotion === 'switch'
        ? 'pet_husky_awoo.m4a'
        : emotion === 'roll'
          ? 'pet_shiba_roll.m4a'
          : 'pet_husky_bark.m4a';
      if (playSfx(hFile, 0.44, between(0.96, 1.04))) return;
    } else {
      const sFile = emotion === 'roll'
        ? 'pet_shiba_roll.m4a'
        : emotion === 'wave_paw' || emotion === 'happy'
          ? 'pet_shiba_happy.m4a'
          : 'pet_shiba_bark.m4a';
      if (playSfx(sFile, 0.44, between(0.96, 1.04))) return;
    }
    const now = clock();
    if (pet === 'cat') {
      if (emotion === 'roll' || emotion === 'purr') {
        // Cozy 26Hz warm purring pulse!
        for (let i = 0; i < 14; i++) {
          const t = now + i * 0.042;
          burst(master, t, 0.034, 145, 0.065, 'lowpass', 1.4);
          tone(master, t, 0.036, 98, 112, 0.018, 'sine', 0.3);
        }
      } else if (emotion === 'wave_paw' || emotion === 'chirp') {
        tone(master, now, 0.11, 740, 1180, 0.055, 'sine', 0.18);
        tone(master, now + 0.08, 0.14, 1120, 860, 0.042, 'triangle', 0.15);
        collarBell(now + 0.02, 0.025);
      } else {
        // Sweet rising-falling "Meow~" with nasal formant
        tone(master, now, 0.16, 610, 940, 0.058, 'sine', 0.24);
        tone(master, now + 0.14, 0.26, 940, 560, 0.050, 'triangle', 0.14);
        tone(master, now + 0.04, 0.26, 1280, 1620, 0.018, 'sine', 0.28);
      }
      return;
    }
    if (pet === 'husky') {
      if (emotion === 'call' || emotion === 'happy' || emotion === 'switch') {
        // Iconic affectionate Husky sliding "Awoooo~" with 5.5Hz vibrato!
        const osc = ctx.createOscillator();
        const f1 = filter('bandpass', 520, 1.6);
        const g = gain(master, 0.0001);
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(530, now + 0.24);
        osc.frequency.exponentialRampToValueAtTime(465, now + 0.56);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.74);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.085, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.068, now + 0.50);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);
        osc.connect(f1);
        f1.connect(g);
        osc.start(now);
        osc.stop(now + 0.78);
        osc.onended = () => { osc.disconnect(); f1.disconnect(); g.disconnect(); };
        tone(master, now + 0.06, 0.62, 310, 490, 0.042, 'sine', 0.22);
        collarBell(now + 0.05, 0.024);
      } else if (emotion === 'roll') {
        tone(master, now, 0.22, 240, 320, 0.055, 'triangle', 0.2);
        tone(master, now + 0.24, 0.28, 310, 210, 0.048, 'sine', 0.2);
      } else {
        // Deep resonant Husky double woof
        for (let i = 0; i < 2; i++) {
          const t = now + i * 0.21;
          tone(master, t, 0.11, 290 + i * 25, 480 + i * 30, 0.085, 'triangle', 0.16);
          tone(master, t + 0.06, 0.09, 450, 230, 0.065, 'sine', 0.14);
          burst(master, t, 0.08, 860, 0.075, 'bandpass', 2.0);
        }
        collarBell(now + 0.04, 0.026);
      }
      return;
    }
    // Shiba Inu: crisp, bright, cheerful double-bark & playful yips
    if (emotion === 'roll') {
      tone(master, now, 0.16, 480, 620, 0.048, 'sine', 0.2);
      tone(master, now + 0.18, 0.20, 580, 420, 0.042, 'triangle', 0.18);
    } else {
      const count = emotion === 'wave_paw' ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const t = now + i * 0.18;
        tone(master, t, 0.085, 450 + i * 45, 720 + i * 45, 0.082, 'triangle', 0.16);
        tone(master, t + 0.055, 0.075, 680, 360, 0.058, 'sine', 0.14);
        burst(master, t, 0.065, 1280, 0.068, 'bandpass', 2.3);
      }
      collarBell(now + 0.03, 0.028);
    }
  }
  function petActionSfx(pet = 'shiba', action = 'wave_paw') {
    if (!audible || !ctx || ctx.state !== 'running') return;
    const now = clock();
    if (action === 'wave_paw' || action === 'greet') {
      petVocal(pet, 'wave_paw');
      collarBell(now + 0.18, 0.030);
    } else if (action === 'sniff_dig') {
      if (playSfx('pet_shiba_sniff.m4a', 0.45, between(0.96, 1.04))) return;
      // 3 crisp sniffing breaths + soft dirt digging rustle
      for (let i = 0; i < 3; i++) {
        burst(master, now + i * 0.16, 0.065, 2200, 0.085, 'bandpass', 2.8);
      }
      for (let i = 0; i < 3; i++) {
        burst(master, now + 0.48 + i * 0.14, 0.09, 780, 0.095, 'bandpass', 1.4);
      }
    } else if (action === 'happy_spin') {
      petVocal(pet, 'happy');
      for (let i = 0; i < 4; i++) {
        collarBell(now + i * 0.13, 0.022);
      }
    } else if (action === 'belly_roll') {
      petVocal(pet, 'roll');
      burst(master, now + 0.08, 0.28, 620, 0.065, 'lowpass', 1.2);
    } else if (action === 'wet_shake') {
      if (playSfx('pet_wet_shake.m4a', 0.48, between(0.96, 1.04))) return;
      for (let i = 0; i < 6; i++) {
        burst(master, now + i * 0.085, 0.075, 1850 + (i % 2) * 500, 0.11, 'bandpass', 1.5);
        collarBell(now + i * 0.085, 0.024);
      }
    } else {
      petVocal(pet, 'call');
    }
  }
  function bark(pet = 'shiba') {
    petVocal(pet, 'call');
  }
  function meow() {
    petVocal('cat', 'call');
  }
  let activeVoiceSrc = null;
  let voiceGen = 0;
  function stopVoice() {
    voiceGen += 1;
    dialogueDuck = 1.0;
    if (activeVoiceSrc) {
      try { activeVoiceSrc.stop(); } catch {}
      try { activeVoiceSrc.disconnect(); } catch {}
      activeVoiceSrc = null;
    }
  }
  function playNpcVoice(npcId, lineIdx = 0, onStart = null) {
    if (!audible || !ctx || ctx.state !== 'running' || !npcId) return false;
    const idx = Math.max(0, Math.floor(lineIdx || 0));
    const file = `npc_${npcId}_${idx}.m4a`;
    const gen = ++voiceGen;
    const startClip = (buf) => {
      if (gen !== voiceGen || !audible || !ctx || ctx.state !== 'running' || !buf) return;
      if (activeVoiceSrc) {
        try { activeVoiceSrc.stop(); } catch {}
        try { activeVoiceSrc.disconnect(); } catch {}
        activeVoiceSrc = null;
      }
      const src = ctx.createBufferSource();
      const g = gain(master, 0.58);
      src.buffer = buf;
      src.connect(g);
      src.start(clock());
      activeVoiceSrc = src;
      dialogueDuck = 0.38;
      onStart?.(buf.duration);
      src.onended = () => {
        if (activeVoiceSrc === src) {
          activeVoiceSrc = null;
          dialogueDuck = 1.0;
        }
        src.disconnect();
        g.disconnect();
      };
    };
    const cached = sfxCache.get(file);
    if (cached) {
      startClip(cached);
      return true;
    }
    loadSfx(file, startClip);
    return true;
  }
  // Voiced NPC audio routing (only real recorded/ElevenLabs clips — no procedural fallback voices)
  function voice(profileOrGender = 'uncle', emotion = 'greet', npcId = null, lineIdx = 0, onStart = null) {
    if (!audible || !ctx || ctx.state !== 'running') return;
    if (npcId && !/^spirit_/.test(profileOrGender)) {
      playNpcVoice(npcId, lineIdx, onStart);
      return;
    }
    if (profileOrGender === 'spirit_fox') {
      playSfx('sfx_spirit_fox.m4a', 0.48, between(0.97, 1.03), 0, null, true);
      return;
    }
    if (profileOrGender === 'spirit_owl') {
      playSfx('sfx_spirit_owl.m4a', 0.48, between(0.97, 1.03), 0, null, true);
      return;
    }
  }
  // Phase 4 (A3): Gameplay & Proximity Wildlife emotional SFX
  function playGameplaySfx(kind) {
    if (!audible || !ctx || ctx.state !== 'running') return;
    const sampleMap = {
      ball_bounce: ['sfx_ball_bounce.m4a', 0.48],
      ball_score: ['sfx_ball_score.m4a', 0.50],
      firework_launch: ['sfx_fw_launch.m4a', 0.42],
      firework_burst: ['sfx_fw_burst.m4a', 0.52],
      koi_feed: ['sfx_koi_feed.m4a', 0.48],
      oar_stroke: ['sfx_oar_stroke.m4a', 0.42],
      shutter: ['sfx_shutter.m4a', 0.50],
      goose: ['sfx_animal_goose.m4a', 0.45],
      duck: ['sfx_animal_duck.m4a', 0.42],
      rooster: ['sfx_animal_rooster.m4a', 0.44],
      frog: ['sfx_animal_frog.m4a', 0.44],
      buffalo: ['sfx_animal_buffalo.m4a', 0.46],
    };
    const hit = sampleMap[kind];
    if (hit && playSfx(hit[0], hit[1], between(0.96, 1.04))) return;
    const now = clock();
    if (kind === 'ball_bounce') {
      tone(master, now, 0.12, 165, 72, 0.14, 'sine', 0.04);
      burst(master, now, 0.045, 920, 0.08, 'bandpass', 2.0);
    } else if (kind === 'ball_score') {
      burst(master, now, 0.22, 2600, 0.11, 'bandpass', 1.6); // crisp net swish!
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone(master, now + 0.08 + i * 0.075, 0.42, f, f * 0.997, 0.055, 'triangle', 0.02);
      });
    } else if (kind === 'firework_launch') {
      tone(master, now, 0.58, 620, 1980, 0.042, 'sine', 0.25);
      burst(master, now, 0.55, 1800, 0.055, 'bandpass', 3.5);
    } else if (kind === 'firework_burst') {
      tone(master, now, 0.32, 145, 42, 0.18, 'sine', 0.02);
      burst(master, now, 0.42, 520, 0.16, 'lowpass', 0.9);
      for (let i = 0; i < 6; i++) {
        burst(master, now + 0.14 + i * 0.055, 0.045, 3200 + (i % 3) * 600, 0.055, 'highpass', 1.5);
      }
    } else if (kind === 'koi_feed') {
      tone(master, now, 0.09, 320, 680, 0.065, 'sine', 0.15);
      for (let i = 0; i < 3; i++) {
        tone(master, now + 0.12 + i * 0.11, 0.08, 420 + i * 90, 860 + i * 70, 0.045, 'sine', 0.18);
      }
    } else if (kind === 'oar_stroke') {
      burst(master, now, 0.36, 760, 0.11, 'bandpass', 1.2);
      tone(master, now + 0.04, 0.18, 155, 118, 0.032, 'triangle', 0.25);
    } else if (kind === 'shutter') {
      burst(master, now, 0.032, 2400, 0.15, 'highpass', 1.4);
      burst(master, now + 0.045, 0.028, 1600, 0.11, 'bandpass', 2.0);
      playSfx('paper1.m4a', 0.22, 1.06);
    } else if (kind === 'goose') {
      for (let i = 0; i < 2; i++) {
        tone(master, now + i * 0.20, 0.14, 410, 355, 0.072, 'sawtooth', 0.18);
        burst(master, now + i * 0.20, 0.13, 1250, 0.06, 'bandpass', 3.2);
      }
    } else if (kind === 'duck') {
      for (let i = 0; i < 3; i++) {
        tone(master, now + i * 0.13, 0.085, 580, 430, 0.058, 'sawtooth', 0.15);
      }
    } else if (kind === 'rooster') {
      tone(master, now, 0.11, 560, 740, 0.045, 'sawtooth', 0.2);
      tone(master, now + 0.13, 0.26, 820, 580, 0.048, 'triangle', 0.18);
    } else if (kind === 'frog') {
      tone(master, now, 0.12, 185, 295, 0.068, 'sawtooth', 0.22);
      tone(master, now + 0.18, 0.11, 195, 315, 0.062, 'sawtooth', 0.22);
    } else if (kind === 'buffalo') {
      tone(master, now, 0.65, 138, 108, 0.085, 'sawtooth', 0.22);
      burst(master, now + 0.05, 0.55, 340, 0.055, 'lowpass', 1.5);
    } else if (kind === 'bird') {
      for (let i = 0; i < 2; i++) {
        tone(master, now + i * 0.09, 0.065, 2100, 2750, 0.032, 'sine', 0.25);
      }
    }
  }
  function bubble(open = true) {
    dialogueDuck = open ? 0.35 : 1.0;
    if (!open) stopVoice();
    playSfx(open ? 'bubble-starts.m4a' : 'bubble-ends.m4a', 0.24, between(0.96, 1.05));
  }
  function emoji() {
    playSfx(Math.random() < 0.5 ? 'emoji1.m4a' : 'emoji2.m4a', 0.26, between(0.95, 1.08));
  }
  function uiClick(kind = 'click') {
    const map = {
      bag: 'openbox-checklist.m4a',
      paper: 'paper1.m4a',
      whoosh: 'whoosh2.m4a',
      zoom: 'zoom-in-5.m4a',
      zoomOut: 'zoom-off-5.m4a',
      hover: 'hover2.m4a',
      title: 'title.m4a',
    };
    playSfx(map[kind] || 'click2.m4a', 0.22, between(0.97, 1.04));
  }
  function setSuspended(paused) {
    if (!ctx) return;
    if (paused) {
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    } else if (audible && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }
  return {
    toggle,
    ensureEnabled,
    setSuspended,
    update,
    step,
    chime,
    bark,
    meow,
    petVocal,
    petActionSfx,
    voice,
    playNpcVoice,
    stopVoice,
    playGameplaySfx,
    bubble,
    emoji,
    uiClick,
    playSfx,
    get enabled() {
      return audible;
    },
  };
}
