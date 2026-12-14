// Each bough in the original GLBs carries several independent, hand-placed
// leaf tufts. Their centres, extents and three green pigments are the orchard
// drawing. Replace only the coarse 20-face hulls in these named tree assets.
const treeModels = new Set(['1','2','3','5','6','7','8','12','18','25','29',
  'Flora01_AncientBanyanTree', 'Flora02_FruitingLonganLychee']);
const streams = { p: 3, n: 3, u: 2, c: 3, l: 1, s: 1 };
const tau = Math.PI * 2;
const bladeIndices = [0,1,2, 0,2,3, 1,4,2, 2,4,3];
// Surveyed plant pots in the same architectural batches finish below 1.37 m.
const minTreeY = 700; // metres × 512 in the original vertex stream

function oldBlade(data, at) {
  // The folded accents produced by bake.py use this exact index stencil.
  const start = data.e[at];
  return bladeIndices.every((offset, j) => data.e[at + j] === start + offset);
}

function readTuft(data, at) {
  if (at + 60 > data.e.length) return;
  const points = new Map();
  for (let i = at; i < at + 60; i++) {
    const vertex = data.e[i];
    const j = vertex * 3;
    if (data.s[vertex] !== 4 || data.p[j + 1] < minTreeY) return;
    const id = (data.p[j]+32768)*4294967296 + (data.p[j+1]+32768)*65536 + data.p[j+2]+32768;
    const point = points.get(id);
    if (point) point.count++;
    else points.set(id, { vertex, count: 1 });
    if (points.size > 12) return;
  }
  // Twenty adjacent triangles with precisely five corners at every point
  // distinguishes the authored icosahedron from planters and flat leaves.
  if (points.size !== 12 || [...points.values()].some(p => p.count !== 5)) return;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const color = [0, 0, 0];
  for (const {vertex} of points.values()) {
    for (let k = 0; k < 3; k++) {
      const value = data.p[3*vertex+k];
      low[k] = Math.min(low[k], value);
      high[k] = Math.max(high[k], value);
      color[k] += data.c[3*vertex+k] / 12;
    }
  }
  return {
    center: low.map((v,k) => (v+high[k])/2),
    radius: low.map((v,k) => (high[k]-v)/2),
    color, pigment: data.l[data.e[at]],
  };
}

function growTuft(tuft, extra, triangles, base) {
  const {center, radius, color, pigment} = tuft;
  const phase = ((center[0]*.071+center[1]*.053+center[2]*.031) % tau + tau) % tau;
  function vertex(x, y, z, light, nx=x, ny=y, nz=z) {
    const i = base + extra.s.length;
    extra.p.push(Math.round(center[0]+x*radius[0]), Math.round(center[1]+y*radius[1]),
      Math.round(center[2]+z*radius[2]));
    // Smooth across the wavering margin, with cool reflected light from below.
    const magnitude = Math.hypot(nx/radius[0], ny/radius[1], nz/radius[2]);
    extra.n.push(Math.round(127*nx/radius[0]/magnitude), Math.round(127*ny/radius[1]/magnitude),
      Math.round(127*nz/radius[2]/magnitude));
    const bounce = (1-y)*.5;
    extra.c.push(Math.round(color[0]*light*(.98+.045*y)),
      Math.round(color[1]*light*(1.02+.035*bounce)), Math.round(color[2]*light+.12*color[1]*bounce));
    extra.u.push(0,0);
    extra.l.push(pigment);
    extra.s.push(4);
    return i;
  }
  const rings = [[.70,-.61], [1,-.04], [.70,.61]];
  const sectors = 9;
  const bottom = vertex(.025,-.94,-.02,.77, 0,-1,0);
  let previous = [];
  for (const [r,y] of rings) {
    const ring = [];
    for (let i=0; i<sectors; i++) {
      const a = phase + tau*i/sectors + .1*y;
      const lobe = .54*Math.sin(3*a-phase) + .34*Math.sin(5*a+phase*.8);
      const arm = r * (1+.12*lobe);
      const height = y + .125*lobe*(1-Math.abs(y));
      const x = arm*Math.cos(a)+.09*y, z = arm*Math.sin(a)-.05*y;
      ring.push(vertex(x,height,z,.94+.18*y+.055*lobe));
    }
    for (let i=0; i<sectors; i++) {
      const next = (i+1)%sectors;
      if (previous.length) triangles.push(previous[i],ring[i],previous[next],
        previous[next],ring[i],ring[next]);
      else triangles.push(bottom,ring[i],ring[next]);
    }
    previous = ring;
  }
  const top = vertex(.095,.98,-.07,1.13, 0,1,0);
  for (let i=0; i<sectors; i++) triangles.push(previous[i],top,previous[(i+1)%sectors]);

  // Paired, rounded leaves grow into the mass rather than floating above it.
  // A folded midrib separates the light and shade with opaque geometry.
  for (let k=0; k<2; k++) {
    const a = phase + (Math.PI+.42)*k;
    const dx = Math.cos(a), dz = Math.sin(a);
    for (const side of [-1, 1]) {
      const height = .24*Math.sin(a+phase);
      const leaf = (out, along, up, shade) => vertex(dx*out-dz*along, height+up, dz*out+dx*along,
        shade, dx*.53, .81, dz*.53);
      const root = leaf(.76,0,-.03,.94);
      const tip = leaf(1.14,side*.30,-.15,1.08);
      const flank = leaf(.99,side*.04,.015,1.11);
      const outer = leaf(.94,side*.25,.04,1.17);
      const crease = leaf(1.01,side*.14,.095,1.19);
      if (side === 1) triangles.push(root,outer,crease, root,crease,flank, outer,tip,crease, crease,tip,flank);
      else triangles.push(root,crease,outer, root,flank,crease, outer,crease,tip, crease,flank,tip);
    }
  }
}

export function paintOrchard(data, key) {
  if (!treeModels.has(key)) return data;
  const extra = Object.fromEntries(Object.keys(streams).map(name => [name, []]));
  const triangles = [];
  let count = 0;
  for (let at = 0; at < data.e.length;) {
    const v = data.e[at];
    if (data.s[v] === 4 && data.p[v*3+1] >= minTreeY) {
      if (oldBlade(data, at)) { at += 12; continue; }
      const tuft = readTuft(data, at);
      if (tuft) {
        growTuft(tuft, extra, triangles, data.s.length);
        count++;
        at += 60;
        continue;
      }
    }
    triangles.push(v, data.e[at+1], data.e[at+2]);
    at += 3;
  }
  if (!count) return data;
  // Compact once per model so discarded shade hulls and legacy leaf cards
  // never enter the spherical fitter. GLB-derived binary inputs stay intact.
  const inverse = new Int32Array(data.s.length + extra.s.length).fill(-1);
  const used = [];
  for (let i=0; i<triangles.length; i++) {
    const v = triangles[i];
    if (inverse[v] < 0) { inverse[v] = used.length; used.push(v); }
    triangles[i] = inverse[v];
  }
  const result = { crownTufts: count, e: used.length < 65536 ? new Uint16Array(triangles) : new Uint32Array(triangles) };
  for (const [name, stride] of Object.entries(streams)) {
    const dest = new data[name].constructor(used.length * stride);
    for (let i=0; i<used.length; i++) {
      let v = used[i];
      let source = data[name];
      if (v >= data.s.length) { v -= data.s.length; source = extra[name]; }
      for (let j=0; j<stride; j++) dest[i*stride+j] = source[v*stride+j];
    }
    result[name] = dest;
  }
  return result;
}
