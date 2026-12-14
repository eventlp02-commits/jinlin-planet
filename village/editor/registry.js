export const CATEGORY_LABELS = {
  building: '建筑',
  component: '组件',
  tree: '树木',
  npc: 'NPC',
  prop: '道具',
  animal: '动物',
  boat: '木船',
};

export const CATEGORY_ORDER = ['building', 'component', 'tree', 'npc', 'prop', 'animal', 'boat'];

export function createEditableRegistry() {
  const items = new Map(); // id -> item record
  const objectToId = new WeakMap(); // THREE.Object3D -> editId (or special tag)

  function register(item) {
    if (!item || !item.id) return item;
    const full = {
      scale: 1,
      yaw: 0,
      elevOff: 0,
      onWater: false,
      groundLocked: true,
      isAdded: false,
      deleted: false,
      hidden: false,
      locked: false,
      dirty: false,
      warnings: [],
      ...item,
    };
    if (!full.baseSpec) {
      full.baseSpec = {
        x: full.x,
        z: full.z,
        yaw: full.yaw,
        scale: full.scale,
        elevOff: full.elevOff,
        groundLocked: full.groundLocked,
        patrol: full.patrol ? JSON.parse(JSON.stringify(full.patrol)) : undefined,
      };
    }
    items.set(full.id, full);
    indexPickTargets(full);
    return full;
  }

  function unregister(id) {
    items.delete(id);
  }

  function get(id) {
    return items.get(id) || null;
  }

  function all() {
    return [...items.values()];
  }

  function byCategory(cat, includeDeleted = false) {
    const out = [];
    for (const item of items.values()) {
      if (!includeDeleted && item.deleted) continue;
      if (!cat || item.category === cat) out.push(item);
    }
    return out;
  }

  function indexPickTargets(item) {
    const targets = item.getPickTargets?.() || [];
    for (const obj of targets) {
      if (!obj) continue;
      objectToId.set(obj, item.id);
      obj.userData = obj.userData || {};
      obj.userData.editId = item.id;
      obj.traverse?.((child) => {
        if (!child.userData) child.userData = {};
        if (!child.userData.instanceEditIds) {
          objectToId.set(child, item.id);
          child.userData.editId = item.id;
        }
      });
    }
  }

  function resolveHitId(hit) {
    if (!hit || !hit.object) return null;
    const obj = hit.object;
    if (obj.isInstancedMesh && hit.instanceId !== undefined && obj.userData?.instanceEditIds) {
      return obj.userData.instanceEditIds[hit.instanceId] || null;
    }
    let cur = obj;
    while (cur) {
      const mapped = objectToId.get(cur) || cur.userData?.editId;
      if (mapped && items.has(mapped)) return mapped;
      cur = cur.parent;
    }
    return null;
  }

  function reindexAll() {
    for (const item of items.values()) indexPickTargets(item);
  }

  function clear() {
    items.clear();
  }

  return {
    register,
    unregister,
    get,
    all,
    byCategory,
    indexPickTargets,
    reindexAll,
    resolveHitId,
    clear,
  };
}
