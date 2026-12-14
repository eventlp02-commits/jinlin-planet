import { groundHeight, waterDistance } from '../terrain.js';

export function ptSegDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-8) return { d: Math.hypot(px - ax, pz - az), t: 0, cx: ax, cz: az };
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return { d: Math.hypot(px - cx, pz - cz), t, cx, cz };
}

export function ptPolyDist(px, pz, pts) {
  let best = Infinity;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const r = ptSegDist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (r.d < best) {
      best = r.d;
      cx = r.cx;
      cz = r.cz;
    }
  }
  return { d: best, cx, cz };
}

export function segsIntersect(ax, az, bx, bz, cx, cz, dx, dz) {
  const ccw = (p1x, p1z, p2x, p2z, p3x, p3z) =>
    (p3z - p1z) * (p2x - p1x) > (p2z - p1z) * (p3x - p1x);
  return (
    ccw(ax, az, cx, cz, dx, dz) !== ccw(bx, bz, cx, cz, dx, dz) &&
    ccw(ax, az, bx, bz, cx, cz) !== ccw(ax, az, bx, bz, dx, dz)
  );
}

export function siteObbDist(wx, wz, site, modelMeta) {
  const key = String(site.key || site.assetKey || site.id);
  const m = modelMeta?.[key];
  if (!m) return Infinity;
  const [lo, hi] = m.bounds;
  const yaw = site.yaw || 0;
  const scale = site.scale || 1;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = wx - site.x;
  const dz = wz - site.z;
  const lx = c * dx - s * dz;
  const lz = s * dx + c * dz;
  const rx = (hi[0] - lo[0]) * 0.5 * scale;
  const cx = (hi[0] + lo[0]) * 0.5 * scale;
  const rz = (hi[2] - lo[2]) * 0.5 * scale;
  const cz = (hi[2] + lo[2]) * 0.5 * scale;
  const ox = Math.abs(lx - cx) - rx;
  const oz = Math.abs(lz - cz) - rz;
  return Math.hypot(Math.max(ox, 0), Math.max(oz, 0)) + Math.min(Math.max(ox, oz), 0);
}

export function minBldgDist(wx, wz, buildingList, modelMeta, excludeId = null) {
  let best = Infinity;
  let bestId = null;
  for (const b of buildingList) {
    if (b.deleted) continue;
    if (excludeId && (b.editId === excludeId || b.id === excludeId)) continue;
    const d = siteObbDist(wx, wz, b, modelMeta);
    if (d < best) {
      best = d;
      bestId = b.editId || b.id;
    }
  }
  return { d: best, id: bestId };
}

export function minRoadEdgeDist(wx, wz, roads) {
  let best = Infinity;
  let bestIdx = -1;
  let bestKind = '';
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (!r.points || r.points.length < 2) continue;
    const { d } = ptPolyDist(wx, wz, r.points);
    const edge = d - (r.width || 2) * 0.5;
    if (edge < best) {
      best = edge;
      bestIdx = i;
      bestKind = r.kind;
    }
  }
  return { edge: best, idx: bestIdx, kind: bestKind };
}

export function nearBridge(wx, wz, bridges, pad = 2.0) {
  for (const br of bridges) {
    const { d } = ptSegDist(wx, wz, br.a[0], br.a[1], br.b[0], br.b[1]);
    if (d < (br.width || 2.4) * 0.5 + pad) return true;
  }
  return false;
}

export function insideCourt(wx, wz, courts, margin = 0) {
  for (const c of courts || []) {
    if (Math.abs(wx - c.x) < c.rx + margin && Math.abs(wz - c.z) < c.rz + margin) {
      return c;
    }
  }
  return null;
}

const WATERFRONT_BUILDING_IDS = new Set([1, 2, 3, 6, 7, 8, 18]);

