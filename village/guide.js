import * as THREE from 'three';
import { directionAt, groundHeight, pointAt, waterLevel } from './terrain.js';

/**
 * Ghost-of-Tsushima / Ghibli inspired "Guiding Firefly Wind" (引路流萤微风)
 * + Minimal rice-paper target pill at top-center (zero tacky MMO giant pillars!).
 */
export function createGuideSystem(scene, camera) {
  const pillEl = globalThis.document?.getElementById('guide-pill');
  const pillNameEl = globalThis.document?.getElementById('guide-name');
  const pillDistEl = globalThis.document?.getElementById('guide-dist');
  const pillArrowEl = globalThis.document?.getElementById('guide-arrow');

  // 28 golden guiding wind fireflies/leaves emitted along the spherical surface toward target
  const count = 28;
  const positions = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPixels: { value: 720 } },
    vertexShader: `
      attribute float aAlpha;
      uniform float uPixels;
      varying float vA;
      void main() {
        vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(0.28 * uPixels / max(1.0, -mv.z), 2.0, 18.0) * (0.45 + 0.55 * aAlpha);
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float d = dot(gl_PointCoord - 0.5, gl_PointCoord - 0.5);
        float glow = exp(-d * 18.0) * vA;
        if (glow < 0.01) discard;
        gl_FragColor = vec4(mix(vec3(0.98, 0.82, 0.34), vec3(1.4, 1.28, 0.82), exp(-d * 48.0)), glow);
      }`,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  points.visible = false;
  points.name = '引路流萤微风';
  scene.add(points);
  points.onBeforeRender = (r) => {
    mat.uniforms.uPixels.value = r.domElement.height;
  };

  let target = null; // { id, name, x, z }
  let gustAge = 99;
  const gustDuration = 3.8;
  const origin = { x: 0, z: 0 };
  const dir2 = { x: 0, z: 1 };
  const tmpV = new THREE.Vector3();
  const camFwd = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const targetPos = new THREE.Vector3();
  const toTarget = new THREE.Vector3();

  function setTarget(t, summonWind = true, walkState = null) {
    target = t ? { ...t } : null;
    if (!target) {
      if (pillEl) pillEl.hidden = true;
      points.visible = false;
      return;
    }
    if (pillNameEl) pillNameEl.textContent = target.name;
    if (summonWind && walkState?.walk) summon(walkState);
  }

  function summon(walkState) {
    if (!target || !walkState?.walk) return false;
    origin.x = walkState.x;
    origin.z = walkState.z;
    const dx = target.x - origin.x;
    const dz = target.z - origin.z;
    const len = Math.hypot(dx, dz) || 1;
    dir2.x = dx / len;
    dir2.z = dz / len;
    gustAge = 0;
    points.visible = true;
    return true;
  }

  function update(dt, t, walkState) {
    if (!target || !walkState?.walk) {
      if (pillEl) pillEl.hidden = true;
      points.visible = false;
      return;
    }

    const dist = Math.hypot(target.x - walkState.x, target.z - walkState.z);
    if (pillEl) {
      pillEl.hidden = false;
      if (pillDistEl) pillDistEl.textContent = dist < 4 ? '已抵达' : `${Math.round(dist)}m`;
      if (pillArrowEl) {
        // Compute relative screen-plane bearing from camera forward toward target
        pointAt(target.x, target.z, groundHeight(target.x, target.z) + 1.0, targetPos);
        toTarget.subVectors(targetPos, camera.position).normalize();
        camera.getWorldDirection(camFwd);
        camUp.copy(camera.up).normalize();
        camRight.crossVectors(camFwd, camUp).normalize();
        const fwdDot = toTarget.dot(camFwd);
        const rightDot = toTarget.dot(camRight);
        const angle = Math.atan2(rightDot, fwdDot);
        pillArrowEl.style.transform = `rotate(${Math.round((angle * 180) / Math.PI)}deg)`;
      }
    }

    if (gustAge < gustDuration) {
      gustAge += dt;
      const u = gustAge / gustDuration;
      const perpX = -dir2.z,
        perpZ = dir2.x;
      for (let i = 0; i < count; i++) {
        const stagger = i / count;
        const localU = Math.max(0, Math.min(1, (u * 1.45 - stagger * 0.45)));
        if (localU <= 0 || localU >= 1) {
          alphas[i] = 0;
          continue;
        }
        const reach = localU * Math.min(11.5, Math.max(4.5, dist * 0.85));
        const swirl = Math.sin(localU * 9.0 + i * 1.7 + t * 2.2) * (0.35 + localU * 0.55);
        const px = origin.x + dir2.x * reach + perpX * swirl;
        const pz = origin.z + dir2.z * reach + perpZ * swirl;
        const h = Math.max(groundHeight(px, pz), waterLevel(px, pz)) + 0.55 + Math.sin(localU * Math.PI) * 0.85 + (i % 3) * 0.14;
        pointAt(px, pz, h, tmpV);
        positions[i * 3] = tmpV.x;
        positions[i * 3 + 1] = tmpV.y;
        positions[i * 3 + 2] = tmpV.z;
        alphas[i] = Math.sin(localU * Math.PI) * (1 - u * 0.35);
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
      if (gustAge >= gustDuration) points.visible = false;
    }
  }

  return {
    setTarget,
    summon,
    update,
    get target() {
      return target;
    },
  };
}
