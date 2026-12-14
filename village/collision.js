// Closed source mesh sections support holes. Open source surfaces are thin obstacles.
const CELL = 5;
const cellKey = (x, z) => (x + 256) * 1024 + z + 256;
const segmentDistanceSquared = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax,
    dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return (ax + t * dx - x) ** 2 + (az + t * dz - z) ** 2;
};
export function createCollisionIndex() {
  const cells = new Map();
  const cutouts = [];
  let sectionCount = 0;
  function addWalkInCutout(cx, cz, rx, rz, yaw = 0, pillars = []) {
    cutouts.push({ cx, cz, rx, rz, yaw, pillars });
  }
  function inWalkInCutout(x, z, radius) {
    for (const c of cutouts) {
      const dx = x - c.cx;
      const dz = z - c.cz;
      const cos = Math.cos(-c.yaw);
      const sin = Math.sin(-c.yaw);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= c.rx && Math.abs(lz) <= c.rz) {
        for (const [px, pz, pr] of c.pillars) {
          if ((lx - px) ** 2 + (lz - pz) ** 2 <= (pr + radius) ** 2) return false;
        }
        return true;
      }
    }
    return false;
  }
  function addSection(rings) {
    if (!rings.length) return;
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (const ring of rings)
      for (let j = 0; j < ring.length; j += 2) {
        left = Math.min(left, ring[j]);
        right = Math.max(right, ring[j]);
        top = Math.min(top, ring[j + 1]);
        bottom = Math.max(bottom, ring[j + 1]);
      }
    const section = { rings, left, right, top, bottom };
    for (let i = Math.floor(left / CELL); i <= Math.floor(right / CELL); i++)
      for (let k = Math.floor(top / CELL); k <= Math.floor(bottom / CELL); k++) {
        const key = cellKey(i, k);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(section);
      }
    sectionCount++;
  }
  function addModel(meta, project) {
    for (const section of meta.sections) {
      const rings = section.map((values) => {
        const ring = [];
        for (let i = 0; i < values.length; i += 2) {
          if (i) {
            const dx = values[i] - values[i - 2],
              dz = values[i + 1] - values[i - 1];
            const steps = Math.ceil(Math.hypot(dx, dz) / 768);
            for (let j = 1; j < steps; j++) {
              const q = project(
                Math.round(values[i - 2] + (dx * j) / steps),
                Math.round(values[i - 1] + (dz * j) / steps),
              );
              ring.push(q.x, q.z);
            }
          }
          const q = project(values[i], values[i + 1]);
          ring.push(q.x, q.z);
        }
        return ring;
      });
      addSection(rings);
    }
  }
  function solidAt(x, z, radius = 0.14) {
    if (inWalkInCutout(x, z, radius)) return false;
    const r2 = radius * radius;
    for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++)
      for (let k = Math.floor((z - radius) / CELL); k <= Math.floor((z + radius) / CELL); k++) {
        const list = cells.get(cellKey(i, k));
        if (!list) continue;
        for (const s of list) {
          if (
            x < s.left - radius ||
            x > s.right + radius ||
            z < s.top - radius ||
            z > s.bottom + radius
          )
            continue;
          let inside = false;
          for (const ring of s.rings) {
            const n = ring.length;
            const closed = ring[0] === ring[n - 2] && ring[1] === ring[n - 1];
            for (let j = 2; j < n; j += 2) {
              const ax = ring[j - 2],
                az = ring[j - 1],
                bx = ring[j],
                bz = ring[j + 1];
              if (segmentDistanceSquared(x, z, ax, az, bx, bz) <= r2) return true;
              if (closed && az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az))
                inside = !inside;
            }
          }
          if (inside) return true;
        }
      }
    return false;
  }
  return {
    addModel,
    addSection,
    addWalkInCutout,
    solidAt,
    get sectionCount() {
      return sectionCount;
    },
  };
}
