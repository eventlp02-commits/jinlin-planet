import * as THREE from 'three';
import {
  RADIUS,
  directionAt,
  pointAt,
  renderedGroundHeight,
  mapAt,
  waterLevel,
} from './terrain.js';
import { paintArchitecture } from './architecture-material.js';
import { paintOrchard } from './orchard.js';
import { createCollisionIndex } from './collision.js';
import { facadeLighting } from './facade-light.js';
import { courtyardWalls, lanternPosts } from './layout.js';
import { mergeGeometries } from './vendor/utils/BufferGeometryUtils.js';

const FILE = (name) => globalThis.jinlinArt?.[name] || new URL('./art/' + name, import.meta.url);
const Y = new THREE.Vector3(0, 1, 0);

async function checkedFetch(name) {
  const result = await fetch(FILE(name));
  if (!result.ok) throw new Error(`原创模型资源 ${name} 读取失败（${result.status}）`);
  return result;
}

async function geometryBuffer(onChunk = null) {
  const embedded = globalThis.jinlinArt?.['geometry.gz'];
  if (embedded instanceof ArrayBuffer) {
    onChunk?.(1);
    return embedded;
  }
  const resp = await checkedFetch('geometry.gz');
  let bytes;
  const total = Number(resp.headers.get('content-length') || 6319003);
  if (resp.body?.getReader && onChunk) {
    const reader = resp.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      onChunk(Math.min(1, received / Math.max(1, total)));
    }
    const merged = new Uint8Array(received);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.byteLength;
    }
    bytes = merged.buffer;
  } else {
    bytes = await resp.arrayBuffer();
    onChunk?.(1);
  }
  const signature = new Uint8Array(bytes, 0, 2);
  // Static servers may already have decoded this file via Content-Encoding.
  if (signature[0] !== 31 || signature[1] !== 139) return bytes;
  const unpack = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(unpack).arrayBuffer();
}

async function pigments(info, night) {
  const image = await createImageBitmap(await (await checkedFetch('pigments.webp')).blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const { tile, count, columns } = info;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = tile;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const stride = tile * tile * 4;
  const pixels = new Uint8Array(stride * count);
  for (let i = 0; i < count; i++) {
    ctx.drawImage(
      image,
      (i % columns) * tile,
      Math.floor(i / columns) * tile,
      tile,
      tile,
      0,
      0,
      tile,
      tile,
    );
    pixels.set(ctx.getImageData(0, 0, tile, tile).data, i * stride);
  }
  image.close();
  const atlas = new THREE.DataArrayTexture(pixels, tile, tile, count);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.wrapS = atlas.wrapT = THREE.RepeatWrapping;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = true;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.91,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  material.shadowSide = THREE.DoubleSide;
  paintArchitecture(material, atlas, night);
  return material;
}

export function attributes(buffer, m) {
  const indexType = m.small ? Uint16Array : Uint32Array;
  return {
    p: new Int16Array(buffer, m.p, m.v * 3),
    n: new Int8Array(buffer, m.n, m.v * 3),
    u: new Int16Array(buffer, m.u, m.v * 2),
    c: new Uint8Array(buffer, m.c, m.v * 3),
    l: new Uint8Array(buffer, m.l, m.v),
    s: new Uint8Array(buffer, m.s, m.v),
    e: new indexType(buffer, m.e, m.i),
  };
}

function assemble(data, positions, normals, colors = data.c) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3, normals instanceof Int8Array));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
  g.setAttribute(
    'uv',
    new THREE.BufferAttribute(
      Float32Array.from(data.u, (v) => v / 256),
      2,
    ),
  );
  g.setAttribute('pigment', new THREE.BufferAttribute(data.l, 1));
  const detail = new Int16Array(data.s.length * 4);
  for (let i = 0; i < data.s.length; i++) {
    detail[i * 4] = data.p[i * 3];
    detail[i * 4 + 1] = data.p[i * 3 + 1];
    detail[i * 4 + 2] = data.p[i * 3 + 2];
    detail[i * 4 + 3] = data.s[i];
  }
  g.setAttribute('joinery', new THREE.BufferAttribute(detail, 4));
  // Repair inverted triangle winding (flipped faces) & strip zero-area degenerate slivers at load time.
  const srcIdx = data.e;
  const cleanIdx = new (srcIdx.constructor)(srcIdx.length);
  let outLen = 0;
  for (let i = 0; i < srcIdx.length; i += 3) {
    const i0 = srcIdx[i],
      i1 = srcIdx[i + 1],
      i2 = srcIdx[i + 2];
    const a = i0 * 3,
      b = i1 * 3,
      c = i2 * 3;
    const abx = positions[b] - positions[a],
      aby = positions[b + 1] - positions[a + 1],
      abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a],
      acy = positions[c + 1] - positions[a + 1],
      acz = positions[c + 2] - positions[a + 2];
    const cx = aby * acz - abz * acy,
      cy = abz * acx - abx * acz,
      cz = abx * acy - aby * acx;
    if (cx * cx + cy * cy + cz * cz < 1e-9) continue;
    const nx = normals[a] + normals[b] + normals[c],
      ny = normals[a + 1] + normals[b + 1] + normals[c + 1],
      nz = normals[a + 2] + normals[b + 2] + normals[c + 2];
    if (cx * nx + cy * ny + cz * nz < 0) {
      cleanIdx[outLen++] = i0;
      cleanIdx[outLen++] = i2;
      cleanIdx[outLen++] = i1;
    } else {
      cleanIdx[outLen++] = i0;
      cleanIdx[outLen++] = i1;
      cleanIdx[outLen++] = i2;
    }
  }
  g.setIndex(new THREE.BufferAttribute(cleanIdx.subarray(0, outLen), 1));
  g.computeBoundingSphere();
  return g;
}

