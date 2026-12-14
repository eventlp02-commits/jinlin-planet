import { COMPONENT_LABELS } from '../layout.js';
import { groundHeight, renderedGroundHeight, waterLevel, pointAt, directionAt } from '../terrain.js';

const TREE_NAMES = {
  banyan: '百年古榕',
  longan: '龙眼荔枝树',
  bamboo: '翠竹丛',
  banana: '岭南芭蕉',
};

export function populateRegistry(registry, { assets, dressing, interactions, actors, store }) {
  registry.clear();
  const ov = store.getDoc().overrides || {};

  // 1. Buildings & Components (assets.js)
  for (const rec of assets.records || []) {
    const o = ov[rec.editId] || {};
    registry.register({
      id: rec.editId,
      category: rec.category,
      name: rec.label,
      assetKey: rec.key,
      modelId: rec.orig.id,
      x: rec.site.x,
      z: rec.site.z,
      yaw: rec.site.yaw || 0,
      scale: rec.site.scale || 1,
      elevOff: rec.site.elevOff || 0,
      onWater: false,
      groundLocked: rec.site.groundLocked !== false,
      isAdded: Boolean(rec.isAdded),
      deleted: Boolean(rec.deleted),
      dirty: Boolean(o && Object.keys(o).length > 0),
      baseSpec: {
        x: rec.orig.x,
        z: rec.orig.z,
        yaw: rec.orig.yaw || 0,
        scale: rec.orig.scale || 1,
        elevOff: rec.orig.elevOff || 0,
        groundLocked: true,
      },
      getPickTargets() {
        if (this.deleted || this.hidden) return [];
        const m = assets.getPickTarget(this.id);
        return m ? [m] : [];
      },
      getRadius() {
        const meta = assets.info?.models?.[rec.key];
        if (!meta) return rec.category === 'building' ? 5.0 : 1.0;
        const [lo, hi] = meta.bounds;
        return Math.max(0.75, Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) * 0.45 * (this.scale || 1));
      },
      applyVisual(commit = true) {
        assets.setPlacementState(
          this.id,
          {
            x: this.x,
            z: this.z,
            yaw: this.yaw,
            scale: this.scale,
            elevOff: this.elevOff,
            groundLocked: this.groundLocked,
            deleted: this.deleted,
          },
          commit,
        );
      },
    });
  }

  // 2. Trees (dressing.js)
  for (const tr of dressing.treeRecords || []) {
    const o = ov[tr.editId] || {};
    registry.register({
      id: tr.editId,
      category: 'tree',
      name: `${TREE_NAMES[tr.kind] || '林木'} #${tr.index + 1}`,
      assetKey: `tree:${tr.kind}`,
      treeKind: tr.kind,
      x: tr.x,
      z: tr.z,
      yaw: tr.yaw || 0,
      scale: tr.scale || 1,
      elevOff: tr.elevOff || 0,
      onWater: false,
      groundLocked: tr.groundLocked !== false,
      isAdded: false,
      deleted: Boolean(tr.deleted),
      dirty: Boolean(o && Object.keys(o).length > 0),
      baseSpec: { x: tr.baseX, z: tr.baseZ, yaw: 0, scale: 1, elevOff: 0, groundLocked: true },
      getPickTargets() {
        return this.deleted || this.hidden ? [] : dressing.getTreePickTargets(this.id);
      },
      getRadius() {
        const kr = tr.kind === 'banyan' ? 2.8 : tr.kind === 'longan' ? 1.9 : 1.2;
        return kr * (this.scale || 1);
      },
      applyVisual() {
        dressing.setTreeState(this.id, {
          x: this.x,
          z: this.z,
          yaw: this.yaw,
          scale: this.scale,
          elevOff: this.elevOff,
          groundLocked: this.groundLocked,
          deleted: this.deleted,
        });
      },
    });
  }
  for (const [id, { rec }] of dressing.addedTrees || []) {
    registry.register({
      id,
      category: 'tree',
      name: rec.label || `新增${TREE_NAMES[rec.kind] || '树木'}`,
      assetKey: `tree:${rec.kind}`,
      treeKind: rec.kind,
      x: rec.x,
      z: rec.z,
      yaw: rec.yaw || 0,
      scale: rec.scale || 1,
      elevOff: rec.elevOff || 0,
      onWater: false,
      groundLocked: rec.groundLocked !== false,
      isAdded: true,
      deleted: Boolean(rec.deleted),
      dirty: true,
      getPickTargets() {
        return this.deleted || this.hidden ? [] : dressing.getTreePickTargets(this.id);
      },
      getRadius() {
        return (rec.kind === 'banyan' ? 2.6 : 1.6) * (this.scale || 1);
      },
      applyVisual() {
        dressing.setTreeState(this.id, {
          x: this.x,
          z: this.z,
          yaw: this.yaw,
          scale: this.scale,
          elevOff: this.elevOff,
          groundLocked: this.groundLocked,
          deleted: this.deleted,
        });
      },
    });
  }

  // 3. Boats (dressing.js)
  for (const b of dressing.boatRecords || []) {
    const s = b.state;
    const o = ov[s.editId] || {};
    registry.register({
      id: s.editId,
      category: 'boat',
      name: s.label || '木船',
      assetKey: s.covered ? 'boat:covered' : 'boat:open',
      x: s.x,
      z: s.z,
      yaw: s.yaw || 0,
      scale: s.scale || 1,
      elevOff: s.elevOff || 0,
      onWater: true,
      groundLocked: s.groundLocked !== false,
      isAdded: Boolean(s.isAdded),
      deleted: Boolean(s.deleted),
      dirty: Boolean(!s.isAdded && o && Object.keys(o).length > 0),
      getPickTargets() {
        return this.deleted || this.hidden ? [] : [b.mooring];
      },
      getRadius() {
        return 1.6 * (this.scale || 1);
      },
      applyVisual() {
        dressing.setBoatState(this.id, {
          x: this.x,
          z: this.z,
          yaw: this.yaw,
          scale: this.scale,
          elevOff: this.elevOff,
          groundLocked: this.groundLocked,
          deleted: this.deleted,
        });
      },
    });
  }

  // 4. 19 Abeto NPCs + dynamic NPCs (interactions.js)
  for (const v of interactions.villagerData || []) {
    if (!v.editId) continue;
    const o = ov[v.editId] || {};
    registry.register({
      id: v.editId,
      category: 'npc',
      name: v.name,
      role: v.role,
      assetKey: v.assetFile,
      x: v.homeX ?? v.x,
      z: v.homeZ ?? v.z,
      yaw: v.yaw ?? v.baseYaw ?? 0,
      scale: v.scale ?? 1,
      elevOff: v.elevOff ?? 0,
      onWater: false,
      groundLocked: v.groundLocked !== false,
      isAdded: Boolean(v.isAdded),
      deleted: Boolean(v.deleted),
      dirty: Boolean(!v.isAdded && o && Object.keys(o).length > 0),
      canWalk: Boolean(v.npc?.canPathPatrol),
      hasNativeWalk: Boolean(v.npc?.hasWalkClip),
      patrol: v.patrol,
      lines: v.lines,
      baseSpec: v.baseSpec,
      getPickTargets() {
        if (this.deleted || this.hidden) return [];
        const targets = [];
        if (v.npc?.root) targets.push(v.npc.root);
        if (v.propInfo?.holder) targets.push(v.propInfo.holder);
        return targets;
      },
      getRadius() {
        return 0.75 * (this.scale || 1);
      },
      applyVisual(_commit = true, opts = {}) {
        interactions.setNpcState(
          this.id,
          {
            x: this.x,
            z: this.z,
            yaw: this.yaw,
            scale: this.scale,
            elevOff: this.elevOff,
            groundLocked: this.groundLocked,
            deleted: this.deleted,
            patrol: this.patrol,
            name: this.name,
            lines: this.lines,
          },
          !opts.altIndependent,
        );
      },
    });
  }

  // 5. Farming Uncle, Props & Ecological Animals (actors.js)
  if (actors?.editableActors) {
    for (const a of actors.editableActors) {
      const o = ov[a.editId] || {};
      registry.register({
        id: a.editId,
        category: a.category,
        name: a.label,
        assetKey: a.assetKey,
        x: a.x,
        z: a.z,
        yaw: a.yaw || 0,
        scale: a.scale || 1,
        elevOff: a.elevOff || 0,
        onWater: Boolean(a.onWater),
        groundLocked: a.groundLocked !== false,
        isAdded: Boolean(a.isAdded),
        deleted: Boolean(a.deleted),
        dirty: Boolean(!a.isAdded && o && Object.keys(o).length > 0),
        canWalk: false,
        baseSpec: a.baseSpec,
        getPickTargets() {
          return this.deleted || this.hidden ? [] : [a.holder];
        },
        getRadius() {
          return (a.category === 'prop' ? 0.8 : 0.5) * (this.scale || 1);
        },
        applyVisual() {
          actors.setActorState(this.id, {
            x: this.x,
            z: this.z,
            yaw: this.yaw,
            scale: this.scale,
            elevOff: this.elevOff,
            groundLocked: this.groundLocked,
            deleted: this.deleted,
          });
        },
      });
    }
  }
}

