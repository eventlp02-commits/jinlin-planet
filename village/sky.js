import * as THREE from 'three';
import { periodUniform } from './wind.js';

const TAU = Math.PI * 2;
function seeded(seed) {
  return () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
}

// An implicit surface joins billows into a single cloud with a broad, quieter underside.
function cloudShape(seed) {
  const rand = seeded(seed),
    lobes = [];
  for (let i = 0; i < 8; i++) {
    const x = -1.3 + i * 0.37 + (rand() - 0.5) * 0.23;
    const middle = 1 - Math.min(1, Math.abs(x) / 1.6);
    lobes.push([
      x,
      -0.08 + middle * 0.22 + rand() * 0.14,
      (rand() - 0.5) * 0.44,
      0.4 + rand() * 0.22,
      0.25 + middle * 0.35 + rand() * 0.16,
      0.37 + middle * 0.24,
    ]);
  }
  lobes.push(
    [0.03, 0.37, 0, 0.57, 0.49, 0.56],
    [-0.61, 0.19, 0.06, 0.44, 0.38, 0.49],
    [0.72, 0.17, 0.13, 0.47, 0.4, 0.49],
  );
  for (let i = 0; i < 4; i++)
    lobes.push([
      (rand() - 0.5) * 2,
      rand() * 0.17,
      (rand() - 0.5) * 0.9,
      0.36 + rand() * 0.2,
      0.25 + rand() * 0.2,
      0.33 + rand() * 0.13,
    ]);
  // Detached-looking tufts share the same implicit skin, with a quiet shadow under the eaves.
  for (let i = 0; i < 9; i++) {
    const x = (rand() - 0.5) * 2.75;
    lobes.push([
      x,
      0.16 + 0.28 * (1 - Math.abs(x) / 1.5) + rand() * 0.16,
      (rand() - 0.5) * 0.68,
      0.21 + rand() * 0.31,
      0.22 + rand() * 0.31,
      0.27 + rand() * 0.26,
    ]);
  }
  // A low cloud street, a rising tower and a wind-sheared bank have different
  // silhouettes even when they are seen from the same azimuth.
  const form = Math.round((seed - 109) / 11);
  const peak = [-0.63, 0.3, -0.87, 0.72, 0.05, -0.18][form];
  const loft = [0.72, 0.24, 0.6, 0.47, 0.82, 0.2][form];
  for (const lobe of lobes) {
    const plume = Math.exp(-1.8 * (lobe[0] - peak) ** 2);
    lobe[1] = 0.67 * lobe[1] + loft * plume * 0.49;
    lobe[4] *= 0.71 + 0.44 * plume;
    lobe[2] += 0.17 * Math.sin(lobe[0] * 2 + form);
  }
  if (form === 0 || form === 2 || form === 4) {
    lobes.push([peak, 0.57, -0.1, 0.5, 0.51, 0.54]);
    lobes.push([peak + 0.32, 0.76, 0.03, 0.33, 0.34, 0.35]);
  }
  function field(x, y, z) {
    let best = 2;
    for (const [cx, cy, cz, rx, ry, rz] of lobes) {
      const q = (Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz) - 1) * 0.43;
      const blend = Math.max(0.074 - Math.abs(q - best), 0) / 0.074;
      best = Math.min(best, q) - blend * blend * 0.0185;
    }
    // Softly sculpted undulating base instead of a rigid flat cupcake cut.
    const baseWave = 0.065 * Math.sin(x * 2.1 + form * 1.1) + 0.04 * Math.cos(z * 2.7 - form);
    const tilt = (form % 2 === 0 ? 0.045 : -0.045) * x;
    return Math.max(best, -0.34 - y + baseWave + tilt);
  }
  const nx = 23,
    ny = 12,
    nz = 13,
    vertices = [],
    dist = [],
    pos = [],
    norm = [],
    color = [];
  for (let k = 0; k <= nz; k++)
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const p = [-2.1 + (4.2 * i) / nx, -0.61 + (1.85 * j) / ny, -1.18 + (2.36 * k) / nz];
        vertices.push(p);
        dist.push(field(...p));
      }
  const cache = new Map(),
    indices = [],
    v = new THREE.Vector3();
  function edge(a, b) {
    const key = Math.min(a, b) * 12000 + Math.max(a, b);
    if (cache.has(key)) return cache.get(key);
    const pa = vertices[a],
      pb = vertices[b],
      t = dist[a] / (dist[a] - dist[b]);
    const p = pa.map((x, k) => x + (pb[k] - x) * t),
      [x, y, z] = p,
      e = 0.018;
    v.set(
      field(x + e, y, z) - field(x - e, y, z),
      field(x, y + e, z) - field(x, y - e, z),
      field(x, y, z + e) - field(x, y, z - e),
    ).normalize();
    pos.push(...p);
    norm.push(v.x, v.y, v.z);
    const bottom = THREE.MathUtils.smoothstep(y, -0.35, 0.55);
    const c = new THREE.Color('#99afc8').lerp(new THREE.Color('#fff8df'), 0.12 + 0.88 * bottom);
    color.push(c.r, c.g, c.b);
    const id = pos.length / 3 - 1;
    cache.set(key, id);
    return id;
  }
  function face(a, b, c) {
    const ax = pos[a * 3],
      ay = pos[a * 3 + 1],
      az = pos[a * 3 + 2],
      bx = pos[b * 3] - ax,
      by = pos[b * 3 + 1] - ay,
      bz = pos[b * 3 + 2] - az,
      cx = pos[c * 3] - ax,
      cy = pos[c * 3 + 1] - ay,
      cz = pos[c * 3 + 2] - az;
    const d =
      (by * cz - bz * cy) * norm[a * 3] +
      (bz * cx - bx * cz) * norm[a * 3 + 1] +
      (bx * cy - by * cx) * norm[a * 3 + 2];
    if (d > 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  }
  function tetra(t) {
    const inside = t.filter((i) => dist[i] < 0),
      outside = t.filter((i) => dist[i] >= 0);
    if (!inside.length || !outside.length) return;
    if (inside.length === 2) {
      const a = edge(inside[0], outside[0]),
        b = edge(inside[0], outside[1]),
        c = edge(inside[1], outside[1]),
        d = edge(inside[1], outside[0]);
      face(a, b, c);
      face(a, c, d);
    } else {
      const [one, many] = inside.length === 1 ? [inside[0], outside] : [outside[0], inside];
      face(...many.map((i) => edge(one, i)));
    }
  }
  const sx = nx + 1,
    sy = sx * (ny + 1);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const n = k * sy + j * sx + i,
          a = [n, n + 1, n + 1 + sx, n + sx, n + sy, n + 1 + sy, n + 1 + sx + sy, n + sx + sy];
        for (const [u, w] of [
          [1, 2],
          [2, 3],
          [3, 7],
          [7, 4],
          [4, 5],
          [5, 1],
        ])
          tetra([a[0], a[u], a[w], a[6]]);
      }
  const geom = new THREE.BufferGeometry();
  geom.setIndex(indices);
  for (const [name, arr] of [
    ['position', pos],
    ['normal', norm],
    ['color', color],
  ])
    geom.setAttribute(name, new THREE.Float32BufferAttribute(arr, 3));
  return geom;
}

