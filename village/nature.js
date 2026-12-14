import * as THREE from 'three';
import { bridges, components, courts, courtyardWalls, kitchenBeds, roads, villageTrees } from './layout.js';
import {
  RADIUS,
  directionAt,
  groundHeight,
  pointAt,
  waterDistance,
  waterLevel,
  inRiceField,
  canalX,
} from './terrain.js';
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

const TAU = Math.PI * 2;
const up = new THREE.Vector3(0, 1, 0);
// Distributed strokes in three-dimensional brush coordinates. A soft umber-green
// half tone sits under each two-tone leaf, as on a painted animation background.
export const crownPaintGLSL = `
float jlGrain(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 jlDab(vec2 p){
  vec2 cell=floor(p),f=fract(p)-.5;
  float seed=jlGrain(cell);
  f-=vec2(jlGrain(cell+19.)-.5,seed-.5)*.31;
  float tilt=(seed-.5)*1.35-.23;
  f=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*f;
  float edge=abs(f.y+f.x*.19)+.43*abs(f.x)-.18;
  float aa=clamp(fwidth(edge),.035,.18);
  return vec2((1.-smoothstep(-aa,aa,edge))*smoothstep(.09,.38,seed),
    (1.-smoothstep(-aa,aa,edge+.060))*smoothstep(-.03,.085,f.y+.08*f.x));
}
vec3 jlLeafWash(vec3 q){
  vec2 brush=vec2(q.x*.79+q.z*.59,q.y*.83+q.z*.31-q.x*.17);
  vec2 p=brush*5.65+.28*vec2(sin(q.y*5.+q.z),sin(q.x*4.-q.z));
  vec2 dab=jlDab(p);
  float broad=.5+.5*sin(q.x*4.1+q.y*3.5+1.35*sin(q.z*3.1-q.y*2.));
  float detail=1.-smoothstep(.26,.64,max(fwidth(p.x),fwidth(p.y)));
  float tier=smoothstep(.26,.48,broad)*.58+smoothstep(.68,.82,broad)*.42;
  vec3 mass=mix(vec3(.56,.82,.92),vec3(1.26,1.18,.90),tier);
  return mass+detail*(dab.x*vec3(.30,.23,.07)+dab.y*vec3(.24,.18,.03));
}`;
function random(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function geometry(vertices, colors, faces, normals) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(faces);
  if (normals) geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  else geo.computeVertexNormals();
  return geo;
}