function newMesh(g, material, name) {
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Parallel transport of the survey grid to each anchor retains right-handed
// metre axes even along the rim, where projected east/west map spacing shrinks.
function frameAt(x, z, yaw = 0) {
  const up = directionAt(x, z);
  const q = new THREE.Quaternion().setFromUnitVectors(Y, up);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(Y, yaw));
  return {
    up,
    q,
    east: new THREE.Vector3(1, 0, 0).applyQuaternion(q),
    south: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
  };
}

// Input coordinates are the signed, 1/512 m baked vertex values.
export function assetFootprintProjector(site, frame = frameAt(site.x, site.z, site.yaw || 0)) {
  const cache = new Map();
  const center = renderedGroundHeight(site.x, site.z);
  return (px, pz) => {
    // The baked signed positions are exact multiples of 1/512 m.
    const k = (px + 32768) * 65536 + pz + 32768;
    if (cache.has(k)) return cache.get(k);
    const x = px / 512,
      z = pz / 512;
    const distance = Math.hypot(x, z);
    const angle = distance / (RADIUS + center);
    const factor = distance > 1e-7 ? Math.sin(angle) / distance : 1 / (RADIUS + center);
    const up = frame.up
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(frame.east, x * factor)
      .addScaledVector(frame.south, z * factor);
    const location = mapAt(up);
    const h = renderedGroundHeight(location.x, location.z, up);
    const datum = { up, h, x: location.x, z: location.z };
    cache.set(k, datum);
    return datum;
  };
}

// The authored pavilions stand on footings, but their decks and furniture
// span the bank. Project the load-bearing row onto the terrain and survey
// the deck from one dry point in the model's own (unscaled) plan.
function bankLevel(site, project, scale) {
  const anchor = {
    2: [4.6, 1.3],     // mill café
    3: [-1.6, -0.7],   // pavilion entrance
    7: [3.5, 1.8],     // brick yard
    8: [2.6, -0.6],    // café at the rainbow stairs
    18: [-1, -1.4],    // wharf house
  }[site.id ?? site.key];
  if (!anchor) return null;
  return project(Math.round(anchor[0] * 512 * scale), Math.round(anchor[1] * 512 * scale)).h;
}

function bankHeight(id, data, i, level, y, scale, bed) {
  const x = data.p[i] / 512, z = data.p[i + 2] / 512;
  const layer = data.l[i / 3], surface = data.s[i / 3];
  if (id === 2 && x > 1.4 && z >= -1.36 && y > 0) return level + y;
  // Extend the backs of the four 14 cm thick granite steps into the bank.
  if (id === 3 && layer === 4) {
    const row = Math.round((y / scale - 0.02) / 0.13);
    if (Math.abs(y / scale - 0.02 - row * 0.13) < 0.002) return bed - 0.04 * scale;
  }
  if (id === 7 && y > 0 && (layer === 1 || layer === 10)) return level + y;
  if (id === 8 && x > 0 && x <= 5 && z >= -0.76 && surface !== 4 && y > 0)
    return level + y;
  if (id === 18) {
    // Seven stone treads descend from the veranda to the canal. Their
    // original 18 cm rise was for a taller, now removed display plinth.
    if (layer === 4) {
      const tread = Math.round((-y / scale - 0.01) / 0.18);
      const upper = Math.abs(y / scale + 0.18 * tread + 0.01) < 0.02;
      return upper ? level + (0.16 - 0.12 * tread) * scale : bed - 0.08 * scale;
    }
    if (layer === 7 || layer === 8 || layer === 9) return level + y;
    // Seat the four stone pile heads in the deck; keep their toes in the bed.
    if (surface === 0 && z > 1.65 && x >= -3.8 && x < 1.8 && y > 0) return level + y;
  }
  return null;
}

