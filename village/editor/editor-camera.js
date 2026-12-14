import * as THREE from 'three';
import { directionAt, groundHeight, pointAt, mapAt, waterLevel } from '../terrain.js';
import { roads, courts } from '../layout.js';
import { views } from '../explore.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function createEditorCamera(scene, perspCamera) {
  let mode = 'observer'; // 'observer' | 'birdseye'
  let active = false;

  // Smoothed actual state
  let focusX = 2;
  let focusZ = 20;
  let obsAlt = 14.0;
  let obsYaw = -0.25;
  let obsPitch = -0.42;
  let birdAlt = 64.0;
  let birdYaw = 0.0;
  let birdTilt = 0.28; // radians away from straight-down nadir

  // Target state (for silky exponential damping)
  let tFocusX = focusX;
  let tFocusZ = focusZ;
  let tObsAlt = obsAlt;
  let tObsYaw = obsYaw;
  let tObsPitch = obsPitch;
  let tBirdAlt = birdAlt;
  let tBirdYaw = birdYaw;
  let tBirdTilt = birdTilt;

  let flySpeed = 22.0;

  // Smooth Tab / Frame transition
  let trans = null;
  const keys = new Set();
  const overlayGroup = new THREE.Group();
  overlayGroup.name = '编辑器鸟瞰辅助图层';
  overlayGroup.visible = false;
  scene.add(overlayGroup);
  let overlayBuilt = false;

  const _dir = new THREE.Vector3();
  const _east = new THREE.Vector3();
  const _south = new THREE.Vector3();
  const _qBase = new THREE.Quaternion();
  const _targetPos = new THREE.Vector3();
  const _targetLook = new THREE.Vector3();
  const _targetUp = new THREE.Vector3();
  const _startPos = new THREE.Vector3();
  const _startUp = new THREE.Vector3();
  const _startLook = new THREE.Vector3();
  const _tmpA = new THREE.Vector3();
  const _tmpB = new THREE.Vector3();
  const _tmpC = new THREE.Vector3();

  function tangentAxes(x, z) {
    directionAt(x, z, _dir);
    _qBase.setFromUnitVectors(UP, _dir);
    _east.set(1, 0, 0).applyQuaternion(_qBase);
    _south.set(0, 0, 1).applyQuaternion(_qBase);
    return { up: _dir, east: _east, south: _south, q: _qBase };
  }

  function syncTargetsToCurrent() {
    tFocusX = focusX;
    tFocusZ = focusZ;
    tObsAlt = obsAlt;
    tObsYaw = obsYaw;
    tObsPitch = obsPitch;
    tBirdAlt = birdAlt;
    tBirdYaw = birdYaw;
    tBirdTilt = birdTilt;
  }

  function snapCurrentToTargets() {
    focusX = tFocusX;
    focusZ = tFocusZ;
    obsAlt = tObsAlt;
    obsYaw = tObsYaw;
    obsPitch = tObsPitch;
    birdAlt = tBirdAlt;
    birdYaw = tBirdYaw;
    birdTilt = tBirdTilt;
  }

  /**
   * Computes exact screen-aligned right & forward/up tangent vectors on the globe
   * directly from the active camera orientation. Works accurately at any yaw/tilt.
   */
  function getScreenTangentBasis(x, z) {
    const ax = tangentAxes(x, z);
    const camRight = _tmpA.set(1, 0, 0).applyQuaternion(perspCamera.quaternion);
    const screenRight = camRight.clone().addScaledVector(ax.up, -camRight.dot(ax.up));
    if (screenRight.lengthSq() < 1e-6) {
      screenRight.copy(ax.east);
    } else {
      screenRight.normalize();
    }

    let screenForward;
    if (mode === 'birdseye') {
      // Top edge of screen in birdseye maps cleanly onto the tangent plane
      const camUp = _tmpB.set(0, 1, 0).applyQuaternion(perspCamera.quaternion);
      screenForward = camUp.clone().addScaledVector(ax.up, -camUp.dot(ax.up));
      if (screenForward.lengthSq() < 1e-6) {
        screenForward.crossVectors(ax.up, screenRight);
      }
      screenForward.normalize();
    } else {
      // Forward view ray in observer mode projected onto ground tangent plane
      const camFwd = _tmpB.set(0, 0, -1).applyQuaternion(perspCamera.quaternion);
      screenForward = camFwd.clone().addScaledVector(ax.up, -camFwd.dot(ax.up));
      if (screenForward.lengthSq() < 1e-5) {
        const camUp = _tmpC.set(0, 1, 0).applyQuaternion(perspCamera.quaternion);
        screenForward.copy(camUp).addScaledVector(ax.up, -camUp.dot(ax.up));
      }
      if (screenForward.lengthSq() < 1e-6) {
        screenForward.crossVectors(ax.up, screenRight);
      }
      screenForward.normalize();
    }
    return { up: ax.up.clone(), right: screenRight, forward: screenForward };
  }

  function buildOverlay() {
    if (overlayBuilt) return;
    overlayBuilt = true;
    const roadMat = new THREE.LineBasicMaterial({ color: '#ffcb52', transparent: true, opacity: 0.85 });
    for (const r of roads) {
      if (!r.points || r.points.length < 2) continue;
      const pts = [];
      for (let i = 0; i < r.points.length - 1; i++) {
        const [ax, az] = r.points[i];
        const [bx, bz] = r.points[i + 1];
        const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5));
        for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
          const t = k / steps;
          const x = ax + (bx - ax) * t;
          const z = az + (bz - az) * t;
          pts.push(pointAt(x, z, groundHeight(x, z) + 0.25, new THREE.Vector3()));
        }
      }
      overlayGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), roadMat));
    }
    const courtMat = new THREE.LineBasicMaterial({ color: '#5be8a6', transparent: true, opacity: 0.9 });
    for (const c of courts) {
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const x = c.x + Math.cos(a) * c.rx;
        const z = c.z + Math.sin(a) * c.rz;
        pts.push(pointAt(x, z, groundHeight(x, z) + 0.28, new THREE.Vector3()));
      }
      overlayGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), courtMat));
    }
    const gridMat = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28 });
    for (const rad of [25, 50, 75, 100]) {
      const pts = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const x = Math.cos(a) * rad;
        const z = Math.sin(a) * rad;
        const h = Math.max(groundHeight(x, z), waterLevel(x, z)) + 0.24;
        pts.push(pointAt(x, z, h, new THREE.Vector3()));
      }
      overlayGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
    for (const axis of [0, Math.PI * 0.5]) {
      const pts = [];
      for (let t = -110; t <= 110; t += 4) {
        const x = Math.cos(axis) * t;
        const z = Math.sin(axis) * t;
        const h = Math.max(groundHeight(x, z), waterLevel(x, z)) + 0.24;
        pts.push(pointAt(x, z, h, new THREE.Vector3()));
      }
      overlayGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat));
    }
  }

  function computePose(poseMode = mode, useTarget = false) {
    const fx = useTarget ? tFocusX : focusX;
    const fz = useTarget ? tFocusZ : focusZ;
    const oAlt = useTarget ? tObsAlt : obsAlt;
    const oYaw = useTarget ? tObsYaw : obsYaw;
    const oPitch = useTarget ? tObsPitch : obsPitch;
    const bAlt = useTarget ? tBirdAlt : birdAlt;
    const bYaw = useTarget ? tBirdYaw : birdYaw;
    const bTilt = useTarget ? tBirdTilt : birdTilt;

    const ax = tangentAxes(fx, fz);
    const gh = Math.max(0, groundHeight(fx, fz));
    if (poseMode === 'birdseye') {
      pointAt(fx, fz, gh, _targetLook);
      // Unified compass convention: yaw = 0 faces North (-ax.south), +PI/2 faces East (+ax.east)
      const fwd = _tmpA
        .copy(ax.east)
        .multiplyScalar(Math.sin(bYaw))
        .addScaledVector(ax.south, -Math.cos(bYaw))
        .normalize();
      const offDist = Math.sin(bTilt) * bAlt;
      const upDist = Math.cos(bTilt) * bAlt;
      _targetPos
        .copy(_targetLook)
        .addScaledVector(ax.up, upDist)
        .addScaledVector(fwd, -offDist);
      _targetUp.copy(fwd);
    } else {
      pointAt(fx, fz, gh + oAlt, _targetPos);
      const cp = Math.cos(oPitch);
      const sp = Math.sin(oPitch);
      const fwd = _tmpA
        .set(0, 0, 0)
        .addScaledVector(ax.east, Math.sin(oYaw) * cp)
        .addScaledVector(ax.south, -Math.cos(oYaw) * cp)
        .addScaledVector(ax.up, sp)
        .normalize();
      _targetLook.copy(_targetPos).addScaledVector(fwd, 14);
      _targetUp.copy(ax.up);
    }
  }

  function applyPoseInstant() {
    computePose(mode, false);
    perspCamera.position.copy(_targetPos);
    perspCamera.up.copy(_targetUp);
    perspCamera.lookAt(_targetLook);
    perspCamera.updateMatrixWorld();
  }

  function enter(currentFocusX = 2, currentFocusZ = 18) {
    active = true;
    keys.clear();
    if (Number.isFinite(currentFocusX) && Number.isFinite(currentFocusZ)) {
      focusX = currentFocusX;
      focusZ = currentFocusZ;
    }
    syncTargetsToCurrent();
    trans = null;
    applyPoseInstant();
  }

  function exit() {
    active = false;
    keys.clear();
    trans = null;
    setOverlayVisible(false);
  }

  function startTransition(dur = 0.38) {
    _startPos.copy(perspCamera.position);
    _startUp.copy(perspCamera.up);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(perspCamera.quaternion);
    _startLook.copy(perspCamera.position).addScaledVector(fwd, mode === 'birdseye' ? birdAlt : 14);
    trans = { t: 0, dur };
  }

  function setMode(nextMode, instant = false) {
    if (nextMode !== 'observer' && nextMode !== 'birdseye') return;
    if (nextMode === mode && !instant) return;
    startTransition(0.4);

    if (mode === 'observer' && nextMode === 'birdseye') {
      // Aim bird's-eye directly at the ground point the observer was looking at
      const lookDist = obsPitch < -0.14 ? clamp(obsAlt / Math.max(0.18, -Math.sin(obsPitch)), 4, 48) : 14;
      const ax = tangentAxes(tFocusX, tFocusZ);
      const fwd = _tmpA
        .copy(ax.east)
        .multiplyScalar(Math.sin(tObsYaw))
        .addScaledVector(ax.south, -Math.cos(tObsYaw))
        .normalize();
      const groundTarget = pointAt(tFocusX, tFocusZ, groundHeight(tFocusX, tFocusZ), new THREE.Vector3())
        .addScaledVector(fwd, lookDist)
        .normalize();
      const mapped = mapAt(groundTarget);
      tFocusX = clamp(mapped.x, -142, 142);
      tFocusZ = clamp(mapped.z, -142, 142);
      tBirdYaw = tObsYaw;
      tBirdAlt = clamp(Math.max(obsAlt * 3.0, 36), 24, 160);
    } else if (mode === 'birdseye' && nextMode === 'observer') {
      // Place observer slightly behind bird's-eye focus so the edited spot stays centered
      tObsYaw = tBirdYaw;
      tObsAlt = clamp(tBirdAlt * 0.26, 4.5, 28);
      tObsPitch = -0.48;
      const backDist = clamp(tObsAlt * 1.45, 7, 36);
      const ax = tangentAxes(tFocusX, tFocusZ);
      const fwd = _tmpA
        .copy(ax.east)
        .multiplyScalar(Math.sin(tObsYaw))
        .addScaledVector(ax.south, -Math.cos(tObsYaw))
        .normalize();
      const behind = pointAt(tFocusX, tFocusZ, groundHeight(tFocusX, tFocusZ), new THREE.Vector3())
        .addScaledVector(fwd, -backDist)
        .normalize();
      const mapped = mapAt(behind);
      tFocusX = clamp(mapped.x, -142, 142);
      tFocusZ = clamp(mapped.z, -142, 142);
    }

    mode = nextMode;
    if (instant) {
      trans = null;
      snapCurrentToTargets();
      applyPoseInstant();
    }
  }

  function toggleMode() {
    setMode(mode === 'observer' ? 'birdseye' : 'observer', false);
    return mode;
  }

  function framePoint(x, z, distHint = 14) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    startTransition(0.42);
    if (mode === 'birdseye') {
      tFocusX = clamp(x, -142, 142);
      tFocusZ = clamp(z, -142, 142);
      tBirdAlt = clamp(distHint * 2.2, 14, 220);
    } else {
      const backDist = clamp(distHint * 0.85, 5, 42);
      const ax = tangentAxes(x, z);
      const fwd = _tmpA
        .copy(ax.east)
        .multiplyScalar(Math.sin(tObsYaw))
        .addScaledVector(ax.south, -Math.cos(tObsYaw))
        .normalize();
      const behind = pointAt(x, z, groundHeight(x, z), new THREE.Vector3())
        .addScaledVector(fwd, -backDist)
        .normalize();
      const mapped = mapAt(behind);
      tFocusX = clamp(mapped.x, -142, 142);
      tFocusZ = clamp(mapped.z, -142, 142);
      tObsAlt = clamp(distHint * 0.52, 3.2, 46);
      tObsPitch = clamp(-Math.atan2(Math.max(1.2, tObsAlt - 1.4), backDist), -1.15, -0.22);
    }
  }

  function jumpToView(viewKey) {
    const v = views[viewKey];
    if (!v) return;
    const x = v.x ?? 2;
    const z = v.z ?? 18;
    if (viewKey === 'village') {
      startTransition(0.45);
      mode = 'birdseye';
      tFocusX = 0;
      tFocusZ = 0;
      tBirdAlt = 185;
      tBirdYaw = 0;
      tBirdTilt = 0.22;
      return;
    }
    framePoint(x, z, Math.max(10, (v.range || 24) * 0.65));
  }

  function setOverlayVisible(v) {
    if (v) buildOverlay();
    overlayGroup.visible = Boolean(v);
  }

  function panByPixels(dx, dy) {
    if (trans) {
      snapCurrentToTargets();
      trans = null;
    }
    if (mode === 'birdseye') {
      const fovRad = THREE.MathUtils.degToRad(perspCamera.fov || 46);
      const worldPerPx = (2 * Math.tan(fovRad * 0.5) * birdAlt) / Math.max(300, window.innerHeight || 720);
      const basis = getScreenTangentBasis(tFocusX, tFocusZ);
      const nextW = pointAt(tFocusX, tFocusZ, groundHeight(tFocusX, tFocusZ), new THREE.Vector3())
        .addScaledVector(basis.right, -dx * worldPerPx)
        .addScaledVector(basis.forward, dy * worldPerPx)
        .normalize();
      const mapped = mapAt(nextW);
      tFocusX = clamp(mapped.x, -142, 142);
      tFocusZ = clamp(mapped.z, -142, 142);
    } else {
      // Observer screen-plane pan (middle drag or Space + drag): 1:1 with camera right & up
      const scale = Math.max(0.015, (tObsAlt + 6) * 0.0018);
      const ax = tangentAxes(tFocusX, tFocusZ);
      const camRight = _tmpA.set(1, 0, 0).applyQuaternion(perspCamera.quaternion);
      const camUp = _tmpB.set(0, 1, 0).applyQuaternion(perspCamera.quaternion);
      const worldDelta = new THREE.Vector3()
        .addScaledVector(camRight, -dx * scale)
        .addScaledVector(camUp, dy * scale);
      const vertComp = worldDelta.dot(ax.up);
      const horizDelta = worldDelta.clone().addScaledVector(ax.up, -vertComp);
      const nextW = pointAt(tFocusX, tFocusZ, groundHeight(tFocusX, tFocusZ), new THREE.Vector3())
        .add(horizDelta)
        .normalize();
      const mapped = mapAt(nextW);
      tFocusX = clamp(mapped.x, -142, 142);
      tFocusZ = clamp(mapped.z, -142, 142);
      tObsAlt = clamp(tObsAlt + vertComp, 1.4, 95);
    }
  }

  function orbitByPixels(dx, dy) {
    if (trans) {
      snapCurrentToTargets();
      trans = null;
    }
    if (mode === 'birdseye') {
      tBirdYaw += dx * 0.0055;
      tBirdTilt = clamp(tBirdTilt - dy * 0.0045, 0.02, 1.02);
    } else {
      tObsYaw += dx * 0.0042;
      tObsPitch = clamp(tObsPitch - dy * 0.0042, -1.42, 0.95);
    }
  }

  function onWheel(deltaY, groundHit = null) {
    if (trans) {
      snapCurrentToTargets();
      trans = null;
    }
    const clampedDy = clamp(deltaY, -240, 240);
    if (mode === 'birdseye') {
      const oldAlt = tBirdAlt;
      const factor = Math.exp(clampedDy * 0.00125);
      const nextAlt = clamp(oldAlt * factor, 10, 260);
      tBirdAlt = nextAlt;
      // Zoom-to-cursor: pull focus smoothly toward hovered ground point while zooming in
      if (groundHit && Number.isFinite(groundHit.x) && Number.isFinite(groundHit.z)) {
        const pull = 1 - nextAlt / oldAlt;
        tFocusX = clamp(tFocusX + (groundHit.x - tFocusX) * pull * 0.72, -142, 142);
        tFocusZ = clamp(tFocusZ + (groundHit.z - tFocusZ) * pull * 0.72, -142, 142);
      }
    } else {
      // Observer wheel: smoothly dolly forward / backward along the 3D view ray!
      const step = -clampedDy * clamp(tObsAlt * 0.0042, 0.022, 0.16);
      const ax = tangentAxes(tFocusX, tFocusZ);
      const camFwd = _tmpA.set(0, 0, -1).applyQuaternion(perspCamera.quaternion);
      const moveVec = camFwd.clone().multiplyScalar(step);
      const vertComp = moveVec.dot(ax.up);
      const horizVec = moveVec.clone().addScaledVector(ax.up, -vertComp);
      const nextW = pointAt(tFocusX, tFocusZ, groundHeight(tFocusX, tFocusZ), new THREE.Vector3())
        .add(horizVec)
        .normalize();
      const mapped = mapAt(nextW);
      tFocusX = clamp(mapped.x, -142, 142);
      tFocusZ = clamp(mapped.z, -142, 142);
      tObsAlt = clamp(tObsAlt + vertComp, 1.4, 95);
    }
  }

  function zoomByStep(dir = 1) {
    // dir > 0 zooms in, dir < 0 zooms out
    onWheel(dir > 0 ? -150 : 150, null);
  }

  function resetNorth() {
    if (trans) {
      snapCurrentToTargets();
      trans = null;
    }
    if (mode === 'birdseye') tBirdYaw = 0;
    else tObsYaw = 0;
  }

  function toggleBirdTilt() {
    if (trans) {
      snapCurrentToTargets();
      trans = null;
    }
    if (mode !== 'birdseye') {
      setMode('birdseye', false);
    }
    const isTopDown = tBirdTilt < 0.14;
    tBirdTilt = isTopDown ? 0.44 : 0.03;
    return isTopDown ? 'angled' : 'top';
  }

  function setFlySpeed(v) {
    flySpeed = clamp(Number(v) || 22, 6, 70);
  }

  function update(dt) {
    if (!active) return;
    const safeDt = Math.min(dt, 0.08);

    // Keyboard flying (WASD + Arrow keys in both modes, Q/E altitude in observer)
    const fwdInput = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const rightInput = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    const elevInput = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));
    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.2 : 1.0;

    if (fwdInput || rightInput || (mode === 'observer' && elevInput)) {
      if (trans) {
        snapCurrentToTargets();
        trans = null;
      }
      const spd = (mode === 'birdseye' ? Math.max(16, tBirdAlt * 0.78) : flySpeed) * boost * safeDt;
      if (fwdInput || rightInput) {
        const basis = getScreenTangentBasis(tFocusX, tFocusZ);
        const moveVec = new THREE.Vector3()
          .addScaledVector(basis.forward, fwdInput)
          .addScaledVector(basis.right, rightInput);
        const len = moveVec.length();
        if (len > 1e-4) {
          moveVec.multiplyScalar(spd / len);
          const moved = pointAt(tFocusX, tFocusZ, groundHeight(tFocusX, tFocusZ), new THREE.Vector3())
            .add(moveVec)
            .normalize();
          const nm = mapAt(moved);
          tFocusX = clamp(nm.x, -142, 142);
          tFocusZ = clamp(nm.z, -142, 142);
        }
      }
      if (mode === 'observer' && elevInput) {
        tObsAlt = clamp(tObsAlt + elevInput * spd * 0.72, 1.4, 95);
      }
    }

    if (trans) {
      trans.t = Math.min(1, trans.t + safeDt / trans.dur);
      const u = trans.t;
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      computePose(mode, true);
      const d1 = _startPos.clone().normalize();
      const d2 = _targetPos.clone().normalize();
      const ang = d1.angleTo(d2);
      if (ang > 0.001) {
        const axis = new THREE.Vector3().crossVectors(d1, d2).normalize();
        d1.applyAxisAngle(axis, ang * ease);
      }
      const r = THREE.MathUtils.lerp(_startPos.length(), _targetPos.length(), ease);
      perspCamera.position.copy(d1).multiplyScalar(r);
      perspCamera.up.copy(_startUp).lerp(_targetUp, ease).normalize();
      const look = _startLook.clone().lerp(_targetLook, ease);
      perspCamera.lookAt(look);
      perspCamera.updateMatrixWorld();
      if (trans.t >= 1) {
        trans = null;
        snapCurrentToTargets();
      }
    } else {
      // Silky exponential damping toward targets
      const alpha = 1 - Math.exp(-15 * safeDt);
      focusX = THREE.MathUtils.lerp(focusX, tFocusX, alpha);
      focusZ = THREE.MathUtils.lerp(focusZ, tFocusZ, alpha);
      obsAlt = THREE.MathUtils.lerp(obsAlt, tObsAlt, alpha);
      obsYaw = lerpAngle(obsYaw, tObsYaw, alpha);
      obsPitch = THREE.MathUtils.lerp(obsPitch, tObsPitch, alpha);
      birdAlt = THREE.MathUtils.lerp(birdAlt, tBirdAlt, alpha);
      birdYaw = lerpAngle(birdYaw, tBirdYaw, alpha);
      birdTilt = THREE.MathUtils.lerp(birdTilt, tBirdTilt, alpha);
      applyPoseInstant();
    }
  }

  return {
    get mode() { return mode; },
    get active() { return active; },
    get flySpeed() { return flySpeed; },
    get birdAltitude() { return birdAlt; },
    get birdTilted() { return tBirdTilt >= 0.14; },
    get overlayVisible() { return overlayGroup.visible; },
    get focus() { return { x: focusX, z: focusZ }; },
    enter,
    exit,
    setMode,
    toggleMode,
    framePoint,
    jumpToView,
    setOverlayVisible,
    panByPixels,
    orbitByPixels,
    onWheel,
    zoomByStep,
    resetNorth,
    toggleBirdTilt,
    setFlySpeed,
    update,
    setKey(code, down) {
      if (down) keys.add(code);
      else keys.delete(code);
    },
    clearKeys() { keys.clear(); },
  };
}