// Interleaved scalloped leaf layers make an irregular silhouette even at grazing angles.
// Leaf sprays catch the sun along each contour, with deeper green under the overhang.
export function leafyCrown(distant = false) {
  const verts = [],
    colors = [],
    faces = [],
    normals = [],
    rand = random(4507);
  // Crisp faceted Summer Afternoon gouache foliage clusters (matches hall-summer-afternoon.jpg & m2_batch_ab!)
  const lobes = distant
    ? [
        [0.0, 0.14, 0.0, 0.72, 0.56, 0.70],
        [-0.56, 0.02, 0.24, 0.52, 0.44, 0.50],
        [0.58, 0.06, -0.18, 0.54, 0.45, 0.52],
        [0.08, 0.04, -0.56, 0.50, 0.42, 0.48],
        [-0.12, 0.02, 0.54, 0.50, 0.42, 0.50],
      ]
    : [
        [0.0, 0.18, 0.0, 0.74, 0.58, 0.72],
        [0.04, 0.46, 0.02, 0.56, 0.44, 0.54],
        [-0.62, 0.02, 0.22, 0.56, 0.46, 0.54],
        [0.64, 0.08, -0.16, 0.58, 0.46, 0.54],
        [0.14, -0.02, -0.60, 0.52, 0.44, 0.52],
        [-0.18, 0.00, 0.58, 0.54, 0.45, 0.52],
        [0.44, 0.24, 0.42, 0.46, 0.38, 0.44],
        [-0.46, 0.22, -0.40, 0.45, 0.38, 0.44],
      ];
  const nVec = new THREE.Vector3(),
    va = new THREE.Vector3(),
    vb = new THREE.Vector3(),
    vc = new THREE.Vector3(),
    fn = new THREE.Vector3();
  const baseIco = new THREE.IcosahedronGeometry(1, distant ? 0 : 1);
  const posAttr = baseIco.attributes.position;
  const idxAttr = baseIco.index;
  const triCount = idxAttr ? idxAttr.count : posAttr.count;
  const deform = (idx, cx, cy, cz, rx, ry, rz, li) => {
    const px = posAttr.getX(idx),
      py = posAttr.getY(idx),
      pz = posAttr.getZ(idx);
    const facetJitter = 1.0 + 0.075 * Math.sin(px * 4.7 + li * 1.9) * Math.cos(pz * 4.1 - py * 2.9);
    return [cx + px * rx * facetJitter, cy + py * ry * facetJitter, cz + pz * rz * facetJitter];
  };
  for (let li = 0; li < lobes.length; li++) {
    const [cx, cy, cz, rx, ry, rz] = lobes[li];
    const lobeBias = (rand() - 0.5) * 0.07;
    for (let i = 0; i < triCount; i += 3) {
      const i0 = idxAttr ? idxAttr.getX(i) : i;
      const i1 = idxAttr ? idxAttr.getX(i + 1) : i + 1;
      const i2 = idxAttr ? idxAttr.getX(i + 2) : i + 2;
      const p0 = deform(i0, cx, cy, cz, rx, ry, rz, li);
      const p1 = deform(i1, cx, cy, cz, rx, ry, rz, li);
      const p2 = deform(i2, cx, cy, cz, rx, ry, rz, li);
      va.set(p0[0], p0[1], p0[2]);
      vb.set(p1[0], p1[1], p1[2]);
      vc.set(p2[0], p2[1], p2[2]);
      fn.subVectors(vc, vb).cross(va.clone().sub(vb));
      if (fn.lengthSq() < 1e-10) fn.set(0, 1, 0);
      else fn.normalize();
      const base = verts.length / 3;
      for (const [x, y, z] of [p0, p1, p2]) {
        verts.push(x, y, z);
        nVec.set(x * 0.78, (y - 0.04) * 1.08 + 0.40, z * 0.78).normalize();
        nVec.multiplyScalar(0.38).addScaledVector(fn, 0.62).normalize();
        normals.push(nVec.x, nVec.y, nVec.z);
        const topMix = clamp((y + 0.65) / 1.45, 0.0, 1.0);
        const c = 0.74 + 0.36 * topMix + lobeBias;
        colors.push(c, c * 1.03, c * 0.96);
      }
      faces.push(base, base + 1, base + 2);
    }
  }
  baseIco.dispose();
  return geometry(verts, colors, faces, normals);
}

const clamp = (v, l, h) => Math.max(l, Math.min(h, v));
function lineDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    u = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - ax - u * dx, z - az - u * dz);
}
// One shared broad phase for vegetation and doorway props. Actual fitted model footprints
// are supplied after GLBs load, including doorsteps, fruit trees and street furniture.
export function plantingMask(footprints, trees = villageTrees) {
  const bins = new Map();
  const index = (a, b) => a * 4096 + b;
  function insert(bounds, test) {
    const [x0, z0, x1, z1] = bounds;
    for (let i = Math.floor((x0 - 3) / 12); i <= Math.floor((x1 + 3) / 12); i++)
      for (let j = Math.floor((z0 - 3) / 12); j <= Math.floor((z1 + 3) / 12); j++) {
        const k = index(i, j);
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push(test);
      }
  }
  function segment(a, b, width) {
    insert(
      [
        Math.min(a[0], b[0]) - width,
        Math.min(a[1], b[1]) - width,
        Math.max(a[0], b[0]) + width,
        Math.max(a[1], b[1]) + width,
      ],
      (x, z, margin) => lineDist(x, z, ...a, ...b) < width + margin,
    );
  }
  function rect(x, z, rx, rz) {
    insert(
      [x - rx, z - rz, x + rx, z + rz],
      (cx, cz, m) => Math.abs(cx - x) < rx + m && Math.abs(cz - z) < rz + m,
    );
  }
  function polygon(corners) {
    if (!corners?.length) return;
    const xx = corners.map((p) => p[0]),
      zz = corners.map((p) => p[1]);
    insert([Math.min(...xx), Math.min(...zz), Math.max(...xx), Math.max(...zz)], (x, z, m) => {
      let inside = false;
      for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
        const [a, b] = corners[i],
          [c, d] = corners[j];
        if (lineDist(x, z, a, b, c, d) <= m) return true;
        if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) inside = !inside;
      }
      return inside;
    });
  }
  for (const f of footprints) polygon(f.corners);
  for (const r of roads)
    for (let i = 1; i < r.points.length; i++)
      segment(r.points[i - 1], r.points[i], r.width * 0.5 + 0.38);
  for (const b of bridges) segment(b.a, b.b, b.width * 0.5 + 0.48);
  for (const c of courts) rect(c.x, c.z, c.rx + 0.22, c.rz + 0.22);
  for (const cmp of components) if (!cmp.deleted) rect(cmp.x, cmp.z, 0.65, 0.65);
  for (const [x, z] of kitchenBeds) rect(x, z, 1.95, 1.63);
  for (const [ax, az, bx, bz] of courtyardWalls) segment([ax, az], [bx, bz], 0.35);
  for (const t of trees) {
    if (Array.isArray(t)) rect(t[0], t[1], t[3] * 0.085, t[3] * 0.085);
    else if (t && !t.deleted) rect(t.x, t.z, t.h * 0.085, t.h * 0.085);
  }
  return {
    rect,
    free(x, z, m) {
      if (waterDistance(x, z) < 0.56 + m || inRiceField(x, z, m)) return false;
      return !bins
        .get(index(Math.floor(x / 12), Math.floor(z / 12)))
        ?.some((test) => test(x, z, m));
    },
  };
}

