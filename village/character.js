import * as THREE from 'three';

// Loose clothing, hair and fur share one rigid-skinned colour mesh per character.
import { portrait } from './portrait.js';
import { mergeGeometries } from './vendor/utils/BufferGeometryUtils.js';
const sphere = new THREE.SphereGeometry(1, 16, 12);
const detailSphere = new THREE.SphereGeometry(1, 10, 8);
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
sphere.userData.shared = detailSphere.userData.shared = boxGeo.userData.shared = true;

const white = '#fffdf8';
const skin = '#f8c9a4';
const skinSoft = '#ebb08a';
const hairBase = '#2d333d';
const hairSoft = '#3b4250';
const vestCoral = '#e46046';
const vestTrim = '#c94c34';
const teeCream = '#fbf2dc';
const shortsNavy = '#39526d';
const shortsCuff = '#2c4158';
const bagTan = '#cf9c5c';
const bagStrap = '#936236';
const brass = '#f3c652';
const shoeBrown = '#7e5438';
const shoeDark = '#4e3526';
const shoeToe = '#f8efd9';
const sockWhite = '#fdf9f0';

const pupFur = '#df9b56';
const pupFurWarm = '#b97844';
const pupCream = '#fdf3dc';
const pupEarInner = '#e5998a';
const pupCollar = '#e46046';

export function contactPatch(width, length) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    uniforms: { strength: { value: 0.42 } },
    vertexShader:
      'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      uniform float strength; varying vec2 vUv;
      void main() {
        float r=length((vUv-.5)*2.);
        gl_FragColor=vec4(.075,.070,.050,strength*(1.-smoothstep(.08,1.,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2), mat);
  patch.visible = false;
  return patch;
}

function rings(profile, sides = 24) {
  const positions = [],
    faces = [];
  for (const [y, rx, rz, z = 0, x = 0] of profile) {
    for (let j = 0; j < sides; j++) {
      const a = (2 * Math.PI * j) / sides;
      positions.push(x + rx * Math.sin(a), y, z + rz * Math.cos(a));
    }
  }
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j,
        b = i * sides + ((j + 1) % sides);
      faces.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const top = (profile.length - 1) * sides;
  for (let j = 1; j < sides - 1; j++) faces.push(0, j + 1, j, top, top + j, top + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

function softCurve(points, radii, radialSegs = 12, tubularSegs = 14) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions = [],
    faces = [];
  const p = new THREE.Vector3(),
    v = new THREE.Vector3();
  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, p);
    const ri = u * (radii.length - 1);
    const i0 = Math.floor(ri),
      i1 = Math.min(radii.length - 1, i0 + 1);
    const r = THREE.MathUtils.lerp(radii[i0], radii[i1], ri - i0);
    const N = frames.normals[i],
      B = frames.binormals[i];
    for (let j = 0; j < radialSegs; j++) {
      const a = (2 * Math.PI * j) / radialSegs;
      v.copy(p)
        .addScaledVector(N, r * Math.cos(a))
        .addScaledVector(B, r * Math.sin(a));
      positions.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * radialSegs + j,
        b = i * radialSegs + ((j + 1) % radialSegs);
      faces.push(a, b, a + radialSegs, b, b + radialSegs, a + radialSegs);
    }
  }
  const last = tubularSegs * radialSegs;
  for (let j = 1; j < radialSegs - 1; j++) faces.push(0, j + 1, j, last, last + j, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

function makeCozyMaterial(extra = {}) {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.82,
    metalness: 0.02,
    ...extra,
  });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
       vec3 bounce = reflectedLight.directDiffuse;
       float level = dot(bounce,vec3(.24,.62,.14)) / max(.01,dot(diffuseColor.rgb,vec3(.24,.62,.14)));
       float shade = smoothstep(.19,.42,level);
       reflectedLight.directDiffuse *= mix(vec3(.82,.92,1.07),vec3(1.11,1.05,.93),shade);
       float rim = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0), 2.8);
       reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * vec3(0.30, 0.24, 0.14);
      `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float edgeFacing = clamp(dot(normal,normalize(vViewPosition)),0.,1.);
       float dryInk = 1.-smoothstep(.06,.20+min(.16,fwidth(edgeFacing)),edgeFacing);
       outgoingLight *= mix(vec3(1.),vec3(.87,.85,.83),dryInk);
       #include <opaque_fragment>`,
    );
  };
  mat.customProgramCacheKey = () => 'jl-cozy-char-' + (extra.map ? 'tex' : 'vc');
  return mat;
}