export function fit(data, site, frame, meta) {
  frame ||= frameAt(site.x, site.z, site.yaw || 0);
  const project = assetFootprintProjector(site, frame);
  const dim = data.p.length;
  const pos = new Float32Array(dim),
    norm = new Int8Array(dim),
    col = new Uint8Array(dim);
  const normal = new THREE.Vector3(),
    rotate = new THREE.Quaternion();
  const [lo, hi] = meta.bounds;
  const samples = [
    [0, 0],
    [lo[0], lo[2]],
    [hi[0], lo[2]],
    [hi[0], hi[2]],
    [lo[0], hi[2]],
  ];
  const ground = samples
    .map(([x, z]) => project(Math.round(x * 512), Math.round(z * 512)).h)
    .sort((a, b) => a - b)[2];
  const corners = samples.slice(1).map(([x, z]) => {
    const point = project(Math.round(x * 512), Math.round(z * 512));
    return [point.x, point.z];
  });
  const lift = site.groundLocked === false ? (site.elevOff || 0) : (site.lift || 0) + (site.elevOff || 0);
  const scale = site.scale || 1;
  const id = Number(site.id ?? site.key);
  const bank = bankLevel(site, project, scale);
  for (let i = 0; i < dim; i += 3) {
    const y = (data.p[i + 1] / 512) * scale;
    const { up, h } = project(Math.round(data.p[i] * scale), Math.round(data.p[i + 2] * scale));
    // Footings follow the local surface. Upper floors and roof lines share a
    // single surveyed datum so a canal-bank slope cannot fold the roof.
    const t = THREE.MathUtils.smoothstep(y, 0.12 * scale, 2.7 * scale);
    const supported = bank == null ? null : bankHeight(id, data, i, bank, y, scale, h);
    const r = RADIUS + (supported ?? h + (ground - h) * t + y) + lift;
    pos[i] = up.x * r;
    pos[i + 1] = up.y * r;
    pos[i + 2] = up.z * r;
    normal.fromArray(data.n, i).normalize().applyQuaternion(frame.q);
    normal.applyQuaternion(rotate.setFromUnitVectors(frame.up, up));
    norm[i] = Math.round(normal.x * 127);
    norm[i + 1] = Math.round(normal.y * 127);
    norm[i + 2] = Math.round(normal.z * 127);
    // A little dirt at wall feet and warm sky fill on coarse plaster.
    const contact = 0.86 + 0.14 * THREE.MathUtils.smoothstep(y, -0.02, 1.4);
    for (let j = 0; j < 3; j++) col[i + j] = Math.round(data.c[i + j] * contact);
  }
  return { geometry: assemble(data, pos, norm, col), corners, project };
}

const wheelCenters = [
  [-4.1, 1.08, 1.65, 1.15],
  [-2.2, 1.18, 0.25, 1.25],
  [-0.1, 1.28, -1.25, 1.35],
];

function millWheel(site, i, model, data, material, rotating) {
  const [cx, cy, cz, r] = wheelCenters[i];
  const yaw = site.yaw || 0,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const x = site.x + c * cx + s * cz,
    z = site.z - s * cx + c * cz;
  const pos = Float32Array.from(data.p, (v, k) => v / 512 - [cx, cy, cz][k % 3]);
  const mesh = newMesh(assemble(data, pos, data.n), material, model);
  mesh.position.copy(pointAt(x, z, waterLevel(x, z) + r - 0.2));
  const q = frameAt(x, z, yaw).q;
  mesh.quaternion.copy(q);
  if (!rotating) return { mesh };
  const spin = new THREE.Quaternion(),
    axle = new THREE.Vector3(Math.sin(0.62), 0, Math.cos(0.62));
  return {
    mesh,
    animate: (t) => mesh.quaternion.copy(q).multiply(spin.setFromAxisAngle(axle, (-t * 0.48) / r)),
  };
}

// Walk on the fitted court triangles. The tree canopy, chairs and backboards
// share this mesh, so the whole building's bounding box is not a floor.
export function courtHeightSampler(geometry) {
  const { joinery } = geometry.attributes;
  // Keep the low apron, markings, tarps and grain mounds (up to 33 cm).
  return walkSurfaceSampler(geometry, (v) => joinery.getY(v) <= 0.35 * 512);
}

// Both landmarks include columns, railings and tables. Select just the
// podium or boards and their steps, in unscaled model coordinates.
export function landmarkDeckSampler(geometry, id) {
  const { joinery, pigment } = geometry.attributes;
  return walkSurfaceSampler(geometry, (v) => {
    const x = joinery.getX(v) / 512, y = joinery.getY(v) / 512, z = joinery.getZ(v) / 512;
    if (id === 2) return (pigment.getX(v) === 6 && y <= 0.70) ||
      (x >= 4.74 && x <= 6.36 && z >= 4.14 && y <= 0.52);
    return id === 3 && x >= -7.21 && x <= 4.01 && z >= -7.01 && z <= 1.9 &&
      y >= 0 && y <= 0.551 && (pigment.getX(v) === 4 || pigment.getX(v) === 0);
  });
}