function meadowGeometry(flower) {
  const verts = [],
    colors = [],
    tri = [],
    normals = [],
    rand = random(flower ? 6701 : 681);
  const shades = flower
    ? ['#5c8c6e', '#88b592', '#fffdf8', '#ffe082']
    : ['#558567', '#82ad8c', '#9bc2a4'];
  const palette = shades.map((c) => new THREE.Color(c));
  function v(x, y, z, col, light) {
    verts.push(x, y, z);
    colors.push(col.r * light, col.g * light, col.b * light);
    // Strict upward spherical normal eliminates harsh dark side-faces (classic Ghibli/Zelda grass secret).
    normals.push(0, 1, 0);
    return verts.length / 3 - 1;
  }
  for (let k = 0; k < (flower ? 3 : 6); k++) {
    const a = k * 2.4 + 0.5 * rand(),
      c = Math.cos(a),
      s = Math.sin(a),
      r = 0.04 + 0.19 * rand(),
      w = 0.044 + 0.032 * rand();
    const x = c * r,
      z = s * r,
      h = 0.18 + 0.18 * rand(),
      tip = 0.07 + 0.09 * rand();
    const lx = x + c * tip * 0.27,
      lz = z + s * tip * 0.27;
    const b = v(x - s * w, 0, z + c * w, palette[0], 0.64),
      d = v(x + s * w, 0, z - c * w, palette[0], 0.73);
    const l = v(lx - s * w * 0.67, h * 0.58, lz + c * w * 0.67, palette[0], 0.96);
    const m = v(lx + s * w * 0.67, h * 0.58, lz - c * w * 0.67, palette[1], 0.94);
    const t = v(x + c * tip, h, z + s * tip, palette[1], 1.06);
    tri.push(b, d, l, l, d, m, l, m, t);
  }
  if (flower)
    for (let j = 0; j < 3; j++) {
      const a = j * 2.399,
        x = 0.065 * Math.cos(a),
        z = 0.07 * Math.sin(a),
        h = 0.22 + 0.14 * rand();
      const sx = x * 1.8,
        sz = z * 1.8;
      const b = v(x, 0, z, palette[0], 0.7),
        k = v(sx - 0.009, h, sz, palette[0], 1),
        l = v(sx + 0.009, h, sz, palette[0], 1);
      tri.push(b, k, l);
      const heart = v(sx, h + 0.012, sz, palette[3], 1.1);
      for (let n = 0; n < 5; n++) {
        const u = (n * TAU) / 5,
          dx = Math.cos(u),
          dz = Math.sin(u);
        const p = v(
          sx + 0.046 * dx - 0.023 * dz,
          h + 0.024,
          sz + 0.046 * dz + 0.023 * dx,
          palette[2],
          0.98,
        );
        const q = v(sx + 0.073 * dx, h + 0.022, sz + 0.073 * dz, palette[2], 1.05);
        const r = v(
          sx + 0.046 * dx + 0.023 * dz,
          h + 0.024,
          sz + 0.046 * dz - 0.023 * dx,
          palette[2],
          1,
        );
        tri.push(heart, p, q, heart, q, r);
      }
    }
  return geometry(verts, colors, tri, normals);
}

function isVegetationErasedAt(x, z, vegEdits) {
  if (!vegEdits?.length) return false;
  let erased = false;
  for (const op of vegEdits) {
    if (!op) continue;
    const dx = x - op.x;
    const dz = z - op.z;
    const r = Math.max(0.2, Number(op.r) || 2.5);
    if (dx * dx + dz * dz <= r * r) {
      if (op.op === 'erase') erased = true;
      else if (op.op === 'regrow') erased = false;
    }
  }
  return erased;
}

