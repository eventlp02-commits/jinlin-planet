import * as THREE from 'three';
import { pointAt, directionAt, groundHeight, waterLevel } from '../terrain.js';
import { CATEGORY_ORDER } from './registry.js';

const UP = new THREE.Vector3(0, 1, 0);

function makeGroundRing(color, opacity = 0.92, radius = 1) {
  const pts = [];
  const segs = 32;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0.08, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: true });
  return new THREE.Line(geo, mat);
}

export function createPicker(scene, camera, registry) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const enabledCategories = new Set(CATEGORY_ORDER);
  const selectedIds = new Set();
  let hoveredId = null;

  const visualGroup = new THREE.Group();
  visualGroup.name = '编辑器选区高亮层';
  visualGroup.visible = false;
  scene.add(visualGroup);

  const selectionGroup = new THREE.Group();
  const warningGroup = new THREE.Group();
  const hoverRing = makeGroundRing('#ffffff', 0.9, 1);
  hoverRing.visible = false;
  visualGroup.add(selectionGroup, warningGroup, hoverRing);

  const _q = new THREE.Quaternion();
  const _dir = new THREE.Vector3();
  const _proj = new THREE.Vector3();
  const _sphPos = new THREE.Vector3();
  const _sph = new THREE.Sphere();
  let cachedTargets = [];
  let cachedItems = [];
  let targetsDirty = true;
  const selectionEntries = new Map();

  function invalidateTargets() {
    targetsDirty = true;
  }

  function poseRing(ring, x, z, radius, onWater = false) {
    const elev = onWater ? Math.max(groundHeight(x, z), waterLevel(x, z)) : groundHeight(x, z);
    pointAt(x, z, elev + 0.06, ring.position);
    directionAt(x, z, _dir);
    ring.quaternion.setFromUnitVectors(UP, _dir);
    ring.scale.setScalar(Math.max(0.55, radius));
  }

  function gatherPickTargets() {
    if (!targetsDirty) return cachedTargets;
    const seen = new Set();
    cachedTargets = [];
    cachedItems = [];
    for (const item of registry.all()) {
      if (item.deleted || item.hidden || item.locked) continue;
      if (!enabledCategories.has(item.category)) continue;
      const targets = item.getPickTargets?.() || [];
      const itemTargets = [];
      for (const t of targets) {
        if (t && t.visible !== false && !seen.has(t)) {
          seen.add(t);
          cachedTargets.push(t);
          itemTargets.push(t);
        }
      }
      if (itemTargets.length) cachedItems.push({ item, targets: itemTargets });
    }
    targetsDirty = false;
    return cachedTargets;
  }

  function pickAtClient(clientX, clientY) {
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    gatherPickTargets();
    if (!cachedItems.length) return null;
    const candidates = [];
    for (const entry of cachedItems) {
      const it = entry.item;
      if (it.deleted || it.hidden || it.locked) continue;
      const elev = it.onWater ? waterLevel(it.x, it.z) : groundHeight(it.x, it.z);
      pointAt(it.x, it.z, elev + 2.2, _sphPos);
      _sph.set(_sphPos, Math.max(4.5, (it.getRadius?.() || 1.5) * 1.5 + 4.5));
      if (raycaster.ray.intersectsSphere(_sph)) {
        for (const t of entry.targets) {
          if (t.visible !== false) candidates.push(t);
        }
      }
    }
    if (!candidates.length) return null;
    const hits = raycaster.intersectObjects(candidates, true);
    for (const hit of hits) {
      const id = registry.resolveHitId(hit);
      if (!id) continue;
      const item = registry.get(id);
      if (!item || item.deleted || item.hidden || item.locked) continue;
      if (!enabledCategories.has(item.category)) continue;
      return { id, item, hit };
    }
    return null;
  }

  function refreshSelectionVisuals() {
    while (selectionGroup.children.length > 0) {
      const c = selectionGroup.children[0];
      selectionGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    selectionEntries.clear();
    for (const id of selectedIds) {
      const item = registry.get(id);
      if (!item || item.deleted) continue;
      const r = item.getRadius ? item.getRadius() : 1.0;
      const ring = makeGroundRing('#38bdf8', 1.0, 1);
      poseRing(ring, item.x, item.z, r, item.onWater);
      selectionGroup.add(ring);

      const inner = makeGroundRing('#ffffff', 0.85, 0.82);
      poseRing(inner, item.x, item.z, r, item.onWater);
      selectionGroup.add(inner);

      let helper = null;
      // Compute tight wireframe bounding box for non-instanced targets
      const targets = item.getPickTargets?.() || [];
      for (const obj of targets) {
        if (!obj || obj.isInstancedMesh) continue;
        const box = new THREE.Box3().setFromObject(obj);
        if (!box.isEmpty()) {
          helper = new THREE.Box3Helper(box, '#38bdf8');
          selectionGroup.add(helper);
          break;
        }
      }
      selectionEntries.set(id, { item, ring, inner, helper });
    }
  }

  function updateSelectionTransforms() {
    if (selectionEntries.size !== selectedIds.size) {
      refreshSelectionVisuals();
      return;
    }
    for (const [id, entry] of selectionEntries) {
      const item = entry.item;
      if (!item || item.deleted) continue;
      const r = item.getRadius ? item.getRadius() : 1.0;
      poseRing(entry.ring, item.x, item.z, r, item.onWater);
      poseRing(entry.inner, item.x, item.z, r, item.onWater);
    }
  }

  function refreshWarningVisuals() {
    while (warningGroup.children.length > 0) {
      const c = warningGroup.children[0];
      warningGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    for (const item of registry.all()) {
      if (item.deleted || !item.warnings?.length) continue;
      const hasErr = item.warnings.some((w) => w.level === 'error');
      const r = item.getRadius ? item.getRadius() : 1.0;
      const ring = makeGroundRing(hasErr ? '#ef4444' : '#f59e0b', 0.92, 1.08);
      poseRing(ring, item.x, item.z, r, item.onWater);
      warningGroup.add(ring);
    }
  }

  function updateHover(clientX, clientY) {
    const picked = pickAtClient(clientX, clientY);
    hoveredId = picked?.id || null;
    if (picked && !selectedIds.has(picked.id)) {
      const r = picked.item.getRadius ? picked.item.getRadius() : 1.0;
      poseRing(hoverRing, picked.item.x, picked.item.z, r * 1.04, picked.item.onWater);
      hoverRing.visible = true;
    } else {
      hoverRing.visible = false;
    }
    return picked;
  }

  function marqueeSelect(x0, y0, x1, y1, additive = false) {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    if (!additive) selectedIds.clear();
    const newlySelected = [];
    for (const item of registry.all()) {
      if (item.deleted || item.hidden || item.locked) continue;
      if (!enabledCategories.has(item.category)) continue;
      const elev = item.onWater ? waterLevel(item.x, item.z) : groundHeight(item.x, item.z);
      pointAt(item.x, item.z, elev + 0.5, _proj);
      _proj.project(camera);
      if (_proj.z < -1 || _proj.z > 1) continue;
      const sx = (_proj.x * 0.5 + 0.5) * innerWidth;
      const sy = (-_proj.y * 0.5 + 0.5) * innerHeight;
      if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
        selectedIds.add(item.id);
        newlySelected.push(item.id);
      }
    }
    refreshSelectionVisuals();
    return newlySelected;
  }

  return {
    enabledCategories,
    get selectedIds() { return [...selectedIds]; },
    get primaryId() {
      const arr = [...selectedIds];
      return arr.length ? arr[arr.length - 1] : null;
    },
    get hoveredId() { return hoveredId; },
    setVisible(v) {
      visualGroup.visible = Boolean(v);
      if (v) {
        invalidateTargets();
        refreshSelectionVisuals();
        refreshWarningVisuals();
      }
    },
    isCategoryEnabled(cat) { return enabledCategories.has(cat); },
    setCategoryEnabled(cat, on) {
      if (on) enabledCategories.add(cat);
      else enabledCategories.delete(cat);
      invalidateTargets();
    },
    clearSelection() {
      selectedIds.clear();
      refreshSelectionVisuals();
    },
    select(id, additive = false) {
      if (!id) {
        if (!additive) selectedIds.clear();
      } else if (additive) {
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
      } else {
        selectedIds.clear();
        selectedIds.add(id);
      }
      refreshSelectionVisuals();
    },
    setSelectionList(ids) {
      selectedIds.clear();
      for (const id of ids || []) {
        if (registry.get(id)) selectedIds.add(id);
      }
      refreshSelectionVisuals();
    },
    pickAtClient,
    updateHover,
    marqueeSelect,
    invalidateTargets,
    updateSelectionTransforms,
    refreshSelectionVisuals,
    refreshWarningVisuals,
  };
}
