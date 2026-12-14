import * as THREE from 'three';
import {
  RADIUS,
  directionAt,
  groundHeight,
  pointAt,
  waterDistance,
  waterLevel,
  inRiceField,
  mapAt,
} from './terrain.js';
import { roads, courts, villageTrees, residents } from './layout.js';
import { createCollisionIndex } from './collision.js';
import { createBoy, createDog, contactPatch } from './character.js';
import { trailUniform } from './wind.js';

export const views = {
  village: { name: '金林水乡', caption: '前塘后湖，古圳穿村。', entry: [2, 23], walkHeading: -0.18 },
  waterside: {
    name: '祠前水巷',
    caption: '沿祠埕的明渠走，一头接古圳，一头入半月塘。',
    x: 16, z: 25, h: .7, heading: .29, pitch: .44, range: 32,
    entry: [4, 23], walkHeading: -0.65,
  },
  tributary: {
    name: '北田引渠',
    caption: '北秀湖畔，一脉渠水绕进稻田。',
    x: 21, z: -93, h: 1, heading: -0.95, pitch: 0.36, range: 48,
    entry: [8, -86], walkHeading: -2.82,
  },
  pond: {
    name: '半月风水塘',
    caption: '塘前泊木舟，北岸通祠埕。',
    x: 5,
    z: 42,
    h: 0.45,
    heading: 0.29,
    pitch: 0.24,
    range: 41,
    entry: [5, 34],
    walkHeading: 2.95,
  },
  gate: {
    name: '镬耳门楼',
    caption: '红砖门楼，迎着进村的路。',
    x: -88,
    z: 90,
    h: 3.25,
    heading: -0.75,
    pitch: 0.135,
    range: 28,
    entry: [-80, 84],
    walkHeading: -0.72,
  },
  hall: {
    name: '丽先谈公祠',
    caption: '榕荫下的祠前埕，正对半月塘。',
    x: 1,
    z: 2,
    h: 2.5,
    heading: -0.21,
    pitch: 0.18,
    range: 32,
    entry: [1, 21],
    walkHeading: -0.18,
  },
  canal: {
    name: '金林古圳',
    caption: '沿石桥望去，两岸青砖巷相接。',
    x: 25,
    z: -25,
    h: 1.4,
    heading: -0.05,
    pitch: 0.37,
    range: 35,
    entry: [19, -30],
    walkHeading: -0.05,
  },
  lake: {
    name: '北秀湖',
    caption: '过三孔石桥，便是湖心树荫。',
    x: -37,
    z: -58,
    h: 1.25,
    heading: -0.18,
    pitch: 0.19,
    range: 48,
    entry: [-16.4, -60],
    walkHeading: 1.67,
  },
  wheel: {
    name: '水车树屋',
    caption: '木轮沿引水溪转动。',
    x: -73,
    z: 12,
    h: 3,
    heading: 0.55,
    pitch: 0.31,
    range: 31,
    entry: [-78, 20],
    walkHeading: -0.56,
  },
  fields: {
    name: '竹村稻田',
    caption: '从渠畔门楼望向北边的田埂。',
    x: 25,
    z: -84,
    h: 2.5,
    heading: -1.05,
    pitch: 0.24,
    range: 43,
    entry: [8, -86],
    walkHeading: -2.82,
  },
  meadow: {
    name: '古圳花坡',
    caption: '白花开在西岸，顺着草坡可以望见北桥与对岸民居。',
    x: 17.7,
    z: -23.1,
    h: 0.94,
    heading: -0.87,
    pitch: 0.14,
    range: 7.9,
    entry: [14.0, -18.8],
    walkHeading: -0.87,
  },
  alley: {
    name: '梳式石巷',
    caption: '循青石巷向北，两侧是坐北朝南的民居。',
    x: -47.65,
    z: 36.5,
    h: 1.38,
    heading: 0.035,
    pitch: 0.09,
    range: 6.8,
    entry: [-47.65, 40.5],
    walkHeading: 0.035,
  },
};

const clamp = THREE.MathUtils.clamp;
function axes(x, z) {
  const up = directionAt(x, z),
    q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  const east = new THREE.Vector3(1, 0, 0).applyQuaternion(q),
    south = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  return { up, east, south };
}

