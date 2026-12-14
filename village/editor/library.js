import * as THREE from 'three';

export const LIBRARY_CATALOG = [
  // 市政组件 (geometry.gz)
  { category: 'component', assetKey: 'Muni02_SolarStreetlamp', label: '太阳能路灯', group: '组件', icon: '🏮', color: '#475569' },
  { category: 'component', assetKey: 'Muni04_WoodenDirectionalSignpost', label: '木质指路牌', group: '组件', icon: '🪧', color: '#92400e' },
  { category: 'component', assetKey: 'Muni05_HeritageStoneStele', label: '古村石碑', group: '组件', icon: '🪨', color: '#78716c' },
  { category: 'component', assetKey: 'Muni06_RedLanternString', label: '红灯笼串', group: '组件', icon: '🏮', color: '#dc2626' },
  { category: 'component', assetKey: 'Muni07_BambooTrashBinAndCone', label: '竹编果皮箱', group: '组件', icon: '🗑️', color: '#854d0e' },
  { category: 'component', assetKey: 'Prop02_StoneTableAndStools', label: '石桌石凳', group: '道具', icon: '🪑', color: '#94a3b8' },
  { category: 'component', assetKey: 'Prop03_BambooBasketsAndJar', label: '竹箩陶罐', group: '道具', icon: '🧺', color: '#b45309' },
  { category: 'component', assetKey: 'Prop04_LaundryRackAndStools', label: '晾衣竹架', group: '道具', icon: '🧺', color: '#ca8a04' },
  { category: 'component', assetKey: 'Prop05_RuralElectricScooter', label: '乡村电动车', group: '道具', icon: '🛵', color: '#2563eb' },
  { category: 'component', assetKey: 'Prop06_FarmElectricTricycle', label: '农用三轮车', group: '道具', icon: '🚜', color: '#1d4ed8' },
  { category: 'component', assetKey: 'Prop07_IncenseBurnerAndAltar', label: '香炉供台', group: '道具', icon: '🪔', color: '#b91c1c' },
  { category: 'component', assetKey: 'Detail02_FirewoodStackAndAxe', label: '柴垛斧头', group: '道具', icon: '🪵', color: '#7c2d12' },
  { category: 'component', assetKey: 'Detail03_BambooChickenCoopAndCan', label: '竹鸡笼水罐', group: '道具', icon: '🧺', color: '#a16207' },
  { category: 'component', assetKey: 'Detail04_TeaTableAndThermos', label: '茶桌暖水瓶', group: '道具', icon: '🍵', color: '#15803d' },
  { category: 'component', assetKey: 'Detail06_StoneMillAndMortar', label: '石磨石臼', group: '道具', icon: '⚙️', color: '#64748b' },
  { category: 'component', assetKey: 'Detail07_LingnanBonsaiPots', label: '岭南盆栽', group: '道具', icon: '🪴', color: '#16a34a' },
  { category: 'component', assetKey: 'Flora03_BougainvilleaPlanter', label: '三角梅花槽', group: '树木', icon: '🌺', color: '#db2777' },
  { category: 'component', assetKey: 'Flora04_IxoraHibiscusShrubs', label: '龙船花扶桑', group: '树木', icon: '🌸', color: '#e11d48' },
  { category: 'component', assetKey: 'Flora05_BananaAlocasiaClump', label: '芭蕉海芋丛', group: '树木', icon: '🌿', color: '#16a34a' },

  // GLB 道具与水生
  { category: 'prop', assetKey: 'prop_barrel.glb', label: '水乡木桶', group: '道具', icon: '🛢️', color: '#9a3412' },
  { category: 'prop', assetKey: 'prop_cart.glb', label: '农用手推车', group: '道具', icon: '🛒', color: '#b45309' },
  { category: 'prop', assetKey: 'prop_hay.glb', label: '金色稻草垛', group: '道具', icon: '🌾', color: '#eab308' },
  { category: 'prop', assetKey: 'prop_bags.glb', label: '丰收米袋', group: '道具', icon: '🎒', color: '#a16207' },
  { category: 'prop', assetKey: 'prop_rock.glb', label: '景观太湖石', group: '道具', icon: '🪨', color: '#64748b' },
  { category: 'prop', assetKey: 'prop_flowers.glb', label: '野生小花丛', group: '道具', icon: '🌼', color: '#ec4899' },
  { category: 'prop', assetKey: 'prop_lilypad.glb', label: '水面荷叶', group: '道具', icon: '🪷', color: '#10b981', onWater: true },

  // 树木
  { category: 'tree', assetKey: 'longan', treeKind: 'longan', label: '龙眼荔枝树', group: '树木', icon: '🌳', color: '#15803d', baseH: 4.5 },
  { category: 'tree', assetKey: 'banyan', treeKind: 'banyan', label: '百年大榕树', group: '树木', icon: '🌲', color: '#166534', baseH: 6.0 },
  { category: 'tree', assetKey: 'bamboo', treeKind: 'bamboo', label: '翠绿毛竹', group: '树木', icon: '🎋', color: '#4d7c0f', baseH: 4.3 },
  { category: 'tree', assetKey: 'banana', treeKind: 'banana', label: '岭南大芭蕉', group: '树木', icon: '🌴', color: '#65a30d', baseH: 2.8 },

  // 船只 & 动物
  { category: 'boat', assetKey: 'boat:open', label: '敞篷小木舟', group: '木船', icon: '🛶', color: '#7c2d12', covered: false, onWater: true },
  { category: 'boat', assetKey: 'boat:covered', label: '水乡乌篷船', group: '木船', icon: '⛵', color: '#451a03', covered: true, onWater: true },
  { category: 'animal', assetKey: 'animal_duck.glb', label: '游水白鸭', group: '动物', icon: '🦆', color: '#f59e0b', onWater: true },
  { category: 'animal', assetKey: 'pp_mallard_duck_frSLi6b6Vid.glb', label: '绿头野鸭', group: '动物', icon: '🦆', color: '#15803d', onWater: true },
  { category: 'animal', assetKey: 'animal_butterfly.glb', label: '水乡凤蝶', group: '动物', icon: '🦋', color: '#f97316' },
  { category: 'animal', assetKey: 'pp_orange_butterfly_5vy7hmmRl9.glb', label: '橙斑凤蝶', group: '动物', icon: '🦋', color: '#ea580c' },
  { category: 'animal', assetKey: 'pp_blue_butterfly_7PxWOlSbXf.glb', label: '蓝脉彩蝶', group: '动物', icon: '🦋', color: '#2563eb' },
  { category: 'animal', assetKey: 'pp_dragonfly_0myA_BOcZrD.glb', label: '天蓝蜻蜓', group: '动物', icon: '🪰', color: '#0284c7' },
  { category: 'animal', assetKey: 'pp_red_dragonfly_UIxtFAD1ve.glb', label: '朱红蜻蜓', group: '动物', icon: '🪰', color: '#dc2626' },
  { category: 'animal', assetKey: 'mint_firefly_beetle.glb', label: '夏夜萤火虫', group: '动物', icon: '✨', color: '#84cc16' },
  { category: 'animal', assetKey: 'pp_bee_HvfIku26CK.glb', label: '花丛小蜜蜂', group: '动物', icon: '🐝', color: '#eab308' },
  { category: 'animal', assetKey: 'pp_snail_aZ_cT-AIu2y.glb', label: '苔藓蜗牛', group: '动物', icon: '🐌', color: '#78716c' },
  { category: 'animal', assetKey: 'prop_koi.glb', label: '水下锦鲤', group: '动物', icon: '🐟', color: '#ef4444', onWater: true },
  { category: 'animal', assetKey: 'pp_frog_9Z2V8fpazF.glb', label: '跃水青蛙', group: '动物', icon: '🐸', color: '#22c55e' },
  { category: 'animal', assetKey: 'pp_frog_wHwEWIrtnB.glb', label: '荷叶青蛙', group: '动物', icon: '🐸', color: '#4ade80', onWater: true },
  { category: 'animal', assetKey: 'pp_turtle_c6n73UnGEP4.glb', label: '半月石龟', group: '动物', icon: '🐢', color: '#65a30d' },
  { category: 'animal', assetKey: 'pp_snowy_egret_8VTUh9niy9k.glb', label: '小白鹭', group: '动物', icon: '🦢', color: '#e2e8f0' },
  { category: 'animal', assetKey: 'pp_heron_74guNhJR5Ij.glb', label: '青灰苍鹭', group: '动物', icon: '🦢', color: '#64748b' },
  { category: 'animal', assetKey: 'mint_common_kingfisher.glb', label: '水岸翠鸟', group: '动物', icon: '🐦', color: '#0284c7' },
  { category: 'animal', assetKey: 'mint_barn_swallow.glb', label: '屋檐家燕', group: '动物', icon: '🕊️', color: '#1e3a8a' },
  { category: 'animal', assetKey: 'pp_sparrow_eVTHotZ9Bc_.glb', label: '灰褐麻雀', group: '动物', icon: '🐦', color: '#92400e' },
  { category: 'animal', assetKey: 'pp_dove_dGEa6IbVDP_.glb', label: '村巷白鸽', group: '动物', icon: '🕊️', color: '#f8fafc' },
  { category: 'animal', assetKey: 'mint_domestic_water_buffalo.glb', label: '稻田水牛', group: '动物', icon: '🐃', color: '#334155' },
  { category: 'animal', assetKey: 'mint_ox_with_wooden_yoke.glb', label: '木轭耕牛', group: '动物', icon: '🐂', color: '#a16207' },
  { category: 'animal', assetKey: 'pp_cow_26zM1outCr.glb', label: '田园黄牛', group: '动物', icon: '🐄', color: '#9a3412' },
  { category: 'animal', assetKey: 'pet_shiba.glb', label: '村巷柴犬', group: '动物', icon: '🐕', color: '#d97706' },
  { category: 'animal', assetKey: 'mint_corgi_dog.glb', label: '笑眼柯基', group: '动物', icon: '🐶', color: '#ea580c' },
  { category: 'animal', assetKey: 'mint_orange_tabby_cat.glb', label: '微笑大橘猫', group: '动物', icon: '🐱', color: '#f97316' },
  { category: 'animal', assetKey: 'pp_cat_6dM1J6f6pm9.glb', label: '石巷花猫', group: '动物', icon: '🐈', color: '#6b7280' },
  { category: 'animal', assetKey: 'mint_rooster.glb', label: '大公鸡', group: '动物', icon: '🐓', color: '#dc2626' },
  { category: 'animal', assetKey: 'pp_chicken_1YE8U35HXsI.glb', label: '白母鸡', group: '动物', icon: '🐔', color: '#f1f5f9' },
  { category: 'animal', assetKey: 'mint_white_goose.glb', label: '大白鹅', group: '动物', icon: '🪿', color: '#f8fafc' },
  { category: 'animal', assetKey: 'mint_low_poly_farm_pig.glb', label: '农家小猪', group: '动物', icon: '🐖', color: '#f472b6' },
  { category: 'animal', assetKey: 'mint_pot_bellied_pig.glb', label: '黑花香猪', group: '动物', icon: '🐷', color: '#94a3b8' },

  // 19 个 Abeto NPC 模板
  { category: 'npc', assetKey: 'abeto_npc_boss.glb', label: '村民 · 村长', group: 'NPC', icon: '🧑', color: '#1e40af' },
  { category: 'npc', assetKey: 'abeto_npc_scout.glb', label: '村民 · 探险客', group: 'NPC', icon: '🎒', color: '#0369a1' },
  { category: 'npc', assetKey: 'abeto_npc_chef.glb', label: '村民 · 大厨', group: 'NPC', icon: '👨‍🍳', color: '#b91c1c' },
  { category: 'npc', assetKey: 'abeto_npc_oldwoman.glb', label: '村民 · 阿婆', group: 'NPC', icon: '👵', color: '#be185d', female: true },
  { category: 'npc', assetKey: 'abeto_npc_young-lady.glb', label: '村民 · 花农姑娘', group: 'NPC', icon: '👒', color: '#ec4899', female: true },
  { category: 'npc', assetKey: 'abeto_npc_female-scientist.glb', label: '村民 · 女学者', group: 'NPC', icon: '👩‍🔬', color: '#7e22ce', female: true },
  { category: 'npc', assetKey: 'abeto_npc_male-scientist.glb', label: '村民 · 男研究员', group: 'NPC', icon: '👨‍🔬', color: '#4338ca' },
  { category: 'npc', assetKey: 'abeto_npc_office-worker.glb', label: '村民 · 讲解员', group: 'NPC', icon: '👔', color: '#0f766e' },
  { category: 'npc', assetKey: 'abeto_npc_factory-worker-a.glb', label: '村民 · 工匠A', group: 'NPC', icon: '👷', color: '#0284c7' },
  { category: 'npc', assetKey: 'abeto_npc_factory-worker-c.glb', label: '村民 · 工匠C', group: 'NPC', icon: '🛠️', color: '#0e7490' },
  { category: 'npc', assetKey: 'abeto_npc_diver.glb', label: '村民 · 船匠', group: 'NPC', icon: '⚓', color: '#0369a1' },
  { category: 'npc', assetKey: 'abeto_npc_musician.glb', label: '村民 · 琴师', group: 'NPC', icon: '🪕', color: '#a16207' },
  { category: 'npc', assetKey: 'abeto_npc_mountainman.glb', label: '村民 · 茶翁', group: 'NPC', icon: '🫖', color: '#4d7c0f' },
  { category: 'npc', assetKey: 'abeto_npc_caveman.glb', label: '村民 · 运动少年', group: 'NPC', icon: '🏀', color: '#ea580c' },
  { category: 'npc', assetKey: 'abeto_npc_threekid.glb', label: '村民 · 鼓手少女', group: 'NPC', icon: '🥁', color: '#dc2626', female: true },
  { category: 'npc', assetKey: 'abeto_npc_fox.glb', label: '灵宠 · 狐狸', group: 'NPC', icon: '🦊', color: '#f97316' },
  { category: 'npc', assetKey: 'abeto_npc_owl.glb', label: '灵宠 · 猫头鹰', group: 'NPC', icon: '🦉', color: '#78350f' },
  { category: 'npc', assetKey: 'abeto_npc_alien.glb', label: '彩蛋 · 星际旅人', group: 'NPC', icon: '👽', color: '#65a30d' },
];