function isErasedAfterIndex(x, z, vegEdits, startIdx) {
  for (let i = startIdx + 1; i < vegEdits.length; i++) {
    const op = vegEdits[i];
    if (op?.op === 'erase') {
      const dx = x - op.x;
      const dz = z - op.z;
      const r = Math.max(0.2, Number(op.r) || 2.5);
      if (dx * dx + dz * dz <= r * r) return true;
    }
  }
  return false;
}

export function plantMeadow(scene, mask, vegEdits = []) {
  const meadowGroup = new THREE.Group();
  meadowGroup.name = '水乡草甸植被层';
  scene.add(meadowGroup);

  const obj = new THREE.Object3D(),
    normal = new THREE.Vector3(),
    shade = new THREE.Color();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.96,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    instancedWind(shader, 'smoothstep(.02,.54,position.y)*.76*length(jlFrame[1].xyz)', true);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vBladeH;\nvarying vec3 vBladeWPos;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBladeH = clamp(position.y / 0.48, 0.0, 1.0);
        vBladeWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float jlWindTime;
        varying float vBladeH;
        varying vec3 vBladeWPos;
        ${summerCloudShadowGLSL}
        ${summerRampGLSL}`,
      )
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Summer Afternoon grass tip brightening (fit(y, 0..0.75, 1.0..1.25)) + gentle wind ripple
        float wave = 0.5 + 0.5 * sin(dot(vBladeWPos, vec3(0.10, 0.05, -0.12)) - jlWindTime * 0.95);
        float tipLift = mix(0.95, 1.24, smoothstep(0.0, 0.78, vBladeH));
        diffuseColor.rgb *= tipLift * (0.96 + 0.08 * wave);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float gU = saHalfShadow(geometryNormal);
        float gCloud = mix(summerCloudShadow(vBladeWPos, jlWindTime, 0.74), 1.0, jlPeriod.z);
        float isBlossom = smoothstep(0.08, 0.24, abs(diffuseColor.r - diffuseColor.g) + max(0.0, diffuseColor.b - diffuseColor.g));
        vec3 gGrass = saTintPeriod(saSampleRamp(3.0, gU), gU) * mix(0.88, 1.15, smoothstep(0.0, 0.78, vBladeH));
        vec3 gRamp = mix(gGrass, saCelShadeAlbedo(diffuseColor.rgb, gU), isBlossom);
        vec3 gCel = gRamp * gCloud;
        reflectedLight.directDiffuse = mix(gCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  mat.customProgramCacheKey = () => 'jl-summer-meadow-afternoon-v2';

  const flowerPastels = [
    new THREE.Color('#fff9e8'),
    new THREE.Color('#ffe27a'),
    new THREE.Color('#ffc4d4'),
    new THREE.Color('#b5e2ff'),
  ];
  const grassGeo = meadowGeometry(false);
  const flowerGeo = meadowGeometry(true);

  const rVerts = [],
    rCols = [],
    rNorms = [],
    rIdx = [];
  const cBase = new THREE.Color('#51874a'),
    cTip = new THREE.Color('#b6d46c'),
    cHead = new THREE.Color('#9c6838');
  const rv = (x, y, z, col) => {
    rVerts.push(x, y, z);
    rCols.push(col.r, col.g, col.b);
    rNorms.push(0, 1, 0);
    return rVerts.length / 3 - 1;
  };
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26 + 0.3,
      ox = Math.cos(a) * 0.14,
      oz = Math.sin(a) * 0.14,
      h = 0.72 + (k % 3) * 0.24;
    const b0 = rv(ox - 0.028, 0, oz, cBase),
      b1 = rv(ox + 0.028, 0, oz, cBase),
      m0 = rv(ox - 0.018, h * 0.62, oz + 0.04, cTip),
      m1 = rv(ox + 0.018, h * 0.62, oz + 0.04, cTip),
      tip = rv(ox + 0.05, h, oz + 0.09, k === 0 ? cHead : cTip);
    rIdx.push(b0, b1, m0, m0, b1, m1, m0, m1, tip);
  }
  const reedGeo = geometry(rVerts, rCols, rIdx, rNorms);

  const shrubGeo = leafyCrown(true);
  const shrubMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 });
  shrubMat.onBeforeCompile = (shader) => {
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    instancedWind(shader, 'smoothstep(-0.2, 0.8, position.y) * 0.32', true);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShrubPos;\nvarying vec3 vShrubWPos;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vShrubPos = position;
        vShrubWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vShrubPos;\nvarying vec3 vShrubWPos;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      float sU = saHalfShadow(geometryNormal);
      float sCloud = mix(summerCloudShadow(vShrubWPos, jlWindTime, 0.72), 1.0, jlPeriod.z);
      vec3 sCel = saCelShadeAlbedo(diffuseColor.rgb, sU) * sCloud;
      reflectedLight.directDiffuse = mix(sCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
      reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
      reflectedLight.directSpecular *= 0.0;
      reflectedLight.indirectSpecular *= 0.0;`);
  };
  shrubMat.customProgramCacheKey = () => 'jl-summer-shrub-v2';
  const shrubColors = [
    new THREE.Color('#2d7b64'),
    new THREE.Color('#47947b'),
    new THREE.Color('#e890ac'),
    new THREE.Color('#8ec7e6'),
  ];

  let editAllVisible = false;
  const stats = { grassTufts: 0, wildflowers: 0 };

  function buildAll(curMask, curEdits = []) {
    while (meadowGroup.children.length > 0) {
      const ch = meadowGroup.children[0];
      meadowGroup.remove(ch);
      ch.dispose?.();
    }
    const rand = random(8721),
      tufts = [],
      flowers = [],
      target = 34000;
    for (let i = 0; i < 62000 && tufts.length < target; i++) {
      const polar = i % 16 ? 0 : Math.acos(2 * rand() - 1) * RADIUS,
        az = TAU * rand();
      const central = i % 5 !== 0;
      const cx = polar ? polar * Math.cos(az) : central ? rand() * 174 - 96 : rand() * 246 - 123;
      const cz = polar ? polar * Math.sin(az) : central ? rand() * 155 - 77 : rand() * 232 - 116;
      const mass = 5 + Math.floor(rand() * 13),
        blossom = rand() < 0.21;
      for (let j = 0; j < mass && tufts.length < target; j++) {
        const a = TAU * rand(),
          spread = Math.sqrt(rand()) * (0.95 + rand() * 2.1);
        const x = cx + spread * Math.cos(a),
          z = cz + spread * Math.sin(a),
          rr = Math.hypot(x, z);
        const wet = waterDistance(x, z) < 4,
          size = (0.76 + 0.42 * rand()) * (wet ? 1.18 : 1);
        if (rr > RADIUS * Math.PI - 2) continue;
        const chartScale = rr < 0.1 ? 1 : Math.min(2.4, rr / RADIUS / Math.sin(rr / RADIUS));
        if (!curMask.free(x, z, 0.52 * size * chartScale + 0.32)) continue;
        if (isVegetationErasedAt(x, z, curEdits)) continue;
        tufts.push([x, z, rand() * TAU, size, 0.8 + rand() * 0.34, wet]);
        if (blossom && j % 3 === 0 && rr < 136)
          flowers.push([x, z, a, size * 1.19, 0.96 + rand() * 0.08, wet]);
      }
    }
    for (const [cx, cz, rx, rz] of [
      [14, -20.2, 1.65, 2.35],
      [16, -24, 1.7, 1.95],
      [20, -26, 1.1, 1.8],
      [13.6, -28.2, 2.3, 1.55],
      [-31, -33.5, 2.8, 1.3],
      [-47.5, -25, 2.6, 1.7],
      [-89, -46, 1.4, 2.3],
      [-7, 56.5, 2.1, 1.6],
      [14, 57.6, 2.4, 1.35],
    ])
      for (let j = 0; j < 108; j++) {
        const angle = TAU * rand(),
          rad = Math.sqrt(rand());
        const x = cx + rx * rad * Math.cos(angle),
          z = cz + rz * rad * Math.sin(angle);
        if (!curMask.free(x, z, 0.71)) continue;
        if (isVegetationErasedAt(x, z, curEdits)) continue;
        const size = 0.63 + 0.43 * rand(),
          a = TAU * rand();
        tufts.push([x, z, a, size, 0.88 + rand() * 0.16, true]);
        if (j % 4 === 0)
          flowers.push([x + 0.014, z + 0.019, a, size * 1.06, 0.96 + rand() * 0.12, true]);
      }

    // Apply regrow brush regions deterministically
    for (let oi = 0; oi < curEdits.length; oi++) {
      const op = curEdits[oi];
      if (!op || op.op !== 'regrow') continue;
      const r = Math.max(0.5, Number(op.r) || 3);
      const density = Math.max(0.2, Math.min(2.5, Number(op.density) || 1));
      const count = Math.min(600, Math.round(Math.PI * r * r * 3.8 * density));
      const bRand = random((Number(op.seed) || 101) + oi * 7919);
      for (let j = 0; j < count; j++) {
        const a = TAU * bRand();
        const rad = Math.sqrt(bRand()) * r;
        const x = op.x + rad * Math.cos(a);
        const z = op.z + rad * Math.sin(a);
        if (isErasedAfterIndex(x, z, curEdits, oi)) continue;
        if (!curMask.free(x, z, 0.45)) continue;
        const wet = waterDistance(x, z) < 4;
        const size = 0.72 + 0.42 * bRand();
        const az = TAU * bRand();
        tufts.push([x, z, az, size, 0.86 + bRand() * 0.28, wet]);
        if (j % 5 === 0) flowers.push([x, z, az, size * 1.14, 0.95 + bRand() * 0.1, wet]);
      }
    }

    for (const [data, flower] of [
      [tufts, false],
      [flowers, true],
    ]) {
      const mesh = new THREE.InstancedMesh(flower ? flowerGeo : grassGeo, mat, Math.max(1, data.length));
      data.forEach(([x, z, az, scale, tone, wet], i) => {
        pointAt(x, z, groundHeight(x, z) - 0.033, obj.position);
        directionAt(x, z, normal);
        obj.quaternion.setFromUnitVectors(up, normal);
        obj.rotateY(az);
        obj.scale.setScalar(scale);
        obj.updateMatrix();
        mesh.setMatrixAt(i, obj.matrix);
        if (flower) {
          const pCol = flowerPastels[i % flowerPastels.length];
          shade.copy(pCol).multiplyScalar(0.92 + 0.12 * tone);
        } else {
          shade.setRGB(tone * (wet ? 0.86 : 0.98), tone * 1.02, wet ? tone * 0.98 : 0.84 + 0.14 * tone);
        }
        mesh.setColorAt(i, shade);
      });
      mesh.count = data.length;
      mesh.name = flower ? '田埂与草坡上的白花' : '全村草坡与岸生草簇';
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      let coarse = false;
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        if (editAllVisible) {
          mesh.count = data.length;
          if (!flower) mesh.geometry.setDrawRange(0, mesh.geometry.index.count);
          return;
        }
        const altitude = camera.position.length() - RADIUS;
        const fraction = 1 - 0.76 * THREE.MathUtils.smoothstep(altitude, 23, 87);
        mesh.count = Math.ceil(data.length * fraction);
        if (!flower) {
          if (!coarse && altitude > 82) coarse = true;
          else if (coarse && altitude < 66) coarse = false;
          mesh.geometry.setDrawRange(0, coarse ? 27 : mesh.geometry.index.count);
        }
      };
      meadowGroup.add(mesh);
    }

    const reedSpots = [];
    for (let i = 0; i < 6500 && reedSpots.length < 950; i++) {
      const rx = rand() * 196 - 104,
        rz = rand() * 190 - 98;
      const wd = waterDistance(rx, rz);
      if (wd < 0.08 || wd > 1.35) continue;
      if (!curMask.free(rx, rz, 0.28)) continue;
      if (isVegetationErasedAt(rx, rz, curEdits)) continue;
      reedSpots.push([rx, rz, rand() * TAU, 0.75 + rand() * 0.65]);
    }
    if (reedSpots.length) {
      const reedMesh = new THREE.InstancedMesh(reedGeo, mat, reedSpots.length);
      reedSpots.forEach(([x, z, az, sc], i) => {
        pointAt(x, z, groundHeight(x, z) - 0.05, obj.position);
        directionAt(x, z, normal);
        obj.quaternion.setFromUnitVectors(up, normal);
        obj.rotateY(az);
        obj.scale.setScalar(sc);
        obj.updateMatrix();
        reedMesh.setMatrixAt(i, obj.matrix);
        shade.setRGB(0.92, 1.0, 0.92);
        reedMesh.setColorAt(i, shade);
      });
      reedMesh.name = '水岸芦苇群落';
      reedMesh.receiveShadow = true;
      reedMesh.computeBoundingSphere();
      meadowGroup.add(reedMesh);
    }

    const shrubSpots = [];
    for (let i = 0; i < 4200 && shrubSpots.length < 150; i++) {
      const sx = rand() * 176 - 94,
        sz = rand() * 170 - 88;
      const wd = waterDistance(sx, sz);
      if (wd < 1.6 || inRiceField(sx, sz, 1.2)) continue;
      if (!curMask.free(sx, sz, 0.95)) continue;
      if (isVegetationErasedAt(sx, sz, curEdits)) continue;
      shrubSpots.push([sx, sz, rand() * TAU, 0.36 + rand() * 0.28, i % 4]);
    }
    if (shrubSpots.length) {
      const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubSpots.length);
      shrubSpots.forEach(([x, z, az, sc, kind], i) => {
        pointAt(x, z, groundHeight(x, z) + sc * 0.38, obj.position);
        directionAt(x, z, normal);
        obj.quaternion.setFromUnitVectors(up, normal);
        obj.rotateY(az);
        obj.scale.set(sc * 1.25, sc * 0.82, sc * 1.25);
        obj.updateMatrix();
        shrubMesh.setMatrixAt(i, obj.matrix);
        shrubMesh.setColorAt(i, shrubColors[kind]);
      });
      shrubMesh.name = '村落云朵花灌木';
      shrubMesh.castShadow = shrubMesh.receiveShadow = true;
      shrubMesh.computeBoundingSphere();
      meadowGroup.add(shrubMesh);
    }

    stats.grassTufts = tufts.length;
    stats.wildflowers = flowers.length;
  }

  buildAll(mask, vegEdits);
  return {
    get grassTufts() { return stats.grassTufts; },
    get wildflowers() { return stats.wildflowers; },
    rebuild(newMask, nextVegEdits = []) {
      buildAll(newMask, nextVegEdits);
    },
    setEditAllVisible(flag) {
      editAllVisible = Boolean(flag);
    },
  };
}