export function footSurface(x, z, deck) {
  if (deck(x, z) != null) return 'stone';
  if (waterDistance(x, z) < 0) return 'water';
  for (const court of courts) {
    const angle = ((court.yaw || 0) * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const dx = x - court.x,
      dz = z - court.z,
      corner = Math.min(1.4, court.rx * 0.25, court.rz * 0.25);
    const a = Math.abs(dx * c + dz * s) - court.rx + corner,
      b = Math.abs(dz * c - dx * s) - court.rz + corner;
    if (Math.hypot(Math.max(0, a), Math.max(0, b)) + Math.min(0, Math.max(a, b)) <= corner)
      return court.kind === 'earth' ? 'earth' : 'stone';
  }
  for (const road of roads) {
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1],
        [bx, bz] = road.points[i];
      const dx = bx - ax,
        dz = bz - az,
        t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      if ((x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2 < (road.width * 0.5) ** 2)
        return road.kind === 'earth' ? 'earth' : 'stone';
    }
  }
  if (inRiceField(x, z, 0)) return 'paddy';
  return 'grass';
}
function wadeable(x, z, depth) {
  // The north shore of Beixiu has a natural gravel beach between its two masonry runs.
  const angle = Math.atan2((z + 58) / 32, (x + 56) / 38);
  return (
    z < -79 &&
    x < -24 &&
    angle > -2.55 &&
    angle < -1.05 &&
    waterLevel(x, z) - groundHeight(x, z) <= depth
  );
}
export function createExplorer(scene, camera, onChange, sound) {
  const world = document.getElementById('world'),
    fallbackBoy = createBoy(),
    fallbackDog = createDog();
  let walker = fallbackBoy;
  let dog = fallbackDog;
  const avatars = { dog: fallbackBoy, husky: null, cat: null };
  let activeAvatar = 'dog';
  let dogEnabled = true;
  let petScale = false;
  world.tabIndex = -1;
  const boyShade = contactPatch(0.76, 0.6),
    dogShade = contactPatch(0.48, 0.85);
  scene.add(walker.root, dog.root, boyShade, dogShade);
  const keys = new Set(),
    pointers = new Map();
  const eye = new THREE.Vector3(),
    look = new THREE.Vector3(),
    up = new THREE.Vector3(),
    lookState = new THREE.Vector3();
  const north = new THREE.Vector3(0, 0, -1),
    orbitRight = new THREE.Vector3(),
    orbitUp = new THREE.Vector3(),
    orbitDir = new THREE.Vector3(),
    safeLook = new THREE.Vector3();
  let view = 'village',
    walk = false,
    portrait = false,
    range = 0,
    heading = 0,
    pitch = 0,
    zoom = 1,
    x = 0,
    z = 0,
    jump = 0,
    velocity = 0,
    travel = 0,
    time = 0,
    front = 0;
  let dogX = 0,
    dogZ = 0,
    dogFront = 0,
    dogWasFar = false;
  // Pooled translucent expanding water ripples when the boy or puppy steps into shallows.
  const rippleCount = 16;
  const rippleGeo = new THREE.RingGeometry(0.14, 0.22, 24).rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: '#f4fbff',
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ripples = Array.from({ length: rippleCount }, () => {
    const m = new THREE.Mesh(rippleGeo, rippleMat.clone());
    m.visible = false;
    m.renderOrder = 3;
    scene.add(m);
    return { mesh: m, age: 99, maxAge: 1.1 };
  });
  let rippleCursor = 0,
    lastBoyRipple = 0,
    lastDogRipple = 0,
    wasInWater = false,
    lastSprintDust = 0,
    turnRate = 0;
  function spawnRipple(rx, rz, scale = 1) {
    const r = ripples[rippleCursor++ % rippleCount];
    const wy = waterLevel(rx, rz) + 0.024;
    const frame = axes(rx, rz);
    pointAt(rx, rz, wy, r.mesh.position);
    r.mesh.quaternion.setFromRotationMatrix(basis.makeBasis(frame.east, frame.up, frame.south));
    r.mesh.scale.setScalar(scale * 0.65);
    r.mesh.material.opacity = 0.58;
    r.mesh.visible = true;
    r.age = 0;
    r.baseScale = scale;
  }
  function updateRipples(dt) {
    for (const r of ripples) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const u = r.age / r.maxAge;
      if (u >= 1) {
        r.mesh.visible = false;
        continue;
      }
      const ease = 1 - (1 - u) * (1 - u);
      r.mesh.scale.setScalar(r.baseScale * (0.65 + ease * 3.1));
      r.mesh.material.opacity = 0.58 * (1 - u) * (1 - u);
    }
  }
  // Smooth great-circle arc flyover state when switching landmarks.
  let flyTime = 1,
    flyDuration = 1.05,
    flyArcLift = 0,
    smoothWalkDist = 3.1,
    smoothHeading = 0,
    smoothPitch = 0.17,
    shoulderSide = 1,
    smoothShoulder = 0.42,
    moveVx = 0,
    moveVz = 0,
    coyoteTimer = 0,
    jumpBuffer = 0,
    landSquash = 0,
    smoothFov = 38,
    trailCursor = 1,
    lastTrailX = Infinity,
    lastTrailZ = Infinity,
    dialogueFocus = null,
    paused = false,
    boatCruise = false,
    boatAngle = 0,
    lastBoatRipple = 0;
  // Rideable wooden sampan boat for Beixiu Lake sightseeing cruise!
  const cruiseBoat = new THREE.Group();
  cruiseBoat.name = '北秀湖游船';
  {
    const hullMat = new THREE.MeshStandardMaterial({ color: '#7d5232', roughness: 0.78 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#b5844e', roughness: 0.72 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#c9a672', roughness: 0.85, side: THREE.DoubleSide });
    const lanternMat = new THREE.MeshStandardMaterial({ color: '#f26044', emissive: '#ff9638', emissiveIntensity: 0.9, roughness: 0.4 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.34, 3.2), hullMat);
    hull.position.y = 0.12;
    hull.castShadow = true;
    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.05, 4), hullMat);
    bow.rotation.set(Math.PI / 2, Math.PI / 4, 0);
    bow.scale.set(0.95, 1, 0.38);
    bow.position.set(0, 0.18, 2.05);
    const stern = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.95, 4), hullMat);
    stern.rotation.set(-Math.PI / 2, Math.PI / 4, 0);
    stern.scale.set(0.95, 1, 0.38);
    stern.position.set(0, 0.18, -2.0);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.08, 2.8), trimMat);
    deck.position.y = 0.24;
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 1.5, 10, 1, true, 0, Math.PI), roofMat);
    canopy.rotation.z = Math.PI / 2;
    canopy.rotation.y = Math.PI / 2;
    canopy.position.set(0, 0.56, -0.35);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.82, 6), trimMat);
    pole.position.set(0, 0.52, 1.75);
    const bowLantern = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), lanternMat);
    bowLantern.position.set(0, 0.88, 1.75);
    cruiseBoat.add(hull, bow, stern, deck, canopy, pole, bowLantern);
    cruiseBoat.visible = false;
    scene.add(cruiseBoat);
  }
  const BOAT_LOOP = { cx: -43.0, cz: -45.5, rx: 8.5, rz: 5.5 };
  function startBoatCruise() {
    if (!walk) toggleWalk();
    boatCruise = true;
    boatAngle = 0.35;
    cruiseBoat.visible = true;
    portrait = false;
    dialogueFocus = null;
    pitch = 0.28;
    smoothPitch = 0.28;
    smoothWalkDist = 6.2;
    sound?.chime?.('discover');
  }
  function stopBoatCruise() {
    if (!boatCruise) return false;
    boatCruise = false;
    cruiseBoat.visible = false;
    x = -17.2;
    z = -59.5;
    front = 1.65;
    jump = 0;
    velocity = 0;
    moveVx = moveVz = 0;
    return true;
  }
  const npcColliders = [];
  const npcColliderByKey = new Map();
  const flyStartPos = new THREE.Vector3(),
    flyStartLook = new THREE.Vector3(),
    flyStartUp = new THREE.Vector3(),
    camRight = new THREE.Vector3(),
    trailPos = new THREE.Vector3();
  const trail = [],
    foot = new THREE.Vector3(),
    priorFoot = new THREE.Vector3();
  const basis = new THREE.Matrix4(),
    sight = new THREE.Vector3();
  let geometrySolid = null;
  let activeTrees = villageTrees;
  let extraColliders = [];
  let courtSurfaces = [];
  let clearHeading = 0,
    lastProbeX = Infinity,
    lastProbeZ = Infinity,
    nearbyTrees = [];
  let cameraProbe = null;
  let first = true,
    touchGap = 0,
    yardSolids = createCollisionIndex(),
    bridgeHeight = () => null;
  const maxOverviewZoom = 1.65;
  const overviewDistance = (fov = camera.fov) => {
    const framing = Math.min(1.0, camera.aspect / 1.08);
    return ((RADIUS + 10) / Math.sin(THREE.MathUtils.degToRad(fov * 0.5) * framing)) * 1.13;
  };
  function select(key) {
    if (!views[key]) return;
    const switched = key !== view || walk;
    if (switched && !first) {
      flyStartPos.copy(camera.position);
      flyStartLook.copy(lookState);
      flyStartUp.copy(camera.up);
      flyTime = 0;
      flyDuration = key === 'village' || view === 'village' ? 1.15 : 1.05;
      flyArcLift = key === 'village' || view === 'village' ? 14 : 18;
    }
    view = key;
    walk = false;
    portrait = false;
    dialogueFocus = null;
    walker.root.visible = dog.root.visible = boyShade.visible = dogShade.visible = false;
    if (avatars.dog) avatars.dog.root.visible = false;
    if (avatars.cat) avatars.cat.root.visible = false;
    keys.clear();
    zoom = 1;
    const v = views[key];
    heading = v.heading || 0;
    pitch = v.pitch || 0.5;
    range = v.range || 0;
    if (key === 'village') {
      orbitDir.copy(directionAt(1.77, -11.57));
      orbitUp.copy(north).projectOnPlane(orbitDir).normalize().applyAxisAngle(orbitDir, -.226);
    }
    onChange(view, walk);
  }
  function toggleWalk() {
    if (walk) {
      select(view);
      return;
    }
    [x, z] = spawnNear(...views[view].entry, 0.23);
    heading = views[view].walkHeading || 0;
    clearHeading = heading;
    smoothHeading = heading;
    front = heading + Math.PI;
    pitch = 0.17;
    smoothPitch = pitch;
    zoom = 1;
    jump = 0;
    velocity = 0;
    moveVx = 0;
    moveVz = 0;
    smoothWalkDist = 3.1;
    lastTrailX = Infinity;
    lastTrailZ = Infinity;
    walk = true;
    travel = 0;
    trail.length = 0;
    [dogX, dogZ] = companionEntry();
    dogFront = Math.atan2(x - dogX, z - dogZ);
    trail.push([x, z]);
    walker.root.visible = boyShade.visible = true;
    dog.root.visible = dogShade.visible = dogEnabled;
    cameraProbe = null;
    first = true;
    onChange(view, walk);
    world.focus?.({ preventScroll: true });
  }
  function zoomBy(factor) {
    zoom = clamp(
      zoom * factor,
      view === 'village' && !walk ? 0.56 : walk ? 0.32 : 0.55,
      view === 'village' && !walk ? maxOverviewZoom : 2,
    );
  }
  function rotate(dx, dy) {
    if (flyTime < flyDuration) flyTime = flyDuration;
    if (walk || view !== 'village') {
      heading = Math.atan2(Math.sin(heading - dx * 0.0062), Math.cos(heading - dx * 0.0062));
      pitch = clamp(pitch + dy * 0.0052, walk ? 0.05 : 0.12, walk ? 1.22 : 1.42);
      return;
    }
    orbitRight.crossVectors(orbitUp, orbitDir).normalize();
    orbitDir
      .applyAxisAngle(orbitUp, -dx * 0.0045)
      .applyAxisAngle(orbitRight, -dy * 0.0045)
      .normalize();
    orbitUp.copy(orbitRight).cross(orbitDir).negate().normalize();
  }
  function frameCompanions() {
    if (!walk) return;
    portrait = true;
    heading = front + .20;
    clearHeading = heading;
    pitch = .085;
    zoom = camera.aspect < .9 ? .85 : .64;
    cameraProbe = null;
  }
  function resize(w, h) {
    camera.aspect = w / h;
    // A narrow viewport can put the whole globe beyond the old 720 m far plane.
    // Cover the far limb even at maximum zoom-out and the narrowest transition FOV.
    camera.far = Math.max(720, Math.ceil(overviewDistance(35) * maxOverviewZoom + RADIUS + 32));
    if (view === 'village' && !walk)
      camera.setViewOffset(w, h, -w * (w / h < 0.95 ? 0 : 0.045), h * 0.003, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function standingHeight(px, pz) {
    let best = bridgeHeight(px, pz) ?? groundHeight(px, pz);
    for (const surface of courtSurfaces) {
      const h = surface(px, pz);
      if (h != null) best = Math.max(best, h);
    }
    return best;
  }
  function circleBlocksStep(px, pz, cx, cz, minR, fromX, fromZ) {
    const d2 = (px - cx) ** 2 + (pz - cz) ** 2;
    if (d2 >= minR * minR) return false;
    if (fromX === null || fromZ === null) return true;
    return d2 < (fromX - cx) ** 2 + (fromZ - cz) ** 2 - 1e-6;
  }
  function solidAt(px, pz, radius = 0.14, ignoreNpc = false, fromX = null, fromZ = null) {
    if (geometrySolid?.(px, pz, radius) || yardSolids.solidAt(px, pz, radius)) return true;
    if (!ignoreNpc) {
      for (const npc of npcColliders) {
        const mr = (npc.r || 0.42) + radius;
        if (circleBlocksStep(px, pz, npc.x, npc.z, mr, fromX, fromZ)) return true;
      }
      for (const ex of extraColliders) {
        const mr = (ex.r || 0.5) + radius;
        if (circleBlocksStep(px, pz, ex.x, ex.z, mr, fromX, fromZ)) return true;
      }
      for (const [tx, tz, , th] of activeTrees) {
        const tr = Math.max(0.24, Math.min(0.72, 0.075 * (th || 4)));
        if (circleBlocksStep(px, pz, tx, tz, tr + radius, fromX, fromZ)) return true;
      }
    }
    return false;
  }
  function canStep(px, pz, radius = 0.14, fromX = null, fromZ = null) {
    if (solidAt(px, pz, radius, false, fromX, fromZ)) return false;
    const deck = bridgeHeight(px, pz);
    if (deck != null) {
      // Keep feet within both handrails while preserving the ramp exits.
      const d = waterDistance(px, pz);
      return (
        d > -0.12 ||
        (bridgeHeight(px, pz - radius) != null && bridgeHeight(px, pz + radius) != null)
      );
    }
    const d = waterDistance(px, pz);
    return d >= radius || wadeable(px, pz, 0.12);
  }
  function spawnNear(px, pz, radius) {
    if (canStep(px, pz, radius)) return [px, pz];
    for (let ring = 0.35; ring <= 8; ring += 0.45)
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8,
          nx = px + ring * Math.cos(a),
          nz = pz + ring * Math.sin(a);
        if (canStep(nx, nz, radius)) return [nx, nz];
      }
    return [px, pz];
  }
  function companionEntry() {
    // Test the whole link so a thin garden wall cannot separate the pair at spawn.
    for (const distance of [1.14, 0.85, 0.54])
      for (let k = 0; k < 12; k++) {
        const angle = heading + 1.98 + (k * Math.PI) / 6,
          dx = Math.sin(angle) * distance,
          dz = Math.cos(angle) * distance;
        let clear = true;
        for (let i = 1; i <= 7 && clear; i++)
          clear = canStep(x + (dx * i) / 7, z + (dz * i) / 7, 0.18);
        if (clear) return [x + dx, z + dz];
      }
    return [x, z];
  }
  function pose(root, px, pz, height, angle) {
    const frame = axes(px, pz);
    pointAt(px, pz, height, root.position);
    root.quaternion.setFromRotationMatrix(basis.makeBasis(frame.east, frame.up, frame.south));
    root.rotateY(angle);
    return frame;
  }
  function advanceDog(dt) {
    const last = trail.at(-1);
    if (!last || Math.hypot(x - last[0], z - last[1]) > 0.16) trail.push([x, z]);
    // Reuse the boy's traversed path so the companion follows corners and bridge ramps.
    // Let it wait to one side while its handler is standing still.
    const near = Math.hypot(x - dogX, z - dogZ);
    let moved = 0;
    if (near < 0.65) {
      const away = Math.atan2(dogX - x, dogZ - z);
      const step = Math.min(0.7 - near, dt * 4.8);
      for (const delta of [0, 0.7, -0.7, 1.24, -1.24]) {
        const nx = dogX + step * Math.sin(away + delta),
          nz = dogZ + step * Math.cos(away + delta);
        if (canStep(nx, nz, 0.17)) {
          dogX = nx;
          dogZ = nz;
          dogFront = away + delta;
          moved = step;
          break;
        }
      }
    } else if (near > 1.35 || trail.length > 10) {
      let remaining = Math.min(dt * (near > 3 ? 5.4 : 3.15), Math.max(0, near - 0.85) + 0.1);
      while (trail.length && remaining > 0.001) {
        const [tx, tz] = trail[0],
          d = Math.hypot(tx - dogX, tz - dogZ);
        if (d < 0.07) {
          trail.shift();
          continue;
        }
        const step = Math.min(remaining, d, 0.12),
          nx = dogX + ((tx - dogX) * step) / d,
          nz = dogZ + ((tz - dogZ) * step) / d;
        if (!canStep(nx, nz, 0.17)) break;
        dogFront = Math.atan2(nx - dogX, nz - dogZ);
        dogX = nx;
        dogZ = nz;
        remaining -= step;
        moved += step;
      }
    }
    if (near > 2.1) dogWasFar = true;
    else if (dogWasFar && near < 1.15) {
      dogWasFar = false;
      dog.hop?.();
    }
    if (portrait) {
      const delta = heading - dogFront;
      dogFront += Math.atan2(Math.sin(delta),Math.cos(delta)) * (1-Math.exp(-4*dt));
    }
    const h = standingHeight(dogX, dogZ);
    pose(dog.root, dogX, dogZ, h, dogFront);
    dogShade.position.copy(dog.root.position).multiplyScalar(1 + 0.019 / (RADIUS + h));
    dogShade.quaternion.copy(dog.root.quaternion);
    const dogSpeed = moved / Math.max(0.001, dt);
    if (waterDistance(dogX, dogZ) < 0.05 && bridgeHeight(dogX, dogZ) == null && dogSpeed > 0.25 && time - lastDogRipple > 0.34) {
      spawnRipple(dogX, dogZ, 0.72);
      lastDogRipple = time;
    }
    dog.animate(dt, time, dogSpeed);
  }
  function cameraClearance(angle, dist, frame, tilt) {
    if (Math.hypot(x - lastProbeX, z - lastProbeZ) > 1.0) {
      nearbyTrees = activeTrees.filter(
        ([tx, tz]) => Math.abs(tx - x) < 19 && Math.abs(tz - z) < 19,
      );
      lastProbeX = x;
      lastProbeZ = z;
    }
    sight
      .copy(frame.east)
      .multiplyScalar(Math.sin(angle) * Math.cos(tilt))
      .addScaledVector(frame.south, Math.cos(angle) * Math.cos(tilt))
      .addScaledVector(up, Math.sin(tilt));
    for (let d = 0.52; d <= dist + 0.16; d += 0.18) {
      const sample = eye.copy(look).addScaledVector(sight, Math.min(d, dist));
      const q = mapAt(sample),
        radius = 0.24 + Math.min(0.28, d * 0.06);
      const height = sample.length() - RADIUS - groundHeight(q.x, q.z);
      if (height < 0.24 || solidAt(q.x, q.z, radius, true)) return Math.max(0.62, d - 0.24);
      for (const [tx, tz, type, h] of nearbyTrees) {
        const planDistance = (q.x - tx) ** 2 + (q.z - tz) ** 2;
        const canopy = (type === 'banyan' ? 0.45 : type === 'banana' ? 0.39 : 0.34) * h;
        if (
          planDistance < (radius + 0.15 * h) ** 2 ||
          (height > h * 0.29 && height < h * 1.08 && planDistance < (radius + canopy) ** 2)
        )
          return Math.max(0.62, d - 0.24);
      }
    }
    return dist;
  }
  const PET_TRAITS = {
    dog: { walk: 2.2, sprint: 4.5, jumpVel: 4.05, grav: 12.0, sniffRange: 22 },
    husky: { walk: 2.55, sprint: 5.45, jumpVel: 4.3, grav: 12.0, sniffRange: 14 },
    cat: { walk: 2.35, sprint: 4.75, jumpVel: 5.15, grav: 11.2, sniffRange: 14 },
  };
  const currentTrait = () => PET_TRAITS[activeAvatar] || PET_TRAITS.dog;
  function doJump() {
    const tr = currentTrait();
    velocity = tr.jumpVel;
    jump = 0.001;
    coyoteTimer = 0;
    jumpBuffer = 0;
    landSquash = -0.14;
    sound?.step(
      footSurface(x, z, bridgeHeight),
      pointAt(x, z, standingHeight(x, z), foot),
      'jump',
      1,
      bridgeHeight(x, z) != null,
      { pet: activeAvatar, gait: 'run' },
    );
  }
  function startJump() {
    if (!walk) return;
    if (boatCruise) {
      stopBoatCruise();
      return;
    }
    if (jump <= 0.001 || coyoteTimer > 0) doJump();
    else jumpBuffer = 0.13;
  }
  function march(dt) {
    if (boatCruise) {
      boatAngle += dt * 0.24;
      const bx = BOAT_LOOP.cx + Math.cos(boatAngle) * BOAT_LOOP.rx;
      const bz = BOAT_LOOP.cz + Math.sin(boatAngle) * BOAT_LOOP.rz;
      const nx = BOAT_LOOP.cx + Math.cos(boatAngle + 0.06) * BOAT_LOOP.rx;
      const nz = BOAT_LOOP.cz + Math.sin(boatAngle + 0.06) * BOAT_LOOP.rz;
      const bYaw = Math.atan2(nx - bx, nz - bz);
      const wy = waterLevel(bx, bz) + 0.02 + Math.sin(time * 2.1) * 0.03;
      const frame = pose(cruiseBoat, bx, bz, wy, bYaw);
      cruiseBoat.rotateX(Math.sin(time * 1.7) * 0.025);
      cruiseBoat.rotateZ(Math.cos(time * 1.3) * 0.03);
      x = bx + Math.sin(bYaw) * 0.85;
      z = bz + Math.cos(bYaw) * 0.85;
      front = bYaw;
      pose(walker.root, x, z, wy + 0.30, front);
      walker.root.scale.set(1, 1, 1);
      boyShade.material.uniforms.strength.value = 0;
      walker.animate(dt, time, 0, 0, 0);
      if (time - lastBoatRipple > 0.36) {
        spawnRipple(bx - Math.sin(bYaw) * 1.8, bz - Math.cos(bYaw) * 1.8, 1.35);
        lastBoatRipple = time;
      }
      return frame;
    }
    const tr = currentTrait();
    pointAt(x, z, standingHeight(x, z), priorFoot);
    let f = dialogueFocus
      ? 0
      : Number(keys.has('KeyW') || keys.has('ArrowUp')) -
        Number(keys.has('KeyS') || keys.has('ArrowDown'));
    let r = dialogueFocus
      ? 0
      : Number(keys.has('KeyD') || keys.has('ArrowRight')) -
        Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    const len = Math.hypot(r, f),
      sprinting = keys.has('ShiftLeft') || keys.has('ShiftRight'),
      targetSpeed = sprinting ? tr.sprint : tr.walk;
    const targetVx = len ? ((-f * Math.sin(heading) + r * Math.cos(heading)) * targetSpeed) / len : 0;
    const targetVz = len ? ((-f * Math.cos(heading) - r * Math.sin(heading)) * targetSpeed) / len : 0;
    // Smooth 3C acceleration & deceleration inertia (no harsh instant skating stops)
    const accel = len ? 15 : 12;
    const blend = 1 - Math.exp(-dt * accel);
    moveVx = THREE.MathUtils.lerp(moveVx, targetVx, blend);
    moveVz = THREE.MathUtils.lerp(moveVz, targetVz, blend);
    const curSpeed = Math.hypot(moveVx, moveVz);
    if (curSpeed > 0.04) {
      if (len) portrait = false;
      const dx = moveVx * dt;
      const dz = moveVz * dt;
      const stepRadius = petScale ? 0.14 : 0.20; // Larger footprint for the human fallback.
      const steps = Math.max(1, Math.ceil((curSpeed * dt) / 0.125));
      for (let i = 0; i < steps; i++) {
        const frame = axes(x, z);
        const direction = frame.up
          .multiplyScalar(RADIUS + standingHeight(x, z))
          .addScaledVector(frame.east, dx / steps)
          .addScaledVector(frame.south, dz / steps);
        const next = mapAt(direction.normalize());
        if (canStep(next.x, next.z, stepRadius, x, z)) {
          x = next.x;
          z = next.z;
        } else if (canStep(next.x, z, stepRadius, x, z)) x = next.x;
        else if (canStep(x, next.z, stepRadius, x, z)) z = next.z;
      }
      const desired = Math.atan2(dx, dz);
      const turnDelta = Math.atan2(Math.sin(desired - front), Math.cos(desired - front));
      front += turnDelta * (1 - Math.exp(-15 * dt));
      turnRate = THREE.MathUtils.lerp(turnRate, turnDelta / Math.max(0.016, dt), 1 - Math.exp(-dt * 12));
    } else {
      moveVx = moveVz = 0;
      turnRate = THREE.MathUtils.lerp(turnRate, 0, 1 - Math.exp(-dt * 10));
      if (dialogueFocus) {
        const desired = Math.atan2(dialogueFocus.x - x, dialogueFocus.z - z);
        front +=
          Math.atan2(Math.sin(desired - front), Math.cos(desired - front)) * (1 - Math.exp(-8 * dt));
      }
    }
    const speed = targetSpeed;
    const wasAirborne = jump > 0;
    if (jump <= 0.001) coyoteTimer = 0.12;
    else coyoteTimer = Math.max(0, coyoteTimer - dt);
    if (jumpBuffer > 0) {
      jumpBuffer = Math.max(0, jumpBuffer - dt);
      if (jump <= 0.001) doJump();
    }
    jump = Math.max(0, jump + velocity * dt);
    velocity = jump > 0 ? velocity - tr.grav * dt : 0;
    if (wasAirborne && jump <= 0.001) landSquash = 0.16;
    landSquash *= Math.exp(-dt * 14);
    const height = standingHeight(x, z);
    const frame = pose(walker.root, x, z, height + jump, front);
    if (Math.abs(landSquash) > 0.003) {
      const sy = 1 - landSquash;
      const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
      walker.root.scale.set(sxz, sy, sxz);
    } else if (walker.root.scale.y !== 1) {
      walker.root.scale.set(1, 1, 1);
    }
    pointAt(x, z, height, foot);
    pointAt(x, z, height + 0.019, boyShade.position);
    boyShade.quaternion.copy(walker.root.quaternion);
    boyShade.material.uniforms.strength.value = 0.24 / (1 + jump * 4);
    boyShade.scale.setScalar(1 + jump * 0.45);
    const distance = foot.distanceTo(priorFoot),
      actualSpeed = distance / Math.max(0.001, dt);
    const curSurf = footSurface(x, z, bridgeHeight);
    if (wasInWater && curSurf !== 'water' && !jump) {
      walker.triggerAction?.('wet_shake', { particles: 'water' });
      sound?.petActionSfx?.(activeAvatar === 'dog' ? 'shiba' : activeAvatar, 'wet_shake');
    }
    wasInWater = curSurf === 'water';
    if (!jump) {
      if (wasAirborne) {
        walker.spawnParticles?.(curSurf === 'water' ? 'water' : 'dust', 7);
      } else if (actualSpeed > 3.2 && curSpeed > 2.2 && time - lastSprintDust > 0.26) {
        lastSprintDust = time;
        walker.spawnParticles?.(curSurf === 'water' ? 'water' : 'dust', 4);
      }
      travel += distance;
      if (wasAirborne || travel > (speed > tr.walk + 0.55 ? 0.62 : 0.52)) {
        const onBridge = bridgeHeight(x, z) != null;
        const isRun = speed > tr.walk + 0.55 || actualSpeed > tr.walk + 0.55;
        const surf = curSurf;
        sound?.step(
          surf,
          foot,
          wasAirborne ? 'land' : 'step',
          isRun ? 1.12 : 0.84,
          onBridge,
          { pet: activeAvatar, gait: isRun ? 'run' : 'walk' },
        );
        if (surf === 'water' && time - lastBoyRipple > 0.22) {
          spawnRipple(x, z, wasAirborne ? 1.35 : 1.0);
          lastBoyRipple = time;
        }
        travel = 0;
      }
    }
    walker.animate(dt, time, actualSpeed, jump, turnRate);
    // Update 8-point GPU grass-bending trail (slot 0 tracks feet; BellyRoll/SniffDig widens press weight)
    pointAt(x, z, height, trailPos);
    const actName = walker.currentActionName;
    const pressWeight = actName === 'BellyRoll' ? 1.48 : actName === 'SniffDig' ? 1.25 : 1.0;
    trailUniform.value[0].set(trailPos.x, trailPos.y, trailPos.z, jump > 0.25 ? 0 : pressWeight);
    if ((jump <= 0.15 && Math.hypot(x - lastTrailX, z - lastTrailZ) > 0.32) || actName === 'BellyRoll') {
      const slot = 1 + (trailCursor++ % 6);
      trailUniform.value[slot].set(trailPos.x, trailPos.y, trailPos.z, pressWeight * 0.95);
      lastTrailX = x;
      lastTrailZ = z;
    }
    if (dogEnabled) advanceDog(dt);
    return frame;
  }
  function update(dt) {
    time += dt;
    if (paused) return;
    updateRipples(dt);
    // Smooth spring recovery for grass-bending trail slots
    for (let i = 1; i < 7; i++) {
      const tr = trailUniform.value[i];
      if (tr.w > 0) tr.w = Math.max(0, tr.w - dt * 0.72);
    }
    if (!walk && trailUniform.value[0].w > 0) {
      trailUniform.value[0].w = Math.max(0, trailUniform.value[0].w - dt * 2.0);
    }
    // Keep both faces inside the narrower horizontal field of a standing phone, with subtle sprint FOV boost.
    const moveSpd = walk ? Math.hypot(moveVx, moveVz) : 0;
    const sprintBoost = walk && !portrait && !dialogueFocus && moveSpd > 3.2 ? Math.min(4.2, (moveSpd - 3.0) * 1.9) : 0;
    const targetFov = (portrait && camera.aspect < .9 ? 52 : dialogueFocus ? 35 : 38) + sprintBoost;
    smoothFov = THREE.MathUtils.lerp(smoothFov, targetFov, 1 - Math.exp(-dt * 7.5));
    if (Math.abs(camera.fov - smoothFov) > 0.04) {
      camera.fov = smoothFov;
      camera.updateProjectionMatrix();
    }
    if (!walk) {
      let dx =
        Number(keys.has('ArrowRight') || keys.has('KeyD')) -
        Number(keys.has('ArrowLeft') || keys.has('KeyA'));
      let dy =
        Number(keys.has('ArrowDown') || keys.has('KeyS')) -
        Number(keys.has('ArrowUp') || keys.has('KeyW'));
      if (dx || dy) rotate(dx * 145 * dt, dy * 125 * dt);
    }
    if (!walk && view === 'village') {
      eye.copy(orbitDir).multiplyScalar(overviewDistance() * zoom);
      look.set(0, 0, 0);
      up.copy(orbitUp);
      // The longer portrait axis leaves room above the village for its sun and cloud banks.
      if (camera.aspect < 0.95) up.applyAxisAngle(orbitDir, -0.75 * (1 - camera.aspect / 1.6));
    } else {
      const v = views[view],
        px = walk ? x : v.x,
        pz = walk ? z : v.z;
      const frame = walk ? march(dt) : axes(px, pz);
      const lookLift = petScale ? (portrait ? 0.44 : 0.62) : (portrait ? 0.96 : 1.34);
      const h = walk
        ? (boatCruise ? Math.max(groundHeight(x, z), waterLevel(x, z)) + 0.85 : standingHeight(x, z) + lookLift + jump)
        : Math.max(groundHeight(px, pz), 0) + v.h;
      pointAt(walk ? x : px, walk ? z : pz, h, look);
      if (portrait && dogEnabled) {
        const weight = camera.aspect < .9 ? .48 : .38;
        look.addScaledVector(frame.east,(dogX-x)*weight).addScaledVector(frame.south,(dogZ-z)*weight);
      }
      if (walk && dialogueFocus) {
        // Centre the actual speaker even if the player approached from off screen.
        const { x: nx, z: nz, lift } = dialogueFocus;
        pointAt(nx, nz, standingHeight(nx, nz) + lift, look);
      }
      up.copy(frame.up);
      // Smoothly follow user's chosen heading/pitch without ever hijacking yaw or getting stuck on walls!
      if (walk) {
        if (first) {
          smoothHeading = heading;
          smoothPitch = pitch;
        } else {
          const rotBlend = 1 - Math.exp(-dt * 16);
          const dHead = Math.atan2(Math.sin(heading - smoothHeading), Math.cos(heading - smoothHeading));
          smoothHeading = Math.atan2(
            Math.sin(smoothHeading + dHead * rotBlend),
            Math.cos(smoothHeading + dHead * rotBlend),
          );
          smoothPitch = THREE.MathUtils.lerp(smoothPitch, pitch, rotBlend);
        }
      }
      // Soft Over-the-Shoulder framing tailored to pet hero scale (~2.35m intimate low-angle view; wider on boat cruise)
      const shoulderRoom = THREE.MathUtils.smoothstep(camera.aspect, 0.38, 0.94);
      const petDistance = 2.35 + (portrait ? 0 : (1 - shoulderRoom) * 0.48);
      let dist = (walk ? (boatCruise ? 6.2 : petScale ? petDistance : 3.05) : range) * zoom;
      let cameraHeading = walk ? (boatCruise ? front + Math.PI + 0.35 : smoothHeading) : heading;
      let activePitch = walk ? (boatCruise ? 0.26 : smoothPitch) : pitch;
      if (walk && dialogueFocus) {
        cameraHeading = Math.atan2(x - dialogueFocus.x, z - dialogueFocus.z) + 0.24;
        activePitch = 0.13;
        dist = 3.7 + (1 - shoulderRoom) * 0.85;
      }
      if (walk) {
        const requested = dist;
        dist = cameraClearance(cameraHeading, requested, frame, activePitch);
        clearHeading = cameraHeading;
        // Pull camera in rapidly near walls so it never clips, release gently when leaving alleys.
        const rate = dist < smoothWalkDist ? 18 : 7.5;
        smoothWalkDist = first ? dist : THREE.MathUtils.lerp(smoothWalkDist, dist, 1 - Math.exp(-dt * rate));
        dist = Math.min(dist, smoothWalkDist);
        // Smooth over-the-shoulder lateral offset (fades gracefully in tight alleys or portrait mode)
        const alleyFactor = THREE.MathUtils.smoothstep(dist, 1.0, 2.1);
        const targetShoulder = portrait || dialogueFocus ? 0 : shoulderSide * (petScale ? 0.3 : 0.44) * alleyFactor * shoulderRoom;
        smoothShoulder = THREE.MathUtils.lerp(smoothShoulder, targetShoulder, 1 - Math.exp(-dt * 9));
        camRight
          .copy(frame.east)
          .multiplyScalar(Math.cos(cameraHeading))
          .addScaledVector(frame.south, -Math.sin(cameraHeading));
        look.addScaledVector(camRight, smoothShoulder * 0.82);
      }
      eye
        .copy(look)
        .addScaledVector(frame.east, Math.sin(cameraHeading) * Math.cos(activePitch) * dist)
        .addScaledVector(frame.south, Math.cos(cameraHeading) * Math.cos(activePitch) * dist)
        .addScaledVector(up, Math.sin(activePitch) * dist);
      if (walk && Math.abs(smoothShoulder) > 0.005) {
        eye.addScaledVector(camRight, smoothShoulder * 0.18);
      }
    }
    // Great-circle arc easing keeps the camera gracefully outside the globe between distant landmarks.
    const k = first ? 1 : 1 - Math.exp(-dt * (walk ? 8.5 : 5.8));
    if (first) {
      camera.position.copy(eye);
      camera.up.copy(up);
      lookState.copy(look);
      flyTime = flyDuration;
    } else if (!walk && flyTime < flyDuration) {
      flyTime = Math.min(flyDuration, flyTime + dt);
      const u = flyTime / flyDuration;
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      const v1 = flyStartPos.clone().normalize(),
        v2 = eye.clone().normalize();
      const angle = v1.angleTo(v2);
      if (angle > 0.001) {
        const axis = new THREE.Vector3().crossVectors(v1, v2).normalize();
        v1.applyAxisAngle(axis, angle * ease);
      }
      const baseR = THREE.MathUtils.lerp(flyStartPos.length(), eye.length(), ease);
      const lift = Math.sin(ease * Math.PI) * flyArcLift * Math.min(1, angle * 1.45);
      camera.position.copy(v1).multiplyScalar(baseR + lift);
      camera.up.copy(flyStartUp).lerp(up, ease).normalize();
      lookState.copy(flyStartLook).lerp(look, ease);
    } else {
      const oldRadius = camera.position.length();
      const v1 = camera.position.clone().normalize(),
        v2 = eye.clone().normalize();
      const angle = v1.angleTo(v2);
      if (angle > 0.001) {
        const axis = new THREE.Vector3().crossVectors(v1, v2).normalize();
        v1.applyAxisAngle(axis, angle * k);
      }
      camera.position.copy(v1).multiplyScalar(THREE.MathUtils.lerp(oldRadius, eye.length(), k));
      camera.up.lerp(up, k).normalize();
      lookState.lerp(look, k);
      if (walk) {
        const q = mapAt(camera.position);
        if (solidAt(q.x, q.z, 0.15, true)) {
          camera.position.copy(eye);
          camera.up.copy(up);
          lookState.copy(look);
        }
      }
    }
    safeLook.copy(lookState);
    camera.lookAt(safeLook);
    camera.updateMatrixWorld();
    first = false;
  }
  function pointerDistance() {
    const a = [...pointers.values()];
    return a.length > 1 ? Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) : 0;
  }
  world.addEventListener('pointerdown', (e) => {
    if (paused) return;
    if (walk) world.focus?.({ preventScroll: true });
    if (e.pointerType === 'mouse') pointers.clear();
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    world.setPointerCapture?.(e.pointerId);
    touchGap = pointerDistance();
  });
  world.addEventListener('pointermove', (e) => {
    if (paused) return;
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      pointers.delete(e.pointerId);
      return;
    }
    const dx = e.clientX - p[0],
      dy = e.clientY - p[1];
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const gap = pointerDistance();
      if (touchGap > 0 && gap > 0) zoomBy(touchGap / gap);
      touchGap = gap;
    } else rotate(dx, dy);
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    touchGap = pointerDistance();
  };
  world.addEventListener('pointerup', release);
  world.addEventListener('pointercancel', release);
  world.addEventListener('lostpointercapture', release);
  world.addEventListener(
    'wheel',
    (e) => {
      if (paused) return;
      e.preventDefault();
      zoomBy(Math.exp(clamp(e.deltaY, -250, 250) * 0.0013));
    },
    { passive: false },
  );
  const movement = [
    'Space',
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowRight',
    'ArrowLeft',
    'ShiftLeft',
    'ShiftRight',
  ];
  window.addEventListener('keydown', (e) => {
    if (paused) return;
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      !movement.includes(e.code) ||
      (e.code === 'Space' && e.target?.tagName === 'BUTTON')
    )
      return;
    e.preventDefault();
    keys.add(e.code);
    if (e.code === 'Space' && !e.repeat) startJump();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    pointers.clear();
  });
  const setTouchKey = (code, active) => {
    if (active) {
      keys.add(code);
      if (code === 'Space') startJump();
    } else keys.delete(code);
  };
  select('village');
  return {
    select,
    standingHeight,
    toggleWalk,
    frameCompanions,
    toggleShoulder() {
      shoulderSide *= -1;
      return shoulderSide > 0 ? 'right' : 'left';
    },
    addNpcCollider(nx, nz, r = 0.48, key = null) {
      if (key && npcColliderByKey.has(key)) {
        const rec = npcColliderByKey.get(key);
        rec.x = nx;
        rec.z = nz;
        rec.r = r;
        return;
      }
      const rec = { x: nx, z: nz, r };
      npcColliders.push(rec);
      if (key) npcColliderByKey.set(key, rec);
    },
    upsertNpcCollider(key, nx, nz, r = 0.48) {
      this.addNpcCollider(nx, nz, r, key);
    },
    removeNpcCollider(key) {
      const rec = npcColliderByKey.get(key);
      if (!rec) return;
      npcColliderByKey.delete(key);
      const idx = npcColliders.indexOf(rec);
      if (idx >= 0) npcColliders.splice(idx, 1);
    },
    clearNpcColliders() {
      npcColliders.length = 0;
      npcColliderByKey.clear();
    },
    setPaused(flag) {
      paused = Boolean(flag);
      if (paused) {
        keys.clear();
        pointers.clear();
        moveVx = 0;
        moveVz = 0;
      }
    },
    get isPaused() { return paused; },
    setDogEnabled(enabled) {
      dogEnabled = Boolean(enabled);
      dog.root.visible = dogShade.visible = walk && dogEnabled;
    },
    setAvatars({ dogHero, huskyHero, catHero }) {
      if (dogHero) {
        if (fallbackBoy.root.parent) {
          fallbackBoy.root.parent.remove(fallbackBoy.root);
          fallbackBoy.root.traverse((o) => {
            if (!o.isMesh) return;
            if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              if (!m) continue;
              m.map?.dispose?.();
              m.emissiveMap?.dispose?.();
              m.dispose?.();
            }
          });
        } else {
          fallbackBoy.root.visible = false;
        }
        avatars.dog = dogHero;
        scene.add(dogHero.root);
        petScale = true;
      }
      if (huskyHero) {
        avatars.husky = huskyHero;
        huskyHero.root.visible = false;
        scene.add(huskyHero.root);
      }
      if (catHero) {
        avatars.cat = catHero;
        catHero.root.visible = false;
        scene.add(catHero.root);
      }
      activeAvatar = 'dog';
      walker = avatars.dog || fallbackBoy;
      if (avatars.dog) avatars.dog.root.visible = walk && walker === avatars.dog;
      if (walk) pose(walker.root, x, z, standingHeight(x, z) + jump, front);
    },
    switchCharacter() {
      const order = ['dog', 'husky', 'cat'].filter((k) => avatars[k]);
      if (order.length <= 1) return activeAvatar;
      const idx = order.indexOf(activeAvatar);
      const nextKey = order[(idx + 1) % order.length];
      if (walker) walker.root.visible = false;
      activeAvatar = nextKey;
      walker = avatars[activeAvatar] || avatars.dog || fallbackBoy;
      if (walker) {
        walker.root.visible = walk;
        if (walk) pose(walker.root, x, z, standingHeight(x, z) + jump, front);
      }
      return activeAvatar;
    },
    get activeCharacter() {
      return activeAvatar;
    },
    get petTrait() {
      return currentTrait();
    },
    get isBoating() {
      return boatCruise;
    },
    startBoatCruise,
    stopBoatCruise,
    get focusPoint() {
      return lookState;
    },
    setDialogueFocus(target) {
      dialogueFocus = target ? {
        x: target.x, z: target.z,
        lift: clamp((target.headPos?.length?.() ?? 0) - RADIUS - standingHeight(target.x, target.z) - 1.12, 0.57, 1.36),
      } : null;
      if (dialogueFocus) keys.clear();
    },
    getSnapshot() {
      return {
        view,
        walk,
        x: Number(x.toFixed(2)),
        z: Number(z.toFixed(2)),
        front: Number(front.toFixed(3)),
        heading: Number(heading.toFixed(3)),
        pitch: Number(pitch.toFixed(3)),
        activeCharacter: activeAvatar,
      };
    },
    restoreSnapshot(snap) {
      if (!snap) return;
      dialogueFocus = null;
      if (snap.activeCharacter && snap.activeCharacter !== activeAvatar && avatars[snap.activeCharacter]) {
        walker.root.visible = false;
        activeAvatar = snap.activeCharacter;
        walker = avatars[activeAvatar] || avatars.dog || fallbackBoy;
      }
      const targetView = snap.view && views[snap.view] ? snap.view : 'village';
      if (snap.walk) {
        view = targetView;
        [x, z] = spawnNear(snap.x ?? views[view].entry[0], snap.z ?? views[view].entry[1], 0.23);
        heading = Number.isFinite(snap.heading) ? snap.heading : (views[view].walkHeading || 0);
        clearHeading = heading;
        front = Number.isFinite(snap.front) ? snap.front : heading + Math.PI;
        pitch = clamp(Number.isFinite(snap.pitch) ? snap.pitch : 0.17, 0.04, 1.42);
        zoom = 1;
        jump = 0;
        velocity = 0;
        moveVx = 0;
        moveVz = 0;
        walk = true;
        portrait = false;
        walker.root.visible = boyShade.visible = true;
        dog.root.visible = dogShade.visible = dogEnabled;
        pose(walker.root, x, z, standingHeight(x, z), front);
        cameraProbe = null;
        first = true;
        onChange(view, walk);
      } else {
        select(targetView);
      }
    },
    petHero() {
      if (!walk) return null;
      walker.celebrate?.();
      if (activeAvatar === 'cat') {
        sound?.meow?.();
      } else {
        sound?.bark?.();
      }
      return activeAvatar;
    },
    triggerPetAction(kind, opts) {
      if (!walk) return null;
      return walker.triggerAction?.(kind, opts) || null;
    },
    petDog() {
      if (!walk) return false;
      walker.celebrate?.();
      sound?.bark?.();
      return true;
    },
    get dogRoot() {
      return dogEnabled ? dog.root : walker.root;
    },
    zoomBy,
    resize,
    update,
    setTouchKey,
    setNightFactor(value) {
      const n = clamp(value, 0, 1);
      avatars.dog?.setNight(n);
      avatars.husky?.setNight(n);
      avatars.cat?.setNight(n);
    },
    setCollision(data, deck, solids, yard = [], trees = null, animalColliders = null) {
      const footprints = solids
        ? yard
        : data.filter((b) => (!b.key || b.key === String(b.id)) && ![1, 2, 3, 6, 8, 25, 30].includes(b.id)).concat(yard);
      // Small courtyard objects are procedural and absent from the building cross-sections.
      yardSolids = createCollisionIndex();
      for (const { corners } of footprints) {
        if (corners?.length >= 3) yardSolids.addSection([[...corners.flat(), ...corners[0]]]);
      }
      const decks = (data || []).map((b) => b.deckHeight).filter(Boolean);
      bridgeHeight = (px, pz) => {
        const bridge = deck?.(px, pz);
        if (bridge != null) return bridge;
        for (const surface of decks) {
          const height = surface(px, pz);
          if (height != null) return height;
        }
        return null;
      };
      geometrySolid = solids || null;
      if (Array.isArray(trees)) {
        activeTrees = trees;
        lastProbeX = Infinity;
      }
      if (Array.isArray(animalColliders)) {
        extraColliders = animalColliders;
      }
      courtSurfaces = (data || []).map((b) => b.courtHeight).filter(Boolean);
    },
    get state() {
      return {
        view,
        walk,
        zoom,
        x,
        z,
        dogX,
        dogZ,
        jump,
        petAction: walk ? walker.currentActionName : null,
        triggerPetAction: (kind, opts) => (walk ? walker.triggerAction?.(kind, opts) || null : null),
        surface: walk ? footSurface(x, z, bridgeHeight) : null,
      };
    },
  };
}
