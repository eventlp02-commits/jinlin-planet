import * as THREE from 'three';
import { directionAt, groundHeight, pointAt } from './terrain.js';

export const TREASURES = [
  {
    id: 'gate',
    view: 'gate',
    place: '镬耳门楼',
    stamp: '镬耳迎风',
    item: '青砖古铜门环',
    x: -81.5,
    z: 85.2,
    clue: '村口红砖镬耳门楼下，晨光正落在古铜门环上。',
    note: '德庆金林村口的镬耳山墙如官帽舒展，百年来迎送归乡人。',
  },
  {
    id: 'wheel',
    view: 'wheel',
    place: '水车树屋',
    stamp: '榕荫水车',
    item: '樟木老水斗',
    x: -75.5,
    z: 18.2,
    clue: '西边古榕水车旁，溪水叮咚推着木轮缓缓转动。',
    note: '古榕根系盘绕溪岸，水车昼夜不息，把山泉引入村中田陌。',
  },
  {
    id: 'hall',
    view: 'hall',
    place: '丽先谈公祠',
    stamp: '祠堂晒秋',
    item: '德庆陈皮竹匾',
    x: 0.4,
    z: -10.1,
    clue: '谈公祠北侧的古榕晒谷场，竹匾里飘着晒干陈皮与新谷香。',
    note: '谈公祠后院微风穿廊，阿婆常把新收稻谷与橘皮铺满竹匾晾晒。',
  },
  {
    id: 'pond',
    view: 'pond',
    place: '半月风水塘',
    stamp: '半月浮光',
    item: '莲池锦鲤木牌',
    x: 5.2,
    z: 34.4,
    clue: '半月风水塘北岸停泊木舟处，红白锦鲤在荷叶下游弋。',
    note: '前塘后湖是岭南水乡的聚气格局，半月塘映着祠堂飞檐与晚霞。',
  },
  {
    id: 'waterside',
    view: 'waterside',
    place: '祠前水巷',
    stamp: '古圳清流',
    item: '青石浣衣木槌',
    x: 14.8,
    z: 22.8,
    clue: '祠埕东侧明渠水巷石阶边，清冽山泉穿巷而过。',
    note: '明渠古圳绕屋穿巷，旧时村民清晨在此浣衣洗菜、闲话家常。',
  },
  {
    id: 'lake',
    view: 'lake',
    place: '北秀湖',
    stamp: '北秀烟波',
    item: '石桥莲花风灯',
    x: -17.6,
    z: -59.8,
    clue: '北秀湖三孔石桥东畔，过桥便是满湖荷香与树荫。',
    note: '北秀湖如村落明镜，白鹭贴水掠过，夜晚萤火沿着湖岸轻舞。',
  },
  {
    id: 'fields',
    view: 'fields',
    place: '竹村稻田',
    stamp: '北田稻浪',
    item: '金穗竹编风铃',
    x: 10.6,
    z: -85.4,
    clue: '北边竹村稻田与引水渠田埂旁，一阵风吹过沙沙作响。',
    note: '引水渠蜿蜒滋养着连片稻田，微风拂过便是层层金色稻浪。',
  },
  {
    id: 'alley',
    view: 'alley',
    place: '梳式石巷',
    stamp: '青砖古巷',
    item: '岭南小醒狮鼓',
    x: -47.6,
    z: 38.8,
    clue: '青砖梳式古巷深处，藏着节庆舞狮用的朱红小鼓。',
    note: '坐北朝南的梳式布局让穿堂风贯穿巷道，盛夏走入依旧清凉。',
  },
];

const STORAGE_KEY = 'jinlin_planet_v5_stamps';