export function airLife(scene) {
  const rand = random(4079),
    v = new THREE.Vector3(),
    obj = new THREE.Object3D();
  // Petals & drifting banyan leaves released from flowering shrubs and ancient banyans.
  const sources = [
    [-39.2, 50.5, 1.9, false],
    [7.3, -16.2, 1.9, false],
    [-9.4, 28.2, 1.7, false],
    [-12.2, -53, 1.8, false],
    [-64.5, 6.2, 4.4, true],
    [-2.5, -2.0, 4.2, true],
    [-18.0, 32.0, 3.6, true],
    [16.0, 26.0, 2.2, false],
  ];
  const perSource = 10;
  const petals = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({ color: '#ffffff' }),
    sources.length * perSource,
  );
  petals.material.onBeforeCompile = (shader) => instancedWind(shader, '.72');
  petals.material.customProgramCacheKey = () => 'jl-falling-petals';
  const flights = [];
  for (let i = 0; i < petals.count; i++) {
    const [x, z, h, isLeaf] = sources[Math.floor(i / perSource)];
    flights.push([
      x + (rand() - 0.5) * (isLeaf ? 4.2 : 1.7),
      z + (rand() - 0.5) * (isLeaf ? 4.2 : 1.6),
      h + 0.5 * rand(),
      rand(),
      (isLeaf ? 0.11 : 0.14) + 0.08 * rand(),
      isLeaf ? 1 : 0,
    ]);
    const leafCol = i % 2 ? '#8fc463' : '#b7d46c';
    const petalCol = i % 3 === 0 ? '#e36e98' : i % 3 === 1 ? '#f9c4b6' : '#f295b3';
    petals.setColorAt(i, new THREE.Color(isLeaf ? leafCol : petalCol));
  }
  petals.frustumCulled = false;
  petals.name = '庭院落英与榕叶';
  scene.add(petals);
  const seeds = [],
    phase = [];
  for (let i = 0; i < 106; i++) {
    let x, z;
    if (i < 52) {
      const a = (i * TAU) / 52;
      x = -56 + 38.1 * Math.cos(a);
      z = -58 + 31.6 * Math.sin(a);
    } else if (i < 80) {
      const a = ((i - 52) * Math.PI) / 27;
      x = 6 + 20.7 * Math.cos(a);
      z = 44 + 13.6 * Math.sin(a);
    } else {
      z = -83 + (i - 80) * 4.35;
      x = canalX(z) + (i % 2 ? 1 : -1) * (2.8 + rand() * 0.85);
    }
    x += (rand() - 0.5) * 1.3;
    z += (rand() - 0.5) * 1.3;
    pointAt(x, z, Math.max(groundHeight(x, z), waterLevel(x, z)) + 0.33 + 1.1 * rand(), v).toArray(
      seeds,
      seeds.length,
    );
    phase.push(rand() * TAU);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(seeds, 3));
  geo.setAttribute('phase', new THREE.Float32BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { jlWindTime: windUniform, night: { value: 0 }, pixels: { value: 720 } },
    vertexShader: `${windGLSL}
      attribute float phase;uniform float pixels;varying float glow;
      void main(){vec3 n=normalize(position),a=normalize(cross(n,vec3(.41,.02,.91))), b=cross(n,a);
        float t=jlWindTime; vec3 p=position + a*.36*sin(t*.63+phase*3.)+b*.28*cos(t*.79+phase)+n*.27*sin(t*1.1+phase)+jlWind(position);
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
        glow=pow(.5+.5*sin(t*(1.32+phase*.12)+phase*5.1),3.);
        gl_PointSize=clamp(.26*pixels/max(1.,-mv.z),1.7,15.);
      }`,
    fragmentShader: `uniform float night;varying float glow;
      void main(){float d=dot(gl_PointCoord-.5,gl_PointCoord-.5);
        float a=exp(-d*22.)*(.12+.88*glow)*night;
        gl_FragColor=vec4(mix(vec3(.50,.84,.13),vec3(1.7,1.4,.51),exp(-d*60.)),a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lights = new THREE.Points(geo, mat);
  lights.name = '湖畔流萤';
  lights.renderOrder = 4;
  scene.add(lights);
  lights.onBeforeRender = (r) => {
    mat.uniforms.pixels.value = r.domElement.height;
  };

  // Daytime Sunlit Golden Dust Motes / Pollen drifting gently through the warm air
  const moteSeeds = [],
    motePhase = [];
  for (let i = 0; i < 140; i++) {
    const mx = (rand() - 0.5) * 145,
      mz = (rand() - 0.5) * 145;
    pointAt(mx, mz, Math.max(groundHeight(mx, mz), waterLevel(mx, mz)) + 0.55 + rand() * 3.8, v).toArray(
      moteSeeds,
      moteSeeds.length,
    );
    motePhase.push(rand() * TAU);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(moteSeeds, 3));
  moteGeo.setAttribute('phase', new THREE.Float32BufferAttribute(motePhase, 1));
  const moteMat = new THREE.ShaderMaterial({
    uniforms: { jlWindTime: windUniform, dayFade: { value: 1 }, pixels: { value: 720 } },
    vertexShader: `${windGLSL}
      attribute float phase;uniform float pixels;varying float sparkle;
      void main(){
        vec3 n=normalize(position),a=normalize(cross(n,vec3(.31,.05,.95))),b=cross(n,a);
        float t=jlWindTime;
        vec3 p=position + a*.52*sin(t*.42+phase*2.5)+b*.44*cos(t*.51+phase)+n*.35*sin(t*.75+phase)+jlWind(position)*.85;
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
        sparkle=0.35 + 0.65 * pow(.5+.5*sin(t*(1.1+phase*.1)+phase*4.3),2.0);
        gl_PointSize=clamp(.19*pixels/max(1.,-mv.z),1.4,9.5);
      }`,
    fragmentShader: `uniform float dayFade;varying float sparkle;
      void main(){
        float d=dot(gl_PointCoord-.5,gl_PointCoord-.5);
        float a=exp(-d*24.)*sparkle*dayFade*0.58;
        gl_FragColor=vec4(vec3(1.18, 1.08, 0.76), a);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = '阳光浮尘微光';
  motes.renderOrder = 4;
  scene.add(motes);
  motes.onBeforeRender = (r) => {
    moteMat.uniforms.pixels.value = r.domElement.height;
  };

  return (t, night) => {
    mat.uniforms.night.value = night;
    lights.visible = night > 0.015;
    moteMat.uniforms.dayFade.value = Math.max(0, 1 - night * 1.35);
    motes.visible = night < 0.8;
    petals.visible = night < 0.86;
    if (!petals.visible) return;
    for (let i = 0; i < flights.length; i++) {
      const [x, z, h, phase, speed, isLeaf] = flights[i],
        f = (t * speed + phase) % 1,
        a = f * TAU + phase * 8;
      const dx = f * (isLeaf ? 1.55 : 1.05) + Math.sin(a) * (isLeaf ? 0.52 : 0.34),
        dz = -f * (isLeaf ? 0.68 : 0.46) + Math.cos(a) * (isLeaf ? 0.42 : 0.28);
      pointAt(x + dx, z + dz, groundHeight(x + dx, z + dz) + h * (1 - f) + 0.03, obj.position);
      obj.quaternion.setFromUnitVectors(up, directionAt(x + dx, z + dz, v));
      obj.rotateY(a);
      obj.rotateZ(0.68 * Math.sin(a));
      const base = isLeaf ? 1.35 : 1.05;
      obj.scale
        .set(0.047 * base, 0.013 * base, 0.035 * base)
        .multiplyScalar(Math.min(1, f * 15, (1 - f) * 10));
      obj.updateMatrix();
      petals.setMatrixAt(i, obj.matrix);
    }
    petals.instanceMatrix.needsUpdate = true;
  };
}
