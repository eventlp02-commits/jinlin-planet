import * as THREE from 'three';
import {
  instancedWind,
  windGLSL,
  windUniform,
  summerCloudShadowGLSL,
  summerRampGLSL,
  summerShadowGLSL,
  summerRampTexture,
  periodUniform,
} from './wind.js';
import { villageTrees, courtyardWalls } from './layout.js';
import { branchDistance, canalHalfWidth, waterways } from './hydrology.js';
import { horizonTexture, horizonGLSL } from './horizon.js';

// The source survey is a metre grid. A positive source Y (north) is negative map Z.
// This azimuthal equidistant chart has no seam through the village or its waterways.
export const RADIUS = 92;
const TAU = Math.PI * 2;
const SMOOTH = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export function directionAt(x, z, target = new THREE.Vector3()) {
  const d = Math.hypot(x, z);
  const angle = d / RADIUS;
  const k = d > 0.000001 ? Math.sin(angle) / d : 1 / RADIUS;
  return target.set(k * x, Math.cos(angle), k * z);
}
export function pointAt(x, z, elevation = groundHeight(x, z), target = new THREE.Vector3()) {
  return directionAt(x, z, target).multiplyScalar(RADIUS + elevation);
}

const lake = { x: -56, z: -58, rx: 38, rz: 32 };
const island = { x: -58, z: -60, rx: 11.5, rz: 8.5 };
const pond = { x: 6, z: 44, rx: 20, rz: 13 };
function shorelineRadius(t, shape) {
  if (shape === pond) return 1 + .20 * Math.max(0, Math.sin(t)) ** 2;
  if (shape === island) return 1 + 0.043 * Math.sin(3 * t + 0.18) + 0.018 * Math.sin(5 * t);
  return (
    1 + 0.026 * Math.sin(3 * t + 0.43) + 0.022 * Math.sin(5 * t - 0.58) + 0.01 * Math.cos(7 * t)
    + .46 * Math.max(0, -Math.sin(t)) ** 2.4
  );
}
function ovalDistance(x, z, s) {
  const a = (x - s.x) / s.rx,
    b = (z - s.z) / s.rz;
  const r = Math.hypot(a, b);
  const scale = r > 0.00001 ? Math.hypot(x - s.x, z - s.z) / r : s.rz;
  return (r - shorelineRadius(Math.atan2(b, a), s)) * scale;
}
function outline(s, t) {
  const r = shorelineRadius(t, s);
  return [s.x + s.rx * r * Math.cos(t), s.z + s.rz * r * Math.sin(t)];
}
export const canalX = (z) => 24 - 5 * Math.sin(z / 35);
// The millrace follows all three original axle centers on asset 02.
const millrace = [
  [-70, -29],
  [-72, -24],
  [-74, -18],
  [-77.3, -12],
  [-77.8, -6],
  [-74, -1],
  [-68.1, 4],
  [-67.5, 7.1],
  [-69, 9],
  [-72.1, 10.75],
  [-76.1, 13.65],
  [-80, 16.6],
  [-83, 19],
  [-86, 21],
];
function segmentDistance(x, z, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
function millDistance(x, z) {
  let d = 1e3;
  for (let i = 1; i < millrace.length; i++)
    d = Math.min(d, segmentDistance(x, z, millrace[i - 1], millrace[i]));
  return d - 1.16;
}
export function waterDistance(x, z) {
  let d = branchDistance(x,z);
  if (x < -12 && x > -107 && z < -21 && z > -115)
    d = Math.min(d, Math.max(ovalDistance(x, z, lake), -ovalDistance(x, z, island)));
  if (z > 29 && z < 63 && x > -21 && x < 31)
    d = Math.min(d, Math.max(ovalDistance(x, z, pond), 36 - z));
  if (z > -114 && z < 49 && x > 13 && x < 35) {
    const cz = Math.max(-107, Math.min(43, z));
    const width = x >= canalX(cz) && cz > -33 && cz < 10 ? 2.46 : canalHalfWidth(cz);
    d = Math.min(d, Math.hypot(x - canalX(cz), z - cz) - width);
  }
  if (x < -63 && x > -90 && z > -33 && z < 25) d = Math.min(d, millDistance(x, z));
  return d;
}
export function waterLevel(x, z) {
  // The historic channel falls gently towards the pond. The millrace has its own head.
  if (x < -62 && z > -29) return 0.14 + 0.15 * SMOOTH(-29, 5, z);
  return 0.14 + 0.35 * SMOOTH(40, -105, z) * SMOOTH(-28, 20, x)
    - 0.16 * SMOOTH(54, 116, z);
}
function lowland(x, z) {
  return (
    0.96 -
    0.0026 * z +
    0.075 * Math.sin(0.083 * x + 0.034 * z) +
    0.045 * Math.cos(0.096 * z - 0.024 * x)
  );
}

const paddies = [
  { x: 10, z: -82, rx: 11, rz: 8, angle: 0.045, c: '#c2be65' },
  { x: 51, z: -80, rx: 16, rz: 9, angle: -0.042, c: '#d0be64' },
  { x: 12, z: -100, rx: 12, rz: 6.1, angle: 0.015, c: '#a8b869' },
  { x: 53, z: -98, rx: 14, rz: 6.1, angle: -0.025, c: '#d7c678' },
  { x: -37, z: 103, rx: 15, rz: 7.5, angle: -0.26, c: '#c2bd68' },
  { x: 13, z: 109, rx: 18, rz: 9, angle: 0.11, c: '#b3ba73' },
  { x: 60, z: 103, rx: 13, rz: 7, angle: 0.34, c: '#d0bf6c' },
];
function paddyDistance(x, z, f) {
  const dx = x - f.x,
    dz = z - f.z;
  if (Math.abs(dx) > 25 || Math.abs(dz) > 19) return 30;
  const c = Math.cos(f.angle),
    s = Math.sin(f.angle);
  const u = c * dx + s * dz,
    v = -s * dx + c * dz;
  const ax = Math.abs(u) - f.rx + 2.2,
    az = Math.abs(v - 0.025 * u) - f.rz + 2.2;
  return Math.hypot(Math.max(ax, 0), Math.max(az, 0)) + Math.min(Math.max(ax, az), 0) - 2.2;
}
export function inRiceField(x, z, margin = 0) {
  return paddies.some((f) => paddyDistance(x, z, f) < margin + 0.42);
}
const terrainPads = [
  [-9, -66, 6.2, 5.2, 1.15],
  [-67.6, 12.2, 4.4, 5.2, 0.95],
  [-69.8, -16, 7.6, 6.8, 1.08],
  [-98, -44, 7.2, 6.4, 1.24],
  [-24.0, 15.2, 21.0, 18.0, 0.82],
];
export function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const p = SMOOTH(135, 225, r);
  let land = lowland(x, z) * (1 - p);
  const north = SMOOTH(94, 140, -z),
    east = SMOOTH(88, 133, x),
    west = SMOOTH(94, 136, -x);
  const ridge = Math.max(north, east, west);
  const far = 1 - SMOOTH(200, 265, r);
  land +=
    far *
    (ridge * (5.8 + 2.5 * Math.sin(0.072 * x + 0.025 * z) + 1.9 * Math.cos(0.054 * z - 0.045 * x)) +
      SMOOTH(84, 148, z) * (3.0 + 1.9 * Math.cos(0.072 * x + 0.03 * z)));
  for (const [px, pz, rx, rz, ph] of terrainPads) {
    const dx = Math.abs(x - px) / rx, dz = Math.abs(z - pz) / rz;
    const d = Math.hypot(dx, dz);
    if (d < 1.65) {
      const k = 1 - SMOOTH(0.72, 1.65, d);
      land = lerp(land, ph, k);
    }
  }
  if ((z < -69 && x > -7 && x < 75) || (z > 80 && z < 126)) {
    for (const f of paddies) {
      const d = paddyDistance(x, z, f);
      if (d < 2.2) land += 0.2 * (1 - SMOOTH(-1.5, 2.1, d)) + 0.16 * Math.exp(-d * d * 1.75);
    }
  }
  const shore = waterDistance(x, z);
  if (shore > 2.0) return land;
  const level = waterLevel(x, z);
  if (shore >= 0) return lerp(level + 0.012, land, SMOOTH(0, 2, shore));
  const lakeBed = x < -12 && z < -21 && ovalDistance(x, z, lake) < 1;
  const depthScale = lakeBed ? 3.2 : z > 34 && x < 23 ? 1.7 : 1.12;
  return level - depthScale * SMOOTH(0, lakeBed ? 6.8 : 2.15, -shore);
}

function chartPath(ctx, pts, close = false) {
  ctx.beginPath();
  pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
  if (close) ctx.closePath();
}
function tilePattern(ctx, kind) {
  const tile = document.createElement('canvas');
  tile.width = 96;
  tile.height = 64;
  const g = tile.getContext('2d'),
    random = rng(kind === 'brick' ? 1203 : 1509);
  // Smooth, clean Summer Afternoon pastel tones with minimal hairline graphic courses
  const colors =
    kind === 'brick'
      ? ['#db9a84', '#de9f8a', '#d79680', '#e0a28d', '#d99883']
      : kind === 'main'
        ? ['#b8c0cc', '#bcc4cf', '#b5bdc9', '#bac2ce', '#b7bfcb']
        : ['#a8b2be', '#acb6c2', '#a5afb9', '#aeb8c4', '#a7b1bd'];
  g.fillStyle = kind === 'brick' ? '#ce8f79' : kind === 'main' ? '#afb8c5' : '#9ea8b6';
  g.fillRect(0, 0, 96, 64);
  for (let row = 0; row < 4; row++) {
    for (let col = -1; col < 4; col++) {
      const x = col * 32 + (row % 2) * 16;
      g.fillStyle = colors[Math.floor(random() * colors.length)];
      g.fillRect(x + 0.45, row * 16 + 0.45, 31.2, 15.1);
    }
  }
  const pat = ctx.createPattern(tile, 'repeat');
  pat.setTransform(
    new DOMMatrix().scale(kind === 'brick' ? 0.012 : 0.026, kind === 'brick' ? 0.012 : 0.026),
  );
  return pat;
}

