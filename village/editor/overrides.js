import { pointAt } from '../terrain.js';

export const EDITS_STORAGE_KEY = 'jinlin.edits.v1';
export const PREF_SOURCE_KEY = 'jinlin.edits.sourcePref.v1';

function clone(obj) {
  return obj == null ? obj : JSON.parse(JSON.stringify(obj));
}

export function normalizeEditsDoc(raw) {
  const doc = raw && typeof raw === 'object' ? raw : {};
  const overrides = {};
  if (doc.overrides && typeof doc.overrides === 'object') {
    for (const [id, v] of Object.entries(doc.overrides)) {
      if (v && typeof v === 'object') overrides[id] = clone(v);
    }
  }
  const added = Array.isArray(doc.added) ? doc.added.filter((x) => x && typeof x === 'object' && x.id).map(clone) : [];
  const vegetation = Array.isArray(doc.vegetation) ? doc.vegetation.filter((x) => x && typeof x === 'object').map(clone) : [];
  return {
    version: 1,
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : '',
    overrides,
    added,
    vegetation,
  };
}

export function createOverridesStore() {
  let doc = normalizeEditsDoc({});
  let builtinDoc = normalizeEditsDoc({});
  let sourceType = 'default'; // 'local' | 'builtin' | 'default'
  let dirty = false;

  async function init() {
    // 1. Check built-in edits.json (embedded via build-offline or served alongside scene)
    const embedded = globalThis.jinlinArt?.['edits.json'];
    if (embedded) {
      try {
        let parsed = null;
        if (typeof embedded === 'string') {
          const trimmed = embedded.trim();
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            parsed = JSON.parse(trimmed);
          } else if (/^(?:blob:|https?:|data:|\/|\.)/i.test(trimmed)) {
            const res = await fetch(trimmed);
            if (res.ok) parsed = await res.json();
          }
        } else {
          const text = new TextDecoder().decode(embedded);
          parsed = JSON.parse(text);
        }
        if (parsed) builtinDoc = normalizeEditsDoc(parsed);
      } catch {}
    } else if (typeof fetch === 'function' && globalThis.location) {
      try {
        const url = new URL('../edits.json', import.meta.url);
        const res = await fetch(url);
        if (res.ok) builtinDoc = normalizeEditsDoc(await res.json());
      } catch {}
    }

    // 2. Check localStorage
    let localDoc = null;
    try {
      const raw = globalThis.localStorage?.getItem(EDITS_STORAGE_KEY);
      if (raw) localDoc = normalizeEditsDoc(JSON.parse(raw));
    } catch {}

    let pref = 'auto';
    try {
      pref = globalThis.localStorage?.getItem(PREF_SOURCE_KEY) || 'auto';
    } catch {}

    const hasBuiltin = Object.keys(builtinDoc.overrides).length > 0 || builtinDoc.added.length > 0 || builtinDoc.vegetation.length > 0;
    const hasLocal = Boolean(localDoc && (Object.keys(localDoc.overrides).length > 0 || localDoc.added.length > 0 || localDoc.vegetation.length > 0));

    if (pref === 'builtin' && hasBuiltin) {
      doc = clone(builtinDoc);
      sourceType = 'builtin';
    } else if (localDoc && (hasLocal || pref === 'local')) {
      doc = clone(localDoc);
      sourceType = 'local';
    } else if (hasBuiltin) {
      doc = clone(builtinDoc);
      sourceType = 'builtin';
    } else {
      doc = normalizeEditsDoc({});
      sourceType = 'default';
    }
    dirty = false;
    return doc;
  }

  function touch() {
    doc.updatedAt = new Date().toISOString();
    dirty = true;
  }

  function getDoc() {
    return doc;
  }

  function setDoc(nextDoc, markDirty = true) {
    doc = normalizeEditsDoc(nextDoc);
    if (markDirty) touch();
  }

  function getOverride(id) {
    return doc.overrides[id] || null;
  }

  function setOverride(id, patch) {
    if (!id) return;
    const prev = doc.overrides[id] || {};
    const merged = { ...prev, ...clone(patch) };
    // Strip undefined keys
    for (const k of Object.keys(merged)) {
      if (merged[k] === undefined) delete merged[k];
    }
    if (Object.keys(merged).length === 0) {
      delete doc.overrides[id];
    } else {
      doc.overrides[id] = merged;
    }
    touch();
  }

  function clearOverride(id) {
    if (doc.overrides[id]) {
      delete doc.overrides[id];
      touch();
    }
  }

  function getAdded(id) {
    return doc.added.find((a) => a.id === id) || null;
  }

  function addEntry(entry) {
    const copy = clone(entry);
    const idx = doc.added.findIndex((a) => a.id === copy.id);
    if (idx >= 0) doc.added[idx] = copy;
    else doc.added.push(copy);
    touch();
    return copy;
  }

  function updateAdded(id, patch) {
    const idx = doc.added.findIndex((a) => a.id === id);
    if (idx < 0) return null;
    doc.added[idx] = { ...doc.added[idx], ...clone(patch) };
    touch();
    return doc.added[idx];
  }

  function removeAdded(id) {
    const idx = doc.added.findIndex((a) => a.id === id);
    if (idx >= 0) {
      doc.added.splice(idx, 1);
      touch();
    }
  }

  function pushVegetationOp(op) {
    doc.vegetation.push(clone(op));
    touch();
    return doc.vegetation.length - 1;
  }

  function removeVegetationOpAt(index) {
    if (index >= 0 && index < doc.vegetation.length) {
      const removed = doc.vegetation.splice(index, 1)[0];
      touch();
      return removed;
    }
    return null;
  }

  function clearVegetationOps() {
    doc.vegetation = [];
    touch();
  }

  let lastError = null;
  function saveLocal() {
    doc.updatedAt = new Date().toISOString();
    try {
      globalThis.localStorage?.setItem(EDITS_STORAGE_KEY, JSON.stringify(doc));
      globalThis.localStorage?.setItem(PREF_SOURCE_KEY, 'local');
      lastError = null;
    } catch (err) {
      lastError = err;
      return { ok: false, error: err, doc };
    }
    sourceType = 'local';
    dirty = false;
    return { ok: true, doc };
  }

  function clearLocalAndReset() {
    doc = normalizeEditsDoc({});
    try {
      globalThis.localStorage?.removeItem(EDITS_STORAGE_KEY);
      globalThis.localStorage?.setItem(PREF_SOURCE_KEY, 'local');
    } catch {}
    sourceType = 'default';
    dirty = false;
  }

  function switchSource(mode) {
    if (mode === 'builtin') {
      doc = clone(builtinDoc);
      sourceType = Object.keys(builtinDoc.overrides).length || builtinDoc.added.length || builtinDoc.vegetation.length ? 'builtin' : 'default';
      try { globalThis.localStorage?.setItem(PREF_SOURCE_KEY, 'builtin'); } catch {}
    } else if (mode === 'local') {
      try {
        const raw = globalThis.localStorage?.getItem(EDITS_STORAGE_KEY);
        doc = raw ? normalizeEditsDoc(JSON.parse(raw)) : normalizeEditsDoc({});
      } catch {
        doc = normalizeEditsDoc({});
      }
      sourceType = 'local';
      try { globalThis.localStorage?.setItem(PREF_SOURCE_KEY, 'local'); } catch {}
    }
    dirty = false;
    return doc;
  }

  function exportJson() {
    return JSON.stringify(doc, null, 2);
  }

  function importJson(jsonText) {
    const parsed = normalizeEditsDoc(JSON.parse(jsonText));
    doc = parsed;
    dirty = true;
    return doc;
  }

  return {
    init,
    getDoc,
    setDoc,
    get builtinDoc() { return builtinDoc; },
    get sourceType() { return sourceType; },
    get isDirty() { return dirty; },
    setClean() { dirty = false; },
    getOverride,
    setOverride,
    clearOverride,
    getAdded,
    addEntry,
    updateAdded,
    removeAdded,
    pushVegetationOp,
    removeVegetationOpAt,
    clearVegetationOps,
    saveLocal,
    clearLocalAndReset,
    switchSource,
    exportJson,
    importJson,
  };
}