export function createTreasureSystem(scene, { onCollect, sound } = {}) {
  let collected = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(saved)) collected = new Set(saved.filter((id) => TREASURES.some((t) => t.id === id)));
  } catch {}

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...collected]));
    } catch {}
  }

  const group = new THREE.Group();
  group.name = '金林风物秘宝';
  scene.add(group);

  const haloGeo = new THREE.RingGeometry(0.30, 0.40, 24).rotateX(-Math.PI / 2);
  const hitOrbGeo = new THREE.SphereGeometry(0.46, 10, 8);
  const hitOrbMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false });
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();

  // Build 8 distinct crafted 3D Lingnan props instead of generic octahedron gems
  function buildTreasureProp(id) {
    const g = new THREE.Group();
    const mat = (color, emissive = '#000000', ei = 0, rough = 0.65, metal = 0.08) =>
      new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness: rough, metalness: metal });
    const add = (geo, m, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(px, py, pz);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      mesh.userData.treasureId = id;
      g.add(mesh);
      return mesh;
    };
    if (id === 'gate') {
      // 青砖古铜门环
      add(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 16), mat('#5d4430', '#3a220c', 0.18, 0.5, 0.45), 0, 0.08, 0, Math.PI / 2);
      add(new THREE.TorusGeometry(0.16, 0.032, 10, 20), mat('#c89d54', '#7a5418', 0.28, 0.32, 0.65), 0, -0.04, 0.02);
      add(new THREE.SphereGeometry(0.055, 10, 8), mat('#dfb662', '#8c6018', 0.3, 0.3, 0.6), 0, 0.08, 0.03);
    } else if (id === 'wheel') {
      // 樟木老水斗
      add(new THREE.CylinderGeometry(0.19, 0.14, 0.24, 12), mat('#a87344', '#4d2b10', 0.15, 0.78), 0, 0, 0);
      add(new THREE.TorusGeometry(0.165, 0.015, 8, 16), mat('#54463b', '#000000', 0, 0.5, 0.4), 0, 0.05, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.024, 0.028, 0.38, 8), mat('#c89c62', '#4a3210', 0.12), 0.16, 0.1, 0, 0, 0, -0.78);
    } else if (id === 'hall') {
      // 德庆陈皮竹匾
      add(new THREE.CylinderGeometry(0.28, 0.25, 0.045, 18), mat('#d4ad6a', '#5c3e12', 0.16, 0.82), 0, 0, 0);
      add(new THREE.TorusGeometry(0.27, 0.02, 8, 20), mat('#b38748', '#4a3010', 0.1), 0, 0.022, 0, Math.PI / 2);
      const peelMat = mat('#e07a32', '#6a2808', 0.25, 0.68);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(new THREE.SphereGeometry(0.065, 8, 6), peelMat, Math.cos(a) * 0.11, 0.045, Math.sin(a) * 0.11, 0.3, a, 0.2);
      }
      add(new THREE.SphereGeometry(0.06, 8, 6), mat('#eb903c', '#7a3408', 0.28), 0, 0.065, 0);
    } else if (id === 'pond') {
      // 莲池锦鲤木牌
      add(new THREE.BoxGeometry(0.24, 0.34, 0.045), mat('#b97e4a', '#4f2c12', 0.18, 0.72), 0, 0.04, 0);
      add(new THREE.BoxGeometry(0.18, 0.24, 0.052), mat('#f2dfba', '#785a20', 0.2, 0.8), 0, 0.04, 0);
      add(new THREE.SphereGeometry(0.05, 8, 8), mat('#e05436', '#8a220e', 0.35), 0, 0.05, 0.03);
      add(new THREE.CylinderGeometry(0.014, 0.036, 0.14, 8), mat('#c93e2e', '#6a140c', 0.22), 0, -0.18, 0);
    } else if (id === 'waterside') {
      // 青石浣衣木槌
      add(new THREE.CylinderGeometry(0.075, 0.068, 0.26, 12), mat('#b3804e', '#4d2f12', 0.15), 0, 0.08, 0, 0, 0, 0.35);
      add(new THREE.CylinderGeometry(0.03, 0.034, 0.24, 10), mat('#cfa26b', '#4d3214', 0.12), -0.08, -0.11, 0, 0, 0, 0.35);
    } else if (id === 'lake') {
      // 石桥莲花风灯
      add(new THREE.CylinderGeometry(0.22, 0.18, 0.04, 12), mat('#62a06c', '#184422', 0.14), 0, -0.06, 0);
      const petalMat = mat('#f7a4b4', '#b84060', 0.38, 0.55);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(new THREE.ConeGeometry(0.08, 0.18, 5), petalMat, Math.cos(a) * 0.11, 0.04, Math.sin(a) * 0.11, Math.sin(a) * 0.45, -a, -Math.cos(a) * 0.45);
      }
      add(new THREE.SphereGeometry(0.07, 10, 8), mat('#fff1a8', '#ffbb42', 1.1, 0.25), 0, 0.05, 0);
    } else if (id === 'fields') {
      // 金穗竹编风铃
      add(new THREE.TorusGeometry(0.14, 0.02, 8, 18), mat('#c8a258', '#5c4212', 0.2), 0, 0.16, 0, Math.PI / 2);
      const tubeMat = mat('#e5c468', '#7a5c14', 0.3, 0.4, 0.25);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        add(new THREE.CylinderGeometry(0.018, 0.018, 0.24 + (i % 2) * 0.05, 8), tubeMat, Math.cos(a) * 0.10, -0.01, Math.sin(a) * 0.10);
      }
      add(new THREE.BoxGeometry(0.08, 0.12, 0.01), mat('#d95238', '#6a180c', 0.24), 0, -0.18, 0);
    } else {
      // 岭南小醒狮鼓
      add(new THREE.CylinderGeometry(0.19, 0.19, 0.20, 16), mat('#c73a2c', '#6e140c', 0.25, 0.58), 0, 0, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.165, 0.165, 0.215, 16), mat('#f7ecd2', '#6e5c34', 0.18, 0.78), 0, 0, 0, Math.PI / 2);
      add(new THREE.TorusGeometry(0.185, 0.018, 8, 18), mat('#e3b448', '#7a5210', 0.3, 0.35, 0.45), 0, 0, 0.09);
      add(new THREE.TorusGeometry(0.185, 0.018, 8, 18), mat('#e3b448', '#7a5210', 0.3, 0.35, 0.45), 0, 0, -0.09);
    }
    return g;
  }

  const moteGeo = new THREE.SphereGeometry(0.028, 6, 6);
  const moteMat = new THREE.MeshBasicMaterial({ color: '#ffeaa0', transparent: true, opacity: 0.78 });

  const nodes = TREASURES.map((meta, idx) => {
    const holder = new THREE.Group();
    const h = groundHeight(meta.x, meta.z);
    pointAt(meta.x, meta.z, h + 0.05, holder.position);
    directionAt(meta.x, meta.z, normal);
    holder.quaternion.setFromUnitVectors(up, normal);

    const gem = buildTreasureProp(meta.id);
    gem.position.y = 0.72;
    gem.userData.treasureId = meta.id;

    const shell = new THREE.Mesh(hitOrbGeo, hitOrbMat);
    shell.position.y = 0.72;
    shell.userData.treasureId = meta.id;

    // 3 subtle warm firefly dust motes orbiting the Lingnan prop
    const motes = [];
    for (let m = 0; m < 3; m++) {
      const sp = new THREE.Mesh(moteGeo, moteMat);
      holder.add(sp);
      motes.push(sp);
    }

    const haloMat = new THREE.MeshBasicMaterial({
      color: '#ffe596',
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.y = 0.06;

    holder.add(gem, shell, halo);
    holder.visible = !collected.has(meta.id);
    group.add(holder);
    return { meta, idx, holder, gem, shell, motes, halo, haloMat };
  });

  function collect(id) {
    if (collected.has(id)) return false;
    const node = nodes.find((n) => n.meta.id === id);
    if (!node) return false;
    collected.add(id);
    node.holder.visible = false;
    save();
    sound?.chime?.('discover');
    onCollect?.(node.meta, collected.size, TREASURES.length);
    return true;
  }

  function update(t, walkState) {
    for (const n of nodes) {
      if (!n.holder.visible) continue;
      const bob = Math.sin(t * 2.1 + n.idx * 1.1) * 0.08;
      n.gem.position.y = 0.72 + bob;
      n.gem.rotation.y = t * 0.95 + n.idx;
      n.shell.position.y = n.gem.position.y;
      for (let m = 0; m < n.motes.length; m++) {
        const a = t * 1.6 + n.idx + m * 2.094;
        n.motes[m].position.set(Math.cos(a) * 0.34, 0.62 + bob + Math.sin(a * 1.5 + m) * 0.22, Math.sin(a) * 0.34);
      }
      n.halo.scale.setScalar(0.88 + 0.16 * Math.sin(t * 2.0 + n.idx));
      n.haloMat.opacity = 0.26 + 0.18 * Math.sin(t * 2.0 + n.idx);

      if (walkState?.walk) {
        const d = Math.hypot(walkState.x - n.meta.x, walkState.z - n.meta.z);
        if (d < 2.6) collect(n.meta.id);
      }
    }
  }

  function pickAt(raycaster) {
    const targets = [];
    for (const n of nodes) {
      if (n.holder.visible) targets.push(n.shell, n.gem);
    }
    if (!targets.length) return false;
    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length) {
      const id = hits[0].object.userData.treasureId;
      if (id) return collect(id);
    }
    return false;
  }

  function nearestHint(x, z) {
    let best = null,
      bestDist = Infinity;
    for (const n of nodes) {
      if (collected.has(n.meta.id)) continue;
      const d = Math.hypot(x - n.meta.x, z - n.meta.z);
      if (d < bestDist) {
        bestDist = d;
        best = n.meta;
      }
    }
    return best ? { meta: best, dist: bestDist } : null;
  }

  function restoreCollected(ids) {
    if (!Array.isArray(ids)) return;
    collected = new Set(ids.filter((id) => TREASURES.some((t) => t.id === id)));
    for (const n of nodes) n.holder.visible = !collected.has(n.meta.id);
    save();
  }

  return {
    items: TREASURES,
    collect,
    update,
    pickAt,
    nearestHint,
    restoreCollected,
    getCollectedIds: () => [...collected],
    has: (id) => collected.has(id),
    get count() {
      return collected.size;
    },
    get total() {
      return TREASURES.length;
    },
  };
}