const ATLAS_SIZE = 298;
// Pigment layers follow wet banks, rear ridges and the scuffed soil around dwellings.
// Sampling this in metre coordinates avoids a repeated tile across the landscape.
function paintMeadow(ctx, half) {
  const size = 640,
    wash = document.createElement('canvas');
  wash.width = wash.height = size;
  const g = wash.getContext('2d'),
    im = g.createImageData(size, size),
    out = im.data;
  const random = rng(1847),
    table = Float32Array.from({ length: 4096 }, () => random());
  const noise = (x, z) => {
    const i = Math.floor(x),
      j = Math.floor(z);
    const fx = x - i,
      fz = z - j,
      a = fx * fx * (3 - 2 * fx),
      b = fz * fz * (3 - 2 * fz);
    const ix = i & 63,
      jx = (i + 1) & 63,
      iz = (j & 63) << 6,
      jz = ((j + 1) & 63) << 6;
    return lerp(
      lerp(table[ix + iz], table[jx + iz], a),
      lerp(table[ix + jz], table[jx + jz], a),
      b,
    );
  };
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size) * 2 * half - half,
        z = ((j + 0.5) / size) * 2 * half - half;
      const n = noise(x * 0.055, z * 0.046),
        small = noise(x * 0.2 + 13, z * 0.17 - 21),
        grain = noise(x * 0.61, z * 0.62);
      const ridge = Math.max(
        SMOOTH(82, 115, -z),
        SMOOTH(75, 111, x),
        SMOOTH(79, 116, -x),
        SMOOTH(96, 145, z),
      );
      const shore = waterDistance(x, z);
      const moisture = (1 - SMOOTH(0, 9, shore)) * (0.69 + 0.29 * small);
      const light = SMOOTH(0.16, 0.84, n * 0.61 + small * 0.26 + grain * 0.13);
      const meadow = SMOOTH(0.38, 0.79, noise(x * 0.029 + 33, z * 0.038 - 16));
      const damp = Math.min(0.97, moisture + ridge * (0.14 + 0.38 * small));
      const turfGrain = (noise(x * 1.45 - 7, z * 1.45 + 11) - 0.5) * 12;
      const soilPatch = SMOOTH(0.62, 0.88, noise(x * 0.13 + 5, z * 0.11 - 9)) * (1 - moisture) * (1 - ridge) * 0.28;
      const k = 4 * (i + j * size);
      // Summer Afternoon pastel mint-sage meadow (#82ad8c / #88b592) with deep clover (#558f6e) & sunlit mint (#9bc2a4) patches!
      const cloverSpot = SMOOTH(0.56, 0.84, noise(x * 0.28 + 17, z * 0.28 - 11));
      const mintSpot = SMOOTH(0.60, 0.88, noise(x * 0.42 - 9, z * 0.42 + 23));
      let rr = lerp(lerp(110, 128, light) + meadow * 6, 88 + light * 14, damp);
      let gg = lerp(lerp(166, 184, light) + meadow * 5, 148 + light * 18, damp);
      let bb = lerp(lerp(132, 148, light) - meadow * 3, 126 + light * 14, damp);
      rr = lerp(rr, 85, cloverSpot * 0.36); gg = lerp(gg, 143, cloverSpot * 0.36); bb = lerp(bb, 110, cloverSpot * 0.36);
      rr = lerp(rr, 155, mintSpot * 0.34); gg = lerp(gg, 194, mintSpot * 0.34); bb = lerp(bb, 164, mintSpot * 0.34);
      out[k] = lerp(rr, 224 + light * 12, soilPatch * 0.55);
      out[k + 1] = lerp(gg, 200 + light * 10, soilPatch * 0.55);
      out[k + 2] = lerp(bb, 158 + light * 8, soilPatch * 0.55);
      if (shore < 0.45) {
        const sediment = 1 - SMOOTH(-0.78, 0.45, shore);
        const silt = SMOOTH(0.35, 0.78, small * 0.56 + n * 0.44);
        const sand = Math.max(0,1+shore/3) * SMOOTH(.27,.75,n+.1*grain);
        out[k] = lerp(out[k], lerp(164, 212, silt) + 22*sand, sediment);
        out[k + 1] = lerp(out[k + 1], lerp(162, 196, silt) + 14*sand, sediment);
        out[k + 2] = lerp(out[k + 2], lerp(136, 162, silt), sediment);
      }
      out[k + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  ctx.drawImage(wash, -half, -half, 2 * half, 2 * half);
}
const halfDepth = {
  1: 2.7,
  2: 5.1,
  3: 5,
  4: 4.7,
  5: 6.2,
  6: 3.5,
  7: 4.3,
  8: 4,
  9: 4.5,
  10: 5.7,
  11: 4.4,
  12: 4.6,
  13: 4.3,
  14: 4.3,
  15: 3.9,
  16: 5,
  17: 7.3,
  18: 4.5,
  19: 5.7,
  20: 4.1,
  23: 4.2,
  24: 4.2,
  25: 7,
  29: 3.7,
  30: 4.4,
};
function paintHomesteads(ctx, buildings, roads, rand) {
  for (const b of buildings) {
    const d = halfDepth[b.id] || 4.3,
      yaw = b.yaw || 0,
      c = Math.cos(yaw),
      s = Math.sin(yaw);
    const front = [b.x + s * (d + 0.2), b.z + c * (d + 0.2)];
    // A soft fan between doorstep and lane brings the road material through the courtyard.
    let closest = null,
      best = 9.5;
    for (const road of roads)
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1],
          e = road.points[i],
          dx = e[0] - a[0],
          dz = e[1] - a[1];
        const t = Math.max(
          0,
          Math.min(1, ((front[0] - a[0]) * dx + (front[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)),
        );
        const x = a[0] + t * dx,
          z = a[1] + t * dz,
          l = Math.hypot(front[0] - x, front[1] - z);
        if (
          l < best &&
          waterDistance(x, z) > 0.1 &&
          waterDistance((front[0] + x) / 2, (front[1] + z) / 2) > 0.1
        ) {
          best = l;
          closest = [x, z];
        }
      }
    ctx.save();
    ctx.translate(b.x, b.z);
    ctx.rotate(-yaw);
    // Broad feathered sandy homestead apron (warm butter-sand #ddcca7 matching Summer Afternoon road shoulders!)
    const w = b.id === 5 || b.id === 4 ? 10 : b.id === 15 ? 4.5 : 6.3;
    for (const [cx, cz, rx, rz, color, alpha] of [
      [0, 1.0, w * 1.50, d + 4.4, '220,201,164', 0.88],
      [-w * 0.5, -d * 0.28, w * 0.80, d * 0.96, '104,158,124', 0.38],
      [w * 0.25, d - 0.55, w * 1.12, 3.6, '226,208,172', 0.86],
      [-w * 0.85, d * 0.57, 2.6, 2.2, '124,174,142', 0.40],
    ]) {
      ctx.save();
      ctx.translate(cx, cz);
      ctx.scale(rx, rz);
      const gr = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1);
      gr.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
      gr.addColorStop(0.55, 'rgba(' + color + ',' + alpha * 0.72 + ')');
      gr.addColorStop(1, 'rgba(' + color + ',0)');
      ctx.fillStyle = gr;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    ctx.restore();
    if (closest && best > 0.55) {
      ctx.beginPath();
      ctx.moveTo(front[0], front[1]);
      ctx.quadraticCurveTo(
        (front[0] + closest[0]) / 2 + s * 0.48,
        (front[1] + closest[1]) / 2 + c * 0.48,
        ...closest,
      );
      for (const [width, color] of [
        [2.6, 'rgba(221,204,167,.30)'],
        [1.7, 'rgba(221,204,167,.52)'],
        [0.85, 'rgba(226,210,175,.48)'],
      ]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    }
  }
}
function makeLandAtlas(roads, courts, buildings, renderer) {
  const res = Math.min(4096, renderer?.capabilities?.maxTextureSize || 2048),
    cvs = document.createElement('canvas');
  cvs.width = cvs.height = res;
  const ctx = cvs.getContext('2d', { alpha: false });
  const rand = rng(591),
    scale = res / ATLAS_SIZE,
    half = ATLAS_SIZE / 2;
  ctx.scale(scale, scale);
  ctx.translate(half, half);
  paintMeadow(ctx, half);
  // Glazes have broad irregular edges; there is no looping UV noise or polar seam.
  for (let i = 0; i < 820; i++) {
    const x = (rand() - 0.5) * ATLAS_SIZE,
      z = (rand() - 0.5) * ATLAS_SIZE,
      rad = 3 + rand() * 17;
    const grad = ctx.createRadialGradient(x, z, 0, x, z, rad);
    const pigment = i % 3 ? '86,143,111' : '196,191,122';
    grad.addColorStop(0, 'rgba(' + pigment + ',.12)');
    grad.addColorStop(1, 'rgba(' + pigment + ',0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - rad, z - rad, 2 * rad, 2 * rad);
  }
  const patterns = {
    main: tilePattern(ctx, 'main'),
    stone: tilePattern(ctx, 'slate'),
    brick: tilePattern(ctx, 'brick'),
  };
  const glazes = { slate: '#b4bcc8', brick: '#de9a84', earth: '#e3cba0', main: '#c2cad6' };
  paintHomesteads(ctx, buildings, roads, rand);
  // The soil under a mature trunk is darker and barer than the surrounding turf.
  // Strokes are painted before the roads and yards so paving masks them exactly.
  for (const [x, z, kind, h] of villageTrees) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(rand() * TAU);
    const r = h * (kind === 'banyan' ? 0.34 : kind === 'longan' ? 0.27 : 0.19);
    ctx.scale(r, r * (0.74 + rand() * 0.32));
    const shade = ctx.createRadialGradient(0, 0, 0.07, 0.14, -0.08, 1.1);
    shade.addColorStop(0, 'rgba(107,91,65,.86)');
    shade.addColorStop(0.36, 'rgba(128,113,79,.75)');
    shade.addColorStop(0.67, 'rgba(101,119,82,.47)');
    shade.addColorStop(1, 'rgba(89,112,84,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-1.25, -1.25, 2.5, 2.5);
    ctx.restore();
  }
  ctx.lineCap = 'round';
  for (const [ax, az, bx, bz] of courtyardWalls) {
    for (const [w, alpha] of [
      [1.25, 0.13],
      [0.72, 0.22],
      [0.39, 0.32],
    ]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = 'rgba(88,108,79,' + alpha + ')';
      chartPath(ctx, [
        [ax, az],
        [bx, bz],
      ]);
      ctx.stroke();
    }
  }
  // Clean Summer Afternoon warm sand road shoulders (#ddcca7 -> soft fade, zero noisy speckles)
  for (const road of roads) {
    chartPath(ctx, road.points);
    for (const [w, c] of [
      [2.6, 'rgba(221,204,167,.24)'],
      [1.4, 'rgba(221,204,167,.48)'],
      [0.45, 'rgba(236,229,212,.72)'],
    ]) {
      ctx.lineWidth = road.width + w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
  }
  // Strict two-pass paved road & courtyard hierarchy:
  //   Pass 1 draws ALL outer curbstones; Pass 2 fills ALL interiors (brick -> slate -> courts -> main)
  //   so no curb stroke ever slices across an intersection!
  const roadOrder = { earth: 0, brick: 1, slate: 2, main: 3 };
  const sortedRoads = [...roads].sort((a, b) => (roadOrder[a.kind] ?? 2) - (roadOrder[b.kind] ?? 2));
  const pavedRoads = sortedRoads.filter((r) => r.kind !== 'earth' && r.points?.length >= 2);
  ctx.lineJoin = 'round';
  for (const road of sortedRoads) {
    if (road.kind !== 'earth' || !road.points || road.points.length < 2) continue;
    chartPath(ctx, road.points);
    ctx.strokeStyle = glazes.earth;
    ctx.lineWidth = road.width;
    ctx.stroke();
  }
  for (const c of courts) {
    ctx.save();
    ctx.translate(c.x, c.z);
    ctx.rotate(((c.yaw || 0) * Math.PI) / 180);
    const halo = ctx.createRadialGradient(0, 0, c.rx * 0.34, 0, 0, Math.max(c.rx, c.rz) * 1.55);
    halo.addColorStop(0, 'rgba(172,156,119,.72)');
    halo.addColorStop(1, 'rgba(172,156,119,0)');
    const haloRadius = Math.max(c.rx, c.rz) * 1.55;
    ctx.fillStyle = halo;
    ctx.fillRect(-haloRadius, -haloRadius, haloRadius * 2, haloRadius * 2);
    if (c.kind === 'earth') {
      ctx.save();
      ctx.scale(c.rx, c.rz);
      const soil = ctx.createRadialGradient(0, 0, 0.18, 0, 0, 1.24);
      soil.addColorStop(0, 'rgba(159,143,110,.93)');
      soil.addColorStop(0.64, 'rgba(155,141,109,.79)');
      soil.addColorStop(1, 'rgba(151,145,110,0)');
      ctx.fillStyle = soil;
      ctx.fillRect(-1.25, -1.25, 2.5, 2.5);
      ctx.restore();
    }
    ctx.restore();
  }
  for (const c of courts) {
    if (c.kind === 'earth') continue;
    ctx.save();
    ctx.translate(c.x, c.z);
    ctx.rotate(((c.yaw || 0) * Math.PI) / 180);
    ctx.fillStyle = 'rgba(245,240,230,.85)';
    ctx.beginPath();
    const rad = Math.min(1.4, c.rx * 0.25, c.rz * 0.25);
    ctx.roundRect(-c.rx - 0.17, -c.rz - 0.17, (c.rx + 0.17) * 2, (c.rz + 0.17) * 2, rad + 0.15);
    ctx.fill();
    ctx.restore();
  }
  for (const road of pavedRoads) {
    chartPath(ctx, road.points);
    ctx.strokeStyle = 'rgba(245,240,230,.88)';
    ctx.lineWidth = road.width + 0.36;
    ctx.stroke();
  }
  for (const road of pavedRoads.filter((r) => r.kind !== 'main')) {
    chartPath(ctx, road.points);
    ctx.strokeStyle = patterns[road.kind] || patterns.stone;
    ctx.lineWidth = road.width;
    ctx.stroke();
  }
  for (const c of courts) {
    if (c.kind === 'earth') continue;
    ctx.save();
    ctx.translate(c.x, c.z);
    ctx.rotate(((c.yaw || 0) * Math.PI) / 180);
    ctx.fillStyle = patterns[c.kind] || patterns.stone;
    ctx.beginPath();
    ctx.roundRect(-c.rx, -c.rz, c.rx * 2, c.rz * 2, Math.min(1.4, c.rx * 0.25, c.rz * 0.25));
    ctx.fill();
    ctx.restore();
  }
  for (const road of pavedRoads.filter((r) => r.kind === 'main')) {
    chartPath(ctx, road.points);
    ctx.strokeStyle = patterns.main;
    ctx.lineWidth = road.width;
    ctx.stroke();
  }
  for (let k = 0; k < paddies.length; k++) {
    const f = paddies[k];
    ctx.save();
    ctx.translate(f.x, f.z);
    ctx.rotate(f.angle);
    ctx.beginPath();
    ctx.roundRect(-f.rx, -f.rz, f.rx * 2, f.rz * 2, 2.2);
    ctx.lineWidth = 1.0;
    ctx.strokeStyle = '#869168';
    ctx.stroke();
    ctx.lineWidth = 0.48;
    ctx.strokeStyle = '#abb17b';
    ctx.stroke();
    ctx.fillStyle = ['#8c995c', '#949a52', '#798f57', '#969b5c'][k % 4];
    ctx.fill();
    ctx.clip();
    for (let row = -f.rz + 0.65; row < f.rz; row += 0.65) {
      ctx.beginPath();
      ctx.moveTo(-f.rx - 1, row);
      ctx.bezierCurveTo(-f.rx * 0.3, row - 0.45, f.rx * 0.65, row + 0.34, f.rx + 1, row + 0.5);
      ctx.lineWidth = 0.22;
      ctx.strokeStyle = 'rgba(111,130,77,.46)';
      ctx.stroke();
      ctx.translate(0, 0.23);
      ctx.lineWidth = 0.16;
      ctx.strokeStyle = 'rgba(245,222,142,.55)';
      ctx.stroke();
      ctx.translate(0, -0.23);
    }
    ctx.restore();
  }
  const outer = ctx.createRadialGradient(0, 0, 129, 0, 0, 147);
  outer.addColorStop(0, 'rgba(101,151,109,0)');
  outer.addColorStop(1, '#72a077');
  ctx.fillStyle = outer;
  ctx.fillRect(-half, -half, ATLAS_SIZE, ATLAS_SIZE);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const mask = document.createElement('canvas');
  mask.width = mask.height = 1024;
  const g = mask.getContext('2d', { alpha: false });
  g.fillStyle = 'black';
  g.fillRect(0, 0, 1024, 1024);
  g.scale(1024 / ATLAS_SIZE, 1024 / ATLAS_SIZE);
  g.translate(half, half);
  g.lineCap = g.lineJoin = 'round';
  // Green stores exact paddy plots. Sand shoulders also contain yellow,
  // so deriving rice from their diffuse colour creates broken yellow strips.
  for (const f of paddies) {
    g.save();
    g.translate(f.x, f.z);
    g.rotate(f.angle);
    g.fillStyle = '#00ff00';
    g.beginPath();
    g.roundRect(-f.rx, -f.rz, 2 * f.rx, 2 * f.rz, 2.2);
    g.fill();
    g.restore();
  }
  // Paint earth paths into mask FIRST so paved courts & stone roads always stay white at intersections!
  for (const road of sortedRoads) {
    if (road.kind !== 'earth') continue;
    chartPath(g, road.points);
    g.lineWidth = road.width;
    g.strokeStyle = 'black';
    g.stroke();
  }
  for (const c of courts) {
    if (c.kind === 'earth') continue;
    g.fillStyle = 'white';
    g.beginPath();
    g.roundRect(
      c.x - c.rx,
      c.z - c.rz,
      c.rx * 2,
      c.rz * 2,
      Math.min(1.4, c.rx * 0.25, c.rz * 0.25),
    );
    g.fill();
  }
  for (const road of sortedRoads) {
    if (road.kind === 'earth') continue;
    chartPath(g, road.points);
    g.lineWidth = road.width;
    g.strokeStyle = 'white';
    g.stroke();
  }
  return { tex, stoneMask: new THREE.CanvasTexture(mask) };
}

// Two seamless 2.8-metre material swatches. The village atlas carries the land-use
// colours; these swatches supply centimetre-scale blades, clover and pebbled soil.
function surfaceGrain(grass, renderer) {
  const n = 512,
    tile = document.createElement('canvas');
  tile.width = tile.height = n;
  const g = tile.getContext('2d'),
    random = rng(grass ? 7943 : 6318),
    img = g.createImageData(n, n);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 120 + Math.round((random() - 0.5) * (grass ? 38 : 52));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  function stamp(x, y, draw) {
    const xs = x < 15 ? [x, x + n] : x > n - 15 ? [x, x - n] : [x],
      ys = y < 15 ? [y, y + n] : y > n - 15 ? [y, y - n] : [y];
    for (const px of xs)
      for (const py of ys) {
        g.save();
        g.translate(px, py);
        draw();
        g.restore();
      }
  }
  for (let i = 0; i < (grass ? 6500 : 3700); i++) {
    const x = n * random(),
      y = n * random(),
      a = random() * TAU;
    const value = Math.round(68 + random() * 122),
      l = (grass ? 2.6 : 1.1) + random() * (grass ? 7.3 : 2.9),
      w = grass ? 0.7 + random() * 1.1 : 0.65 + random() * 1.6;
    stamp(x, y, () => {
      g.rotate(a);
      g.fillStyle = 'rgb(' + value + ' ' + value + ' ' + value + ')';
      g.beginPath();
      if (grass) {
        g.moveTo(-l * 0.45, w * 0.36);
        g.quadraticCurveTo(l * 0.16, -w * 1.3, l * 0.55, -w * 0.3);
        g.quadraticCurveTo(l * 0.11, w * 0.75, -l * 0.45, w * 0.36);
      } else g.ellipse(0, 0, l, w, 0, 0, TAU);
      g.fill();
    });
  }
  for (let i = 0; i < (grass ? 280 : 218); i++) {
    const x = n * random(),
      y = n * random(),
      a = random() * TAU,
      l = 2.7 + random() * 3.9;
    stamp(x, y, () => {
      g.rotate(a);
      if (grass) {
        for (let j = 0; j < 3; j++) {
          g.rotate(TAU / 3);
          g.fillStyle = j === 1 ? '#afb0ae' : '#969b96';
          g.beginPath();
          g.ellipse(l * 0.46, 0, l * 0.61, l * 0.37, -0.17, 0, TAU);
          g.fill();
        }
      } else {
        g.fillStyle = '#6b6966';
        g.beginPath();
        g.ellipse(0, 0, l, l * 0.66, 0, 0, TAU);
        g.fill();
        g.fillStyle = '#b0aca3';
        g.beginPath();
        g.ellipse(-l * 0.1, -l * 0.18, l * 0.8, l * 0.42, 0, 0, TAU);
        g.fill();
      }
    });
  }
  const tex = new THREE.CanvasTexture(tile);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  return tex;
}

const surfaceSegments = 360,
  surfaceRings = 228;
let surfaceGeometry;
export function renderedGroundGeometry() {
  if (surfaceGeometry) return surfaceGeometry;
  const segments = surfaceSegments,
    rings = surfaceRings,
    pos = [],
    uv = [],
    colors = [],
    indices = [];
  const v = new THREE.Vector3();
  for (let j = 0; j <= rings; j++) {
    const r = (Math.PI * RADIUS * j) / rings;
    for (let k = 0; k <= segments; k++) {
      const a = (k * TAU) / segments,
        x = r * Math.cos(a),
        z = r * Math.sin(a),
        h = groundHeight(x, z);
      pointAt(x, z, h, v);
      pos.push(v.x, v.y, v.z);
      uv.push(0.5 + x / ATLAS_SIZE, 0.5 - z / ATLAS_SIZE);
      const w = SMOOTH(78, 135, r) * (1 - SMOOTH(172, 206, r));
      const c =
        0.92 +
        0.075 * Math.sin(v.x * 0.092 + Math.sin(v.y * 0.064)) +
        0.055 * Math.cos(v.z * 0.081 - v.y * 0.038);
      const shore = waterDistance(x, z);
      const soil = shore < 1.3 ? 1 - SMOOTH(-0.5, 1.3, shore) : 0;
      colors.push(
        lerp(1 + 0.02 * w + (c - 1) * w, 0.81, soil),
        lerp(1 + (c - 1) * w, 0.77, soil),
        lerp(1 + (c - 0.72) * 0.1 * w, 0.7, soil),
      );
      if (j && k) {
        const b = j * (segments + 1) + k,
          a0 = b - segments - 2;
        if (j > 1) indices.push(a0, b - 1, a0 + 1);
        if (j < rings) indices.push(a0 + 1, b - 1, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Increasing polar radius and azimuth wind inwards in X/Y/Z coordinates.
  for (let i = 0; i < indices.length; i += 3)
    [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // Merge normals across the chart seam (and degenerate polar rings).
  const n = geo.attributes.normal;
  for (let j = 0; j <= rings; j++) {
    const a = j * (segments + 1),
      b = a + segments;
    if (j === 0 || j === rings) {
      for (let k = 0; k <= segments; k++) n.setXYZ(a + k, 0, j === 0 ? 1 : -1, 0);
    } else {
      v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  surfaceGeometry = geo;
  return geo;
}

const landRay = new THREE.Ray(),
  hitPoint = new THREE.Vector3();
const faceA = new THREE.Vector3(),
  faceB = new THREE.Vector3(),
  faceC = new THREE.Vector3();
// The azimuth selects a triangle strip. Searching either adjacent ring also
// handles the small difference between a spherical latitude and its chord.
export function renderedGroundHeight(x, z, direction = directionAt(x, z)) {
  const geo = renderedGroundGeometry(),
    pos = geo.attributes.position,
    index = geo.index.array;
  const col = Math.floor(((Math.atan2(z, x) / TAU + 1) % 1) * surfaceSegments);
  const row = Math.min(
    surfaceRings - 1,
    Math.floor(((Math.hypot(x, z) / RADIUS) * surfaceRings) / Math.PI),
  );
  landRay.direction.copy(direction);
  for (const dr of [0, -1, 1]) {
    const j = row + dr;
    if (j < 0 || j >= surfaceRings) continue;
    const step = j === 0 || j === surfaceRings - 1 ? 3 : 6;
    const base = j === 0 ? 0 : 3 * surfaceSegments + (j - 1) * 6 * surfaceSegments;
    for (const dc of [0, -1, 1]) {
      const k = (col + dc + surfaceSegments) % surfaceSegments,
        offset = base + k * step;
      for (let n = 0; n < step; n += 3) {
        faceA.fromBufferAttribute(pos, index[offset + n]);
        faceB.fromBufferAttribute(pos, index[offset + n + 1]);
        faceC.fromBufferAttribute(pos, index[offset + n + 2]);
        if (landRay.intersectTriangle(faceA, faceB, faceC, false, hitPoint))
          return hitPoint.length() - RADIUS;
      }
    }
  }
  // At a common vertex the two floating-point triangles can both report a
  // strict-edge miss (notably the degenerate north pole).
  return groundHeight(x, z);
}
function makeSurface(roadData, courts, buildings, renderer) {
  const geo = renderedGroundGeometry();
  const { tex, stoneMask } = makeLandAtlas(roadData, courts, buildings, renderer);
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.98 });
  // Pure Summer Afternoon cel terrain: clean pastel mint grass + clover/sunlit spots + silver-slate roads,
  // driven by Half-Lambert * PCF soft shadow + jinlin_ramps.png + drifting overhead cloud shadows (ZERO gritty grain or normal bump!)
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.stoneMask = { value: stoneMask };
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `
      #include <common>
      uniform sampler2D stoneMask;
      uniform float jlWindTime;
      varying vec3 vSurfWPos;
      ${summerCloudShadowGLSL}
      ${summerRampGLSL}
      float pigmentHash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);
      }
      float pigmentNoise(vec2 p) {
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(pigmentHash(i),pigmentHash(i+vec2(1,0)),f.x),
                   mix(pigmentHash(i+vec2(0,1)),pigmentHash(i+vec2(1)),f.x),f.y);
      }`,
    );
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec2 m=(vMapUv-.5)*vec2(298.,-298.);
      float px=max(fwidth(m.x),fwidth(m.y));
      float detail=1.-smoothstep(.08,.34,px);
      vec2 landUse=texture2D(stoneMask,vMapUv).rg;
      float paving=landUse.r;
      // Subtle clean architectural flagstone line hints (only 3.5% close-up, ZERO dark stone grain!)
      vec2 course=m/vec2(.92,.46);
      course.x+=.5*mod(floor(course.y),2.);
      vec2 edge=(.5-abs(fract(course)-.5))*vec2(.92,.46);
      float mortar=1.-smoothstep(.004,max(.016,px*.85),min(edge.x,edge.y));
      diffuseColor.rgb*=1.0 - detail*(0.035*mortar)*paving;
      float turfMask=(1.-paving)*smoothstep(-.015,.065,diffuseColor.g-diffuseColor.r);
      float surfSpot1 = smoothstep(0.56, 0.72, pigmentNoise(m * 0.14));
      float surfSpot2 = smoothstep(0.60, 0.76, pigmentNoise(m * 0.22 + 19.3));
      float surfMeadowMix = smoothstep(0.35, 0.75, pigmentNoise(m * 0.03));
      vec3 surfBaseCol = diffuseColor.rgb;
    `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      float sU = saHalfShadow(geometryNormal);
      float saCloud = mix(summerCloudShadow(vSurfWPos, jlWindTime, 0.74), 1.0, jlPeriod.z);
      float saShadowVis = smoothstep(0.24, 0.85, sU);
      float sPav = paving;
      bool sIsBrick = (surfBaseCol.r > surfBaseCol.b * 1.24);
      bool sIsEarth = (sPav < 0.45 && surfBaseCol.r > surfBaseCol.b * 1.15 && (surfBaseCol.g - surfBaseCol.r) < 0.05);
      bool sIsRice = landUse.g - landUse.r > 0.50;
      vec3 sRamp;
      if (sPav >= 0.45) {
        sRamp = sIsBrick ? saSampleRamp(20.0, sU) : mix(saSampleRamp(18.0, sU), saSampleRamp(17.0, sU), smoothstep(0.42, 0.56, surfBaseCol.r));
        float tileVar = (pigmentHash(floor(course)) - 0.5) * 0.075 * detail;
        float washVar = (pigmentNoise(m * 0.24) - 0.5) * 0.055;
        sRamp *= 1.0 + tileVar + washVar - detail * (0.048 * mortar);
      } else if (sIsRice) {
        sRamp = saSampleRamp(4.0, sU);
      } else if (sIsEarth) {
        sRamp = saSampleRamp(50.0, sU);
      } else {
        sRamp = mix(saSampleRamp(48.0, sU), saSampleRamp(49.0, sU), surfMeadowMix);
        sRamp = mix(sRamp, vec3(0.095, 0.275, 0.165), surfSpot1 * saShadowVis * 0.28);
        sRamp = mix(sRamp, vec3(0.325, 0.535, 0.375), surfSpot2 * saShadowVis * 0.34);
      }
      // Subtle damp stone/earth darkening right along shoreline waterline
      float surfElev = length(vSurfWPos) - 92.0;
      float wetRim = 1.0 - smoothstep(-0.08, 0.26, surfElev);
      sRamp *= mix(1.0, 0.84, wetRim * 0.85);
      vec3 sCel = saTintPeriod(sRamp, sU) * saCloud;
      reflectedLight.directDiffuse = mix(sCel, reflectedLight.directDiffuse, jlPeriod.z * 0.74);
      reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.74);
      reflectedLight.directSpecular *= 0.0;
      reflectedLight.indirectSpecular *= 0.0;`,
    );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = '金林谷地与梯田';
  mesh.receiveShadow = true;
  return mesh;
}

export function mapAt(direction) {
  const h = Math.hypot(direction.x, direction.z);
  if (h < 1e-8) return { x: 0, z: direction.y >= 0 ? 0 : RADIUS * Math.PI };
  const k = (RADIUS * Math.atan2(h, direction.y)) / h;
  return { x: direction.x * k, z: direction.z * k };
}

function makeWater(boats, buildings) {
  const positions = [],
    metric = [],
    depths = [],
    indices = [];
  const point = new THREE.Vector3();
  const cache = new Map();
  // Clip only local wetted triangles against the surveyed shoreline. Each vertex has
  // an actual bed depth; neither a planet-sized water shell nor a mask texture is used.
  function vert(a) {
    const id = Math.round(a[0] * 1e4) + ',' + Math.round(a[1] * 1e4);
    let ix = cache.get(id);
    if (ix !== undefined) return ix;
    const [x, z] = a,
      level = waterLevel(x, z);
    pointAt(x, z, level + 0.018, point);
    ix = positions.length / 3;
    cache.set(id, ix);
    positions.push(point.x, point.y, point.z);
    metric.push(x, z);
    depths.push(Math.max(0, level - groundHeight(x, z)), Math.max(0, -a[2]));
    return ix;
  }
  function triangle(a, b, c) {
    const poly = [];
    for (const [s, e] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (s[2] <= 0) poly.push(s);
      if (s[2] < 0 !== e[2] < 0) {
        const t = s[2] / (s[2] - e[2]);
        poly.push([lerp(s[0], e[0], t), lerp(s[1], e[1], t), 0]);
      }
    }
    if (poly.length < 3) return;
    const first = vert(poly[0]);
    for (let i = 2; i < poly.length; i++) indices.push(first, vert(poly[i - 1]), vert(poly[i]));
  }
  const step = 0.82;
  let prev = [];
  for (let j = 0; j <= 302; j++) {
    const z = -120 + j * step,
      row = [];
    for (let i = 0; i <= 233; i++) {
      const x = -108 + i * step;
      row.push([x, z, waterDistance(x, z)]);
      if (i && j) {
        const a = prev[i - 1],
          b = prev[i],
          c = row[i],
          d = row[i - 1];
        if (Math.min(a[2], b[2], c[2], d[2]) > 0) continue;
        triangle(a, d, c);
        triangle(a, c, b);
      }
    }
    prev = row;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('metric', new THREE.Float32BufferAttribute(metric, 2));
  geo.setAttribute('waterData', new THREE.Float32BufferAttribute(depths, 2));
  geo.setIndex(indices);
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.lights,
    {
      time: { value: 0 },
      sun: { value: new THREE.Vector3(-0.45, 0.8, 0.5).normalize() },
      sky: { value: new THREE.Color('#caf0fe') },
      shallow: { value: new THREE.Color('#62cde3') },
      deep: { value: new THREE.Color('#2e6fba') },
      foam: { value: new THREE.Color('#ffffff') },
      lakeProbe: { value: null },
      pondProbe: { value: null },
      hasProbes: { value: 0 },
      jlHorizon: { value: null },
      night: { value: 0 },
      litWindows: {
        value: buildings
          .filter(
            (b) =>
              b.id === 3 ||
              b.id === 5 ||
              b.id === 18 ||
              b.id === 29 ||
              (b.id === 12 && b.x > 0) ||
              (b.id === 10 && b.x > 0 && b.x < 43),
          )
          .map((b) => {
            const x = b.x + Math.sin(b.yaw || 0) * 3.6,
              z = b.z + Math.cos(b.yaw || 0) * 3.6;
            return pointAt(x, z, groundHeight(x, z) + (b.id === 3 ? 3.4 : 2.1));
          }),
      },
      moorings: {
        value: boats.map((b) => new THREE.Vector4(b.x, b.z, Math.cos(b.yaw), -Math.sin(b.yaw))),
      },
      hullFrames: { value: boats.map(() => new THREE.Matrix4()) },
    },
  ]);
  uniforms.jlHorizon.value = horizonTexture();
  const mat = new THREE.ShaderMaterial({
    defines: { NUM_MOORINGS: boats.length, NUM_GLOW_WINDOWS: uniforms.litWindows.value.length },
    uniforms,
    transparent: true,
    depthWrite: false,
    lights: true,
    vertexShader: `
      attribute vec2 metric;
      attribute vec2 waterData;
      uniform float time;
      varying vec2 vChart;
      varying vec2 vWater;
      varying vec3 vPos;
      #include <common>
      #include <shadowmap_pars_vertex>
      void main(){
        vChart=metric;vWater=waterData;
        float wave=(sin(metric.x*.61+metric.y*.32+time*.62)*.018
                  +sin(metric.x*.18-metric.y*.82+time*.83)*.011)*smoothstep(.1,1.6,waterData.y);
        vec3 p=position+normalize(position)*wave;
        vec4 world=modelMatrix*vec4(p,1.);
        vPos=world.xyz;gl_Position=projectionMatrix*viewMatrix*world;
        vec4 worldPosition=world;
        vec3 transformedNormal=normalize(normalMatrix*normalize(position));
        #include <shadowmap_vertex>
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 sun,sky,shallow,deep,foam;
      uniform samplerCube lakeProbe,pondProbe;
      ${horizonGLSL}
      uniform float hasProbes,night;
      #if NUM_GLOW_WINDOWS > 0
      uniform vec3 litWindows[NUM_GLOW_WINDOWS];
      #endif
      #if NUM_MOORINGS > 0
      uniform vec4 moorings[NUM_MOORINGS];
      uniform mat4 hullFrames[NUM_MOORINGS];
      #endif
      varying vec2 vChart;
      varying vec2 vWater;
      varying vec3 vPos;
      #include <common>
      #include <packing>
      #include <shadowmap_pars_fragment>
      uniform bool receiveShadow;
      #include <shadowmask_pars_fragment>
      ${summerCloudShadowGLSL}
      #define saSinL(fx,fy,fz) v += sin(dot(sp, vec3(fx,fy,fz)));
      float saSineNoise(vec3 sp) {
        float v = 0.0;
        saSinL(1.5, 3.4598, 1.234); saSinL(3.12, -3.234, 4.221); saSinL(0.355, 2.3, -1.375);
        saSinL(-0.156, -3.34, -0.4566); saSinL(-4.1235, -0.485, -1.45); saSinL(2.54, -0.879, -2.123);
        return v / 6.0;
      }
      vec3 saBlendScreen(vec3 base, vec3 blend) { return 1.0 - (1.0 - base) * (1.0 - blend); }
      float hashWater(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);
      }
      float noiseWater(vec2 p){
        vec2 ip=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hashWater(ip),hashWater(ip+vec2(1,0)),f.x),
                   mix(hashWater(ip+vec2(0,1)),hashWater(ip+vec2(1)),f.x),f.y);
      }
      void main(){
        vec2 p=vChart; float d=vWater.x, edge=vWater.y;
        // Directional flow field: downstream along main ancient canal & waterwheel millrace, soft breeze curl on ponds/lake
        float isCanal = step(14.0, p.x) * (1.0 - step(34.0, p.x)) * (1.0 - smoothstep(26.0, 34.0, p.y));
        float isMill = step(p.x, -58.0) * step(-22.0, p.y) * step(p.y, 30.0);
        vec2 canalFlow = normalize(vec2(-0.14 * cos(p.y / 35.0), 1.0)) * 0.65;
        vec2 millFlow = normalize(vec2(0.45, 0.85)) * 0.55;
        vec2 lakeFlow = vec2(0.14, -0.09);
        vec2 flow = mix(mix(lakeFlow, millFlow, isMill), canalFlow, isCanal);

        vec2 pFlow = p - flow * time;
        float drift=noiseWater(pFlow*.42+vec2(.06*time,-.04*time));
        float chop=noiseWater(pFlow*vec2(1.05,1.25)+vec2(-.11,.09)*time);
        float w=sin(.78*pFlow.x+.58*pFlow.y+.75*time+drift*2.4);
        float q=sin(1.85*pFlow.y-.82*pFlow.x-1.02*time+2.2*chop);
        vec2 wake=vec2(0.);float boatCrest=0.;
        #if NUM_MOORINGS > 0
        for(int i=0;i<NUM_MOORINGS;i++){
          vec2 offset=p-moorings[i].xy,axis=moorings[i].zw;
          // Use the animated hull's world-to-local matrix. Its twelve stations
          // are the same ruled surface built by makeBoat, including the raised bow.
          if(dot(offset,offset)<32.) {
            vec3 hull=(hullFrames[i]*vec4(vPos,1.)).xyz;
            if(abs(hull.x)<2.50) {
              float station=clamp((hull.x+2.50)*2.4,0.,11.99999), k=floor(station);
              float a=pow(max(0.,sin(k*.26179939)),.68);
              float b=pow(max(0.,sin((k+1.)*.26179939)),.68);
              float shape=mix(a,b,fract(station)), beam=.055+.62*shape;
              float bottom=hull.z>0.?-.18:-.24, rim=.54-.28*shape;
              float atWater=beam*mix(.65,1.,clamp((hull.y-bottom)/(rim-bottom),0.,1.));
              if(abs(hull.z)<atWater+.006) discard;
            }
          }
          // A rock of the hull releases a small wave off each end of its waterline.
          vec2 nearHull=offset-axis*clamp(dot(offset,axis),-1.58,1.58);
          float dist=length(nearHull),phase=dist*6.8-time*1.43+float(i)*1.09;
          float envelope=smoothstep(.40,.85,dist)*(1.-smoothstep(1.1,3.35,dist));
          wake+=nearHull/max(dist,.1)*(.075*cos(phase)*envelope);
          boatCrest+=envelope*smoothstep(.28,.98,sin(phase));
        }
        #endif
        vec3 n=normalize(vPos),v=normalize(cameraPosition-vPos);
        vec3 tangent=normalize(vec3(1.,0.,0.)-n*n.x+vec3(0.,.0001,0.));
        vec3 norm=normalize(n+(.032*w+.038*(chop-.5)+wake.x)*tangent
                             +(.036*q+.034*(drift-.5)+wake.y)*cross(n,tangent));
        float facing=max(0.,dot(norm,v)),fres=pow(1.-facing,4.);
        float depthT = 1.-exp(-d*1.32);
        vec3 c=mix(shallow,deep,depthT);
        // Crystal Summer Afternoon lagoon turquoise rim & clean sun reflection
        c = mix(c * vec3(1.10, 1.20, 1.16), c, smoothstep(0.08, 0.55, edge));
        float reedShade=smoothstep(.35,.78,drift)*exp(-.52*d);
        c=mix(c,c*vec3(.90,.98,.96),reedShade*.14);

        vec3 r=reflect(-v,norm);
        vec3 rSafe=normalize(r+n*max(0.,0.05-dot(r,n)));
        vec4 sampled=mix(textureCube(pondProbe,rSafe,.72),textureCube(lakeProbe,rSafe,.72),step(16.,-p.x));
        vec3 skylight=mix(sky*vec3(.76,.90,.98),sky,.25+.75*max(0.,dot(rSafe,n)));
        vec3 painted=pow(jlPanorama(rSafe,n,.025),vec3(2.2))*mix(vec3(1.),sky,.32);
        skylight=mix(skylight,painted,(1.-night)*.64);
        vec3 safeProbe=max(sampled.rgb,skylight*.46);
        vec3 reflection=mix(skylight,safeProbe,hasProbes*sampled.a);
        // Clean Fresnel reflection preserving crystal-clear turquoise/cerulean lagoon gradient (no milky wash or dark flash!)
        float saFres = pow(1.0 - facing, 2.8);
        c = mix(c, reflection, clamp(0.08 + 0.40 * saFres, 0.0, 0.65));

        float lit=smoothstep(-.12,.24,dot(n,sun));
        float alignment=max(dot(normalize(sun+v),norm),0.);
        float gleam=pow(alignment,108.)*lit;
        c*=.96+.03*drift+.025*chop;
        c=mix(c,sky,boatCrest*(.028+.04*fres));

        // Serene Summer Afternoon lagoon: calm sky reflection + smooth 3-layer sine glint
        float saCrestFade = 1.0 - smoothstep(0.10, 0.36, max(fwidth(p.x), fwidth(p.y)));
        vec3 spP = vec3(pFlow.x * 0.65, 0.0, pFlow.y * 0.65);
        float nL1 = saSineNoise(spP + vec3(time * 0.22, 0.0, -time * 0.17));
        float nL2 = saSineNoise(spP * 1.45 + vec3(-time * 0.19, 1.7, time * 0.24));
        float nL3 = saSineNoise(spP * 2.15 + vec3(time * 0.14, 3.1, time * 0.18));
        float spTri = (nL1 * 0.5 + 0.5) * (nL2 * 0.5 + 0.5) * (nL3 * 0.5 + 0.5);
        float spark = smoothstep(0.35, 0.48, spTri) * saCrestFade * smoothstep(0.18, 0.65, edge);
        float saCloudW = mix(summerCloudShadow(vPos, time, 0.88), 1.0, night);
        c *= saCloudW;

        float lightAngle=min(1.,pow(alignment,16.)+.22*saFres)*lit;
        c += spark * (.18 + .42 * lightAngle) * vec3(.75, .86, .92);

        // Crisp Summer Afternoon dual-band cartoon shoreline foam hugging embankments
        float waveNoise = noiseWater(p * 1.15 + time * 0.18);
        float tidePulse = 0.115 + 0.048 * sin(time * 1.35 + p.x * 0.42 + p.y * 0.34) + (waveNoise - 0.5) * 0.04;
        float surf = smoothstep(0.0, 0.015, edge) * (1.0 - smoothstep(tidePulse - 0.015, tidePulse + 0.025, edge));
        float outerBand = tidePulse + 0.16 + 0.04 * sin(time * 1.1 - p.x * 0.3 + p.y * 0.28);
        float surf2 = smoothstep(outerBand - 0.025, outerBand, edge) * (1.0 - smoothstep(outerBand, outerBand + 0.032, edge)) * 0.42;
        surf = max(surf, surf2);
        // Three wheels discharge into the surveyed millrace.
        float mill=0.;
        if(p.x< -67. && p.x> -81. && p.y>5. && p.y<19.){
          for(int i=0;i<3;i++){
            vec2 axle=i==0?vec2(-76.1,13.65):(i==1?vec2(-74.2,12.25):vec2(-72.1,10.75));
            float radius=length((p-axle)*vec2(.88,1.1));
            float pulse=pow(.5+.5*cos(radius*15.-time*3.4+float(i)*1.7+chop),6.);
            mill=max(mill,(.24+.68*pulse)*exp(-radius*1.05)*smoothstep(.22,.72,chop));
          }
        }
        c=mix(c,foam*.96,mill);
        float shadow=getShadowMask();
        c=mix(c,foam,surf*.76)*mix(.88,1.,shadow)+min(vec3(0.45),vec3(1.,.96,.84)*gleam*.32*shadow);
        vec3 blue=mix(vec3(.032,.095,.12),vec3(.009,.034,.059),1.-exp(-d*.95));
        blue=mix(blue,reflection,.06+.52*fres);
        blue+=min(vec3(0.35),vec3(.62,.76,.97)*(gleam*(.34+.15*q)+spark*(.012+.05*lightAngle))*shadow);
        #if NUM_GLOW_WINDOWS > 0
        if (night>.002) {
          for(int i=0;i<NUM_GLOW_WINDOWS;i++){
            vec3 toWindow=litWindows[i]-vPos;
            float d2=dot(toWindow,toWindow);
            vec3 l=normalize(toWindow);
            float warm=pow(max(0.,dot(normalize(l+v),norm)),58.)/(1.+.027*d2);
            blue+=vec3(1.30,.57,.17)*warm*(.69+.31*q);
          }
        }
        #endif
        c=mix(c,blue,night);
        // Crystal-clear shallow turquoise transparency so underwater koi & shoal pebbles are clearly visible!
        float depthAlpha=mix(.20,.74,1.-exp(-d*.78/max(.51,facing)));
        float nightBoost=mix(0.0,0.18,night);
        gl_FragColor=vec4(c,clamp(depthAlpha+nightBoost+.18*saFres+.11*surf+.15*mill+.03*spark,0.16,0.88));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = '北秀湖、半月塘、古圳、祠埕洗衣圳与稻田灌渠';
  mesh.receiveShadow = true;
  mesh.renderOrder = 3;
  return { mesh, uniforms };
}

function makeShoalStones() {
  const random = rng(389),
    points = [];
  // Quiet inlets trap gravel; the boat channel and the bridge spans stay clear.
  for (const [s, arcs] of [
    [lake, [0.8, 1.43, 2.05, 2.5, 3.84, 4.47, 5.25]],
    [pond, [0.52, 1.06, 2.15, 2.56]],
    [island, [0.91, 1.46, 2.33, 3.59, 4.96]],
  ]) {
    for (const a of arcs)
      for (let i = 0; i < 18; i++) {
        const t = a + (random() - 0.5) * 0.19,
          [x, z] = outline(s, t);
        const dx = x - s.x,
          dz = z - s.z,
          len = Math.hypot(dx, dz),
          d = (s === island ? -1 : 1) * (0.33 + random() * 1.32);
        const u = x - (dx * d) / len,
          v = z - (dz * d) / len,
          shore = waterDistance(u, v);
        if (shore < -0.12 && shore > -1.85) points.push([u, v]);
      }
  }
  const colors = palette(['#8c8f7c', '#939180', '#767e6e', '#99927b', '#82917e']);
  const mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    points.length,
  );
  const item = new THREE.Object3D(),
    up = new THREE.Vector3(0, 1, 0);
  points.forEach(([x, z], i) => {
    const size = 0.07 + random() * 0.14;
    pointAt(x, z, groundHeight(x, z) + 0.02, item.position);
    item.quaternion.setFromUnitVectors(up, item.position.clone().normalize());
    item.rotateY(TAU * random());
    item.scale.set(size * (1.1 + random() * 0.62), size * 0.35, size * (0.65 + random() * 0.45));
    item.updateMatrix();
    mesh.setMatrixAt(i, item.matrix);
    mesh.setColorAt(i, colors[Math.floor(random() * colors.length)]);
  });
  mesh.name = '浅滩卵石';
  mesh.receiveShadow = true;
  return mesh;
}
function palette(hex) {
  return hex.map((h) => new THREE.Color(h));
}
export function makeStoneBanks() {
  const pos = [],
    col = [],
    indices = [],
    rand = rng(2428),
    v = new THREE.Vector3();
  const stone = palette(['#cbc3af', '#b8b6a7', '#d4ccb8', '#a8b0aa', '#c6bda8', '#98a6a2']);
  const moss = palette(['#7ea372', '#8db07c', '#74986a']);
  function corner(x, z, y, c, shade = 1.0) {
    pointAt(x, z, y, v);
    pos.push(v.x, v.y, v.z);
    col.push(c.r * shade, c.g * shade, c.b * shade);
    return pos.length / 3 - 1;
  }
  function cobble(cx, cz, dx, dz, len, thick, base, top, capColor) {
    // Leave a sill at water level below the seven steps of the east wharf.
    if (cx > 27.5 && cx < 28.8 && Math.abs(cz + 11.12) < 1.44)
      top = Math.min(top, waterLevel(cx, cz) + 0.06);
    const half = len * 0.5,
      w = thick * 0.5,
      bevel = 0.135;
    const profile = [
      [-half + bevel, -w],
      [half - bevel, -w],
      [half, -w + bevel],
      [half, w - bevel],
      [half - bevel, w],
      [-half + bevel, w],
      [-half, w - bevel],
      [-half, -w + bevel],
    ];
    // Wet darker lower bank shading + sunlit warm top bevel so each riverstone pops instead of flat grey blocks!
    const bottom = [],
      upper = [],
      cap = [];
    for (const [a, b] of profile) {
      const px = cx + dx * a - dz * b,
        pz = cz + dz * a + dx * b;
      bottom.push(corner(px, pz, base, capColor, 0.64));
      upper.push(corner(px, pz, top - 0.095, capColor, 0.92));
      cap.push(corner(cx + (px - cx) * 0.88, cz + (pz - cz) * 0.88, top, capColor, 1.04));
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      indices.push(
        bottom[i],
        bottom[j],
        upper[i],
        upper[i],
        bottom[j],
        upper[j],
        upper[i],
        upper[j],
        cap[i],
        cap[i],
        upper[j],
        cap[j],
      );
    }
    for (let i = 1; i < 7; i++) indices.push(cap[0], cap[i + 1], cap[i]);
  }
  function run(points, levelFactor = 0.76, laundrySteps = false) {
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1],
        b = points[j],
        lx = b[0] - a[0],
        lz = b[1] - a[1],
        len = Math.hypot(lx, lz);
      const n = Math.max(1, Math.round(len / 1.3)),
        dx = lx / len,
        dz = lz / len;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n,
          x = lerp(a[0], b[0], t),
          z = lerp(a[1], b[1], t);
        if (laundrySteps && x>.25 && x<3.5) continue;
        if (waterDistance(x, z) < -0.72) continue; // keep culvert mouths open
        const level = waterLevel(x, z),
          top = level + 0.16 + levelFactor * 0.36 + (rand() - 0.35) * 0.16;
        const c =
          rand() < 0.28
            ? moss[Math.floor(rand() * moss.length)]
            : stone[Math.floor(rand() * stone.length)];
        const jitterA = (rand() - 0.5) * 0.07;
        const jdx = dx * Math.cos(jitterA) - dz * Math.sin(jitterA);
        const jdz = dx * Math.sin(jitterA) + dz * Math.cos(jitterA);
        const off = (rand() - 0.5) * 0.07;
        cobble(
          x - dz * off,
          z + dx * off,
          jdx,
          jdz,
          (len / n) * (0.86 + 0.24 * rand()),
          0.66 + 0.22 * rand(),
          level - 0.55,
          top,
          c,
        );
      }
    }
  }
  function arc(s, a, b, n) {
    return Array.from({ length: n + 1 }, (_, i) => outline(s, lerp(a, b, i / n)));
  }
  // The recreational bank is masonry along the promenades. Wild shallows retain planting.
  run(arc(lake, -0.86, 1.2, 35));
  run(arc(lake, 1.65, 3.53, 38));
  run(arc(island, -0.92, 0.9, 13));
  run(arc(island, 2.0, 3.3, 10), 0.4);
  const t = Math.asin((36 - pond.z) / pond.rz);
  const pondRim = arc(pond, t, Math.PI - t, 68);
  run(pondRim);
  run([pondRim[pondRim.length - 1], pondRim[0]]);
  for (const side of [-1, 1]) {
    const edge = [];
    for (let z = -105; z <= 42; z += 2) {
      const width = side > 0 && z > -33 && z < 10 ? 2.46 : canalHalfWidth(z);
      edge.push([canalX(z) + side * width,z]);
    }
    run(edge, 0.65);
  }
  for (const channel of waterways.filter(c => c.masonry)) {
    for (const side of [-1,1]) {
      const pts = channel.points.map(([x,z,r],i,list) => {
        const before=list[Math.max(0,i-1)], after=list[Math.min(i+1,list.length-1)];
        const dx=after[0]-before[0], dz=after[1]-before[1], k=side*r/Math.hypot(dx,dz);
        return [x-dz*k,z+dx*k];
      });
      run(pts,.38,side===-1);
    }
  }
  // Four granite treads descend from the courtyard side into the laundry channel.
  // The lowest lips disappear into the clear shallows at the summer water line.
  const head = waterLevel(1.8,25);
  for (let i=0;i<4;i++) {
    const z=24.15+i*.31;
    cobble(1.85,z,1,0,3.15,.44,head-.7,head+.35-i*.145,stone[2+i%3]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const bankMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, side: THREE.DoubleSide });
  bankMat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBkP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBkP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vBkP;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float bkU = saHalfShadow(geometryNormal);
        float bkCloud = mix(summerCloudShadow(vBkP, jlWindTime, 0.74), 1.0, jlPeriod.z);
        float bkMoss = smoothstep(0.02, 0.08, diffuseColor.g - diffuseColor.r);
        vec3 bkRamp = mix(saSampleRamp(54.0, bkU), saSampleRamp(21.0, bkU), bkMoss);
        vec3 bkCel = saTintPeriod(bkRamp, bkU) * bkCloud;
        reflectedLight.directDiffuse = mix(bkCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  bankMat.customProgramCacheKey = () => 'jl-summer-stone-bank-v8';
  const mesh = new THREE.Mesh(geo, bankMat);
  mesh.name = '水岸麻石与青苔压顶';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function makePlanting() {
  const pos = [],
    col = [],
    sway = [],
    indices = [],
    v = new THREE.Vector3(),
    rand = rng(8903);
  const blades = palette(['#4b9282', '#3c8e6c', '#64ab85', '#7cb38e', '#558f6e', '#9bc2a4']);
  const leaves = palette(['#3c8e6c', '#4c9a74', '#64ab85', '#7cb38e']);
  const flower = new THREE.Color('#ff96b6');
  function vertex(x, z, y, c, weight = 0) {
    pointAt(x, z, y, v);
    pos.push(v.x, v.y, v.z);
    col.push(c.r, c.g, c.b);
    sway.push(weight);
    return pos.length / 3 - 1;
  }
  function blade(x, z, y, h, w, ang, lean, c) {
    const a = Math.cos(ang),
      b = Math.sin(ang);
    const v0 = vertex(x - b * w, z + a * w, y, c),
      v1 = vertex(x + b * w, z - a * w, y, c);
    const v2 = vertex(
      x + lean * 0.38 * a + b * w * 0.65,
      z + lean * 0.38 * b - a * w * 0.65,
      y + h * 0.55,
      c,
      0.19 * h,
    );
    const v3 = vertex(
      x + lean * 0.38 * a - b * w * 0.65,
      z + lean * 0.38 * b + a * w * 0.65,
      y + h * 0.55,
      c,
      0.19 * h,
    );
    const tip = vertex(x + lean * a, z + lean * b, y + h, c, 0.75 * h);
    indices.push(v0, v1, v2, v0, v2, v3, v3, v2, tip);
  }
  for (const [s, angles] of [
    [lake, [0.84, 1.3, 1.41, 2.31, 3.71, 4.11, 4.92, 5.11]],
    [pond, [0.44, 0.78, 1.83, 2.62]],
    [island, [0.7, 1.3, 2.1, 3.4, 4.8]],
  ]) {
    for (const ang of angles) {
      const [cx, cz] = outline(s, ang);
      for (let cluster = 0; cluster < 22; cluster++) {
        const x = cx + (rand() - 0.5) * 4.5,
          z = cz + (rand() - 0.5) * 3.4,
          dist = waterDistance(x, z);
        if (dist < -1.25 || dist > 2 || (z === -60 && x > -47)) continue;
        const h0 = Math.max(waterLevel(x, z) - 0.25, groundHeight(x, z) - 0.06);
        for (let j = 0; j < 7; j++) {
          blade(
            x + (rand() - 0.5) * 0.28,
            z + (rand() - 0.5) * 0.28,
            h0,
            0.46 + rand() * 0.92,
            0.04 + rand() * 0.036,
            TAU * rand(),
            0.12 + rand() * 0.35,
            blades[Math.floor(rand() * blades.length)],
          );
        }
      }
    }
  }
  // Narrow reeds grow inside the bends. The working towpaths and household steps
  // stay clear, with taller seed heads bending over slower water at the outer edge.
  for (const [cx,cz] of [[-13,-106],[46,-91],[73,-82],[12,81],[-10,87],[-52,88],[-65,96],[19,98]]) {
    for (let j=0;j<68;j++) {
      const x=cx+(rand()-.5)*10,z=cz+(rand()-.5)*8,shore=waterDistance(x,z);
      if (shore < -.48 || shore > .04) continue;
      const h0=Math.max(waterLevel(x,z)-.26,groundHeight(x,z)-.025);
      for (let k=0;k<5;k++) {
        blade(x+(rand()-.5)*.18,z+(rand()-.5)*.18,h0,.38+rand()*.68,
          .029+rand()*.031,rand()*TAU,.1+rand()*.27,blades[Math.floor(rand()*blades.length)]);
      }
    }
  }
  // Water-lily pads stay within the protected shallow coves and clear of both docks.
  for (const [cx, cz] of [
    [-75, -35],
    [-81, -46],
    [-31, -40],
    [-65, -74],
    [-5, 49],
    [15, 50],
    [-14.3, 86.3],
    [-51.1, 88.1],
  ]) {
    for (let j = 0; j < 25; j++) {
      const x = cx + (rand() - 0.5) * 4.4,
        z = cz + (rand() - 0.5) * 3.1;
      if (waterDistance(x, z) > -0.7) continue;
      const h = waterLevel(x, z) + 0.07 + 0.022 * rand(),
        c = leaves[Math.floor(rand() * leaves.length)];
      const r = 0.14 + rand() * 0.24,
        phase = TAU * rand(),
        ctr = vertex(x, z, h, c);
      let prev = -1;
      for (let k = 0; k <= 11; k++) {
        const a = phase + (k * TAU * 0.91) / 11,
          ix = vertex(x + Math.cos(a) * r, z + Math.sin(a) * r * 0.84, h + 0.012, c);
        if (prev >= 0) indices.push(ctr, ix, prev);
        prev = ix;
      }
      if (j % 9 === 0)
        for (let k = 0; k < 6; k++) blade(x, z, h, 0.18, 0.055, (k * TAU) / 6, 0.11, flower);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const reedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, reedMat);
  mesh.name = '岸生芦苇与睡莲';
  reedMat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sway;\nvarying vec3 vRdW;\n' + windGLSL)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRdW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        transformed += jlWind(transformed) * sway;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vRdW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float rdU = saHalfShadow(geometryNormal);
        float rdCloud = mix(summerCloudShadow(vRdW, jlWindTime, 0.72), 1.0, jlPeriod.z);
        vec3 rdCel = saCelShadeAlbedo(diffuseColor.rgb, rdU) * rdCloud;
        reflectedLight.directDiffuse = mix(rdCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  reedMat.customProgramCacheKey = () => 'jl-summer-reed-v1';
  mesh.receiveShadow = true;
  return mesh;
}

// Paint a single rice hill at leaf scale, including hanging panicles. Two bowed
// intersecting surfaces give every planted hill volume without mesh-per-grain overhead.
function riceAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 224;
  const g = canvas.getContext('2d'),
    rnd = rng(8362);
  const blades = ['#638343', '#8c9d48', '#acaa49', '#afae50', '#788f3c', '#c2b75a'];
  for (let i = 0; i < 25; i++) {
    const rootX = 96 + (rnd() - 0.5) * 26,
      endX = 4 + rnd() * 184,
      endY = 34 + rnd() * 99,
      rootY = 223 - rnd() * 8;
    const bx = (rootX + endX) * 0.5 + (endX - rootX) * 0.26,
      by = endY - 15 - rnd() * 25;
    g.fillStyle = blades[i % blades.length];
    g.beginPath();
    g.moveTo(rootX - 1.7, rootY);
    g.quadraticCurveTo(bx - 4.5, by + 3, endX, endY);
    g.quadraticCurveTo(bx + 3.8, by + 9, rootX + 2.9, rootY);
    g.fill();
  }
  for (let stem = 0; stem < 7; stem++) {
    const dir = stem % 2 ? 1 : -1,
      root = 70 + rnd() * 52;
    const neckX = root + dir * (6 + rnd() * 27),
      neckY = 12 + rnd() * 52;
    const tipX = neckX + dir * (12 + rnd() * 13),
      tipY = neckY + 17 + rnd() * 27;
    g.lineCap = 'round';
    g.strokeStyle = stem % 2 ? '#a69e43' : '#a3a14d';
    g.lineWidth = 2.7;
    g.beginPath();
    g.moveTo(root, 221);
    g.quadraticCurveTo(root - 5, neckY + 18, neckX, neckY);
    g.quadraticCurveTo(tipX, neckY - 5, tipX, tipY);
    g.stroke();
    for (let j = 0; j < 15; j++) {
      const t = (j + 0.4) / 15,
        v = 1 - t;
      const x = v * v * neckX + 2 * v * t * tipX + t * t * tipX,
        y = v * v * neckY + 2 * v * t * (neckY - 5) + t * t * tipY;
      const k = j % 2 ? 1 : -1;
      g.fillStyle = ['#c9a440', '#e6bf59', '#dfbb55', '#edce70'][j % 4];
      g.beginPath();
      g.ellipse(x + k * 1.65, y + 2.05, 2.05, 3.9, -k * 0.54, 0, TAU);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function riceGeometry(dense) {
  const p = [],
    uv = [],
    n = [],
    idx = [];
  const count = dense ? 3 : 2,
    tiers = dense ? 2 : 1;
  for (let card = 0; card < count; card++) {
    const a = (card * Math.PI) / count,
      c = Math.cos(a),
      s = Math.sin(a),
      base = p.length / 3;
    for (let j = 0; j <= tiers; j++) {
      const t = j / tiers;
      for (let k = 0; k < 2; k++) {
        const x = (k - 0.5) * (0.82 + 0.21 * t),
          z = 0.11 * t * t;
        p.push(c * x - s * z, t * 0.96, s * x + c * z);
        uv.push(k, t);
        n.push(-s * 0.18, 0.982, c * 0.18);
      }
    }
    for (let j = 0; j < tiers; j++) {
      const l = base + 2 * j;
      idx.push(l, l + 2, l + 1, l + 1, l + 2, l + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setIndex(idx);
  return g;
}
function makeRiceFields() {
  const group = new THREE.Group();
  group.name = '竹村稻田';
  const time = windUniform;
  const mat = new THREE.MeshStandardMaterial({
    map: riceAtlas(),
    alphaTest: 0.23,
    side: THREE.DoubleSide,
    roughness: 1,
    emissive: '#726d35',
    emissiveIntensity: 0.1,
  });
  mat.alphaToCoverage = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    instancedWind(shader, 'smoothstep(.03,.70,position.y)*.64', true);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRcW;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vRcW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vRcW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vRcW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n#ifdef DOUBLE_SIDED\nnormal*=faceDirection;\n#endif',
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float rcU = saHalfShadow(geometryNormal);
        float rcCloud = mix(summerCloudShadow(vRcW, jlWindTime, 0.72), 1.0, jlPeriod.z);
        float rcWave = 0.94 + 0.12 * smoothstep(-0.25, 0.85, sin(vRcW.x * 0.16 + vRcW.z * 0.12 - jlWindTime * 1.45));
        vec3 rcCel = saCelShadeAlbedo(diffuseColor.rgb, rcU) * rcCloud * rcWave;
        reflectedLight.directDiffuse = mix(rcCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  mat.customProgramCacheKey = () => 'jl-summer-rice-v2';
  const nearGeo = riceGeometry(true),
    farGeo = riceGeometry(false),
    rand = rng(1746);
  const tmp = new THREE.Object3D(),
    up = new THREE.Vector3(0, 1, 0),
    normal = new THREE.Vector3(),
    tone = new THREE.Color();
  paddies.forEach((f, i) => {
    const c = Math.cos(f.angle),
      s = Math.sin(f.angle),
      rows = [];
    for (let row = -f.rz + 0.5, k = 0; row < f.rz - 0.48; row += 0.66, k++) {
      for (let u = -f.rx + 0.48, j = 0; u < f.rx - 0.42; u += 0.56, j++) {
        const v = row + 0.18 * Math.sin(u * 0.18 + k * 0.04) + 0.032 * u;
        const a = u + (k % 2) * 0.22 + (rand() - 0.5) * 0.15,
          b = v + (rand() - 0.5) * 0.11;
        const x = f.x + c * a - s * b,
          z = f.z + s * a + c * b;
        if (waterDistance(x, z) < 2.0 || paddyDistance(x, z, f) > -0.36) continue;
        rows.push({
          x,
          z,
          yaw: f.angle + (rand() - 0.5) * 1.05,
          scale: 0.83 + rand() * 0.23,
          green: 0.5 + 0.5 * Math.sin(0.19 * u + 0.52 * k + 1.3 * Math.cos(k * 0.17 + i)),
          far: j % 2 === k % 2,
        });
      }
    }
    const lod = new THREE.LOD();
    pointAt(f.x, f.z, groundHeight(f.x, f.z), lod.position);
    function layer(data, geometry, coarse) {
      const mesh = new THREE.InstancedMesh(geometry, mat, data.length);
      data.forEach((h, j) => {
        pointAt(h.x, h.z, groundHeight(h.x, h.z) - 0.045, tmp.position);
        directionAt(h.x, h.z, normal);
        tmp.position.sub(lod.position);
        tmp.quaternion.setFromUnitVectors(up, normal);
        tmp.rotateY(h.yaw);
        tmp.scale.set((coarse ? 1.3 : 1) * h.scale, h.scale, (coarse ? 1.2 : 1) * h.scale);
        tmp.updateMatrix();
        mesh.setMatrixAt(j, tmp.matrix);
        const green = h.green * (i === 2 ? 0.41 : 0.25);
        tone.setRGB(1 - green, 1 - green * 0.16, 0.85 + green * 0.24);
        mesh.setColorAt(j, tone);
      });
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      return mesh;
    }
    lod.addLevel(layer(rows, nearGeo, false), 0);
    lod.addLevel(
      layer(
        rows.filter((r) => r.far),
        farGeo,
        true,
      ),
      97,
      0.12,
    );
    group.add(lod);
  });
  return { group, time };
}

export function buildTerrain(
  scene,
  { roads = [], courts = [], buildings = [], boats = [], renderer } = {},
) {
  const group = new THREE.Group();
  group.name = '金林水乡地貌';
  const water = makeWater(boats, buildings);
  const hulls = Array(boats.length).fill(null);
  const rice = makeRiceFields();
  const probes = [
    { uniform: 'lakeProbe', x: -43, z: -47 },
    { uniform: 'pondProbe', x: 7, z: 44 },
  ];
  group.add(
    makeSurface(roads, courts, buildings, renderer),
    makeStoneBanks(),
    makeShoalStones(),
    makePlanting(),
    rice.group,
    water.mesh,
  );
  scene.add(group);
  return {
    group,
    // Capture one cube face per frame. Readers keep a complete previous cube until the next is ready.
    refreshReflectionFace(renderer, index, world = scene) {
      const probe = probes[Math.floor(index / 6)];
      const face = index % 6;
      if (!probe.camera) {
        const target = () =>
          new THREE.WebGLCubeRenderTarget(128, {
            generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter,
          });
        probe.front = target();
        probe.back = target();
        probe.camera = new THREE.CubeCamera(0.32, 450, probe.back);
        probe.camera.coordinateSystem = renderer.coordinateSystem;
        probe.camera.updateCoordinateSystem();
        pointAt(probe.x, probe.z, waterLevel(probe.x, probe.z) + 0.7, probe.camera.position);
        probe.camera.updateMatrixWorld(true);
      }
      const previous = renderer.getRenderTarget();
      const previousFace = renderer.getActiveCubeFace(),
        mip = renderer.getActiveMipmapLevel();
      water.mesh.visible = false;
      try {
        probe.back.texture.generateMipmaps = face === 5;
        renderer.setRenderTarget(probe.back, face);
        renderer.render(world, probe.camera.children[face]);
      } finally {
        renderer.setRenderTarget(previous, previousFace, mip);
        water.mesh.visible = true;
      }
      if (face === 5) {
        [probe.front, probe.back] = [probe.back, probe.front];
        water.uniforms[probe.uniform].value = probe.front.texture;
      }
      if (index === 11) water.uniforms.hasProbes.value = 1;
    },
    update(time, sunDirection, skyColor, night = 0) {
      rice.time.value = time;
      water.uniforms.time.value = time;
      water.uniforms.night.value = night;
      for (let i=0;i<hulls.length;i++) {
        hulls[i] ||= scene.getObjectByName('木船 '+(i+1));
        if (!hulls[i]) continue;
        hulls[i].updateWorldMatrix(true,false);
        water.uniforms.hullFrames.value[i].copy(hulls[i].matrixWorld).invert();
      }
      if (sunDirection) water.uniforms.sun.value.copy(sunDirection).normalize();
      if (skyColor) water.uniforms.sky.value.set(skyColor);
    },
  };
}
