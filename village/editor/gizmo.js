import * as THREE from 'three';
import { directionAt, groundHeight, waterLevel, waterDistance, pointAt, mapAt } from '../terrain.js';
import { minBldgDist, nearBridge } from './validator.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;

export function createSphericalGizmo(scene, camera) {
  const root = new THREE.Group();
  root.name = '编辑器球面变换手柄';
  root.visible = false;
  scene.add(root);

  let mode = 'translate'; // 'translate' | 'rotate' | 'scale' | 'brush' | 'patrol'
  let gridSnap = 0; // 0 | 0.5 | 1.0
  let brushMode = 'erase'; // 'erase' | 'regrow'
  let brushRadius = 3.5;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const _plane = new THREE.Plane();
  const _hit = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _pivotWorld = new THREE.Vector3();
  const _pivotUp = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  const makeMat = (color, opacity = 0.94) =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false });
  const makeHitMat = () =>
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false });

  // 1. Translate Handles (X East Red, Z South Blue, XZ Disc Emerald, Y Normal Yellow)
  const translateGroup = new THREE.Group();
  root.add(translateGroup);

  function makeArrow(color, axisVec, name) {
    const grp = new THREE.Group();
    grp.userData.gizmoHandle = name;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 2.3, 12), makeMat(color));
    shaft.position.y = 1.15;
    shaft.userData.gizmoHandle = name;
    shaft.renderOrder = 999;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.68, 14), makeMat(color));
    cone.position.y = 2.55;
    cone.userData.gizmoHandle = name;
    cone.renderOrder = 999;
    // Wide invisible hit sleeve for effortless grabbing
    const hitSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 3.0, 8), makeHitMat());
    hitSleeve.position.y = 1.5;
    hitSleeve.userData.gizmoHandle = name;
    hitSleeve.renderOrder = 1000;
    grp.add(shaft, cone, hitSleeve);
    grp.quaternion.setFromUnitVectors(UP, axisVec);
    return grp;
  }

  const arrowX = makeArrow('#ef4444', new THREE.Vector3(1, 0, 0), 'moveX');
  const arrowZ = makeArrow('#3b82f6', new THREE.Vector3(0, 0, 1), 'moveZ');
  const arrowY = makeArrow('#facc15', new THREE.Vector3(0, 1, 0), 'moveY');
  const discXZ = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 1.25, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#34d399', side: THREE.DoubleSide, transparent: true, opacity: 0.58, depthTest: false }),
  );
  discXZ.position.y = 0.08;
  discXZ.userData.gizmoHandle = 'moveXZ';
  discXZ.renderOrder = 998;
  const discXZHit = new THREE.Mesh(new THREE.CircleGeometry(1.32, 24).rotateX(-Math.PI / 2), makeHitMat());
  discXZHit.position.y = 0.08;
  discXZHit.userData.gizmoHandle = 'moveXZ';
  discXZHit.renderOrder = 1000;
  translateGroup.add(arrowX, arrowZ, arrowY, discXZ, discXZHit);

  // 2. Rotate Handle (Crisp Cyan Yaw Ring + Subtle Halo + Cardinal Ticks + Gold Front Cone + Hit Torus)
  const rotateGroup = new THREE.Group();
  root.add(rotateGroup);
  const rotRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.3, 0.048, 14, 72).rotateX(Math.PI / 2),
    makeMat('#22d3ee', 0.94),
  );
  rotRing.position.y = 0.2;
  rotRing.userData.gizmoHandle = 'rotYaw';
  rotRing.renderOrder = 999;

  const rotGlow = new THREE.Mesh(
    new THREE.TorusGeometry(2.3, 0.088, 10, 72).rotateX(Math.PI / 2),
    makeMat('#67e8f9', 0.2),
  );
  rotGlow.position.y = 0.2;
  rotGlow.userData.gizmoHandle = 'rotYaw';
  rotGlow.renderOrder = 998;

  const rotHit = new THREE.Mesh(
    new THREE.TorusGeometry(2.3, 0.22, 10, 36).rotateX(Math.PI / 2),
    makeHitMat(),
  );
  rotHit.position.y = 0.2;
  rotHit.userData.gizmoHandle = 'rotYaw';
  rotHit.renderOrder = 1000;

  // Bright gold front orientation pointer along +Z local yaw
  const rotNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.1), makeMat('#fde047', 0.96));
  rotNeedle.position.set(0, 0.22, 1.72);
  rotNeedle.userData.gizmoHandle = 'rotYaw';
  rotNeedle.renderOrder = 999;

  const rotCone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.48, 14).rotateX(Math.PI / 2), makeMat('#facc15', 0.98));
  rotCone.position.set(0, 0.22, 2.48);
  rotCone.userData.gizmoHandle = 'rotYaw';
  rotCone.renderOrder = 999;

  rotateGroup.add(rotGlow, rotRing, rotHit, rotNeedle, rotCone);
  // Subtle cardinal tick marks (90°, 180°, 270°)
  for (const ang of [Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.28), makeMat('#a5f3fc', 0.88));
    tick.position.set(Math.sin(ang) * 2.3, 0.22, Math.cos(ang) * 2.3);
    tick.rotation.y = ang;
    tick.userData.gizmoHandle = 'rotYaw';
    tick.renderOrder = 999;
    rotateGroup.add(tick);
  }

  // 3. Scale Handle (Crisp Magenta Outer Ring + 4 Corner Cubes + Center Diamond + Hit Targets)
  const scaleGroup = new THREE.Group();
  root.add(scaleGroup);
  const scaleRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.045, 12, 64).rotateX(Math.PI / 2),
    makeMat('#f472b6', 0.94),
  );
  scaleRing.position.y = 0.2;
  scaleRing.userData.gizmoHandle = 'scaleUniform';
  scaleRing.renderOrder = 999;

  const scaleGlow = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.082, 10, 64).rotateX(Math.PI / 2),
    makeMat('#f9a8d4', 0.2),
  );
  scaleGlow.position.y = 0.2;
  scaleGlow.userData.gizmoHandle = 'scaleUniform';
  scaleGlow.renderOrder = 998;

  const scaleRingHit = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.2, 10, 32).rotateX(Math.PI / 2),
    makeHitMat(),
  );
  scaleRingHit.position.y = 0.2;
  scaleRingHit.userData.gizmoHandle = 'scaleUniform';
  scaleRingHit.renderOrder = 1000;

  const scaleHub = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), makeMat('#ec4899', 0.96));
  scaleHub.position.y = 1.25;
  scaleHub.userData.gizmoHandle = 'scaleUniform';
  scaleHub.renderOrder = 999;

  const scaleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.25, 10), makeMat('#f9a8d4', 0.88));
  scaleBar.position.y = 0.62;
  scaleBar.userData.gizmoHandle = 'scaleUniform';
  scaleBar.renderOrder = 999;

  const scaleHubHit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), makeHitMat());
  scaleHubHit.position.y = 1.2;
  scaleHubHit.userData.gizmoHandle = 'scaleUniform';
  scaleHubHit.renderOrder = 1000;

  scaleGroup.add(scaleGlow, scaleRing, scaleRingHit, scaleBar, scaleHub, scaleHubHit);
  for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), makeMat('#fbcfe8', 0.98));
    cube.position.set(Math.sin(ang) * 2.2, 0.22, Math.cos(ang) * 2.2);
    cube.userData.gizmoHandle = 'scaleUniform';
    cube.renderOrder = 999;
    scaleGroup.add(cube);
  }

  // 4. Vegetation Brush Ring (ground-conforming circle)
  const brushGroup = new THREE.Group();
  brushGroup.name = '编辑器植被笔刷光环';
  brushGroup.visible = false;
  scene.add(brushGroup);
  const brushPts = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    brushPts.push(new THREE.Vector3(Math.cos(a), 0.14, Math.sin(a)));
  }
  const brushLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(brushPts),
    new THREE.LineBasicMaterial({ color: '#f87171', transparent: true, opacity: 0.95, depthTest: false }),
  );
  const brushDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#f87171', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthTest: false }),
  );
  brushDisc.position.y = 0.1;
  brushGroup.add(brushLine, brushDisc);

  // 5. NPC Patrol Path Group (waypoints & segments)
  const patrolGroup = new THREE.Group();
  patrolGroup.name = '编辑器巡逻路径层';
  patrolGroup.visible = false;
  scene.add(patrolGroup);
  let patrolHandles = [];

  function updateVisibility(hasSelection, showY = false) {
    root.visible = hasSelection && (mode === 'translate' || mode === 'rotate' || mode === 'scale');
    translateGroup.visible = mode === 'translate';
    arrowY.visible = showY;
    rotateGroup.visible = mode === 'rotate';
    scaleGroup.visible = mode === 'scale';
  }

  function poseAt(x, z, yaw = 0, elevOff = 0, onWater = false, objectRadius = 1.0) {
    const gh = onWater ? Math.max(groundHeight(x, z), waterLevel(x, z)) : groundHeight(x, z);
    pointAt(x, z, gh + elevOff + 0.15, _pivotWorld);
    directionAt(x, z, _pivotUp);
    root.position.copy(_pivotWorld);
    _q.setFromUnitVectors(UP, _pivotUp);
    if (mode === 'rotate') _q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    root.quaternion.copy(_q);
    // Keep handle sleek and legible without overpowering close-up views
    const camDist = camera.position.distanceTo(_pivotWorld);
    const byCam = camDist * 0.044;
    const byObj = mode === 'rotate' || mode === 'scale'
      ? Math.min(4.8, (Math.max(0.8, objectRadius) * 0.92) / 2.2)
      : Math.min(3.5, (Math.max(0.8, objectRadius) * 0.5) / 2.2);
    const gizmoScale = clamp(Math.max(byCam, byObj), 0.7, 6.2);
    root.scale.setScalar(gizmoScale);
  }

  function updateBrushAtClient(clientX, clientY) {
    if (mode !== 'brush') {
      brushGroup.visible = false;
      return null;
    }
    const hit = raycastGlobeGround(clientX, clientY);
    if (!hit) {
      brushGroup.visible = false;
      return null;
    }
    brushGroup.visible = true;
    const elev = groundHeight(hit.x, hit.z);
    pointAt(hit.x, hit.z, elev + 0.08, brushGroup.position);
    directionAt(hit.x, hit.z, _dir);
    brushGroup.quaternion.setFromUnitVectors(UP, _dir);
    brushGroup.scale.setScalar(brushRadius);
    const col = brushMode === 'erase' ? '#f87171' : '#34d399';
    brushLine.material.color.set(col);
    brushDisc.material.color.set(col);
    return hit;
  }

  function raycastGlobeGround(clientX, clientY) {
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const rSphere = 92.95;
    const o = raycaster.ray.origin;
    const d = raycaster.ray.direction;
    const b = o.dot(d);
    const c = o.lengthSq() - rSphere * rSphere;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    const p = o.clone().addScaledVector(d, t);
    const mapped = mapAt(p.normalize());
    return { x: clamp(mapped.x, -142, 142), z: clamp(mapped.z, -142, 142), world: p };
  }

  function pickHandle(clientX, clientY) {
    if (mode === 'patrol' && patrolHandles.length) {
      ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(patrolHandles, false);
      if (hits.length) {
        return { type: 'waypoint', index: hits[0].object.userData.waypointIndex };
      }
    }
    if (!root.visible) return null;
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const handles = mode === 'translate' ? translateGroup.children : mode === 'rotate' ? rotateGroup.children : scaleGroup.children;
    const hits = raycaster.intersectObjects(handles, true);
    if (hits.length) {
      return { type: hits[0].object.userData.gizmoHandle };
    }
    return null;
  }

  function intersectTangentPlane(clientX, clientY, pivotX, pivotZ, elev = 0) {
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    directionAt(pivotX, pivotZ, _pivotUp);
    pointAt(pivotX, pivotZ, groundHeight(pivotX, pivotZ) + elev, _pivotWorld);
    _plane.setFromNormalAndCoplanarPoint(_pivotUp, _pivotWorld);
    if (!raycaster.ray.intersectPlane(_plane, _hit)) return null;
    const mapped = mapAt(_hit.clone().normalize());
    return {
      x: clamp(mapped.x, -142, 142),
      z: clamp(mapped.z, -142, 142),
      world: _hit.clone(),
    };
  }

  function renderPatrolPath(npcItem, validationCtx) {
    while (patrolGroup.children.length > 0) {
      const c = patrolGroup.children[0];
      patrolGroup.remove(c);
      c.geometry?.dispose?.();
      c.material?.dispose?.();
    }
    patrolHandles = [];
    if (!npcItem || npcItem.deleted || npcItem.patrol?.mode !== 'path') {
      patrolGroup.visible = false;
      return;
    }
    patrolGroup.visible = true;
    const pts = npcItem.patrol.points || [];
    const { buildings = [], bridges = [], modelMeta = {} } = validationCtx || {};

    const discGeo = new THREE.CylinderGeometry(0.38, 0.42, 0.08, 16);
    pts.forEach((pt, idx) => {
      const mat = new THREE.MeshBasicMaterial({ color: idx === 0 ? '#facc15' : '#22d3ee', depthTest: false });
      const disc = new THREE.Mesh(discGeo, mat);
      pointAt(pt.x, pt.z, groundHeight(pt.x, pt.z) + 0.08, disc.position);
      directionAt(pt.x, pt.z, _dir);
      disc.quaternion.setFromUnitVectors(UP, _dir);
      disc.userData.waypointIndex = idx;
      disc.renderOrder = 995;
      patrolGroup.add(disc);
      patrolHandles.push(disc);
    });

    const segCount = npcItem.patrol.loop === 'loop' && pts.length >= 3 ? pts.length : Math.max(0, pts.length - 1);
    for (let si = 0; si < segCount; si++) {
      const a = pts[si];
      const b = pts[(si + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(2, Math.ceil(len / 0.8));
      let bad = false;
      const linePts = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const sx = a.x + (b.x - a.x) * t;
        const sz = a.z + (b.z - a.z) * t;
        if (minBldgDist(sx, sz, buildings, modelMeta).d < 0.45) bad = true;
        if (waterDistance(sx, sz) < 0.15 && !nearBridge(sx, sz, bridges, 0.8)) bad = true;
        linePts.push(pointAt(sx, sz, groundHeight(sx, sz) + 0.18, new THREE.Vector3()));
      }
      const lineMat = new THREE.LineBasicMaterial({ color: bad ? '#ef4444' : '#22d3ee', depthTest: false });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), lineMat);
      line.renderOrder = 994;
      patrolGroup.add(line);
    }
  }

  return {
    get mode() { return mode; },
    setMode(m) {
      mode = m;
      if (m !== 'brush') brushGroup.visible = false;
    },
    get gridSnap() { return gridSnap; },
    setGridSnap(val) { gridSnap = Number(val) || 0; },
    get brushMode() { return brushMode; },
    setBrushMode(bm) { brushMode = bm === 'regrow' ? 'regrow' : 'erase'; },
    get brushRadius() { return brushRadius; },
    setBrushRadius(r) { brushRadius = clamp(Number(r) || 3.5, 1, 12); },
    updateVisibility,
    poseAt,
    pickHandle,
    intersectTangentPlane,
    raycastGlobeGround,
    updateBrushAtClient,
    renderPatrolPath,
    hideAll() {
      root.visible = false;
      brushGroup.visible = false;
      patrolGroup.visible = false;
    },
  };
}
