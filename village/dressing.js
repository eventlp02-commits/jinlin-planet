import { clearNpcPlanting } from './npc-specs.js';
import * as THREE from 'three';
import { mergeGeometries } from './vendor/utils/BufferGeometryUtils.js';
import {
  buildings,
  components,
  roads,
  bridges,
  boats,
  residents,
  lanternPosts,
  villageTrees,
  kitchenBeds,
  courtyardWalls,
} from './layout.js';
import {
  RADIUS,
  pointAt,
  groundHeight,
  directionAt,
  mapAt,
  waterDistance,
  waterLevel,
} from './terrain.js';
import { airLife, leafyCrown, plantingMask, plantMeadow, crownPaintGLSL } from './nature.js';
import {
  instancedWind,
  windUniform,
  summerCloudShadowGLSL,
  summerRampGLSL,
  summerShadowGLSL,
  summerRampTexture,
  periodUniform,
} from './wind.js';

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const idQuat = new THREE.Quaternion();
const up = vec(0, 1, 0);
const tau = Math.PI * 2;

export function frameAt(x, z, y = groundHeight(x, z)) {
  const normal = directionAt(x, z);
  const east = directionAt(x + 0.04, z)
    .sub(directionAt(x - 0.04, z))
    .projectOnPlane(normal)
    .normalize();
  const south = east.clone().cross(normal).normalize();
  return new THREE.Matrix4().makeBasis(east, normal, south).setPosition(pointAt(x, z, y));
}
function randomSource(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Each species/prop uses the same batch of small primitives at a conserved physical scale.
function batches(scene) {
  const leaf = leafyCrown();
  // A curled leaf blade with a raised midrib. Fold the two halves into the light.
  const blade = new THREE.BufferGeometry(),
    points = [],
    indices = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10,
      w = 0.22 * Math.sin(Math.PI * u) ** 0.7 + 0.005,
      y = 0.34 * Math.sin(u * Math.PI) - 0.24 * u * u;
    points.push(u, y - w * 0.22, -w, u, y, 0, u, y - w * 0.4, w * (i === 7 ? 0.68 : 1));
    if (i < 10)
      for (let j = 0; j < 2; j++) {
        const a = i * 3 + j;
        indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  blade.setIndex(indices);
  blade.computeVertexNormals();
  const geometries = {
    crown: leaf,
    blade,
    ellipsoid: new THREE.SphereGeometry(1, 10, 7),
    pole: new THREE.CylinderGeometry(0.85, 1, 1, 7),
    box: new THREE.BoxGeometry(1, 1, 1),
    hat: new THREE.ConeGeometry(1, 1, 11),
    body: new THREE.CylinderGeometry(0.83, 1, 1, 9),
    jar: new THREE.LatheGeometry(
      [
        [0.19, 0],
        [0.26, 0.05],
        [0.31, 0.3],
        [0.29, 0.47],
        [0.22, 0.53],
        [0.235, 0.55],
        [0.235, 0.59],
        [0.2, 0.59],
        [0.196, 0.48],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      16,
    ),
    ring: new THREE.TorusGeometry(1, 0.047, 4, 20).rotateX(Math.PI / 2),
    lotus: new THREE.LatheGeometry(
      [
        [0.0, 0.0],
        [0.14, 0.0],
        [0.15, 0.04],
        [0.10, 0.07],
        [0.135, 0.13],
        [0.12, 0.19],
        [0.065, 0.25],
        [0.018, 0.29],
        [0.0, 0.305],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      14,
    ),
    drumStool: new THREE.LatheGeometry(
      [
        [0.0, 0.0],
        [0.20, 0.0],
        [0.215, 0.06],
        [0.255, 0.22],
        [0.245, 0.36],
        [0.22, 0.43],
        [0.24, 0.46],
        [0.21, 0.48],
        [0.0, 0.48],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      16,
    ),
    lantern: new THREE.LatheGeometry(
      [
        [0.0, 0.0],
        [0.09, 0.01],
        [0.15, 0.07],
        [0.185, 0.17],
        [0.185, 0.26],
        [0.15, 0.36],
        [0.09, 0.42],
        [0.0, 0.43],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      14,
    ),
  };
  const bucket = {};
  for (const key of Object.keys(geometries)) bucket[key] = [];
  let currentOwner = null;
  const ownerInstances = new Map();
  const materials = new Map();
  const lodSectors = [];

  const setOwner = (owner) => {
    currentOwner = owner;
  };
  const part = (key, frame, p, s, color, q = idQuat) => {
    bucket[key].push([
      new THREE.Matrix4().compose(p, q, s).premultiply(frame),
      new THREE.Color(color),
      currentOwner,
    ]);
  };
  const rod = (frame, a, b, r, color) => {
    const delta = b.clone().sub(a),
      length = delta.length();
    if (length < 0.0001) return;
    part(
      'pole',
      frame,
      a.clone().add(b).multiplyScalar(0.5),
      vec(r, length, r),
      color,
      new THREE.Quaternion().setFromUnitVectors(up, delta.divideScalar(length)),
    );
  };
  return {
    part,
    rod,
    flush() {
      for (const [key, items] of Object.entries(bucket)) {
        if (!items.length) continue;
        const mat = new THREE.MeshStandardMaterial({
          roughness: 0.94,
          vertexColors: key === 'crown',
          side: key === 'blade' ? THREE.DoubleSide : THREE.FrontSide,
        });
        if (key !== 'crown' && key !== 'blade') {
          mat.roughness = key === 'jar' || key === 'lantern' ? 0.62 : 0.92;
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.jlWindTime = windUniform;
            shader.uniforms.jlRampTex = { value: summerRampTexture() };
            shader.uniforms.jlPeriod = periodUniform;
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', '#include <common>\nvarying vec3 vPropW;')
              .replace(
                '#include <worldpos_vertex>',
                `#include <worldpos_vertex>
                #ifdef USE_INSTANCING
                  vPropW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
                #else
                  vPropW = (modelMatrix * vec4(transformed, 1.0)).xyz;
                #endif`,
              );
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vPropW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
              .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
              .replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                float pU = saHalfShadow(geometryNormal);
                float pCloud = mix(summerCloudShadow(vPropW, jlWindTime, 0.72), 1.0, jlPeriod.z);
                vec3 pCel = saCelShadeAlbedo(diffuseColor.rgb, pU) * pCloud;
                reflectedLight.directDiffuse = mix(pCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
                reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
                reflectedLight.directSpecular *= 0.0;
                reflectedLight.indirectSpecular *= 0.0;`,
              );
          };
          mat.customProgramCacheKey = () => 'jl-summer-prop-v3-' + key;
        }
        if (key === 'crown') {
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.jlRampTex = { value: summerRampTexture() };
            shader.uniforms.jlPeriod = periodUniform;
            instancedWind(
              shader,
              '(.37+.55*smoothstep(-.75,.8,position.y))*min(1.,length(jlFrame[1].xyz))',
            );
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', '#include <common>\nvarying vec3 vCrown;\nvarying vec3 vCrownW;')
              .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrown=position;')
              .replace(
                '#include <worldpos_vertex>',
                `#include <worldpos_vertex>
                #ifdef USE_INSTANCING
                  vCrownW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
                #else
                  vCrownW = (modelMatrix * vec4(transformed, 1.0)).xyz;
                #endif`,
              );
            shader.fragmentShader = shader.fragmentShader
              .replace(
                '#include <common>',
                `#include <common>\nuniform float jlWindTime;\nvarying vec3 vCrown;\nvarying vec3 vCrownW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`,
              )
              .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
              .replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                float cU = saHalfShadow(geometryNormal);
                float cCloud = mix(summerCloudShadow(vCrownW, jlWindTime, 0.72), 1.0, jlPeriod.z);
                vec3 cRamp = saSampleRamp(0.0, cU);
                vec3 cMix = mix(cRamp, saCelShadeAlbedo(diffuseColor.rgb, cU), 0.35);
                vec3 cCel = saTintPeriod(cMix, cU) * cCloud;
                reflectedLight.directDiffuse = mix(cCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
                reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
                reflectedLight.directSpecular *= 0.0;
                reflectedLight.indirectSpecular *= 0.0;`,
              );
          };
          mat.customProgramCacheKey = () => 'summer-afternoon-crown-v2';
        }
        if (key === 'blade') {
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.jlRampTex = { value: summerRampTexture() };
            shader.uniforms.jlPeriod = periodUniform;
            instancedWind(shader, 'position.x*position.x*min(1.,length(jlFrame[0].xyz))*.83');
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', '#include <common>\nvarying vec2 vBlade;\nvarying vec3 vBladePosW;')
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                vBlade=position.xz;
                #ifdef USE_INSTANCING
                  vBladePosW=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
                #else
                  vBladePosW=(modelMatrix*vec4(transformed,1.)).xyz;
                #endif`,
              );
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec2 vBlade;\nvarying vec3 vBladePosW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
              .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
              .replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                float blU = saHalfShadow(geometryNormal);
                float blCloud = mix(summerCloudShadow(vBladePosW, jlWindTime, 0.72), 1.0, jlPeriod.z);
                vec3 blCel = saTintPeriod(saSampleRamp(3.0, blU), blU) * blCloud;
                reflectedLight.directDiffuse = mix(blCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
                reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
                reflectedLight.directSpecular *= 0.0;
                reflectedLight.indirectSpecular *= 0.0;`,
              );
          };
          mat.customProgramCacheKey = () => 'jl-summer-bamboo-blade-v2';
        }
        function makeMesh(geometry, entries, lodPos = null) {
          const mesh = new THREE.InstancedMesh(geometry, mat, entries.length);
          const editIds = new Array(entries.length);
          entries.forEach(([matrix, color, owner], i) => {
            mesh.setMatrixAt(i, matrix);
            mesh.setColorAt(i, color);
            if (owner) {
              editIds[i] = owner.editId;
              if (!ownerInstances.has(owner.editId)) ownerInstances.set(owner.editId, []);
              const fullMat = matrix.clone();
              if (lodPos) {
                const p = new THREE.Vector3().setFromMatrixPosition(fullMat).add(lodPos);
                fullMat.setPosition(p);
              }
              const localMat = fullMat.clone().premultiply(owner.baseFrameInv);
              ownerInstances.get(owner.editId).push({
                mesh,
                index: i,
                localMat,
                lodPos: lodPos ? lodPos.clone() : null,
              });
            }
          });
          mesh.name = 'Village ' + key;
          mesh.userData.instanceEditIds = editIds;
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.computeBoundingSphere();
          return mesh;
        }
        materials.set(key, mat);
        if (key === 'crown') {
          const sectors = new Map(),
            pos = vec(),
            coarse = leafyCrown(true);
          for (const item of items) {
            pos.setFromMatrixPosition(item[0]);
            const sector = (pos.x > 0 ? 1 : 0) + (pos.z > 0 ? 2 : 0) + (pos.y > 15 ? 4 : 0);
            if (!sectors.has(sector)) sectors.set(sector, []);
            sectors.get(sector).push(item);
          }
          for (const cluster of sectors.values()) {
            const lod = new THREE.LOD();
            for (const [matrix] of cluster) lod.position.add(pos.setFromMatrixPosition(matrix));
            lod.position.divideScalar(cluster.length);
            for (const [matrix] of cluster)
              matrix.setPosition(pos.setFromMatrixPosition(matrix).sub(lod.position));
            lod.addLevel(makeMesh(leaf, cluster, lod.position), 0);
            lod.addLevel(makeMesh(coarse, cluster, lod.position), 78, 0.1);
            lodSectors.push(lod);
            scene.add(lod);
          }
        } else scene.add(makeMesh(geometries[key], items));
      }
    },
    setOwner,
    ownerInstances,
    geometries,
    materials,
    lodSectors,
  };
}

function deckElevation(bridge, t) {
  const h0 = groundHeight(...bridge.a) + 0.065,
    h1 = groundHeight(...bridge.b) + 0.065;
  return h0 * (1 - t) + h1 * t + (bridge.arches === 1 ? 0.92 : 1.35) * Math.sin(Math.PI * t);
}
export function bridgeDeckHeight(x, z) {
  for (const bridge of bridges) {
    const { a, b, width } = bridge,
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz);
    const along = ((x - a[0]) * dx + (z - a[1]) * dz) / (length * length);
    const across = ((z - a[1]) * dx - (x - a[0]) * dz) / length;
    if (along >= -1e-7 && along <= 1+1e-7 && Math.abs(across) <= width * 0.5)
      return deckElevation(bridge, Math.max(0,Math.min(1,along)));
  }
  // Walk-in landmarks use their actual fitted mesh in explorer.setCollision.
  return null;
}

function addBridges(scene, draw) {
  const land = new THREE.Matrix4(),
    vertices = [],
    colors = [];
  const face = (a, b, c, d, color) => {
    const tint = new THREE.Color(color);
    for (const p of [a, b, c, a, c, d]) {
      vertices.push(p.x, p.y, p.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  };
  for (const bridge of bridges) {
    const { a, b, width, arches } = bridge;
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz);
    const nx = -dz / length,
      nz = dx / length,
      sections = arches * 16;
    const sample = (t, w = 0) => [a[0] + dx * t + nx * w, a[1] + dz * t + nz * w];
    const surface = (t, w, h) => {
      const [x, z] = sample(t, w);
      return pointAt(x, z, h);
    };
    const deck = (t) => deckElevation(bridge, t);
    const underside = (t) => {
      const u = t * arches - Math.floor(t * arches);
      const center = (Math.min(arches - 1, Math.floor(t * arches)) + 0.5) / arches;
      const bed = Math.min(waterLevel(...sample(t)) - 0.95, deck(t) - 0.75);
      return Math.min(
        deck(t) - 0.45,
        bed + (deck(center) - 0.55 - bed) * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)),
      );
    };
    const half = width / 2;
    for (let i = 0; i < sections; i++) {
      const t0 = i / sections,
        t1 = (i + 1) / sections,
        p0 = deck(t0),
        p1 = deck(t1),
        u0 = underside(t0),
        u1 = underside(t1);
      face(
        surface(t0, -half, p0),
        surface(t0, half, p0),
        surface(t1, half, p1),
        surface(t1, -half, p1),
        ['#c8baa2', '#c1b79e', '#c9bda6', '#c6b9a2'][i % 4],
      );
      face(
        surface(t0, -half, u0),
        surface(t1, -half, u1),
        surface(t1, half, u1),
        surface(t0, half, u0),
        '#807d70',
      );
      for (const s of [-1, 1]) {
        const w = s * half;
        const band0 = Math.min(u0 + 0.27, p0 - 0.055),
          band1 = Math.min(u1 + 0.27, p1 - 0.055);
        face(
          surface(t0, w, band0),
          surface(t0, w, p0),
          surface(t1, w, p1),
          surface(t1, w, band1),
          ['#aaa494', '#aca897', '#b4ae9c', '#aba593'][Math.floor(i / 3) % 4],
        );
        face(
          surface(t0, w + s * 0.028, u0),
          surface(t0, w + s * 0.028, band0),
          surface(t1, w + s * 0.028, band1),
          surface(t1, w + s * 0.028, u1),
          ['#c8c2aa', '#bcb59f', '#ccc3aa', '#b5b29d', '#c7bda6'][i % 5],
        );
        // Molded granite deck curb coping stone (桥面压顶石) projecting cleanly along both bridge edges
        face(
          surface(t0, w + s * 0.045, p0 - 0.06),
          surface(t0, w + s * 0.045, p0 + 0.05),
          surface(t1, w + s * 0.045, p1 + 0.05),
          surface(t1, w + s * 0.045, p1 - 0.06),
          '#cfc7b2',
        );
      }
      // Carved granite arch-crown keystone (拱券拱心石) at the peak of each arch
      const archFrac = (i + 0.5) / sections * arches;
      if (Math.abs((archFrac - Math.floor(archFrac)) - 0.5) < 0.045) {
        const tm = (t0 + t1) * 0.5, um = (u0 + u1) * 0.5, pm = (p0 + p1) * 0.5;
        for (const s of [-1, 1]) {
          const [kx, kz] = sample(tm, s * (half + 0.055));
          const kf = frameAt(kx, kz, Math.min(um + 0.16, pm - 0.08));
          draw.part('box', kf, vec(0, 0, 0), vec(0.24, 0.34, 0.14), '#dcd4be');
        }
      }
    }
    const intervals = arches === 1 ? 5 : 15;
    for (const side of [-1, 1]) {
      for (let i = 0; i <= intervals; i++) {
        const t = i / intervals,
          w = side * (half - 0.11),
          h = deck(t),
          [x, z] = sample(t, w);
        const frame = frameAt(x, z, h);
        const isEnd = i === 0 || i === intervals;
        const isMid = i === Math.floor(intervals / 2);
        // Sculpted Lingnan granite plinth + carved balustrade post + collared lotus-bud finial (雕花莲花望柱头)
        draw.part('box', frame, vec(0, 0.06, 0), vec(isEnd ? 0.32 : 0.22, 0.14, isEnd ? 0.32 : 0.22), '#9c9684');
        draw.part('box', frame, vec(0, 0.14, 0), vec(isEnd ? 0.26 : 0.18, 0.06, isEnd ? 0.26 : 0.18), '#b5ae9b');
        draw.rod(frame, vec(0, 0.16, 0), vec(0, isEnd ? 0.94 : 0.86, 0), isEnd ? 0.088 : 0.068, '#8a8272');
        draw.part('box', frame, vec(0, isEnd ? 0.96 : 0.88, 0), vec(isEnd ? 0.24 : 0.18, 0.058, isEnd ? 0.24 : 0.18), '#c7beaa');
        if (isEnd) {
          // Carved bridgehead stone lantern cap on entrance posts (桥头石灯柱)
          draw.part('box', frame, vec(0, 1.07, 0), vec(0.14, 0.16, 0.14), '#f4d38a');
          draw.part('box', frame, vec(0, 1.18, 0), vec(0.24, 0.06, 0.24), '#8a7c68');
          draw.part('lotus', frame, vec(0, 1.22, 0), vec(0.88, 0.88, 0.88), '#e0d6be');
        } else {
          const finS = isMid ? 0.88 : 0.74;
          draw.part('lotus', frame, vec(0, 0.905, 0), vec(finS, finS, finS), isMid ? '#ddd4be' : '#b8a88e');
        }
        if (i === intervals) continue;
        const tn = (i + 1) / intervals,
          hn = deck(tn);
        for (const level of [0.16, 0.36, 0.78])
          draw.rod(land, surface(t, w, h + level), surface(tn, w, hn + level), level > 0.6 ? 0.056 : 0.036, level > 0.6 ? '#8b6f52' : '#9b9180');
        // 3 carved stone balustrade spindles per bay (寻杖望柱栏板)
        for (const frac of [0.25, 0.5, 0.75]) {
          const tm = t + (tn - t) * frac, hm = h + (hn - h) * frac;
          draw.rod(land, surface(tm, w, hm + 0.18), surface(tm, w, hm + 0.76), frac === 0.5 ? 0.032 : 0.022, '#a89f8c');
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const bridgeMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.94 });
  bridgeMat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBrW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBrW = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vBrW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float brU = saHalfShadow(geometryNormal);
        float brCloud = mix(summerCloudShadow(vBrW, jlWindTime, 0.74), 1.0, jlPeriod.z);
        float brWood = smoothstep(0.05, 0.16, diffuseColor.r - diffuseColor.b);
        vec3 brCel = saTintPeriod(mix(saSampleRamp(54.0, brU), saSampleRamp(11.0, brU), brWood), brU) * brCloud;
        reflectedLight.directDiffuse = mix(brCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  bridgeMat.customProgramCacheKey = () => 'jl-summer-bridge-v8';
  const mesh = new THREE.Mesh(geo, bridgeMat);
  mesh.name = '三座石拱桥';
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

function segmentDistance(x, z, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

function woodland(draw) {
  const rng = randomSource(194712),
    lateral = [],
    back = [];
  // Site vegetation follows the village edge, hill ridges and paired orchard rows.
  // The stretches between these groups stay open so the skyline has clearings.
  const groves = [
    [-85, -73, 18, 14, 15],
    [-106, -29, 14, 24, 19],
    [-112, 8, 14, 20, 14],
    [-96, 39, 7, 16, 6],
    [-74, -98, 20, 13, 19],
    [-32, -107, 24, 10, 18],
    [18, -117, 31, 10, 25],
    [69, -111, 23, 14, 20],
    [92, -76, 15, 22, 16],
    [97, -33, 13, 20, 16],
    [94, 10, 14, 24, 16],
    [89, 59, 17, 17, 13],
    [-103, 73, 11, 15, 8],
    [-68, 95, 14, 10, 9],
    [-20, 91, 12, 7, 6],
    [75, 82, 9, 9, 7],
    [-30, -5, 5, 4, 2],
    [-31, -32, 4, 4, 2],
    [5, 56, 3, 3, 1],
    [-85, -5, 6, 5, 3],
    [-17, -82, 4, 5, 3],
    [78, 2, 4, 5, 2],
  ];
  const gateClearing = (x, z) =>
    Math.hypot((x + 88) / 17, (z - 90) / 18) < 1 ||
    segmentDistance(x, z, [-110, 105], [-86, 88]) < 8;
  const reserved = (x, z) =>
    gateClearing(x, z) ||
    buildings.some(
      (b) =>
        Math.abs(x - b.x) < (b.id === 5 || b.id === 4 ? 17.5 : 13.0) &&
        Math.abs(z - b.z) < (b.id === 5 ? 14.5 : 12.0),
    ) ||
    roads.some((r) =>
      r.points.slice(1).some((b, i) => segmentDistance(x, z, r.points[i], b) < r.width * 0.5 + 2.8),
    ) ||
    waterDistance(x, z) < 2.2;
  for (const [cx, cz, rx, rz, count] of groves) {
    for (let i = 0, tries = 0; i < count && tries < count * 8; tries++) {
      const a = rng() * tau,
        r = Math.sqrt(rng()),
        x = cx + rx * r * Math.cos(a),
        z = cz + rz * r * Math.sin(a);
      if (reserved(x, z) || lateral.some((p) => Math.hypot(p[0] - x, p[1] - z) < 3.8)) continue;
      lateral.push([x, z, 4.4 + rng() * 3.4]);
      i++;
    }
  }
  // Equal-area points prevent tree crowns collapsing together at the antipode.
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 1350; i++) {
    const y = 1 - (2 * (i + 0.5)) / 1350,
      angle = Math.acos(y),
      radius = Math.min(RADIUS * Math.PI - 0.4, RADIUS * angle + (rng() - 0.5) * 3.8);
    if (radius < 124) continue;
    const phi = i * golden + (rng() - 0.5) * 0.078,
      dx = Math.cos(phi),
      dz = Math.sin(phi),
      m = Math.sin(angle);
    const contour =
      0.53 * Math.sin(8 * dx * m - 2.6 * y) +
      0.38 * Math.cos(7 * dz * m + 3 * y) +
      0.24 * Math.sin(10 * y + 4 * dx * m);
    if (contour < -0.18 || rng() > 0.77) continue;
    const x = radius * dx,
      z = radius * dz;
    if (radius < 148 && reserved(x, z)) continue;
    const elevation = 2.9 + 4.15 * rng() + 0.65 * Math.sin(phi * 7 + angle * 4);
    back.push([x, z, elevation]);
  }
  const greens = [
    '#317f66',
    '#3e8d70',
    '#4b9282',
    '#2a7360',
    '#499a7b',
    '#38866b',
    '#56a283',
    '#327c69',
  ];
  const trunk = ['#776746', '#74624c', '#695e48'];
  for (const [x, z, h] of [...lateral, ...back]) {
    const frame = frameAt(x, z),
      radius = h * (0.35 + rng() * 0.16),
      lean = (rng() - 0.5) * 0.26 * h,
      phase = rng() * tau;
    const shade = greens[Math.floor(rng() * greens.length)],
      wood = trunk[Math.floor(rng() * trunk.length)];
    draw.rod(frame, vec(0, -0.12, 0), vec(lean, h * 0.6, 0), h * 0.065, wood);
    for (let k = 0; k < 4; k++) {
      const a = phase + (k * tau) / 4 + (rng() - 0.5) * 0.35,
        rr = radius * (0.43 + rng() * 0.2);
      const px = lean + Math.cos(a) * rr,
        pz = Math.sin(a) * rr,
        py = h * (0.48 + rng() * 0.3);
      draw.rod(frame, vec(lean * 0.5, h * 0.21, 0), vec(px, py, pz), h * 0.029, wood);
      const radiusLeaf = radius * (0.55 + rng() * 0.2);
      draw.part(
        'crown',
        frame,
        vec(px, py, pz),
        vec(radiusLeaf, radiusLeaf * (0.7 + rng() * 0.2), radiusLeaf * 0.95),
        shade,
        new THREE.Quaternion().setFromAxisAngle(up, a),
      );
    }
    draw.part(
      'crown',
      frame,
      vec(lean, h * 0.78, 0),
      vec(radius * 0.74, h * 0.24, radius * 0.69),
      shade,
    );
    if (rng() < 0.7)
      draw.part(
        'crown',
        frame,
        vec(-radius * 0.38, h * 0.14, radius * 0.29),
        vec(radius * 0.65, h * 0.19, radius * 0.5),
        '#809466',
      );
  }
}

function buildTreePrimitives(draw, f, kind, h, phase, rand) {
  const shades = ['#317f66', '#4b9282', '#286e5e', '#58a384', '#38876d', '#49987a', '#3d8b70'];
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const turn = (a) => new THREE.Quaternion().setFromAxisAngle(up, a);
  const blade = (f0, x, y, z, az, length, width, c, tilt = 0) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, az, tilt, 'YXZ'));
    draw.part('blade', f0, vec(x, y, z), vec(length, length * 0.73, width), c, q);
  };
  if (kind === 'banana') {
    for (let j = 0; j < 3; j++) {
      const a = phase + (j * tau) / 3,
        bx = Math.cos(a) * 0.38,
        bz = Math.sin(a) * 0.38;
      const height = (j === 0 ? 1 : 0.67 + 0.22 * rand()) * h * 0.8;
      draw.rod(f, vec(bx * 0.5, -0.05, bz * 0.5), vec(bx, height, bz), j === 0 ? 0.11 : 0.082, '#91a169');
      for (let k = 0; k < (j === 0 ? 8 : 5); k++) {
        const az = a + k * 2.399,
          len = h * (0.47 + 0.19 * rand());
        blade(f, bx, height, bz, az, len, len * 0.65, pick(shades), 0.11 + 0.39 * rand());
      }
    }
  } else if (kind === 'bamboo') {
    for (let j = 0; j < 6; j++) {
      const a = phase + j * 2.4,
        bx = Math.cos(a) * (0.26 + 0.45 * rand()),
        bz = Math.sin(a) * (0.26 + 0.45 * rand());
      const sy = h * (0.68 + 0.34 * rand()),
        tip = vec(bx * 1.74, sy, bz * 1.74);
      draw.rod(f, vec(bx * 0.44, -0.04, bz * 0.44), tip, 0.039, '#8b9a65');
      for (let k = 0; k < 4; k++) {
        const u = 0.44 + k * 0.16,
          az = a + k * 0.76,
          reach = 0.48 + 0.47 * rand(),
          ey = sy * u + 0.22,
          ex = bx * 1.72 * u + Math.cos(az) * reach,
          ez = bz * 1.72 * u + Math.sin(az) * reach;
        draw.rod(f, vec(bx * 1.72 * u, sy * u, bz * 1.72 * u), vec(ex, ey, ez), 0.017, '#8a965f');
        for (let m = 0; m < 3; m++)
          blade(f, ex, ey, ez, -az + (m - 1) * 0.68, 0.83 + rand() * 0.35, 0.6, pick(shades), -0.24);
      }
    }
  } else {
    const banyan = kind === 'banyan',
      radius = h * (banyan ? 0.51 : 0.4),
      lean = (rand() - 0.5) * 0.23 * h;
    const skin = banyan ? '#827a60' : '#796a52',
      base = pick(shades);
    draw.rod(f, vec(0, -0.08, 0), vec(lean, h * 0.52, 0), h * (banyan ? 0.079 : 0.055), skin);
    if (banyan)
      for (let j = 0; j < 4; j++) {
        const a = phase + (j * Math.PI) / 2;
        draw.rod(f, vec(Math.cos(a) * 0.69, -0.04, Math.sin(a) * 0.69), vec(lean * 0.36, h * 0.21, 0), 0.13, skin);
      }
    for (let k = 0; k < (banyan ? 8 : 6); k++) {
      const a = phase + k * 2.4,
        rr = radius * (0.38 + 0.33 * rand()),
        px = lean + Math.cos(a) * rr,
        pz = Math.sin(a) * rr,
        py = h * (0.42 + 0.34 * rand());
      draw.rod(f, vec(lean * 0.65, h * 0.23, 0), vec(px, py, pz), h * 0.036, skin);
      draw.part('crown', f, vec(px, py, pz), vec(radius * (0.47 + 0.2 * rand()), h * (0.16 + 0.075 * rand()), radius * (0.48 + 0.15 * rand())), k % 3 ? base : pick(shades), turn(a));
      if (!banyan && k % 3 === 0) {
        const fx = px + Math.cos(a) * radius * 0.27,
          fz = pz + Math.sin(a) * radius * 0.27,
          fy = py - h * 0.081;
        draw.rod(f, vec(px, py + 0.04, pz), vec(fx, fy - 0.065, fz), 0.027, '#80744b');
        for (let m = 0; m < 7; m++) {
          const v = m * 2.4 + a,
            rrf = 0.049 + 0.013 * (m % 3);
          const fruit = vec(fx + 0.088 * Math.cos(v), fy - 0.09 - 0.028 * (m % 4), fz + 0.078 * Math.sin(v));
          draw.rod(f, vec(fx, fy - 0.036, fz), vec(fruit.x, fruit.y + rrf * 0.61, fruit.z), 0.014, '#877a4f');
          draw.part('ellipsoid', f, fruit, vec(rrf, rrf * 1.07, rrf), m % 3 ? '#bc9d56' : '#d1b367');
        }
      }
      if (banyan && k % 2 === 0)
        draw.rod(f, vec(px * 0.95, py - 0.25, pz * 0.95), vec(px * 0.93, 0.25 + rand() * 0.8, pz * 0.93), 0.032, '#83785b');
    }
    draw.part('crown', f, vec(lean, h * 0.79, 0), vec(radius * 0.69, h * 0.22, radius * 0.64), base, turn(phase));
    if (rand() < 0.65)
      draw.part('crown', f, vec(-0.46, 0.32, 0.18), vec(0.84, 0.48, 0.64), '#849958', turn(phase));
  }
}

function villagePlanting(draw, editsDoc = null) {
  const rand = randomSource(80911);
  const shades = ['#317f66', '#4b9282', '#286e5e', '#58a384', '#38876d', '#49987a', '#3d8b70'];
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const turn = (a) => new THREE.Quaternion().setFromAxisAngle(up, a);
  const blade = (f, x, y, z, az, length, width, c, tilt = 0) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, az, tilt, 'YXZ'));
    draw.part('blade', f, vec(x, y, z), vec(length, length * 0.73, width), c, q);
  };
  const ovMap = editsDoc?.overrides || {};
  const treeRecords = [];
  villageTrees.forEach(([bx, bz, kind, h], idx) => {
    const editId = `tree:${idx}`;
    const ov = ovMap[editId] || {};
    const f = frameAt(bx, bz),
      phase = rand() * tau;
    draw.setOwner({ editId, baseFrame: f.clone(), baseFrameInv: f.clone().invert() });
    buildTreePrimitives(draw, f, kind, h, phase, rand);
    draw.setOwner(null);
    treeRecords.push({
      editId,
      index: idx,
      kind,
      baseH: h,
      baseX: bx,
      baseZ: bz,
      x: ov.x ?? bx,
      z: ov.z ?? bz,
      yaw: ov.yaw ?? 0,
      scale: ov.scale ?? 1,
      elevOff: ov.elevOff ?? 0,
      groundLocked: ov.groundLocked !== false,
      deleted: Boolean(ov.deleted),
      phase,
    });
  });
  // Each vegetable patch backs onto a short garden wall or a bamboo trellis.
  // Rows have an open end for a path, with green heads, tied beans and darker furrows.
  kitchenBeds.forEach(([x, z, yaw], i) => {
    const frame = frameAt(x, z).multiply(new THREE.Matrix4().makeRotationY(yaw));
    const box = (x, y, z, w, h, d, c) => draw.part('box', frame, vec(x, y, z), vec(w, h, d), c);
    const stone = ['#a19e8a', '#9e9c8c', '#a8a28b', '#979988'];
    if (i % 3 !== 1) {
      for (let k = 0; k < 6; k++) {
        const sx = -1.5 + k * 0.55;
        box(sx, 0.38, -1.35, 0.551, 0.76, 0.2, stone[(i + k) % stone.length]);
        box(sx, 0.8, -1.35, 0.56, 0.09, 0.31, '#737e77');
        if (k === 0 || k === 5) {
          box(sx, 0.48, -1.35, 0.32, 0.96, 0.32, '#a9a48e');
          box(sx, 0.985, -1.35, 0.4, 0.09, 0.36, '#74847d');
        }
      }
    } else {
      for (const sx of [-1.43, 0, 1.43])
        draw.rod(frame, vec(sx, 0, -1.2), vec(sx, 1.38, -1.26), 0.034, '#b5a46e');
      draw.rod(frame, vec(-1.55, 1.3, -1.25), vec(1.55, 1.3, -1.25), 0.031, '#a59167');
      for (let k = 0; k < 5; k++) {
        const sx = -1.2 + k * 0.58;
        draw.rod(frame, vec(sx, 0.12, -1), vec(sx + 0.18, 1.36, -1.24), 0.026, '#82905d');
        for (let m = 0; m < 4; m++)
          blade(frame, sx + 0.06 * m, 0.36 + 0.23 * m, -1.13, m * 2.4, 0.48, 0.65, '#779459', 0.2);
      }
    }
    for (let row = 0; row < 3; row++) {
      const zz = -0.73 + row * 0.7;
      draw.part('ellipsoid', frame, vec(0, 0.085, zz), vec(1.58, 0.15, 0.29), '#9b8d63');
      for (let j = 0; j < 6; j++) {
        const sx = -1.16 + j * 0.45 + (rand() - 0.5) * 0.07;
        const sy = 0.19 + rand() * 0.06;
        draw.part(
          'crown',
          frame,
          vec(sx, sy, zz),
          vec(0.19, 0.18, 0.18),
          row % 2 ? '#90a15e' : '#749160',
          turn(rand() * tau),
        );
        for (let m = 0; m < 3; m++)
          blade(frame, sx, 0.23, zz, (j + row) * 0.52 + m * 2.15, 0.26, 0.38, '#a2b871', 0.22);
      }
    }
  });
  return treeRecords;
}

function courtyardMasonry(draw) {
  const blue = ['#88918c', '#99a19a', '#8d9893', '#98a19a', '#84918e'];
  const clay = ['#b0846a', '#b38a70', '#bb9076', '#a67e67', '#b68c70'];
  courtyardWalls.forEach(([ax, az, bx, bz], lot) => {
    const a = pointAt(ax, az),
      b = pointAt(bx, bz);
    const span = a.distanceTo(b),
      count = Math.max(6, Math.ceil(span / 0.85)),
      step = span / count;
    const across = b.clone().sub(a).normalize(),
      warm = lot % 5 === 2,
      swatches = warm ? clay : blue;
    const height = 0.67 + 0.095 * (lot % 4);
    for (let j = 0; j < count; j++) {
      const u = (j + 0.5) / count,
        x = ax + (bx - ax) * u,
        z = az + (bz - az) * u,
        up = directionAt(x, z);
      const long = across.clone().projectOnPlane(up).normalize(),
        side = long.clone().cross(up);
      const frame = new THREE.Matrix4().makeBasis(long, up, side).setPosition(pointAt(x, z));
      draw.part(
        'box',
        frame,
        vec(0, height * 0.44 - 0.025, 0),
        vec(step + 0.012, height * 0.88, 0.21),
        swatches[(j + lot) % 5],
      );
      const colors = warm ? ['#a88871', '#ba9278'] : ['#8c9892', '#a6aea4'];
      for (let row = 0; row < 3; row++) {
        const block = step * 0.43;
        for (let k = 0; k < 2; k++) {
          const bx = (k - 0.5) * block + (row % 2) * 0.045;
          draw.part(
            'box',
            frame,
            vec(bx, 0.16 + row * height * 0.22, 0),
            vec(block - 0.025, height * 0.184, 0.225),
            colors[(row + k + j) % 2],
          );
        }
      }
      draw.part(
        'box',
        frame,
        vec(0, height * 0.88, 0),
        vec(step + 0.018, 0.065, 0.29),
        warm ? '#c1a08a' : '#b2b7a9',
      );
      draw.part(
        'box',
        frame,
        vec(0, height * 0.88 + 0.066, 0),
        vec(step + 0.018, 0.075, 0.36),
        warm ? '#987764' : '#758580',
      );
      if (j === 0 || j === count - 1 || j === Math.floor(count / 2)) {
        draw.part(
          'box',
          frame,
          vec(0, height * 0.51, 0),
          vec(0.28, height * 1.02, 0.34),
          swatches[(lot + 1) % 5],
        );
        draw.part(
          'box',
          frame,
          vec(0, height * 1.04, 0),
          vec(0.39, 0.1, 0.42),
          warm ? '#977b67' : '#768681',
        );
      }
    }
  });
}

function householdDetails(draw, mask, footprints) {
  const rand = randomSource(81045),
    occupied = [];
  for (const home of footprints.filter(
    (f) => (!f.key || f.key === String(f.id)) && ((f.id >= 9 && f.id <= 20) || [23, 24, 29, 30].includes(f.id)),
  )) {
    if (!home.corners || home.corners.length < 4) continue;
    // Pick a clear spot along a home frontage, well away from the centre doorway.
    const [a, b] = [home.corners[2], home.corners[3]],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      span = Math.hypot(dx, dz);
    let nx = -dz / span,
      nz = dx / span;
    if ((a[0] - home.x) * nx + (a[1] - home.z) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    const footprintScale = Math.max(
      1,
      Math.hypot(home.x, home.z) /
        RADIUS /
        Math.max(0.05, Math.sin(Math.hypot(home.x, home.z) / RADIUS)),
    );
    const clearance = 1.16 * footprintScale;
    let spot;
    for (const offset of [1.4, 2.35, 3.35, 4.1]) {
      for (const t of [0.2, 0.81, 0.1, 0.92]) {
        const x = a[0] + t * dx + offset * nx,
          z = a[1] + t * dz + offset * nz;
        if (
          !mask.free(x, z, clearance) ||
          residents.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < clearance + 0.6)
        )
          continue;
        const heights = [
          groundHeight(x + clearance, z),
          groundHeight(x - clearance, z),
          groundHeight(x, z + clearance),
          groundHeight(x, z - clearance),
        ];
        if (Math.max(...heights) - Math.min(...heights) > 0.085) continue;
        spot = [x, z];
        break;
      }
      if (spot) break;
    }
    if (!spot) continue;
    const [x, z] = spot,
      f = frameAt(x, z).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(nx, nz)));
    const put = (key, px, y, pz, w, h, d, c) => draw.part(key, f, vec(px, y, pz), vec(w, h, d), c);
    const pole = (x1, y1, z1, x2, y2, z2, r, c) =>
      draw.rod(f, vec(x1, y1, z1), vec(x2, y2, z2), r, c);
    const kit = home.id === 23 || home.id === 11 ? 'bench' : occupied.length % 3;
    if (kit === 'bench') {
      // The porch in IMG_2206 has an open red-brick chevron course under its seat.
      put('box', 0, .065, 0, 1.66, .16, .43, '#ac765e');
      put('box', 0, .145, 0, 1.64, .023, .42, '#c3987c');
      for (let i = 0; i < 10; i++) {
        const lean = (i % 2 ? 1 : -1) * .47;
        const tilt = new THREE.Quaternion().setFromAxisAngle(vec(0,0,1),lean);
        draw.part('box', f, vec((i-4.5)*.157,.291,0), vec(.095,.33,.36),
          ['#aa6950','#b5795d','#935d49'][i%3],tilt);
      }
      for (const end of [-1,1]) put('box',end*.776,.291,0,.105,.29,.415,'#a86c52');
      put('box',0,.460,0,1.69,.068,.46,'#b98770');
      put('box',0,.507,0,1.72,.037,.48,'#c4ae96');
    } else if (kit === 0) {
      // A shallow split-bamboo tray on three splayed feet with curling citrus peel.
      for (let i = 0; i < 3; i++) {
        const a = (i * tau) / 3;
        pole(
          0.47 * Math.cos(a),
          -0.015,
          0.47 * Math.sin(a),
          0.31 * Math.cos(a),
          0.48,
          0.31 * Math.sin(a),
          0.033,
          '#93815a',
        );
      }
      put('body', 0, 0.48, 0, 0.5, 0.045, 0.5, '#b99b68');
      put('ring', 0, 0.52, 0, 0.495, 0.59, 0.495, '#d3b67c');
      for (let j = -4; j <= 4; j++) {
        const u = j * 0.087,
          len = Math.sqrt(0.46 * 0.46 - u * u);
        pole(-len, 0.506, u, len, 0.506, u, 0.0085, '#ceae78');
        pole(u, 0.507, -len, u, 0.507, len, 0.006, '#9d8457');
      }
      for (let j = 0; j < 17; j++) {
        const a = rand() * tau,
          r = 0.405 * Math.sqrt(rand()),
          px = r * Math.cos(a),
          pz = r * Math.sin(a);
        for (let l = 0; l < 3; l++) {
          const v = a + (l * tau) / 3;
          put(
            'ellipsoid',
            px + 0.026 * Math.cos(v),
            0.532 + 0.009 * (l % 2),
            pz + 0.026 * Math.sin(v),
            0.029,
            0.013,
            0.025,
            j % 3 === 0 ? '#b07133' : j % 3 === 1 ? '#d58c40' : '#c47d39',
          );
        }
      }
    } else if (kit === 1) {
      put('jar', -0.32, -0.006, 0.02, 1, 1.2, 1, '#aabdb6');
      put('body', -0.32, 0.625, 0.02, 0.19, 0.014, 0.19, '#566e68');
      for (const [y, r] of [
        [0.15, 0.276],
        [0.42, 0.308],
        [0.6, 0.25],
        [0.69, 0.23],
      ])
        put('ring', -0.32, y, 0.02, r, 0.39, r, '#536f79');
      for (let j = 0; j < 8; j++) {
        const a = (j * tau) / 8;
        put(
          'ellipsoid',
          -0.32 + 0.3 * Math.cos(a),
          0.32,
          0.02 + 0.3 * Math.sin(a),
          0.023,
          0.039,
          0.023,
          '#6c858a',
        );
      }
      put('box', 0.37, 0.32, -0.02, 0.57, 0.06, 0.28, '#a38a66');
      for (const sx of [0.15, 0.58])
        for (const sz of [-0.12, 0.08]) pole(sx, -0.013, sz, sx, 0.29, sz, 0.033, '#8d795c');
    } else {
      for (let j = 0; j < 3; j++)
        for (let k = 0; k < 3 - j; k++) {
          const px = (k - (2 - j) / 2) * 0.205,
            py = 0.095 + j * 0.158,
            shift = (rand() - 0.5) * 0.15;
          pole(px, py, -0.4 + shift, px + 0.019, py, 0.4 + shift, 0.103, '#83725a');
          pole(
            px + 0.019,
            py,
            0.401 + shift,
            px + 0.019,
            py,
            0.405 + shift,
            0.081,
            j % 2 ? '#c29c72' : '#bfa37a',
          );
        }
      put('box', -0.43, 0.14, 0.04, 0.075, 0.28, 0.83, '#938168');
      put('box', 0.43, 0.14, 0.04, 0.075, 0.28, 0.83, '#938168');
    }
    mask.rect(x, z, clearance, clearance);
    const extent = kit === 'bench' ? [.86,.24] : kit === 0 ? [.52,.52] : kit === 1 ? [.68,.34] : [.48,.51];
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => {
      const p = mapAt(vec(sx * extent[0], 0, sz * extent[1]).applyMatrix4(f));
      return [p.x, p.z];
    });
    occupied.push({ x, z, id: '庭院陈设', corners });
  }
  return occupied;
}

function addResidents(draw) {
  // Traditional carved Lingnan wooden lantern standards (祠前雕花木灯架 + 宫灯)
  for (const [x, z] of lanternPosts) {
    const f = frameAt(x, z);
    draw.part('box', f, vec(0, 0.11, 0), vec(0.34, 0.22, 0.34), '#a8a290');
    draw.part('box', f, vec(0, 0.25, 0), vec(0.24, 0.08, 0.24), '#bdb6a2');
    draw.part('pole', f, vec(0, 1.42, 0), vec(0.068, 2.38, 0.068), '#6b4532');
    // Curved overhanging lantern cross-arm & wooden brace
    draw.part('box', f, vec(0, 2.58, 0.16), vec(0.09, 0.08, 0.56), '#7c4f38');
    draw.rod(f, vec(0, 2.26, 0.04), vec(0, 2.55, 0.32), 0.028, '#6b4532');
    draw.part('hat', f, vec(0, 2.71, 0), vec(0.22, 0.16, 0.22), '#545b5a');
    // Ribbed silk palace lantern hanging from arm
    draw.rod(f, vec(0, 2.56, 0.38), vec(0, 2.38, 0.38), 0.012, '#3d3028');
    draw.part('lantern', f, vec(0, 1.98, 0.38), vec(0.95, 0.95, 0.95), '#df5a34');
    draw.part('ring', f, vec(0, 2.39, 0.38), vec(0.11, 0.04, 0.11), '#d6a444');
    draw.part('ring', f, vec(0, 1.98, 0.38), vec(0.11, 0.04, 0.11), '#d6a444');
    draw.rod(f, vec(0, 1.97, 0.38), vec(0, 1.76, 0.38), 0.014, '#c93828');
  }
}

export function makeBoat(covered) {
  const group = new THREE.Group();
  const material = (c) => {
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.90, side: THREE.DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.jlWindTime = windUniform;
      shader.uniforms.jlRampTex = { value: summerRampTexture() };
      shader.uniforms.jlPeriod = periodUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBtUW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBtUW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vBtUW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          float bu = saHalfShadow(geometryNormal);
          float bc = mix(summerCloudShadow(vBtUW, jlWindTime, 0.72), 1.0, jlPeriod.z);
          vec3 cel = saCelShadeAlbedo(diffuseColor.rgb, bu) * bc;
          reflectedLight.directDiffuse = mix(cel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
          reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
          reflectedLight.directSpecular *= 0.0;
          reflectedLight.indirectSpecular *= 0.0;`,
        );
    };
    m.customProgramCacheKey = () => 'jl-summer-boat-part-' + c;
    return m;
  };
  const side = material('#6f4f3a'),
    planksDark = material('#563c2b'),
    inner = material('#a87f57'),
    trim = material('#caa26b'),
    timber = material('#5f4738'),
    brass = material('#d6aa4a');
  const plank = (geo, mat, pos, q) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    if (q) mesh.quaternion.copy(q);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  const stick = (a, b, r, mat) => {
    const delta = b.clone().sub(a),
      len = delta.length();
    if (len < 0.0005) return null;
    return plank(
      new THREE.CylinderGeometry(r, r, len, 8),
      mat,
      a.clone().add(b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(up, delta.normalize()),
    );
  };
  // High-craft 24-segment curved Lingnan Wupeng Sampan hull with sheer, flared chine & upturned prow/stern
  const hull = [],
    floor = [];
  const sides = (u) => {
    const x = (u * 2 - 1) * 2.48,
      mid = Math.sin(u * Math.PI) ** 0.66,
      beam = 0.63 * mid + 0.052,
      h = 0.25 + 0.30 * (1 - mid);
    return [
      vec(x, h, beam),
      vec(x, 0.02 + 0.16 * (1 - mid), beam * 0.88),
      vec(x, -0.18, beam * 0.62),
      vec(x, -0.23, -beam * 0.62),
      vec(x, 0.02 + 0.16 * (1 - mid), -beam * 0.88),
      vec(x, h, -beam),
    ];
  };
  const emit = (v, a, b, c, d) => {
    for (const p of [a, b, c, a, c, d]) v.push(p.x, p.y, p.z);
  };
  const segs = 24;
  for (let i = 0; i < segs; i++) {
    const A = sides(i / segs),
      B = sides((i + 1) / segs);
    for (let k = 0; k < 5; k++) emit(hull, A[k], B[k], B[k + 1], A[k + 1]);
    emit(floor, A[2], B[2], B[3], A[3]);
    // Thick oak gunwale cap rails + rub strake trim
    stick(A[0], B[0], 0.038, trim);
    stick(A[5], B[5], 0.038, trim);
    stick(A[1], B[1], 0.018, planksDark);
    stick(A[4], B[4], 0.018, planksDark);
    // Interior curved hull structural frame ribs every 3 segments
    if (i > 1 && i < segs - 1 && i % 3 === 0) {
      stick(A[0], A[1], 0.018, timber);
      stick(A[1], A[2], 0.018, timber);
      stick(A[2], A[3], 0.018, timber);
      stick(A[3], A[4], 0.018, timber);
      stick(A[4], A[5], 0.018, timber);
    }
  }
  for (const [v, m] of [
    [hull, side],
    [floor, inner],
  ]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    plank(g, m, vec());
  }
  // Carved upturned bow & stern finials (船首翘头木饰)
  for (const dir of [-1, 1]) {
    plank(new THREE.BoxGeometry(0.16, 0.18, 0.14), trim, vec(dir * 2.46, 0.56, 0));
    plank(new THREE.SphereGeometry(0.055, 8, 6), brass, vec(dir * 2.50, 0.67, 0));
  }
  // Slatted interior bilge duckboards (舱底木格栅)
  for (let s = -2; s <= 2; s++) {
    plank(new THREE.BoxGeometry(2.6, 0.025, 0.085), inner, vec(0, -0.14, s * 0.115));
  }
  // 4 beveled thwart seats (坐板)
  for (const x of [-1.52, -0.68, 0.68, 1.52]) {
    const shape = sides((x + 2.48) / 4.96);
    plank(new THREE.BoxGeometry(0.24, 0.065, shape[0].z * 1.78), inner, vec(x, 0.14, 0));
  }
  // Tapered Lingnan sculling oar (摇橹) resting in bronze oarlock
  stick(vec(-1.62, 0.24, 0.42), vec(0.45, 0.46, 0.62), 0.030, timber);
  plank(new THREE.BoxGeometry(0.62, 0.036, 0.145), trim, vec(0.72, 0.48, 0.635));
  plank(new THREE.TorusGeometry(0.035, 0.010, 6, 10), brass, vec(-0.55, 0.34, 0.54));
  // Coiled hemp mooring rope at prow + woven bamboo fish creel (鱼篓) + ceramic jug
  const ropeMat = material('#cdb27c');
  const basketMat = material('#bc975a');
  const jugMat = material('#7b5742');
  plank(new THREE.TorusGeometry(0.16, 0.034, 8, 18).rotateX(Math.PI / 2), ropeMat, vec(1.86, 0.23, 0));
  plank(new THREE.TorusGeometry(0.10, 0.028, 6, 14).rotateX(Math.PI / 2), ropeMat, vec(1.86, 0.27, 0));
  plank(new THREE.CylinderGeometry(0.15, 0.11, 0.25, 12), basketMat, vec(-1.08, 0.17, 0.18));
  plank(new THREE.TorusGeometry(0.152, 0.018, 6, 14).rotateX(Math.PI / 2), timber, vec(-1.08, 0.29, 0.18));
  plank(new THREE.SphereGeometry(0.11, 10, 8), jugMat, vec(-1.26, 0.14, -0.18));
  plank(new THREE.CylinderGeometry(0.04, 0.055, 0.08, 8), jugMat, vec(-1.26, 0.25, -0.18));
  if (covered) {
    const bamboo = material('#b69b65'),
      canopyA = material('#9d865d'),
      canopyB = material('#b39a6e'),
      darkRib = material('#594330');
    const arch = (x, a, rBoost = 0) => vec(x, 0.25 + (0.94 + rBoost) * Math.sin(a), (0.60 + rBoost * 0.7) * Math.cos(a));
    // 3 overlapping woven Wupeng canopy tiers (三段叠瓦式乌篷)
    const tiers = [
      [-0.96, -0.44, 0.0, canopyA],
      [-0.48, 0.04, 0.022, canopyB],
      [0.0, 0.54, 0.044, canopyA],
    ];
    for (const [x0, x1, lift, matC] of tiers) {
      const cover = [];
      for (let i = 0; i < 14; i++) {
        const a = 0.09 + (i * (Math.PI - 0.18)) / 14,
          b = 0.09 + ((i + 1) * (Math.PI - 0.18)) / 14;
        emit(cover, arch(x0, a, lift), arch(x1, a, lift), arch(x1, b, lift), arch(x0, b, lift));
        stick(arch(x0, a, lift + 0.01), arch(x0, b, lift + 0.01), 0.022, darkRib);
        stick(arch(x1, a, lift + 0.01), arch(x1, b, lift + 0.01), 0.017, bamboo);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cover, 3));
      g.computeVertexNormals();
      plank(g, matC, vec());
    }
    // Curved bamboo prow lantern pole + hexagonal carved fishing lantern + silk tassel
    stick(vec(1.36, 0.14, 0.14), vec(1.96, 1.08, 0.08), 0.020, bamboo);
    stick(vec(1.96, 1.08, 0.08), vec(2.18, 0.98, 0.06), 0.016, bamboo);
    stick(vec(2.18, 0.98, 0.06), vec(2.18, 0.88, 0.06), 0.008, darkRib);
    plank(new THREE.ConeGeometry(0.13, 0.07, 6), darkRib, vec(2.18, 0.89, 0.06));
    plank(new THREE.CylinderGeometry(0.095, 0.085, 0.17, 6), material('#f07d44'), vec(2.18, 0.78, 0.06));
    plank(new THREE.CylinderGeometry(0.10, 0.07, 0.035, 6), brass, vec(2.18, 0.68, 0.06));
    stick(vec(2.18, 0.66, 0.06), vec(2.18, 0.54, 0.06), 0.012, material('#c83628'));
  }
  // Keep each animated hull in a single draw call with Ghibli wood-grain & waterline wetness shader!
  const parts = group.children.map((mesh) => {
    mesh.updateMatrix();
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    geo.applyMatrix4(mesh.matrix);
    geo.deleteAttribute('uv');
    const count = geo.getAttribute('position').count,
      tint = mesh.material.color,
      colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.toArray(colors, 3 * i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  });
  const boatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.90, side: THREE.DoubleSide });
  boatMat.onBeforeCompile = (shader) => {
    shader.uniforms.jlWindTime = windUniform;
    shader.uniforms.jlRampTex = { value: summerRampTexture() };
    shader.uniforms.jlPeriod = periodUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBoatW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBoatW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vBoatW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float btU = saHalfShadow(geometryNormal);
        float btCloud = mix(summerCloudShadow(vBoatW, jlWindTime, 0.72), 1.0, jlPeriod.z);
        vec3 btCel = saCelShadeAlbedo(diffuseColor.rgb, btU) * btCloud;
        reflectedLight.directDiffuse = mix(btCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
        reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
        reflectedLight.directSpecular *= 0.0;
        reflectedLight.indirectSpecular *= 0.0;`,
      );
  };
  boatMat.customProgramCacheKey = () => 'jl-summer-boat-v8';
  const boat = new THREE.Mesh(mergeGeometries(parts), boatMat);
  boat.castShadow = boat.receiveShadow = true;
  return boat;
}

function centralMicroScene(draw, mask) {
  const occupied = [];
  const placePad = (x, z, rx, rz, yaw, build) => {
    if (!mask.free(x, z, 0.35)) return;
    const f = frameAt(x, z).multiply(new THREE.Matrix4().makeRotationY(yaw));
    const put = (key, px, py, pz, sx, sy, sz, color, q = idQuat) =>
      draw.part(key, f, vec(px, py, pz), vec(sx, sy, sz), color, q);
    const rod = (a, b, r, color) => draw.rod(f, vec(...a), vec(...b), r, color);
    build(put, rod);
    mask.rect(x, z, rx, rz);
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sz]) => {
      const p = mapAt(vec(sx * rx, 0, sz * rz).applyMatrix4(f));
      return [p.x, p.z];
    });
    occupied.push({ x, z, id: '中央村落微场景', corners });
  };

  // 1. 古榕下竹匾晒谷与晒陈皮场 (Center lawn north of Ancestral Hall)
  placePad(0.4, -10.1, 2.25, 1.55, 0.08, (put, rod) => {
    // Sun-baked stone-bordered drying pad
    put('box', 0, 0.025, 0, 4.1, 0.05, 2.75, '#c4b89c');
    put('box', 0, 0.045, 0, 3.85, 0.025, 2.52, '#d5c7a4');
    // 5 bamboo drying trays: golden paddy rice & Deqing tangerine peel (陈皮)
    const trays = [
      [-1.18, 0.08, -0.58, 0.52, '#e4ba52', false],
      [0.02, 0.08, -0.62, 0.56, '#cf6b32', false],
      [1.22, 0.08, -0.52, 0.5, '#e8c45e', false],
      [-0.68, 0.56, 0.58, 0.54, '#d97b38', true],
      [0.74, 0.56, 0.56, 0.52, '#e5bc54', true],
    ];
    for (const [tx, ty, tz, r, fillCol, raised] of trays) {
      if (raised) {
        for (const sx of [-0.34, 0.34]) {
          rod([tx + sx, 0.04, tz - 0.24], [tx + sx * 0.7, ty - 0.02, tz], 0.026, '#876444');
          rod([tx + sx, 0.04, tz + 0.24], [tx + sx * 0.7, ty - 0.02, tz], 0.026, '#876444');
        }
        rod([tx - 0.3, ty - 0.04, tz], [tx + 0.3, ty - 0.04, tz], 0.028, '#96714d');
      }
      put('pole', tx, ty, tz, r, 0.04, r, '#c69e5d');
      put('ring', tx, ty + 0.032, tz, r, 0.05, r, '#a47c42');
      put('ellipsoid', tx, ty + 0.038, tz, r * 0.86, 0.042, r * 0.86, fillCol);
    }
    // Plump woven grain sacks beside the drying trays
    put('ellipsoid', -1.66, 0.24, 0.62, 0.24, 0.26, 0.2, '#c8b087');
    put('ellipsoid', -1.52, 0.2, 0.9, 0.22, 0.22, 0.19, '#bfa57c');
    put('jar', 1.65, 0.04, 0.68, 0.58, 0.58, 0.58, '#8d5d3f');
    // Wooden grain rake leaning beside the drying trays
    rod([1.45, 0.05, -0.82], [1.75, 1.12, -0.58], 0.022, '#8b6844');
    put('box', 1.44, 0.09, -0.83, 0.42, 0.06, 0.04, '#9b754e');
  });

  // 2. 石砌老水井与飞檐井亭打水处 (West side of central lawn)
  placePad(-5.6, -10.3, 1.5, 1.5, -0.22, (put, rod) => {
    // Mossy flagstone well apron
    put('pole', 0, 0.03, 0, 1.38, 0.06, 1.38, '#989e92');
    put('pole', 0, 0.055, 0, 1.15, 0.04, 1.15, '#a8ac9f');
    // Bluestone well curb & dark deep water inside
    put('pole', 0, 0.36, 0, 0.66, 0.62, 0.66, '#7e8682');
    put('ring', 0, 0.68, 0, 0.62, 0.09, 0.62, '#929994');
    put('pole', 0, 0.56, 0, 0.52, 0.04, 0.52, '#2d474d');
    // Timber A-frame windlass (辘轳) & Lingnan grey-tile well canopy roof (井亭飞檐)
    for (const s of [-1, 1]) {
      rod([s * 0.58, 0.66, -0.18], [s * 0.54, 1.82, 0], 0.042, '#6d4a31');
      rod([s * 0.58, 0.66, 0.18], [s * 0.54, 1.82, 0], 0.042, '#6d4a31');
    }
    // Pitched grey-tile roof slopes + ridge beam
    const roofTiltL = new THREE.Quaternion().setFromAxisAngle(vec(1, 0, 0), 0.42);
    const roofTiltR = new THREE.Quaternion().setFromAxisAngle(vec(1, 0, 0), -0.42);
    put('box', 0, 1.98, -0.34, 1.56, 0.06, 0.78, '#535c5c', roofTiltL);
    put('box', 0, 1.98, 0.34, 1.56, 0.06, 0.78, '#535c5c', roofTiltR);
    put('box', 0, 2.15, 0, 1.64, 0.09, 0.11, '#687170');
    rod([-0.6, 1.48, 0], [0.68, 1.48, 0], 0.048, '#966e49');
    rod([0.68, 1.48, 0], [0.68, 1.32, 0.12], 0.022, '#694a33');
    rod([0, 1.48, 0], [0, 1.04, 0], 0.012, '#cbb68a');
    put('pole', 0, 0.92, 0, 0.14, 0.24, 0.14, '#a4774a');
    put('ring', 0, 0.98, 0, 0.145, 0.022, 0.145, '#594638');
    // Second wooden bucket resting on the wet stone apron
    put('pole', 0.84, 0.2, 0.42, 0.16, 0.28, 0.16, '#9c6f45');
    put('pole', 0.84, 0.31, 0.42, 0.13, 0.02, 0.13, '#4f7a80');
  });

  // 3. 阿叔下棋石桌鼓凳与青花茶具区 (East side of central lawn)
  placePad(5.6, -8.9, 1.45, 1.45, 0.32, (put, rod) => {
    put('pole', 0, 0.025, 0, 1.35, 0.05, 1.35, '#a8a797');
    // Carved granite table & Xiangqi board
    put('drumStool', 0, 0.05, 0, 1.25, 1.35, 1.25, '#8e948e');
    put('pole', 0, 0.72, 0, 0.70, 0.10, 0.70, '#a8aea6');
    put('box', 0, 0.78, 0, 0.54, 0.018, 0.46, '#d9c497');
    // Red & black chess pieces + blue-and-white porcelain teapot (青花茶壶) with spout & 3 cups
    for (const [cx, cz, col] of [
      [-0.14, -0.09, '#b83c32'],
      [-0.02, -0.12, '#b83c32'],
      [0.11, -0.06, '#b83c32'],
      [-0.1, 0.09, '#2e3338'],
      [0.04, 0.11, '#2e3338'],
      [0.15, 0.06, '#2e3338'],
    ])
      put('pole', cx, 0.798, cz, 0.028, 0.018, 0.028, col);
    put('ellipsoid', 0.44, 0.835, -0.18, 0.088, 0.075, 0.088, '#eef3f5');
    put('ring', 0.44, 0.84, -0.18, 0.088, 0.018, 0.088, '#3b6491');
    rod([0.36, 0.835, -0.18], [0.29, 0.875, -0.18], 0.014, '#eef3f5');
    put('pole', 0.36, 0.80, 0.18, 0.032, 0.045, 0.032, '#e2eaee');
    put('pole', -0.42, 0.80, -0.04, 0.032, 0.045, 0.032, '#e2eaee');
    put('pole', 0.44, 0.80, 0.04, 0.032, 0.045, 0.032, '#e2eaee');
    // 3 sculpted Lingnan granite drum stools (鼓形石凳) around the chess table
    for (let k = 0; k < 3; k++) {
      const a = k * (tau / 3) + 0.45;
      put('drumStool', Math.cos(a) * 0.98, 0.03, Math.sin(a) * 0.98, 1.0, 1.0, 1.0, '#9fa59d');
    }
  });

  // 4. 西侧古榕下茶歇木桌小景 (If clear on west-central grass pocket)
  placePad(-18.2, -1.8, 1.55, 1.35, -0.15, (put, rod) => {
    put('box', 0, 0.025, 0, 2.5, 0.05, 2.0, '#b5ac94');
    put('pole', -0.55, 0.08, -0.35, 0.46, 0.04, 0.46, '#c79f5e');
    put('ellipsoid', -0.55, 0.11, -0.35, 0.38, 0.038, 0.38, '#e3b84f');
    put('pole', 0.48, 0.08, 0.26, 0.44, 0.04, 0.44, '#c79f5e');
    put('ellipsoid', 0.48, 0.11, 0.26, 0.36, 0.038, 0.36, '#cf6b32');
    // Wooden bench beside the drying mats
    put('box', 0.25, 0.42, -0.55, 1.15, 0.07, 0.32, '#99704a');
    rod([-0.18, 0.04, -0.55], [-0.18, 0.4, -0.55], 0.04, '#7d593a');
    rod([0.68, 0.04, -0.55], [0.68, 0.4, -0.55], 0.04, '#7d593a');
  });

  return occupied;
}

export function createDressing(scene, editsDoc = null) {
  const draw = batches(scene);
  addBridges(scene, draw);
  woodland(draw);
  const treeRecords = villagePlanting(draw, editsDoc);
  courtyardMasonry(draw);
  addResidents(draw);
  const updateAir = airLife(scene);
  // Soft painterly Ghibli volumetric chimney cooking smoke wisps (柔和炊烟)
  const smokeGeo = new THREE.SphereGeometry(1, 10, 8);
  const smokeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uOpacity: { value: 0.28 }, uNight: { value: 0 } },
    vertexShader: `
      varying vec3 vN, vV;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uOpacity, uNight;
      varying vec3 vN, vV;
      void main() {
        float edge = pow(max(0.0, dot(normalize(vN), normalize(vV))), 1.75);
        vec3 col = mix(vec3(0.99, 0.96, 0.90), vec3(0.68, 0.76, 0.88), uNight);
        gl_FragColor = vec4(col, edge * uOpacity);
      }`,
  });
  const chimneys = [
    [-43, 2, 7.2],
    [1, -22, 6.8],
    [39, -3, 7.0],
    [-21, 32, 6.4],
    [39, -23, 7.1],
    [-22, -17, 6.9],
    [-18.7, -32, 6.7],
    [30.4, -15, 6.8],
  ];
  const smokePerChimney = 8;
  const smokeCount = chimneys.length * smokePerChimney;
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeCount);
  smokeMesh.frustumCulled = false;
  smokeMesh.name = '村落炊烟';
  scene.add(smokeMesh);
  const smokeDummy = new THREE.Object3D();
  // Blooming pink & ivory Lotus Flowers (粉白荷花) on Beixiu Lake & Half-Moon Fengshui Pond
  const lotusGroup = new THREE.Group();
  lotusGroup.name = '北秀湖与风水塘荷花';
  const makeLotusCel = (hex) => {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.90, side: THREE.DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.jlWindTime = windUniform;
      shader.uniforms.jlRampTex = { value: summerRampTexture() };
      shader.uniforms.jlPeriod = periodUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLotW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLotW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float jlWindTime;\nvarying vec3 vLotW;\n${summerCloudShadowGLSL}\n${summerRampGLSL}`)
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${summerShadowGLSL}`)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          float lU = saHalfShadow(geometryNormal);
          float lCloud = mix(summerCloudShadow(vLotW, jlWindTime, 0.76), 1.0, jlPeriod.z);
          vec3 lCel = saCelShadeAlbedo(diffuseColor.rgb, lU) * lCloud;
          reflectedLight.directDiffuse = mix(lCel, reflectedLight.directDiffuse, jlPeriod.z * 0.72);
          reflectedLight.indirectDiffuse = mix(vec3(0.0), reflectedLight.indirectDiffuse, jlPeriod.z * 0.72);
          reflectedLight.directSpecular *= 0.0;
          reflectedLight.indirectSpecular *= 0.0;`,
        );
    };
    m.customProgramCacheKey = () => 'jl-summer-lotus-' + hex;
    return m;
  };
  const padMat = makeLotusCel('#4c9a74');
  const petalPink = makeLotusCel('#ff9ec0');
  const petalIvory = makeLotusCel('#fff5e8');
  const heartGold = makeLotusCel('#f6cd52');
  // Sculptural curved lotus leaves (rippled 24-gon disc + cupped margin) & lush 2-tier 14-petal lotus blooms!
  const padGeo = new THREE.CircleGeometry(0.42, 24, 0.22, Math.PI * 1.88).rotateX(-Math.PI / 2);
  const padPos = padGeo.attributes.position;
  for (let i = 0; i < padPos.count; i++) {
    const px = padPos.getX(i), pz = padPos.getZ(i);
    const rad = Math.hypot(px, pz) / 0.42;
    const ang = Math.atan2(pz, px);
    padPos.setY(i, 0.015 * Math.pow(rad, 1.8) + 0.008 * Math.sin(ang * 7.0) * rad);
  }
  padGeo.computeVertexNormals();
  const petalGeo = new THREE.SphereGeometry(0.08, 8, 6);
  petalGeo.scale(0.68, 1.85, 0.36);
  petalGeo.translate(0, 0.11, 0);
  const heartGeo = new THREE.CylinderGeometry(0.068, 0.045, 0.075, 12);
  const lotusSpots = [
    [-34, -42], [-30, -45], [-38, -48], [-64, -74], [-68, -71], [-72, -62],
    [-46, -72], [-42, -75], [-24, -64], [-22, -60],
    [1, 41], [4, 44], [9, 43], [13, 40], [-3, 45], [12, 46], [6, 48],
  ];
  lotusSpots.forEach(([lx, lz], idx) => {
    const f = frameAt(lx, lz, waterLevel(lx, lz) + 0.03);
    const cluster = new THREE.Group();
    cluster.matrixAutoUpdate = false;
    cluster.matrix.copy(f);
    for (let k = 0; k < 3; k++) {
      const a = idx * 1.7 + k * 2.1;
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
      pad.scale.setScalar(0.82 + (k % 2) * 0.38);
      pad.rotation.y = a;
      cluster.add(pad);
    }
    const matP = idx % 3 === 0 ? petalIvory : petalPink;
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 8 : 6;
      const tilt = ring === 0 ? 0.78 : 0.42;
      const radOut = ring === 0 ? 0.07 : 0.045;
      for (let k = 0; k < count; k++) {
        const a = (k * tau) / count + ring * 0.38;
        const pet = new THREE.Mesh(petalGeo, matP);
        pet.position.set(Math.cos(a) * radOut, 0.03, Math.sin(a) * radOut);
        pet.rotation.set(Math.sin(a) * tilt, -a, -Math.cos(a) * tilt);
        cluster.add(pet);
      }
    }
    const heart = new THREE.Mesh(heartGeo, heartGold);
    heart.position.y = 0.08;
    cluster.add(heart);
    lotusGroup.add(cluster);
  });
  scene.add(lotusGroup);

  // Signature Summer Afternoon swinging catenary overhead village wires (synced to Muni02 streetlamps) + main avenue wooden utility poles!
  const lampPoles = components
    .filter((c) => c.key === 'Muni02_SolarStreetlamp')
    .map((c) => [c.x, c.z]);
  const wirePairs = [];
  for (let i = 0; i < lampPoles.length; i++) {
    for (let j = i + 1; j < lampPoles.length; j++) {
      const dist = Math.hypot(lampPoles[i][0] - lampPoles[j][0], lampPoles[i][1] - lampPoles[j][1]);
      if (dist > 6 && dist < 52) {
        wirePairs.push([lampPoles[i], lampPoles[j], 4.28, 0.78]);
      }
    }
  }
  const utilityPoles = [
    [-71.8, 84.6, 0.35],
    [-46.2, 78.6, 0.06],
    [-21.5, 76.6, 0.02],
    [4.2, 76.8, 0.0],
    [38.5, 75.2, -0.24],
  ];
  for (const [ux, uz, uyaw] of utilityPoles) {
    const f = frameAt(ux, uz).multiply(new THREE.Matrix4().makeRotationY(uyaw));
    draw.rod(f, vec(0, -0.05, 0), vec(0, 5.15, 0), 0.105, '#6d503a');
    draw.rod(f, vec(-0.62, 4.78, 0), vec(0.62, 4.78, 0), 0.052, '#5a4332');
    for (const ox of [-0.46, 0.46]) {
      draw.part('box', f, vec(ox, 4.90, 0), vec(0.08, 0.14, 0.08), '#dce8f2');
    }
  }
  for (let i = 0; i < utilityPoles.length - 1; i++) {
    const [ax, az, ay] = utilityPoles[i];
    const [bx, bz, by] = utilityPoles[i + 1];
    for (const sgn of [-0.46, 0.46]) {
      wirePairs.push([
        [ax + Math.cos(ay) * sgn, az - Math.sin(ay) * sgn],
        [bx + Math.cos(by) * sgn, bz - Math.sin(by) * sgn],
        4.94,
        0.92,
      ]);
    }
  }
  if (lanternPosts.length >= 4) {
    wirePairs.push([lanternPosts[0], lanternPosts[1], 2.58, 0.34]);
    wirePairs.push([lanternPosts[2], lanternPosts[3], 2.58, 0.34]);
  }
  const wireGeos = [];
  for (const [pa, pb, hPole, sag] of wirePairs) {
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const u = k / 10;
      const wx = pa[0] + (pb[0] - pa[0]) * u;
      const wz = pa[1] + (pb[1] - pa[1]) * u;
      const cat = 4 * u * (1 - u) * sag;
      const ha = groundHeight(pa[0], pa[1]) + hPole;
      const hb = groundHeight(pb[0], pb[1]) + hPole;
      pts.push(pointAt(wx, wz, ha * (1 - u) + hb * u - cat));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    wireGeos.push(new THREE.TubeGeometry(curve, 12, 0.017, 5, false));
  }
  if (wireGeos.length) {
    const mergedWireGeo = mergeGeometries(wireGeos, false);
    const wireMat = new THREE.MeshBasicMaterial({ color: '#3b4856' });
    const wireMesh = new THREE.Mesh(mergedWireGeo, wireMat);
    wireMesh.name = '水乡街灯垂挂电线';
    scene.add(wireMesh);
  }

  // 28 Animated Swimming Koi Fish (红白/金黄/三色锦鲤) beneath Beixiu Lake & Half-Moon Fengshui Pond!
  const koiSpecs = [];
  const koiRng = randomSource(33199);
  for (let i = 0; i < 28; i++) {
    const inPond = i < 11;
    const cx = inPond ? 6 : -52;
    const cz = inPond ? 43 : -56;
    const rx = inPond ? 4.2 + koiRng() * 5.6 : 8.5 + koiRng() * 14.5;
    const rz = inPond ? 2.4 + koiRng() * 3.8 : 6.8 + koiRng() * 10.5;
    koiSpecs.push({
      cx, cz, rx, rz,
      phase: koiRng() * tau,
      speed: (koiRng() > 0.5 ? 1 : -1) * (0.13 + koiRng() * 0.15),
      size: 0.42 + koiRng() * 0.24,
      color: i % 4 === 0 ? '#f46c3c' : i % 4 === 1 ? '#f8c546' : i % 4 === 2 ? '#fff4e6' : '#e85844',
    });
  }
  const koiGeo = new THREE.SphereGeometry(1, 8, 6);
  koiGeo.scale(0.14, 0.10, 0.46);
  const koiMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.05 });
  const koiMesh = new THREE.InstancedMesh(koiGeo, koiMat, koiSpecs.length);
  koiSpecs.forEach((k, i) => koiMesh.setColorAt(i, new THREE.Color(k.color)));
  koiMesh.frustumCulled = false;
  koiMesh.renderOrder = 1;
  koiMesh.name = '水下锦鲤';
  scene.add(koiMesh);
  const koiDummy = new THREE.Object3D();
  const koiUp = new THREE.Vector3(), koiFwd = new THREE.Vector3(), koiRight = new THREE.Vector3(), koiMat4 = new THREE.Matrix4();

  const ovMap = editsDoc?.overrides || {};
  const addedTrees = new Map();
  let lastFootprints = [];

  function syncTreeInstances(rec) {
    const entries = draw.ownerInstances.get(rec.editId);
    if (!entries) return;
    const touched = new Set();
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    if (rec.deleted) {
      for (const e of entries) {
        e.mesh.setMatrixAt(e.index, zeroMat);
        touched.add(e.mesh);
      }
    } else {
      const y = groundHeight(rec.x, rec.z) + (rec.elevOff || 0);
      const newFrame = frameAt(rec.x, rec.z, y)
        .multiply(new THREE.Matrix4().makeRotationY(rec.yaw || 0))
        .multiply(new THREE.Matrix4().makeScale(rec.scale || 1, rec.scale || 1, rec.scale || 1));
      const tmp = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      for (const e of entries) {
        tmp.copy(newFrame).multiply(e.localMat);
        if (e.lodPos) {
          pos.setFromMatrixPosition(tmp).sub(e.lodPos);
          tmp.setPosition(pos);
        }
        e.mesh.setMatrixAt(e.index, tmp);
        touched.add(e.mesh);
      }
    }
    for (const m of touched) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }

  function makeStandaloneTreeGroup(rec) {
    const grp = new THREE.Group();
    grp.name = rec.label || `新增树(${rec.kind})`;
    grp.userData.editId = rec.editId;
    const parts = [];
    const miniDraw = {
      part(key, frame, p, s, color, q = idQuat) {
        parts.push({ key, m: new THREE.Matrix4().compose(p, q, s), color });
      },
      rod(frame, a, b, r, color) {
        const delta = b.clone().sub(a), len = delta.length();
        if (len < 0.0001) return;
        this.part('pole', frame, a.clone().add(b).multiplyScalar(0.5), vec(r, len, r), color, new THREE.Quaternion().setFromUnitVectors(up, delta.divideScalar(len)));
      },
    };
    const h = rec.baseH || (rec.kind === 'banyan' ? 6.0 : rec.kind === 'bamboo' ? 4.4 : rec.kind === 'banana' ? 2.9 : 4.5);
    buildTreePrimitives(miniDraw, new THREE.Matrix4(), rec.kind || 'longan', h, rec.phase ?? 1.2, randomSource(4211));
    const byKey = new Map();
    for (const pt of parts) {
      if (!byKey.has(pt.key)) byKey.set(pt.key, []);
      byKey.get(pt.key).push(pt);
    }
    for (const [k, list] of byKey) {
      const geo = draw.geometries[k];
      const mat = draw.materials.get(k);
      if (!geo || !mat) continue;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      const ids = new Array(list.length).fill(rec.editId);
      list.forEach((pt, i) => {
        im.setMatrixAt(i, pt.m);
        im.setColorAt(i, new THREE.Color(pt.color));
      });
      im.userData.instanceEditIds = ids;
      im.userData.editId = rec.editId;
      im.castShadow = im.receiveShadow = true;
      grp.add(im);
    }
    const y = groundHeight(rec.x, rec.z) + (rec.elevOff || 0);
    const fm = frameAt(rec.x, rec.z, y)
      .multiply(new THREE.Matrix4().makeRotationY(rec.yaw || 0))
      .multiply(new THREE.Matrix4().makeScale(rec.scale || 1, rec.scale || 1, rec.scale || 1));
    grp.matrixAutoUpdate = false;
    grp.matrix.copy(fm);
    grp.visible = !rec.deleted;
    scene.add(grp);
    return grp;
  }

  function makeBoatRecord(spec, eid, isAdded = false) {
    const ov = isAdded ? {} : (ovMap[eid] || {});
    const state = {
      editId: eid,
      label: spec.label || `木船`,
      x: ov.x ?? spec.x,
      z: ov.z ?? spec.z,
      yaw: ov.yaw ?? (spec.yaw || 0),
      scale: ov.scale ?? (spec.scale || 1),
      elevOff: ov.elevOff ?? (spec.elevOff || 0),
      groundLocked: ov.groundLocked !== false && spec.groundLocked !== false,
      deleted: Boolean(ov.deleted || spec.deleted),
      covered: Boolean(spec.covered),
      isAdded,
    };
    const mooring = new THREE.Group();
    mooring.matrixAutoUpdate = false;
    mooring.userData.editId = eid;
    const baseElev = state.groundLocked ? waterLevel(state.x, state.z) + (state.elevOff || 0) : groundHeight(state.x, state.z) + (state.elevOff || 0);
    mooring.matrix
      .copy(frameAt(state.x, state.z, baseElev))
      .multiply(new THREE.Matrix4().makeRotationY(state.yaw))
      .multiply(new THREE.Matrix4().makeScale(state.scale, state.scale, state.scale));
    mooring.visible = !state.deleted;
    const boat = makeBoat(state.covered);
    boat.name = state.label;
    boat.userData.editId = eid;
    mooring.add(boat);
    scene.add(mooring);
    return { boat, mooring, state };
  }

  const afloat = boats.map((b, i) => makeBoatRecord(b, b.editId || `boat:${i}`, false));

  for (const a of editsDoc?.added || []) {
    if (a.category === 'tree') {
      const rec = {
        editId: a.id,
        kind: a.treeKind || a.assetKey || 'longan',
        label: a.label || `新增树木 (${a.treeKind || 'longan'})`,
        baseH: a.baseH || 4.6,
        x: a.x,
        z: a.z,
        yaw: a.yaw || 0,
        scale: a.scale || 1,
        elevOff: a.elevOff || 0,
        groundLocked: a.groundLocked !== false,
        deleted: Boolean(a.deleted),
        isAdded: true,
      };
      addedTrees.set(a.id, { rec, group: makeStandaloneTreeGroup(rec) });
    } else if (a.category === 'boat') {
      afloat.push(makeBoatRecord(a, a.id, true));
    }
  }

  let meadowCtrl = null;
  let koiFeedTimer = 0;
  const koiFeedPos = { x: 5, z: 42 };

  // 1. Waterwheel splash droplets bursting dynamically beneath all 3 surveyed waterwheels
  const wheelAxles = [
    [-76.1, 13.65],
    [-74.2, 12.25],
    [-72.1, 10.75],
  ];
  const sprayCount = 42;
  const sprayGeo = new THREE.IcosahedronGeometry(0.065, 0);
  const sprayMat = new THREE.MeshBasicMaterial({ color: '#eefaff', transparent: true, opacity: 0.78, depthWrite: false });
  const sprayMesh = new THREE.InstancedMesh(sprayGeo, sprayMat, sprayCount);
  sprayMesh.name = '古水车飞沫';
  sprayMesh.frustumCulled = false;
  sprayMesh.renderOrder = 4;
  scene.add(sprayMesh);
  const sprayDummy = new THREE.Object3D();
  function updateWaterwheelSpray(t, night) {
    sprayMat.opacity = 0.74 - night * 0.34;
    for (let i = 0; i < sprayCount; i++) {
      const [wx, wz] = wheelAxles[i % 3];
      const seed = (i * 0.6180339) % 1;
      const u = (t * 0.92 + seed * 3.7) % 1;
      const ang = seed * Math.PI * 2;
      const spread = 0.25 + u * 1.15;
      const px = wx + Math.cos(ang) * spread * 0.75 + u * 0.55;
      const pz = wz + Math.sin(ang) * spread * 0.75 + u * 0.45;
      const py = waterLevel(wx, wz) + 0.08 + Math.sin(u * Math.PI) * (0.85 + (i % 4) * 0.18);
      pointAt(px, pz, py, sprayDummy.position);
      const s = Math.sin(u * Math.PI) * (0.65 + (i % 3) * 0.35);
      sprayDummy.scale.setScalar(Math.max(0.001, s));
      sprayDummy.updateMatrix();
      sprayMesh.setMatrixAt(i, sprayDummy.matrix);
    }
    sprayMesh.instanceMatrix.needsUpdate = true;
  }

  // 2. Morning lake & rice-paddy low mist veil (fades in smoothly during 'morning' period)
  const mistSpots = [
    [-34, -58, 16, 11],
    [-46, -54, 15, 10],
    [5, 44, 11, 8],
    [16, -86, 15, 10],
    [-73, 12, 10, 7],
    [22, -26, 11, 8],
  ];
  const mistGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mistMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      uniform float uAlpha, uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p * 2.0);
        float w = 0.75 + 0.25 * sin(vUv.x * 7.0 + uTime * 0.35) * cos(vUv.y * 6.0 - uTime * 0.28);
        float a = (1.0 - smoothstep(0.18, 1.0, r)) * w * uAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.98, 0.96, 0.92, a);
      }`,
  });
  const mistGroup = new THREE.Group();
  mistGroup.name = '水乡晨岚薄雾';
  scene.add(mistGroup);
  const mistPlanes = mistSpots.map(([mx, mz, rx, rz], idx) => {
    const m = new THREE.Mesh(mistGeo, mistMat);
    const wy = Math.max(groundHeight(mx, mz), waterLevel(mx, mz)) + 0.75 + (idx % 2) * 0.35;
    pointAt(mx, mz, wy, m.position);
    const nUp = directionAt(mx, mz, new THREE.Vector3());
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nUp);
    m.scale.set(rx * 2, 1, rz * 2);
    m.renderOrder = 4;
    mistGroup.add(m);
    return { m, mx, mz, idx };
  });
  function updateMorningMist(t, morning) {
    const alpha = Math.max(0, morning) * 0.32;
    mistGroup.visible = alpha > 0.005;
    if (!mistGroup.visible) return;
    mistMat.uniforms.uAlpha.value = alpha;
    mistMat.uniforms.uTime.value = t;
    for (const p of mistPlanes) {
      const wy = Math.max(groundHeight(p.mx, p.mz), waterLevel(p.mx, p.mz)) + 0.72 + Math.sin(t * 0.4 + p.idx) * 0.14;
      pointAt(p.mx + Math.sin(t * 0.12 + p.idx) * 1.4, p.mz + Math.cos(t * 0.1 + p.idx) * 1.1, wy, p.m.position);
    }
  }

  // Phase 3 (M3 & M4): Walk-in Landmark Interiors + Living Village Micro-Dynamics
  // (Pavilion tea table & palace lantern, Ancestral Hall portico lanterns & incense,
  //  rising tea/steamer/incense vapor, swaying bamboo-hat scarecrows, and fluttering laundry!)
  const microGroup = new THREE.Group();
  microGroup.name = '金林生活微动态与亭阁内景';
  scene.add(microGroup);

  // 1. Beixiu Pavilion (b#3) Interior Tea Table + Hanging Palace Lantern
  const pavG = new THREE.Group();
  pavG.matrixAutoUpdate = false;
  const stoneTeaMat = new THREE.MeshStandardMaterial({ color: '#c4bfb0', roughness: 0.85 });
  const celadonMat = new THREE.MeshStandardMaterial({ color: '#7ba695', roughness: 0.38 });
  const palaceLanternMat = new THREE.MeshStandardMaterial({ color: '#de4836', emissive: '#ff9038', emissiveIntensity: 0.45, roughness: 0.45 });
  const pavTableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.58, 0.09, 16), stoneTeaMat);
  pavTableTop.position.y = 0.68;
  pavTableTop.castShadow = true;
  const pavTableBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.66, 12), stoneTeaMat);
  pavTableBase.position.y = 0.33;
  const pavTeapot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), celadonMat);
  pavTeapot.scale.set(1.0, 0.82, 1.0);
  pavTeapot.position.set(0.06, 0.80, 0.04);
  const pavLantern = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.20, 0.42, 6), palaceLanternMat);
  pavLantern.position.set(0, 3.05 / 0.8, 0);
  const pavLight = new THREE.PointLight('#ffaa52', 0, 9.5, 2);
  pavLight.position.set(0, 2.85 / 0.8, 0);
  pavG.add(pavTableTop, pavTableBase, pavTeapot, pavLantern, pavLight);
  // This narrow gallery seats two along the wall. The other axis would
  // put stools through the railing and directly over the entrance steps.
  for (const side of [-1, 1]) {
    const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.40, 10), stoneTeaMat);
    stool.position.set(side * 1.05, 0.20, 0);
    pavG.add(stool);
  }
  microGroup.add(pavG);

  // 2. Ancestral Hall (b#5) Portico Hanging Lanterns + Incense Burner Glowing Sticks
  const hallPorticoG = new THREE.Group();
  hallPorticoG.matrixAutoUpdate = false;
  hallPorticoG.matrix.copy(frameAt(2.0, 7.6, groundHeight(2.0, 7.6)));
  const hallLanternLights = [];
  for (const lx of [-1.25, 1.25]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.20, 10, 8), palaceLanternMat);
    hl.scale.set(1.0, 1.18, 1.0);
    hl.position.set(lx, 2.85, 0);
    const pt = new THREE.PointLight('#ff9c42', 0, 7.5, 2);
    pt.position.set(lx, 2.65, 0);
    hallLanternLights.push(pt);
    hallPorticoG.add(hl, pt);
  }
  microGroup.add(hallPorticoG);

  // 3. Rice-Field Lingnan Bamboo-Hat Scarecrows (2 swaying in breeze)
  const scarecrowSpecs = [
    [10.8, -76.2, 0.35],
    [-6.2, -85.8, -0.45],
  ];
  const scarecrows = [];
  const bambooMat = new THREE.MeshStandardMaterial({ color: '#cfa05b', roughness: 0.88 });
  const indigoShirtMat = new THREE.MeshStandardMaterial({ color: '#3b5d78', roughness: 0.90 });
  const woodPoleMat = new THREE.MeshStandardMaterial({ color: '#7d5f3e', roughness: 0.92 });
  for (const [sx, sz, syaw] of scarecrowSpecs) {
    const scRoot = new THREE.Group();
    scRoot.matrixAutoUpdate = false;
    scRoot.matrix.copy(frameAt(sx, sz)).multiply(new THREE.Matrix4().makeRotationY(syaw));
    const sway = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.55, 6), woodPoleMat);
    pole.position.y = 0.78;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.05, 6), woodPoleMat);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.y = 1.18;
    const tunic = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 8), indigoShirtMat);
    tunic.position.y = 0.98;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshStandardMaterial({ color: '#e6d4ae', roughness: 0.9 }));
    head.position.y = 1.42;
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.16, 12), bambooMat);
    hat.position.y = 1.56;
    hat.castShadow = true;
    sway.add(pole, arm, tunic, head, hat);
    scRoot.add(sway);
    microGroup.add(scRoot);
    scarecrows.push(sway);
  }

  // 4. Fluttering Laundry Cloths & Bamboo Wind Chimes
  const flutterCloths = [];
  const clothColors = ['#ebe1cb', '#547c5d', '#3b5d78', '#d97e68'];
  const laundrySites = [[-61.33, 30.28, 0.23], [-68.8, 15.6, 0.0]];
  laundrySites.forEach(([lx, lz, lyaw], si) => {
    const lg = new THREE.Group();
    lg.matrixAutoUpdate = false;
    lg.matrix.copy(frameAt(lx, lz, groundHeight(lx, lz) + (si === 1 ? 0.26 : 0))).multiply(new THREE.Matrix4().makeRotationY(lyaw));
    for (let k = 0; k < (si === 0 ? 3 : 2); k++) {
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(si === 0 ? 0.34 : 0.05, si === 0 ? 0.46 : 0.28, 0.018),
        new THREE.MeshStandardMaterial({ color: si === 0 ? clothColors[(k + si) % clothColors.length] : '#cfa05b', roughness: 0.88 }),
      );
      cloth.position.set((k - 1) * (si === 0 ? 0.44 : 0.18), si === 0 ? 1.25 : 2.35, 0);
      lg.add(cloth);
      flutterCloths.push({ mesh: cloth, phase: si * 1.9 + k * 1.1 });
    }
    microGroup.add(lg);
  });

  // 5. Rising Vapor & Incense Smoke Pool (Teapots, Dim-Sum Steamer, Ancestral Incense Burner)
  const teaSteam = { x: 0, z: 0, h: 0, kind: 'steam', rad: 0.08, rise: 1.05 };
  function placePavilionTea(footprints) {
    const pavilion = footprints.find((b) => b.teaSite);
    pavG.visible = Boolean(pavilion);
    teaSteam.rad = pavilion ? 0.08 * pavilion.scale : 0;
    if (!pavilion) return;
    const { x, z, up } = pavilion.teaSite;
    const h = pavilion.deckHeight(x, z);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pavilion.yaw));
    pavG.matrix.compose(pointAt(x, z, h), q, vec().setScalar(0.8 * pavilion.scale));
    pavG.matrixWorldNeedsUpdate = true;
    Object.assign(teaSteam, { x, z, h: h - groundHeight(x, z) + 0.7 * pavilion.scale });
  }
  const vaporSpots = [
    { x: 1.1, z: 12.3, h: 1.22, kind: 'incense', rad: 0.08, rise: 1.85 },    // 公祠香炉青烟
    { x: -1.8, z: 17.6, h: 0.72, kind: 'steam', rad: 0.07, rise: 0.95 },     // 福伯单丛茶气
    { x: 5.2, z: 17.8, h: 0.78, kind: 'steam', rad: 0.07, rise: 0.95 },      // 陈阿婆茶桌
    teaSteam,
    { x: -67.8, z: 18.3, h: 1.12, kind: 'steamer', rad: 0.13, rise: 1.65 },  // 梁大厨竹蒸笼热气
  ];
  const vaporPerSpot = 8;
  const vaporCount = vaporSpots.length * vaporPerSpot;
  const vaporGeo = new THREE.IcosahedronGeometry(1, 1);
  const vaporMat = new THREE.MeshBasicMaterial({ color: '#f4f7f5', transparent: true, opacity: 0.34, depthWrite: false });
  const vaporMesh = new THREE.InstancedMesh(vaporGeo, vaporMat, vaporCount);
  vaporMesh.frustumCulled = false;
  vaporMesh.renderOrder = 5;
  const vaporDummy = new THREE.Object3D();
  const cSteam = new THREE.Color('#ffffff');
  const cIncense = new THREE.Color('#c8dce6');
  for (let i = 0; i < vaporCount; i++) {
    const sp = vaporSpots[Math.floor(i / vaporPerSpot)];
    vaporMesh.setColorAt(i, sp.kind === 'incense' ? cIncense : cSteam);
  }
  if (vaporMesh.instanceColor) vaporMesh.instanceColor.needsUpdate = true;
  microGroup.add(vaporMesh);

  function updateMicroDynamics(t, night) {
    pavLight.intensity = 2.6 * night;
    for (const pt of hallLanternLights) pt.intensity = 2.2 * night;
    palaceLanternMat.emissiveIntensity = 0.35 + 1.45 * night;
    for (let i = 0; i < scarecrows.length; i++) {
      scarecrows[i].rotation.z = Math.sin(t * 1.45 + i * 2.1) * 0.055;
      scarecrows[i].rotation.x = Math.cos(t * 1.1 + i) * 0.03;
    }
    for (const fc of flutterCloths) {
      fc.mesh.rotation.x = 0.08 + Math.sin(t * 2.6 + fc.phase) * 0.14;
      fc.mesh.rotation.z = Math.cos(t * 1.9 + fc.phase) * 0.06;
    }
    for (let i = 0; i < vaporCount; i++) {
      const sp = vaporSpots[Math.floor(i / vaporPerSpot)];
      const f = (t * (sp.kind === 'steamer' ? 0.34 : 0.22) + (i % vaporPerSpot) / vaporPerSpot + Math.floor(i / vaporPerSpot) * 0.19) % 1;
      const swayX = Math.sin(t * 1.6 + i * 0.9) * (0.14 * f) + f * 0.18;
      const swayZ = Math.cos(t * 1.3 + i * 1.1) * (0.10 * f);
      pointAt(sp.x + swayX, sp.z + swayZ, groundHeight(sp.x, sp.z) + sp.h + f * sp.rise, vaporDummy.position);
      const r = sp.rad * (0.45 + 1.15 * f) * Math.sin(f * Math.PI);
      vaporDummy.scale.set(r, r * 1.25, r);
      vaporDummy.updateMatrix();
      vaporMesh.setMatrixAt(i, vaporDummy.matrix);
    }
    vaporMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    yardFootprints: [],
    treeRecords,
    boatRecords: afloat,
    addedTrees,
    attractKoi(x, z) {
      koiFeedPos.x = x;
      koiFeedPos.z = z;
      koiFeedTimer = 10.0;
    },
    populate(footprints) {
      if (this.stats) return this.stats;
      placePavilionTea(footprints);
      lastFootprints = footprints;
      const activeTrees = treeRecords.filter((t) => !t.deleted).map((t) => [t.x, t.z, t.kind, t.baseH * (t.scale || 1)]);
      const mask = plantingMask(footprints, activeTrees);
      this.yardFootprints = [
        ...householdDetails(draw, mask, footprints),
        ...centralMicroScene(draw, mask),
      ];
      draw.flush();
      for (const tr of treeRecords) {
        if (tr.deleted || tr.x !== tr.baseX || tr.z !== tr.baseZ || tr.yaw !== 0 || tr.scale !== 1 || tr.elevOff !== 0) {
          syncTreeInstances(tr);
        }
      }
      clearNpcPlanting(mask, editsDoc);
      meadowCtrl = plantMeadow(scene, mask, editsDoc?.vegetation || []);
      this.stats = {
        get grassTufts() { return meadowCtrl.grassTufts; },
        get wildflowers() { return meadowCtrl.wildflowers; },
        yards: this.yardFootprints.length,
      };
      return this.stats;
    },
    getTreePickTargets(editId) {
      if (addedTrees.has(editId)) return [addedTrees.get(editId).group];
      const entries = draw.ownerInstances.get(editId) || [];
      return [...new Set(entries.map((e) => e.mesh))];
    },
    getActiveTrees() {
      return [
        ...treeRecords.filter((t) => !t.deleted).map((t) => [t.x, t.z, t.kind, t.baseH * (t.scale || 1)]),
        ...[...addedTrees.values()].filter((a) => !a.rec.deleted).map((a) => [a.rec.x, a.rec.z, a.rec.kind, (a.rec.baseH || 4.6) * (a.rec.scale || 1)]),
      ];
    },
    setTreeState(editId, patch) {
      const added = addedTrees.get(editId);
      if (added) {
        Object.assign(added.rec, patch);
        const r = added.rec;
        added.group.visible = !r.deleted;
        const y = groundHeight(r.x, r.z) + (r.elevOff || 0);
        added.group.matrix
          .copy(frameAt(r.x, r.z, y))
          .multiply(new THREE.Matrix4().makeRotationY(r.yaw || 0))
          .multiply(new THREE.Matrix4().makeScale(r.scale || 1, r.scale || 1, r.scale || 1));
        return r;
      }
      const tr = treeRecords.find((t) => t.editId === editId);
      if (!tr) return null;
      Object.assign(tr, patch);
      syncTreeInstances(tr);
      return tr;
    },
    addDynamicTree(entry) {
      const rec = {
        editId: entry.id,
        kind: entry.treeKind || entry.assetKey || 'longan',
        label: entry.label || '新增树木',
        baseH: entry.baseH || 4.6,
        x: entry.x,
        z: entry.z,
        yaw: entry.yaw || 0,
        scale: entry.scale || 1,
        elevOff: entry.elevOff || 0,
        groundLocked: entry.groundLocked !== false,
        deleted: Boolean(entry.deleted),
        isAdded: true,
      };
      const group = makeStandaloneTreeGroup(rec);
      addedTrees.set(rec.editId, { rec, group });
      return { rec, group };
    },
    removeDynamicTree(editId) {
      const added = addedTrees.get(editId);
      if (!added) return;
      added.group.removeFromParent();
      addedTrees.delete(editId);
    },
    setBoatState(editId, patch) {
      const b = afloat.find((it) => it.state.editId === editId);
      if (!b) return null;
      Object.assign(b.state, patch);
      const s = b.state;
      b.mooring.visible = !s.deleted;
      const baseElev = s.groundLocked ? waterLevel(s.x, s.z) + (s.elevOff || 0) : groundHeight(s.x, s.z) + (s.elevOff || 0);
      b.mooring.matrix
        .copy(frameAt(s.x, s.z, baseElev))
        .multiply(new THREE.Matrix4().makeRotationY(s.yaw || 0))
        .multiply(new THREE.Matrix4().makeScale(s.scale || 1, s.scale || 1, s.scale || 1));
      return b;
    },
    addDynamicBoat(entry) {
      const rec = makeBoatRecord(entry, entry.id, true);
      afloat.push(rec);
      return rec;
    },
    removeDynamicBoat(editId) {
      const idx = afloat.findIndex((b) => b.state.editId === editId);
      if (idx >= 0) {
        afloat[idx].mooring.removeFromParent();
        afloat.splice(idx, 1);
      }
    },
    rebuildVegetation(footprints, vegEdits = []) {
      const fps = footprints || lastFootprints;
      placePavilionTea(fps);
      lastFootprints = fps;
      const activeTrees = [
        ...treeRecords.filter((t) => !t.deleted).map((t) => [t.x, t.z, t.kind, t.baseH * (t.scale || 1)]),
        ...[...addedTrees.values()].filter((a) => !a.rec.deleted).map((a) => [a.rec.x, a.rec.z, a.rec.kind, (a.rec.baseH || 4.6) * (a.rec.scale || 1)]),
      ];
      const mask = plantingMask([...fps, ...this.yardFootprints], activeTrees);
      clearNpcPlanting(mask, editsDoc);
      meadowCtrl?.rebuild(mask, vegEdits);
      return this.stats;
    },
    setEditMode(flag) {
      meadowCtrl?.setEditAllVisible(flag);
      for (const lod of draw.lodSectors) {
        lod.autoUpdate = !flag;
        if (flag && lod.levels[0]) {
          lod.levels.forEach((lv, li) => { lv.object.visible = li === 0; });
        }
      }
    },
    applyEditsDoc(doc) {
      editsDoc = doc;
      const ov = doc?.overrides || {};
      for (const tr of treeRecords) {
        const o = ov[tr.editId] || {};
        tr.x = o.x ?? tr.baseX;
        tr.z = o.z ?? tr.baseZ;
        tr.yaw = o.yaw ?? 0;
        tr.scale = o.scale ?? 1;
        tr.elevOff = o.elevOff ?? 0;
        tr.groundLocked = o.groundLocked !== false;
        tr.deleted = Boolean(o.deleted);
        syncTreeInstances(tr);
      }
      const keepIds = new Set((doc?.added || []).map((a) => a.id));
      for (const id of [...addedTrees.keys()]) {
        if (!keepIds.has(id)) this.removeDynamicTree(id);
      }
      for (let i = afloat.length - 1; i >= 0; i--) {
        if (afloat[i].state.isAdded && !keepIds.has(afloat[i].state.editId)) {
          this.removeDynamicBoat(afloat[i].state.editId);
        }
      }
      for (const a of doc?.added || []) {
        if (a.category === 'tree') {
          if (addedTrees.has(a.id)) this.setTreeState(a.id, a);
          else this.addDynamicTree(a);
        } else if (a.category === 'boat') {
          if (afloat.some((b) => b.state.editId === a.id)) this.setBoatState(a.id, a);
          else this.addDynamicBoat(a);
        }
      }
      for (const b of afloat) {
        if (b.state.isAdded) continue;
        const orig = boats[Number(b.state.editId.split(':')[1])];
        if (!orig) continue;
        const o = ov[b.state.editId] || {};
        this.setBoatState(b.state.editId, {
          x: o.x ?? orig.x,
          z: o.z ?? orig.z,
          yaw: o.yaw ?? orig.yaw,
          scale: o.scale ?? 1,
          elevOff: o.elevOff ?? 0,
          groundLocked: o.groundLocked !== false,
          deleted: Boolean(o.deleted),
        });
      }
      this.rebuildVegetation(lastFootprints, doc?.vegetation || []);
    },
    update(t, night = 0, smokeFactor = 0, morning = 0) {
      windUniform.value = t;
      updateAir(t, night);
      updateWaterwheelSpray(t, night);
      updateMorningMist(t, morning);
      const effectiveSmoke = Math.max(0.32, smokeFactor);
      smokeMesh.visible = true;
      smokeMat.uniforms.uOpacity.value = 0.28 * effectiveSmoke;
      smokeMat.uniforms.uNight.value = night;
      if (smokeMesh.visible) {
        for (let i = 0; i < smokeCount; i++) {
          const [cx, cz, ch] = chimneys[Math.floor(i / smokePerChimney)];
          const f = (t * 0.13 + (i % smokePerChimney) / smokePerChimney + Math.floor(i / smokePerChimney) * 0.17) % 1;
          const rise = ch + f * 6.8;
          const driftX = f * 2.9 + Math.sin(t * 0.9 + i) * 0.42 * f;
          const driftZ = -f * 1.3 + Math.cos(t * 0.7 + i) * 0.3 * f;
          pointAt(cx + driftX, cz + driftZ, groundHeight(cx, cz) + rise, smokeDummy.position);
          const rad = (0.24 + 0.74 * f) * Math.sin(f * Math.PI);
          smokeDummy.scale.set(rad * 1.25, rad * 0.85, rad * 1.15);
          smokeDummy.updateMatrix();
          smokeMesh.setMatrixAt(i, smokeDummy.matrix);
        }
        smokeMesh.instanceMatrix.needsUpdate = true;
      }
      // Animate swimming Koi fish gracefully orbiting beneath the water surface (or swarming thrown fish food!)
      if (koiFeedTimer > 0) koiFeedTimer = Math.max(0, koiFeedTimer - 0.016);
      for (let i = 0; i < koiSpecs.length; i++) {
        const k = koiSpecs[i];
        const a = t * k.speed + k.phase;
        let cx = k.cx, cz = k.cz, rx = k.rx, rz = k.rz;
        if (koiFeedTimer > 0 && Math.hypot(koiFeedPos.x - k.cx, koiFeedPos.z - k.cz) < 18) {
          const pull = Math.min(1, koiFeedTimer / 3.0) * 0.82;
          cx = THREE.MathUtils.lerp(k.cx, koiFeedPos.x, pull);
          cz = THREE.MathUtils.lerp(k.cz, koiFeedPos.z, pull);
          rx = THREE.MathUtils.lerp(k.rx, 0.95 + (i % 3) * 0.35, pull);
          rz = THREE.MathUtils.lerp(k.rz, 0.95 + ((i + 1) % 3) * 0.35, pull);
        }
        const x = cx + Math.cos(a) * rx;
        const z = cz + Math.sin(a) * rz;
        const nx = cx + Math.cos(a + k.speed * 0.12) * rx;
        const nz = cz + Math.sin(a + k.speed * 0.12) * rz;
        const wy = waterLevel(x, z) - 0.14;
        pointAt(x, z, wy, koiDummy.position);
        pointAt(nx, nz, wy, koiFwd).sub(koiDummy.position).normalize();
        directionAt(x, z, koiUp);
        koiRight.crossVectors(koiUp, koiFwd).normalize();
        koiFwd.crossVectors(koiRight, koiUp).normalize();
        koiMat4.makeBasis(koiRight, koiUp, koiFwd);
        koiDummy.quaternion.setFromRotationMatrix(koiMat4);
        koiDummy.rotateY(Math.sin(t * 7.5 + k.phase) * 0.14);
        koiDummy.scale.setScalar(k.size);
        koiDummy.updateMatrix();
        koiMesh.setMatrixAt(i, koiDummy.matrix);
      }
      koiMesh.instanceMatrix.needsUpdate = true;
      updateMicroDynamics(t, night);
      afloat.forEach(({ boat, state }, i) => {
        if (state.deleted) return;
        const phase = t * 0.78 + i * 2.4;
        boat.position.y = 0.035 * Math.sin(phase) + 0.012 * Math.sin(phase * 1.87 + 0.1);
        boat.rotation.x = 0.025 * Math.sin(phase + 0.7);
        boat.rotation.z = 0.012 * Math.sin(phase * 0.84);
      });
    },
  };
}