function walkSurfaceSampler(geometry, supports) {
  const { position } = geometry.attributes;
  const cells = new Map();
  const key = (x, z) => x * 1024 + z;
  const indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const ids = [indices[i], indices[i + 1], indices[i + 2]];
    if (!ids.every(supports)) continue;
    const triangle = ids.map((id) => new THREE.Vector3().fromBufferAttribute(position, id));
    const [a, b, c] = triangle.map(mapAt);
    // Allow for curved chart edges when indexing the faces in metre cells.
    const x0 = Math.floor(Math.min(a.x, b.x, c.x) - 0.02);
    const z0 = Math.floor(Math.min(a.z, b.z, c.z) - 0.02);
    for (let x = x0; x <= Math.max(a.x, b.x, c.x) + 0.02; x++)
      for (let z = z0; z <= Math.max(a.z, b.z, c.z) + 0.02; z++) {
        const cell = key(x, z);
        if (!cells.has(cell)) cells.set(cell, []);
        cells.get(cell).push(triangle);
      }
  }
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  return (x, z) => {
    const faces = cells.get(key(Math.floor(x), Math.floor(z)));
    if (!faces) return null;
    directionAt(x, z, ray.direction);
    let top = -Infinity;
    for (const face of faces) {
      if (ray.intersectTriangle(face[0], face[1], face[2], false, hit))
        top = Math.max(top, hit.length() - RADIUS);
    }
    return Number.isFinite(top) ? top : null;
  };
}

export function addDeckEntrance(collision, project, id) {
  // Project the authored door and aisle, including the local stretch of
  // the map near the rim. Keep walls, furniture and balustrades solid.
  const at = (x, z) => project(Math.round(x * 512), Math.round(z * 512));
  function passage(x, z, rx, rz) {
    const p = at(x, z), side = at(x + rx, z), end = at(x, z + rz);
    collision.addWalkInCutout(
      p.x, p.z,
      Math.hypot(side.x - p.x, side.z - p.z),
      Math.hypot(end.x - p.x, end.z - p.z),
      Math.atan2(p.x - end.x, end.z - p.z),
    );
  }
  if (id === 3) {
    passage(-1.6, 0.55, 0.62, 1.48);
    passage(-2.8, -0.66, 3.05, 0.40);
  } else if (id === 2) {
    passage(5.55, 3.84, 0.69, 1.31);
  }
}

function boardwalkPiers(site, parent) {
  const f = frameAt(site.x, site.z, site.yaw || 0);
  const project = assetFootprintProjector(site, f);
  const g = new THREE.CylinderGeometry(0.105, 0.15, 1, 6);
  const m = new THREE.MeshStandardMaterial({ color: 0x85745b, roughness: 1 });
  const piles = new THREE.InstancedMesh(g, m, 12);
  const tmp = new THREE.Object3D();
  let i = 0;
  for (const z of [-5.35, -3.55])
    for (const x of [-6, -3.6, -1.2, 1.2, 3.6, 6]) {
      const { up, h } = project(Math.round(x * 512), Math.round(z * 512));
      const center = renderedGroundHeight(site.x, site.z);
      const top = 1.54 + h * 0.43 + center * 0.57;
      const height = Math.max(0.08, top - h + 0.12);
      tmp.position.copy(up).multiplyScalar(RADIUS + top - height / 2);
      tmp.quaternion.setFromUnitVectors(Y, up);
      tmp.scale.set(1, height, 1);
      tmp.updateMatrix();
      piles.setMatrixAt(i++, tmp.matrix);
    }
  piles.castShadow = piles.receiveShadow = true;
  parent.add(piles);
}

const REFINED_MODELS = new Set([
  '1', '2', '3', '4', '5', '6', '7', '8',
  '9', '10', '11', '12', '13', '14', '15',
  '16', '17', '18', '19', '20', '23', '24', '25', '29', '30',
  '2.wheel1', '2.wheel2', '2.wheel3',
  '2.support1', '2.support2', '2.support3',
  'Flora01_AncientBanyanTree', 'Flora02_FruitingLonganLychee',
  'Flora03_BougainvilleaPlanter', 'Flora04_IxoraHibiscusShrubs', 'Flora05_BananaAlocasiaClump',
  'Muni02_SolarStreetlamp', 'Muni03_ScenicTourMapBoard', 'Muni04_WoodenDirectionalSignpost',
  'Muni05_HeritageStoneStele', 'Muni06_RedLanternString',
  'Prop02_StoneTableAndStools', 'Prop03_BambooBasketsAndJar', 'Prop04_LaundryRackAndStools',
  'Prop05_RuralElectricScooter', 'Prop06_FarmElectricTricycle', 'Prop07_IncenseBurnerAndAltar',
  'Detail02_FirewoodStackAndAxe', 'Detail03_BambooChickenCoopAndCan', 'Detail04_TeaTableAndThermos',
  'Detail06_StoneMillAndMortar', 'Detail07_LingnanBonsaiPots',
]);