// Scene radiance uses linear RGB. Sky gradients are display colours in the final pass.
const periods = {
  morning: {
    sun: '#ffe1b1',
    key: 1.65,
    sky: '#fde5d5',
    top: '#92bfce',
    horizon: '#fee6c7',
    ambient: 0.51,
    fill: '#d8ecf3',
    ground: '#b0af98',
    orbit: [-87, 69, -55],
    cloud: '#fff3dc',
    disc: '#fff2c7',
    glow: '#ffe0b2',
    mist: 0.33,
  },
  day: {
    sun: '#fff4d6',
    key: 2.55,
    sky: '#d8eeff',
    top: '#248fd5',
    horizon: '#caf0fe',
    ambient: 0.44,
    fill: '#90c2e6',
    ground: '#7f9b86',
    // Keep the afternoon sun above the local horizon on the western bank.
    orbit: [48, 110, 48],
    cloud: '#ffe5c4',
    disc: '#fff0c2',
    glow: '#ffe8c2',
    mist: 0.02,
  },
  dusk: {
    sun: '#ffae6e',
    key: 2.1,
    sky: '#e5b69e',
    top: '#998fae',
    horizon: '#ffd39e',
    ambient: 0.31,
    fill: '#dfcde7',
    ground: '#aa8590',
    orbit: [102, 44, -56],
    cloud: '#ffe5cf',
    disc: '#ffbd72',
    glow: '#ffc088',
    mist: 0.19,
  },
  night: {
    sun: '#88b4f8',
    key: 0.36,
    sky: '#22385c',
    top: '#0f1b36',
    horizon: '#334d6e',
    ambient: 0.11,
    fill: '#6082b4',
    ground: '#2b3d58',
    orbit: [93, 79, -72],
    cloud: '#6c7ca0',
    disc: '#e1efff',
    glow: '#a9d6f5',
    mist: 0.14,
  },
};
const keys = Object.keys(periods);
function stars() {
  const random = seeded(8933),
    points = [],
    bright = [];
  for (let i = 0; i < 2900; i++) {
    const z = 2 * random() - 1,
      angle = TAU * random(),
      r = 355 * Math.sqrt(1 - z * z);
    points.push(r * Math.cos(angle), 355 * z, r * Math.sin(angle));
    bright.push(0.32 + 0.68 * Math.pow(random(), 3));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('aLight', new THREE.Float32BufferAttribute(bright, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uNight: { value: 0 }, uTime: { value: 0 }, uPixel: { value: 1 } },
    vertexShader: `attribute float aLight; uniform float uTime,uPixel;varying float energy;void main(){energy=aLight*(.88+.12*sin(uTime*.55+position.x));gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=uPixel*(1.3+aLight*1.8);}`,
    fragmentShader: `uniform float uNight;varying float energy;void main(){float r=length(gl_PointCoord-.5);float a=1.-smoothstep(.1,.50,r);gl_FragColor=vec4(vec3(.9,1.04,1.26)*(.7+energy),uNight*energy*a);}`,
  });
  const mesh = new THREE.Points(geometry, mat);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  return mesh;
}
function ribbonCloudGeometry() {
  const segX = 16,
    segY = 4,
    pos = [],
    uv = [],
    indices = [];
  for (let j = 0; j <= segY; j++) {
    const v = j / segY;
    const ny = (v - 0.5) * 2;
    for (let i = 0; i <= segX; i++) {
      const u = i / segX;
      const nx = (u - 0.5) * 2;
      const taper = Math.pow(Math.max(0, 1 - nx * nx), 0.65);
      const waveY = 0.24 * Math.sin(nx * 2.4) + 0.09 * Math.cos(nx * 5.2);
      const archZ = -0.32 * nx * nx + 0.14 * Math.sin(nx * 3.1);
      pos.push(nx * 3.8, waveY + ny * 0.46 * (0.28 + 0.72 * taper), archZ + ny * 0.08);
      uv.push(u, v);
    }
  }
  const stride = segX + 1;
  for (let j = 0; j < segY; j++)
    for (let i = 0; i < segX; i++) {
      const a = j * stride + i,
        b = a + 1,
        c = a + stride,
        d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  const geom = new THREE.BufferGeometry();
  geom.setIndex(indices);
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.computeVertexNormals();
  return geom;
}
export function createSky(scene) {
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -102,
    right: 102,
    top: 102,
    bottom: -102,
    near: 5,
    far: 380,
  });
  sun.shadow.normalBias = 0.032;
  sun.shadow.bias = -0.00022;
  const ambient = new THREE.AmbientLight('#e9e9df'),
    hemi = new THREE.HemisphereLight(),
    bounce = new THREE.DirectionalLight('#deeff1', 0.45);
  bounce.position.set(-60, 105, 86);
  scene.add(sun, sun.target, ambient, hemi, bounce);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(5.6, 40, 24), new THREE.MeshBasicMaterial());
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(5.35, 40, 24),
    new THREE.ShaderMaterial({
      vertexShader: `varying vec3 n;void main(){n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 n;float crater(vec3 p,float r){return 1.-smoothstep(r*.6,r,length(normalize(n)-normalize(p)));}void main(){float maria=.14*crater(vec3(-.3,.8,.3),.46)+.12*crater(vec3(.1,.85,.5),.26)+.10*crater(vec3(-.66,.65,-.2),.24);float l=.65+.35*max(dot(normalize(n),normalize(vec3(.4,1.,-.2))),0.);gl_FragColor=vec4(vec3(.98,1.10,1.28)*(l-maria*2.25),1.);}`,
    }),
  );
  orb.name = '日轮';
  moon.name = '明月';
  const starField = stars();
  scene.add(orb, moon, starField);
  const rnd = seeded(91866),
    clouds = [],
    ribbons = [],
    prototypes = [],
    perType = 36;
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    emissive: '#919fa6',
    emissiveIntensity: 0.13,
  });
  const cloudHour = { value: new THREE.Vector2() };
  const sunDirUniform = { value: new THREE.Vector3(0.7, 0.6, -0.3) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.cloudHour = cloudHour;
    shader.uniforms.uSunDir = sunDirUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 billow;\nvarying vec3 vCloudWPos;\nvarying vec3 vCloudWNorm;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        billow = position;
        vec4 cwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cwp = instanceMatrix * cwp;
        #endif
        vCloudWPos = (modelMatrix * cwp).xyz;
        vec3 cwn = objectNormal;
        #ifdef USE_INSTANCING
          cwn = mat3(instanceMatrix) * cwn;
        #endif
        vCloudWNorm = normalize(mat3(modelMatrix) * cwn);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 billow;\nvarying vec3 vCloudWPos;\nvarying vec3 vCloudWNorm;\nuniform vec2 cloudHour;\nuniform vec3 uSunDir;')
      .replace('#include <opaque_fragment>', `
      float swell=.038*sin(billow.x*8.+billow.y*4.+sin(billow.z*7.))+.024*sin(billow.z*13.-billow.y*9.);
      float direct=.5;
      #if NUM_DIR_LIGHTS > 0
        direct=dot(normal,directionalLights[0].direction);
      #endif
      // Summer Afternoon 2-band sculptural cumulonimbus: warm creamy apricot-peach tops (#ffe5c4) + airy sky-blue undersides!
      float lightBand = smoothstep(-0.14, 0.14, direct + swell);
      vec3 underside=mix(vec3(.56,.74,.92),vec3(.54,.38,.52),cloudHour.x);
      vec3 lit=mix(vec3(1.12,0.99,0.82),vec3(1.22,0.82,.52),cloudHour.x);
      vec3 pigment=mix(underside,lit,lightBand)*(.96+.08*smoothstep(-.22,.63,billow.y));
      pigment=mix(pigment,mix(vec3(.055,.088,.148),vec3(.28,.34,.48),lightBand),cloudHour.y);
      // Warm peach-cream rim light along sunlit billows
      vec3 vDir=normalize(cameraPosition - vCloudWPos);
      vec3 wNorm=normalize(vCloudWNorm);
      float fresnel=pow(1.0 - abs(dot(wNorm, vDir)), 2.5);
      float forward=pow(max(dot(-vDir, normalize(uSunDir)), 0.0), 3.0);
      float silverMask=fresnel * (0.14 + 0.95 * forward) * smoothstep(-0.22, 0.38, billow.y);
      vec3 dayRim=mix(vec3(1.28, 1.12, 0.92), vec3(1.45, 1.02, 0.62), cloudHour.x);
      vec3 rimCol=mix(dayRim, vec3(0.75, 0.95, 1.25), cloudHour.y);
      pigment += rimCol * silverMask * 0.42;
      outgoingLight=mix(outgoingLight,pigment,.90);
      #include <opaque_fragment>`);
  };
  for (let i = 0; i < 6; i++) {
    const count = i < 4 ? perType : 34;
    const mesh = new THREE.InstancedMesh(cloudShape(109 + i * 11), mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.name = '分层积云';
    scene.add(mesh);
    prototypes.push(mesh);
    for (let k = 0; k < count; k++) {
      const index = i < 4 ? k * 4 + i : 144 + (i - 4) * 34 + k,
        layer = index % 4;
      const hero = rnd() < 0.34 ? 1.52 : rnd() < 0.62 ? 0.85 : 1.12;
      clouds.push({
        mesh,
        layer,
        angle: (Math.floor(index / 3) * 0.381966 + (index % 3) * 0.042 + rnd() * 0.032) * TAU,
        latitude:
          i >= 4
            ? 0.24 + rnd() * 0.52
            : [0.10 + rnd() * 0.48, -0.08 - rnd() * 0.36, -0.52 - rnd() * 0.44, 0.42 + rnd() * 0.44][
                layer
              ],
        radius: i >= 4 ? 186 + rnd() * 58 : [136, 168, 188, 212][layer] + rnd() * 18,
        size: (i >= 4 ? 3.8 + rnd() * 5.4 : 1.3 + rnd() * 3.9 + (layer === 2 ? 0.95 : 0)) * hero,
        breadth: [1.38, 2.05, 0.94, 1.68, 1.35, 2.48][i],
        loft: [1.22, 0.56, 1.48, 0.82, 1.28, 0.64][i],
        yaw: rnd() * TAU,
        drift: 0.0008 + rnd() * 0.0019,
      });
    }
  }
  // High-altitude wind-sheared ribbon / cirrus clouds with translucent silver-lit edges.
  const ribbonCount = 72;
  const ribbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uCloudColor: { value: new THREE.Color('#fffbf2') },
      uHour: cloudHour,
      uSunDir: sunDirUniform,
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 uCloudColor, uSunDir;
      uniform vec2 uHour;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWPos;
      void main() {
        float xFade = smoothstep(0.0, 0.24, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));
        float yFade = smoothstep(0.0, 0.36, vUv.y) * (1.0 - smoothstep(0.64, 1.0, vUv.y));
        float wisp = 0.68 + 0.32 * sin(vUv.x * 16.0 - uTime * 0.14 + sin(vUv.y * 7.0));
        float streak = smoothstep(0.18, 0.92, xFade * yFade * wisp);
        if (streak < 0.02) discard;
        vec3 vDir = normalize(cameraPosition - vWPos);
        float forward = pow(max(dot(-vDir, normalize(uSunDir)), 0.0), 2.8);
        vec3 baseDay = mix(vec3(0.84, 0.92, 0.99), uCloudColor * 1.18, smoothstep(0.2, 0.85, vUv.y));
        vec3 baseDusk = mix(vec3(0.95, 0.62, 0.56), vec3(1.22, 0.92, 0.68), vUv.y);
        vec3 col = mix(baseDay, baseDusk, uHour.x);
        col = mix(col, vec3(0.24, 0.32, 0.48), uHour.y);
        vec3 silver = mix(mix(vec3(1.35, 1.32, 1.24), vec3(1.55, 1.05, 0.65), uHour.x), vec3(0.82, 1.02, 1.36), uHour.y);
        col += silver * (0.12 + 0.78 * forward) * (1.0 - yFade * 0.55);
        float alpha = streak * mix(0.46, 0.26, uHour.y) * (0.82 + 0.35 * forward);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const ribbonMesh = new THREE.InstancedMesh(ribbonCloudGeometry(), ribbonMat, ribbonCount);
  ribbonMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = -1;
  ribbonMesh.name = '丝带流云';
  scene.add(ribbonMesh);
  for (let k = 0; k < ribbonCount; k++) {
    ribbons.push({
      angle: (k * 0.6180339 + rnd() * 0.08) * TAU,
      latitude: (rnd() - 0.5) * 2.1,
      radius: 184 + rnd() * 82,
      length: 3.4 + rnd() * 5.8,
      height: 1.3 + rnd() * 2.1,
      roll: (rnd() - 0.5) * 0.55,
      drift: 0.0014 + rnd() * 0.0022,
    });
  }
  const dummy = new THREE.Object3D(),
    toView = new THREE.Vector3(),
    side = new THREE.Vector3(),
    toward = new THREE.Vector3(),
    cloudUp = new THREE.Vector3(),
    basis = new THREE.Matrix4();
  const frustum = new THREE.Frustum(),
    projection = new THREE.Matrix4(),
    sphere = new THREE.Sphere();
  const state = {
    night: 0,
    dusk: 0,
    morning: 0,
    mist: 0,
    settled: true,
    top: new THREE.Color(),
    horizon: new THREE.Color(),
    glow: new THREE.Color(),
  };
  const skyColor = new THREE.Color(),
    dir = new THREE.Vector3(),
    weights = [0, 1, 0, 0],
    startWeights = [...weights];
  let target = 1,
    elapsed = 2;
  const palette = keys.map((key) => {
    const p = { ...periods[key] };
    for (const n of ['sun', 'sky', 'top', 'horizon', 'fill', 'ground', 'cloud', 'disc', 'glow'])
      p[n] = new THREE.Color(p[n]);
    return p;
  });
  function color(out, field) {
    out.setRGB(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const c = palette[i][field],
        w = weights[i];
      out.r += w * c.r;
      out.g += w * c.g;
      out.b += w * c.b;
    }
  }
  function value(field) {
    return weights.reduce((v, w, i) => v + w * palette[i][field], 0);
  }
  function light() {
    color(sun.color, 'sun');
    color(hemi.color, 'fill');
    color(hemi.groundColor, 'ground');
    color(skyColor, 'sky');
    color(mat.color, 'cloud');
    color(orb.material.color, 'disc');
    orb.material.color.multiplyScalar(1.8);
    color(state.top, 'top');
    color(state.horizon, 'horizon');
    color(state.glow, 'glow');
    state.top.convertLinearToSRGB();
    state.horizon.convertLinearToSRGB();
    state.glow.convertLinearToSRGB();
    state.night = weights[3];
    state.dusk = weights[2];
    state.morning = weights[0];
    periodUniform.value.set(weights[0], weights[2], weights[3]);
    cloudHour.value.set(weights[2]+weights[0]*.24, weights[3]);
    state.mist = value('mist');
    sun.intensity = value('key');
    ambient.intensity = value('ambient');
    hemi.intensity = 1.08 - 0.66 * state.night;
    bounce.intensity = 0.49 - 0.41 * state.night;
    dir.set(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const v = palette[i].orbit;
      dir.x += weights[i] * v[0];
      dir.y += weights[i] * v[1];
      dir.z += weights[i] * v[2];
    }
    dir.normalize();
    sunDirUniform.value.copy(dir);
    ribbonMat.uniforms.uCloudColor.value.copy(mat.color);
    sun.position.copy(dir).multiplyScalar(196);
    orb.position.copy(dir).multiplyScalar(134);
    moon.position.copy(orb.position);
    const q = THREE.MathUtils.smoothstep(state.night, 0.25, 0.75);
    orb.scale.setScalar(1 - q);
    moon.scale.setScalar(q);
    orb.visible = q < 0.998;
    moon.visible = q > 0.002;
    starField.visible = state.night > 0.01;
    starField.material.uniforms.uNight.value = state.night;
    mat.emissiveIntensity = 0.12 - 0.095 * state.night;
  }
  light();
  function setPeriod(key) {
    const index = keys.indexOf(key);
    if (index < 0 || index === target) return;
    target = index;
    startWeights.splice(0, 4, ...weights);
    elapsed = 0;
    state.settled = false;
  }
  function update(t, camera, dt = 0) {
    if (!state.settled) {
      elapsed += dt;
      const blend = THREE.MathUtils.smoothstep(elapsed, 0, 1.65);
      for (let i = 0; i < 4; i++)
        weights[i] = THREE.MathUtils.lerp(startWeights[i], Number(i === target), blend);
      light();
      state.settled = blend >= 1;
    }
    starField.position.copy(camera.position);
    starField.material.uniforms.uTime.value = t;
    starField.material.uniforms.uPixel.value = Math.min(devicePixelRatio, 1.65);
    toView.copy(camera.position).normalize();
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const m of prototypes) m.count = 0;
    for (const c of clouds) {
      const theta = c.angle + t * c.drift,
        h = Math.cos(c.latitude);
      dummy.position
        .set(Math.cos(theta) * h, Math.sin(c.latitude), Math.sin(theta) * h)
        .multiplyScalar(c.radius);
      sphere.center.copy(dummy.position);
      sphere.radius = c.size * 3;
      if (!frustum.intersectsSphere(sphere)) continue;
      const along = dummy.position.dot(toView);
      let size = c.size;
      if (along > 42)
        size *= THREE.MathUtils.smoothstep(
          Math.sqrt(Math.max(0, c.radius * c.radius - along * along)),
          59,
          85,
        );
      size *= THREE.MathUtils.smoothstep(dummy.position.distanceTo(camera.position), 17, 40);
      if (size < 0.09) continue;
      toward.subVectors(camera.position, dummy.position).normalize();
      side.crossVectors(camera.up, toward).normalize();
      cloudUp.crossVectors(toward, side);
      dummy.quaternion.setFromRotationMatrix(basis.makeBasis(side, cloudUp, toward));
      dummy.rotateY(0.84 * Math.sin(c.yaw + theta));
      dummy.rotateZ(0.09 * Math.sin(c.yaw));
      dummy.scale.set(
        size * c.breadth * (1.12 + 0.18 * Math.cos(c.yaw)),
        size * c.loft * (1.05 + 0.35 * Math.sin(c.yaw)),
        size * 0.95,
      );
      dummy.updateMatrix();
      c.mesh.setMatrixAt(c.mesh.count++, dummy.matrix);
    }
    for (const m of prototypes) m.instanceMatrix.needsUpdate = true;
    ribbonMat.uniforms.uTime.value = t;
    ribbonMesh.count = 0;
    for (const r of ribbons) {
      const theta = r.angle + t * r.drift,
        h = Math.cos(r.latitude);
      dummy.position
        .set(Math.cos(theta) * h, Math.sin(r.latitude), Math.sin(theta) * h)
        .multiplyScalar(r.radius);
      sphere.center.copy(dummy.position);
      sphere.radius = r.length * 4.2;
      if (!frustum.intersectsSphere(sphere)) continue;
      const along = dummy.position.dot(toView);
      let scale = 1;
      if (along > 38)
        scale *= THREE.MathUtils.smoothstep(
          Math.sqrt(Math.max(0, r.radius * r.radius - along * along)),
          56,
          84,
        );
      scale *= THREE.MathUtils.smoothstep(dummy.position.distanceTo(camera.position), 22, 48);
      if (scale < 0.08) continue;
      toward.subVectors(camera.position, dummy.position).normalize();
      side.crossVectors(camera.up, toward).normalize();
      cloudUp.crossVectors(toward, side);
      dummy.quaternion.setFromRotationMatrix(basis.makeBasis(side, cloudUp, toward));
      dummy.rotateZ(r.roll + 0.08 * Math.sin(theta * 2));
      dummy.scale.set(r.length * scale, r.height * scale, 1);
      dummy.updateMatrix();
      ribbonMesh.setMatrixAt(ribbonMesh.count++, dummy.matrix);
    }
    ribbonMesh.instanceMatrix.needsUpdate = true;
  }
  const _shFocus = new THREE.Vector3();
  const _shRight = new THREE.Vector3();
  const _shUp = new THREE.Vector3();
  const _shWorldUp = new THREE.Vector3(0, 1, 0);
  let _lastHalf = 102;
  function updateShadowFocus(focusPoint, closeView) {
    const half = closeView ? 38 : 104;
    if (Math.abs(half - _lastHalf) > 0.5) {
      _lastHalf = half;
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
      sun.shadow.camera.updateProjectionMatrix();
    }
    if (closeView && focusPoint) {
      // Snap focus target onto light-space shadow texel grid to eliminate shadow edge swimming while moving
      const texel = (2 * half) / 2048;
      _shRight.crossVectors(_shWorldUp, dir);
      if (_shRight.lengthSq() < 1e-6) _shRight.set(1, 0, 0);
      else _shRight.normalize();
      _shUp.crossVectors(dir, _shRight).normalize();
      const sx = Math.round(focusPoint.dot(_shRight) / texel) * texel;
      const sy = Math.round(focusPoint.dot(_shUp) / texel) * texel;
      const sz = focusPoint.dot(dir);
      _shFocus.copy(_shRight).multiplyScalar(sx).addScaledVector(_shUp, sy).addScaledVector(dir, sz);
    } else {
      _shFocus.set(0, 0, 0);
    }
    sun.target.position.copy(_shFocus);
    sun.target.updateMatrixWorld();
    sun.position.copy(dir).multiplyScalar(196).add(_shFocus);
  }
  return { update, setPeriod, updateShadowFocus, dir, orb, skyColor, state };
}
