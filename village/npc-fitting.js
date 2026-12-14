import { Vector3 } from 'three';
import { RADIUS, renderedGroundHeight, mapAt } from './terrain.js';

// Distances in metres, relative to the prop's centre. Character import scales
// have already been applied when measuring the skinned meshes in the idle pose.
export const SEAT_ANCHORS = {
  'abeto_npc_oldwoman.glb|seated_bench':      { x: 0, y: -0.020, z: 0.060 },
  'abeto_npc_mountainman.glb|meditation_tea': { x: 0, y: 0.077,  z: 0.020 },
  // His two soles differ by 74 mm. A small roll around the local forward axis
  // brings both shoes down without burying the right foot or lifting the left.
  'abeto_npc_caveman.glb|bench':              { x: 0, y: 0.034, z: 0.080, roll: 0.117 },
  'abeto_npc_threekid.glb|seated_bench_drum': { x: 0, y: -0.193, z: 0.105 },
  'abeto_npc_musician.glb|musicstool':        { x: 0, y: 0.067, z: 0.020 },
  'abeto_npc_young-lady.glb|picnic':          { x: 0.20, y: 0.098, z: 0.315 },
  'abeto_npc_alien.glb|crystal':              { x: 0, y: 0.091, z: 0.245, foldingChair: true },
  // The tail extends below the bar. The orange claws are at local y=0.
  'abeto_npc_owl.glb|perch':                  { x: 0, y: 1.353, z: 0.190 },
};

const centeredProps = new Set(Object.keys(SEAT_ANCHORS).map((key) => key.split('|')[1]));
const frontProps = new Set(['steamer', 'workbench', 'lectern', 'easel']);
export function propPlacement(kind, scale = 1) {
  const isCentered = centeredProps.has(kind);
  const isInFront = frontProps.has(kind);
  const fwdDist = (isCentered ? 0 : isInFront ? 0.88 : 0.42) * scale;
  const sideDist = (isCentered ? 0 : isInFront ? (kind === 'easel' ? 0.42 : 0) : 0.95) * scale;
  return { isCentered, isInFront, fwdDist, sideDist };
}

// Apply these adjustments once to the shared templates. Each of these parts
// is a separate island in its GLB mesh (see tools/m2_batch_cd.py).
export function fitPropTemplate(mesh) {
  const kind = mesh.name;
  if (!['musicstool', 'picnic', 'crystal'].includes(kind)) return;
  const geo = mesh.geometry;
  const p = geo.getAttribute('position');
  if (kind === 'crystal') {
    // The animated painter already includes a folding chair bound to bone_27.
    // Keep the adjacent crystal cluster only, left of the spare lounger.
    const index = geo.getIndex();
    const kept = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
      if (Math.max(p.getX(a), p.getX(b), p.getX(c)) < -0.45) kept.push(a, b, c);
    }
    geo.setIndex(kept);
  } else {
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (kind === 'musicstool') {
        // 50.7 cm from sole to seat. Leave the lantern at its original height,
        // just clear of the moving instrument neck.
        if (x < 0.4) p.setY(i, y * 0.507 / 0.44);
        else p.setX(i, x + 0.16);
      } else if (x > -0.48 && x < 0) {
        p.setX(i, x - 0.08);
      } else if (x > 0.14 && x < 0.34) {
        // Move the teapot beside the basket, clear of the gardener's knees.
        p.setXYZ(i, x - 0.54, y, z + 0.12);
      }
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }
}

// The folding chair straddles the slope at the rainbow steps. Fit the rigid
// frame to the four rendered ground samples when placed or moved in the editor.
function fitChairFeet(root, model) {
  const p = new Vector3();
  function height(x, z) {
    root.localToWorld(p.set(x, 0, z));
    const chart = mapAt(p);
    const h = renderedGroundHeight(chart.x, chart.z);
    return root.worldToLocal(p.setLength(RADIUS + h)).y;
  }
  // Frame corners measured from the skinned chair at its import scale.
  const backL = height(-0.302, -1.055) + 0.085;
  const backR = height(0.328, -1.055) + 0.086;
  const frontL = height(-0.302, 0.204) + 0.098;
  const frontR = height(0.328, 0.204) + 0.098;
  const slopeX = (backR + frontR - backL - frontL) / (2 * 0.630);
  const slopeZ = (frontL + frontR - backL - backR) / (2 * 1.259);
  model.rotation.set(-Math.atan(slopeZ), 0, Math.atan(slopeX));
  model.position.y = (frontL + frontR) / 2 - slopeX * 0.013 - slopeZ * 0.204;
}

export function applySeatLock(v) {
  const sa = v.npc?.seatAnchor;
  const holder = v.propInfo?.holder;
  if (!sa || !holder) return;
  const { root, model, targetH } = v.npc;
  // holder.localToWorld applies the editor scale exactly once. The baked
  // standing elevation is irrelevant to a seated or perched character.
  root.position.set(sa.x, sa.y, sa.z);
  holder.localToWorld(root.position);
  root.quaternion.copy(holder.quaternion);
  if (model) {
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, sa.roll || 0);
    if (sa.foldingChair && v.groundLocked !== false) fitChairFeet(root, model);
  }
  root.localToWorld(v.hit.position.set(0, targetH * 0.55, 0));
  root.localToWorld(v.headPos.set(0, targetH + 0.48, 0));
}

// New, unplayed Three.js actions also report a weight of one.
export function actionWeight(action) {
  return action?.isScheduled() ? action.getEffectiveWeight() : 0;
}

// Some clips use a different floor than the idle clip. Blend the floor
// correction along with the animation to avoid snapping at patrol stops.
const CLIP_OFFSETS = {
  'abeto_npc_diver.glb':            { talk: 0.043, walk: 0.005 },
  'abeto_npc_factory-worker-c.glb': { walk: -0.015 },
  'abeto_npc_factory-worker-a.glb': { walk: -0.010 },
  'abeto_npc_factory-worker-b.glb': { walk: 0.005 },
  'abeto_npc_female-scientist.glb': { walk: -0.027 },
  'abeto_npc_male-scientist.glb':   { walk: -0.016 },
  'abeto_npc_chef.glb':             { walk: -0.011 },
  'abeto_npc_office-worker.glb':    { idle: -0.009, talk: -0.015 },
  'abeto_npc_tallman.glb':          { idle: -0.007, talk: -0.014 },
};
export function clipGroundOffset(file, actions) {
  const offsets = CLIP_OFFSETS[file];
  if (!offsets) return 0;
  let dy = 0;
  for (const key in offsets) dy += offsets[key] * actionWeight(actions[key]);
  return dy;
}