export function createThumbnailRenderer() {
  const cache = new Map();
  let offRenderer = null;
  const offScene = new THREE.Scene();
  const offCam = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
  offScene.add(new THREE.HemisphereLight('#fff8e8', '#7aa2b8', 1.4));
  const dir = new THREE.DirectionalLight('#fff2d6', 1.6);
  dir.position.set(4, 6, 5);
  offScene.add(dir);

  function renderThumbnail(tpl, { assets, actors }) {
    const key = `${tpl.category}:${tpl.assetKey}`;
    if (cache.has(key)) return cache.get(key);
    try {
      if (!offRenderer) {
        offRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        offRenderer.setSize(72, 72, false);
        offRenderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      let previewObj = null;
      let ownsGeometry = false;
      if (tpl.category === 'component' && assets?.info?.models?.[tpl.assetKey]) {
        const d = assets.readModelData(tpl.assetKey);
        const pos = new Float32Array(d.p.length);
        const col = new Float32Array(d.c.length);
        for (let i = 0; i < d.p.length; i++) {
          pos[i] = d.p[i] / 512;
          col[i] = d.c[i] / 255;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setIndex(new THREE.BufferAttribute(d.e, 1));
        geo.computeVertexNormals();
        previewObj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
        ownsGeometry = true;
      } else if ((tpl.category === 'prop' || tpl.category === 'animal') && actors?.assetCache?.has(tpl.assetKey)) {
        // Clone shares BufferGeometry/Texture with assetCache and live scene instances — NEVER dispose its shared geometry!
        previewObj = actors.assetCache.get(tpl.assetKey).scene.clone(true);
      }
      if (!previewObj) return null;

      offScene.add(previewObj);
      previewObj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(previewObj);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxD = Math.max(size.x, size.y, size.z, 0.2);
      previewObj.position.sub(center);
      offCam.position.set(maxD * 1.15, maxD * 0.78, maxD * 1.35);
      offCam.lookAt(0, 0, 0);
      offRenderer.render(offScene, offCam);
      const url = offRenderer.domElement.toDataURL('image/png');
      offScene.remove(previewObj);
      if (ownsGeometry) {
        previewObj.traverse?.((o) => {
          if (o.isMesh) {
            o.geometry?.dispose?.();
            o.material?.dispose?.();
          }
        });
      }
      cache.set(key, url);
      return url;
    } catch {
      return null;
    }
  }

  function disposeRenderer() {
    if (offRenderer) {
      offRenderer.dispose();
      offRenderer = null;
    }
  }

  return { renderThumbnail, cache, disposeRenderer };
}

export function makeAddedEntryFromTemplate(tpl, x, z) {
  const short = Math.random().toString(36).slice(2, 6);
  const id = `new:${tpl.category}:${short}`;
  return {
    id,
    category: tpl.category,
    assetKey: tpl.assetKey,
    label: tpl.label,
    x: Number(x.toFixed(3)),
    z: Number(z.toFixed(3)),
    yaw: 0,
    scale: 1,
    elevOff: 0,
    groundLocked: true,
    onWater: Boolean(tpl.onWater),
    treeKind: tpl.treeKind,
    baseH: tpl.baseH,
    covered: tpl.covered,
    female: tpl.female,
    name: tpl.label.replace(/^村民 · |^灵宠 · |^彩蛋 · /, ''),
    role: '新增村民',
    lines: ['你好呀，欢迎嚟金林水乡逛逛！'],
  };
}