function figure(name) {
  const root = new THREE.Group(),
    bones = [],
    positions = [],
    normals = [],
    colors = [],
    joints = [],
    weights = [],
    faces = [];
  root.name = name;
  const p = new THREE.Vector3(),
    n = new THREE.Vector3(),
    matrix = new THREE.Matrix4(),
    normal = new THREE.Matrix3();
  const transform = new THREE.Object3D(),
    tint = new THREE.Color();

  function bone(parent, bName, x, y, z) {
    const b = new THREE.Bone();
    b.name = bName;
    b.position.set(x, y, z);
    (parent || root).add(b);
    b.userData.index = bones.length;
    bones.push(b);
    return b;
  }

  function shape(b, geometry, color, xyz = [0, 0, 0], scale = [1, 1, 1], rotation = [0, 0, 0]) {
    transform.position.fromArray(xyz);
    transform.scale.fromArray(scale);
    transform.rotation.set(...rotation);
    transform.updateMatrix();
    b.updateWorldMatrix(true, false);
    matrix.multiplyMatrices(b.matrixWorld, transform.matrix);
    normal.getNormalMatrix(matrix);
    tint.set(color);
    const src = geometry.getAttribute('position'),
      srcNormal = geometry.getAttribute('normal');
    const offset = positions.length / 3;
    for (let i = 0; i < src.count; i++) {
      p.fromBufferAttribute(src, i).applyMatrix4(matrix);
      n.fromBufferAttribute(srcNormal, i).applyNormalMatrix(normal);
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      const wash = 0.95 + 0.055 * n.y + 0.02 * n.z;
      colors.push(tint.r * wash, tint.g * wash, tint.b * wash);
      joints.push(b.userData.index, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
    if (geometry.index) for (const i of geometry.index.array) faces.push(offset + i);
    else for (let i = 0; i < src.count; i++) faces.push(offset + i);
  }

  const oval = (b, color, xyz, scale, rotation) =>
    shape(b, Math.max(...scale) < .076 ? detailSphere : sphere, color, xyz, scale, rotation);
  const block = (b, color, xyz, scale, rotation) => shape(b, boxGeo, color, xyz, scale, rotation);
  const profile = (b, color, nodes, sides = 18) => shape(b, rings(nodes, sides), color);
  const curveMesh = (b, color, pts, radii, rSegs = 12, tSegs = 14) =>
    shape(b, softCurve(pts, radii, rSegs, tSegs), color);
  const line = (b, color, points, width, sides = 8) => {
    const curve = new THREE.CatmullRomCurve3(points.map((pt) => new THREE.Vector3(...pt)));
    shape(
      b,
      new THREE.TubeGeometry(curve, Math.max(6, points.length * 3), width, sides, false),
      color,
    );
  };

  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    g.setIndex(faces);
    const mesh = new THREE.SkinnedMesh(g, makeCozyMaterial({ vertexColors: true }));
    root.add(mesh);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.visible = false;
    return root;
  }
  return { root, bone, oval, block, line, profile, curveMesh, shape, finish };
}

export function createBoy() {
  const { bone, oval, block, profile, line, shape, finish } = figure('漫步男孩');
  const hip = bone(null, '骨盆', 0, 0.675, 0);
  const torso = bone(hip, '上身', 0, 0.015, 0);
  const head = bone(torso, '头', 0, 0.495, 0);

  profile(torso, teeCream, [
    [-0.005, 0.132, 0.098],
    [0.05, 0.148, 0.108],
    [0.22, 0.156, 0.112],
    [0.36, 0.156, 0.106],
    [0.422, 0.098, 0.078],
  ]);
  oval(torso, skin, [0, 0.436, 0], [0.062, 0.090, 0.064]);

  // A tailored, open-front vest. The undershirt shows through the actual opening.
  const cuts=[
    [.012,.158,.125,.41],[.043,.169,.131,.35],[.236,.177,.132,.29],
    [.364,.168,.129,.43],[.414,.116,.101,.70],
  ];
  const cloth=[], seam=[], segments=28;
  for (const [y,rx,rz,gap] of cuts) {
    for(let j=0;j<=segments;j++) {
      const a=gap+j/segments*(Math.PI*2-2*gap);
      cloth.push(rx*Math.sin(a),y,-.006+rz*Math.cos(a));
    }
  }
  for(let row=0;row<cuts.length-1;row++) for(let j=0;j<segments;j++) {
    const a=row*(segments+1)+j,b=a+segments+1;
    seam.push(a,a+1,b,a+1,b+1,b);
  }
  const jacket=new THREE.BufferGeometry();
  jacket.setAttribute('position',new THREE.Float32BufferAttribute(cloth,3));
  jacket.setIndex(seam);
  jacket.computeVertexNormals();
  shape(torso,jacket,vestCoral);
  for(const s of [-1,1]) {
    const edge=cuts.map(([y,rx,rz,g])=>[s*rx*Math.sin(g),y,-.006+rz*Math.cos(g)]);
    line(torso,vestTrim,edge,.0045,6);
    // Slanted welt pocket on each side, with a short contrast stitch.
    line(torso,vestTrim,[[s*.084,.129,.111],[s*.105,.143,.102],[s*.131,.161,.082]],.006,6);
    line(torso,'#e79d77',[[s*.087,.125,.110],[s*.106,.138,.102],[s*.128,.154,.085]],.0023,5);
  }

  line(
    torso,
    bagStrap,
    [
      [-0.104, 0.422, 0.02],
      [-0.042, 0.32, 0.118],
      [0.062, 0.18, 0.123],
      [0.168, 0.04, 0.090],
      [0.205, -0.02, -0.02],
      [0.13, 0.08, -0.126],
      [0.01, 0.24, -0.136],
      [-0.095, 0.40, -0.08],
      [-0.104, 0.422, 0.02],
    ],
    0.016,
    8,
  );
  const bagBone = bone(torso, '背包', 0.21, 0.02, -0.01);
  block(bagBone, bagTan, [0.010, -0.052, -0.002], [0.086, 0.168, 0.176], [0.06, 0.10, -0.14]);
  block(bagBone, '#d9a969', [0.042, -0.014, 0.000], [0.028, 0.105, 0.180], [0.06, 0.10, -0.18]);
  oval(bagBone, brass, [0.058, -0.062, 0.045], [0.010, 0.012, 0.010]);
  block(bagBone, white, [-0.008, 0.072, 0.026], [0.012, 0.094, 0.086], [0.14, 0.16, -0.20]);
  oval(bagBone, vestCoral, [0.002, 0.082, 0.026], [0.008, 0.008, 0.008]);

  for (const s of [-1, 1]) {
    oval(head, skin, [s * 0.174, 0.112, -0.005], [0.032, 0.044, 0.024], [0.08, 0, -s * 0.16]);
    oval(head, skinSoft, [s * 0.181, 0.112, 0.008], [0.014, 0.024, 0.010]);
  }
  // A continuous cropped cap: cut higher at the forehead, lower at the nape.
  const scalp = new THREE.SphereGeometry(1,32,14,0,Math.PI*2,0,Math.PI/2);
  const crown = scalp.getAttribute('position');
  const crownUV = scalp.getAttribute('uv');
  for (let i=0;i<crown.count;i++) {
    const az=Math.atan2(crown.getX(i),crown.getZ(i));
    const front=Math.max(0,Math.cos(az));
    const edge=2.05-.32*Math.cos(az)-.49*front**4+.12*Math.sin(3*az+.6);
    const theta=(1-crownUV.getY(i))*edge;
    const sweep=Math.sin(theta);
    crown.setXYZ(i,.19*sweep*Math.sin(az)-.014*(1-sweep), .136+.192*Math.cos(theta),
      -.006+.177*sweep*Math.cos(az));
  }
  scalp.computeVertexNormals();
  const scalpNormals=scalp.getAttribute('normal');
  for(let i=0;i<33;i++) scalpNormals.setXYZ(i,0,1,0);
  shape(head,scalp,hairBase);
  for (const [x,y,z,w,lean,depth] of [
    [-.142,.134,.071,.040,.037,.041],[-.119,.195,.123,.057,.080,.030],
    [-.050,.202,.157,.053,.067,.025],[.035,.224,.154,.043,.040,.024],
    [.110,.200,.113,.047,-.045,.033],[.161,.124,.062,.030,-.008,.037],
  ]) {
    profile(head,hairBase,[
      [y,.002,.002,z,x],[y+.024,.52*w,.65*depth,z+.002,x+lean*.17],
      [y+.059,w,depth,z-.011,x+lean*.58],[y+.100,.62*w,depth,z-.036,x+lean],
    ],12);
  }
  const hairBone = bone(head, '发梢', -0.018, 0.308, -0.028);
  profile(hairBone,hairSoft,[[0,.032,.029,0,0],[.017,.036,.025,.002,.001],
    [.042,.024,.015,.001,.026],[.058,.013,.008,-.002,.049],
    [.062,.001,.001,-.003,.069]],12);
  for (const side of [-1,1]) {
    line(head,'#48505b',[[side*.024,.323,-.029],[side*.100,.295,-.079],
      [side*.145,.242,-.082]],.0033,5);
    line(head,'#39434f',[[side*.058,.302,-.080],[side*.093,.267,-.120],
      [side*.113,.203,-.139]],.0034,5);
  }
  // Indigo kerchief with an egret embroidered on the back yoke.
  profile(torso,'#486d7a',[[.402,.119,.093,-.007],[.414,.123,.095,-.008],
    [.435,.103,.084,-.009]],18);
  profile(torso,'#537c86',[[.316,.002,.002,-.132,-.022],[.342,.023,.007,-.128,-.019],
    [.376,.052,.009,-.116,.001],[.406,.081,.012,-.098,.004]],16);
  line(torso,'#e4d4a7',[[-.108,.323,-.108],[-.085,.333,-.118],[-.060,.323,-.128],
    [-.044,.340,-.131],[-.022,.349,-.131]],.0038,5);

  const arms = [],
    legs = [];
  for (const s of [-1, 1]) {
    const shoulder = bone(torso, '肩' + s, s * 0.168, 0.352, 0);
    const elbow = bone(shoulder, '肘' + s, s * 0.028, -0.184, 0.004);
    const hand = bone(elbow, '手' + s, 0, -0.154, 0.012);

    profile(shoulder, teeCream, [
      [-0.140, 0.066, 0.068, 0.002, s * 0.025],
      [-0.080, 0.070, 0.074, 0, s * 0.016],
      [-0.015, 0.072, 0.076, 0, s * 0.005],
      [0.042, 0.046, 0.054],
    ]);
    profile(shoulder, skin, [
      [-0.192, 0.043, 0.045, 0.002, s * 0.028],
      [-0.130, 0.048, 0.050, 0.001, s * 0.022],
    ]);
    profile(elbow, skin, [
      [-0.146, 0.035, 0.037, 0.009],
      [-0.072, 0.042, 0.044, 0.004],
      [0.018, 0.044, 0.046],
    ]);
    oval(hand, skin, [0, -0.026, 0.004], [0.042, 0.054, 0.032], [0.10, 0, s * 0.08]);
    oval(hand, skin, [-s * 0.030, -0.018, 0.022], [0.018, 0.028, 0.018], [0.25, 0, -s * 0.35]);
    arms.push({ s, shoulder, elbow, hand });

    const thigh = bone(hip, '髋' + s, s * 0.092, -0.012, 0);
    const knee = bone(thigh, '膝' + s, 0, -0.304, 0.001);
    const ankle = bone(knee, '踝' + s, 0, -0.267, -0.005);

    profile(thigh, shortsNavy, [
      [-0.275, 0.092, 0.096, 0.004],
      [-0.20, 0.095, 0.100, 0.002],
      [-0.10, 0.098, 0.104],
      [0.024, 0.096, 0.106],
    ]);
    profile(thigh, shortsCuff, [
      [-0.295, 0.094, 0.098, 0.004],
      [-0.270, 0.094, 0.098, 0.004],
    ]);
    profile(knee, skin, [
      [-0.220, 0.043, 0.048, -0.002],
      [-0.145, 0.056, 0.060, -0.010],
      [-0.055, 0.058, 0.063, -0.004],
      [0.035, 0.062, 0.066],
    ]);
    profile(ankle, sockWhite, [
      [-0.005, 0.046, 0.052],
      [0.065, 0.048, 0.054],
      [0.094, 0.050, 0.056],
    ]);
    profile(ankle, vestCoral, [
      [0.068, 0.050, 0.056],
      [0.078, 0.050, 0.056],
    ]);
    profile(ankle, shoeDark, [
      [-0.092, 0.066, 0.116, 0.036],
      [-0.075, 0.074, 0.126, 0.036],
    ]);
    profile(ankle, shoeToe, [
      [-0.075, 0.073, 0.124, 0.036],
      [-0.054, 0.075, 0.125, 0.036],
    ]);
    profile(ankle, shoeBrown, [
      [-0.054, 0.072, 0.118, 0.032],
      [-0.024, 0.070, 0.102, 0.020],
      [0.016, 0.056, 0.062, -0.004],
    ]);
    oval(ankle, shoeToe, [0, -0.042, 0.110], [0.060, 0.032, 0.046]);
    for (let i = 0; i < 3; i++) {
      line(
        ankle,
        white,
        [
          [-0.032, -0.008 - i * 0.009, 0.048 + i * 0.018],
          [0, -0.004 - i * 0.009, 0.056 + i * 0.018],
          [0.032, -0.008 - i * 0.009, 0.048 + i * 0.018],
        ],
        0.0038,
      );
    }
    legs.push({ s, thigh, knee, ankle });
  }
  profile(hip, shortsNavy, [
    [-0.042, 0.154, 0.108],
    [0.030, 0.148, 0.104],
  ]);

  const root = finish();

  const boyFace = portrait(false);
  const faceGeo = new THREE.SphereGeometry(1, 32, 24);
  const jaw=faceGeo.getAttribute('position');
  for(let i=0;i<jaw.count;i++) {
    const y=jaw.getY(i), low=Math.max(0,-y);
    jaw.setXYZ(i,jaw.getX(i)*(1-.20*low),y*(1-.08*low),jaw.getZ(i)*(1-.09*low));
  }
  faceGeo.computeVertexNormals();
  const faceMesh = new THREE.Mesh(
    faceGeo,
    makeCozyMaterial({ map: boyFace, color: boyFace ? 0xffffff : skin, roughness: 0.86 }),
  );
  faceMesh.position.set(0, 0.132, 0.004);
  faceMesh.scale.set(0.178, 0.176, 0.164);
  faceMesh.castShadow = faceMesh.receiveShadow = true;
  head.add(faceMesh);

  // Hexagonal Lingnan Hand Lantern with red silk tassel
  const lantern = new THREE.Group(),
    hand = arms[0].hand;
  hand.add(lantern);
  lantern.position.set(-0.012, -0.052, 0.016);
  const cage = new THREE.MeshStandardMaterial({ color: '#6b4532', roughness: 0.85 });
  const tasselMat = new THREE.MeshStandardMaterial({ color: vestCoral, roughness: 0.8 });
  const glow = new THREE.MeshStandardMaterial({
    color: '#ffe0a3',
    emissive: '#ff9d3b',
    emissiveIntensity: 1.5,
    roughness: 0.72,
  });
  const glass = new THREE.Mesh(
    rings(
      [
        [-0.26, 0.046, 0.046],
        [-0.24, 0.070, 0.070],
        [-0.16, 0.076, 0.076],
        [-0.112, 0.056, 0.056],
      ],
      6,
    ),
    glow,
  );
  lantern.add(glass);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0045, 6, 18), cage);
  handle.position.y = -0.064;
  lantern.add(handle);
  for (const y of [-0.110, -0.262]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.018, 6), cage);
    cap.position.y = y;
    lantern.add(cap);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.155, 5), cage);
    rib.position.set(Math.sin(a) * 0.074, -0.186, Math.cos(a) * 0.074);
    lantern.add(rib);
  }
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.068, 8), tasselMat);
  tassel.position.y = -0.305;
  lantern.add(tassel);

  const frameParts = lantern.children.filter(piece => piece.material === cage);
  const frameGeometry = mergeGeometries(frameParts.map(piece => {
    piece.updateMatrix();
    return piece.geometry.applyMatrix4(piece.matrix);
  }));
  lantern.remove(...frameParts);
  for (const part of frameParts) part.geometry.dispose();
  lantern.add(new THREE.Mesh(frameGeometry,cage));

  const lamp = new THREE.PointLight('#ffbc76', 0, 5.6, 2);
  lamp.position.y = -0.19;
  lantern.add(lamp);

  let phase = 0,
    stride = 0,
    night = 0,
    idleTime = 0,
    bagSwing = 0;
  return {
    root,
    setNight(value) {
      night = value;
    },
    animate(dt, time, speed, jump) {
      if (boyFace) boyFace.offset.x = time % 4.7 < .15 ? .5 : 0;
      stride = THREE.MathUtils.damp(stride, Math.min(1.45, speed / 2.1), 11, dt);
      phase += dt * (speed > 0.06 ? 4.4 + speed * 1.5 : 0);
      if (speed < 0.06 && jump <= 0) idleTime += dt;
      else idleTime = Math.max(0, idleTime - dt * 4);
      const sway = Math.sin(phase),
        bounce = Math.abs(Math.cos(phase)),
        rise = Math.min(1, jump * 2.3);
      hip.position.y =
        0.675 + 0.022 * stride * bounce + 0.004 * Math.sin(time * 2.6);
      const idle = 1 - Math.min(1, stride);
      hip.rotation.z = .038*idle + 0.028 * sway * stride;
      torso.rotation.y = .11*idle - .09*sway*stride;
      torso.rotation.z = -.080*idle;
      torso.rotation.x = 0.038 * stride;
      // After pausing > 2.2s, gently turn head left & right to take in the village scenery.
      const lookWeight = THREE.MathUtils.smoothstep(idleTime, 2.2, 3.4) * idle;
      const scenicYaw = lookWeight * (0.34 * Math.sin((idleTime - 2.2) * 0.68) + 0.10 * Math.sin((idleTime - 2.2) * 1.45));
      const scenicPitch = lookWeight * (0.055 * Math.sin((idleTime - 2.2) * 0.52));
      head.rotation.y =
        0.08 * Math.sin(time * 0.85) * idle + scenicYaw + 0.045 * sway * stride;
      head.rotation.z = -.043*idle + lookWeight * 0.065 * Math.cos((idleTime - 2.2) * 0.68);
      head.rotation.x = 0.025 * Math.sin(time * 1.7) + scenicPitch - 0.07 * rise;
      // Springy satchel & hair-tuft inertia while running, jumping, or in the breeze.
      bagSwing = THREE.MathUtils.damp(bagSwing, -0.22 * stride - 0.28 * rise + 0.16 * sway * stride, 9, dt);
      bagBone.rotation.x = bagSwing + 0.08 * stride * bounce;
      bagBone.rotation.z = -0.11 * stride * bounce - 0.14 * rise + 0.03 * Math.sin(time * 2.1);
      hairBone.rotation.x = -0.20 * stride - 0.24 * rise + 0.10 * Math.sin(time * 3.1 + phase);
      hairBone.rotation.z = 0.11 * sway * stride + 0.07 * Math.sin(time * 2.3);
      for (const { s, thigh, knee, ankle } of legs) {
        const step = s * sway;
        thigh.rotation.x = (s<0 ? -.20 : .07)*idle -0.58 * step * stride - rise * (s < 0 ? 0.52 : 0.17);
        thigh.rotation.z = s*.038*idle;
        knee.rotation.x = (s<0 ? .23 : .053)*idle + 0.74 * Math.max(0, -step) * stride + rise * (s < 0 ? 0.85 : 0.43);
        ankle.rotation.x = -.50*knee.rotation.x-(s<0 ? -.075 : .10)*idle;
      }
      for (const { s, shoulder, elbow, hand } of arms) {
        shoulder.rotation.x =
          s * sway * 0.46 * stride * (s < 0 ? 1 - 0.52 * night : 1) - 0.24 * rise + (s<0 ? .10 : -.36)*idle;
        shoulder.rotation.y = s<0 ? -.07*idle : -.70*idle;
        shoulder.rotation.z = s * (0.115 + 0.13 * rise + 0.018 * Math.sin(time * 2.1));
        elbow.rotation.x = -.25-.19*stride-(s<0 ? .24*night : 1.53*idle);
        elbow.rotation.z = s>0 ? -.55*idle : -.034*idle;
        hand.rotation.z = s>0 ? -.33*idle : .13*idle;
        hand.rotation.y = s>0 ? -.50*idle : .17*idle;
      }
      lantern.visible = night > 0.045;
      lantern.rotation.x =
        -arms[0].shoulder.rotation.x - arms[0].elbow.rotation.x + 0.13 * sway * stride;
      const flicker = 1.0 + 0.09 * Math.sin(time * 7.3) + 0.05 * Math.sin(time * 13.7);
      lamp.intensity = 2.7 * night * flicker;
      glow.emissiveIntensity = (1.5 + 1.15 * night) * flicker;
    },
  };
}

