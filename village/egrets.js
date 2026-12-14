import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointAt, directionAt } from './terrain.js';

const TAU = Math.PI * 2;
function tinted(g, colour) {
  const c = new THREE.Color(colour),
    a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function ellipsoid(x, y, z, rx, ry, rz, c) {
  const g = new THREE.SphereGeometry(1, 10, 7).scale(rx, ry, rz).translate(x, y, z);
  return tinted(g, c);
}
function stroke(a, b, r, s, c) {
  const start = new THREE.Vector3(...a),
    end = new THREE.Vector3(...b),
    dir = end.clone().sub(start);
  const g = new THREE.CylinderGeometry(s, r, dir.length(), 7).applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
  );
  g.translate(...start.add(end).multiplyScalar(0.5).toArray());
  return tinted(g, c);
}
function wing() {
  // Graceful swept-back gull/egret wing: clear forward leading edge (+Z), swept wingtip (-Z).
  const vertices = [
    [0.035, 0.035, 0.15],
    [0.36, 0.105, 0.10],
    [0.68, 0.04, -0.02],
    [0.86, -0.01, -0.16],
    [0.72, 0.012, -0.18],
    [0.66, 0.008, -0.22],
    [0.56, 0.036, -0.20],
    [0.48, 0.032, -0.24],
    [0.36, 0.072, -0.21],
    [0.22, 0.064, -0.17],
    [0.035, 0.02, -0.11],
    [0.35, 0.135, -0.03],
  ];
  const ix = [];
  for (let i = 0; i < 11; i++) ix.push(11, i, (i + 1) % 11);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices.flat(), 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return tinted(g, '#f8f3e4');
}
export function createEgrets(scene) {
  const pieces = [
    ellipsoid(0, 0, 0, 0.085, 0.092, 0.24, '#f0ebdc'),
    // Extended graceful white neck & head clearly leading toward +Z (flight direction)
    stroke([0, 0.02, 0.16], [0, 0.09, 0.30], 0.048, 0.038, '#f8f4e6'),
    stroke([0, 0.085, 0.29], [0, 0.115, 0.38], 0.038, 0.034, '#f8f4e6'),
    ellipsoid(0, 0.122, 0.39, 0.052, 0.048, 0.072, '#faf6ea'),
    // Crisp golden-amber beak pointing straight forward (+Z)
    stroke([0, 0.12, 0.43], [0, 0.112, 0.62], 0.026, 0.005, '#d99636'),
    // Compact white tail fan (-Z)
    ellipsoid(0, 0.005, -0.24, 0.072, 0.024, 0.11, '#ece6d6'),
  ];
  for (const x of [-0.028, 0.028])
    pieces.push(stroke([x, -0.028, -0.14], [x, -0.036, -0.32], 0.010, 0.005, '#6e6050'));
  const geometry = mergeGeometries(pieces);
  for (const g of pieces) g.dispose();
  const eggshell = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const bodies = new THREE.InstancedMesh(geometry, eggshell, 6),
    wings = new THREE.InstancedMesh(wing(), eggshell, 12);
  bodies.name = '白鹭 · 湖面与稻田';
  wings.name = '白鹭飞羽';
  for (const m of [bodies, wings]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  const next = new THREE.Vector3(),
    up = new THREE.Vector3(),
    right = new THREE.Vector3(),
    point = new THREE.Vector3(),
    forward = new THREE.Vector3(),
    pose = new THREE.Matrix4(),
    flap = new THREE.Matrix4(),
    local = new THREE.Matrix4();
  const bank = new THREE.Matrix4();
  // Staggered forward-pointing V-formation offsets (angle lag, radial offset, altitude offset)
  const formation = [
    [0.0, 0.0, 0.3],
    [-0.12, -1.2, 0.0],
    [-0.14, 1.3, 0.15],
    [-0.26, -2.3, -0.15],
    [0.0, 0.0, 0.25],
    [-0.15, 1.4, -0.1],
  ];
  function update(t) {
    for (let i = 0; i < 6; i++) {
      const overLake = i < 4,
        cx = overLake ? -49 : 41,
        cz = overLake ? -43 : -85,
        [lag, radOff, altOff] = formation[i],
        rx = (overLake ? 18 : 10) + radOff,
        rz = (overLake ? 8 : 7) + radOff * 0.55,
        a = t * (overLake ? 0.068 : 0.084) + lag + (overLake ? -0.56 : 1.54);
      const x = cx + rx * Math.cos(a),
        z = cz + rz * Math.sin(a);
      const h = (overLake ? 7.6 : 5.6) + altOff + 0.18 * Math.sin(t * 1.4 + i);
      pointAt(x, z, h, point);
      pointAt(
        cx + rx * Math.cos(a + 0.015),
        cz + rz * Math.sin(a + 0.015),
        h,
        next,
      );
      directionAt(x, z, up);
      forward.subVectors(next, point).projectOnPlane(up).normalize();
      right.crossVectors(up, forward).normalize();
      pose.makeBasis(right, up, forward).setPosition(point);
      // Gentle inward bank along the curved flight path
      pose.multiply(bank.makeRotationZ(0.14));
      bodies.setMatrixAt(i, pose);
      const beat =
        0.12 + (0.1 + 0.37 * Math.max(0, Math.sin(t * 0.75 + i))) * Math.sin(t * 5.3 + i * 0.9);
      for (let j = 0; j < 2; j++) {
        flap.makeRotationZ(beat);
        if (j) flap.premultiply(local.makeScale(-1, 1, 1));
        flap.premultiply(pose);
        wings.setMatrixAt(i * 2 + j, flap);
      }
    }
    bodies.instanceMatrix.needsUpdate = wings.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { update };
}

export function createSkyFlocks(scene) {
  const hullPieces = [
    ellipsoid(0, 0, 0, 0.088, 0.086, 0.22, '#faf6ea'),
    stroke([0, 0.015, 0.14], [0, 0.055, 0.25], 0.052, 0.044, '#faf6ea'),
    ellipsoid(0, 0.062, 0.27, 0.054, 0.048, 0.066, '#fffdf6'),
    stroke([0, 0.056, 0.31], [0, 0.048, 0.44], 0.024, 0.005, '#e29836'),
    ellipsoid(0, 0.004, -0.22, 0.075, 0.020, 0.11, '#8c96a4'),
  ];
  const bodyGeo = mergeGeometries(hullPieces);
  for (const g of hullPieces) g.dispose();

  const wPts = [
    [0.03, 0.03, 0.12],
    [0.32, 0.09, 0.08],
    [0.62, 0.04, -0.02],
    [0.78, -0.01, -0.14],
    [0.54, 0.02, -0.18],
    [0.24, 0.06, -0.15],
    [0.03, 0.02, -0.09],
    [0.30, 0.11, -0.02],
  ];
  const wIx = [];
  for (let i = 0; i < 7; i++) wIx.push(7, i, (i + 1) % 7);
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPts.flat(), 3));
  wGeo.setIndex(wIx);
  wGeo.computeVertexNormals();
  const wingGeo = tinted(wGeo, '#f5efe0');

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const flocks = [
    { cx: -46, cz: -50, rx: 24, rz: 19, alt: 13.5, count: 7, speed: 0.22 },
    { cx: 4, cz: 10, rx: 28, rz: 22, alt: 16.5, count: 6, speed: -0.19 },
    { cx: 44, cz: -72, rx: 22, rz: 16, alt: 14.5, count: 5, speed: 0.21 },
  ];
  const specs = [];
  let bi = 0;
  for (const fl of flocks) {
    for (let k = 0; k < fl.count; k++, bi++) {
      specs.push({
        cx: fl.cx + ((k % 3) - 1) * 3.5,
        cz: fl.cz + (((k + 1) % 3) - 1) * 3.0,
        rx: fl.rx + (k % 3) * 3.8,
        rz: fl.rz + ((k + 1) % 3) * 2.8,
        alt: fl.alt + (k % 3) * 1.6,
        speed: fl.speed * (0.92 + (k % 3) * 0.08),
        phase: (k / fl.count) * Math.PI * 2 + (k % 2) * 0.22,
        scale: 1.08 + (bi % 3) * 0.16,
      });
    }
  }
  const bodies = new THREE.InstancedMesh(bodyGeo, mat, specs.length);
  const wings = new THREE.InstancedMesh(wingGeo, mat, specs.length * 2);
  bodies.name = '天际飞鸟群';
  wings.name = '天际飞鸟羽翼';
  for (const m of [bodies, wings]) {
    m.frustumCulled = false;
    m.castShadow = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  const point = new THREE.Vector3(),
    next = new THREE.Vector3(),
    up = new THREE.Vector3(),
    right = new THREE.Vector3(),
    forward = new THREE.Vector3(),
    pose = new THREE.Matrix4(),
    scaleMat = new THREE.Matrix4(),
    bank = new THREE.Matrix4(),
    flap = new THREE.Matrix4(),
    flip = new THREE.Matrix4();

  function update(t) {
    for (let i = 0; i < specs.length; i++) {
      const sb = specs[i];
      const a = t * sb.speed + sb.phase;
      const na = a + sb.speed * 0.14;
      const bx = sb.cx + Math.cos(a) * sb.rx;
      const bz = sb.cz + Math.sin(a) * sb.rz;
      const nx = sb.cx + Math.cos(na) * sb.rx;
      const nz = sb.cz + Math.sin(na) * sb.rz;
      const alt = sb.alt + Math.sin(t * 1.3 + sb.phase) * 1.2;
      const nalt = sb.alt + Math.sin(t * 1.3 + sb.phase + 0.15) * 1.2;
      pointAt(bx, bz, alt, point);
      pointAt(nx, nz, nalt, next);
      directionAt(bx, bz, up);
      forward.subVectors(next, point).projectOnPlane(up).normalize();
      right.crossVectors(up, forward).normalize();
      pose.makeBasis(right, up, forward).setPosition(point);
      pose.multiply(bank.makeRotationZ((sb.speed > 0 ? -0.18 : 0.18) + Math.sin(t * 2.1 + sb.phase) * 0.08));
      pose.multiply(scaleMat.makeScale(sb.scale, sb.scale, sb.scale));
      bodies.setMatrixAt(i, pose);
      // Smooth 60fps analytic flapping matching egrets seamlessly
      const beat = 0.08 + (0.14 + 0.42 * Math.max(0, Math.sin(t * 0.88 + sb.phase))) * Math.sin(t * 6.2 + i * 1.05);
      for (let j = 0; j < 2; j++) {
        flap.makeRotationZ(beat);
        if (j) flap.premultiply(flip.makeScale(-1, 1, 1));
        flap.premultiply(pose);
        wings.setMatrixAt(i * 2 + j, flap);
      }
    }
    bodies.instanceMatrix.needsUpdate = wings.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { update };
}