export function persistItemTransform(item, store) {
  if (!item) return;
  if (item.isAdded) {
    store.updateAdded(item.id, {
      x: Number(item.x.toFixed(3)),
      z: Number(item.z.toFixed(3)),
      yaw: Number((item.yaw || 0).toFixed(4)),
      scale: Number((item.scale || 1).toFixed(3)),
      elevOff: Number((item.elevOff || 0).toFixed(3)),
      groundLocked: item.groundLocked !== false,
      deleted: Boolean(item.deleted),
      patrol: item.patrol,
      name: item.name,
      lines: item.lines,
    });
    item.dirty = true;
    return;
  }
  const b = item.baseSpec || {};
  const patch = {};
  if (Math.abs(item.x - (b.x ?? 0)) > 1e-3) patch.x = Number(item.x.toFixed(3));
  if (Math.abs(item.z - (b.z ?? 0)) > 1e-3) patch.z = Number(item.z.toFixed(3));
  if (Math.abs((item.yaw || 0) - (b.yaw ?? 0)) > 1e-4) patch.yaw = Number(item.yaw.toFixed(4));
  if (Math.abs((item.scale || 1) - (b.scale ?? 1)) > 1e-3) patch.scale = Number(item.scale.toFixed(3));
  if (Math.abs((item.elevOff || 0) - (b.elevOff ?? 0)) > 1e-3) patch.elevOff = Number(item.elevOff.toFixed(3));
  if ((item.groundLocked !== false) !== (b.groundLocked !== false)) patch.groundLocked = item.groundLocked !== false;
  if (item.deleted) patch.deleted = true;
  if (item.category === 'npc' && item.patrol) {
    if (JSON.stringify(item.patrol) !== JSON.stringify(b.patrol)) {
      patch.patrol = JSON.parse(JSON.stringify(item.patrol));
    }
  }
  store.clearOverride(item.id);
  if (Object.keys(patch).length > 0) {
    store.setOverride(item.id, patch);
    item.dirty = true;
  } else {
    item.dirty = false;
  }
}