export function createDog() {
  const { bone, oval, profile, line, curveMesh, finish } = figure('小黄狗 · 珊瑚红项圈与铜铃');
  const body = bone(null, '背', 0, 0.305, 0);
  const neck = bone(body, '颈', 0, 0.088, 0.172);
  const earL = bone(neck, '左耳', -0.102, 0.195, 0.042);
  const earR = bone(neck, '右耳', 0.102, 0.195, 0.042);
  const bellBone = bone(neck, '铜铃', 0, -0.012, 0.145);
  const tail = bone(body, '尾', 0, 0.076, -0.230);

  oval(body, pupFur, [0, 0.020, -0.015], [0.144, 0.148, 0.268], [-0.04, 0, 0]);
  oval(body, pupFurWarm, [0, 0.026, -0.168], [0.130, 0.134, 0.128]);
  oval(body, pupCream, [0, -0.042, 0.068], [0.114, 0.112, 0.198]);
  oval(neck, pupCream, [0, -0.020, 0.046], [0.128, 0.138, 0.118], [-0.20, 0, 0]);

  oval(body,'#c88a4e',[.004,.111,-.067],[.109,.066,.175],[-.10,0,-.05]);
  for(const side of [-1,1]) {
    profile(neck,pupCream,[[.017,.002,.002,.070,side*.135],[.044,.020,.024,.075,side*.125],
      [.080,.038,.045,.063,side*.109],[.107,.037,.042,.061,side*.103]],12);
  }

  profile(neck, pupCollar, [
    [-0.008, 0.134, 0.124, 0.018],
    [0.022, 0.138, 0.126, 0.024],
    [0.046, 0.130, 0.120, 0.028],
  ]);
  oval(bellBone, brass, [0, 0, 0], [0.012, 0.018, 0.012]);
  oval(bellBone, brass, [0, -0.036, 0.004], [0.033, 0.033, 0.033]);

  line(bellBone,'#925b37',[[-.021,-.044,.026],[0,-.048,.036],[.019,-.043,.027]],.0028,5);
  oval(bellBone,'#ffdb7a',[-.009,-.025,.030],[.005,.008,.002]);

  oval(neck, pupCream, [0, 0.088, 0.184], [0.082, 0.056, 0.074], [0.06, 0, 0]);
  oval(neck, '#241a16', [0, 0.112, 0.250], [0.028, 0.020, 0.018]);
  line(
    neck,
    '#5c4234',
    [
      [-0.042, 0.076, 0.232],
      [-0.020, 0.065, 0.246],
      [0, 0.072, 0.252],
      [0.020, 0.065, 0.246],
      [0.042, 0.076, 0.232],
    ],
    0.0042,
  );

  for (const [s, earBone] of [
    [-1, earL],
    [1, earR],
  ]) {
    // A prick ear and a cocked ear have distinct shells and tapering rims.
    const h=s<0 ? .114 : .087;
    const bend=s<0 ? .028 : .065;
    profile(earBone,pupFurWarm,[[-.021,.054,.042,.001],[.016,.060,.044,.002,s*.009],
      [h*.63,.038,.028,.004,s*bend*.6],[h,.003,.003,.015,s*bend]],14);
    profile(earBone,pupEarInner,[[.008,.023,.007,.041,s*.012],[.026,.037,.008,.035,s*.016],
      [h*.60,.022,.006,.029,s*bend*.64],[h*.85,.001,.002,.022,s*bend*.89]],12);
  }

  curveMesh(
    tail,
    pupFur,
    [
      [0, 0, 0],
      [0.006, 0.068, -0.070],
      [0.012, 0.160, -0.086],
      [0.016, 0.220, -0.022],
      [0.014, 0.198, 0.048],
      [0.010, 0.158, 0.066],
    ],
    [0.044, 0.056, 0.064, 0.058, 0.044, 0.016],
    12,
    14,
  );
  oval(tail, pupCream, [0.012, 0.168, 0.056], [0.038, 0.038, 0.038]);

  const legs = [];
  for (const s of [-1, 1]) {
    for (const front of [-1, 1]) {
      const leg = bone(body, '腿' + s + '_' + front, s * 0.086, -0.022, front * 0.152);
      const knee = bone(leg, '爪' + s + '_' + front, 0, -0.148, front < 0 ? 0.014 : 0.001);
      oval(leg, pupFur, [0, -0.055, 0], [0.058, 0.106, 0.064], [front < 0 ? -0.18 : 0, 0, 0]);
      profile(knee, pupFur, [
        [-0.084, 0.034, 0.038, 0.004],
        [-0.025, 0.040, 0.044],
        [0.024, 0.044, 0.048],
      ]);
      oval(knee, pupCream, [0, -0.104, 0.018], [0.044, 0.028, 0.054]);
      if (s < 0 && front > 0) profile(knee,pupCream,[[-.10,.040,.045,.009],[-.061,.036,.041,.004],[-.050,.036,.041,.003]],14);
      legs.push({ s, front, leg, knee });
    }
  }

  const root = finish();

  const dogFace = portrait(true);
  const pupHeadMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    makeCozyMaterial({ map: dogFace, color: dogFace ? 0xffffff : pupFur, roughness: 0.91 }),
  );
  pupHeadMesh.position.set(0, 0.128, 0.058);
  pupHeadMesh.scale.set(0.164, 0.146, 0.154);
  pupHeadMesh.castShadow = pupHeadMesh.receiveShadow = true;
  neck.add(pupHeadMesh);

  let phase = 0,
    gait = 0,
    hopTime = 99,
    spinTime = 99,
    nextShake = 4.5,
    shakeTime = 99;
  return {
    root,
    hop() {
      if (hopTime > 0.55) hopTime = 0;
    },
    celebrate() {
      hopTime = 0;
      spinTime = 0;
    },
    animate(dt, time, speed) {
      if (dogFace) dogFace.offset.x = (time + .7) % 5.8 < .14 ? .5 : 0;
      gait = THREE.MathUtils.damp(gait, Math.min(1.3, speed / 2.4), 9, dt);
      phase += dt * (speed > 0.04 ? 6.4 + speed * 1.7 : 0);
      hopTime += dt;
      spinTime += dt;
      shakeTime += dt;
      const rest = 1 - Math.min(1, gait);
      if (rest > 0.7 && time > nextShake) {
        shakeTime = 0;
        nextShake = time + 5.5 + (time * 1.73 % 4.5);
      }
      const hopU = hopTime < 0.42 ? Math.sin((hopTime / 0.42) * Math.PI) : 0;
      const spinU = spinTime < 0.75 ? spinTime / 0.75 : 0;
      const shakeU = shakeTime < 0.44 ? Math.sin((shakeTime / 0.44) * Math.PI) : 0;
      const shakeWave = shakeU * Math.sin(shakeTime * 38);
      const bounce = Math.abs(Math.cos(phase));
      body.position.y = 0.305 + 0.024 * gait * bounce + 0.14 * hopU + 0.004 * Math.sin(time * 3.1);
      body.rotation.y = spinU > 0 ? spinU * Math.PI * 2 : 0;
      body.rotation.x = -0.18 * hopU;
      neck.rotation.x =
        0.055 * Math.sin(phase) * gait +
        0.10 * rest * (0.5 + 0.5 * Math.sin(time * 1.6)) +
        0.16 * hopU;
      neck.rotation.y = (.11+.17*Math.sin(time*1.05))*rest + 0.12 * shakeWave;
      neck.rotation.z = (.16+.12*Math.sin(time*.87))*rest + 0.28 * shakeWave;
      const earBounce = 0.16 * gait * bounce + 0.22 * hopU + 0.04 * Math.sin(time * 2.4);
      earL.rotation.z = earBounce + 0.42 * shakeWave;
      earR.rotation.z = -earBounce + 0.42 * shakeWave + .24 * Math.max(0,Math.sin(time*1.13))**12 * rest;
      bellBone.rotation.z = 0.22 * Math.sin(phase) * gait + 0.35 * shakeWave + 0.06 * Math.sin(time * 3.2);
      bellBone.rotation.x = 0.18 * gait * bounce + 0.25 * hopU;
      const wagSpeed = spinU > 0 || hopU > 0 ? 16.5 : gait > 0.3 ? 10.5 : 6.4;
      tail.rotation.z = (spinU > 0 ? 0.62 : 0.46) * Math.sin(time * wagSpeed);
      tail.rotation.x = 0.11 * Math.cos(time * 4.5) + 0.18 * hopU;
      for (const { s, front, leg, knee } of legs) {
        const step = s * front * Math.sin(phase);
        leg.rotation.x = -step * 0.60 * gait + (front > 0 ? -0.45 : 0.35) * hopU;
        knee.rotation.x = Math.max(0, -step) * 0.56 * gait + 0.45 * hopU;
      }
    },
  };
}