async function loadRefinedModel(key) {
  const name = `refined/${key}.jlm.gz`;
  const url = FILE(name);
  const res = await fetch(url);
  if (!res.ok) return null;
  let bytes = await res.arrayBuffer();
  const sig = new Uint8Array(bytes, 0, 2);
  if (sig[0] === 31 && sig[1] === 139) {
    const unpack = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = await new Response(unpack).arrayBuffer();
  }
  return decodeRefinedModel(bytes);
}

export function decodeRefinedModel(bytes) {
  const dv = new DataView(bytes);
  // Header: 'JLM1' (4B) + nv (u32) + ni (u32) + flags (u32)
  if (dv.getUint8(0) !== 74 || dv.getUint8(1) !== 76 || dv.getUint8(2) !== 77) return null;
  const nv = dv.getUint32(4, true);
  const ni = dv.getUint32(8, true);
  const small = (dv.getUint32(12, true) & 1) !== 0;
  let off = 16;
  const take = (Ctor, count) => {
    const len = count * Ctor.BYTES_PER_ELEMENT;
    const arr = new Ctor(bytes.slice(off, off + len));
    off += len;
    return arr;
  };
  const p = take(Int16Array, nv * 3);
  const n = take(Int8Array, nv * 3);
  const u = take(Int16Array, nv * 2);
  const c = take(Uint8Array, nv * 3);
  const l = take(Uint8Array, nv);
  const s = take(Uint8Array, nv);
  const e = take(small ? Uint16Array : Uint32Array, ni);
  return { p, n, u, c, l, s, e };
}