export function validateItem(item, ctx) {
  const { buildings = [], roads = [], courts = [], bridges = [], modelMeta = {} } = ctx;
  const issues = [];
  if (!item || item.deleted) return issues;
  const x = item.x;
  const z = item.z;
  const key = String(item.assetKey || item.asset || item.key || '');
  const meta = modelMeta[key];

  // 1. Floating check (unlocked ground with large elevOff)
  const isAirborneOrPerch = /owl|butterfly|dragonfly|firefly|bee|swallow|sparrow|dove|bluedf|reddf|orangebf|bluebf|凤蝶|彩蝶|蜻蜓|萤火虫|蜜蜂|家燕|麻雀|白鸽/i.test(key + ' ' + item.id + ' ' + (item.label || ''));
  if (item.groundLocked === false && Math.abs(item.elevOff || 0) > 0.45 && !isAirborneOrPerch) {
    issues.push({ level: 'warn', code: 'FLOAT', msg: `已解除贴地且高度偏移 ${Number(item.elevOff).toFixed(2)}m` });
  }

  // Airborne / rooftop / treetop wildlife needn't trigger ground obstacle checks
  if (item.category === 'animal' && item.groundLocked === false && isAirborneOrPerch) {
    return issues;
  }

  // 2. Building validation
  if (item.category === 'building') {
    const m = meta || modelMeta[String(item.modelId || '')];
    if (m) {
      const [lo, hi] = m.bounds;
      const yaw = item.yaw || 0;
      const sc = item.scale || 1;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const corners = [
        [lo[0] * sc, lo[2] * sc],
        [hi[0] * sc, lo[2] * sc],
        [lo[0] * sc, hi[2] * sc],
        [hi[0] * sc, hi[2] * sc],
        [0, 0],
      ].map(([lx, lz]) => [x + c * lx + s * lz, z - s * lx + c * lz]);
      const hs = corners.map(([cx, cz]) => groundHeight(cx, cz));
      const wds = corners.map(([cx, cz]) => waterDistance(cx, cz));
      const slope = Math.max(...hs) - Math.min(...hs);
      const minWd = Math.min(...wds);
      const bNum = Number(item.modelId);
      if (slope > 0.65 && !WATERFRONT_BUILDING_IDS.has(bNum)) {
        issues.push({ level: 'warn', code: 'SLOPE', msg: `地基四角高差 ${slope.toFixed(2)}m > 0.65m` });
      }
      if (minWd < -0.5 && !WATERFRONT_BUILDING_IDS.has(bNum)) {
        issues.push({ level: 'error', code: 'WATER', msg: `建筑浸入水体 (${minWd.toFixed(2)}m)` });
      }
    }
    return issues;
  }

  const allowWater = Boolean(item.onWater) || /Pond|Boat|Willow|duck|mallard|goose|koi|lily|owl|egret|heron|frog|turtle|kingfisher|鸭|鹅|白鹭|苍鹭|青蛙|乌龟|翠鸟|锦鲤/i.test(key + ' ' + item.id + ' ' + (item.label || ''));
  const wd = waterDistance(x, z);
  const rd = minRoadEdgeDist(x, z, roads);
  const bd = minBldgDist(x, z, buildings, modelMeta, item.id);
  const onBr = nearBridge(x, z, bridges, 1.2);

  if (item.category === 'component') {
    if (rd.edge < 0.05 && !onBr) {
      issues.push({ level: 'warn', code: 'ROAD', msg: `组件压路 (road#${rd.idx} ${rd.edge.toFixed(2)}m)` });
    }
    if (wd < 0.05 && !allowWater) {
      issues.push({ level: 'error', code: 'WATER', msg: `组件落入水体 (${wd.toFixed(2)}m)` });
    }
    if (bd.d < 0.05) {
      issues.push({ level: 'error', code: 'BLDG', msg: `组件穿入建筑 (${bd.d.toFixed(2)}m)` });
    }
    return issues;
  }

  if (item.category === 'tree') {
    const kind = item.treeKind || 'longan';
    const crownR = (kind === 'banyan' ? 2.4 : kind === 'longan' ? 1.6 : kind === 'bamboo' ? 0.8 : 0.7) * (item.scale || 1);
    if (bd.d < crownR * 0.85) {
      issues.push({ level: 'error', code: 'BLDG', msg: `树冠穿进建筑 (${bd.d.toFixed(2)}m)` });
    }
    if (rd.edge < 0.35 && !onBr) {
      issues.push({ level: 'warn', code: 'ROAD', msg: `树木侵入道路 (${rd.edge.toFixed(2)}m)` });
    }
    if (wd < 0.05) {
      issues.push({ level: 'error', code: 'WATER', msg: `树木浸入水中 (${wd.toFixed(2)}m)` });
    }
    return issues;
  }

  // NPC / Prop / Animal / Boat
  if (item.category === 'boat') {
    if (wd > -0.2) {
      issues.push({ level: 'warn', code: 'LAND', msg: `木船搁浅在岸上 (${wd.toFixed(2)}m)` });
    }
    return issues;
  }

  if (item.onWater) {
    if (wd > -0.1) {
      issues.push({ level: 'warn', code: 'LAND', msg: `水上物体偏离水体 (${wd.toFixed(2)}m)` });
    }
    return issues;
  }

  // Land NPC / Prop / Animal
  const bThreshold = item.category === 'npc' ? 0.65 : 0.35;
  const rThreshold = item.category === 'npc' ? 0.35 : 0.20;
  if (bd.d < bThreshold) {
    issues.push({ level: 'error', code: 'BLDG', msg: `物体穿入建筑 (${bd.d.toFixed(2)}m)` });
  }
  if (rd.edge < rThreshold && !onBr) {
    issues.push({ level: 'warn', code: 'ROAD', msg: `压占道路 (road#${rd.idx} ${rd.edge.toFixed(2)}m)` });
  }
  if (wd < 0.25 && !allowWater) {
    issues.push({ level: 'error', code: 'WATER', msg: `落入水体 (${wd.toFixed(2)}m)` });
  }
  if (item.category === 'prop') {
    const court = insideCourt(x, z, courts, 0);
    if (court) {
      issues.push({ level: 'warn', code: 'COURT', msg: `占用庭院/球场 (${court.kind})` });
    }
  }

  // Slope check for larger props
  if (item.category === 'prop') {
    const r = 0.6 * (item.scale || 1);
    const hs = [
      groundHeight(x + r, z),
      groundHeight(x - r, z),
      groundHeight(x, z + r),
      groundHeight(x, z - r),
    ];
    const slope = Math.max(...hs) - Math.min(...hs);
    if (slope > 0.6) {
      issues.push({ level: 'warn', code: 'SLOPE', msg: `坡度过大 (${slope.toFixed(2)}m)` });
    }
  }

  // NPC patrol path segment check
  if (item.category === 'npc' && item.patrol?.mode === 'path' && item.patrol.points?.length >= 2) {
    const pts = item.patrol.points;
    const checkCount = item.patrol.loop === 'loop' ? pts.length : pts.length - 1;
    for (let si = 0; si < checkCount; si++) {
      const a = pts[si];
      const b = pts[(si + 1) % pts.length];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(2, Math.ceil(segLen / 0.8));
      let hitBldg = false;
      let hitWater = false;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const sx = a.x + (b.x - a.x) * t;
        const sz = a.z + (b.z - a.z) * t;
        if (minBldgDist(sx, sz, buildings, modelMeta).d < 0.45) hitBldg = true;
        if (waterDistance(sx, sz) < 0.15 && !nearBridge(sx, sz, bridges, 0.8)) hitWater = true;
      }
      if (hitBldg) {
        issues.push({ level: 'error', code: 'PATH_BLDG', msg: `巡逻路径第 ${si + 1} 段穿过建筑` });
        break;
      }
      if (hitWater) {
        issues.push({ level: 'error', code: 'PATH_WATER', msg: `巡逻路径第 ${si + 1} 段涉水` });
        break;
      }
    }
  }

  return issues;
}

export function validateAll(items, ctx) {
  let warnings = 0;
  let errors = 0;
  const flagged = [];
  for (const item of items) {
    const res = validateItem(item, ctx);
    item.warnings = res;
    if (res.length) {
      flagged.push(item);
      for (const w of res) {
        if (w.level === 'error') errors++;
        else warnings++;
      }
    }
  }
  return { warnings, errors, flagged };
}
