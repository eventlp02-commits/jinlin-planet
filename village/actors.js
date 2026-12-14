import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { directionAt, groundHeight, pointAt, waterLevel } from './terrain.js';
import { plantingMask } from './nature.js';
import { courts } from './layout.js';
import { windUniform, summerCloudShadowGLSL, summerRampGLSL, summerShadowGLSL, summerRampTexture, periodUniform } from './wind.js';

function assetUrl(file) {
  return globalThis.jinlinArt?.[file] || new URL('./art/' + file, import.meta.url).href;
}

/**
 * Unified Ghibli painted shader for NPCs and village props.
 */
function makeGhibliActorMaterial(map, baseColor = null, vertexColors = false, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: map || null,
    color: baseColor || '#ffffff',
    vertexColors: Boolean(vertexColors),
    roughness: 0.88,
    metalness: 0.0,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1.0,
    alphaTest: opts.alphaTest || 0.0,
    side: THREE.DoubleSide,
  });
  if (opts.fireflyGlow) {
    mat.emissive = new THREE.Color('#d8ff64');
    mat.emissiveIntensity = 0.0;
  }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vActWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvActWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vActWPos;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float jlU = saHalfShadow(geometryNormal);
        float jlCloud = mix(summerCloudShadow(vActWPos, jlWindTime, 0.72), 1.0, jlPeriod.z);
        vec3 jlCel = saCelShadeAlbedo(diffuseColor.rgb, jlU) * jlCloud;
        float jlNdv = max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0);
        float jlRim = pow(1.0 - jlNdv, 2.8) * (1.0 - jlPeriod.z * 0.75);
        reflectedLight.directDiffuse = mix(jlCel + diffuseColor.rgb * jlRim * vec3(0.16, 0.14, 0.09), reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  mat.customProgramCacheKey = () => 'jl-summer-actor-v2';
  return mat;
}

/**
 * High-craft Three.js stylized fur shader for the playable Shiba Inu & Cat:
 * - Soft directional brush-fur micro-strokes in object space
 * - Velvety peach-fuzz Fresnel Rim Light (sunlight halos ears, back & tail)
 * - Warm sunlit top + clear sky-blue shadow belly wrap
 * - Delicate hand-drawn ink silhouette contour
 */
