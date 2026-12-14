import * as THREE from 'three';
import { roads, courts, bridges } from '../layout.js';
import { createEditableRegistry } from './registry.js';
import { createHistory } from './history.js';
import { validateAll } from './validator.js';
import {
  populateRegistry,
  persistItemTransform,
  spawnAddedObject,
  deleteAddedObject,
} from './adapters.js';
import { createEditorCamera } from './editor-camera.js';
import { createPicker } from './picker.js';
import { createSphericalGizmo } from './gizmo.js';
import { createThumbnailRenderer, makeAddedEntryFromTemplate } from './library.js';
import { createEditorUI } from './editor-ui.js';

const affectsPlanting = (item) => item.category === 'tree' || item.category === 'npc';

function normDeg(deg) {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (Math.abs(d + 180) < 1e-4) d = 180;
  return d;
}

export function createEditor({
  scene,
  camera,
  renderer,
  explorer,
  assets,
  dressing,
  interactions,
  getActors,
  store,
  onSyncColliders,
  showToast,
}) {
  const registry = createEditableRegistry();
  const history = createHistory(120);
  const camCtrl = createEditorCamera(scene, camera);
  const picker = createPicker(scene, camera, registry);
  const gizmo = createSphericalGizmo(scene, camera);
  const thumbs = createThumbnailRenderer();

  let active = false;
  let patrolPreview = false;
  let placingTemplate = null;
  let patrolEditNpcId = null;
  let brushDensity = 1.0;
  let valCycleIdx = 0;
  let flaggedList = [];
  let cachedBeforeExitSnapshot = null;
  let spaceHeld = false;
  let sliderSession = null;
  let hoverRafId = 0;
  let hoverClientX = 0;
  let hoverClientY = 0;

  const doc = document;
  const worldEl = doc.getElementById('world');

  function getDeps() {
    return { assets, dressing, interactions, actors: getActors(), registry, store };
  }

  function snapshotTransform(it) {
    return {
      x: it.x,
      z: it.z,
      yaw: it.yaw || 0,
      scale: it.scale || 1,
      elevOff: it.elevOff || 0,
    };
  }

  function buildValidationContext() {
    const modelMeta = assets.info?.models || {};
    const buildingItems = registry
      .byCategory('building')
      .filter((b) => !b.deleted)
      .map((b) => ({
        editId: b.id,
        id: b.modelId,
        key: b.assetKey,
        assetKey: b.assetKey,
        x: b.x,
        z: b.z,
        yaw: b.yaw,
        scale: b.scale,
      }));
    return { buildings: buildingItems, roads, courts, bridges, modelMeta };
  }

  function revalidate() {
    const ctx = buildValidationContext();
    const res = validateAll(registry.all(), ctx);
    flaggedList = res.flagged;
    ui.setValidationUI(res.warnings, res.errors);
    picker.refreshWarningVisuals();
    refreshPatrolVisual();
    return res;
  }

  function syncGizmoToSelection() {
    const ids = picker.selectedIds.filter((id) => {
      const it = registry.get(id);
      return it && !it.deleted;
    });
    if (!ids.length) {
      gizmo.updateVisibility(false);
      return;
    }
    let sx = 0;
    let sz = 0;
    let count = 0;
    let showY = false;
    let singleYaw = 0;
    let singleElev = 0;
    let singleWater = false;
    let maxRadius = 1.0;
    for (const id of ids) {
      const it = registry.get(id);
      sx += it.x;
      sz += it.z;
      count++;
      if (!it.groundLocked) showY = true;
      const r = it.getRadius ? it.getRadius() : 1.0;
      if (r > maxRadius) maxRadius = r;
      if (ids.length === 1) {
        singleYaw = it.yaw || 0;
        singleElev = it.elevOff || 0;
        singleWater = it.onWater;
      }
    }
    gizmo.updateVisibility(true, showY);
    if (gizmo.mode === 'translate' || gizmo.mode === 'rotate' || gizmo.mode === 'scale') {
      gizmo.poseAt(sx / count, sz / count, singleYaw, singleElev, singleWater, maxRadius);
    }
  }

  function refreshPatrolVisual() {
    const pid = patrolEditNpcId || picker.primaryId;
    const item = pid ? registry.get(pid) : null;
    if (item && item.category === 'npc' && item.patrol?.mode === 'path' && !item.deleted) {
      gizmo.renderPatrolPath(item, buildValidationContext());
    } else {
      gizmo.renderPatrolPath(null);
    }
  }

  function syncCameraUI() {
    ui.setCameraUI(camCtrl.mode, camCtrl.overlayVisible, camCtrl.birdTilted, camCtrl.flySpeed);
  }

  function refreshAllUI() {
    const selectedItems = picker.selectedIds.map((id) => registry.get(id)).filter((it) => it && !it.deleted);
    ui.renderCategoryFilters(picker.enabledCategories);
    ui.renderOutliner(registry.all(), picker.selectedIds, picker.enabledCategories);
    ui.renderInspector(selectedItems, Boolean(patrolEditNpcId));
    ui.renderQuickBar(selectedItems, gizmo.mode, gizmo.mode === 'brush' || Boolean(patrolEditNpcId));
    ui.setSourceLabel(store.sourceType, store.isDirty);
    ui.setHistoryUI(history.canUndo, history.canRedo);
    ui.setToolUI(gizmo.mode);
    picker.invalidateTargets();
    syncGizmoToSelection();
    picker.refreshSelectionVisuals();
    refreshPatrolVisual();
  }

  function applyItemPatch(id, patch, commit = true, pushUndo = true, label = '修改属性') {
    const item = registry.get(id);
    if (!item) return;
    const before = {
      x: item.x,
      z: item.z,
      yaw: item.yaw,
      scale: item.scale,
      elevOff: item.elevOff,
      groundLocked: item.groundLocked,
      onWater: item.onWater,
      deleted: item.deleted,
      name: item.name,
      lines: item.lines ? [...item.lines] : undefined,
      patrol: item.patrol ? JSON.parse(JSON.stringify(item.patrol)) : undefined,
    };
    Object.assign(item, patch);
    item.applyVisual?.(commit);
    if (commit) persistItemTransform(item, store);
    if (pushUndo && commit) {
      const after = {
        x: item.x,
        z: item.z,
        yaw: item.yaw,
        scale: item.scale,
        elevOff: item.elevOff,
        groundLocked: item.groundLocked,
        onWater: item.onWater,
        deleted: item.deleted,
        name: item.name,
        lines: item.lines ? [...item.lines] : undefined,
        patrol: item.patrol ? JSON.parse(JSON.stringify(item.patrol)) : undefined,
      };
      history.push({
        label,
        undo() {
          Object.assign(item, before);
          item.applyVisual?.(true);
          persistItemTransform(item, store);
          if (affectsPlanting(item)) dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
          revalidate();
          refreshAllUI();
        },
        redo() {
          Object.assign(item, after);
          item.applyVisual?.(true);
          persistItemTransform(item, store);
          if (affectsPlanting(item)) dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
          revalidate();
          refreshAllUI();
        },
      });
    }
    if (commit) {
      if (affectsPlanting(item)) dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
      revalidate();
      refreshAllUI();
    }
  }

  function commitBatchTransform(records, label) {
    const changed = records.some(
      (c) =>
        Math.abs(c.before.x - c.after.x) > 1e-4 ||
        Math.abs(c.before.z - c.after.z) > 1e-4 ||
        Math.abs(c.before.yaw - c.after.yaw) > 1e-4 ||
        Math.abs(c.before.scale - c.after.scale) > 1e-4 ||
        Math.abs(c.before.elevOff - c.after.elevOff) > 1e-4,
    );
    if (!changed) return;
    const applyList = (key) => {
      for (const c of records) {
        Object.assign(c.item, c[key]);
        c.item.applyVisual?.(true);
        persistItemTransform(c.item, store);
      }
      if (records.some((c) => affectsPlanting(c.item))) {
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
      }
      revalidate();
      refreshAllUI();
    };
    applyList('after');
    history.push({ label, undo: () => applyList('before'), redo: () => applyList('after') });
  }

  function getSelectedValidItems() {
    return picker.selectedIds.map((id) => registry.get(id)).filter((it) => it && !it.deleted);
  }

  function rotateSelectionBy(deltaDeg) {
    const items = getSelectedValidItems();
    if (!items.length) return;
    const dRad = (deltaDeg * Math.PI) / 180;
    let px = 0;
    let pz = 0;
    for (const it of items) { px += it.x; pz += it.z; }
    px /= items.length;
    pz /= items.length;
    const cosA = Math.cos(dRad);
    const sinA = Math.sin(dRad);
    const records = items.map((it) => {
      const before = snapshotTransform(it);
      const ox = before.x - px;
      const oz = before.z - pz;
      const after = {
        ...before,
        x: items.length > 1 ? Math.max(-140, Math.min(140, px + ox * cosA + oz * sinA)) : before.x,
        z: items.length > 1 ? Math.max(-140, Math.min(140, pz - ox * sinA + oz * cosA)) : before.z,
        yaw: before.yaw + dRad,
      };
      return { item: it, before, after };
    });
    commitBatchTransform(records, `旋转 ${deltaDeg > 0 ? '+' : ''}${deltaDeg}°`);
  }

  function setSelectionYawDeg(deg) {
    const items = getSelectedValidItems();
    if (!items.length) return;
    const targetRad = (deg * Math.PI) / 180;
    const records = items.map((it) => {
      const before = snapshotTransform(it);
      return { item: it, before, after: { ...before, yaw: targetRad } };
    });
    commitBatchTransform(records, `设置朝向 ${deg}°`);
  }

  function scaleSelectionByFactor(factor) {
    const items = getSelectedValidItems();
    if (!items.length) return;
    const records = items.map((it) => {
      const before = snapshotTransform(it);
      const nextScale = Number(Math.max(0.2, Math.min(5.0, before.scale * factor)).toFixed(3));
      return { item: it, before, after: { ...before, scale: nextScale } };
    });
    commitBatchTransform(records, factor >= 1 ? '放大物体' : '缩小物体');
  }

  function setSelectionScale(scaleVal) {
    const items = getSelectedValidItems();
    if (!items.length) return;
    const clamped = Number(Math.max(0.2, Math.min(5.0, scaleVal)).toFixed(3));
    const records = items.map((it) => {
      const before = snapshotTransform(it);
      return { item: it, before, after: { ...before, scale: clamped } };
    });
    commitBatchTransform(records, `设置缩放 ${clamped}×`);
  }

  function deleteItems(ids) {
    const valid = ids.map((id) => registry.get(id)).filter((it) => it && !it.deleted);
    if (!valid.length) return;
    const snapshot = valid.map((it) => ({
      id: it.id,
      isAdded: it.isAdded,
      affectsPlanting: affectsPlanting(it),
      addedCopy: it.isAdded ? JSON.parse(JSON.stringify(store.getAdded(it.id))) : null,
      beforeDeleted: it.deleted,
    }));
    const runDelete = () => {
      for (const s of snapshot) {
        if (s.isAdded) {
          deleteAddedObject(s.id, getDeps());
        } else {
          const it = registry.get(s.id);
          if (it) {
            it.deleted = true;
            it.applyVisual?.(true);
            persistItemTransform(it, store);
          }
        }
      }
      picker.clearSelection();
      if (snapshot.some((s) => s.affectsPlanting)) {
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
      }
      revalidate();
      refreshAllUI();
    };
    const runRestore = () => {
      for (const s of snapshot) {
        if (s.isAdded && s.addedCopy) {
          spawnAddedObject(s.addedCopy, getDeps());
        } else {
          const it = registry.get(s.id);
          if (it) {
            it.deleted = s.beforeDeleted;
            it.applyVisual?.(true);
            persistItemTransform(it, store);
          }
        }
      }
      if (snapshot.some((s) => s.affectsPlanting)) {
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
      }
      revalidate();
      refreshAllUI();
    };
    runDelete();
    history.push({ label: '删除物体', undo: runRestore, redo: runDelete });
    showToast(`已删除 ${valid.length} 项（Ctrl+Z 可撤销）`, 1800);
  }

  function restoreDeletedItem(id) {
    const it = registry.get(id);
    if (!it || !it.deleted) return;
    applyItemPatch(id, { deleted: false }, true, true, '恢复已删物体');
    picker.select(id, false);
    refreshAllUI();
  }

  function spawnFromTemplate(tpl, x, z) {
    const entry = makeAddedEntryFromTemplate(tpl, x, z);
    const deps = getDeps();
    const item = spawnAddedObject(entry, deps);
    if (!item) return null;
    if (affectsPlanting(entry)) dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
    registry.indexPickTargets(item);
    picker.select(item.id, false);
    revalidate();
    refreshAllUI();
    history.push({
      label: `添加 ${entry.label}`,
      undo() {
        deleteAddedObject(entry.id, getDeps());
        if (affectsPlanting(entry)) dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
        picker.clearSelection();
        revalidate();
        refreshAllUI();
      },
      redo() {
        const it = spawnAddedObject(entry, getDeps());
        if (affectsPlanting(entry)) dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
        if (it) registry.indexPickTargets(it);
        picker.select(entry.id, false);
        revalidate();
        refreshAllUI();
      },
    });
    return item;
  }

  function duplicateSelection() {
    const ids = picker.selectedIds;
    if (!ids.length) return;
    const spawned = [];
    for (const id of ids) {
      const it = registry.get(id);
      if (!it || it.deleted) continue;
      const entry = {
        id: `dup:${it.category}:${Math.random().toString(36).slice(2, 6)}`,
        category: it.category,
        assetKey: it.assetKey,
        label: `${it.name} 副本`,
        x: Number((it.x + 1.1).toFixed(3)),
        z: Number((it.z + 1.1).toFixed(3)),
        yaw: it.yaw || 0,
        scale: it.scale || 1,
        elevOff: it.elevOff || 0,
        groundLocked: it.groundLocked !== false,
        onWater: it.onWater,
        treeKind: it.treeKind,
        covered: it.assetKey === 'boat:covered',
        name: it.name ? `${it.name} 副本` : undefined,
        lines: it.lines ? [...it.lines] : undefined,
      };
      const added = spawnAddedObject(entry, getDeps());
      if (added) {
        registry.indexPickTargets(added);
        spawned.push({ entry, item: added });
      }
    }
    if (!spawned.length) return;
    const refreshPlanting = () => {
      if (spawned.some((s) => affectsPlanting(s.entry))) {
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
      }
    };
    refreshPlanting();
    picker.setSelectionList(spawned.map((s) => s.item.id));
    revalidate();
    refreshAllUI();
    history.push({
      label: '复制物体',
      undo() {
        for (const s of spawned) deleteAddedObject(s.entry.id, getDeps());
        refreshPlanting();
        picker.clearSelection();
        revalidate();
        refreshAllUI();
      },
      redo() {
        for (const s of spawned) {
          const it = spawnAddedObject(s.entry, getDeps());
          if (it) registry.indexPickTargets(it);
        }
        refreshPlanting();
        picker.setSelectionList(spawned.map((s) => s.item.id));
        revalidate();
        refreshAllUI();
      },
    });
    showToast(`已复制 ${spawned.length} 个物体`, 1800);
  }

  function applyVegetationBrushOp(opObj) {
    const idx = store.pushVegetationOp(opObj);
    dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
    ui.setSourceLabel(store.sourceType, store.isDirty);
    history.push({
      label: opObj.op === 'erase' ? '擦除植被' : '重生成植被',
      undo() {
        store.removeVegetationOpAt(idx);
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
        ui.setSourceLabel(store.sourceType, store.isDirty);
      },
      redo() {
        store.pushVegetationOp(opObj);
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
        ui.setSourceLabel(store.sourceType, store.isDirty);
      },
    });
  }

  function clearGrassUnderSelection() {
    const ids = picker.selectedIds;
    if (!ids.length) return;
    const ops = [];
    for (const id of ids) {
      const it = registry.get(id);
      if (!it || it.deleted) continue;
      const r = Math.max(0.8, Math.min(6, (it.getRadius ? it.getRadius() : 1.0) * 1.15));
      ops.push({ op: 'erase', x: Number(it.x.toFixed(2)), z: Number(it.z.toFixed(2)), r: Number(r.toFixed(2)) });
    }
    if (!ops.length) return;
    const indices = ops.map((o) => store.pushVegetationOp(o));
    dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
    ui.setSourceLabel(store.sourceType, store.isDirty);
    history.push({
      label: '清理脚下植被',
      undo() {
        for (let i = indices.length - 1; i >= 0; i--) store.removeVegetationOpAt(indices[i]);
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
        ui.setSourceLabel(store.sourceType, store.isDirty);
      },
      redo() {
        for (const o of ops) store.pushVegetationOp(o);
        dressing.rebuildVegetation(assets.stats.footprints, store.getDoc().vegetation);
        ui.setSourceLabel(store.sourceType, store.isDirty);
      },
    });
    showToast(`已清理选中物体脚下植被`, 1800);
  }

  function resetSelectedItems() {
    const ids = picker.selectedIds.filter((id) => {
      const it = registry.get(id);
      return it && !it.isAdded;
    });
    if (!ids.length) return;
    const snaps = ids.map((id) => {
      const it = registry.get(id);
      return {
        id,
        before: { x: it.x, z: it.z, yaw: it.yaw, scale: it.scale, elevOff: it.elevOff, groundLocked: it.groundLocked, deleted: it.deleted, patrol: it.patrol ? JSON.parse(JSON.stringify(it.patrol)) : undefined },
        after: { ...(it.baseSpec || {}) },
      };
    });
    const run = (key) => {
      for (const s of snaps) {
        const it = registry.get(s.id);
        if (!it) continue;
        Object.assign(it, s[key]);
        it.applyVisual?.(true);
        persistItemTransform(it, store);
      }
      revalidate();
      refreshAllUI();
    };
    run('after');
    history.push({ label: '重置选中项', undo: () => run('before'), redo: () => run('after') });
    showToast(`已恢复默认位置与属性`, 1800);
  }

  function setActiveTool(nextTool) {
    patrolEditNpcId = null;
    if (nextTool !== 'place') placingTemplate = null;
    if (nextTool === 'brush') gizmo.setMode('brush');
    else if (nextTool === 'rotate' || nextTool === 'scale' || nextTool === 'translate') gizmo.setMode(nextTool);
    ui.setToolUI(gizmo.mode);
    const selectedItems = getSelectedValidItems();
    ui.renderQuickBar(selectedItems, gizmo.mode, gizmo.mode === 'brush' || Boolean(patrolEditNpcId));
    syncGizmoToSelection();
    if (ui.activeRightTab === 'library') {
      ui.renderLibrary(placingTemplate, (tpl) => thumbs.renderThumbnail(tpl, getDeps()));
    }
    refreshPatrolVisual();
  }

  const ui = createEditorUI({
    onRequestExit: requestExit,
    onConfirmExit(saveFirst) {
      exit(saveFirst);
    },
    onSetTool: setActiveTool,
    onToggleCamera() {
      camCtrl.toggleMode();
      syncCameraUI();
    },
    onZoomStep(dir) {
      camCtrl.zoomByStep(dir);
    },
    onResetNorth() {
      camCtrl.resetNorth();
      showToast('已重置正北朝向', 1200);
    },
    onToggleBirdTilt() {
      const state = camCtrl.toggleBirdTilt();
      syncCameraUI();
      showToast(state === 'top' ? '已切换为正俯视鸟瞰' : '已切换为斜俯立体鸟瞰', 1400);
    },
    onSetFlySpeed(val) {
      camCtrl.setFlySpeed(val);
      syncCameraUI();
    },
    onToggleOverlay() {
      camCtrl.setOverlayVisible(!camCtrl.overlayVisible);
      syncCameraUI();
    },
    onJumpView(vKey) {
      camCtrl.jumpToView(vKey);
      syncCameraUI();
    },
    onSetGridSnap(val) {
      gizmo.setGridSnap(val);
    },
    onTogglePatrolPreview() {
      patrolPreview = !patrolPreview;
      interactions.setPatrolPreview(patrolPreview);
      ui.setPatrolPreviewUI(patrolPreview);
      showToast(patrolPreview ? '巡逻预览已开启：观察 NPC 沿路径行走（按 P 暂停）' : '巡逻预览已暂停', 2000);
    },
    onSetBrushMode(m) {
      gizmo.setBrushMode(m);
    },
    onSetBrushRadius(r) {
      gizmo.setBrushRadius(r);
    },
    onSetBrushDensity(d) {
      brushDensity = Math.max(0.2, Math.min(2.5, Number(d) || 1));
    },
    onUndo() {
      const cmd = history.undo();
      if (cmd) showToast(`已撤销：${cmd.label}`, 1200);
    },
    onRedo() {
      const cmd = history.redo();
      if (cmd) showToast(`已重做：${cmd.label}`, 1200);
    },
    onCycleValidation() {
      if (!flaggedList.length) {
        showToast('当前场景无空间或贴地违规项 ✨', 1800);
        return;
      }
      const item = flaggedList[valCycleIdx % flaggedList.length];
      valCycleIdx++;
      picker.select(item.id, false);
      camCtrl.framePoint(item.x, item.z, Math.max(8, (item.getRadius?.() || 2) * 3.5));
      refreshAllUI();
      showToast(`${item.name}：${item.warnings[0]?.msg}`, 2600);
    },
    onSave() {
      const res = store.saveLocal();
      ui.setSourceLabel(store.sourceType, store.isDirty);
      if (res && res.ok === false) {
        showToast('本地存储空间不足，未能写入浏览器缓存，请点「导出」保存 edits.json！', 3800);
      } else {
        showToast('已保存地图修改到浏览器本地存储 (jinlin.edits.v1)', 2400);
      }
    },
    onExport() {
      const jsonStr = store.exportJson();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const a = doc.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'jinlin-edits.json';
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('已导出 jinlin-edits.json（放入 scene/village/edits.json 后打包即可内置生效）', 3200);
    },
    async onImport(text, fileName) {
      try {
        const docParsed = store.importJson(text);
        assets.applyEditsDoc(docParsed);
        dressing.applyEditsDoc(docParsed);
        interactions.applyEditsDoc(docParsed);
        getActors()?.applyEditsDoc?.(docParsed);
        populateRegistry(registry, getDeps());
        history.clear();
        picker.clearSelection();
        revalidate();
        refreshAllUI();
        showToast(`已导入「${fileName}」`, 2400);
      } catch (err) {
        showToast('导入失败：JSON 格式无效', 2600);
      }
    },
    onResetAll() {
      store.clearLocalAndReset();
      const cleanDoc = store.getDoc();
      assets.applyEditsDoc(cleanDoc);
      dressing.applyEditsDoc(cleanDoc);
      interactions.applyEditsDoc(cleanDoc);
      getActors()?.applyEditsDoc?.(cleanDoc);
      populateRegistry(registry, getDeps());
      history.clear();
      picker.clearSelection();
      revalidate();
      refreshAllUI();
      showToast('已清空所有编辑覆盖并恢复初始布局', 2400);
    },
    onToggleCategory(cat) {
      picker.setCategoryEnabled(cat, !picker.isCategoryEnabled(cat));
      refreshAllUI();
    },
    onOutlinerFilterChange() {
      refreshAllUI();
    },
    onSelectFromOutliner(id, additive) {
      picker.select(id, additive);
      const it = registry.get(id);
      if (it && !additive) {
        camCtrl.framePoint(it.x, it.z, Math.max(8, (it.getRadius?.() || 2) * 3.5));
      }
      refreshAllUI();
    },
    onToggleHide(id) {
      const it = registry.get(id);
      if (!it) return;
      it.hidden = !it.hidden;
      for (const obj of it.getPickTargets?.() || []) {
        if (obj && !obj.isInstancedMesh) obj.visible = !it.hidden && !it.deleted;
      }
      refreshAllUI();
    },
    onToggleLock(id) {
      const it = registry.get(id);
      if (!it) return;
      it.locked = !it.locked;
      refreshAllUI();
    },
    onRestoreDeleted: restoreDeletedItem,
    onNumericEdit(id, patch) {
      applyItemPatch(id, patch, true, true, '数值微调');
    },
    onSliderStart(id) {
      const it = registry.get(id);
      if (!it) return;
      sliderSession = { id, item: it, before: snapshotTransform(it) };
    },
    onSliderLive(id, patch) {
      const it = registry.get(id);
      if (!it) return;
      if (!sliderSession || sliderSession.id !== id) {
        sliderSession = { id, item: it, before: snapshotTransform(it) };
      }
      Object.assign(it, patch);
      it.applyVisual?.(false);
      syncGizmoToSelection();
      picker.updateSelectionTransforms();
    },
    onSliderCommit(id, label = '变换物体') {
      const it = registry.get(id);
      if (!it) {
        sliderSession = null;
        return;
      }
      const sess = sliderSession && sliderSession.id === id ? sliderSession : null;
      sliderSession = null;
      if (sess) {
        commitBatchTransform([{ item: it, before: sess.before, after: snapshotTransform(it) }], label);
      } else {
        it.applyVisual?.(true);
        persistItemTransform(it, store);
        revalidate();
        refreshAllUI();
      }
    },
    onQuickRotate: rotateSelectionBy,
    onQuickSetYaw: setSelectionYawDeg,
    onQuickScaleFactor: scaleSelectionByFactor,
    onQuickSetScale: setSelectionScale,
    onFrameSelected() {
      const it = picker.primaryId ? registry.get(picker.primaryId) : null;
      if (it) camCtrl.framePoint(it.x, it.z, Math.max(8, (it.getRadius?.() || 2) * 3.6));
    },
    onDuplicateSelected: duplicateSelection,
    onClearGrassUnderSelection: clearGrassUnderSelection,
    onResetSelected: resetSelectedItems,
    onDeleteSelected() {
      deleteItems(picker.selectedIds);
    },
    onPatrolChange(id, nextPatrol) {
      const it = registry.get(id);
      if (!it) return;
      if (nextPatrol.mode !== 'path' && patrolEditNpcId === id) {
        patrolEditNpcId = null;
        gizmo.setMode('translate');
      }
      applyItemPatch(id, { patrol: nextPatrol }, true, true, '修改巡逻路径');
    },
    onTogglePatrolDraw(id) {
      if (patrolEditNpcId === id) {
        patrolEditNpcId = null;
        gizmo.setMode('translate');
      } else {
        patrolEditNpcId = id;
        gizmo.setMode('patrol');
        showToast('已进入路径绘制：在地面点击添点，拖动圆盘调位置，右键删除点', 3000);
      }
      refreshAllUI();
    },
    onLibraryOpen() {
      ui.renderLibrary(placingTemplate, (tpl) => thumbs.renderThumbnail(tpl, getDeps()));
    },
    onLibrarySearchChange() {
      ui.renderLibrary(placingTemplate, (tpl) => thumbs.renderThumbnail(tpl, getDeps()));
    },
    onPickLibraryTemplate(tpl) {
      if (placingTemplate?.assetKey === tpl.assetKey && placingTemplate?.category === tpl.category) {
        placingTemplate = null;
      } else {
        placingTemplate = tpl;
        showToast(`已选中「${tpl.label}」，请点击地面或水面放置（Esc 退出摆放）`, 2400);
      }
      ui.renderLibrary(placingTemplate, (t) => thumbs.renderThumbnail(t, getDeps()));
    },
  });
  history.onChange(({ canUndo, canRedo }) => ui.setHistoryUI(canUndo, canRedo));

  // Pointer & Drag State Machine
  let dragState = null;

  worldEl.addEventListener('contextmenu', (e) => {
    if (!active) return;
    e.preventDefault();
    if (patrolEditNpcId) {
      const h = gizmo.pickHandle(e.clientX, e.clientY);
      if (h?.type === 'waypoint') {
        const it = registry.get(patrolEditNpcId);
        if (it?.patrol?.points) {
          const pts = it.patrol.points.filter((_, j) => j !== h.index);
          applyItemPatch(it.id, { patrol: { ...it.patrol, points: pts } }, true, true, '删除路径点');
        }
      }
    }
  });

  // Double-click any 3D object (or ground spot) to smoothly frame it
  worldEl.addEventListener('dblclick', (e) => {
    if (!active) return;
    if (e.target !== worldEl && !worldEl.contains(e.target)) return;
    if (gizmo.mode === 'brush' || patrolEditNpcId || placingTemplate) return;
    const picked = picker.pickAtClient(e.clientX, e.clientY);
    if (picked?.item) {
      picker.select(picked.id, false);
      const it = picked.item;
      camCtrl.framePoint(it.x, it.z, Math.max(7, (it.getRadius?.() || 1.8) * 3.4));
      refreshAllUI();
      return;
    }
    const gHit = gizmo.raycastGlobeGround(e.clientX, e.clientY);
    if (gHit) {
      camCtrl.framePoint(gHit.x, gHit.z, 14);
    }
  });

  worldEl.addEventListener('pointerdown', (e) => {
    if (!active) return;
    if (e.target !== worldEl && !worldEl.contains(e.target)) return;

    // Middle mouse button OR Space + Left button -> Smooth Pan (in both Observer & Bird's-eye)
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      dragState = { type: 'pan', lastX: e.clientX, lastY: e.clientY };
      worldEl.setPointerCapture?.(e.pointerId);
      return;
    }

    // Right mouse button -> Camera Orbit / Look (in both modes)
    if (e.button === 2) {
      dragState = { type: 'orbit', lastX: e.clientX, lastY: e.clientY };
      worldEl.setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;

    // 1. Place Library Template Mode
    if (placingTemplate) {
      const gHit = gizmo.raycastGlobeGround(e.clientX, e.clientY);
      if (gHit) {
        spawnFromTemplate(placingTemplate, gHit.x, gHit.z);
      }
      return;
    }

    // 2. Vegetation Brush Mode
    if (gizmo.mode === 'brush') {
      const gHit = gizmo.updateBrushAtClient(e.clientX, e.clientY);
      if (gHit) {
        dragState = { type: 'brush', lastStampX: gHit.x, lastStampZ: gHit.z };
        applyVegetationBrushOp({
          op: gizmo.brushMode,
          x: Number(gHit.x.toFixed(2)),
          z: Number(gHit.z.toFixed(2)),
          r: gizmo.brushRadius,
          density: brushDensity,
          seed: Math.floor(Math.random() * 9000 + 100),
        });
        worldEl.setPointerCapture?.(e.pointerId);
      }
      return;
    }

    // 3. Patrol Waypoint Mode
    if (patrolEditNpcId) {
      const it = registry.get(patrolEditNpcId);
      const handle = gizmo.pickHandle(e.clientX, e.clientY);
      if (handle?.type === 'waypoint' && it) {
        dragState = {
          type: 'waypoint',
          npcId: patrolEditNpcId,
          index: handle.index,
          beforePatrol: JSON.parse(JSON.stringify(it.patrol)),
        };
        worldEl.setPointerCapture?.(e.pointerId);
        return;
      }
      const gHit = gizmo.raycastGlobeGround(e.clientX, e.clientY);
      if (gHit && it?.patrol) {
        const nextPts = [...(it.patrol.points || []), { x: Number(gHit.x.toFixed(2)), z: Number(gHit.z.toFixed(2)), wait: 1.5 }];
        applyItemPatch(it.id, { patrol: { ...it.patrol, points: nextPts } }, true, true, '添加巡逻点');
        return;
      }
    }

    // 4. Gizmo Handle Check (translate / rotate / scale)
    const handle = gizmo.pickHandle(e.clientX, e.clientY);
    if (handle && picker.selectedIds.length) {
      const items = getSelectedValidItems();
      if (items.length) {
        let px = 0;
        let pz = 0;
        for (const it of items) { px += it.x; pz += it.z; }
        px /= items.length;
        pz /= items.length;
        const startGround = gizmo.intersectTangentPlane(e.clientX, e.clientY, px, pz, items[0].elevOff || 0);
        dragState = {
          type: 'gizmo',
          handle: handle.type,
          pivotX: px,
          pivotZ: pz,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startHitX: startGround?.x ?? px,
          startHitZ: startGround?.z ?? pz,
          items: items.map((it) => ({
            id: it.id,
            item: it,
            before: snapshotTransform(it),
          })),
        };
        worldEl.setPointerCapture?.(e.pointerId);
        return;
      }
    }

    // 5. Shift + Drag Marquee Box Select (on empty space in any view)
    const picked = picker.pickAtClient(e.clientX, e.clientY);
    if (e.shiftKey && !picked) {
      dragState = { type: 'marquee', startX: e.clientX, startY: e.clientY, curX: e.clientX, curY: e.clientY, additive: true };
      ui.setMarqueeRect(e.clientX, e.clientY, e.clientX, e.clientY, true);
      worldEl.setPointerCapture?.(e.pointerId);
      return;
    }

    // Alt + Left drag on empty space -> Orbit camera
    if (e.altKey && !picked) {
      dragState = { type: 'orbit', lastX: e.clientX, lastY: e.clientY };
      worldEl.setPointerCapture?.(e.pointerId);
      return;
    }

    // 6. Pick object (Direct mode-aware drag: Move / Rotate / Scale!)
    if (picked) {
      const already = picker.selectedIds.includes(picked.id);
      if (e.shiftKey) {
        picker.select(picked.id, true);
        refreshAllUI();
        return;
      }
      if (!already) {
        picker.select(picked.id, false);
        refreshAllUI();
      }
      const items = getSelectedValidItems();
      if (items.length) {
        let px = 0;
        let pz = 0;
        for (const it of items) { px += it.x; pz += it.z; }
        px /= items.length;
        pz /= items.length;
        const startGround = gizmo.intersectTangentPlane(e.clientX, e.clientY, px, pz, 0);
        dragState = {
          type: 'directPending',
          altIndependent: e.altKey,
          pivotX: px,
          pivotZ: pz,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startHitX: startGround?.x ?? px,
          startHitZ: startGround?.z ?? pz,
          items: items.map((it) => ({
            id: it.id,
            item: it,
            before: snapshotTransform(it),
          })),
        };
        worldEl.setPointerCapture?.(e.pointerId);
      }
      return;
    }

    // 7. Empty click/drag:
    // - Bird's-eye: Left-drag pans map smoothly; short click clears selection
    // - Observer: Left-drag smoothly looks around; short click clears selection
    dragState = {
      type: camCtrl.mode === 'birdseye' ? 'panOrClear' : 'orbitOrClear',
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    worldEl.setPointerCapture?.(e.pointerId);
  });

  worldEl.addEventListener('pointermove', (e) => {
    if (!active) return;
    if (gizmo.mode === 'brush' && !dragState) {
      gizmo.updateBrushAtClient(e.clientX, e.clientY);
    }
    if (!dragState) {
      hoverClientX = e.clientX;
      hoverClientY = e.clientY;
      if (!hoverRafId) {
        hoverRafId = requestAnimationFrame(() => {
          hoverRafId = 0;
          if (active && !dragState) picker.updateHover(hoverClientX, hoverClientY);
        });
      }
      return;
    }

    if (dragState.type === 'pan') {
      camCtrl.panByPixels(e.clientX - dragState.lastX, e.clientY - dragState.lastY);
      dragState.lastX = e.clientX;
      dragState.lastY = e.clientY;
      return;
    }

    if (dragState.type === 'orbit') {
      camCtrl.orbitByPixels(e.clientX - dragState.lastX, e.clientY - dragState.lastY);
      dragState.lastX = e.clientX;
      dragState.lastY = e.clientY;
      return;
    }

    if (dragState.type === 'panOrClear') {
      const d = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (d > 4) dragState.moved = true;
      if (dragState.moved) {
        camCtrl.panByPixels(e.clientX - dragState.lastX, e.clientY - dragState.lastY);
        dragState.lastX = e.clientX;
        dragState.lastY = e.clientY;
      }
      return;
    }

    if (dragState.type === 'orbitOrClear') {
      const d = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (d > 4) dragState.moved = true;
      if (dragState.moved) {
        camCtrl.orbitByPixels(e.clientX - dragState.lastX, e.clientY - dragState.lastY);
        dragState.lastX = e.clientX;
        dragState.lastY = e.clientY;
      }
      return;
    }

    if (dragState.type === 'marquee') {
      dragState.curX = e.clientX;
      dragState.curY = e.clientY;
      ui.setMarqueeRect(dragState.startX, dragState.startY, e.clientX, e.clientY, true);
      return;
    }

    if (dragState.type === 'brush') {
      const gHit = gizmo.updateBrushAtClient(e.clientX, e.clientY);
      if (gHit && Math.hypot(gHit.x - dragState.lastStampX, gHit.z - dragState.lastStampZ) >= gizmo.brushRadius * 0.55) {
        dragState.lastStampX = gHit.x;
        dragState.lastStampZ = gHit.z;
        applyVegetationBrushOp({
          op: gizmo.brushMode,
          x: Number(gHit.x.toFixed(2)),
          z: Number(gHit.z.toFixed(2)),
          r: gizmo.brushRadius,
          density: brushDensity,
          seed: Math.floor(Math.random() * 9000 + 100),
        });
      }
      return;
    }

    if (dragState.type === 'waypoint') {
      const gHit = gizmo.raycastGlobeGround(e.clientX, e.clientY);
      const it = registry.get(dragState.npcId);
      if (gHit && it?.patrol?.points?.[dragState.index]) {
        it.patrol.points[dragState.index].x = Number(gHit.x.toFixed(2));
        it.patrol.points[dragState.index].z = Number(gHit.z.toFixed(2));
        gizmo.renderPatrolPath(it, buildValidationContext());
      }
      return;
    }

    // Mode-aware direct object drag: Move / Rotate / Scale!
    if (dragState.type === 'directPending') {
      if (Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) > 5) {
        dragState.type = 'gizmo';
        if (gizmo.mode === 'rotate') dragState.handle = 'rotYaw';
        else if (gizmo.mode === 'scale') dragState.handle = 'scaleUniform';
        else dragState.handle = 'moveXZ';
      } else {
        return;
      }
    }

    if (dragState.type === 'gizmo') {
      const { handle, pivotX, pivotZ } = dragState;
      if (handle === 'moveXZ' || handle === 'moveX' || handle === 'moveZ') {
        const hit = gizmo.intersectTangentPlane(e.clientX, e.clientY, pivotX, pivotZ, 0);
        if (!hit) return;
        let dx = hit.x - dragState.startHitX;
        let dz = hit.z - dragState.startHitZ;
        if (handle === 'moveX') dz = 0;
        if (handle === 'moveZ') dx = 0;
        const snap = gizmo.gridSnap;
        for (const rec of dragState.items) {
          let nx = rec.before.x + dx;
          let nz = rec.before.z + dz;
          if (snap > 0) {
            nx = Math.round(nx / snap) * snap;
            nz = Math.round(nz / snap) * snap;
          }
          rec.item.x = Math.max(-140, Math.min(140, nx));
          rec.item.z = Math.max(-140, Math.min(140, nz));
          rec.item.applyVisual?.(false, { altIndependent: dragState.altIndependent });
        }
        const first = dragState.items[0]?.item;
        if (first) {
          ui.setDragBadge(`位置 (${first.x.toFixed(1)}, ${first.z.toFixed(1)})`, e.clientX, e.clientY, true);
        }
      } else if (handle === 'moveY') {
        const dy = dragState.startClientY - e.clientY;
        for (const rec of dragState.items) {
          rec.item.elevOff = Number((rec.before.elevOff + dy * 0.025).toFixed(3));
          rec.item.applyVisual?.(false);
        }
        const first = dragState.items[0]?.item;
        if (first) {
          ui.setDragBadge(`高度偏移 ${first.elevOff >= 0 ? '+' : ''}${first.elevOff.toFixed(2)}m`, e.clientX, e.clientY, true);
        }
      } else if (handle === 'rotYaw') {
        // Smooth, singularity-free horizontal screen drag (no atan2 ±180° jumps!)
        let dYaw = (e.clientX - dragState.startClientX) * 0.012;
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          const step = (15 * Math.PI) / 180;
          dYaw = Math.round(dYaw / step) * step;
        }
        const cosA = Math.cos(dYaw);
        const sinA = Math.sin(dYaw);
        for (const rec of dragState.items) {
          if (dragState.items.length > 1) {
            const ox = rec.before.x - pivotX;
            const oz = rec.before.z - pivotZ;
            rec.item.x = Math.max(-140, Math.min(140, pivotX + ox * cosA + oz * sinA));
            rec.item.z = Math.max(-140, Math.min(140, pivotZ - ox * sinA + oz * cosA));
          }
          rec.item.yaw = rec.before.yaw + dYaw;
          rec.item.applyVisual?.(false, { altIndependent: dragState.altIndependent });
        }
        const deltaDeg = Math.round((dYaw * 180) / Math.PI);
        const first = dragState.items[0]?.item;
        const absDeg = first ? Math.round(normDeg(((first.yaw || 0) * 180) / Math.PI)) : 0;
        const badgeText = dragState.items.length === 1
          ? `旋转 ${deltaDeg >= 0 ? '+' : ''}${deltaDeg}°（朝向 ${absDeg}°）`
          : `批量旋转 ${deltaDeg >= 0 ? '+' : ''}${deltaDeg}°`;
        ui.setDragBadge(badgeText, e.clientX, e.clientY, true);
      } else if (handle === 'scaleUniform') {
        // Drag right OR up to enlarge; drag left OR down to shrink
        const deltaPx = (e.clientX - dragState.startClientX) + (dragState.startClientY - e.clientY);
        const factor = Math.exp(deltaPx * 0.0055);
        for (const rec of dragState.items) {
          let ns = Math.max(0.2, Math.min(5.0, rec.before.scale * factor));
          if (e.ctrlKey || e.metaKey || e.shiftKey) ns = Math.round(ns * 10) / 10;
          rec.item.scale = Math.max(0.2, Math.min(5.0, ns));
          rec.item.applyVisual?.(false);
        }
        const first = dragState.items[0]?.item;
        const badgeText = dragState.items.length === 1 && first
          ? `缩放 ${first.scale.toFixed(2)}×`
          : `批量缩放 ×${factor.toFixed(2)}`;
        ui.setDragBadge(badgeText, e.clientX, e.clientY, true);
      }
      syncGizmoToSelection();
      picker.updateSelectionTransforms();
    }
  });

  function finishDrag(e) {
    if (!active || !dragState) return;
    try { worldEl.releasePointerCapture?.(e.pointerId); } catch {}
    const d = dragState;
    dragState = null;
    ui.setDragBadge('', 0, 0, false);

    if ((d.type === 'panOrClear' || d.type === 'orbitOrClear') && !d.moved) {
      picker.clearSelection();
      refreshAllUI();
      return;
    }
    if (d.type === 'marquee') {
      ui.setMarqueeRect(0, 0, 0, 0, false);
      picker.marqueeSelect(d.startX, d.startY, d.curX, d.curY, d.additive);
      refreshAllUI();
      return;
    }
    if (d.type === 'waypoint') {
      const it = registry.get(d.npcId);
      if (it) {
        const afterPatrol = JSON.parse(JSON.stringify(it.patrol));
        const beforePatrol = d.beforePatrol;
        it.applyVisual?.(true);
        persistItemTransform(it, store);
        history.push({
          label: '调整巡逻路径点',
          undo() { it.patrol = beforePatrol; it.applyVisual?.(true); persistItemTransform(it, store); revalidate(); refreshAllUI(); },
          redo() { it.patrol = afterPatrol; it.applyVisual?.(true); persistItemTransform(it, store); revalidate(); refreshAllUI(); },
        });
        revalidate();
        refreshAllUI();
      }
      return;
    }
    if (d.type === 'gizmo') {
      const labelMap = {
        rotYaw: '旋转物体',
        scaleUniform: '缩放物体',
        moveY: '调整高度',
      };
      const committed = d.items.map((rec) => ({
        item: rec.item,
        before: rec.before,
        after: snapshotTransform(rec.item),
      }));
      commitBatchTransform(committed, labelMap[d.handle] || '移动物体');
    }
  }

  worldEl.addEventListener('pointerup', finishDrag);
  worldEl.addEventListener('pointercancel', finishDrag);

  worldEl.addEventListener(
    'wheel',
    (e) => {
      if (!active) return;
      e.preventDefault();
      e.stopPropagation();
      const groundHit = camCtrl.mode === 'birdseye' ? gizmo.raycastGlobeGround(e.clientX, e.clientY) : null;
      camCtrl.onWheel(e.deltaY, groundHit);
    },
    { passive: false, capture: true },
  );

  // Drag & drop from Library onto 3D viewport
  worldEl.addEventListener('dragover', (e) => {
    if (active) e.preventDefault();
  });
  worldEl.addEventListener('drop', (e) => {
    if (!active) return;
    const raw = e.dataTransfer?.getData('application/x-jinlin-asset');
    if (!raw) return;
    e.preventDefault();
    try {
      const tpl = JSON.parse(raw);
      const hit = gizmo.raycastGlobeGround(e.clientX, e.clientY);
      if (hit) spawnFromTemplate(tpl, hit.x, hit.z);
    } catch {}
  });

  // Keyboard shortcuts
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        e.preventDefault();
        e.stopPropagation();
        if (active) requestExit();
        else enter();
        return;
      }
      if (!active) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        if (e.code === 'Escape') e.target.blur();
        return;
      }

      if (e.code === 'Space') {
        spaceHeld = true;
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Movement keys passed cleanly to editor camera (never conflicts with tool shortcuts!)
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        camCtrl.setKey(e.code, true);
        e.stopPropagation();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          const cmd = history.redo();
          if (cmd) showToast(`已重做：${cmd.label}`, 1200);
        } else {
          const cmd = history.undo();
          if (cmd) showToast(`已撤销：${cmd.label}`, 1200);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        e.stopPropagation();
        const res = store.saveLocal();
        ui.setSourceLabel(store.sourceType, store.isDirty);
        showToast(res?.ok === false ? '本地存储空间已满，请点「导出」保存！' : '已保存地图修改到浏览器本地存储', 2600);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
        e.preventDefault();
        e.stopPropagation();
        duplicateSelection();
        return;
      }
      if (e.altKey && e.code === 'KeyH') {
        e.preventDefault();
        for (const it of registry.all()) {
          if (it.hidden) {
            it.hidden = false;
            it.applyVisual?.(true);
          }
        }
        refreshAllUI();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      e.stopPropagation();
      if (e.code === 'Tab') {
        e.preventDefault();
        camCtrl.toggleMode();
        syncCameraUI();
      } else if (e.code === 'Digit1' || e.code === 'KeyG') {
        setActiveTool('translate');
      } else if (e.code === 'Digit2' || e.code === 'KeyR') {
        setActiveTool('rotate');
      } else if (e.code === 'Digit3' || e.code === 'KeyX') {
        setActiveTool('scale');
      } else if (e.code === 'Digit4' || e.code === 'KeyB') {
        setActiveTool('brush');
      } else if (e.code === 'KeyN') {
        camCtrl.resetNorth();
        showToast('已重置正北朝向', 1200);
      } else if (e.code === 'KeyL') {
        ui.switchRightTab('library');
        ui.renderLibrary(placingTemplate, (tpl) => thumbs.renderThumbnail(tpl, getDeps()));
      } else if (e.code === 'Comma') {
        rotateSelectionBy(-15);
      } else if (e.code === 'Period') {
        rotateSelectionBy(15);
      } else if (e.code === 'BracketLeft') {
        if (gizmo.mode === 'brush') {
          gizmo.setBrushRadius(gizmo.brushRadius - 0.5);
          ui.setBrushRadiusSlider(gizmo.brushRadius);
        } else {
          scaleSelectionByFactor(0.9);
        }
      } else if (e.code === 'BracketRight') {
        if (gizmo.mode === 'brush') {
          gizmo.setBrushRadius(gizmo.brushRadius + 0.5);
          ui.setBrushRadiusSlider(gizmo.brushRadius);
        } else {
          scaleSelectionByFactor(1.1);
        }
      } else if (e.code === 'KeyP') {
        patrolPreview = !patrolPreview;
        interactions.setPatrolPreview(patrolPreview);
        ui.setPatrolPreviewUI(patrolPreview);
      } else if (e.code === 'KeyF') {
        const it = picker.primaryId ? registry.get(picker.primaryId) : null;
        if (it) camCtrl.framePoint(it.x, it.z, Math.max(8, (it.getRadius?.() || 2) * 3.6));
      } else if (e.code === 'KeyH') {
        for (const id of picker.selectedIds) {
          const it = registry.get(id);
          if (it) {
            it.hidden = true;
            for (const obj of it.getPickTargets?.() || []) {
              if (obj && !obj.isInstancedMesh) obj.visible = false;
            }
          }
        }
        picker.clearSelection();
        refreshAllUI();
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        deleteItems(picker.selectedIds);
      } else if (e.code === 'Escape') {
        if (placingTemplate) {
          placingTemplate = null;
          ui.renderLibrary(null, (tpl) => thumbs.renderThumbnail(tpl, getDeps()));
        } else if (patrolEditNpcId) {
          patrolEditNpcId = null;
          gizmo.setMode('translate');
          refreshAllUI();
        } else if (gizmo.mode === 'brush') {
          setActiveTool('translate');
        } else {
          picker.clearSelection();
          refreshAllUI();
        }
      }
    },
    true,
  );

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') spaceHeld = false;
    camCtrl.setKey(e.code, false);
  });
  window.addEventListener('blur', () => {
    spaceHeld = false;
    camCtrl.clearKeys();
  });

  function enter() {
    if (active) return;
    active = true;
    spaceHeld = false;
    sliderSession = null;
    cachedBeforeExitSnapshot = JSON.stringify(store.getDoc());
    doc.body.dataset.editMode = 'true';
    explorer.setPaused(true);
    assets.enterEditMode();
    dressing.setEditMode(true);
    interactions.setEditMode(true);
    getActors()?.setEditMode?.(true);
    populateRegistry(registry, getDeps());
    camCtrl.enter(explorer.state.x || 2, explorer.state.z || 18);
    ui.setVisible(true);
    syncCameraUI();
    picker.setVisible(true);
    revalidate();
    refreshAllUI();
    showToast('已进入地图编辑模式（1移动 · 2旋转 · 3缩放 · Tab切鸟瞰 · 双击物体对焦）', 3800);
  }

  function exit(saveFirst = false) {
    if (!active) return;
    let savedOk = true;
    if (saveFirst) {
      const res = store.saveLocal();
      if (res && res.ok === false) savedOk = false;
    } else if (saveFirst === false && cachedBeforeExitSnapshot && store.isDirty) {
      const reverted = JSON.parse(cachedBeforeExitSnapshot);
      store.setDoc(reverted, false);
      assets.applyEditsDoc(reverted);
      dressing.applyEditsDoc(reverted);
      interactions.applyEditsDoc(reverted);
      getActors()?.applyEditsDoc?.(reverted);
    }
    spaceHeld = false;
    sliderSession = null;
    patrolPreview = false;
    placingTemplate = null;
    patrolEditNpcId = null;
    interactions.setPatrolPreview(false);
    ui.setPatrolPreviewUI(false);
    ui.setDragBadge('', 0, 0, false);
    gizmo.hideAll();
    picker.clearSelection();
    picker.setVisible(false);
    camCtrl.exit();
    ui.setVisible(false);
    thumbs.disposeRenderer?.();

    assets.exitEditMode();
    dressing.setEditMode(false);
    interactions.setEditMode(false);
    getActors()?.setEditMode?.(false);

    onSyncColliders?.();
    explorer.setPaused(false);
    doc.body.dataset.editMode = 'false';
    active = false;
    showToast(
      saveFirst
        ? savedOk
          ? '已保存并退出编辑模式，场景改动已生效'
          : '已退出编辑模式（存储空间不足，建议导出备份）'
        : '已退出编辑模式',
      2800,
    );
  }

  function requestExit() {
    if (!active) return;
    if (store.isDirty) ui.showExitConfirm();
    else exit(false);
  }

  return {
    get active() { return active; },
    get registry() { return registry; },
    get store() { return store; },
    get camCtrl() { return camCtrl; },
    enter,
    exit,
    requestExit,
    update(dt) {
      if (!active) return;
      camCtrl.update(dt);
    },
    toggle() {
      if (active) requestExit();
      else enter();
    },
    syncActorsLoaded() {
      if (!active) return;
      getActors()?.setEditMode?.(true);
      populateRegistry(registry, getDeps());
      revalidate();
      refreshAllUI();
    },
  };
}