export async function installAssets(scene, placements, onProgress = () => {}, editsDoc = null) {
  let geoFrac = 0,
    refDone = 0;
  const refTotal = Math.max(1, REFINED_MODELS.size);
  const reportDownload = () => onProgress(Math.min(0.75, geoFrac * 0.45 + (refDone / refTotal) * 0.30));
  const refinedMap = new Map();
  const [info, buffer, pigResp] = await Promise.all([
    checkedFetch('models.json').then((r) => r.json()),
    geometryBuffer((f) => {
      geoFrac = f;
      reportDownload();
    }),
    checkedFetch('pigments.webp'),
    Promise.all(
      [...REFINED_MODELS].map(async (k) => {
        try {
          const data = await loadRefinedModel(k);
          if (data) refinedMap.set(k, data);
        } catch {}
        refDone += 1;
        reportDownload();
      }),
    ),
  ]);
  const night = { value: 0 };
  const paint = await (async () => {
    const image = await createImageBitmap(await pigResp.blob(), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const { tile, count, columns } = info.atlas;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = tile;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const stride = tile * tile * 4;
    const pixels = new Uint8Array(stride * count);
    for (let i = 0; i < count; i++) {
      ctx.drawImage(image, (i % columns) * tile, Math.floor(i / columns) * tile, tile, tile, 0, 0, tile, tile);
      pixels.set(ctx.getImageData(0, 0, tile, tile).data, i * stride);
    }
    image.close();
    const atlas = new THREE.DataArrayTexture(pixels, tile, tile, count);
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.wrapS = atlas.wrapT = THREE.RepeatWrapping;
    atlas.minFilter = THREE.LinearMipmapLinearFilter;
    atlas.magFilter = THREE.LinearFilter;
    atlas.generateMipmaps = true;
    atlas.anisotropy = 4;
    atlas.needsUpdate = true;
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.91,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    material.shadowSide = THREE.DoubleSide;
    paintArchitecture(material, atlas, night);
    return material;
  })();
  onProgress(0.80);
  let collision = createCollisionIndex();
  let facades = facadeLighting();
  let batches = new Map();
  const batchMeshes = new Map();
  const editMeshMap = new Map();
  const specialSubMeshes = new Map(); // editId -> Mesh[] (wheels, piers, supports)
  const parent = new THREE.Group();
  parent.name = '金林原创建筑与生活场景';
  const editGroup = new THREE.Group();
  editGroup.name = '编辑器独立建筑组件组';
  editGroup.visible = false;
  scene.add(editGroup);
  let animations = [];
  const stats = { placements: 0, triangles: 0, wheels: 0, removedDisplayNodes: 0, footprints: [] };
  stats.removedDisplayNodes = Object.values(info.removed).reduce((n, list) => n + list.length, 0);
  const seen = new Map();
  function read(key) {
    if (!info.models[key]) throw new Error(`缺少烘焙模型 ${key}`);
    if (!seen.has(key)) {
      seen.set(key, refinedMap.get(key) || paintOrchard(attributes(buffer, info.models[key]), key));
    }
    return seen.get(key);
  }

  const ovMap = editsDoc?.overrides || {};
  const records = placements.map((orig, idx) => {
    const editId = orig.editId || (orig.key ? `cmp:${orig.key}:${idx}` : `bld:${idx}`);
    const ov = ovMap[editId] || {};
    const site = { ...orig, ...ov, editId };
    return {
      editId,
      category: orig.key ? 'component' : 'building',
      label: orig.label || orig.key || `建筑 #${orig.id}`,
      key: String(orig.key || orig.id),
      orig: { ...orig, scale: orig.scale || 1, elevOff: orig.elevOff || 0, groundLocked: true },
      site,
      deleted: Boolean(ov.deleted),
      cell: null,
      result: null,
    };
  });

  // Load any added building/component entries from editsDoc.added
  for (const a of editsDoc?.added || []) {
    if (a.category === 'component' || a.category === 'building') {
      const key = String(a.assetKey || a.asset || '');
      if (info.models[key]) {
        records.push({
          editId: a.id,
          category: a.category,
          label: a.label || a.assetKey || key,
          key,
          orig: { ...a },
          site: { ...a, key, editId: a.id },
          deleted: Boolean(a.deleted),
          isAdded: true,
          cell: null,
          result: null,
        });
      }
    }
  }

  let inEditMode = false;
  let lightUpdate = () => {};

  function seedStaticColliders() {
    for (const [ax, az, bx, bz] of courtyardWalls) {
      const dx = bx - ax,
        dz = bz - az,
        length = Math.hypot(dx, dz);
      const nx = (dz / length) * 0.15,
        nz = (-dx / length) * 0.15;
      collision.addSection([
        [ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz, ax + nx, az + nz],
      ]);
    }
    for (const [x, z] of lanternPosts) collision.addSection([[x - 0.07, z, x + 0.07, z]]);
  }

  function clearSpecialFor(editId) {
    const list = specialSubMeshes.get(editId);
    if (list) {
      for (const m of list) {
        m.removeFromParent();
        m.traverse?.((c) => {
          if (c.isMesh) {
            c.geometry?.dispose?.();
            if (c.material && c.material !== paint) {
              if (Array.isArray(c.material)) c.material.forEach((mt) => mt?.dispose?.());
              else c.material.dispose?.();
            }
          }
        });
      }
      specialSubMeshes.delete(editId);
    }
  }

  function buildSpecialFor(rec, dataRead) {
    clearSpecialFor(rec.editId);
    if (rec.deleted || rec.isAdded) return;
    const subs = [];
    if (rec.orig.id === 2) {
      for (let j = 0; j < 3; j++)
        for (const suffix of ['wheel', 'support']) {
          const name = '2.' + suffix + (j + 1);
          const piece = dataRead(name);
          const { mesh, animate } = millWheel(rec.site, j, name, piece, paint, suffix === 'wheel');
          if (Math.abs((rec.site.scale || 1) - 1) > 1e-4) mesh.scale.setScalar(rec.site.scale);
          parent.add(mesh);
          subs.push(mesh);
          if (animate) animations.push(animate);
        }
    }
    if (rec.orig.id === 8) {
      const grp = new THREE.Group();
      boardwalkPiers(rec.site, grp);
      parent.add(grp);
      subs.push(grp);
    }
    if (subs.length) specialSubMeshes.set(rec.editId, subs);
  }

  function buildPlacementGeometry(rec) {
    if (rec.deleted) {
      rec.result?.geometry?.dispose?.();
      rec.result = null;
      rec.cell = null;
      return;
    }
    rec.result?.geometry?.dispose?.();
    const data = read(rec.key);
    const frame = frameAt(rec.site.x, rec.site.z, rec.site.yaw || 0);
    rec.result = fit(data, rec.site, frame, info.models[rec.key]);
    if (rec.key === '25') rec.result.courtHeight = courtHeightSampler(rec.result.geometry);
    if (rec.key === '2' || rec.key === '3')
      rec.result.deckHeight = landmarkDeckSampler(rec.result.geometry, Number(rec.key));
    rec.cell = Math.floor(rec.site.x / 26) + ',' + Math.floor(rec.site.z / 26);
  }

  function rebuildBatchesAndCollision() {
    lightUpdate?.dispose?.();
    for (const m of batchMeshes.values()) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    batchMeshes.clear();
    batches = new Map();
    collision = createCollisionIndex();
    facades = facadeLighting();
    seedStaticColliders();
    animations = [];
    stats.placements = 0;
    stats.triangles = 0;
    stats.wheels = 0;
    stats.footprints = [];

    for (const rec of records) {
      if (rec.deleted) {
        clearSpecialFor(rec.editId);
        continue;
      }
      if (!rec.result) buildPlacementGeometry(rec);
      const cell = rec.cell;
      if (!batches.has(cell)) batches.set(cell, []);
      batches.get(cell).push(rec.result.geometry.clone());
      const siteMeta = info.models[rec.key];
      const sc = rec.site.scale || 1;
      const scaledProject = sc === 1
        ? rec.result.project
        : (vx, vz) => rec.result.project(Math.round(vx * sc), Math.round(vz * sc));
      collision.addModel(siteMeta, scaledProject);
      // Phase 3 (M3): Open walk-in semi-open Lingnan spaces at 3 hero landmarks (Beixiu Pavilion, Ancestral Hall Portico, Waterwheel Veranda)
      if (rec.result.deckHeight) addDeckEntrance(collision, scaledProject, Number(rec.key));
      if (rec.orig.id === 5) {
        collision.addWalkInCutout(rec.site.x, rec.site.z + 5.6, 2.1, 2.0, rec.site.yaw || 0, [
          [-1.85, 0.8, 0.26], [1.85, 0.8, 0.26],
        ]);
      }
      facades.add(siteMeta, scaledProject);
      stats.placements++;
      stats.triangles += rec.result.geometry.index.count / 3;
      stats.footprints.push({
        editId: rec.editId,
        id: rec.orig.id,
        key: rec.key,
        x: rec.site.x,
        z: rec.site.z,
        yaw: rec.site.yaw || 0,
        scale: rec.site.scale || 1,
        corners: rec.result.corners,
        courtHeight: rec.result.courtHeight,
        deckHeight: rec.result.deckHeight,
        teaSite: rec.orig.id === 3 ? scaledProject(Math.round(1.55 * 512), Math.round(-0.72 * 512)) : null,
      });
      if (rec.orig.id === 2 || rec.orig.id === 8) {
        buildSpecialFor(rec, read);
        if (rec.orig.id === 2) stats.wheels += 3;
      }
    }
    for (const [cell, parts] of batches) {
      const g = parts.length === 1 ? parts[0] : mergeGeometries(parts);
      const mesh = newMesh(g, paint, '街坊 ' + cell);
      parent.add(mesh);
      batchMeshes.set(cell, mesh);
      if (parts.length > 1) for (const piece of parts) piece.dispose();
    }
    lightUpdate = facades.finish(parent);
    stats.sections = collision.sectionCount;
    for (const m of batchMeshes.values()) m.visible = !inEditMode;
  }

  function ensureEditMesh(rec) {
    let mesh = editMeshMap.get(rec.editId);
    if (!mesh) {
      if (!rec.result && !rec.deleted) buildPlacementGeometry(rec);
      const geo = rec.result ? rec.result.geometry.clone() : new THREE.BufferGeometry();
      mesh = newMesh(geo, paint, rec.label);
      mesh.userData.editId = rec.editId;
      mesh.userData.bakedSite = {
        x: rec.site.x,
        z: rec.site.z,
        yaw: rec.site.yaw || 0,
        scale: rec.site.scale || 1,
        elevOff: rec.site.elevOff || 0,
        groundLocked: rec.site.groundLocked !== false,
      };
      editGroup.add(mesh);
      editMeshMap.set(rec.editId, mesh);
    }
    mesh.visible = !rec.deleted;
    return mesh;
  }

  for (let i = 0; i < records.length; i++) {
    buildPlacementGeometry(records[i]);
    onProgress((i + 1) / Math.max(1, records.length));
    if (i % 5 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  rebuildBatchesAndCollision();
  scene.add(parent);

  const _m0 = new THREE.Matrix4();
  const _m1 = new THREE.Matrix4();
  const _sVec = new THREE.Vector3();

  function applyLivePreview(rec) {
    const mesh = ensureEditMesh(rec);
    if (rec.deleted) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    const b = mesh.userData.bakedSite;
    const h0 = renderedGroundHeight(b.x, b.z) + (b.elevOff || 0);
    const f0 = frameAt(b.x, b.z, b.yaw || 0);
    _m0.compose(pointAt(b.x, b.z, h0, new THREE.Vector3()), f0.q, _sVec.setScalar(b.scale || 1)).invert();

    const s = rec.site;
    const h1 = renderedGroundHeight(s.x, s.z) + (s.elevOff || 0);
    const f1 = frameAt(s.x, s.z, s.yaw || 0);
    _m1.compose(pointAt(s.x, s.z, h1, new THREE.Vector3()), f1.q, _sVec.setScalar(s.scale || 1));

    _m1.multiply(_m0);
    _m1.decompose(mesh.position, mesh.quaternion, mesh.scale);
  }

  function rebakeRecord(rec) {
    if (rec.deleted) {
      const m = editMeshMap.get(rec.editId);
      if (m) m.visible = false;
      clearSpecialFor(rec.editId);
      rec.result = null;
      return;
    }
    buildPlacementGeometry(rec);
    const oldMesh = editMeshMap.get(rec.editId);
    if (oldMesh) {
      oldMesh.geometry.dispose();
      oldMesh.geometry = rec.result.geometry.clone();
      oldMesh.position.set(0, 0, 0);
      oldMesh.quaternion.identity();
      oldMesh.scale.set(1, 1, 1);
      oldMesh.visible = true;
      oldMesh.userData.bakedSite = {
        x: rec.site.x,
        z: rec.site.z,
        yaw: rec.site.yaw || 0,
        scale: rec.site.scale || 1,
        elevOff: rec.site.elevOff || 0,
        groundLocked: rec.site.groundLocked !== false,
      };
    } else if (inEditMode) {
      ensureEditMesh(rec);
    }
    if (rec.orig.id === 2 || rec.orig.id === 8) buildSpecialFor(rec, read);
  }

  return {
    stats,
    get solidAt() { return collision.solidAt; },
    lamps: facades.lamps,
    records,
    paintMaterial: paint,
    info,
    readModelData: read,
    enterEditMode() {
      inEditMode = true;
      for (const m of batchMeshes.values()) m.visible = false;
      for (const rec of records) ensureEditMesh(rec);
      editGroup.visible = true;
    },
    exitEditMode() {
      inEditMode = false;
      editGroup.visible = false;
      for (const m of editMeshMap.values()) {
        m.removeFromParent();
        m.geometry?.dispose?.();
      }
      editMeshMap.clear();
      rebuildBatchesAndCollision();
    },
    getPickTarget(editId) {
      const rec = records.find((r) => r.editId === editId);
      if (!rec) return null;
      return ensureEditMesh(rec);
    },
    setPlacementState(editId, patch, commit = true) {
      const rec = records.find((r) => r.editId === editId);
      if (!rec) return null;
      Object.assign(rec.site, patch);
      if ('deleted' in patch) rec.deleted = Boolean(patch.deleted);
      if (commit) rebakeRecord(rec);
      else applyLivePreview(rec);
      return rec;
    },
    addDynamicPlacement(entry) {
      const key = String(entry.assetKey || entry.asset || '');
      if (!info.models[key]) return null;
      const rec = {
        editId: entry.id,
        category: entry.category || 'component',
        label: entry.label || COMPONENT_LABELS_FALLBACK(key),
        key,
        orig: { ...entry, key },
        site: { ...entry, key, editId: entry.id },
        deleted: Boolean(entry.deleted),
        isAdded: true,
        cell: null,
        result: null,
      };
      records.push(rec);
      buildPlacementGeometry(rec);
      if (inEditMode) ensureEditMesh(rec);
      else rebuildBatchesAndCollision();
      return rec;
    },
    removeDynamicPlacement(editId) {
      const idx = records.findIndex((r) => r.editId === editId);
      if (idx < 0) return;
      const rec = records[idx];
      const m = editMeshMap.get(editId);
      if (m) {
        m.removeFromParent();
        m.geometry.dispose();
        editMeshMap.delete(editId);
      }
      clearSpecialFor(editId);
      records.splice(idx, 1);
      if (!inEditMode) rebuildBatchesAndCollision();
    },
    applyEditsDoc(doc) {
      const ov = doc?.overrides || {};
      // Remove any previously added entries no longer in doc.added
      const keepAdded = new Set((doc?.added || []).map((a) => a.id));
      for (let i = records.length - 1; i >= 0; i--) {
        if (records[i].isAdded && !keepAdded.has(records[i].editId)) {
          this.removeDynamicPlacement(records[i].editId);
        }
      }
      for (const rec of records) {
        if (rec.isAdded) continue;
        const o = ov[rec.editId] || {};
        rec.site = { ...rec.orig, ...o, editId: rec.editId };
        rec.deleted = Boolean(o.deleted);
        if (inEditMode) rebakeRecord(rec);
        else rec.result = null;
      }
      for (const a of doc?.added || []) {
        if ((a.category === 'component' || a.category === 'building') && !records.some((r) => r.editId === a.id)) {
          this.addDynamicPlacement(a);
        }
      }
      if (!inEditMode) rebuildBatchesAndCollision();
    },
    update(timeSeconds, nightMix = 0) {
      night.value = nightMix;
      lightUpdate(nightMix);
      for (const animate of animations) animate(timeSeconds);
    },
  };
}

function COMPONENT_LABELS_FALLBACK(k) {
  return k.replace(/^(Muni|Prop|Detail|Flora|Comp)\d+_/, '');
}
