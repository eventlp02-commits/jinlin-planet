import { ALL_NPC_SPECS, npcIdForSpec } from './npc-specs.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SEAT_ANCHORS, fitPropTemplate, propPlacement, applySeatLock, clipGroundOffset, actionWeight } from './npc-fitting.js';
import { residents } from './layout.js';
import { directionAt, groundHeight, pointAt, waterLevel } from './terrain.js';
import { createSkyFlocks } from './egrets.js';
import { normalizePatrolSpec } from './editor/overrides.js';
import { trailUniform, windUniform, summerCloudShadowGLSL, summerRampGLSL, summerShadowGLSL, summerRampTexture, periodUniform } from './wind.js';

function artUrl(file) {
  return globalThis.jinlinArt?.[file] || new URL('./art/' + file, import.meta.url).href;
}

// Authentic Abeto Messenger cel-shaded material using Blender-verified baked COLOR_0 vertex colors
// + Abeto HARD_CUT_SHADOW HSV shift + optional expressive blinking eyes (vUv.y > 1.0) & mouth (vUv.y < 0.0)!
const abTimeUniform = { value: 0 };

function makeAbetoCelMaterial(withFace = false) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAbTime = abTimeUniform;
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAbWPos;${withFace ? '\nvarying vec2 vAbUv;' : ''}`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvAbWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    if (withFace) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvAbUv = uv;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float jlWindTime;
        varying vec3 vAbWPos;
        ${withFace ? 'uniform float uAbTime;\nvarying vec2 vAbUv;' : ''}
        ${summerCloudShadowGLSL}
        ${summerRampGLSL}`,
      )
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`);
    if (withFace) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Expressive blinking eyes (vAbUv.y > 1.0) & smile mouth (vAbUv.y < 0.0) over baked skin color!
        if (vAbUv.y > 1.0) {
          vec2 eu = fract(vAbUv) - vec2(0.5, 0.5);
          float blink = smoothstep(0.955, 0.99, sin(uAbTime * 0.95));
          float eyeY = mix(0.24, 0.04, blink);
          float dEye = length(vec2(eu.x / 0.16, eu.y / eyeY));
          float eyeMask = 1.0 - smoothstep(0.85, 1.05, dEye);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.035, 0.04), eyeMask);
        } else if (vAbUv.y < 0.0) {
          vec2 mu = fract(vAbUv) - vec2(0.5, 0.52);
          float dMouth = length(vec2(mu.x / 0.24, mu.y / 0.09));
          float mouthMask = 1.0 - smoothstep(0.82, 1.05, dMouth);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.05, 0.05), mouthMask);
        }`,
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      float nU = saHalfShadow(geometryNormal);
      float nCloud = mix(summerCloudShadow(vAbWPos, jlWindTime, 0.72), 1.0, jlPeriod.z);
      vec3 nCel = saCelShadeAlbedo(diffuseColor.rgb, nU) * nCloud;
      reflectedLight.directDiffuse = mix(nCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
      reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
      reflectedLight.directSpecular *= 0.0;
      reflectedLight.indirectSpecular *= 0.0;`,
    );
  };
  mat.customProgramCacheKey = () => (withFace ? 'summer-npc-cel-face-v2' : 'summer-prop-cel-v2');
  return mat;
}

const DIALOGUES = [
  {
    name: '谈阿叔',
    lines: [
      '今天天气真好呀，带着小狗去北秀湖逛逛吧！',
      '祠堂北边大榕树下正晒着新谷和陈皮，好香呢！',
      '黄昏记得回来看灯笼，整座村子亮起来就像画一样。',
    ],
  },
  {
    name: '陈阿婆',
    lines: [
      '小家伙，你这只小黄狗真机灵呀，尾巴摇个不停！',
      '半月塘里的锦鲤游得好欢，站在岸边看真舒服。',
      '以前清早我们常在祠前古圳边洗衣聊天。',
    ],
  },
  {
    name: '梁阿婶',
    lines: [
      '吃过饭了吗？有空去榕树下喝杯德庆茶吧！',
      '前面篮球场有个球，可以踢着玩一会儿呢。',
      '走进青砖古巷好凉爽，夏天都不怕晒。',
    ],
  },
  {
    name: '福伯',
    lines: [
      '我们金林水乡前塘后湖，古圳绕屋，住着特别惬意。',
      '北边稻田风吹过沙沙响，还有白鹭飞过呢！',
      '村口镬耳门楼有百年历史，记得去打个卡盖印章。',
    ],
  },
  {
    name: '阿梅姐',
    lines: [
      '西边水车天天转个不停，水声听着特别治愈。',
      '听说全村八个地标都藏着岭南风物，你集齐了吗？',
      '夜晚提灯夜游的时候，北秀湖边还有萤火虫飞！',
    ],
  },
  {
    name: '林伯伯',
    lines: [
      '坐下来下盘象棋吧！石桌茶壶刚刚沏好热茶。',
      '德庆陈皮晒足太阳才够甘香，闻到了吗？',
      '走过石拱桥时听听脚步声，咚咚响特别好听。',
    ],
  },
  {
    name: '桂兰姨',
    lines: [
      '小心石板路边的青苔，慢慢走不用急。',
      '北秀湖三孔桥对面树荫最凉快，最适合拍明信片。',
      '这只小狗见人就笑，摸摸它还会开心得转圈呢！',
    ],
  },
  {
    name: '阿强叔',
    lines: [
      '过来踢两脚篮球吧！球就在场地中间等你。',
      '刚吹过一阵微风，草坡和稻浪摇得真漂亮。',
      '记得点右上角相机，给金林水乡留一张明信片！',
    ],
  },
  {
    name: '阿明哥',
    lines: [
      '清晨远处有公鸡打鸣，夜晚有夏虫鸣叫，戴耳机听超棒！',
      '梳式石巷里面藏着一只小醒狮鼓，你找到了吗？',
      '慢慢逛金林星球，什么都不用急，最要紧开心。',
    ],
  },
];

function createBasketballTexture() {
  if (!globalThis.document?.createElement) return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d9642c';
  ctx.fillRect(0, 0, 256, 128);
  // Subtle leather pebble grain
  ctx.fillStyle = 'rgba(130, 42, 12, 0.14)';
  for (let i = 0; i < 420; i++) {
    ctx.fillRect((i * 73) % 256, (i * 41) % 128, 2, 2);
  }
  ctx.strokeStyle = '#2a221d';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(256, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 128);
  ctx.moveTo(192, 0);
  ctx.lineTo(192, 128);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 64, 42, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 64, 42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 64, 42, Math.PI * 0.55, Math.PI * 1.45);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const PORTRAITS = {
  uncle: `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="bgU" cx="50%" cy="42%" r="58%"><stop offset="0%" stop-color="#f7ebd2"/><stop offset="100%" stop-color="#dce8d5"/></radialGradient></defs>
    <rect width="80" height="80" rx="14" fill="url(#bgU)"/>
    <path d="M16 78c3-17 13-24 24-24s21 7 24 24" fill="#3b5e76" stroke="#283f37" stroke-width="2"/>
    <path d="M33 55l7 9 7-9" fill="#f3ead8" stroke="#283f37" stroke-width="1.6"/>
    <circle cx="40" cy="40" r="14" fill="#e9bd98" stroke="#283f37" stroke-width="2"/>
    <path d="M12 31c10-13 46-13 56 0-12 4-44 4-56 0z" fill="#d9b266" stroke="#6f4e22" stroke-width="2"/>
    <path d="M25 27c3-11 27-11 30 0" fill="#e5c37b" stroke="#6f4e22" stroke-width="2"/>
    <path d="M33 39c1.5-1.5 3.5-1.5 5 0M42 39c1.5-1.5 3.5-1.5 5 0" fill="none" stroke="#283f37" stroke-width="2" stroke-linecap="round"/>
    <path d="M35 46c3 2.5 7 2.5 10 0" fill="none" stroke="#7d3b2b" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
  aunt: `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="bgA" cx="50%" cy="42%" r="58%"><stop offset="0%" stop-color="#faeedd"/><stop offset="100%" stop-color="#e5ded0"/></radialGradient></defs>
    <rect width="80" height="80" rx="14" fill="url(#bgA)"/>
    <path d="M17 78c3-16 12-23 23-23s20 7 23 23" fill="#6f8b74" stroke="#283f37" stroke-width="2"/>
    <circle cx="40" cy="18" r="7" fill="#3a393d" stroke="#283f37" stroke-width="1.8"/>
    <circle cx="40" cy="39" r="14" fill="#f2cbb0" stroke="#283f37" stroke-width="2"/>
    <path d="M26 36c1-13 27-13 28 0-6-5-22-5-28 0z" fill="#3a393d"/>
    <circle cx="35" cy="40" r="1.7" fill="#283f37"/><circle cx="45" cy="40" r="1.7" fill="#283f37"/>
    <circle cx="31" cy="44" r="2.2" fill="#e59786" opacity=".55"/><circle cx="49" cy="44" r="2.2" fill="#e59786" opacity=".55"/>
    <path d="M36 46c2.5 2.2 5.5 2.2 8 0" fill="none" stroke="#8a4233" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
  elder: `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="bgE" cx="50%" cy="42%" r="58%"><stop offset="0%" stop-color="#f5ecd6"/><stop offset="100%" stop-color="#d7e4db"/></radialGradient></defs>
    <rect width="80" height="80" rx="14" fill="url(#bgE)"/>
    <path d="M16 78c3-16 13-23 24-23s21 7 24 23" fill="#54705e" stroke="#283f37" stroke-width="2"/>
    <circle cx="40" cy="39" r="14" fill="#ebc2a0" stroke="#283f37" stroke-width="2"/>
    <path d="M26 35c2-12 26-12 28 0-7-4-21-4-28 0z" fill="#5a5c5e"/>
    <path d="M33 39c1.5-1.2 3.5-1.2 5 0M42 39c1.5-1.2 3.5-1.2 5 0" fill="none" stroke="#283f37" stroke-width="2" stroke-linecap="round"/>
    <path d="M35 46c3 2.3 7 2.3 10 0" fill="none" stroke="#7d3b2b" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
};

function portraitKindFor(name) {
  if (name.includes('稻田')) return 'uncle';
  if (name.includes('婆') || name.includes('婶') || name.includes('姐') || name.includes('姨')) return 'aunt';
  return 'elder';
}