export function spawnAddedObject(entry, { assets, dressing, interactions, actors, registry, store }) {
  store.addEntry(entry);
  if (entry.category === 'component' || entry.category === 'building') {
    const rec = assets.addDynamicPlacement(entry);
    if (!rec) return null;
    const item = registry.register({
      id: entry.id,
      category: entry.category,
      name: entry.label || COMPONENT_LABELS[entry.assetKey] || entry.assetKey,
      assetKey: entry.assetKey,
      x: rec.site.x,
      z: rec.site.z,
      yaw: rec.site.yaw || 0,
      scale: rec.site.scale || 1,
      elevOff: rec.site.elevOff || 0,
      groundLocked: rec.site.groundLocked !== false,
      onWater: false,
      isAdded: true,
      dirty: true,
      getPickTargets() {
        return this.deleted || this.hidden ? [] : [assets.getPickTarget(this.id)];
      },
      getRadius() {
        const meta = assets.info?.models?.[entry.assetKey];
        if (!meta) return 1.0;
        const [lo, hi] = meta.bounds;
        return Math.max(0.75, Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) * 0.45 * (this.scale || 1));
      },
      applyVisual(commit = true) {
        assets.setPlacementState(this.id, { x: this.x, z: this.z, yaw: this.yaw, scale: this.scale, elevOff: this.elevOff, groundLocked: this.groundLocked, deleted: this.deleted }, commit);
      },
    });
    return item;
  }
  if (entry.category === 'tree') {
    const { rec } = dressing.addDynamicTree(entry);
    return registry.register({
      id: entry.id,
      category: 'tree',
      name: rec.label,
      assetKey: `tree:${rec.kind}`,
      treeKind: rec.kind,
      x: rec.x,
      z: rec.z,
      yaw: rec.yaw || 0,
      scale: rec.scale || 1,
      elevOff: rec.elevOff || 0,
      groundLocked: true,
      onWater: false,
      isAdded: true,
      dirty: true,
      getPickTargets() {
        return this.deleted || this.hidden ? [] : dressing.getTreePickTargets(this.id);
      },
      getRadius() {
        return (rec.kind === 'banyan' ? 2.6 : 1.6) * (this.scale || 1);
      },
      applyVisual() {
        dressing.setTreeState(this.id, { x: this.x, z: this.z, yaw: this.yaw, scale: this.scale, elevOff: this.elevOff, groundLocked: this.groundLocked, deleted: this.deleted });
      },
    });
  }
  if (entry.category === 'boat') {
    const b = dressing.addDynamicBoat(entry);
    return registry.register({
      id: entry.id,
      category: 'boat',
      name: b.state.label,
      assetKey: b.state.covered ? 'boat:covered' : 'boat:open',
      x: b.state.x,
      z: b.state.z,
      yaw: b.state.yaw || 0,
      scale: b.state.scale || 1,
      elevOff: b.state.elevOff || 0,
      groundLocked: true,
      onWater: true,
      isAdded: true,
      dirty: true,
      getPickTargets() {
        return this.deleted || this.hidden ? [] : [b.mooring];
      },
      getRadius() {
        return 1.6 * (this.scale || 1);
      },
      applyVisual() {
        dressing.setBoatState(this.id, { x: this.x, z: this.z, yaw: this.yaw, scale: this.scale, elevOff: this.elevOff, groundLocked: this.groundLocked, deleted: this.deleted });
      },
    });
  }
  if (entry.category === 'npc') {
    const v = interactions.addDynamicNpc(entry);
    return registry.register({
      id: entry.id,
      category: 'npc',
      name: v.name,
      role: v.role,
      assetKey: v.assetFile,
      x: v.x,
      z: v.z,
      yaw: v.yaw || 0,
      scale: v.scale || 1,
      elevOff: v.elevOff || 0,
      groundLocked: true,
      onWater: false,
      isAdded: true,
      dirty: true,
      canWalk: true,
      patrol: v.patrol,
      lines: v.lines,
      getPickTargets() {
        return this.deleted || this.hidden ? [] : [v.npc.root];
      },
      getRadius() {
        return 0.75 * (this.scale || 1);
      },
      applyVisual() {
        interactions.setNpcState(this.id, { x: this.x, z: this.z, yaw: this.yaw, scale: this.scale, elevOff: this.elevOff, groundLocked: this.groundLocked, deleted: this.deleted, patrol: this.patrol, name: this.name, lines: this.lines }, true);
      },
    });
  }
  if ((entry.category === 'prop' || entry.category === 'animal') && actors?.addDynamicActor) {
    const a = actors.addDynamicActor(entry);
    if (!a) return null;
    return registry.register({
      id: a.editId,
      category: a.category,
      name: a.label,
      assetKey: a.assetKey,
      x: a.x,
      z: a.z,
      yaw: a.yaw || 0,
      scale: a.scale || 1,
      elevOff: a.elevOff || 0,
      onWater: Boolean(a.onWater),
      groundLocked: a.groundLocked !== false,
      isAdded: true,
      dirty: true,
      getPickTargets() {
        return this.deleted || this.hidden ? [] : [a.holder];
      },
      getRadius() {
        return 0.8 * (this.scale || 1);
      },
      applyVisual() {
        actors.setActorState(this.id, { x: this.x, z: this.z, yaw: this.yaw, scale: this.scale, elevOff: this.elevOff, groundLocked: this.groundLocked, deleted: this.deleted });
      },
    });
  }
  return null;
}

export function deleteAddedObject(id, { assets, dressing, interactions, actors, registry, store }) {
  const item = registry.get(id);
  if (!item) return;
  store.removeAdded(id);
  if (item.category === 'building' || item.category === 'component') assets.removeDynamicPlacement(id);
  else if (item.category === 'tree') dressing.removeDynamicTree(id);
  else if (item.category === 'boat') dressing.removeDynamicBoat(id);
  else if (item.category === 'npc') interactions.removeDynamicNpc(id);
  else actors?.removeDynamicActor?.(id);
  registry.unregister(id);
}

export function computeSurfaceElevation(x, z, onWater, groundLocked, elevOff = 0, useRendered = true) {
  if (!groundLocked) return groundHeight(x, z) + (elevOff || 0);
  if (onWater) return waterLevel(x, z) + (elevOff || 0);
  const g = useRendered ? renderedGroundHeight(x, z) : groundHeight(x, z);
  return g + (elevOff || 0);
}
