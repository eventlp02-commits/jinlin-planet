import * as THREE from 'three';
import { RADIUS } from './terrain.js';

export function facadeLighting() {
  const shade = [],
    shadeColour = [],
    shadeIndex = [];
  const spill = [],
    spillColour = [],
    spillIndex = [],
    lamps = [];
  const push = (vertices, project, x, z, raise) => {
    const p = project(Math.round(x * 512), Math.round(z * 512)),
      r = RADIUS + p.h + raise;
    vertices.push(p.up.x * r, p.up.y * r, p.up.z * r);
  };
  function add(meta, project) {
    for (const ring of meta.feet) {
      if (ring.length < 8 || ring[0] !== ring.at(-2) || ring[1] !== ring.at(-1)) continue;
      let area = 0;
      for (let j = 2; j < ring.length; j += 2)
        area += ring[j - 2] * ring[j + 1] - ring[j] * ring[j - 1];
      if (Math.abs(area) < 0.16 * 512 ** 2) continue;
      for (let j = 2; j < ring.length; j += 2) {
        const ax = ring[j - 2] / 512,
          az = ring[j - 1] / 512;
        const dx = ring[j] / 512 - ax,
          dz = ring[j + 1] / 512 - az;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = (Math.sign(area) * dz) / len,
          nz = (-Math.sign(area) * dx) / len;
        const n = Math.ceil(len / 0.65);
        for (let k = 0; k <= n; k++) {
          const x = ax + (dx * k) / n,
            z = az + (dz * k) / n;
          const idx = shade.length / 3;
          // Ground is tessellated, so a small positive depth bias is also used.
          for (const distance of [-.035, .105, .43]) {
            push(shade, project, x + distance * nx, z + distance * nz, .014);
          }
          shadeColour.push(.48,.50,.46, .82,.83,.79, 1,1,1);
          if (k) for (let band = 0; band < 2; band++) {
            const v = idx + band;
            shadeIndex.push(v-3, v, v+1, v-3, v+1, v-2);
          }
        }
      }
    }
    for (const [kind, x, y, z] of meta.lights) {
      const p = project(Math.round(x * 512), Math.round(z * 512));
      if (kind !== 2 && kind !== 3 && kind !== 10) continue;
      lamps.push({ kind, position: p.up.clone().multiplyScalar(RADIUS + p.h + y) });
      const size = kind === 3 ? 2.65 : kind === 10 ? 2.4 : 0.61;
      const start = spill.length / 3;
      const energy = kind === 3 ? 0.35 : kind === 10 ? 0.26 : 0.085;
      for (let j = 0; j <= 4; j++)
        for (let i = 0; i <= 16; i++) {
          const a = (i * Math.PI) / 8,
            t = j / 4;
          push(spill, project, x + size * t * Math.cos(a), z + size * t * Math.sin(a), 0.029);
          const w = energy * (1 - t * t) ** 3;
          spillColour.push(w, w * (kind === 3 ? 0.54 : kind === 10 ? 0.44 : 0.18), w * 0.082);
          if (j && i) {
            const v = start + j * 17 + i;
            spillIndex.push(v - 18, v - 1, v, v - 18, v, v - 17);
          }
        }
    }
  }
  function mesh(pos, colour, indices, blend, name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    g.setIndex(indices);
    const m = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: blend,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    if (blend === THREE.AdditiveBlending) {
      // The off-screen HDR pass has premultiplied coverage. Light changes RGB
      // only; adding to alpha on an opaque road would create a dark disk.
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneFactor;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
    }
    const item = new THREE.Mesh(g, m);
    item.name = name;
    item.renderOrder = 1;
    return item;
  }
  function finish(parent) {
    const shadeMesh = mesh(shade, shadeColour, shadeIndex, THREE.MultiplyBlending, '墙脚接触阴影');
    const spillMesh = mesh(spill, spillColour, spillIndex, THREE.AdditiveBlending, '灯下暖光');
    parent.add(shadeMesh, spillMesh);
    const update = (night) => {
      spillMesh.visible = night > 0.005;
      spillMesh.material.opacity = night;
    };
    update.dispose = () => {
      shadeMesh.removeFromParent();
      spillMesh.removeFromParent();
      shadeMesh.geometry?.dispose?.();
      shadeMesh.material?.dispose?.();
      spillMesh.geometry?.dispose?.();
      spillMesh.material?.dispose?.();
    };
    return update;
  }
  return { add, finish, lamps };
}