export function createInteractions(
  scene,
  camera,
  {
    sound,
    standingHeight = groundHeight,
    onDogPet,
    onBallKick,
    onBallScore,
    onRequestPeriod,
    onStartBoatCruise,
    onFeedKoi,
    onToast,
    onDialogueChange,
    getActivePet,
    onRequestTreasureHint,
    editsDoc = null,
    onNpcColliderSync = null,
  } = {},
) {
  const npcUp = new THREE.Vector3(),
    npcQ = new THREE.Quaternion(),
    npcY = new THREE.Vector3(0, 1, 0),
    npcRotY = new THREE.Quaternion();

  const gltfLoader = new GLTFLoader();
  const abetoMat = makeAbetoCelMaterial(true);
  const abetoPropMat = makeAbetoCelMaterial(false);

  // STATIC WORLD PROP GROUP — sculpted chunky Blender pack (jinlin_props_pack.glb), 100% detached from NPCs!
  const staticPropGroup = new THREE.Group();
  staticPropGroup.name = '村民场景静态交互道具';
  scene.add(staticPropGroup);

  const propsPackTemplates = new Map();
  const pendingProps = [];
  const shrineHolders = [];

  if (typeof fetch === 'function') {
    gltfLoader.load(artUrl('jinlin_props_pack.glb'), (g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) {
          o.material = abetoPropMat;
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      for (const child of g.scene.children) {
        fitPropTemplate(child);
        propsPackTemplates.set(child.name, child);
      }
      for (const { g: holderG, kind } of pendingProps) {
        const tmpl = propsPackTemplates.get(kind) || propsPackTemplates.get('bench');
        if (tmpl) holderG.add(tmpl.clone(true));
      }
      pendingProps.length = 0;
    }, undefined, () => {});
  }

  if (typeof fetch === 'function') {
    gltfLoader.load(artUrl('abeto_offering.glb'), (g) => {
      g.scene.traverse((o) => { if (o.isMesh) { o.material = abetoPropMat; o.castShadow = true; } });
      g.scene.scale.setScalar(1.8);
      for (const sh of shrineHolders) {
        const off = g.scene.clone(true);
        off.position.set(-0.42, 0.04, 0.30);
        sh.add(off);
      }
    }, undefined, () => {});
  }

  function positionWorldProp(holder, wx, wz, yaw, kind, scale, elevation) {
    const { isInFront, fwdDist, sideDist } = propPlacement(kind, scale);
    const px = wx + Math.sin(yaw) * fwdDist + Math.cos(yaw) * sideDist;
    const pz = wz + Math.cos(yaw) * fwdDist - Math.sin(yaw) * sideDist;
    pointAt(px, pz, standingHeight(px, pz) + elevation, holder.position);
    directionAt(px, pz, npcUp);
    const propYaw = isInFront ? yaw + Math.PI : yaw;
    npcQ.setFromUnitVectors(npcY, npcUp).multiply(npcRotY.setFromAxisAngle(npcY, propYaw));
    holder.quaternion.copy(npcQ);
    holder.scale.setScalar(scale);
  }

  function placeStaticWorldProp(wx, wz, yaw, kind, scale, elevation) {
    const holder = new THREE.Group();
    positionWorldProp(holder, wx, wz, yaw, kind, scale, elevation);
    const g = new THREE.Group();
    if (kind === 'shrine') shrineHolders.push(g);
    const tmpl = propsPackTemplates.get(kind) || propsPackTemplates.get('bench');
    if (tmpl) g.add(tmpl.clone(true));
    else pendingProps.push({ g, kind });

    holder.add(g);
    staticPropGroup.add(holder);
    return { holder, kind };
  }

  // Real Abeto 3D Postcard delivery template
  let postcardTemplate = null;
  const deliveryArcs = [];
  const fallbackParcelMat = new THREE.MeshStandardMaterial({
    color: '#f5ead2',
    emissive: '#e8b654',
    emissiveIntensity: 0.35,
    roughness: 0.5,
  });
  if (typeof fetch === 'function') {
    gltfLoader.load(artUrl('abeto_postcard.glb'), (g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) {
          o.material = abetoPropMat;
          o.castShadow = true;
        }
      });
      g.scene.scale.setScalar(2.4);
      postcardTemplate = g.scene;
    }, undefined, () => {});
  }

  function spawnDeliveryArc(fromPos, toPos) {
    const parcel = postcardTemplate
      ? postcardTemplate.clone(true)
      : new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.22), fallbackParcelMat);
    scene.add(parcel);
    deliveryArcs.push({
      mesh: parcel,
      from: fromPos.clone(),
      to: toPos.clone(),
      t: 0,
      dur: 0.95,
    });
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

  // Safe courtyard/wharf walking routes for existing standing NPCs
  const DEFAULT_WALK_PATROLS = {
    '徒步阿强': { mode: 'path', loop: 'pingpong', speed: 0.72, points: [{ x: -78.5, z: 101.0, wait: 1.5 }, { x: -84.0, z: 94.0, wait: 0.4 }, { x: -91.0, z: 91.5, wait: 1.8 }] },
    '谈干事':   { mode: 'path', loop: 'pingpong', speed: 0.68, points: [{ x: -24.2, z: 49.6, wait: 1.8 }, { x: -31.0, z: 51.8, wait: 0.5 }, { x: -38.0, z: 51.5, wait: 2.0 }] },
    '水车陈师傅': { mode: 'path', loop: 'pingpong', speed: 0.64, points: [{ x: -60.2, z: 16.2, wait: 2.2 }, { x: -61.8, z: 16.1, wait: 0 }, { x: -64.5, z: 19.5, wait: 0.6 }, { x: -61.5, z: 22.0, wait: 2.0 }] },
    '修筑阿强': { mode: 'path', loop: 'pingpong', speed: 0.70, points: [{ x: -60.5, z: -17.5, wait: 1.8 }, { x: -56.0, z: -14.5, wait: 0.5 }, { x: -51.5, z: -10.5, wait: 1.8 }] },
    '修船阿海': { mode: 'path', loop: 'pingpong', speed: 0.62, points: [{ x: -5.2, z: -52.4, wait: 2.2 }, { x: -4.6, z: -54.5, wait: 0 }, { x: -7.5, z: -55.8, wait: 0.6 }, { x: -12.0, z: -57.2, wait: 2.2 }] },
  };

  // 5 Dedicated road-patrolling Lingnan villagers built from native Abeto Messenger rigs & walk clips
  const PATROL_VILLAGERS = [
    {
      editId: 'npc:tallman',
      x: -34, z: 32, yaw: 2.4, scale: 0.90, elevOff: 0,
      file: 'abeto_npc_tallman.glb', targetH: 1.72, female: false,
      name: '高个文先生', role: '村巷散步教书先生',
      patrol: { mode: 'path', loop: 'pingpong', speed: 0.84, points: [{ x: -34, z: 32, wait: 2.2 }, { x: -31, z: 26, wait: 0 }, { x: -23, z: 26, wait: 0 }, { x: -12, z: 22, wait: 0.5 }, { x: 2, z: 19, wait: 1.2 }, { x: 15.6, z: 23.1, wait: 2.5 }] },
      lines: ['我每天早晚都沿着石板路从展馆走到丽先谈公祠，整条巷子都很清爽惬意！', '路上还能看到榕树荫下品茶的乡亲和嬉戏的小动物。'],
    },
    {
      editId: 'npc:tea_girl',
      x: -50, z: 76, yaw: 1.5, scale: 0.94, elevOff: 0,
      file: 'abeto_villager_tea_girl.glb', targetH: 1.56, female: true,
      name: '采茶阿妹', role: '南桥花径采茶姑娘',
      patrol: { mode: 'path', loop: 'pingpong', speed: 0.76, points: [{ x: -74, z: 82, wait: 2.0 }, { x: -50, z: 76, wait: 0.5 }, { x: -18, z: 74, wait: 0 }, { x: 10.7, z: 74, wait: 0.8 }, { x: 21.2, z: 73.32, wait: 0.8 }, { x: 47, z: 70, wait: 2.2 }] },
      lines: ['我刚从山坡摘完德庆春茶回来，走过南村石桥风吹得好凉快！', '半月塘边开满荷花，水清澈得能看见锦鲤游过哦。'],
    },
    {
      editId: 'npc:youth',
      x: -43, z: 66, yaw: 3.1, scale: 0.95, elevOff: 0,
      file: 'abeto_villager_youth.glb', targetH: 1.58, female: false,
      name: '阿豪仔', role: '西巷奔跑报信小哥',
      patrol: { mode: 'path', loop: 'pingpong', speed: 0.82, points: [{ x: -43, z: 66, wait: 1.6 }, { x: -43, z: 55, wait: 0 }, { x: -45.5, z: 51, wait: 0.5 }, { x: -47.5, z: 47, wait: 0 }, { x: -47.5, z: 31, wait: 0 }, { x: -48, z: 18, wait: 1.8 }] },
      lines: ['我在西村石板巷帮街坊送鲜花和茶果，这条青砖巷走起来很有岭南韵味！', '前方篮球场还有人在踢球，一会儿过去凑凑热闹吧！'],
    },
    {
      editId: 'npc:farmer',
      x: 33, z: 54, yaw: 3.1, scale: 0.95, elevOff: 0,
      file: 'abeto_villager_farmer.glb', targetH: 1.58, female: false,
      name: '东村耕伯', role: '东圳田头巡水老农',
      patrol: { mode: 'path', loop: 'pingpong', speed: 0.72, points: [{ x: 33, z: 54, wait: 2.2 }, { x: 32, z: 43, wait: 0 }, { x: 30, z: 31, wait: 0.6 }, { x: 31, z: 22, wait: 0 }, { x: 31.6, z: 6, wait: 2.4 }] },
      lines: ['古圳的溪水天天流过东村门口，菜园绿油油的，稻谷晒得金黄！', '走进这边特别幽静，连蝴蝶都围着菜花飞。'],
    },
    {
      editId: 'npc:grandpa',
      x: 19.9, z: -30, yaw: 1.5, scale: 0.94, elevOff: 0,
      file: 'abeto_villager_grandpa.glb', targetH: 1.56, female: false,
      name: '长寿谈伯', role: '北桥散步长寿老伯',
      patrol: { mode: 'path', loop: 'pingpong', speed: 0.62, points: [{ x: 19.9, z: -30, wait: 2.8 }, { x: 28.1, z: -30, wait: 0.8 }, { x: 37, z: -31, wait: 0 }, { x: 50, z: -33, wait: 2.8 }] },
      lines: ['我每天都在北边古圳石桥走两圈，金林人杰地灵，长寿老人可多啦！', '望着北边稻田随风摆动，整个人都精神爽利！'],
    },
  ];

  // Unified 60fps instanced cartoon sky flocks (same smooth wingbeat cadence as lakeside egrets)
  const skyFlocks = createSkyFlocks(scene);

  // ---- Procedural bone-aware NPC gestures (talk nod + greeting wave) layered on top of each idle clip ----
  const _gV = new THREE.Vector3(), _gQ = new THREE.Quaternion(), _gQ2 = new THREE.Quaternion();
  function setupNpcGesture(model, spec) {
    model.updateMatrixWorld(true);
    const bones = [];
    model.traverse((o) => { if (o.isBone) bones.push(o); });
    if (bones.length < 6) return null;
    const pos = new Map();
    for (const b of bones) pos.set(b, model.worldToLocal(b.getWorldPosition(new THREE.Vector3())));
    let minY = Infinity, maxY = -Infinity;
    for (const p of pos.values()) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const h = Math.max(1e-4, maxY - minY);
    const isBone = (o) => o && o.isBone;
    // Chest = HIGHEST upper-body bone (y > 65% height) with lateral left/right shoulder/clavicle children
    const firstChild = (o) => o.children.find(isBone) || null;
    const lateralX = (k, bx) => {
      const kx = pos.get(k).x - bx;
      const kc = firstChild(k);
      const kcx = kc ? pos.get(kc).x - bx : kx;
      return Math.abs(kcx) > Math.abs(kx) ? kcx : kx;
    };
    let chest = null;
    for (const b of bones) {
      const by = pos.get(b).y;
      if (by <= minY + 0.65 * h) continue;
      const bx = pos.get(b).x;
      const kids = b.children.filter(isBone);
      const L = kids.find((k) => lateralX(k, bx) > 0.025 * h);
      const R = kids.find((k) => lateralX(k, bx) < -0.025 * h);
      if (L && R && (!chest || by > pos.get(chest.b).y)) {
        chest = { b, L, R };
      }
    }
    if (!chest) return null;
    const cx = pos.get(chest.b).x;
    const neck = chest.b.children.filter(isBone).find((k) => k !== chest.L && k !== chest.R && Math.abs(pos.get(k).x - cx) < 0.03 * h && pos.get(k).y >= pos.get(chest.b).y);
    const headKid = neck?.children.filter(isBone).find((k) => Math.abs(pos.get(k).x - cx) < 0.03 * h);
    const head = headKid || neck || null;
    const upperCand = firstChild(chest.L);
    const foreCand = upperCand ? firstChild(upperCand) : null;
    // Guard: arm bones must live in the upper body (never accidentally bind a leg!)
    const upper = upperCand && pos.get(upperCand).y > minY + 0.58 * h ? upperCand : null;
    const fore = upper && foreCand && pos.get(foreCand).y > minY + 0.35 * h ? foreCand : null;
    const up = new THREE.Vector3(0, 1, 0);
    const lRef = upper || chest.L;
    const rRef = firstChild(chest.R) || chest.R;
    const lateral = pos.get(lRef).clone().sub(pos.get(rRef)).setY(0).normalize();
    const fwd = new THREE.Vector3().crossVectors(lateral, up).normalize();
    // Convert a model-space axis into a bone's parent-local space (rest frame)
    const modelQ = model.getWorldQuaternion(new THREE.Quaternion());
    const toParent = (bone, axisModel) => {
      const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      return axisModel.clone().applyQuaternion(modelQ).applyQuaternion(pq).normalize();
    };
    // Detect hip/pelvis bone below chest with 2 lateral descending leg children (for procedural patrol walk stride)
    let pelvis = null;
    for (const b of bones) {
      if (b === chest.b) continue;
      const by = pos.get(b).y;
      if (by > minY + 0.65 * h) continue;
      const bx = pos.get(b).x;
      const kids = b.children.filter(isBone);
      const L = kids.find((k) => pos.get(k).x > bx + 0.012 * h && firstChild(k) && pos.get(firstChild(k)).y < pos.get(k).y - 0.06 * h);
      const R = kids.find((k) => pos.get(k).x < bx - 0.012 * h && firstChild(k) && pos.get(firstChild(k)).y < pos.get(k).y - 0.06 * h);
      if (L && R && (!pelvis || by < pos.get(pelvis.b).y)) { pelvis = { b, L, R }; }
    }
    const legL = pelvis?.L || null;
    const legR = pelvis?.R || null;
    const kneeL = legL?.children.filter(isBone)[0] || null;
    const kneeR = legR?.children.filter(isBone)[0] || null;
    const upperR = chest.R.children.filter(isBone)[0] || null;
    const g = { head, upper, fore, upperR, legL, legR, kneeL, kneeR, w: 0, wave: 0, walkBlend: 0, rest: new Map() };
    if (head) g.nodAxis = toParent(head, lateral), g.tiltAxis = toParent(head, fwd);
    if (upper && fore) {
      const armDir = pos.get(fore).clone().sub(pos.get(upper)).normalize();
      const liftAxis = new THREE.Vector3().crossVectors(armDir, up).normalize();
      if (liftAxis.lengthSq() > 1e-4) {
        g.liftAxis = toParent(upper, liftAxis);
        g.foreAxis = toParent(fore, liftAxis);
        g.swingAxis = toParent(fore, fwd);
        g.walkArmAxisL = toParent(upper, lateral);
      }
    }
    if (upperR) g.walkArmAxisR = toParent(upperR, lateral);
    if (legL && legR) {
      g.legAxisL = toParent(legL, lateral);
      g.legAxisR = toParent(legR, lateral);
      if (kneeL) g.kneeAxisL = toParent(kneeL, lateral);
      if (kneeR) g.kneeAxisR = toParent(kneeR, lateral);
    }
    // Seated / meditating / reclining / animal NPCs only nod — no arm waving that would clip props
    g.armsOk = Boolean(g.liftAxis) && !spec.lockYaw;
    g.legsOk = Boolean(g.legAxisL && g.legAxisR) && !spec.lockYaw;
    for (const b of [head, upper, fore, upperR, legL, legR, kneeL, kneeR]) if (b) g.rest.set(b, b.quaternion.clone());
    return g;
  }
  function resetNpcGesture(g) {
    if (!g) return;
    for (const [b, q] of g.rest) b.quaternion.copy(q);
  }
  function applyNpcGesture(g, dt, time, talking, greeting, hasTalkClip, phase, walking = false, hasNativeWalk = false) {
    if (!g) return;
    // AnimationMixer can skip unchanged channels. Store the animated
    // rotations before layering gestures, so a static knee stays bent.
    for (const [bone, q] of g.rest) q.copy(bone.quaternion);
    g.w += ((talking || greeting ? 1 : 0) - g.w) * Math.min(1, dt * 5);
    g.wave += ((greeting ? 1 : 0) - g.wave) * Math.min(1, dt * 6);
    g.walkBlend += (((walking && !hasNativeWalk) ? 1 : 0) - g.walkBlend) * Math.min(1, dt * 7);
    if (g.walkBlend > 0.01 && g.legsOk) {
      const wb = g.walkBlend;
      const wp = time * 6.4 + phase;
      const stride = Math.sin(wp) * 0.48 * wb;
      g.legL.quaternion.premultiply(_gQ.setFromAxisAngle(g.legAxisL, stride));
      g.legR.quaternion.premultiply(_gQ.setFromAxisAngle(g.legAxisR, -stride));
      if (g.kneeL && g.kneeAxisL) g.kneeL.quaternion.premultiply(_gQ.setFromAxisAngle(g.kneeAxisL, Math.max(0, -Math.sin(wp)) * 0.42 * wb));
      if (g.kneeR && g.kneeAxisR) g.kneeR.quaternion.premultiply(_gQ.setFromAxisAngle(g.kneeAxisR, Math.max(0, Math.sin(wp)) * 0.42 * wb));
      if (g.armsOk && g.walkArmAxisL && g.wave < 0.2) {
        g.upper.quaternion.premultiply(_gQ.setFromAxisAngle(g.walkArmAxisL, -stride * 0.65));
      }
      if (g.upperR && g.walkArmAxisR) {
        g.upperR.quaternion.premultiply(_gQ.setFromAxisAngle(g.walkArmAxisR, stride * 0.65));
      }
    }
    if (g.w < 0.01) return;
    const w = g.w;
    if (g.head && g.nodAxis) {
      const nod = Math.sin(time * 5.6 + phase) * 0.11 * w + 0.05 * w;
      g.head.quaternion.premultiply(_gQ.setFromAxisAngle(g.nodAxis, nod));
      g.head.quaternion.premultiply(_gQ2.setFromAxisAngle(g.tiltAxis, Math.sin(time * 2.3 + phase) * 0.09 * w));
    }
    if (g.armsOk) {
      const wave = g.wave;
      const talkArm = hasTalkClip ? 0 : (1 - wave) * w;
      const lift = wave * 1.28 + talkArm * (0.42 + Math.sin(time * 3.1 + phase) * 0.14);
      g.upper.quaternion.premultiply(_gQ.setFromAxisAngle(g.liftAxis, lift));
      const bend = wave * 0.48 + talkArm * (0.46 + Math.sin(time * 4.2 + phase) * 0.18);
      g.fore.quaternion.premultiply(_gQ.setFromAxisAngle(g.foreAxis, bend));
      if (wave > 0.01) g.fore.quaternion.premultiply(_gQ2.setFromAxisAngle(g.swingAxis, Math.sin(time * 9.5) * 0.34 * wave));
    }
  }

  const npcBlobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const npcBlobMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec2 vUv; void main(){float r=length((vUv-.5)*2.);float a=0.34*(1.-smoothstep(0.12,1.,r));if(a<0.004)discard;gl_FragColor=vec4(0.08,0.11,0.14,a);}',
  });
  const npcLanternGeo = new THREE.SphereGeometry(0.10, 10, 8);
  const npcLanternMat = new THREE.MeshStandardMaterial({ color: '#e64935', emissive: '#ff8a30', emissiveIntensity: 1.15, roughness: 0.42 });
  const npcLanternGlowGeo = new THREE.SphereGeometry(0.17, 8, 6);
  const npcLanternGlowMat = new THREE.MeshBasicMaterial({ color: '#ffbd59', transparent: true, opacity: 0.34, depthWrite: false });

  let editMode = false;
  let patrolPreview = false;
  const ovMap = editsDoc?.overrides || {};
  function spawnNpcEntry(rawSpec, editId, idx, isAdded = false) {
    const ov = isAdded ? {} : (ovMap[editId] || {});
    const spec = { ...rawSpec, ...ov };
    const x = spec.x;
    const z = spec.z;
    const baseYaw = spec.yaw ?? (((idx * 1.37) % (Math.PI * 2)) - Math.PI);
    // The GLB's import scale is intrinsic to the asset. Only the editor
    // multiplier is shared by the character root and its static furniture.
    const totalScale = isAdded ? (rawSpec.modelScale ?? 1) : (ov.scale ?? 1);
    const elevOff = spec.elevOff ?? 0;
    const groundLocked = spec.groundLocked !== false;
    const deleted = Boolean(ov.deleted || rawSpec.deleted);
    const propInfo = spec.prop ? placeStaticWorldProp(x, z, baseYaw, spec.prop, totalScale, groundLocked ? 0 : elevOff) : null;
    if (propInfo?.holder) {
      propInfo.holder.userData.editId = editId;
      propInfo.holder.visible = !deleted;
    }

    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    const targetH = rawSpec.targetH || 1.65;
    const ground = standingHeight(x, z);
    pointAt(x, z, ground + elevOff + targetH * 0.55, hit.position);
    hit.userData.villagerIndex = idx;
    hit.userData.editId = editId;
    hit.visible = !deleted;
    scene.add(hit);

    const root = new THREE.Group();
    root.name = `村民_${spec.name || '街坊'}`;
    root.userData.editId = editId;
    root.visible = !deleted;
    const body = new THREE.Group();
    root.add(body);

    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({
        color: '#f7d372',
        emissive: '#e5a432',
        emissiveIntensity: 0.45,
        roughness: 0.35,
      }),
    );
    beacon.position.y = targetH + 0.34;
    root.add(beacon);

    const anchorKey = spec.file && spec.prop ? `${spec.file}|${spec.prop}` : null;
    const seatAnchor = anchorKey ? SEAT_ANCHORS[anchorKey] || null : null;
    // Soft radial contact shadow under standing/walking NPCs so they stay grounded even inside building shadows
    if (!seatAnchor && !/owl/i.test(spec.file || '')) {
      const blob = new THREE.Mesh(npcBlobGeo, npcBlobMat);
      blob.position.y = 0.025;
      blob.scale.set(0.84, 1, 0.84);
      blob.renderOrder = 2;
      root.add(blob);
    }
    // Warm hand-carried red lantern for patrolling villagers during dusk/night!
    let handLantern = null;
    if (!spec.lockYaw && !/fox|owl/i.test(spec.file || '')) {
      handLantern = new THREE.Group();
      const lBody = new THREE.Mesh(npcLanternGeo, npcLanternMat);
      const lGlow = new THREE.Mesh(npcLanternGlowGeo, npcLanternGlowMat);
      handLantern.add(lBody, lGlow);
      handLantern.position.set(0.30, targetH * 0.62, 0.24);
      handLantern.visible = false;
      body.add(handLantern);
    }
    // Bind accessories to their actual joints. The scout and the three
    // maintenance workers already have hats in their original skinned meshes.
    let accessory = null;
    let accessoryBone = null;
    if (rawSpec.acc === 'bamboo_hat') {
      const hatG = new THREE.Group();
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.29, 0.13, 14),
        new THREE.MeshStandardMaterial({ color: '#cfa05b', roughness: 0.88 }),
      );
      cone.castShadow = true;
      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.11, 0.04, 10),
        new THREE.MeshStandardMaterial({ color: '#b58442', roughness: 0.88 }),
      );
      crown.position.y = 0.055;
      const cord = new THREE.Mesh(
        new THREE.TorusGeometry(0.11, 0.011, 6, 14),
        new THREE.MeshStandardMaterial({ color: '#c94d3b', roughness: 0.82 }),
      );
      cord.rotation.x = Math.PI * 0.5;
      cord.position.y = -0.025;
      hatG.add(cone, crown, cord);
      const painter = rawSpec.file === 'abeto_npc_alien.glb';
      hatG.position.set(0, painter ? 0.355 : 0.26, painter ? 0.035 : -0.015);
      hatG.rotation.x = -0.08;
      accessory = hatG;
      accessoryBone = painter ? 'bone_6' : 'bone_5';
    } else if (rawSpec.acc === 'palm_fan') {
      const fanG = new THREE.Group();
      const blade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.012, 12),
        new THREE.MeshStandardMaterial({ color: '#d7b670', roughness: 0.86 }),
      );
      blade.scale.set(1.0, 1.0, 1.25);
      blade.rotation.x = Math.PI * 0.5;
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.016, 0.16, 6),
        new THREE.MeshStandardMaterial({ color: '#8a6238', roughness: 0.88 }),
      );
      handle.position.y = -0.18;
      fanG.add(blade, handle);
      if (rawSpec.file === 'abeto_npc_oldwoman.glb') {
        accessoryBone = 'bone_13';
        fanG.position.set(0.132, 0.029, 0.053);
        fanG.rotation.set(-1.714, 0.286, -2.250);
        fanG.scale.setScalar(0.91);
      } else {
        // Keep the village map in his other hand.
        accessoryBone = 'bone_11';
        fanG.position.set(0.122, 0.247, 0.042);
        fanG.rotation.set(-0.902, -0.823, -1.265);
        fanG.scale.setScalar(1.17);
      }
      accessory = fanG;
    } else if (rawSpec.acc === 'tea_towel') {
      const towel = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.30, 0.03),
        new THREE.MeshStandardMaterial({ color: '#f2e8d2', roughness: 0.92 }),
      );
      towel.position.set(0.16, targetH * 0.72, 0.09);
      towel.rotation.set(0.12, 0.1, -0.15);
      body.add(towel);
    }
    const baseSpecPatrol = rawSpec.patrol ?? DEFAULT_WALK_PATROLS[rawSpec.name] ?? null;
    const basePos = pointAt(x, z, ground + (groundLocked ? 0 : elevOff), new THREE.Vector3());
    root.position.copy(basePos);
    directionAt(x, z, npcUp);
    npcQ.setFromUnitVectors(npcY, npcUp).multiply(npcRotY.setFromAxisAngle(npcY, baseYaw));
    root.quaternion.copy(npcQ);
    root.scale.setScalar(totalScale);
    scene.add(root);

    const npcState = {
      root,
      body,
      beacon,
      handLantern,
      isFemale: Boolean(spec.female),
      lockYaw: Boolean(spec.lockYaw),
      seatAnchor,
      mixer: null,
      actions: {},
      activeClip: null,
      hasWalkClip: false,
      canPathPatrol: !spec.lockYaw && !/fox|owl/i.test(spec.file || ''),
      beaconBaseY: targetH + 0.34,
      targetH,
    };

    const rec = {
      index: idx,
      editId,
      isAdded,
      assetFile: rawSpec.file,
      voiceProfile: rawSpec.voiceProfile || (rawSpec.female ? 'girl' : 'uncle'),
      baseSpec: { ...rawSpec, x: rawSpec.x, z: rawSpec.z, yaw: rawSpec.yaw ?? baseYaw, scale: 1, elevOff: rawSpec.elevOff || 0, patrol: normalizePatrolSpec(baseSpecPatrol, baseYaw) },
      homeX: x,
      homeZ: z,
      x,
      z,
      yaw: baseYaw,
      scale: totalScale,
      elevOff,
      groundLocked,
      deleted,
      patrol: normalizePatrolSpec(ov.patrol ?? baseSpecPatrol, baseYaw),
      patrolCursor: { segIdx: 0, dist: 0, dir: 1, waitTimer: 0 },
      isWalking: false,
      name: spec.name || '新街坊',
      role: spec.role || '金林水乡街坊',
      lines: Array.isArray(spec.lines) ? spec.lines : [],
      lineIdx: -1,
      hit,
      propInfo,
      npc: npcState,
      baseYaw,
      curYaw: baseYaw,
      talkTimer: 0,
      headPos: pointAt(x, z, ground + elevOff + targetH + 0.48, new THREE.Vector3()),
      lastAuto: -99,
    };

    applySeatLock(rec);

    if (typeof fetch === 'function') {
      gltfLoader.load(artUrl(spec.file), (g) => {
        const model = g.scene;
        const junk = [];
        model.traverse((o) => {
          if (/icosphere/i.test(o.name)) {
            junk.push(o);
            return;
          }
          if (o.isMesh) {
            o.material = abetoMat;
            o.castShadow = true;
            o.receiveShadow = true;
            o.frustumCulled = false;
            o.userData.editId = editId;
          }
        });
        for (const o of junk) o.removeFromParent();
        model.scale.setScalar(rawSpec.scale || 0.92);
        model.position.y = rec.groundLocked ? rec.elevOff : 0;
        model.updateMatrixWorld(true);
        body.add(model);
        npcState.model = model;
        applySeatLock(rec);
        npcState.gesture = setupNpcGesture(model, spec);
        if (accessory) model.getObjectByName(accessoryBone)?.add(accessory);
        if (g.animations?.length) {
          const mixer = new THREE.AnimationMixer(model);
          npcState.mixer = mixer;
          for (const clip of g.animations) {
            npcState.actions[clip.name] = mixer.clipAction(clip);
            if (/^walk$/i.test(clip.name) || (!npcState.hasWalkClip && /walk|run/i.test(clip.name))) {
              npcState.hasWalkClip = clip.name;
            }
          }
          const idleAct = npcState.actions.idle || npcState.actions[g.animations[0].name];
          if (idleAct) {
            idleAct.time = (idx * 0.7) % Math.max(0.1, idleAct.getClip().duration);
            idleAct.play();
            mixer.update(0);
            if (npcState.gesture) {
              for (const [bone, q] of npcState.gesture.rest) q.copy(bone.quaternion);
            }
            npcState.activeClip = idleAct.getClip().name;
          }
        }
      }, undefined, () => {});
    }

    return rec;
  }

  const villagerData = [
    ...ALL_NPC_SPECS.map((spec, i) => spawnNpcEntry(spec, npcIdForSpec(spec, i), i, false)),
    ...PATROL_VILLAGERS.map((spec, i) => spawnNpcEntry(spec, spec.editId, ALL_NPC_SPECS.length + i, false)),
  ];
  for (const a of editsDoc?.added || []) {
    if (a.category === 'npc') {
      const idx = villagerData.length;
      villagerData.push(
        spawnNpcEntry(
          {
            x: a.x,
            z: a.z,
            yaw: a.yaw || 0,
            scale: 0.92,
            modelScale: a.scale ?? 1,
            elevOff: a.elevOff || 0,
            file: a.assetKey || a.asset || 'abeto_npc_chef.glb',
            targetH: 1.65,
            female: Boolean(a.female),
            name: a.name || a.label || '新街坊',
            role: a.role || '新增村民',
            lines: a.lines || ['你好呀，欢迎来金林水乡逛逛！'],
            patrol: a.patrol,
          },
          a.id,
          idx,
          true,
        ),
      );
    }
  }

  // 2. Interactive physics basketball on the basketball court (-24, 16.2)
  const courtBounds = { cx: -24, cz: 16.2, rx: 7.4, rz: 5.2 };
  const ballRadius = 0.16;
  const ballTex = createBasketballTexture();
  const ballMat = new THREE.MeshStandardMaterial({
    map: ballTex,
    color: ballTex ? '#ffffff' : '#d9642c',
    roughness: 0.62,
    metalness: 0.04,
  });
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(ballRadius, 18, 14), ballMat);
  ballMesh.castShadow = true;
  ballMesh.receiveShadow = true;
  ballMesh.name = '村场物理篮球';
  ballMesh.userData.isBasketball = true;
  scene.add(ballMesh);

  const ball = {
    x: -23.6,
    z: 16.0,
    y: ballRadius,
    vx: 0,
    vz: 0,
    vy: 0,
    lastBounceSound: 0,
    kickCooldown: 0,
    scoreCooldown: 0,
    score: 0,
    challengeTimer: 0,
    challengeScore: 0,
    bestChallenge: 0,
  };
  const HOOPS = [
    { x: -17.3, z: 16.2, side: '东篮筐' },
    { x: -30.7, z: 16.2, side: '西篮筐' },
  ];
  function resetBasketball() {
    ball.x = -24.0;
    ball.z = 16.2;
    ball.y = 0.85;
    ball.vx = 0;
    ball.vz = 0;
    ball.vy = 1.2;
    ball.scoreCooldown = 0.6;
  }
  function startBallChallenge() {
    resetBasketball();
    ball.challengeTimer = 30.0;
    ball.challengeScore = 0;
    sound?.chime?.('discover');
    onToast?.('🏀 30 秒街头投篮挑战开始！把球顶向东/西篮筐得分！', 3000);
  }

  // 2c. Celebratory 3D Sky Fireworks System (launches multi-color sparks over Half-Moon Pond / Court!)
  const fwMax = 96;
  const fwGeo = new THREE.IcosahedronGeometry(0.14, 0);
  const fwMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95 });
  const fwMesh = new THREE.InstancedMesh(fwGeo, fwMat, fwMax);
  fwMesh.name = '金林庆典烟花';
  fwMesh.frustumCulled = false;
  fwMesh.count = 0;
  scene.add(fwMesh);
  const fwParticles = [];
  const fwDummy = new THREE.Object3D();
  const fwCol = new THREE.Color();
  const FW_PALETTE = ['#ff7a59', '#ffd166', '#64dfdf', '#ff99c8', '#fff3b0'];
  function launchFireworks(cx = 5, cz = 42, waves = 2) {
    sound?.playGameplaySfx?.('firework_launch');
    for (let w = 0; w < waves; w++) {
      setTimeout(() => sound?.playGameplaySfx?.('firework_burst'), 460 + w * 440);
      const bx = cx + (Math.random() - 0.5) * 14;
      const bz = cz + (Math.random() - 0.5) * 12;
      const bh = groundHeight(bx, bz) + 12.5 + Math.random() * 5.5;
      const basePos = pointAt(bx, bz, bh, new THREE.Vector3());
      const hex = FW_PALETTE[(w + Math.floor(Math.random() * FW_PALETTE.length)) % FW_PALETTE.length];
      for (let i = 0; i < 28; i++) {
        if (fwParticles.length >= fwMax) fwParticles.shift();
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const spd = 2.8 + Math.random() * 4.4;
        fwParticles.push({
          pos: basePos.clone(),
          vel: new THREE.Vector3(Math.sin(phi) * Math.cos(theta) * spd, Math.cos(phi) * spd + 1.8, Math.sin(phi) * Math.sin(theta) * spd),
          age: -w * 0.45,
          life: 1.55 + Math.random() * 0.65,
          color: hex,
        });
      }
    }
  }
  function updateFireworks(dt) {
    let n = 0;
    for (let i = fwParticles.length - 1; i >= 0; i--) {
      const p = fwParticles[i];
      p.age += dt;
      if (p.age < 0) continue;
      if (p.age >= p.life) {
        fwParticles.splice(i, 1);
        continue;
      }
      p.vel.multiplyScalar(Math.exp(-dt * 1.4));
      p.pos.addScaledVector(p.vel, dt);
      const u = p.age / p.life;
      const s = Math.max(0.01, (1 - u) * 1.25);
      fwDummy.position.copy(p.pos);
      fwDummy.scale.setScalar(s);
      fwDummy.updateMatrix();
      fwMesh.setMatrixAt(n, fwDummy.matrix);
      fwMesh.setColorAt(n, fwCol.set(p.color));
      n++;
    }
    fwMesh.count = n;
    if (n > 0) {
      fwMesh.instanceMatrix.needsUpdate = true;
      if (fwMesh.instanceColor) fwMesh.instanceColor.needsUpdate = true;
    }
  }
  const ballSpinAxis = new THREE.Vector3(),
    ballUp = new THREE.Vector3(),
    ballMove = new THREE.Vector3(),
    ballQuat = new THREE.Quaternion(),
    deltaQ = new THREE.Quaternion();

  function kickBall(dx, dz, power = 4.6, lift = 2.4) {
    const pet = getActivePet?.();
    const mult = pet === 'husky' ? 1.38 : pet === 'cat' ? 0.92 : 1.0;
    const len = Math.hypot(dx, dz) || 1;
    ball.vx = (dx / len) * power * mult;
    ball.vz = (dz / len) * power * mult;
    ball.vy = Math.max(ball.vy, lift * (pet === 'husky' ? 1.22 : 1.0));
    ball.kickCooldown = 0.24;
    sound?.step?.('stone', ballMesh.position, 'step', 0.85, false);
    onBallKick?.();
  }

  function updateBall(dt, time, walkState) {
    ball.kickCooldown = Math.max(0, ball.kickCooldown - dt);
    if (walkState?.walk && ball.kickCooldown <= 0) {
      const ddx = ball.x - (walkState.x ?? 9999),
        ddz = ball.z - (walkState.z ?? 9999);
      const distShiba = Math.hypot(ddx, ddz);
      const isBoop = walkState.petAction === 'BoopJump' || walkState.petAction === 'HappySpin';
      if (distShiba < (isBoop ? 1.35 : 0.78)) {
        kickBall(ddx, ddz, isBoop ? 5.6 : 4.4, isBoop ? 2.9 : 2.2);
        if (!isBoop) walkState.triggerPetAction?.('boop_jump', { particles: 'spark' });
        const isCat = getActivePet?.() === 'cat';
        showDogBubble(isCat ? '喵呜！拨到波波啦！🏀' : '汪！顶到波波啦！🏀');
        for (const v of villagerData) {
          if (Math.hypot(ball.x - v.x, ball.z - v.z) < 8.5) v.talkTimer = 2.6;
        }
      }
    }
    // Gravity & ground bounce
    ball.vy -= 11.5 * dt;
    ball.y += ball.vy * dt;
    if (ball.y < ballRadius) {
      ball.y = ballRadius;
      if (Math.abs(ball.vy) > 0.75) {
        ball.vy = -ball.vy * 0.62;
        if (time - ball.lastBounceSound > 0.14) {
          sound?.step?.('stone', ballMesh.position, 'step', Math.min(0.9, Math.abs(ball.vy) * 0.25), false);
          ball.lastBounceSound = time;
        }
      } else {
        ball.vy = 0;
      }
    }
    // Horizontal motion + friction
    const drag = Math.exp(-dt * (ball.y <= ballRadius + 0.02 ? 1.55 : 0.25));
    ball.vx *= drag;
    ball.vz *= drag;
    const prevX = ball.x,
      prevZ = ball.z;
    ball.x += ball.vx * dt;
    ball.z += ball.vz * dt;
    if (ball.scoreCooldown > 0) ball.scoreCooldown -= dt;
    const hudPill = globalThis.document?.getElementById('challenge-pill');
    if (ball.challengeTimer > 0) {
      ball.challengeTimer = Math.max(0, ball.challengeTimer - dt);
      if (hudPill) {
        hudPill.hidden = false;
        hudPill.textContent = `🏀 投篮挑战 ${Math.ceil(ball.challengeTimer)}s · 得分 ${ball.challengeScore}`;
      }
      if (ball.challengeTimer === 0) {
        if (hudPill) hudPill.hidden = true;
        ball.bestChallenge = Math.max(ball.bestChallenge, ball.challengeScore);
        if (ball.challengeScore >= 2) {
          launchFireworks(-24, 16, 3);
          onToast?.(`🏆 投篮挑战结束！命中 ${ball.challengeScore} 球（最高纪录 ${ball.bestChallenge} 球）！水乡烟花为你绽放！`, 4200);
        } else {
          onToast?.(`🏀 投篮挑战结束！本轮命中 ${ball.challengeScore} 球，下次换哈士奇试试吧！`, 3200);
        }
      }
    } else if (hudPill && !hudPill.hidden) {
      hudPill.hidden = true;
    }
    // Basketball hoop scoring check (East & West hoops)
    if (ball.scoreCooldown <= 0 && (Math.hypot(ball.vx, ball.vz) > 1.2 || ball.y > 0.65)) {
      for (const hoop of HOOPS) {
        const hd = Math.hypot(ball.x - hoop.x, ball.z - hoop.z);
        if (hd < 1.35 && ball.y > 0.45) {
          ball.score += 1;
          if (ball.challengeTimer > 0) ball.challengeScore += 1;
          ball.scoreCooldown = 2.4;
          sound?.playGameplaySfx?.('ball_score');
          launchFireworks(hoop.x, hoop.z, 1);
          const akai = villagerData.find((v) => v.name === '球场阿凯');
          if (akai) akai.talkTimer = 3.6;
          onBallScore?.(ball.score, hoop.side);
          break;
        }
      }
    }
    // Softly keep inside basketball court perimeter
    if (ball.x < courtBounds.cx - courtBounds.rx) {
      ball.x = courtBounds.cx - courtBounds.rx;
      ball.vx = Math.abs(ball.vx) * 0.72;
    } else if (ball.x > courtBounds.cx + courtBounds.rx) {
      ball.x = courtBounds.cx + courtBounds.rx;
      ball.vx = -Math.abs(ball.vx) * 0.72;
    }
    if (ball.z < courtBounds.cz - courtBounds.rz) {
      ball.z = courtBounds.cz - courtBounds.rz;
      ball.vz = Math.abs(ball.vz) * 0.72;
    } else if (ball.z > courtBounds.cz + courtBounds.rz) {
      ball.z = courtBounds.cz + courtBounds.rz;
      ball.vz = -Math.abs(ball.vz) * 0.72;
    }
    const gh = standingHeight(ball.x, ball.z);
    // An airborne ball keeps its radial trajectory over the grain mounds.
    // Its stored height is relative to the floor at the previous position.
    if (ball.y > ballRadius)
      ball.y = Math.max(ballRadius, ball.y + standingHeight(prevX, prevZ) - gh);
    pointAt(ball.x, ball.z, gh + ball.y, ballMesh.position);
    // Feed basketball position into trail slot 7 so rolling through grass bends blades!
    const ballSpeed = Math.hypot(ball.vx, ball.vz);
    trailUniform.value[7].set(
      ballMesh.position.x,
      ballMesh.position.y,
      ballMesh.position.z,
      ball.y < ballRadius + 0.22 ? (ballSpeed > 0.2 ? 0.95 : 0.55) : 0,
    );
    const stepDist = Math.hypot(ball.x - prevX, ball.z - prevZ);
    if (stepDist > 0.0005) {
      directionAt(ball.x, ball.z, ballUp);
      ballMove.set(ball.x - prevX, 0, ball.z - prevZ).normalize();
      ballSpinAxis.crossVectors(ballUp, ballMove).normalize();
      if (ballSpinAxis.lengthSq() > 0.001) {
        deltaQ.setFromAxisAngle(ballSpinAxis, stepDist / ballRadius);
        ballQuat.premultiply(deltaQ);
        ballMesh.quaternion.copy(ballQuat);
      }
    }
  }

  // 3. Floating DOM bubbles + JRPG Rice-Paper Portrait Branching Dialogue Box
  const bubbleEl = globalThis.document?.getElementById('villager-bubble');
  const dogBubbleEl = globalThis.document?.getElementById('dog-bubble');
  const dlgBox = globalThis.document?.getElementById('dialogue-box');
  const dlgPortrait = globalThis.document?.getElementById('dlg-portrait');
  const dlgName = globalThis.document?.getElementById('dlg-name');
  const dlgRole = globalThis.document?.getElementById('dlg-role');
  const dlgText = globalThis.document?.getElementById('dlg-text');
  const dlgChoices = globalThis.document?.getElementById('dlg-choices');
  const dlgClose = globalThis.document?.getElementById('dlg-close');

  let activeVillager = null,
    dialogueVillager = null,
    bubbleTimer = 0,
    dogBubbleTimer = 0,
    typeTimer = 0,
    fullLine = '';
  const proj = new THREE.Vector3();

  function showSubtitle(v, text) {
    fullLine = text || '';
    if (!bubbleEl) return;
    bubbleEl.classList.remove('is-prompt');
    const hintText = v.lines.length > 1 ? '按 E 下一句 · Esc 退出' : '按 Esc 退出';
    bubbleEl.innerHTML = `<div class="sub-head"><strong>${v.name}</strong><em class="sub-hint">${hintText}</em></div><span>${fullLine}</span>`;
    bubbleEl.hidden = false;
  }

  let promptVillager = null;
  function showPrompt(v) {
    if (!bubbleEl) return;
    if (promptVillager === v && !bubbleEl.hidden && bubbleEl.classList.contains('is-prompt')) return;
    promptVillager = v;
    bubbleEl.classList.add('is-prompt');
    bubbleEl.innerHTML = `<span class="prompt-line">按 <b>E</b> 与「<strong>${v.name}</strong>」交谈</span>`;
    bubbleEl.hidden = false;
  }
  function hidePrompt() {
    promptVillager = null;
    if (bubbleEl && bubbleEl.classList.contains('is-prompt')) {
      bubbleEl.classList.remove('is-prompt');
      bubbleEl.hidden = true;
    }
  }

  function findFacingVillager(walkState) {
    if (!walkState?.walk || editMode) return null;
    let best = null,
      bestScore = Infinity;
    for (const v of villagerData) {
      if (v.deleted || !hasVoicedAudio(v)) continue;
      const d = Math.hypot(walkState.x - v.x, walkState.z - v.z);
      if (d > 6.2) continue;
      proj.copy(v.headPos).project(camera);
      if (proj.z <= -1 || proj.z >= 1) continue;
      const inCone = Math.abs(proj.x) < 0.68 && Math.abs(proj.y) < 0.80;
      if (!inCone && d > 2.4) continue;
      const score = d + Math.hypot(proj.x, proj.y) * 2.8;
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  function closeDialogue() {
    clearInterval(typeTimer);
    const hadActive = Boolean(activeVillager || dialogueVillager);
    dialogueVillager = null;
    activeVillager = null;
    promptVillager = null;
    bubbleTimer = 0;
    if (bubbleEl) {
      bubbleEl.classList.remove('is-prompt');
      bubbleEl.hidden = true;
    }
    if (dlgBox) dlgBox.hidden = true;
    sound?.stopVoice?.();
    if (hadActive) onDialogueChange?.(null);
  }

  // 2b. World progression reward: Floating Lotus Lanterns on Half-Moon Pond
  const lotusGroup = new THREE.Group();
  lotusGroup.name = '半月塘荷花灯';
  scene.add(lotusGroup);
  const lotusSpots = [
    [2.5, 42.5], [7.8, 41.2], [11.5, 45.0], [-1.8, 44.2], [5.2, 47.6],
    [9.4, 48.4], [-5.2, 42.8], [13.2, 41.8], [0.8, 48.2], [6.4, 38.8],
  ];
  const lotusLanterns = [];
  const lotusLeafGeo = new THREE.CylinderGeometry(0.24, 0.20, 0.03, 10);
  const lotusLeafMat = new THREE.MeshStandardMaterial({ color: '#4d8a58', roughness: 0.78 });
  const lotusPetalGeo = new THREE.ConeGeometry(0.085, 0.17, 5);
  const lotusPetalMat = new THREE.MeshStandardMaterial({ color: '#f9a8ba', emissive: '#d65878', emissiveIntensity: 0.45, roughness: 0.5 });
  const lotusCoreGeo = new THREE.SphereGeometry(0.065, 8, 6);
  const lotusCoreMat = new THREE.MeshBasicMaterial({ color: '#ffea98' });
  for (let i = 0; i < lotusSpots.length; i++) {
    const [lx, lz] = lotusSpots[i];
    const g = new THREE.Group();
    const leaf = new THREE.Mesh(lotusLeafGeo, lotusLeafMat);
    g.add(leaf);
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      const pet = new THREE.Mesh(lotusPetalGeo, lotusPetalMat);
      pet.position.set(Math.cos(a) * 0.10, 0.08, Math.sin(a) * 0.10);
      pet.rotation.set(Math.sin(a) * 0.48, -a, -Math.cos(a) * 0.48);
      g.add(pet);
    }
    const core = new THREE.Mesh(lotusCoreGeo, lotusCoreMat);
    core.position.y = 0.09;
    g.add(core);
    const wy = Math.max(groundHeight(lx, lz), waterLevel(lx, lz)) + 0.04;
    pointAt(lx, lz, wy, g.position);
    const lUp = directionAt(lx, lz, new THREE.Vector3());
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lUp);
    g.visible = i < 2;
    lotusGroup.add(g);
    lotusLanterns.push({ g, lx, lz, phase: i * 1.17 });
  }
  function setFestiveProgress(count) {
    const show = Math.min(lotusLanterns.length, 2 + Math.max(0, count));
    for (let i = 0; i < lotusLanterns.length; i++) lotusLanterns[i].g.visible = i < show;
  }

  let currentPeriod = 'day';
  const talkedSet = new Set();

  function detectVoiceEmotion(text = '') {
    if (/[!！]|哇|嘿|犀利|好波/.test(text)) return 'surprise';
    if (/哈哈|嘻嘻|开心|可爱|得意|喜欢/.test(text)) return 'happy';
    if (/茶|慢|坐低|休息|惬意|夜晚/.test(text)) return 'warm';
    return 'greet';
  }
  const DEDICATED_NPC_VOICES = new Set([
    'boss', 'scout', 'female-scientist', 'male-scientist', 'office-worker',
    'oldwoman', 'mountainman', 'caveman', 'threekid', 'chef',
    'factory-worker-c', 'factory-worker-a', 'factory-worker-b',
    'musician', 'diver', 'young-lady', 'alien',
    'uncle', 'tallman', 'tea_girl', 'youth', 'farmer', 'grandpa',
  ]);
  const NPC_VOICE_DURATIONS = {
    'boss|0': 5.17, 'boss|1': 5.18,
    'scout|0': 6.89, 'scout|1': 4.13,
    'female-scientist|0': 6.78, 'female-scientist|1': 4.80,
    'male-scientist|0': 7.11, 'male-scientist|1': 4.48,
    'office-worker|0': 5.58, 'office-worker|1': 2.68,
    'oldwoman|0': 3.48, 'oldwoman|1': 5.39,
    'mountainman|0': 7.16, 'mountainman|1': 4.90,
    'caveman|0': 3.88, 'caveman|1': 5.01,
    'threekid|0': 4.34, 'threekid|1': 4.15,
    'chef|0': 4.67, 'chef|1': 3.21,
    'factory-worker-c|0': 6.14, 'factory-worker-c|1': 6.23,
    'factory-worker-a|0': 7.44, 'factory-worker-a|1': 3.73,
    'factory-worker-b|0': 4.74, 'factory-worker-b|1': 4.53,
    'musician|0': 5.49, 'musician|1': 5.70,
    'diver|0': 4.94, 'diver|1': 6.16,
    'young-lady|0': 5.75, 'young-lady|1': 6.10,
    'alien|0': 6.91, 'alien|1': 6.38,
    'uncle|0': 5.22, 'uncle|1': 4.40, 'uncle|2': 6.08,
    'tallman|0': 7.41, 'tallman|1': 4.60,
    'tea_girl|0': 5.74, 'tea_girl|1': 5.04,
    'youth|0': 6.77, 'youth|1': 3.76,
    'farmer|0': 5.83, 'farmer|1': 4.03,
    'grandpa|0': 7.11, 'grandpa|1': 5.18,
  };
  function voiceSlugFor(v) {
    const f = (v?.assetFile || '').replace(/^abeto_(npc|villager)_/, '').replace(/\.glb$/, '');
    if (f) return f;
    return (v?.editId || '').replace(/^npc:/, '');
  }
  function hasVoicedAudio(v) {
    if (!v || !v.lines?.length) return false;
    const slug = voiceSlugFor(v);
    return DEDICATED_NPC_VOICES.has(slug) || v.voiceProfile === 'spirit_fox' || v.voiceProfile === 'spirit_owl';
  }
  function playSubtitleAndVoice(v, text = '', lineIdx = 0) {
    const prof = v.voiceProfile || (v.name === '稻田大叔' ? 'uncle' : v.npc?.isFemale ? 'girl' : 'uncle');
    const slug = voiceSlugFor(v);
    const hasDedicated = DEDICATED_NPC_VOICES.has(slug);
    const modCount = slug === 'uncle' ? 3 : 2;
    const lIdx = hasDedicated ? (lineIdx % modCount) : 0;
    const estDur = hasDedicated ? (NPC_VOICE_DURATIONS[`${slug}|${lIdx}`] || 4.8) : 4.2;
    showSubtitle(v, text);
    bubbleTimer = Math.max(4.0, estDur + 0.8);
    v.talkTimer = Math.max(v.talkTimer || 0, estDur + 0.4);
    if (hasDedicated) {
      const triggerVoice = () => {
        sound?.voice?.(prof, detectVoiceEmotion(text), slug, lIdx, (realDur) => {
          if (activeVillager === v && fullLine === text) {
            bubbleTimer = Math.max(4.0, realDur + 0.8);
            v.talkTimer = Math.max(v.talkTimer || 0, realDur + 0.4);
          }
        });
      };
      if (sound?.enabled) {
        triggerVoice();
      } else {
        sound?.ensureEnabled?.().then((on) => {
          if (on && activeVillager === v && fullLine === text) triggerVoice();
        });
      }
    } else if (prof === 'spirit_fox' || prof === 'spirit_owl') {
      if (sound?.enabled) sound?.voice?.(prof, 'greet', null, 0);
      else sound?.ensureEnabled?.().then((on) => { if (on) sound?.voice?.(prof, 'greet', null, 0); });
    }
  }
  function renderChoices(v) {
    if (!dlgChoices) return;
    dlgChoices.innerHTML = '';
    const petLabel = getActivePet?.() === 'cat' ? '喵！' : '汪！';
    const items = [];
    if (v.name === '球场阿凯' || v.name === '球场阿乐') {
      items.push({
        label: `🏀 开启 30 秒投篮挑战（最高 ${ball.bestChallenge} 球）`,
        action: () => {
          sound?.uiClick?.('paper');
          closeDialogue();
          startBallChallenge();
        },
      });
    } else if (v.name === '福伯') {
      const nextP = currentPeriod === 'day' ? 'dusk' : currentPeriod === 'dusk' ? 'night' : currentPeriod === 'night' ? 'morning' : 'day';
      const nextLabel = { morning: '清晨', day: '午后', dusk: '黄昏', night: '提灯夜游' }[nextP];
      items.push(
        {
          label: `🍵 品单丛茶 · 赏${nextLabel}`,
          action: () => {
            sound?.uiClick?.('paper');
            sound?.chime?.('discover');
            onRequestPeriod?.(nextP);
            typeText(`喝杯德庆单丛茶，转眼就到「${nextLabel}」时分啦，看看祠前的光影多柔和。`);
            renderChoices(v);
          },
        },
        {
          label: '🎆 燃放半月塘水乡烟花',
          action: () => {
            sound?.uiClick?.('paper');
            launchFireworks(5, 42, 3);
            typeText('哇！半月塘上空绽放起岭南烟花啦，快抬头望望水面倒影！');
          },
        },
      );
    } else if (v.name === '修船阿海') {
      items.push({
        label: '🚣 乘乌篷木船泛舟北秀湖',
        action: () => {
          sound?.uiClick?.('paper');
          closeDialogue();
          onStartBoatCruise?.();
        },
      });
    }
    items.push(
      {
        label: '打听附近风物',
        action: () => {
          sound?.uiClick?.('paper');
          voiceForVillager(v, '哇！');
          v.talkTimer = 2.6;
          const hint = onRequestTreasureHint?.(v);
          if (hint?.meta) {
            const fromP = pointAt(v.x, v.z, groundHeight(v.x, v.z) + 1.3, new THREE.Vector3());
            const toP = camera.position.clone().lerp(fromP, 0.55);
            spawnDeliveryArc(fromP, toP);
            typeText(
              `听说「${hint.meta.place}」那边藏着「${hint.meta.item}」哦（距离大约 ${Math.round(hint.dist)} 米），我已经帮你唤起引路流萤微风啦，跟着微风走就能找到！`,
            );
          } else {
            typeText('哇，你真厉害呀！金林水乡全部八枚风物印章都被你集齐了，慢慢散步欣赏风景吧！');
          }
        },
      },
      {
        label: '聊聊金林故事',
        action: () => {
          v.lineIdx = (v.lineIdx + 1) % v.lines.length;
          const nextLine = v.lines[v.lineIdx];
          voiceAndType(v, nextLine, v.lineIdx);
        },
      },
      {
        label: `${petLabel}继续漫步`,
        action: closeDialogue,
      },
    );
    for (const c of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = c.label;
      btn.onclick = c.action;
      dlgChoices.appendChild(btn);
    }
  }

  // Lazy offscreen 3D portrait snapshot cache (real 3D NPC bust instead of stick-figure SVG!)
  const portraitCache = new Map();
  let portraitRenderer = null;
  function captureNpcPortrait(v) {
    const key = v.editId || v.name;
    if (portraitCache.has(key)) return portraitCache.get(key);
    const src = v.npc?.model;
    if (!src || typeof document === 'undefined') return null;
    try {
      if (!portraitRenderer) {
        portraitRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        portraitRenderer.setSize(160, 160);
        portraitRenderer.setPixelRatio(1);
        portraitRenderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      const pScene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight('#e8f6ff', '#d6c6a8', 1.35);
      const keyL = new THREE.DirectionalLight('#fff4d8', 1.65);
      keyL.position.set(1.6, 2.4, 2.2);
      pScene.add(hemi, keyL);

      const clone = src.clone(true);
      clone.position.set(0, 0, 0);
      clone.rotation.set(0, 0.22, 0);
      clone.scale.setScalar(1);
      clone.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(clone);
      if (box.isEmpty()) return null;
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      pScene.add(clone);

      const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 20);
      const headY = box.min.y + size.y * 0.78;
      const dist = Math.max(0.75, size.y * 0.78);
      cam.position.set(center.x, headY + size.y * 0.04, center.z + dist);
      cam.lookAt(center.x, headY - size.y * 0.03, center.z);
      portraitRenderer.render(pScene, cam);
      const url = portraitRenderer.domElement.toDataURL('image/png');
      portraitCache.set(key, url);
      return url;
    } catch {
      return null;
    }
  }

  function openDialogue() {
    // Dialogue box disabled: face an NPC and press E to talk / Esc to exit.
  }

  function speak(v, advance = true) {
    if (!hasVoicedAudio(v)) return;
    clearInterval(typeTimer);
    sound?.stopVoice?.();
    if (advance || v.lineIdx < 0) v.lineIdx = (v.lineIdx + 1) % v.lines.length;
    const line = v.lines[v.lineIdx];
    activeVillager = v;
    promptVillager = null;
    v.lastAuto = lastTick;
    talkedSet.add(v.name);
    playSubtitleAndVoice(v, line, v.lineIdx);
    onDialogueChange?.(v);
  }

  function showDogBubble(text = '汪汪！♡') {
    dogBubbleTimer = 2.4;
    if (dogBubbleEl) {
      dogBubbleEl.textContent = text;
      dogBubbleEl.hidden = false;
    }
  }

  function projectToScreen(worldPos, el) {
    if (!el) return;
    proj.copy(worldPos).project(camera);
    if (proj.z > 1 || proj.z < -1) {
      el.style.opacity = '0';
      return;
    }
    const rawX = (proj.x * 0.5 + 0.5) * innerWidth;
    const rawY = (-proj.y * 0.5 + 0.5) * innerHeight;
    if (rawX < -80 || rawX > innerWidth + 80 || rawY < -60 || rawY > innerHeight + 80) {
      el.style.opacity = '0';
      return;
    }
    const sx = Math.max(170, Math.min(Math.max(170, innerWidth - 170), rawX));
    const maxY = sx < 380 ? Math.max(168, innerHeight - 236) : Math.max(168, innerHeight - 172);
    const sy = Math.max(168, Math.min(maxY, rawY));
    el.style.left = `${Math.round(sx)}px`;
    el.style.top = `${Math.round(sy)}px`;
    el.style.opacity = '1';
  }

  let lastTick = 0;
  let lastReactedTrick = null;
  let lastTrickReactAt = -99;
  const bUp = new THREE.Vector3(),
    bFwd = new THREE.Vector3(),
    bRight = new THREE.Vector3(),
    bNext = new THREE.Vector3(),
    bMat = new THREE.Matrix4(),
    petHeadTmp = new THREE.Vector3();
  const TRICK_PRAISE = {
    WavePaw: '哎呀，小可爱还会跟我挥手呢，真机灵呀！',
    PlayBow: '哇，伏下身子逗人玩，好像想跟你一起跑一圈呢！',
    HappySpin: '看它开心得转起了圈，心情也跟着变好了！',
    BellyRoll: '摊开肚皮晒太阳打滚，这里的草地够舒服吧？',
    SniffDig: '闻到哪里有宝贝呀？这只小鼻子真灵呢！',
    WetShake: '甩水花甩得这么过瘾，小心溅湿街坊呀哈哈哈！',
  };

  function reactToTrick(trickClip, walkState, timeNow = lastTick) {
    if (!walkState?.walk || !trickClip || dialogueVillager) return;
    if (trickClip === lastReactedTrick && timeNow - lastTrickReactAt < 5.0) return;
    let nearest = null,
      bestD = 5.8;
    for (const v of villagerData) {
      if (v.deleted) continue;
      const d = Math.hypot(walkState.x - v.x, walkState.z - v.z);
      if (d < bestD) {
        bestD = d;
        nearest = v;
      }
    }
    if (nearest) {
      lastReactedTrick = trickClip;
      lastTrickReactAt = timeNow;
      nearest.talkTimer = 3.0;
    }
  }

  function update(dt, time, walkState) {
    lastTick = time;
    updateBall(dt, time, walkState);
    updateFireworks(dt);
    if (walkState?.walk && walkState.petAction && TRICK_PRAISE[walkState.petAction]) {
      reactToTrick(walkState.petAction, walkState, time);
    }

    // Animate all Abeto skeletal NPCs + unified 60fps instanced cartoon sky flocks!
    const px = walkState?.x ?? 9999,
      pz = walkState?.z ?? 9999;
    skyFlocks.update(time);

    // Update shared Abeto blinking eye timer (works across all compiled shader variants!)
    abTimeUniform.value = time;

    // Update floating lotus lanterns on Half-Moon Pond
    const nightBoost = currentPeriod === 'night' ? 1.35 : currentPeriod === 'dusk' ? 0.85 : 0.35;
    lotusPetalMat.emissiveIntensity = nightBoost * 0.55;
    for (const l of lotusLanterns) {
      if (!l.g.visible) continue;
      const bob = Math.sin(time * 1.45 + l.phase) * 0.025;
      const wy = Math.max(groundHeight(l.lx, l.lz), waterLevel(l.lx, l.lz)) + 0.04 + bob;
      pointAt(l.lx + Math.sin(time * 0.35 + l.phase) * 0.14, l.lz + Math.cos(time * 0.3 + l.phase) * 0.14, wy, l.g.position);
      l.g.rotation.y += dt * 0.18;
    }

    // Two patrolling villagers briefly pause and nod when crossing paths
    if (!editMode) {
      for (let i = 0; i < villagerData.length; i++) {
        const a = villagerData[i];
        if (!a.isWalking || a.deleted || a.socialTimer > 0 || (a.socialCooldown || 0) > time) continue;
        for (let j = i + 1; j < villagerData.length; j++) {
          const b = villagerData[j];
          if (!b.isWalking || b.deleted || b.socialTimer > 0 || (b.socialCooldown || 0) > time) continue;
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          if (d < 2.4 && d > 0.35) {
            a.socialTimer = b.socialTimer = 2.8;
            a.socialCooldown = b.socialCooldown = time + 26;
            a.socialYaw = Math.atan2(b.x - a.x, b.z - a.z);
            b.socialYaw = Math.atan2(a.x - b.x, a.z - b.z);
            a.talkTimer = Math.max(a.talkTimer, 2.4);
            b.talkTimer = Math.max(b.talkTimer, 2.4);
            break;
          }
        }
      }
    }

    for (const v of villagerData) {
      if (!v.npc || v.deleted) continue;
      if (v.socialTimer > 0) v.socialTimer = Math.max(0, v.socialTimer - dt);
      const allowMove = !editMode || patrolPreview;
      const isTalking = !editMode && (dialogueVillager === v || activeVillager === v || v.talkTimer > 0 || v.socialTimer > 0);
      v.isWalking = false;
      if (v.npc.handLantern) {
        const showLantern = currentPeriod === 'night' || currentPeriod === 'dusk';
        v.npc.handLantern.visible = showLantern && !v.deleted;
        if (showLantern) {
          v.npc.handLantern.rotation.z = Math.sin(time * 3.8 + v.index) * (v.isWalking ? 0.16 : 0.05);
        }
      }

      if (allowMove && !isTalking && !v.npc.lockYaw && v.patrol) {
        if (v.patrol.mode === 'wander' && v.patrol.radius > 0 && v.homeX !== undefined) {
          const speed = 0.65;
          const ph = time * speed + v.index * 1.9;
          const tx = v.homeX + Math.sin(ph) * v.patrol.radius;
          const tz = v.homeZ + Math.cos(ph * 0.7) * v.patrol.radius * 0.6;
          const dxw = tx - v.x, dzw = tz - v.z;
          v.x += dxw * Math.min(1, dt * 2.5);
          v.z += dzw * Math.min(1, dt * 2.5);
          if (Math.hypot(dxw, dzw) > 0.02) v.baseYaw = Math.atan2(dxw, dzw);
          const gh = standingHeight(v.x, v.z) + (v.groundLocked ? 0 : v.elevOff);
          pointAt(v.x, v.z, gh, v.npc.root.position);
          pointAt(v.x, v.z, gh + 2.1, v.headPos);
          pointAt(v.x, v.z, gh + 0.9, v.hit.position);
          onNpcColliderSync?.(v.editId, v.x, v.z, false);
          v.isWalking = true;
        } else if (v.patrol.mode === 'path' && v.patrol.points?.length >= 2) {
          const pts = v.patrol.points;
          const cur = v.patrolCursor;
          if (cur.waitTimer > 0) {
            cur.waitTimer = Math.max(0, cur.waitTimer - dt);
            const pt = pts[cur.segIdx] || pts[0];
            if (pt?.yaw !== undefined) v.baseYaw = pt.yaw;
          } else {
            const segCount = v.patrol.loop === 'loop' ? pts.length : pts.length - 1;
            const i0 = Math.max(0, Math.min(pts.length - 1, cur.segIdx));
            const i1 = v.patrol.loop === 'loop'
              ? (i0 + 1) % pts.length
              : Math.max(0, Math.min(pts.length - 1, i0 + cur.dir));
            const a = pts[i0];
            const b = pts[i1];
            const segLen = Math.hypot(b.x - a.x, b.z - a.z);
            if (segLen < 0.02 || i0 === i1) {
              if (v.patrol.loop === 'pingpong') {
                cur.dir = i0 === 0 ? 1 : -1;
                cur.segIdx = i0;
              } else {
                cur.segIdx = (i0 + 1) % pts.length;
              }
              cur.dist = 0;
            } else {
              cur.dist += (v.patrol.speed || 0.65) * dt;
              const u = Math.min(1, cur.dist / segLen);
              v.x = a.x + (b.x - a.x) * u;
              v.z = a.z + (b.z - a.z) * u;
              v.baseYaw = Math.atan2(b.x - a.x, b.z - a.z);
              v.isWalking = true;
              const gh = standingHeight(v.x, v.z) + (v.groundLocked ? 0 : v.elevOff);
              pointAt(v.x, v.z, gh, v.npc.root.position);
              pointAt(v.x, v.z, gh + 2.1, v.headPos);
              pointAt(v.x, v.z, gh + 0.9, v.hit.position);
              onNpcColliderSync?.(v.editId, v.x, v.z, false);
              if (u >= 1) {
                cur.dist = 0;
                if (v.patrol.loop === 'loop') {
                  cur.segIdx = i1;
                } else {
                  if (i1 === pts.length - 1) cur.dir = -1;
                  else if (i1 === 0) cur.dir = 1;
                  cur.segIdx = i1;
                }
                cur.waitTimer = Math.max(0, Number(b.wait) || 0);
              }
            }
          }
        }
      }
      const dist = Math.hypot(px - v.x, pz - v.z);
      const isNear = !editMode && walkState?.walk && dist < 7.2;
      if (v.talkTimer > 0) v.talkTimer = Math.max(0, v.talkTimer - dt);
      if (isNear && !v.wasNear && !isTalking) v.greetTimer = 2.4;
      v.wasNear = isNear;
      if (v.greetTimer > 0) v.greetTimer = Math.max(0, v.greetTimer - dt);
      resetNpcGesture(v.npc.gesture);

      // Update real skeletal AnimationMixer & smoothly cross-fade idle <-> talk <-> walk!
      if (v.npc.mixer) {
        const hasIdle = Boolean(v.npc.actions.idle);
        const wantClip =
          v.isWalking && v.npc.hasWalkClip
            ? v.npc.hasWalkClip
            : isTalking && v.npc.actions.talk
              ? 'talk'
              : hasIdle
                ? 'idle'
                : v.npc.activeClip;
        if (wantClip && wantClip !== v.npc.activeClip && v.npc.actions[wantClip]) {
          const prev = v.npc.actions[v.npc.activeClip];
          const next = v.npc.actions[wantClip];
          next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          if (prev) prev.crossFadeTo(next, 0.25, false);
          v.npc.activeClip = wantClip;
        }
        const curAct = v.npc.actions[v.npc.activeClip];
        const walkRate = v.isWalking && v.npc.activeClip === v.npc.hasWalkClip
          ? Math.max(0.72, (v.patrol?.speed || 0.72) / 0.76)
          : !hasIdle && !isTalking
            ? 0.14
            : 1.0;
        if (curAct) curAct.setEffectiveTimeScale(editMode && !patrolPreview ? 0 : walkRate);
        if (!editMode || patrolPreview) v.npc.mixer.update(dt);
        if (!v.npc.seatAnchor && v.groundLocked) {
          v.npc.model.position.y = v.elevOff + clipGroundOffset(v.assetFile, v.npc.actions);
        }
      }
      if (!editMode || patrolPreview) {
        applyNpcGesture(
          v.npc.gesture,
          dt,
          time,
          isTalking,
          v.greetTimer > 0,
          Boolean(v.npc.actions.talk),
          v.index * 1.3,
          v.isWalking,
          Boolean(v.npc.hasWalkClip),
        );
      }

      // Smooth yaw interpolation (disabled for seated/sleeping/perched NPCs so they stay grounded!)
      if (!v.npc.lockYaw && (!editMode || patrolPreview)) {
        let targetYaw = v.socialTimer > 0 ? (v.socialYaw ?? v.baseYaw) : v.baseYaw;
        if (isNear || dialogueVillager === v) {
          targetYaw = Math.atan2(px - v.x, pz - v.z);
        }
        let diff = ((targetYaw - v.curYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        v.curYaw += diff * Math.min(1, dt * 5.2);
        directionAt(v.x, v.z, npcUp);
        npcQ.setFromUnitVectors(npcY, npcUp).multiply(npcRotY.setFromAxisAngle(npcY, v.curYaw));
        v.npc.root.quaternion.copy(npcQ);
      }

      // A seated figure must keep its support points during dialogue.
      if (isTalking && !v.npc.seatAnchor) {
        const sy = 1.0 + Math.abs(Math.sin(time * 7.2 + v.index)) * 0.045;
        const sxz = 1.0 / Math.sqrt(sy);
        v.npc.body.scale.set(sxz, sy, sxz);
      } else if (!v.npc.lockYaw) {
        const sy = 1.0 + Math.sin(time * 2.1 + v.index * 1.7) * 0.014;
        v.npc.body.scale.set(1.0 / Math.sqrt(sy), sy, 1.0 / Math.sqrt(sy));
      } else {
        v.npc.body.scale.set(1, 1, 1);
      }

      // Overhead beacon (inactive -> active scale & spin)
      const bScale = isTalking ? 1.32 : isNear ? 1.15 : 0.72;
      v.npc.beacon.scale.setScalar(bScale);
      // The boatwright stands up from a crouch to patrol the wharf.
      const standLift = v.assetFile === 'abeto_npc_diver.glb'
        ? 0.90 * actionWeight(v.npc.actions.walk) + 0.24 * actionWeight(v.npc.actions.talk)
        : 0;
      v.npc.beacon.position.y = (v.npc.beaconBaseY || 2.05) + standLift + Math.sin(time * (isNear ? 5.2 : 2.6) + v.index) * 0.08;
      v.npc.beacon.rotation.y = time * (isNear || isTalking ? 3.4 : 1.2);
    }

    // Update Abeto parabolic 3D gift/postcard delivery arcs
    for (let i = deliveryArcs.length - 1; i >= 0; i--) {
      const a = deliveryArcs[i];
      a.t += dt / a.dur;
      if (a.t >= 1) {
        scene.remove(a.mesh);
        deliveryArcs.splice(i, 1);
        continue;
      }
      const p = a.from.clone().lerp(a.to, a.t);
      const upDir = p.clone().normalize();
      p.addScaledVector(upDir, 4 * a.t * (1 - a.t) * 1.65);
      a.mesh.position.copy(p);
      a.mesh.rotation.y += dt * 7.5;
      a.mesh.rotation.x += dt * 4.2;
      const sc = Math.sin(a.t * Math.PI) * 1.15 + 0.25;
      a.mesh.scale.setScalar(sc);
    }

    // Only start dialogue when the player faces an NPC and presses E (never auto-force dialogue)
    if (walkState?.walk && !editMode) {
      if (activeVillager) {
        const dActive = Math.hypot(walkState.x - activeVillager.x, walkState.z - activeVillager.z);
        if (dActive > 9.2) {
          closeDialogue();
        } else {
          bubbleTimer -= dt;
          if (bubbleTimer <= 0) {
            closeDialogue();
          }
        }
      } else {
        const facing = findFacingVillager(walkState);
        if (facing) showPrompt(facing);
        else hidePrompt();
      }
    } else {
      if (activeVillager) closeDialogue();
      else hidePrompt();
    }

    if (dogBubbleTimer > 0 && walkState?.walk) {
      dogBubbleTimer -= dt;
      pointAt(
        walkState.x,
        walkState.z,
        standingHeight(walkState.x, walkState.z) + (walkState.jump || 0) + 0.92,
        petHeadTmp,
      );
      projectToScreen(petHeadTmp, dogBubbleEl);
      if (dogBubbleTimer <= 0 && dogBubbleEl) dogBubbleEl.hidden = true;
    } else if (dogBubbleEl && !dogBubbleEl.hidden) {
      dogBubbleEl.hidden = true;
    }
  }

  function interactNearby(walkState) {
    if (!walkState?.walk || editMode) return false;
    if (activeVillager && hasVoicedAudio(activeVillager)) {
      speak(activeVillager, true);
      return true;
    }
    const target = findFacingVillager(walkState);
    if (target) {
      speak(target, true);
      return true;
    }
    return false;
  }

  function pickAt(raycaster, dogRoot) {
    // Check puppy click first
    if (dogRoot?.visible) {
      const dogHits = raycaster.intersectObject(dogRoot, true);
      if (dogHits.length) {
        onDogPet?.();
        const isCat = getActivePet?.() === 'cat';
        showDogBubble(isCat ? '喵呜～ ♡' : '汪汪！♡');
        return 'dog';
      }
    }
    // Check basketball click
    const ballHits = raycaster.intersectObject(ballMesh, false);
    if (ballHits.length) {
      const a = Math.random() * Math.PI * 2;
      kickBall(Math.cos(a), Math.sin(a), 4.2, 2.9);
      return 'ball';
    }
    // NPCs only talk when facing them and pressing E (no click-to-open dialogue box)
    return null;
  }

  function addExtraVillager({ editId = null, x, z, deleted = false, name, lines }) {
    const i = villagerData.length;
    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(0.75, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    pointAt(x, z, groundHeight(x, z) + 1.0, hit.position);
    hit.userData.villagerIndex = i;
    hit.visible = !deleted;
    scene.add(hit);
    const rec = {
      index: i,
      editId,
      x,
      z,
      deleted: Boolean(deleted),
      name,
      lines,
      lineIdx: -1,
      hit,
      headPos: pointAt(x, z, groundHeight(x, z) + 2.1, new THREE.Vector3()),
      lastAuto: -99,
    };
    villagerData.push(rec);
    return rec;
  }

  function syncExtraVillager(editId, nx, nz, deleted = false) {
    const v = villagerData.find((it) => it.editId === editId && !it.npc);
    if (!v) return null;
    v.x = nx;
    v.z = nz;
    v.deleted = Boolean(deleted);
    if (v.hit) {
      pointAt(nx, nz, groundHeight(nx, nz) + 1.0, v.hit.position);
      v.hit.visible = !v.deleted;
    }
    if (v.headPos) pointAt(nx, nz, groundHeight(nx, nz) + 2.1, v.headPos);
    return v;
  }

  function syncNpcVisual(v, moveProp = true) {
    if (!v) return;
    if (v.npc) {
      v.npc.root.visible = !v.deleted;
      v.hit.visible = !v.deleted;
      const baseElev = standingHeight(v.x, v.z) + (v.groundLocked ? 0 : (v.elevOff || 0));
      pointAt(v.x, v.z, baseElev, v.npc.root.position);
      directionAt(v.x, v.z, npcUp);
      npcQ.setFromUnitVectors(npcY, npcUp).multiply(npcRotY.setFromAxisAngle(npcY, v.yaw || 0));
      v.npc.root.quaternion.copy(npcQ);
      v.baseYaw = v.yaw || 0;
      v.curYaw = v.baseYaw;
      v.npc.root.scale.setScalar(v.scale || 1);
      if (v.npc.model) {
        v.npc.model.position.y = v.groundLocked ? (v.elevOff || 0) : 0;
      }
      pointAt(v.x, v.z, baseElev + 2.1, v.headPos);
      pointAt(v.x, v.z, baseElev + 0.9, v.hit.position);
    }
    if (v.propInfo?.holder) {
      v.propInfo.holder.visible = !v.deleted;
      if (moveProp) {
        const pi = v.propInfo;
        positionWorldProp(pi.holder, v.x, v.z, v.yaw, pi.kind, v.scale || 1, v.groundLocked ? 0 : (v.elevOff || 0));
      }
      applySeatLock(v);
    }
    if (v.editId) onNpcColliderSync?.(v.editId, v.x, v.z, v.deleted);
  }

  return {
    update,
    pickAt,
    interactNearby,
    openDialogue,
    closeDialogue,
    get isDialogueOpen() {
      return Boolean(activeVillager);
    },
    showDogBubble,
    reactToTrick,
    addExtraVillager,
    syncExtraVillager,
    deliverGiftToPlayer(fromX, fromZ) {
      const fromP = pointAt(fromX, fromZ, groundHeight(fromX, fromZ) + 1.3, new THREE.Vector3());
      const toP = camera.position.clone().lerp(fromP, 0.55);
      spawnDeliveryArc(fromP, toP);
    },
    chatActiveVillager() {
      // Disabled: face an NPC and press E to talk.
    },
    setPeriod(key) {
      currentPeriod = key || 'day';
    },
    setFestiveProgress,
    interactEnvironment(walkState) {
      if (!walkState?.walk) return false;
      const { x, z } = walkState;
      // Beixiu Lake pier: board wooden sampan boat for lake sightseeing!
      if (Math.hypot(x + 17.5, z + 59.0) < 5.5) {
        onStartBoatCruise?.();
        return true;
      }
      // Half-Moon Pond or Beixiu Lake shore: feed koi & release a glowing wish lotus lantern!
      if (Math.hypot(x - 5, z - 36) < 11.5 || Math.hypot(x + 28, z + 56) < 15.0) {
        sound?.chime?.('discover');
        const targetX = Math.hypot(x - 5, z - 36) < 11.5 ? 5.0 : -32.0;
        const targetZ = Math.hypot(x - 5, z - 36) < 11.5 ? 41.5 : -56.0;
        onFeedKoi?.(targetX, targetZ);
        // Reveal an extra wish lotus lantern on Half-Moon Pond
        const hiddenL = lotusLanterns.find((l) => !l.g.visible);
        if (hiddenL) hiddenL.g.visible = true;
        showDogBubble('撒下鱼食并放了盏荷花灯！🐟🪷');
        onToast?.('撒下鱼食，水下锦鲤正欢快地游过来聚群！一盏祈愿荷花灯缓缓亮起 🪷', 2800);
        return true;
      }
      if (Math.hypot(x - 2.0, z - 12.2) < 3.6) {
        sound?.chime?.('discover');
        showDogBubble('祈福平安～ 🏮');
        onToast?.('在丽先谈公祠香案前祈福：愿金林水乡岁岁风调雨顺 🏮', 2400);
        return true;
      }
      return false;
    },
    launchFireworks,
    startBallChallenge,
    resetBasketball,
    get ballScore() {
      return ball.score;
    },
    villagerData,
    setEditMode(flag) {
      editMode = Boolean(flag);
      if (editMode) closeDialogue();
      if (!editMode) patrolPreview = false;
    },
    setPatrolPreview(flag) {
      patrolPreview = Boolean(flag);
      if (!patrolPreview) {
        for (const v of villagerData) {
          v.x = v.homeX ?? v.x;
          v.z = v.homeZ ?? v.z;
          v.patrolCursor = { segIdx: 0, dist: 0, dir: 1, waitTimer: 0 };
          v.isWalking = false;
          syncNpcVisual(v, true);
        }
      }
    },
    setNpcState(editId, patch, moveProp = true) {
      const v = villagerData.find((it) => it.editId === editId);
      if (!v) return null;
      if ('x' in patch) { v.x = patch.x; v.homeX = patch.x; }
      if ('z' in patch) { v.z = patch.z; v.homeZ = patch.z; }
      if ('yaw' in patch) v.yaw = patch.yaw;
      if ('scale' in patch) v.scale = patch.scale;
      if ('elevOff' in patch) v.elevOff = patch.elevOff;
      if ('groundLocked' in patch) v.groundLocked = patch.groundLocked;
      if ('deleted' in patch) v.deleted = Boolean(patch.deleted);
      if ('name' in patch) v.name = patch.name;
      if ('lines' in patch) v.lines = patch.lines;
      if ('patrol' in patch) {
        v.patrol = normalizePatrolSpec(patch.patrol, v.yaw);
        v.patrolCursor = { segIdx: 0, dist: 0, dir: 1, waitTimer: 0 };
      }
      syncNpcVisual(v, moveProp);
      return v;
    },
    addDynamicNpc(entry) {
      const idx = villagerData.length;
      const rec = spawnNpcEntry(
        {
          x: entry.x,
          z: entry.z,
          yaw: entry.yaw || 0,
          scale: 0.92,
          modelScale: entry.scale ?? 1,
          elevOff: entry.elevOff || 0,
          file: entry.assetKey || entry.asset || 'abeto_npc_chef.glb',
          targetH: 1.65,
          female: Boolean(entry.female),
          name: entry.name || entry.label || '新街坊',
          role: entry.role || '新增村民',
          lines: entry.lines || [],
          patrol: entry.patrol,
        },
        entry.id,
        idx,
        true,
      );
      villagerData.push(rec);
      onNpcColliderSync?.(rec.editId, rec.x, rec.z, rec.deleted);
      return rec;
    },
    removeDynamicNpc(editId) {
      const idx = villagerData.findIndex((v) => v.editId === editId);
      if (idx < 0) return;
      const v = villagerData[idx];
      v.npc?.root?.removeFromParent();
      v.hit?.removeFromParent();
      v.propInfo?.holder?.removeFromParent();
      villagerData.splice(idx, 1);
      onNpcColliderSync?.(editId, v.x, v.z, true);
    },
    applyEditsDoc(doc) {
      const ov = doc?.overrides || {};
      const keepAdded = new Set((doc?.added || []).map((a) => a.id));
      for (let i = villagerData.length - 1; i >= 0; i--) {
        if (villagerData[i].isAdded && !keepAdded.has(villagerData[i].editId)) {
          this.removeDynamicNpc(villagerData[i].editId);
        }
      }
      for (const v of villagerData) {
        if (v.isAdded || !v.editId || !v.baseSpec) continue;
        const o = ov[v.editId] || {};
        const bs = v.baseSpec;
        this.setNpcState(v.editId, {
          x: o.x ?? bs.x,
          z: o.z ?? bs.z,
          yaw: o.yaw ?? bs.yaw,
          scale: o.scale ?? 1,
          elevOff: o.elevOff ?? bs.elevOff,
          groundLocked: o.groundLocked !== false,
          deleted: Boolean(o.deleted),
          patrol: o.patrol ?? bs.patrol,
        });
      }
      for (const a of doc?.added || []) {
        if (a.category === 'npc' && !villagerData.some((v) => v.editId === a.id)) {
          this.addDynamicNpc(a);
        }
      }
    },
  };
}