// Re-usable sphere placement helper so adapters place/pose any holder consistently
export function normalizePatrolSpec(rawPatrol, defaultYaw = 0) {
  if (!rawPatrol || rawPatrol === 'none') {
    return { mode: 'none', radius: 0, speed: 0.65, loop: 'pingpong', points: [] };
  }
  if (typeof rawPatrol === 'number') {
    return rawPatrol > 0
      ? { mode: 'wander', radius: rawPatrol, speed: 0.65, loop: 'pingpong', points: [] }
      : { mode: 'none', radius: 0, speed: 0.65, loop: 'pingpong', points: [] };
  }
  if (typeof rawPatrol === 'object') {
    const mode = rawPatrol.mode === 'path' ? 'path' : rawPatrol.mode === 'wander' ? 'wander' : 'none';
    const points = Array.isArray(rawPatrol.points)
      ? rawPatrol.points.map((p) => ({
          x: Number(p.x) || 0,
          z: Number(p.z) || 0,
          wait: Math.max(0, Number(p.wait) || 0),
          yaw: p.yaw !== undefined && p.yaw !== null && p.yaw !== '' ? Number(p.yaw) : undefined,
        }))
      : [];
    return {
      mode,
      radius: Math.max(0, Number(rawPatrol.radius) || 0.35),
      speed: Math.min(2.0, Math.max(0.2, Number(rawPatrol.speed) || 0.65)),
      loop: rawPatrol.loop === 'loop' ? 'loop' : 'pingpong',
      points,
    };
  }
  return { mode: 'none', radius: 0, speed: 0.65, loop: 'pingpong', points: [] };
}

export function posePointAt(obj, x, z, elevation) {
  return pointAt(x, z, elevation, obj.position);
}