function makeGhibliFurMaterial(srcMat, isCat = false, hasVC = false, coatStyle = 'shiba') {
  const name = (srcMat?.name || '').toLowerCase();
  const isEye = name.includes('eye') || name.includes('pupil');
  const useVC = Boolean(srcMat?.vertexColors) || hasVC;
  const side = srcMat?.side ?? THREE.FrontSide;
  if (isEye) {
    return new THREE.MeshStandardMaterial({
      color: srcMat?.color ? srcMat.color.clone() : new THREE.Color('#221c18'),
      map: srcMat?.map || null,
      vertexColors: useVC,
      side,
      roughness: 0.08,
      metalness: 0.05,
    });
  }
  const color = srcMat?.color ? srcMat.color.clone() : new THREE.Color('#ffffff');
  if (coatStyle === 'husky') {
    if (name === 'main') color.set('#5a6f88');
    else if (name === 'main_light') color.set('#faf8f2');
    else if (name === 'black') color.set('#262c36');
  } else {
    // Warm up Shiba Inu's honey-gold coat & creamy chest for a brighter Ghibli illustration feel
    if (name === 'main') color.set('#d89444');
    else if (name === 'main_light') color.set('#faf0da');
    else if (name === 'black') color.set('#332b26');
  }

  const mat = new THREE.MeshStandardMaterial({
    map: srcMat?.map || null,
    color,
    vertexColors: useVC,
    side,
    roughness: 0.88,
    metalness: 0.01,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFurPos;\nvarying vec3 vFurWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFurPos = position;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFurWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vFurPos;\nvarying vec3 vFurWPos;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Smooth clean fur gradient (minimal grain so Shiba stays crisp Summer Afternoon cel!)`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float fU = saHalfShadow(geometryNormal);
        float fCloud = mix(summerCloudShadow(vFurWPos, jlWindTime, 0.72), 1.0, jlPeriod.z);
        vec3 fCel = saCelShadeAlbedo(diffuseColor.rgb, fU) * fCloud;
        float ndv = max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0);
        float velvet = pow(1.0 - ndv, 2.6) * (1.0 - jlPeriod.z * 0.75);
        reflectedLight.directDiffuse = mix(fCel + diffuseColor.rgb * velvet * vec3(0.22, 0.18, 0.12), reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  mat.customProgramCacheKey = () => 'jl-summer-fur-v2-' + (isCat ? 'cat' : useVC ? 'vc' : 'flat');
  return mat;
}

function enhancePetMesh(model, isCat = false, coatStyle = 'shiba') {
  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    obj.frustumCulled = false;
    if (obj.geometry && !obj.geometry.attributes.normal) obj.geometry.computeVertexNormals();
    const hasVC = Boolean(obj.geometry?.attributes?.color);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next = mats.map((m) => makeGhibliFurMaterial(m, isCat, hasVC && !(m?.name || '').toLowerCase().includes('eye'), coatStyle));
    obj.material = Array.isArray(obj.material) ? next : next[0];
  });
}

function applyGhibliToScene(model, forceColorMaterial = false, opts = {}) {
  const castShadow = opts.castShadow ?? true;
  const frustumCulled = opts.frustumCulled ?? true;
  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = true;
    obj.frustumCulled = frustumCulled;
    if (obj.geometry) {
      if (!obj.geometry.attributes.normal) obj.geometry.computeVertexNormals();
      obj.geometry.computeBoundingSphere();
      if (obj.isSkinnedMesh && obj.geometry.boundingSphere) {
        obj.geometry.boundingSphere.radius *= 1.65;
      }
    }
    const hasVC = Boolean(obj.geometry?.attributes?.color);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((m) => {
      if (!m) return m;
      const mOpts = {
        transparent: Boolean(m.transparent),
        opacity: m.opacity ?? 1.0,
        alphaTest: m.alphaTest || 0.0,
        fireflyGlow: Boolean(opts.fireflyGlow),
      };
      if (m.map) return makeGhibliActorMaterial(m.map, m.color || null, hasVC, mOpts);
      if (forceColorMaterial) {
        return makeGhibliActorMaterial(null, m.color || new THREE.Color('#ffffff'), hasVC, mOpts);
      }
      return m;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });
}

/**
 * Attach a cozy hand-crafted Three.js coral collar + swinging golden bell + Lingnan charm to Shiba's neck bone.
 * Sized in exact world metres by inverting the bone's worldScale (immune to 100x Mixamo/Blender armature scale!).
 */
function attachShibaCollar(model, collarColor = '#e0523c', coatStyle = 'shiba') {
  let neckBone = null;
  model.traverse((o) => {
    if (o.isBone && (o.name === 'Neck2' || o.name === 'Neck1' || o.name.toLowerCase().includes('neck'))) {
      if (!neckBone || o.name === 'Neck2') neckBone = o;
    }
  });
  if (!neckBone) return null;
  model.updateMatrixWorld(true);
  const ws = neckBone.getWorldScale(new THREE.Vector3());
  const invScale = 1 / Math.max(0.0001, (Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3);
  const invNq = neckBone.getWorldQuaternion(new THREE.Quaternion()).invert();

  // Align collarGroup in true world space first (Z = neck forward-up axis, -Y = straight down toward throat/chest)
  const collarGroup = new THREE.Group();
  collarGroup.scale.setScalar(invScale);
  const worldCollarQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.42);
  collarGroup.quaternion.copy(invNq).multiply(worldCollarQ);
  const worldOff = new THREE.Vector3(0, -0.012, -0.010).applyQuaternion(invNq);
  collarGroup.position.copy(worldOff).multiplyScalar(invScale);

  const bandMat = makeGhibliActorMaterial(null, new THREE.Color(collarColor));
  const goldMat = new THREE.MeshStandardMaterial({ color: '#f5c74c', roughness: 0.24, metalness: 0.55 });
  const charmMat = makeGhibliActorMaterial(null, new THREE.Color('#2c8c7c'));

  // Snug realistic collar sized to true measured neck radius (0.48m Shiba ~0.062m, 0.56m Husky ~0.072m)
  const rBand = coatStyle === 'husky' ? 0.072 : 0.062;
  const rTube = coatStyle === 'husky' ? 0.010 : 0.009;
  const band = new THREE.Mesh(new THREE.TorusGeometry(rBand, rTube, 12, 28), bandMat);
  band.scale.set(0.92, 1.05, 1.0);
  collarGroup.add(band);

  // Bell & tiny Lingnan jade tag hang cleanly UNDER the throat (-Y in world-aligned collar frame!)
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, -(rBand * 1.05 + rTube + 0.008), 0.012);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 10), goldMat);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0022, 6, 12), goldMat);
  loop.position.y = 0.012;
  const charm = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.017, 0.004), charmMat);
  charm.position.set(0.014, -0.003, 0.003);
  charm.rotation.z = -0.18;
  bellPivot.add(bell, loop, charm);
  collarGroup.add(bellPivot);

  neckBone.add(collarGroup);
  return bellPivot;
}

function createPetParticlePool(root) {
  const MAX_P = 42;
  const geo = new THREE.OctahedronGeometry(0.055, 0);
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, depthWrite: false });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_P);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const particles = Array.from({ length: MAX_P }, () => ({
    active: false,
    life: 0,
    maxLife: 1,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    scale: 1,
    grav: 2.5,
  }));
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (let i = 0; i < MAX_P; i++) {
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, cTmp.set('#ffffff'));
  }
  mesh.instanceColor.needsUpdate = true;
  root.add(mesh);

  let cursor = 0;
  function burst(kind = 'hearts', count = 8) {
    const palette =
      kind === 'water'
        ? ['#a8ebff', '#dff7ff', '#7bd3ff']
        : kind === 'dust'
          ? ['#efe0bf', '#dfd0aa', '#f6ebd2']
          : kind === 'spark'
            ? ['#ffe373', '#fff4b0', '#ffb84d']
            : ['#ff889e', '#ffb3c0', '#ffe384'];
    for (let k = 0; k < count; k++) {
      const p = particles[cursor];
      cursor = (cursor + 1) % MAX_P;
      p.active = true;
      p.life = 0;
      p.maxLife = kind === 'dust' ? 0.55 + Math.random() * 0.25 : 0.72 + Math.random() * 0.35;
      const a = Math.random() * Math.PI * 2;
      const spd = kind === 'water' ? 0.75 + Math.random() * 1.15 : kind === 'dust' ? 0.45 + Math.random() * 0.65 : 0.35 + Math.random() * 0.55;
      p.x = (Math.random() - 0.5) * 0.34;
      p.y = kind === 'dust' ? 0.08 : 0.45 + Math.random() * 0.25;
      p.z = (Math.random() - 0.5) * 0.34;
      p.vx = Math.cos(a) * spd;
      p.vz = Math.sin(a) * spd;
      p.vy = kind === 'water' ? 1.4 + Math.random() * 1.2 : kind === 'dust' ? 0.4 + Math.random() * 0.5 : 1.0 + Math.random() * 0.85;
      p.scale = kind === 'dust' ? 1.35 : kind === 'water' ? 0.75 : 1.05;
      p.grav = kind === 'hearts' || kind === 'spark' ? -0.45 : 4.2;
      const hex = palette[k % palette.length];
      mesh.setColorAt(particles.indexOf(p), cTmp.set(hex));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function update(dt) {
    let any = false;
    for (let i = 0; i < MAX_P; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        any = true;
        continue;
      }
      any = true;
      const t = p.life / p.maxLife;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.03, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const s = p.scale * Math.sin(Math.min(1, t) * Math.PI) * (1 - t * 0.35);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.life * 4.5, p.life * 3.2, 0);
      dummy.scale.setScalar(Math.max(0.001, s));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    if (any) mesh.instanceMatrix.needsUpdate = true;
  }

  return { burst, update };
}

/**
 * Attach a cozy hand-crafted Three.js indigo water-village scarf + fluttering tails + golden bell to Cat's neck bone.
 */
function attachCatScarf(model) {
  let neckBone = null;
  model.traverse((o) => {
    if (o.isBone && (o.name === 'Neck' || o.name.toLowerCase().includes('neck'))) {
      if (!neckBone || o.name === 'Neck') neckBone = o;
    }
  });
  if (!neckBone) return null;
  model.updateMatrixWorld(true);
  const ws = neckBone.getWorldScale(new THREE.Vector3());
  const invScale = 1 / Math.max(0.0001, (Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3);
  const invNq = neckBone.getWorldQuaternion(new THREE.Quaternion()).invert();

  const scarfGroup = new THREE.Group();
  scarfGroup.scale.setScalar(invScale);
  const worldScarfQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.36);
  scarfGroup.quaternion.copy(invNq).multiply(worldScarfQ);

  const clothMat = makeGhibliActorMaterial(null, new THREE.Color('#3f6e7c'));
  const trimMat = makeGhibliActorMaterial(null, new THREE.Color('#f4e6c6'));
  const goldMat = new THREE.MeshStandardMaterial({ color: '#f5c84c', roughness: 0.25, metalness: 0.65 });

  // Snug indigo neckerchief sized for 0.34m tall Cat, with bell & tails hanging cleanly UNDER throat (-Y)
  const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.040, 0.008, 10, 24), clothMat);
  wrap.scale.set(0.92, 1.04, 1.0);
  scarfGroup.add(wrap);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0.017, -0.041, 0.008);
  const tail1 = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.038, 0.0045), clothMat);
  tail1.position.set(0, -0.019, 0);
  tail1.rotation.z = 0.16;
  const trim1 = new THREE.Mesh(new THREE.BoxGeometry(0.023, 0.007, 0.007), trimMat);
  trim1.position.set(0.004, -0.050, 0);
  trim1.rotation.z = 0.16;
  const tail2 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.044, 0.005), clothMat);
  tail2.position.set(-0.016, -0.022, 0.004);
  tail2.rotation.z = -0.14;
  tailPivot.add(tail1, trim1, tail2);
  scarfGroup.add(tailPivot);

  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), goldMat);
  bell.position.set(0, -0.074, 0.014);
  scarfGroup.add(bell);

  neckBone.add(scarfGroup);
  return tailPivot;
}

function cloneSkinned(source) {
  const clone = source.clone(true);
  const boneMap = new Map();
  clone.traverse((n) => {
    if (n.isBone) boneMap.set(n.name, n);
  });
  clone.traverse((n) => {
    if (n.isSkinnedMesh && n.skeleton) {
      const oldSkel = n.skeleton;
      const bones = oldSkel.bones.map((b) => boneMap.get(b.name) || b);
      n.bind(
        new THREE.Skeleton(bones, oldSkel.boneInverses.map((m) => m.clone())),
        n.bindMatrix.clone(),
      );
    }
  });
  return clone;
}

function createPlayableShiba(shibaGltf, opts = {}) {
  const root = new THREE.Group();
  root.name = opts.name || '水乡主角 · 精致柴犬';
  root.visible = false;
  const model = shibaGltf.scene;
  enhancePetMesh(model, false, opts.coatStyle || 'shiba');

  // Measure & scale the pet body FIRST before attaching bone accessories!
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.001) {
    model.scale.multiplyScalar((opts.targetH || 0.56) / size.y);
    model.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(model);
    model.position.y -= box2.min.y;
  }
  root.add(model);
  const bellPivot = attachShibaCollar(model, opts.collarColor || '#e0523c', opts.coatStyle || 'shiba');

  // Cozy night collar-lantern glow
  const lamp = new THREE.PointLight('#ffbc76', 0, 5.4, 2);
  lamp.position.set(0, 0.55, 0.28);
  root.add(lamp);

  const ONE_SHOT_CLIPS = new Set([
    'Jump_ToIdle',
    'Gallop_Jump',
    'PlayBow',
    'HappySpin',
    'SniffDig',
    'WetShake',
    'SitScratch',
    'BellyRoll',
    'WavePaw',
    'BoopJump',
    'Attack',
  ]);
  const ACTION_MAP = {
    play_bow: 'PlayBow',
    happy_spin: 'HappySpin',
    sniff_dig: 'SniffDig',
    wet_shake: 'WetShake',
    sit_scratch: 'SitScratch',
    belly_roll: 'BellyRoll',
    wave_paw: 'WavePaw',
    greet: 'WavePaw',
    boop_jump: 'BoopJump',
    eat: 'Eating-loop',
  };

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  const clipDurations = {};
  for (const clip of shibaGltf.animations || []) {
    const act = mixer.clipAction(clip);
    if (ONE_SHOT_CLIPS.has(clip.name)) {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
    }
    actions[clip.name] = act;
    clipDurations[clip.name] = Math.max(0.5, clip.duration || 1.2);
  }

  const fx = createPetParticlePool(root);
  let currentName = null;
  let currentAction = null;
  let night = 0;
  let idleTime = 0;
  let customClipName = null;
  let customTimer = 0;
  let autoIdleCooldown = 6.5;
  let smoothBank = 0;

  function play(name, fade = 0.16) {
    const next = actions[name] || actions['Idle-loop'] || Object.values(actions)[0];
    if (!next || (next === currentAction && !ONE_SHOT_CLIPS.has(name))) return;
    next.enabled = true;
    next.paused = false;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (currentAction && currentAction !== next) currentAction.crossFadeTo(next, fade, false);
    currentAction = next;
    currentName = name;
  }
  play('Idle-loop', 0);

  function triggerAction(kind = 'celebrate', opts = {}) {
    let targetClip = ACTION_MAP[kind];
    if (kind === 'celebrate' || !targetClip) {
      const picks = ['HappySpin', 'PlayBow', 'WavePaw'];
      targetClip = picks[Math.floor(Math.random() * picks.length)];
    }
    if (!actions[targetClip]) targetClip = actions['Jump_ToIdle'] ? 'Jump_ToIdle' : 'Idle-loop';
    customClipName = targetClip;
    customTimer = opts.duration || clipDurations[targetClip] || 1.3;
    play(targetClip, opts.fade ?? 0.12);
    if (opts.particles !== false) {
      const pKind =
        opts.particles ||
        (targetClip === 'WetShake'
          ? 'water'
          : targetClip === 'SniffDig'
            ? 'dust'
            : targetClip === 'BoopJump'
              ? 'spark'
              : 'hearts');
      fx.burst(pKind, pKind === 'water' ? 14 : 9);
    }
    return targetClip;
  }

  return {
    root,
    kind: 'dog',
    get currentActionName() {
      return customTimer > 0 ? customClipName : currentName;
    },
    setNight(v) {
      night = v;
    },
    spawnParticles(kind = 'dust', count = 6) {
      fx.burst(kind, count);
    },
    triggerAction,
    celebrate() {
      return triggerAction('celebrate', { particles: 'hearts' });
    },
    animate(dt, time, speed, jump, turnRate = 0) {
      if (speed < 0.08 && jump <= 0.02) idleTime += dt;
      else idleTime = 0;

      // Cancel stationary tricks gracefully if player starts sprinting or jumping
      if (customTimer > 0) {
        if ((speed > 0.65 && customClipName !== 'WetShake' && customClipName !== 'BoopJump') || jump > 0.15) {
          customTimer = 0;
          customClipName = null;
        } else {
          customTimer -= dt;
          if (customTimer <= 0) customClipName = null;
        }
      }

      if (customTimer > 0 && customClipName) {
        if (currentName !== customClipName) play(customClipName, 0.12);
        if (currentAction) currentAction.timeScale = 1;
      } else if (jump > 0.02) {
        const jClip = speed > 2.4 && actions['Gallop_Jump'] ? 'Gallop_Jump' : 'Jump_ToIdle';
        if (currentName !== jClip) play(jClip, 0.08);
      } else if (speed > 2.8 && actions['Gallop-loop']) {
        if (currentName !== 'Gallop-loop') play('Gallop-loop', 0.14);
        if (currentAction) currentAction.timeScale = THREE.MathUtils.clamp(speed / 3.4, 0.85, 1.4);
      } else if (speed > 0.1 && actions['Walk-loop']) {
        if (currentName !== 'Walk-loop') play('Walk-loop', 0.14);
        if (currentAction) currentAction.timeScale = THREE.MathUtils.clamp(speed / 1.45, 0.78, 1.45);
      } else {
        autoIdleCooldown -= dt;
        if (idleTime > 4.5 && autoIdleCooldown <= 0) {
          autoIdleCooldown = 7.0 + Math.random() * 5.0;
          const autoTricks = ['SitScratch', 'PlayBow', 'WavePaw'];
          const pick = autoTricks[Math.floor(Math.random() * autoTricks.length)];
          if (actions[pick]) triggerAction(pick === 'SitScratch' ? 'sit_scratch' : pick === 'PlayBow' ? 'play_bow' : 'wave_paw', { particles: false });
        } else {
          const idleClip =
            idleTime > 5 && Math.floor(idleTime / 6) % 2 === 1 && actions['Idle_2_HeadLow-loop']
              ? 'Idle_2_HeadLow-loop'
              : actions['Idle_2-loop'] && Math.floor(time / 8) % 2 === 1
                ? 'Idle_2-loop'
                : 'Idle-loop';
          if (currentName !== idleClip) play(idleClip, 0.28);
          if (currentAction) currentAction.timeScale = 1;
        }
      }
      mixer.update(dt);
      fx.update(dt);

      // Subtle playful banking tilt when turning fast at gallop
      const targetBank = THREE.MathUtils.clamp(-turnRate * Math.min(1, speed / 3.5) * 0.045, -0.18, 0.18);
      smoothBank = THREE.MathUtils.lerp(smoothBank, targetBank, 1 - Math.exp(-dt * 12));
      model.rotation.z = smoothBank;

      if (bellPivot) {
        bellPivot.rotation.z = Math.sin(time * (speed > 0.2 ? 12 : 3.2)) * (0.08 + Math.min(0.32, speed * 0.085)) + smoothBank * 1.4;
      }
      const flicker = 1.0 + 0.08 * Math.sin(time * 7.1) + 0.04 * Math.sin(time * 13.3);
      lamp.intensity = 2.6 * night * flicker;
    },
  };
}

function createPlayableCat(catGltf) {
  const root = new THREE.Group();
  root.name = '水乡主角 · 精致花猫';
  root.visible = false;
  const model = catGltf.scene;
  enhancePetMesh(model, true);

  // Measure & scale the cat body FIRST before attaching scarf!
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.001) {
    model.scale.multiplyScalar(0.34 / size.y);
    model.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(model);
    model.position.y -= box2.min.y;
  }
  root.add(model);
  const scarfTail = attachCatScarf(model);

  const lamp = new THREE.PointLight('#ffbc76', 0, 5.4, 2);
  lamp.position.set(0, 0.48, 0.24);
  root.add(lamp);

  const ONE_SHOT_CLIPS = new Set([
    'Pounce',
    'Stretch',
    'Startle',
    'WavePaw',
    'PlayBow',
    'HappySpin',
    'SniffDig',
    'BellyRoll',
    'WetShake',
  ]);
  const ACTION_MAP = {
    play_bow: 'PlayBow',
    happy_spin: 'HappySpin',
    sniff_dig: 'SniffDig',
    wet_shake: 'WetShake',
    sit_scratch: 'Groom-loop',
    belly_roll: 'BellyRoll',
    wave_paw: 'WavePaw',
    greet: 'WavePaw',
    boop_jump: 'Pounce',
  };

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  const clipDurations = {};
  for (const clip of catGltf.animations || []) {
    const act = mixer.clipAction(clip);
    if (ONE_SHOT_CLIPS.has(clip.name)) {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
    }
    actions[clip.name] = act;
    clipDurations[clip.name] = Math.max(0.5, clip.duration || 1.2);
  }

  const fx = createPetParticlePool(root);
  let currentName = null;
  let currentAction = null;
  let night = 0;
  let idleTime = 0;
  let customClipName = null;
  let customTimer = 0;

  function play(name, fade = 0.16) {
    const next = actions[name] || actions['Idle-loop'] || Object.values(actions)[0];
    if (!next || (next === currentAction && !ONE_SHOT_CLIPS.has(name))) return;
    next.enabled = true;
    next.paused = false;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (currentAction && currentAction !== next) currentAction.crossFadeTo(next, fade, false);
    currentAction = next;
    currentName = name;
  }
  play('Idle-loop', 0);

  function triggerAction(kind = 'celebrate', opts = {}) {
    let targetClip = ACTION_MAP[kind];
    if (kind === 'celebrate' || !targetClip) {
      const picks = ['Stretch', 'HappySpin', 'WavePaw'];
      targetClip = picks[Math.floor(Math.random() * picks.length)];
    }
    if (!actions[targetClip]) targetClip = actions['Stretch'] ? 'Stretch' : 'Idle-loop';
    customClipName = targetClip;
    customTimer = opts.duration || clipDurations[targetClip] || 1.3;
    play(targetClip, opts.fade ?? 0.12);
    if (opts.particles !== false) {
      const pKind =
        opts.particles ||
        (targetClip === 'WetShake' ? 'water' : targetClip === 'SniffDig' ? 'dust' : targetClip === 'Pounce' ? 'spark' : 'hearts');
      fx.burst(pKind, pKind === 'water' ? 14 : 9);
    }
    return targetClip;
  }

  return {
    root,
    kind: 'cat',
    get currentActionName() {
      return customTimer > 0 ? customClipName : currentName;
    },
    setNight(v) {
      night = v;
    },
    spawnParticles(kind = 'dust', count = 6) {
      fx.burst(kind, count);
    },
    triggerAction,
    celebrate() {
      return triggerAction('celebrate', { particles: 'hearts' });
    },
    animate(dt, time, speed, jump) {
      if (speed < 0.08 && jump <= 0.02) idleTime += dt;
      else idleTime = 0;

      if (customTimer > 0) {
        if ((speed > 0.65 && customClipName !== 'WetShake' && customClipName !== 'Pounce') || jump > 0.15) {
          customTimer = 0;
          customClipName = null;
        } else {
          customTimer -= dt;
          if (customTimer <= 0) customClipName = null;
        }
      }

      if (customTimer > 0 && customClipName) {
        if (currentName !== customClipName) play(customClipName, 0.12);
        if (currentAction) currentAction.timeScale = 1;
      } else if (jump > 0.02) {
        if (currentName !== 'Pounce' && actions['Pounce']) play('Pounce', 0.08);
      } else if (speed > 2.9 && actions['Run-loop']) {
        if (currentName !== 'Run-loop') play('Run-loop', 0.14);
        if (currentAction) currentAction.timeScale = THREE.MathUtils.clamp(speed / 3.4, 0.85, 1.45);
      } else if (speed > 1.55 && actions['Trot-loop']) {
        if (currentName !== 'Trot-loop') play('Trot-loop', 0.14);
        if (currentAction) currentAction.timeScale = THREE.MathUtils.clamp(speed / 2.0, 0.82, 1.35);
      } else if (speed > 0.1 && actions['Walk-loop']) {
        if (currentName !== 'Walk-loop') play('Walk-loop', 0.14);
        if (currentAction) currentAction.timeScale = THREE.MathUtils.clamp(speed / 1.25, 0.78, 1.4);
      } else {
        const idleClip =
          idleTime > 9 && actions['Groom-loop']
            ? 'Groom-loop'
            : idleTime > 4 && actions['Sit-loop']
              ? 'Sit-loop'
              : 'Idle-loop';
        if (currentName !== idleClip) play(idleClip, 0.32);
        if (currentAction) currentAction.timeScale = 1;
      }
      mixer.update(dt);
      fx.update(dt);
      if (scarfTail) {
        scarfTail.rotation.x = 0.12 + Math.min(0.42, speed * 0.12) + Math.sin(time * (4.5 + speed * 2)) * 0.1;
      }
      const flicker = 1.0 + 0.08 * Math.sin(time * 7.1) + 0.04 * Math.sin(time * 13.3);
      lamp.intensity = 2.6 * night * flicker;
    },
  };
}

function sphereFrame(x, z, elevation, yaw = 0) {
  const up = directionAt(x, z);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  const east = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const south = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const basis = new THREE.Matrix4().makeBasis(east, up, south);
  const quat = new THREE.Quaternion().setFromRotationMatrix(basis);
  const rotY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  quat.multiply(rotY);
  return { pos: pointAt(x, z, elevation), quat };
}

function insideAnyCourt(x, z, margin = 2.2) {
  for (const c of courts) {
    if (Math.abs(x - c.x) < c.rx + margin && Math.abs(z - c.z) < c.rz + margin) return true;
  }
  return false;
}

const ANIMAL_SPECIES = {
  'animal_butterfly.glb': { label: '水乡凤蝶', sizeMode: 'max', target: 0.14, frontYaw: 0, onWater: false, groundLocked: false, alt: 0.85, behavior: 'orbit', clipRe: /Flying_Idle|Fast_Flying/i },
  'animal_duck.glb': { label: '水乡白鸭', sizeMode: 'h', target: 0.28, frontYaw: 0, onWater: true, groundLocked: true, behavior: 'swim' },
  'prop_koi.glb': { label: '锦鲤', sizeMode: 'len', target: 0.42, frontYaw: 0, onWater: true, groundLocked: true, behavior: 'swim', clipRe: /Swimming_Normal/i },
  'mint_domestic_water_buffalo.glb': { label: '稻田水牛', sizeMode: 'h', target: 1.38, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'graze' },
  'mint_ox_with_wooden_yoke.glb': { label: '木轭耕牛', sizeMode: 'h', target: 1.32, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'graze' },
  'pp_cow_26zM1outCr.glb': { label: '田园黄牛', sizeMode: 'h', target: 1.28, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'cattle', clipRe: /Eating/i },
  'pp_snowy_egret_8VTUh9niy9k.glb': { label: '小白鹭', sizeMode: 'h', target: 0.58, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'wade' },
  'pp_heron_74guNhJR5Ij.glb': { label: '青灰苍鹭', sizeMode: 'h', target: 0.76, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'wade' },
  'mint_common_kingfisher.glb': { label: '水岸翠鸟', sizeMode: 'max', target: 0.17, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'perch' },
  'mint_barn_swallow.glb': { label: '屋檐家燕', sizeMode: 'max', target: 0.28, frontYaw: 0, onWater: false, groundLocked: false, alt: 6.4, behavior: 'glide' },
  'pp_sparrow_eVTHotZ9Bc_.glb': { label: '灰褐麻雀', sizeMode: 'max', target: 0.16, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'peck' },
  'pp_dove_dGEa6IbVDP_.glb': { label: '村巷白鸽', sizeMode: 'h', target: 0.19, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'peck' },
  'pp_frog_9Z2V8fpazF.glb': { label: '跃水青蛙', sizeMode: 'max', target: 0.14, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'frogJump', clipRe: /Frog_Idle/i },
  'pp_frog_wHwEWIrtnB.glb': { label: '荷叶青蛙', sizeMode: 'max', target: 0.11, frontYaw: 0, onWater: true, groundLocked: true, behavior: 'lotusFrog' },
  'pp_turtle_c6n73UnGEP4.glb': { label: '半月石龟', sizeMode: 'max', target: 0.24, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'bask' },
  'pet_shiba.glb': { label: '村巷柴犬', sizeMode: 'h', target: 0.46, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'shiba', clipRe: /Idle/i },
  'mint_corgi_dog.glb': { label: '笑眼柯基', sizeMode: 'h', target: 0.32, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'pet' },
  'mint_orange_tabby_cat.glb': { label: '微笑大橘猫', sizeMode: 'h', target: 0.30, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'pet' },
  'pp_cat_6dM1J6f6pm9.glb': { label: '石巷花猫', sizeMode: 'h', target: 0.29, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'pet' },
  'mint_rooster.glb': { label: '大公鸡', sizeMode: 'h', target: 0.36, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'peck' },
  'pp_chicken_1YE8U35HXsI.glb': { label: '白母鸡', sizeMode: 'h', target: 0.28, frontYaw: Math.PI * 0.5, onWater: false, groundLocked: true, behavior: 'peck' },
  'pp_mallard_duck_frSLi6b6Vid.glb': { label: '绿头野鸭', sizeMode: 'h', target: 0.28, frontYaw: 0, onWater: true, groundLocked: true, behavior: 'swim' },
  'mint_white_goose.glb': { label: '大白鹅', sizeMode: 'h', target: 0.56, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'pet' },
  'mint_low_poly_farm_pig.glb': { label: '农家小猪', sizeMode: 'max', target: 0.72, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'pet' },
  'mint_pot_bellied_pig.glb': { label: '黑花香猪', sizeMode: 'h', target: 0.44, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'pet' },
  'pp_orange_butterfly_5vy7hmmRl9.glb': { label: '橙斑凤蝶', sizeMode: 'max', target: 0.14, frontYaw: Math.PI, onWater: false, groundLocked: false, alt: 0.9, behavior: 'orbit', clipRe: /fly/i },
  'pp_blue_butterfly_7PxWOlSbXf.glb': { label: '蓝脉彩蝶', sizeMode: 'max', target: 0.14, frontYaw: Math.PI, onWater: false, groundLocked: false, alt: 0.85, behavior: 'orbit', clipRe: /fly/i },
  'pp_dragonfly_0myA_BOcZrD.glb': { label: '天蓝蜻蜓', sizeMode: 'max', target: 0.15, frontYaw: 0, onWater: false, groundLocked: false, alt: 0.72, behavior: 'dart' },
  'pp_red_dragonfly_UIxtFAD1ve.glb': { label: '朱红蜻蜓', sizeMode: 'max', target: 0.15, frontYaw: Math.PI, onWater: false, groundLocked: false, alt: 0.76, behavior: 'dart' },
  'mint_firefly_beetle.glb': { label: '夏夜萤火虫', sizeMode: 'max', target: 0.08, frontYaw: 0, onWater: false, groundLocked: false, alt: 0.45, behavior: 'firefly', firefly: true },
  'pp_bee_HvfIku26CK.glb': { label: '花丛蜜蜂', sizeMode: 'max', target: 0.07, frontYaw: 0, onWater: false, groundLocked: false, alt: 0.75, behavior: 'dart' },
  'pp_snail_aZ_cT-AIu2y.glb': { label: '苔藓蜗牛', sizeMode: 'max', target: 0.08, frontYaw: 0, onWater: false, groundLocked: true, behavior: 'bask' },
};

const FAUNA_PLACEMENTS = [
  // 1. 稻田岸边 · 水牛 / 耕牛 / 黄牛
  { id: 'eco:buffalo:0', file: 'mint_domestic_water_buffalo.glb', label: '北田水牛 #1', x: 18.2, z: -72.8, yaw: 0.55 },
  { id: 'eco:buffalo:1', file: 'mint_domestic_water_buffalo.glb', label: '西北田埂水牛 #2', x: -1.5, z: -90.5, yaw: 1.1 },
  { id: 'eco:ox:0', file: 'mint_ox_with_wooden_yoke.glb', label: '耕牛 (带木轭)', x: 19.8, z: -81.8, yaw: -0.65 },
  { id: 'eco:cattle:0', file: 'pp_cow_26zM1outCr.glb', label: '北田吃草黄牛 #1', x: 34.2, z: -88.5, yaw: -2.1 },
  { id: 'eco:cattle:1', file: 'pp_cow_26zM1outCr.glb', label: '南田黄牛 #2', x: -12.0, z: 102.0, yaw: 0.8 },

  // 2. 浅滩水岸 · 白鹭 / 苍鹭 / 翠鸟
  { id: 'eco:egret:0', file: 'pp_snowy_egret_8VTUh9niy9k.glb', label: '北秀浅滩小白鹭 #1', x: -70.0, z: -60.0, yaw: 1.2 },
  { id: 'eco:egret:1', file: 'pp_snowy_egret_8VTUh9niy9k.glb', label: '南湾小白鹭 #2', x: -43.0, z: -30.0, yaw: 2.5 },
  { id: 'eco:egret:2', file: 'pp_snowy_egret_8VTUh9niy9k.glb', label: '湖东浅滩小白鹭 #3', x: -19.0, z: -48.0, yaw: -1.6 },
  { id: 'eco:egret:3', file: 'pp_snowy_egret_8VTUh9niy9k.glb', label: '古圳岸小白鹭 #4', x: 25.0, z: 14.2, yaw: -1.5 },
  { id: 'eco:heron:0', file: 'pp_heron_74guNhJR5Ij.glb', label: '湖西浅滩苍鹭 #1', x: -65.5, z: -52.5, yaw: 0.9 },
  { id: 'eco:heron:1', file: 'pp_heron_74guNhJR5Ij.glb', label: '北岸苍鹭 #2', x: -85.0, z: -90.0, yaw: 2.1 },
  { id: 'eco:kingfisher:0', file: 'mint_common_kingfisher.glb', label: '北秀水岸翠鸟 #1', x: -16.6, z: -52.2, yaw: -1.3 },
  { id: 'eco:kingfisher:1', file: 'mint_common_kingfisher.glb', label: '古圳花岸翠鸟 #2', x: 23.5, z: -22.0, yaw: 1.4 },

  // 3. 屋檐树梢 · 家燕 / 麻雀 / 白鸽
  { id: 'eco:swallow:0', file: 'mint_barn_swallow.glb', label: '公祠飞燕 #1', x: 2.0, z: 10.0, yaw: 0, elevOff: 6.8, groundLocked: false, rx: 11.5, rz: 7.5, speed: 0.42, phase: 0.2 },
  { id: 'eco:swallow:1', file: 'mint_barn_swallow.glb', label: '石巷飞燕 #2', x: -50.0, z: 36.0, yaw: 0, elevOff: 6.2, groundLocked: false, rx: 9.0, rz: 8.0, speed: -0.38, phase: 2.1 },
  { id: 'eco:swallow:2', file: 'mint_barn_swallow.glb', label: '古圳飞燕 #3', x: 22.0, z: -14.0, yaw: 0, elevOff: 5.8, groundLocked: false, rx: 7.0, rz: 10.0, speed: 0.40, phase: 4.0 },
  { id: 'eco:swallow:3', file: 'mint_barn_swallow.glb', label: '公祠檐燕 #4', x: 2.0, z: 11.2, yaw: 0, elevOff: 4.85, groundLocked: false, rx: 8.5, rz: 4.2, speed: 0.46, phase: 1.5 },
  { id: 'eco:swallow:4', file: 'mint_barn_swallow.glb', label: '展馆檐燕 #5', x: -32.0, z: 46.5, yaw: 0, elevOff: 4.95, groundLocked: false, rx: 7.5, rz: 3.6, speed: -0.42, phase: 3.1 },
  { id: 'eco:sparrow:0', file: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '榕梢麻雀 #1', x: -3.5, z: 28.3, yaw: 0.6, elevOff: 6.96, groundLocked: false },
  { id: 'eco:sparrow:1', file: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '塘畔枝头麻雀 #2', x: 10.5, z: 29.2, yaw: -0.9, elevOff: 4.95, groundLocked: false },
  { id: 'eco:sparrow:2', file: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '祠后树梢麻雀 #3', x: 10.5, z: -8.9, yaw: -2.2, elevOff: 4.75, groundLocked: false },
  { id: 'eco:sparrow:3', file: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '民居巷口麻雀 #4', x: -55.0, z: 48.2, yaw: 0.4, groundLocked: true },
  { id: 'eco:sparrow:4', file: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '祠前石桌麻雀 #5', x: -8.6, z: 16.5, yaw: 1.4, groundLocked: true },
  { id: 'eco:sparrow:5', file: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '晒谷坪麻雀 #6', x: 1.5, z: -8.5, yaw: -0.5, groundLocked: true },
  { id: 'eco:dove:0', file: 'pp_dove_dGEa6IbVDP_.glb', label: '祠坪白鸽 #1', x: -0.6, z: 15.6, yaw: 0.4 },
  { id: 'eco:dove:1', file: 'pp_dove_dGEa6IbVDP_.glb', label: '祠坪白鸽 #2', x: 0.4, z: 15.9, yaw: -1.1 },

  // 4. 半月塘 · 青蛙 / 荷叶蛙 / 乌龟 (锦鲤已在 koiSwimmers + 半月塘扩充)
  { id: 'eco:frogleaf:0', file: 'pp_frog_wHwEWIrtnB.glb', label: '半月荷叶蛙 #1', x: 0.87, z: 40.56, yaw: 0.6, onWater: true, groundLocked: true, elevOff: 0.055 },
  { id: 'eco:frogleaf:1', file: 'pp_frog_wHwEWIrtnB.glb', label: '半月荷叶蛙 #2', x: 4.45, z: 43.93, yaw: -1.1, onWater: true, groundLocked: true, elevOff: 0.055 },
  { id: 'eco:frogleaf:2', file: 'pp_frog_wHwEWIrtnB.glb', label: '半月荷叶蛙 #3', x: 9.01, z: 43.46, yaw: 2.2, onWater: true, groundLocked: true, elevOff: 0.055 },
  { id: 'eco:frogleaf:3', file: 'pp_frog_wHwEWIrtnB.glb', label: '半月荷叶蛙 #4', x: 12.43, z: 46.17, yaw: -0.4, onWater: true, groundLocked: true, elevOff: 0.055 },
  { id: 'eco:frog:0', file: 'pp_frog_9Z2V8fpazF.glb', label: '半月塘青蛙 #1', x: -14.0, z: 48.0, yaw: 1.1 },
  { id: 'eco:frog:1', file: 'pp_frog_9Z2V8fpazF.glb', label: '半月塘青蛙 #2', x: 4.0, z: 60.0, yaw: 3.1 },
  { id: 'eco:frog:2', file: 'pp_frog_9Z2V8fpazF.glb', label: '半月塘青蛙 #3', x: -8.0, z: 56.0, yaw: 0.8 },
  { id: 'eco:turtle:0', file: 'pp_turtle_c6n73UnGEP4.glb', label: '半月塘石龟 #1', x: 2.0, z: 60.0, yaw: 0.1 },
  { id: 'eco:turtle:1', file: 'pp_turtle_c6n73UnGEP4.glb', label: '半月塘石龟 #2', x: 8.0, z: 60.0, yaw: -0.5 },
  { id: 'eco:turtle:2', file: 'pp_turtle_c6n73UnGEP4.glb', label: '半月塘石龟 #3', x: -12.0, z: 52.0, yaw: 1.2 },
  { id: 'eco:turtle:3', file: 'pp_turtle_c6n73UnGEP4.glb', label: '北秀石龟 #4', x: -29.0, z: -34.0, yaw: 2.4 },

  // 5. 村巷院落 · 狗 / 猫 / 鸡 / 绿头鸭 / 大白鹅 / 猪
  { id: 'eco:villagedog:0', file: 'pet_shiba.glb', label: '门楼守院柴犬', x: -74.8, z: 86.5, yaw: -0.6 },
  { id: 'eco:villagedog:1', file: 'pet_shiba.glb', label: '东巷柴犬', x: 38.2, z: 36.2, yaw: -1.8 },
  { id: 'eco:corgi:0', file: 'mint_corgi_dog.glb', label: '公祠小柯基 #1', x: -6.8, z: 16.0, yaw: 0.4 },
  { id: 'eco:corgi:1', file: 'mint_corgi_dog.glb', label: '展馆小柯基 #2', x: -38.8, z: 53.6, yaw: -0.5 },
  { id: 'eco:cat_tabby:0', file: 'mint_orange_tabby_cat.glb', label: '祠坪大橘猫 #1', x: 8.8, z: 16.8, yaw: 0.35 },
  { id: 'eco:cat_tabby:1', file: 'mint_orange_tabby_cat.glb', label: '茶桌大橘猫 #2', x: -6.0, z: 29.2, yaw: -0.8 },
  { id: 'eco:cat_alley:0', file: 'pp_cat_6dM1J6f6pm9.glb', label: '梳式石巷花猫 #1', x: -49.5, z: 36.5, yaw: 0.1 },
  { id: 'eco:cat_alley:1', file: 'pp_cat_6dM1J6f6pm9.glb', label: '西巷院落花猫 #2', x: -58.0, z: 48.0, yaw: 1.5 },
  { id: 'eco:rooster:0', file: 'mint_rooster.glb', label: '鸡舍大公鸡 #1', x: -77.5, z: 58.2, yaw: -0.6 },
  { id: 'eco:rooster:1', file: 'mint_rooster.glb', label: '东院大公鸡 #2', x: 39.2, z: 32.5, yaw: 0.7 },
  { id: 'eco:hen:0', file: 'pp_chicken_1YE8U35HXsI.glb', label: '院落白母鸡 #1', x: -78.8, z: 63.0, yaw: 0.6 },
  { id: 'eco:hen:1', file: 'pp_chicken_1YE8U35HXsI.glb', label: '院落白母鸡 #2', x: -75.2, z: 58.6, yaw: -1.4 },
  { id: 'eco:hen:2', file: 'pp_chicken_1YE8U35HXsI.glb', label: '西院白母鸡 #3', x: -68.0, z: 58.0, yaw: 2.1 },
  { id: 'eco:hen:3', file: 'pp_chicken_1YE8U35HXsI.glb', label: '东院白母鸡 #4', x: 40.2, z: 34.5, yaw: -0.9 },
  { id: 'eco:mallard:0', file: 'pp_mallard_duck_frSLi6b6Vid.glb', label: '半月绿头鸭 #1', x: -5.0, z: 40.5, yaw: 0, onWater: true, rx: 2.2, rz: 1.5, speed: 0.14, phase: 0.4 },
  { id: 'eco:mallard:1', file: 'pp_mallard_duck_frSLi6b6Vid.glb', label: '半月绿头鸭 #2', x: -2.0, z: 49.0, yaw: 0, onWater: true, rx: 2.5, rz: 1.6, speed: -0.15, phase: 2.5 },
  { id: 'eco:mallard:2', file: 'pp_mallard_duck_frSLi6b6Vid.glb', label: '北秀绿头鸭 #3', x: -38.0, z: -49.0, yaw: 0, onWater: true, rx: 6.0, rz: 4.0, speed: 0.12, phase: 1.2 },
  { id: 'eco:goose:0', file: 'mint_white_goose.glb', label: '塘岸大白鹅 #1', x: -14.0, z: 40.0, yaw: 1.2 },
  { id: 'eco:goose:1', file: 'mint_white_goose.glb', label: '圳边大白鹅 #2', x: 12.5, z: 29.0, yaw: -2.4 },
  { id: 'eco:pig:0', file: 'mint_low_poly_farm_pig.glb', label: '农家小猪 #1', x: -80.2, z: 58.4, yaw: 0.4 },
  { id: 'eco:pig:1', file: 'mint_low_poly_farm_pig.glb', label: '农家小猪 #2', x: -74.5, z: 63.2, yaw: -1.1 },
  { id: 'eco:pigpot:0', file: 'mint_pot_bellied_pig.glb', label: '乡村小香猪', x: -67.2, z: 56.5, yaw: 0.9 },

  // 6. 花坡与夏夜草丛 · 蝴蝶 / 蜻蜓 / 萤火虫 / 蜜蜂 / 蜗牛
  { id: 'eco:orangebf:0', file: 'pp_orange_butterfly_5vy7hmmRl9.glb', label: '花坡橙凤蝶 #1', x: 15.5, z: -22.2, yaw: 0, elevOff: 0.85, groundLocked: false, rx: 1.6, rz: 1.3, speed: 0.72, phase: 0.3 },
  { id: 'eco:orangebf:1', file: 'pp_orange_butterfly_5vy7hmmRl9.glb', label: '花坡橙凤蝶 #2', x: 44.5, z: 11.2, yaw: 0, elevOff: 0.95, groundLocked: false, rx: 1.5, rz: 1.4, speed: -0.68, phase: 1.8 },
  { id: 'eco:orangebf:2', file: 'pp_orange_butterfly_5vy7hmmRl9.glb', label: '湖畔橙凤蝶 #3', x: -16.8, z: -48.5, yaw: 0, elevOff: 0.90, groundLocked: false, rx: 1.8, rz: 1.5, speed: 0.64, phase: 3.1 },
  { id: 'eco:orangebf:3', file: 'pp_orange_butterfly_5vy7hmmRl9.glb', label: '塘岸橙凤蝶 #4', x: 12.2, z: 29.2, yaw: 0, elevOff: 0.88, groundLocked: false, rx: 1.4, rz: 1.2, speed: -0.70, phase: 4.5 },
  { id: 'eco:bluebf:0', file: 'pp_blue_butterfly_7PxWOlSbXf.glb', label: '花坡蓝脉蝶 #1', x: 14.5, z: -20.8, yaw: 0, elevOff: 0.92, groundLocked: false, rx: 1.5, rz: 1.5, speed: -0.78, phase: 1.1 },
  { id: 'eco:bluebf:1', file: 'pp_blue_butterfly_7PxWOlSbXf.glb', label: '展馆蓝脉蝶 #2', x: -39.2, z: 49.5, yaw: 0, elevOff: 0.86, groundLocked: false, rx: 1.4, rz: 1.3, speed: 0.74, phase: 2.6 },
  { id: 'eco:bluebf:2', file: 'pp_blue_butterfly_7PxWOlSbXf.glb', label: '湖畔蓝脉蝶 #3', x: -16.2, z: -50.2, yaw: 0, elevOff: 0.96, groundLocked: false, rx: 1.6, rz: 1.4, speed: -0.66, phase: 0.8 },
  { id: 'eco:bluebf:3', file: 'pp_blue_butterfly_7PxWOlSbXf.glb', label: '东园蓝脉蝶 #4', x: 44.0, z: 10.0, yaw: 0, elevOff: 0.88, groundLocked: false, rx: 1.5, rz: 1.3, speed: 0.70, phase: 3.9 },

  { id: 'eco:bluedf:0', file: 'pp_dragonfly_0myA_BOcZrD.glb', label: '半月天蓝蜻蜓 #1', x: 4.0, z: 43.2, yaw: 0, elevOff: 0.68, groundLocked: false, rx: 2.8, rz: 2.1, speed: 0.88, phase: 0.5 },
  { id: 'eco:bluedf:1', file: 'pp_dragonfly_0myA_BOcZrD.glb', label: '半月天蓝蜻蜓 #2', x: 10.2, z: 41.5, yaw: 0, elevOff: 0.74, groundLocked: false, rx: 2.4, rz: 1.9, speed: -0.92, phase: 2.2 },
  { id: 'eco:bluedf:2', file: 'pp_dragonfly_0myA_BOcZrD.glb', label: '古圳天蓝蜻蜓 #3', x: 23.0, z: -15.0, yaw: 0, elevOff: 0.78, groundLocked: false, rx: 1.8, rz: 3.6, speed: 0.85, phase: 1.4 },
  { id: 'eco:bluedf:3', file: 'pp_dragonfly_0myA_BOcZrD.glb', label: '洗衣圳天蓝蜻蜓 #4', x: 17.5, z: 25.8, yaw: 0, elevOff: 0.70, groundLocked: false, rx: 2.0, rz: 1.6, speed: -0.82, phase: 3.7 },
  { id: 'eco:reddf:0', file: 'pp_red_dragonfly_UIxtFAD1ve.glb', label: '北秀朱红蜻蜓 #1', x: -34.0, z: -44.0, yaw: 0, elevOff: 0.75, groundLocked: false, rx: 3.2, rz: 2.4, speed: 0.90, phase: 0.9 },
  { id: 'eco:reddf:1', file: 'pp_red_dragonfly_UIxtFAD1ve.glb', label: '北秀朱红蜻蜓 #2', x: -66.0, z: -70.0, yaw: 0, elevOff: 0.82, groundLocked: false, rx: 3.5, rz: 2.6, speed: -0.86, phase: 2.8 },
  { id: 'eco:reddf:2', file: 'pp_red_dragonfly_UIxtFAD1ve.glb', label: '半月朱红蜻蜓 #3', x: 6.2, z: 48.0, yaw: 0, elevOff: 0.72, groundLocked: false, rx: 2.5, rz: 1.8, speed: 0.94, phase: 4.1 },
  { id: 'eco:reddf:3', file: 'pp_red_dragonfly_UIxtFAD1ve.glb', label: '花坡朱红蜻蜓 #4', x: 21.8, z: -24.5, yaw: 0, elevOff: 0.80, groundLocked: false, rx: 1.9, rz: 2.9, speed: -0.88, phase: 1.6 },

  { id: 'eco:firefly:0', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #1', x: -17.2, z: -46.2, yaw: 0, elevOff: 0.55, groundLocked: false, rx: 1.4, rz: 1.4, speed: 0.45, phase: 0.0 },
  { id: 'eco:firefly:1', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #2', x: -29.0, z: -34.0, yaw: 0, elevOff: 0.62, groundLocked: false, rx: 1.6, rz: 1.2, speed: -0.42, phase: 0.9 },
  { id: 'eco:firefly:2', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #3', x: -53.0, z: -56.0, yaw: 0, elevOff: 0.58, groundLocked: false, rx: 1.8, rz: 1.5, speed: 0.40, phase: 1.8 },
  { id: 'eco:firefly:3', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #4', x: 15.5, z: -21.0, yaw: 0, elevOff: 0.52, groundLocked: false, rx: 1.3, rz: 1.5, speed: -0.48, phase: 2.7 },
  { id: 'eco:firefly:4', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #5', x: 20.2, z: -8.0, yaw: 0, elevOff: 0.60, groundLocked: false, rx: 1.2, rz: 1.7, speed: 0.44, phase: 3.4 },
  { id: 'eco:firefly:5', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #6', x: 27.8, z: 0.5, yaw: 0, elevOff: 0.54, groundLocked: false, rx: 1.4, rz: 1.3, speed: -0.41, phase: 4.1 },
  { id: 'eco:firefly:6', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #7', x: 21.5, z: -67.5, yaw: 0, elevOff: 0.56, groundLocked: false, rx: 1.5, rz: 1.4, speed: 0.46, phase: 5.0 },
  { id: 'eco:firefly:7', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #8', x: -6.5, z: 57.5, yaw: 0, elevOff: 0.50, groundLocked: false, rx: 1.6, rz: 1.2, speed: -0.43, phase: 1.3 },
  { id: 'eco:firefly:8', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #9', x: -14.3, z: 49.0, yaw: 0, elevOff: 0.58, groundLocked: false, rx: 1.3, rz: 1.4, speed: 0.47, phase: 2.2 },
  { id: 'eco:firefly:9', file: 'mint_firefly_beetle.glb', label: '夏夜萤火虫 #10', x: 10.2, z: 59.8, yaw: 0, elevOff: 0.55, groundLocked: false, rx: 1.5, rz: 1.3, speed: -0.44, phase: 3.8 },

  { id: 'eco:bee:0', file: 'pp_bee_HvfIku26CK.glb', label: '花丛小蜜蜂 #1', x: 15.0, z: -22.8, yaw: 0, elevOff: 0.72, groundLocked: false, rx: 0.85, rz: 0.85, speed: 1.1, phase: 0.2 },
  { id: 'eco:bee:1', file: 'pp_bee_HvfIku26CK.glb', label: '展馆小蜜蜂 #2', x: -39.2, z: 49.5, yaw: 0, elevOff: 0.75, groundLocked: false, rx: 0.90, rz: 0.80, speed: -1.05, phase: 1.9 },
  { id: 'eco:bee:2', file: 'pp_bee_HvfIku26CK.glb', label: '塘岸小蜜蜂 #3', x: 12.2, z: 29.2, yaw: 0, elevOff: 0.70, groundLocked: false, rx: 0.85, rz: 0.85, speed: 1.15, phase: 3.5 },
  { id: 'eco:snail:0', file: 'pp_snail_aZ_cT-AIu2y.glb', label: '古井苔藓蜗牛 #1', x: -6.4, z: -11.6, yaw: 0.5 },
  { id: 'eco:snail:1', file: 'pp_snail_aZ_cT-AIu2y.glb', label: '湖畔石阶蜗牛 #2', x: -16.6, z: -48.6, yaw: -1.2 },
];

function makeFireflyGlowTexture() {
  if (!globalThis.document?.createElement) return null;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = 64;
  const ctx = cvs.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255, 255, 210, 1.0)');
  g.addColorStop(0.28, 'rgba(218, 255, 110, 0.82)');
  g.addColorStop(0.65, 'rgba(155, 235, 72, 0.28)');
  g.addColorStop(1.0, 'rgba(140, 220, 60, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function loadGameActors(scene, footprints = [], uncleSpot = { x: 22, z: -79, yaw: -0.75 }, editsDoc = null) {
  const gltfLoader = new GLTFLoader();
  const loadGltf = (file) =>
    new Promise((resolve, reject) => gltfLoader.load(assetUrl(file), resolve, undefined, reject));

  const ovMap = editsDoc?.overrides || {};
  const assetCache = new Map();

  const files = [
    'pet_shiba.glb',
    'pet_husky.glb',
    'pet_cat.glb',
    'uncle.glb',
    'prop_koi.glb',
    'prop_cart.glb',
    'prop_bags.glb',
    'prop_barrel.glb',
    'prop_hay.glb',
    'prop_flowers.glb',
    'prop_lilypad.glb',
    'prop_rock.glb',
    'animal_butterfly.glb',
    'animal_duck.glb',
    'mint_domestic_water_buffalo.glb',
    'mint_ox_with_wooden_yoke.glb',
    'pp_cow_26zM1outCr.glb',
    'pp_snowy_egret_8VTUh9niy9k.glb',
    'pp_heron_74guNhJR5Ij.glb',
    'mint_common_kingfisher.glb',
    'mint_barn_swallow.glb',
    'pp_sparrow_eVTHotZ9Bc_.glb',
    'pp_dove_dGEa6IbVDP_.glb',
    'pp_frog_9Z2V8fpazF.glb',
    'pp_frog_wHwEWIrtnB.glb',
    'pp_turtle_c6n73UnGEP4.glb',
    'mint_corgi_dog.glb',
    'mint_orange_tabby_cat.glb',
    'pp_cat_6dM1J6f6pm9.glb',
    'mint_rooster.glb',
    'pp_chicken_1YE8U35HXsI.glb',
    'pp_mallard_duck_frSLi6b6Vid.glb',
    'mint_white_goose.glb',
    'mint_low_poly_farm_pig.glb',
    'mint_pot_bellied_pig.glb',
    'pp_orange_butterfly_5vy7hmmRl9.glb',
    'pp_blue_butterfly_7PxWOlSbXf.glb',
    'pp_dragonfly_0myA_BOcZrD.glb',
    'pp_red_dragonfly_UIxtFAD1ve.glb',
    'mint_firefly_beetle.glb',
    'pp_bee_HvfIku26CK.glb',
    'pp_snail_aZ_cT-AIu2y.glb',
  ];
  const settled = await Promise.allSettled(files.map(loadGltf));
  const [
    shibaGltf,
    huskyGltf,
    catGltf,
    uncleGltf,
    koiGltf,
    cartG,
    bagsG,
    barrelG,
    hayG,
    flowersG,
    lilyG,
    rockG,
    butterflyG,
    duckG,
  ] = settled.map((r, i) => {
    const v = r.status === 'fulfilled' ? r.value : null;
    if (v) assetCache.set(files[i], v);
    return v;
  });

  const editableActors = [];
  let editMode = false;

  const dogHero = shibaGltf ? createPlayableShiba(shibaGltf, { name: '水乡主角 · 精致柴犬', targetH: 0.48, coatStyle: 'shiba', collarColor: '#e0523c' }) : null;
  const huskyHero = huskyGltf ? createPlayableShiba(huskyGltf, { name: '水乡主角 · 精致哈士奇', targetH: 0.56, coatStyle: 'husky', collarColor: '#3b78b8' }) : null;
  const catHero = catGltf ? createPlayableCat(catGltf) : null;

  // Place animated farming Uncle beside the northern rice fields
  const uncleOv = ovMap['npc:uncle'] || {};
  const uSpot = {
    x: uncleOv.x ?? uncleSpot.x,
    z: uncleOv.z ?? uncleSpot.z,
    yaw: uncleOv.yaw ?? uncleSpot.yaw,
    scale: uncleOv.scale ?? 1,
    elevOff: uncleOv.elevOff ?? 0,
    groundLocked: uncleOv.groundLocked !== false,
    deleted: Boolean(uncleOv.deleted),
  };
  const uncleRoot = new THREE.Group();
  uncleRoot.name = '稻田大叔';
  uncleRoot.userData.editId = 'npc:uncle';
  const uncleModel = uncleGltf.scene;
  uncleRoot.add(uncleModel);
  let charMesh = null;
  uncleModel.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      obj.material = makeGhibliActorMaterial(
        obj.material?.map || null,
        obj.material?.color || null,
        Boolean(obj.geometry?.attributes?.color),
      );
      if (obj.isSkinnedMesh) charMesh = obj;
    }
  });
  uncleModel.updateMatrixWorld(true);
  const uBox = new THREE.Box3().setFromObject(charMesh || uncleModel);
  const uSize = uBox.getSize(new THREE.Vector3());
  if (uSize.y > 0.001) {
    uncleModel.scale.multiplyScalar(1.68 / uSize.y);
    uncleModel.updateMatrixWorld(true);
    const uBox2 = new THREE.Box3().setFromObject(charMesh || uncleModel);
    uncleModel.position.y -= uBox2.min.y;
  }
  const uBaseScale = uncleModel.scale.clone();
  const uFrame = sphereFrame(uSpot.x, uSpot.z, groundHeight(uSpot.x, uSpot.z) + uSpot.elevOff, uSpot.yaw);
  uncleRoot.position.copy(uFrame.pos);
  uncleRoot.quaternion.copy(uFrame.quat);
  uncleRoot.scale.setScalar(uSpot.scale);
  uncleRoot.visible = !uSpot.deleted;
  scene.add(uncleRoot);

  editableActors.push({
    editId: 'npc:uncle',
    category: 'npc',
    label: '稻田大叔',
    assetKey: 'uncle.glb',
    x: uSpot.x,
    z: uSpot.z,
    yaw: uSpot.yaw,
    scale: uSpot.scale,
    elevOff: uSpot.elevOff,
    groundLocked: uSpot.groundLocked,
    deleted: uSpot.deleted,
    baseSpec: { x: uncleSpot.x, z: uncleSpot.z, yaw: uncleSpot.yaw, scale: 1, elevOff: 0, groundLocked: true },
    holder: uncleRoot,
    syncVisual() {
      this.holder.visible = !this.deleted;
      const elev = groundHeight(this.x, this.z) + (this.elevOff || 0);
      const fr = sphereFrame(this.x, this.z, elev, this.yaw || 0);
      this.holder.position.copy(fr.pos);
      this.holder.quaternion.copy(fr.quat);
      this.holder.scale.setScalar(this.scale || 1);
    },
  });

  const uncleMixer = new THREE.AnimationMixer(uncleModel);
  const digClip =
    uncleGltf.animations?.find((a) => a.name === 'dig') || uncleGltf.animations?.[0];
  if (digClip) uncleMixer.clipAction(digClip).play();

  // Strictly validated Lingnan-harmonious props (NEVER inside courts, basketball court, roads, or buildings!)
  const realMask = plantingMask(footprints);
  const propSpecs = [
    ['prop_cart.glb', cartG, 22.0, -76.2, 1.45, 1.3, false, '农用手推车'],
    ['prop_hay.glb', hayG, 21.8, -73.8, 0.25, 1.05, false, '金色稻草垛'],
    ['prop_bags.glb', bagsG, 22.4, -81.4, -0.5, 0.72, false, '丰收米袋'],
    ['prop_barrel.glb', barrelG, -76.5, 16.5, 0.3, 0.82, false, '水车木桶'],
    ['prop_rock.glb', rockG, -17.2, -64.2, 0.4, 1.05, false, '北秀湖太湖石'],
    ['prop_flowers.glb', flowersG, -17.0, -48.2, 0.6, 0.85, false, '湖畔花丛 #1'],
    ['prop_flowers.glb', flowersG, 12.2, 29.2, 0.8, 0.82, false, '塘岸花丛 #2'],
    ['prop_lilypad.glb', lilyG, -38, -47, 0.4, 0.45, true, '北秀荷叶 #1'],
    ['prop_lilypad.glb', lilyG, -50, -45, 1.7, 0.52, true, '北秀荷叶 #2'],
    ['prop_lilypad.glb', lilyG, -44, -68, -0.9, 0.48, true, '北秀荷叶 #3'],
    ['prop_lilypad.glb', lilyG, -64, -65, 2.3, 0.50, true, '北秀荷叶 #4'],
    ['prop_lilypad.glb', lilyG, 3, 42, 0.8, 0.44, true, '半月荷叶 #5'],
    ['prop_lilypad.glb', lilyG, 11, 44, -1.2, 0.46, true, '半月荷叶 #6'],
    ['prop_lilypad.glb', lilyG, 7, 45, 2.1, 0.40, true, '半月荷叶 #7'],
  ];

  const propGroup = new THREE.Group();
  propGroup.name = '水乡精致风物道具';
  scene.add(propGroup);

  function spawnPropActor(editId, fileKey, gltf, origX, origZ, origYaw, targetH, isWater, label, isAdded = false, initPatch = {}) {
    if (!gltf?.scene) return null;
    const ov = isAdded ? initPatch : (ovMap[editId] || {});
    const x = ov.x ?? origX;
    const z = ov.z ?? origZ;
    const yaw = ov.yaw ?? origYaw;
    const scale = ov.scale ?? 1;
    const elevOff = ov.elevOff ?? 0;
    const groundLocked = ov.groundLocked !== false;
    const deleted = Boolean(ov.deleted);

    const item = cloneSkinned(gltf.scene);
    applyGhibliToScene(item, true, { castShadow: !isWater });
    item.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(item);
    const sz = b.getSize(new THREE.Vector3());
    if (sz.y > 0.001) {
      item.scale.multiplyScalar(targetH / sz.y);
      item.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(item);
      item.position.y -= b2.min.y;
    }
    const holder = new THREE.Group();
    holder.name = label;
    holder.userData.editId = editId;
    holder.add(item);
    const elev = (isWater ? waterLevel(x, z) + 0.02 : groundHeight(x, z)) + elevOff;
    const f = sphereFrame(x, z, elev, yaw);
    holder.position.copy(f.pos);
    holder.quaternion.copy(f.quat);
    holder.scale.setScalar(scale);
    holder.visible = !deleted;
    propGroup.add(holder);

    const rec = {
      editId,
      category: 'prop',
      label,
      assetKey: fileKey,
      isAdded,
      onWater: isWater,
      x,
      z,
      yaw,
      scale,
      elevOff,
      groundLocked,
      deleted,
      baseSpec: { x: origX, z: origZ, yaw: origYaw, scale: 1, elevOff: 0, groundLocked: true },
      holder,
      syncVisual() {
        this.holder.visible = !this.deleted;
        const e = (this.onWater && this.groundLocked ? waterLevel(this.x, this.z) + 0.02 : groundHeight(this.x, this.z)) + (this.elevOff || 0);
        const fr = sphereFrame(this.x, this.z, e, this.yaw || 0);
        this.holder.position.copy(fr.pos);
        this.holder.quaternion.copy(fr.quat);
        this.holder.scale.setScalar(this.scale || 1);
      },
    };
    editableActors.push(rec);
    return rec;
  }

  propSpecs.forEach(([fileKey, gltf, px, pz, yaw, targetH, isWater, label], idx) => {
    if (!gltf?.scene) return;
    if (!isWater && !ovMap[`prop:${fileKey.replace('prop_', '').replace('.glb', '')}:${idx}`] && (insideAnyCourt(px, pz, 2.2) || !realMask.free(px, pz, 0.5))) return;
    const short = fileKey.replace('prop_', '').replace('.glb', '');
    spawnPropActor(`prop:${short}:${idx}`, fileKey, gltf, px, pz, yaw, targetH, isWater, label, false);
  });

  // 8 Animated 3D Koi Fish swimming in Beixiu Lake & Half-Moon Pond
  const koiSwimmers = [];
  function spawnKoiActor(editId, idx, cx0, cz0, rx, rz, speed, phase, isAdded = false, initPatch = {}) {
    if (!koiGltf?.scene) return null;
    const ov = isAdded ? initPatch : (ovMap[editId] || {});
    const cx = ov.x ?? cx0;
    const cz = ov.z ?? cz0;
    const scale = ov.scale ?? 1;
    const deleted = Boolean(ov.deleted);
    const koiItem = cloneSkinned(koiGltf.scene);
    applyGhibliToScene(koiItem, true, { castShadow: false });
    koiItem.traverse((o) => { if (o.isMesh) o.renderOrder = 1; });
    koiItem.updateMatrixWorld(true);
    const kb = new THREE.Box3().setFromObject(koiItem);
    const ks = kb.getSize(new THREE.Vector3());
    if (ks.z > 0.001) koiItem.scale.multiplyScalar((0.56 + (idx % 3) * 0.1) / ks.z);
    const holder = new THREE.Group();
    holder.userData.editId = editId;
    holder.add(koiItem);
    holder.scale.setScalar(scale);
    holder.visible = !deleted;
    scene.add(holder);
    const swimClip =
      koiGltf.animations?.find((a) => a.name.includes('Swimming_Normal')) ||
      koiGltf.animations?.[0];
    const kmix = new THREE.AnimationMixer(koiItem);
    if (swimClip) {
      const act = kmix.clipAction(swimClip);
      act.time = idx * 0.35;
      act.play();
    }
    const sw = {
      editId,
      holder,
      mixer: kmix,
      cx,
      cz,
      rx,
      rz,
      speed,
      phase,
      scale,
      deleted,
      yaw: ov.yaw ?? 0,
      elevOff: ov.elevOff ?? 0,
      groundLocked: ov.groundLocked !== false,
      isAdded,
    };
    koiSwimmers.push(sw);
    editableActors.push({
      editId,
      category: 'animal',
      label: `锦鲤 #${idx + 1}`,
      assetKey: 'prop_koi.glb',
      onWater: true,
      isAdded,
      get x() { return sw.cx; }, set x(v) { sw.cx = v; },
      get z() { return sw.cz; }, set z(v) { sw.cz = v; },
      get yaw() { return sw.yaw; }, set yaw(v) { sw.yaw = v; },
      get scale() { return sw.scale; }, set scale(v) { sw.scale = v; },
      get elevOff() { return sw.elevOff; }, set elevOff(v) { sw.elevOff = v; },
      get groundLocked() { return sw.groundLocked; }, set groundLocked(v) { sw.groundLocked = v; },
      get deleted() { return sw.deleted; }, set deleted(v) { sw.deleted = v; },
      baseSpec: { x: cx0, z: cz0, yaw: 0, scale: 1, elevOff: 0, groundLocked: true },
      holder,
      syncVisual() {
        holder.visible = !sw.deleted;
        holder.scale.setScalar(sw.scale || 1);
        const f = sphereFrame(sw.cx, sw.cz, waterLevel(sw.cx, sw.cz) - 0.1 + (sw.elevOff || 0), sw.yaw || 0);
        holder.position.copy(f.pos);
        holder.quaternion.copy(f.quat);
      },
    });
    return sw;
  }
  if (koiGltf?.scene) {
    for (let i = 0; i < 12; i++) {
      const inPond = i < 3 || i >= 8;
      const pondIdx = i >= 8 ? i - 5 : i;
      spawnKoiActor(
        `eco:koi:${i}`,
        i,
        inPond ? 5.5 + ((pondIdx % 3) - 1) * 1.4 : -50,
        inPond ? 43.2 + ((pondIdx % 2) - 0.5) * 1.6 : -55,
        inPond ? 3.4 + (pondIdx % 4) * 1.15 : 9 + (i - 3) * 2.4,
        inPond ? 2.1 + (pondIdx % 3) * 0.75 : 7 + (i - 3) * 1.8,
        (i % 2 ? 1 : -1) * (0.14 + (i % 3) * 0.04),
        i * 1.1,
        false,
      );
    }
  }

  // Ecological Village Wildlife: Ghibli Butterflies, Swimming Ducks, Pond Frogs/Turtles, Buffaloes, Egrets, Swallows, Village Pets & Fireflies!
  const ecoMixers = [];
  const ecoFlights = [];
  const ambientAnimals = [];
  const fireflyHalos = [];
  const fireflyGlowTex = makeFireflyGlowTexture();

  /**
   * Normalizes any raw GLTF scene onto centered (0,0,0) pivot with bottom y=0 and +Z facing direction.
   */
  function normalizeAnimalPivot(gltf, spec) {
    const model = cloneSkinned(gltf.scene);
    const tinyOrAerial = Boolean(
      spec.firefly ||
      spec.onWater ||
      (spec.target && spec.target <= 0.42) ||
      /fly|hover|orbit|circle|flutter|swim/i.test(spec.behavior || ''),
    );
    applyGhibliToScene(model, true, {
      fireflyGlow: Boolean(spec.firefly),
      castShadow: !tinyOrAerial,
    });
    model.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(model);
    const sz = b.getSize(new THREE.Vector3());
    const c = b.getCenter(new THREE.Vector3());
    const denom =
      spec.sizeMode === 'h'
        ? sz.y
        : spec.sizeMode === 'len'
          ? sz.z
          : Math.max(sz.x, sz.y, sz.z);
    const s = denom > 1e-5 ? (spec.target || 0.5) / denom : 1.0;
    model.scale.multiplyScalar(s);
    model.position.set(-c.x * s, -b.min.y * s, -c.z * s);
    const yawFix = new THREE.Group();
    if (spec.frontYaw) yawFix.rotation.y = spec.frontYaw;
    yawFix.add(model);
    const pivot = new THREE.Group();
    pivot.add(yawFix);
    return { pivot, model };
  }

  function spawnFaunaEntry(editId, fileKey, def, isAdded = false) {
    const spec = ANIMAL_SPECIES[fileKey];
    const gltf = assetCache.get(fileKey);
    if (!spec || !gltf?.scene) return null;

    const ov = isAdded ? def : (ovMap[editId] || {});
    const x = ov.x ?? def.x;
    const z = ov.z ?? def.z;
    const yaw = ov.yaw ?? def.yaw ?? 0;
    const scale = ov.scale ?? def.scale ?? 1;
    const elevOff = ov.elevOff ?? def.elevOff ?? 0;
    const onWater = ov.onWater ?? def.onWater ?? spec.onWater;
    const groundLocked = ov.groundLocked ?? def.groundLocked ?? spec.groundLocked;
    const deleted = Boolean(ov.deleted ?? def.deleted);
    const label = ov.label ?? def.label ?? spec.label;

    const { pivot, model } = normalizeAnimalPivot(gltf, spec);
    const holder = new THREE.Group();
    holder.name = label;
    holder.userData.editId = editId;
    holder.add(pivot);
    holder.scale.setScalar(scale);
    holder.visible = !deleted;

    let glowSprite = null;
    if (spec.firefly && fireflyGlowTex) {
      const sMat = new THREE.SpriteMaterial({
        map: fireflyGlowTex,
        color: '#ebff78',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      glowSprite = new THREE.Sprite(sMat);
      glowSprite.scale.setScalar(0.55);
      glowSprite.position.set(0, 0.08, -0.05);
      glowSprite.visible = false;
      glowSprite.raycast = () => {};
      holder.add(glowSprite);
    }

    const syncStatic = () => {
      holder.visible = !rec.deleted;
      holder.scale.setScalar(rec.scale || 1);
      const yBase = rec.groundLocked
        ? (rec.onWater ? waterLevel(rec.x, rec.z) : groundHeight(rec.x, rec.z))
        : Math.max(groundHeight(rec.x, rec.z), waterLevel(rec.x, rec.z));
      const y = yBase + (rec.elevOff || 0);
      const fr = sphereFrame(rec.x, rec.z, y, rec.yaw || 0);
      holder.position.copy(fr.pos);
      holder.quaternion.copy(fr.quat);
    };

    const rec = {
      editId,
      category: 'animal',
      label,
      assetKey: fileKey,
      onWater,
      isAdded,
      x,
      z,
      yaw,
      scale,
      elevOff,
      groundLocked,
      deleted,
      rx: def.rx ?? (spec.behavior === 'glide' ? 7.5 : spec.behavior === 'swim' ? 2.5 : 1.4),
      rz: def.rz ?? (spec.behavior === 'glide' ? 6.0 : spec.behavior === 'swim' ? 1.8 : 1.3),
      speed: def.speed ?? (spec.behavior === 'dart' ? 0.88 : spec.behavior === 'glide' ? 0.40 : spec.behavior === 'swim' ? 0.14 : 0.62),
      phase: def.phase ?? (ambientAnimals.length + ecoFlights.length) * 1.13,
      staticFlight: Boolean(def.staticFlight),
      alt: elevOff || spec.alt || 0.78,
      baseSpec: { x: def.x, z: def.z, yaw: def.yaw ?? 0, scale: 1, elevOff: def.elevOff ?? 0, groundLocked: def.groundLocked ?? spec.groundLocked },
      holder,
      syncVisual: syncStatic,
    };

    syncStatic();
    scene.add(holder);

    // Optional skeletal / morph AnimationMixer
    let mixer = null;
    const clipActions = {};
    if (gltf.animations?.length) {
      mixer = new THREE.AnimationMixer(model);
      for (const cl of gltf.animations) {
        clipActions[cl.name] = mixer.clipAction(cl);
      }
      const pref =
        (spec.clipRe && gltf.animations.find((c) => spec.clipRe.test(c.name))) ||
        gltf.animations.find((c) => /idle|fly|swim|eat/i.test(c.name)) ||
        gltf.animations[0];
      if (pref) {
        const act = clipActions[pref.name];
        act.time = (rec.phase * 0.37) % Math.max(0.2, pref.duration || 1);
        act.play();
      }
      ecoMixers.push(mixer);
    }

    const isOrbitalFlight =
      !rec.staticFlight &&
      (spec.behavior === 'orbit' || spec.behavior === 'glide' || spec.behavior === 'dart' || spec.behavior === 'firefly' || spec.behavior === 'swim');

    if (glowSprite) {
      fireflyHalos.push({ sprite: glowSprite, phase: rec.phase, holder });
    }

    if (isOrbitalFlight) {
      const ef = {
        editId,
        holder,
        pivot,
        behavior: spec.behavior,
        isFirefly: Boolean(spec.firefly),
        glowSprite,
        get cx() { return rec.x; }, set cx(v) { rec.x = v; },
        get cz() { return rec.z; }, set cz(v) { rec.z = v; },
        rx: rec.rx,
        rz: rec.rz,
        alt: rec.alt,
        isWater: spec.onWater,
        speed: rec.speed,
        phase: rec.phase,
        get scale() { return rec.scale; }, set scale(v) { rec.scale = v; },
        get yaw() { return rec.yaw; }, set yaw(v) { rec.yaw = v; },
        get elevOff() { return rec.elevOff; }, set elevOff(v) { rec.elevOff = v; },
        get groundLocked() { return rec.groundLocked; }, set groundLocked(v) { rec.groundLocked = v; },
        get deleted() { return rec.deleted; }, set deleted(v) { rec.deleted = v; },
      };
      ecoFlights.push(ef);
    } else {
      ambientAnimals.push({
        editId,
        rec,
        holder,
        pivot,
        behavior: spec.behavior,
        clipActions,
        phase: rec.phase,
        frogJumpTimer: 2.2 + (ambientAnimals.length % 5) * 0.9,
        frogJumping: false,
        frogJumpU: 0,
      });
    }

    editableActors.push(rec);
    return rec;
  }

  function spawnEcoFlight(editId, kind, gltf, cx0, cz0, rx, rz, spd, ph, altVal, isWater, scaleH, label, isAdded = false, initPatch = {}) {
    if (!gltf?.scene) return null;
    const ov = isAdded ? initPatch : (ovMap[editId] || {});
    const cx = ov.x ?? cx0;
    const cz = ov.z ?? cz0;
    const sc = ov.scale ?? 1;
    const deleted = Boolean(ov.deleted);
    const elevOff = ov.elevOff ?? 0;
    const item = cloneSkinned(gltf.scene);
    applyGhibliToScene(item, true, { castShadow: kind !== 'swallow' && kind !== 'dragonfly' });
    item.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(item);
    const sz = b.getSize(new THREE.Vector3());
    const maxDim = Math.max(sz.x, sz.y, sz.z);
    if (isWater ? sz.y > 0.001 : maxDim > 0.001) {
      item.scale.multiplyScalar(scaleH / (isWater ? sz.y : maxDim));
    }
    const holder = new THREE.Group();
    holder.userData.editId = editId;
    holder.add(item);
    holder.scale.setScalar(sc);
    holder.visible = !deleted;
    scene.add(holder);
    const clip = isWater ? gltf.animations?.[0] : (gltf.animations?.find((a) => /Flying_Idle|Fast_Flying/i.test(a.name)) || gltf.animations?.[0]);
    if (clip) {
      const mix = new THREE.AnimationMixer(item);
      const act = mix.clipAction(clip);
      if (!isWater) act.timeScale = 1.25;
      act.time = ph;
      act.play();
      ecoMixers.push(mix);
    }
    const ef = {
      editId,
      holder,
      cx,
      cz,
      rx,
      rz,
      alt: altVal,
      isWater,
      speed: spd,
      phase: ph,
      scale: sc,
      yaw: ov.yaw ?? 0,
      elevOff,
      groundLocked: ov.groundLocked !== undefined ? ov.groundLocked : isWater,
      deleted,
      isAdded,
    };
    ecoFlights.push(ef);
    editableActors.push({
      editId,
      category: 'animal',
      label,
      assetKey: isWater ? 'animal_duck.glb' : 'animal_butterfly.glb',
      onWater: isWater,
      isAdded,
      get x() { return ef.cx; }, set x(v) { ef.cx = v; },
      get z() { return ef.cz; }, set z(v) { ef.cz = v; },
      get yaw() { return ef.yaw; }, set yaw(v) { ef.yaw = v; },
      get scale() { return ef.scale; }, set scale(v) { ef.scale = v; },
      get elevOff() { return ef.elevOff; }, set elevOff(v) { ef.elevOff = v; },
      get groundLocked() { return ef.groundLocked; }, set groundLocked(v) { ef.groundLocked = v; },
      get deleted() { return ef.deleted; }, set deleted(v) { ef.deleted = v; },
      baseSpec: { x: cx0, z: cz0, yaw: 0, scale: 1, elevOff: 0, groundLocked: isWater },
      holder,
      syncVisual() {
        holder.visible = !ef.deleted;
        holder.scale.setScalar(ef.scale || 1);
        const y = ef.isWater
          ? (ef.groundLocked ? waterLevel(ef.cx, ef.cz) - 0.02 : Math.max(groundHeight(ef.cx, ef.cz), waterLevel(ef.cx, ef.cz))) + (ef.elevOff || 0)
          : Math.max(groundHeight(ef.cx, ef.cz), waterLevel(ef.cx, ef.cz)) + (ef.groundLocked ? 0.6 : ef.alt || 0.85) + (ef.elevOff || 0);
        const f = sphereFrame(ef.cx, ef.cz, y, ef.yaw || 0);
        holder.position.copy(f.pos);
        holder.quaternion.copy(f.quat);
      },
    });
    return ef;
  }

  // 1. 6 Ghibli Butterflies fluttering over flower slopes & garden
  if (butterflyG?.scene) {
    const spots = [
      [16.2, -21.8, 1.5, 1.4, 0.7],
      [14.8, -23.6, 1.8, 1.2, 0.85],
      [43.8, 10.6, 1.4, 1.5, 0.65],
      [45.5, 11.4, 1.6, 1.3, 0.8],
      [-15.2, 36.2, 1.5, 1.6, 0.75],
      [-16.4, -49.5, 1.7, 1.5, 0.72],
    ];
    spots.forEach(([cx, cz, rx, rz, spd], idx) => {
      spawnEcoFlight(`eco:butterfly:${idx}`, 'butterfly', butterflyG, cx, cz, rx, rz, (idx % 2 ? 1 : -1) * spd, idx * 1.3, 0.75 + (idx % 3) * 0.25, false, 0.28, `水乡凤蝶 #${idx + 1}`, false);
    });
  }

  // 2. 4 Swimming Ducks on Half-Moon Pond & Beixiu Lake
  if (duckG?.scene) {
    const duckPaths = [
      [8.5, 43.0, 4.2, 2.5, 0.16, 0.0],
      [5.5, 44.5, 3.5, 2.0, -0.14, 2.1],
      [-41.0, -52.5, 7.5, 5.2, 0.12, 0.8],
      [-52.0, -50.0, 6.8, 4.8, -0.13, 3.5],
    ];
    duckPaths.forEach(([cx, cz, rx, rz, spd, ph], idx) => {
      spawnEcoFlight(`eco:duck:${idx}`, 'duck', duckG, cx, cz, rx, rz, spd, ph, null, true, 0.38, `水乡白鸭 #${idx + 1}`, false);
    });
  }

  // 3. Curated Local-Ecology Village Fauna across all 6 Jinlin habitats
  for (const fp of FAUNA_PLACEMENTS) {
    spawnFaunaEntry(fp.id, fp.file, fp, false);
  }

  // Spawn any newly added props or animals from editsDoc.added
  const PROP_DEFAULT_H = {
    'prop_cart.glb': 1.3,
    'prop_hay.glb': 1.05,
    'prop_bags.glb': 0.72,
    'prop_barrel.glb': 0.82,
    'prop_rock.glb': 1.05,
    'prop_flowers.glb': 0.85,
    'prop_lilypad.glb': 0.46,
  };
  function addDynamicActorEntry(a) {
    const assetKey = a.assetKey || a.asset;
    const g = assetCache.get(assetKey);
    if (!g) return null;
    if (assetKey === 'prop_koi.glb') {
      spawnKoiActor(a.id, koiSwimmers.length, a.x, a.z, 2.4, 1.8, 0.16, 0.4, true, a);
      return editableActors[editableActors.length - 1];
    }
    if (assetKey === 'animal_duck.glb') {
      spawnEcoFlight(a.id, 'duck', g, a.x, a.z, 2.2, 1.6, 0.15, 0.2, null, true, 0.38, a.label || '新增白鸭', true, a);
      return editableActors[editableActors.length - 1];
    }
    if (assetKey === 'animal_butterfly.glb') {
      spawnEcoFlight(a.id, 'butterfly', g, a.x, a.z, 1.4, 1.4, 0.75, 0.5, 0.85, false, 0.28, a.label || '新增凤蝶', true, a);
      return editableActors[editableActors.length - 1];
    }
    if (ANIMAL_SPECIES[assetKey]) {
      return spawnFaunaEntry(a.id, assetKey, { ...a, label: a.label || ANIMAL_SPECIES[assetKey].label }, true);
    }
    const isWater = assetKey === 'prop_lilypad.glb' || Boolean(a.onWater);
    const th = PROP_DEFAULT_H[assetKey] || 0.9;
    return spawnPropActor(a.id, assetKey, g, a.x, a.z, a.yaw || 0, th, isWater, a.label || '新增道具', true, a);
  }
  for (const a of editsDoc?.added || []) {
    if (a.category === 'prop' || a.category === 'animal') addDynamicActorEntry(a);
  }

  const koiUp = new THREE.Vector3();
  const koiFwd = new THREE.Vector3();
  const koiRight = new THREE.Vector3();
  const koiMat4 = new THREE.Matrix4();
  const koiNext = new THREE.Vector3();
  let koiFeedTimer = 0;
  const koiFeedPos = { x: 5, z: 42 };

  return {
    dogHero,
    huskyHero,
    catHero,
    uncle: {
      root: uncleRoot,
      get x() { return editableActors[0]?.x ?? uSpot.x; },
      get z() { return editableActors[0]?.z ?? uSpot.z; },
    },
    getGroundColliders() {
      const list = [];
      for (const a of editableActors) {
        if (a.deleted || a.category !== 'animal') continue;
        const k = a.assetKey || '';
        let r = 0;
        if (k.includes('water_buffalo') || k.includes('ox_with_wooden_yoke')) r = 0.92;
        else if (k.includes('pot_bellied_pig') || k.includes('farm_pig')) r = 0.48;
        if (r > 0) list.push({ x: a.x, z: a.z, r: r * (a.scale || 1) });
      }
      return list;
    },
    editableActors,
    assetCache,
    attractKoi(x, z) {
      koiFeedPos.x = x;
      koiFeedPos.z = z;
      koiFeedTimer = 10.0;
    },
    setEditMode(flag) {
      editMode = Boolean(flag);
      if (editMode) {
        for (const a of editableActors) {
          if (a.category === 'animal') a.syncVisual();
        }
      }
    },
    setActorState(editId, patch) {
      const a = editableActors.find((x) => x.editId === editId);
      if (!a) return null;
      if ('x' in patch) a.x = patch.x;
      if ('z' in patch) a.z = patch.z;
      if ('yaw' in patch) a.yaw = patch.yaw;
      if ('scale' in patch) a.scale = patch.scale;
      if ('elevOff' in patch) a.elevOff = patch.elevOff;
      if ('groundLocked' in patch) a.groundLocked = patch.groundLocked;
      if ('deleted' in patch) a.deleted = Boolean(patch.deleted);
      a.syncVisual();
      return a;
    },
    addDynamicActor: addDynamicActorEntry,
    removeDynamicActor(editId) {
      const idx = editableActors.findIndex((x) => x.editId === editId);
      if (idx < 0) return;
      const a = editableActors[idx];
      a.holder?.removeFromParent();
      editableActors.splice(idx, 1);
      const ki = koiSwimmers.findIndex((k) => k.editId === editId);
      if (ki >= 0) koiSwimmers.splice(ki, 1);
      const ei = ecoFlights.findIndex((e) => e.editId === editId);
      if (ei >= 0) ecoFlights.splice(ei, 1);
      const ai = ambientAnimals.findIndex((x) => x.editId === editId);
      if (ai >= 0) ambientAnimals.splice(ai, 1);
    },
    applyEditsDoc(doc) {
      const ov = doc?.overrides || {};
      const keepIds = new Set((doc?.added || []).map((a) => a.id));
      for (let i = editableActors.length - 1; i >= 0; i--) {
        if (editableActors[i].isAdded && !keepIds.has(editableActors[i].editId)) {
          this.removeDynamicActor(editableActors[i].editId);
        }
      }
      for (const a of editableActors) {
        if (a.isAdded) continue;
        const o = ov[a.editId] || {};
        a.x = o.x ?? a.baseSpec.x;
        a.z = o.z ?? a.baseSpec.z;
        a.yaw = o.yaw ?? a.baseSpec.yaw;
        a.scale = o.scale ?? a.baseSpec.scale;
        a.elevOff = o.elevOff ?? a.baseSpec.elevOff;
        a.groundLocked = o.groundLocked !== undefined ? o.groundLocked : a.baseSpec.groundLocked;
        a.deleted = Boolean(o.deleted);
        a.syncVisual();
      }
      for (const a of doc?.added || []) {
        if ((a.category === 'prop' || a.category === 'animal') && !editableActors.some((x) => x.editId === a.id)) {
          addDynamicActorEntry(a);
        }
      }
    },
    update(dt, t, night = 0, dusk = 0, walkState = null) {
      if (editMode) {
        for (const fh of fireflyHalos) fh.sprite.visible = false;
        return;
      }
      if (koiFeedTimer > 0) koiFeedTimer = Math.max(0, koiFeedTimer - dt);
      const px = walkState?.walk ? walkState.x : 9999;
      const pz = walkState?.walk ? walkState.z : 9999;
      uncleMixer.update(dt);
      for (const m of ecoMixers) m.update(dt);

      const fireflyPower = Math.max(night, dusk * 0.48);
      for (const ef of ecoFlights) {
        if (ef.deleted) continue;
        const a = t * ef.speed + ef.phase;
        const isDart = ef.behavior === 'dart';
        const isGlide = ef.behavior === 'glide';
        const x = ef.cx + (isDart ? Math.cos(a) * ef.rx + Math.sin(a * 2.0) * 0.35 * ef.rx : Math.cos(a) * ef.rx);
        const z = ef.cz + (isDart ? Math.sin(a * 2.0) * 0.65 * ef.rz : Math.sin(a) * ef.rz);
        const na = a + (ef.speed >= 0 ? 0.08 : -0.08);
        const nx = ef.cx + (isDart ? Math.cos(na) * ef.rx + Math.sin(na * 2.0) * 0.35 * ef.rx : Math.cos(na) * ef.rx);
        const nz = ef.cz + (isDart ? Math.sin(na * 2.0) * 0.65 * ef.rz : Math.sin(na) * ef.rz);
        let wy;
        const surfY = Math.max(groundHeight(x, z), waterLevel(x, z));
        const flightAlt = ef.elevOff || ef.alt || 0.8;
        if (ef.isWater) {
          wy = waterLevel(x, z) - 0.02;
        } else if (ef.isFirefly) {
          const restAlt = fireflyPower > 0.12 ? flightAlt : 0.24;
          wy = surfY + restAlt + Math.sin(t * 2.1 + ef.phase) * (0.14 + 0.16 * fireflyPower);
        } else if (isGlide) {
          wy = surfY + flightAlt + Math.sin(t * 1.9 + ef.phase) * 0.45;
        } else {
          wy = surfY + flightAlt + Math.sin(t * 3.1 + ef.phase) * 0.16;
        }
        pointAt(x, z, wy, ef.holder.position);
        pointAt(nx, nz, wy, koiNext);
        koiFwd.subVectors(koiNext, ef.holder.position);
        if (koiFwd.lengthSq() > 1e-6) {
          koiFwd.normalize();
          directionAt(x, z, koiUp);
          koiRight.crossVectors(koiUp, koiFwd).normalize();
          koiFwd.crossVectors(koiRight, koiUp).normalize();
          koiMat4.makeBasis(koiRight, koiUp, koiFwd);
          ef.holder.quaternion.setFromRotationMatrix(koiMat4);
        }
        if (ef.pivot && isGlide) {
          ef.pivot.rotation.z = Math.sin(t * 1.3 + ef.phase) * 0.18 + (ef.speed >= 0 ? -0.14 : 0.14);
        } else if (ef.pivot && ef.isFirefly && ef.glowSprite) {
          const pulse = 0.52 + 0.48 * Math.sin(t * 3.4 + ef.phase * 2.3);
          const vis = fireflyPower > 0.06;
          ef.glowSprite.visible = vis;
          if (vis) {
            ef.glowSprite.material.opacity = THREE.MathUtils.clamp(fireflyPower * 0.95 * pulse, 0, 0.95);
            ef.glowSprite.scale.setScalar(0.38 + 0.34 * pulse);
          }
          ef.pivot.traverse((o) => {
            if (o.isMesh && o.material?.emissive) {
              o.material.emissiveIntensity = fireflyPower * 1.25 * pulse;
            }
          });
        }
      }

      // Living idle behaviors for ground/shore/perched/lotus village fauna
      for (const aa of ambientAnimals) {
        const rec = aa.rec;
        if (rec.deleted) continue;
        if (aa.behavior === 'lotusFrog') {
          const base = sphereFrame(rec.x, rec.z, waterLevel(rec.x, rec.z) + (rec.elevOff || 0.042) + Math.sin(t * 1.9 + aa.phase) * 0.008, rec.yaw || 0);
          aa.holder.position.copy(base.pos);
          aa.holder.quaternion.copy(base.quat);
        } else if (aa.behavior === 'frogJump') {
          aa.frogJumpTimer -= dt;
          let hopH = 0;
          if (aa.frogJumpTimer <= 0 && !aa.frogJumping) {
            aa.frogJumping = true;
            aa.frogJumpU = 0;
            const jumpAct = aa.clipActions['FrogArmature|Frog_Jump'];
            const idleAct = aa.clipActions['FrogArmature|Frog_Idle'];
            if (jumpAct && idleAct) {
              jumpAct.reset().setEffectiveWeight(1).play();
              idleAct.crossFadeTo(jumpAct, 0.1, false);
            }
          }
          if (aa.frogJumping) {
            aa.frogJumpU += dt / 0.72;
            hopH = Math.sin(Math.min(1, aa.frogJumpU) * Math.PI) * 0.24;
            if (aa.frogJumpU >= 1) {
              aa.frogJumping = false;
              aa.frogJumpTimer = 3.2 + (aa.phase % 2.4);
              const jumpAct = aa.clipActions['FrogArmature|Frog_Jump'];
              const idleAct = aa.clipActions['FrogArmature|Frog_Idle'];
              if (jumpAct && idleAct) {
                idleAct.reset().setEffectiveWeight(1).play();
                jumpAct.crossFadeTo(idleAct, 0.14, false);
              }
            }
          }
          const base = sphereFrame(rec.x, rec.z, groundHeight(rec.x, rec.z) + (rec.elevOff || 0) + hopH, (rec.yaw || 0) + Math.sin(t * 0.4 + aa.phase) * 0.14);
          aa.holder.position.copy(base.pos);
          aa.holder.quaternion.copy(base.quat);
        } else if (aa.behavior === 'peck') {
          const dPlayer = Math.hypot(px - rec.x, pz - rec.z);
          if (dPlayer < 2.8) aa.scareTimer = 1.6;
          if (aa.scareTimer > 0) aa.scareTimer = Math.max(0, aa.scareTimer - dt);
          const scared = (aa.scareTimer || 0) > 0;
          const cycle = (t * (scared ? 2.2 : 0.85) + aa.phase) % 2.6;
          const dip = scared ? 0 : (cycle < 0.45 ? Math.sin((cycle / 0.45) * Math.PI) * 0.24 : 0);
          const hop = scared
            ? Math.abs(Math.sin(t * 10 + aa.phase)) * 0.14
            : (cycle > 1.8 && cycle < 2.08 ? Math.sin(((cycle - 1.8) / 0.28) * Math.PI) * 0.05 : 0);
          if (hop > 0.001 || aa.hadHop) {
            aa.hadHop = hop > 0.001;
            const awayYaw = scared ? Math.atan2(rec.x - px, rec.z - pz) : (rec.yaw || 0);
            const base = sphereFrame(rec.x, rec.z, groundHeight(rec.x, rec.z) + (rec.elevOff || 0) + hop, awayYaw);
            aa.holder.position.copy(base.pos);
            aa.holder.quaternion.copy(base.quat);
          }
          aa.pivot.rotation.x = dip;
          aa.pivot.rotation.y = Math.sin(t * (scared ? 7.5 : 0.9) + aa.phase) * (scared ? 0.34 : 0.18);
        } else if (aa.behavior === 'graze' || aa.behavior === 'wade') {
          const dPlayer = Math.hypot(px - rec.x, pz - rec.z);
          const alert = dPlayer < 3.4;
          const pitch = alert ? -0.12 : Math.max(0, Math.sin(t * 0.55 + aa.phase)) * (aa.behavior === 'graze' ? 0.14 : 0.09);
          aa.pivot.rotation.x = pitch;
          aa.pivot.rotation.y = Math.sin(t * (alert ? 2.8 : 0.35) + aa.phase) * (alert ? 0.26 : 0.12);
        } else if (aa.behavior === 'perch') {
          const yawWiggle = Math.sin(t * 1.4 + aa.phase) * 0.28;
          aa.pivot.rotation.y = yawWiggle;
          aa.pivot.rotation.x = Math.sin(t * 2.1 + aa.phase) * 0.08;
        } else if (aa.behavior === 'pet') {
          aa.pivot.rotation.y = Math.sin(t * 0.8 + aa.phase) * 0.14;
          const sy = 1 + Math.sin(t * 2.4 + aa.phase) * 0.018;
          aa.holder.scale.set((rec.scale || 1) / Math.sqrt(sy), (rec.scale || 1) * sy, (rec.scale || 1) / Math.sqrt(sy));
        }
      }

      for (const k of koiSwimmers) {
        if (k.deleted) continue;
        k.mixer.update(dt);
        const a = t * (koiFeedTimer > 0 ? k.speed * 1.45 : k.speed) + k.phase;
        let cx = k.cx, cz = k.cz, rx = k.rx, rz = k.rz;
        if (koiFeedTimer > 0 && Math.hypot(koiFeedPos.x - k.cx, koiFeedPos.z - k.cz) < 18) {
          const pull = Math.min(1, koiFeedTimer / 3.0) * 0.82;
          cx = THREE.MathUtils.lerp(k.cx, koiFeedPos.x, pull);
          cz = THREE.MathUtils.lerp(k.cz, koiFeedPos.z, pull);
          rx = THREE.MathUtils.lerp(k.rx, 1.0 + (k.phase % 1.2), pull);
          rz = THREE.MathUtils.lerp(k.rz, 1.0 + ((k.phase * 1.7) % 1.2), pull);
        }
        const x = cx + Math.cos(a) * rx;
        const z = cz + Math.sin(a) * rz;
        const nx = cx + Math.cos(a + k.speed * 0.12) * rx;
        const nz = cz + Math.sin(a + k.speed * 0.12) * rz;
        const wy = waterLevel(x, z) - 0.1;
        pointAt(x, z, wy, k.holder.position);
        pointAt(nx, nz, wy, koiNext);
        koiFwd.subVectors(koiNext, k.holder.position).normalize();
        directionAt(x, z, koiUp);
        koiRight.crossVectors(koiUp, koiFwd).normalize();
        koiFwd.crossVectors(koiRight, koiUp).normalize();
        koiMat4.makeBasis(koiRight, koiUp, koiFwd);
        k.holder.quaternion.setFromRotationMatrix(koiMat4);
      }
    },
    // Phase 4 (A3): Proximity & Call-Response wildlife emotional audio (6s per-species cooldown)
    notifyNearWildlife: (() => {
      const lastCallByKind = new Map();
      return (px, pz, sound, calling = false) => {
        if (!sound?.enabled) return;
        const now = performance.now() * 0.001;
        const range = calling ? 8.5 : 4.2;
        for (const aa of ambientAnimals) {
          const rec = aa.rec;
          if (!rec || rec.deleted) continue;
          const d = Math.hypot(rec.x - px, rec.z - pz);
          if (d > range) continue;
          const f = rec.assetKey || '';
          const kind = /goose/.test(f) ? 'goose'
            : /duck|mallard/.test(f) ? 'duck'
              : /rooster|chicken/.test(f) ? 'rooster'
                : /frog/.test(f) ? 'frog'
                  : /buffalo|ox|cow/.test(f) ? 'buffalo'
                    : /dove|sparrow|egret|heron/.test(f) ? 'bird'
                      : null;
          if (!kind) continue;
          const prev = lastCallByKind.get(kind) || 0;
          if (now - prev < (calling ? 2.5 : 7.5)) continue;
          lastCallByKind.set(kind, now);
          sound.playGameplaySfx?.(kind);
          break;
        }
      };
    })(),
  };
}
