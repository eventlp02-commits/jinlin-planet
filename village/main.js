import * as THREE from 'three';
import { buildTerrain } from './terrain.js';
import { roads, courts, buildings, components, boats } from './layout.js';
import { createDressing, bridgeDeckHeight } from './dressing.js';
import { installAssets } from './assets.js';
import { createFinish } from './finish.js';
import { summerRampReady } from './wind.js';
import { horizonReady } from './horizon.js';
import { createEgrets } from './egrets.js';
import { createSky } from './sky.js';
import { createExplorer, views } from './explore.js';
import { createSoundscape } from './audio.js';
import { createTreasureSystem } from './treasure.js';
import { createInteractions } from './interactions.js';
import { loadGameActors } from './actors.js';
import { createGuideSystem } from './guide.js';
import { createSaveAndQuestManager } from './save.js';
import { createOverridesStore } from './editor/overrides.js';
import { createEditor } from './editor/index.js';

const doc = document,
  byId = (id) => doc.getElementById(id),
  status = byId('loading'),
  message = status.querySelector('span');
const placeButtons = [...doc.querySelectorAll('[data-view]')],
  periodButtons = [...doc.querySelectorAll('[data-period]')],
  walkButton = byId('walk'),
  soundButton = byId('sound');
let scene,
  camera,
  renderer,
  sky,
  terrain,
  dressing,
  assets,
  egrets,
  finish,
  explorer,
  sound,
  treasures,
  interactions,
  actors,
  guide,
  saveMgr,
  editor,
  editsStore,
  drawMinimapIfOpen = null,
  frameId,
  last = 0,
  tick = 0,
  lastStats = -1,
  lastAutoSave = 0;
let resolution = 1,
  frames = [],
  settledFrames = 0,
  period = 'day',
  lastShadow = -1;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
function updateSize() {
  const w = innerWidth,
    h = innerHeight;
  renderer.setPixelRatio(
    Math.min(devicePixelRatio, 1.55, Math.sqrt(2_600_000 / (w * h))) * resolution,
  );
  renderer.setSize(w, h, false);
  finish.size();
  explorer.resize(w, h);
}
function selectView(view, walking) {
  doc.body.classList.toggle('close-view', view !== 'village' || walking);
  byId('place').textContent = walking && view === 'village' ? '祠前古巷' : views[view].name;
  byId('description').textContent = walking ? '沿村道自由漫步。' : views[view].caption;
  byId('hint').textContent = walking
    ? 'WASD 移动 · Shift 奔跑 · V 换肩 · F 互动 · 对着街坊按 E 对话/下一句 · Esc 退出 · Tab 行囊'
    : '拖动环绕 · 滚轮缩放 · 点「漫步」化身小柴犬游览金林水乡 · Tab 打开行囊';
  walkButton.setAttribute('aria-pressed', String(walking));
  walkButton.querySelector('span').textContent = walking ? '结束漫步' : '漫步';
  for (const b of placeButtons)
    if (b.dataset.view === view) b.setAttribute('aria-current', 'location');
    else b.removeAttribute('aria-current');
  doc.body.dataset.view = view;
  doc.body.dataset.walk = String(walking);
  if (explorer) explorer.resize(innerWidth, innerHeight);
}
function fail(error) {
  console.error(error);
  status.hidden = false;
  status.className = 'failed';
  message.textContent = error.message || '载入失败，请重新打开金林星球。';
  doc.body.dataset.ready = 'error';
  if (frameId) cancelAnimationFrame(frameId);
}
function selectPeriod(key) {
  period = key;
  sky.setPeriod(key);
  interactions?.setPeriod?.(key);
  if (key === 'night') sound?.chime?.('night');
  doc.body.dataset.period = key;
  doc.body.dataset.lightSettled = String(sky.state.settled);
  for (const b of periodButtons) b.setAttribute('aria-pressed', String(b.dataset.period === key));
  if (!sky.state.settled) settledFrames = 0;
}
function draw(now) {
  if (doc.body.dataset.ready === 'error') return;
  const delta = last ? now - last : 16.67,
    dt = Math.min(0.09, delta / 1000);
  last = now;
  tick += dt;
  explorer.update(dt);
  editor?.update(dt);
  sky.update(reduced ? 0 : tick, camera, dt);
  const night = sky.state.night;
  explorer.setNightFactor(night);
  egrets.update(reduced ? 0 : tick);
  dressing.update(reduced ? 0 : tick, night, Math.min(1, sky.state.morning * 0.85 + sky.state.dusk * 1.1), sky.state.morning);
  terrain.update(tick, sky.dir, sky.skyColor, night);
  assets.update(reduced ? 0 : tick, night + 0.23 * sky.state.dusk);
  const walkState = explorer.state;
  actors?.update?.(reduced ? 0 : dt, reduced ? 0 : tick, night, sky.state.dusk, walkState);
  if (walkState.walk) actors?.notifyNearWildlife?.(walkState.x, walkState.z, sound, false);
  treasures?.update(reduced ? 0 : tick, walkState);
  interactions?.update(dt, reduced ? 0 : tick, walkState);
  drawMinimapIfOpen?.(walkState);
  guide?.update(dt, reduced ? 0 : tick, walkState);
  saveMgr?.updateQuests(walkState, actors?.uncle);
  if (walkState.walk && saveMgr && tick - lastAutoSave > 45) {
    lastAutoSave = tick;
    saveMgr.saveSlot('auto', {
      ...explorer.getSnapshot(),
      period,
      stamps: treasures ? treasures.getCollectedIds() : [],
      place: byId('place')?.textContent || '金林水乡',
    });
  }
  sound.update(dt, tick, night, sky.state.morning);
  const isCloseView = doc.body.classList.contains('close-view');
  const edObs = Boolean(editor?.active && editor.camCtrl.mode === 'observer');
  sky.updateShadowFocus?.(
    edObs ? camera.position.clone().setLength(92) : explorer.focusPoint,
    isCloseView || edObs,
  );
  if (!sky.state.settled || settledFrames < 3 || editor?.active) {
    renderer.shadowMap.needsUpdate = tick - lastShadow > 0.08;
  } else if (walkState.walk || (isCloseView && tick - lastShadow > 0.04)) {
    renderer.shadowMap.needsUpdate = true;
  } else if (tick - lastShadow > 0.16) {
    renderer.shadowMap.needsUpdate = true;
  }
  if (renderer.shadowMap.needsUpdate) lastShadow = tick;
  if (sky.state.settled) {
    settledFrames++;
    if (settledFrames <= 12) terrain.refreshReflectionFace(renderer, settledFrames - 1, scene);
    if (settledFrames === 12) doc.body.dataset.lightSettled = 'true';
  }
  const stats = finish.render(scene, camera, sky);
  if (tick - lastStats > 1) {
    lastStats = tick;
    doc.body.dataset.drawCalls = stats.calls;
    doc.body.dataset.triangles = stats.triangles;
    doc.body.dataset.pixelRatio = renderer.getPixelRatio().toFixed(2);
  }
  if (settledFrames > 35 && delta < 150) frames.push(delta);
  if (frames.length >= 150) {
    frames.sort((a, b) => a - b);
    const median = frames[Math.floor(frames.length * 0.5)],
      p90 = frames[Math.floor(frames.length * 0.9)];
    frames = [];
    const next =
      median > 19 || p90 > 25
        ? Math.max(0.64, resolution - 0.12)
        : median < 13 && p90 < 16
          ? Math.min(1, resolution + 0.06)
          : resolution;
    if (Math.abs(resolution - next) > 0.001) {
      resolution = next;
      updateSize();
    }
  }
  frameId = requestAnimationFrame(draw);
}
async function start() {
  renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    const shader = gl.getShaderInfoLog(fs)?.includes('ERROR') ? fs : vs;
    const info = gl.getShaderInfoLog(shader) || gl.getProgramInfoLog(program);
    const line = Number(/ERROR:\s*\d+:(\d+)/.exec(info)?.[1]);
    const excerpt = line
      ? gl
          .getShaderSource(shader)
          .split('\n')
          .slice(line - 3, line + 2)
          .join('\n')
      : '';
    fail(new Error('着色器编译错误 · ' + info + ' ' + excerpt));
  };
  byId('world').appendChild(renderer.domElement);
  editsStore = createOverridesStore();
  const editsDoc = await editsStore.init();
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.35, 720);
  finish = createFinish(renderer);
  sky = createSky(scene);
  terrain = buildTerrain(scene, { roads, courts, buildings, boats, renderer });
  dressing = createDressing(scene, editsDoc);
  egrets = createEgrets(scene);
  sound = createSoundscape(camera, scene);
  explorer = createExplorer(scene, camera, selectView, sound);
  explorer.setDogEnabled(false);
  updateSize();
  explorer.update(1);
  assets = await installAssets(scene, [...buildings, ...components], (p) => {
    message.textContent = '正在安放村落 · ' + Math.round(p * 100) + '%';
  }, editsDoc);
  await Promise.all([horizonReady(), summerRampReady()]);
  const vegetation = dressing.populate(assets.stats.footprints);
  if (vegetation) doc.body.dataset.planting = JSON.stringify(vegetation);
  explorer.setCollision(
    assets.stats.footprints,
    bridgeDeckHeight,
    assets.solidAt,
    dressing.yardFootprints,
    dressing.getActiveTrees?.(),
  );
  window.addEventListener('resize', updateSize);
  byId('closer').onclick = () => { sound?.uiClick?.('zoom'); explorer.zoomBy(0.84); };
  byId('farther').onclick = () => { sound?.uiClick?.('zoomOut'); explorer.zoomBy(1 / 0.84); };
  byId('reset').onclick = () => { sound?.uiClick?.('whoosh'); interactions?.closeDialogue?.(); explorer.select('village'); };
  byId('companions').onclick = () => { sound?.uiClick?.('whoosh'); explorer.frameCompanions(); };
  function syncSoundButton(on) {
    soundButton.setAttribute('aria-pressed', String(on));
    soundButton.title = on ? '关闭声音' : '开启声音';
    soundButton.setAttribute('aria-label', soundButton.title);
  }
  function autoEnableSound() {
    sound?.ensureEnabled?.().then((on) => {
      if (on) syncSoundButton(true);
    });
  }
  // Unlock WebAudio automatically on the very first click, drag, tap, or keypress anywhere on the page!
  const unlockOnce = (e) => {
    if (e?.target?.closest?.('#sound')) return;
    autoEnableSound();
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true, capture: true });
  window.addEventListener('keydown', unlockOnce, { once: true, capture: true });
  for (const b of placeButtons) b.onclick = () => { autoEnableSound(); sound?.uiClick?.('whoosh'); interactions?.closeDialogue?.(); explorer.select(b.dataset.view); };
  for (const b of periodButtons) b.onclick = () => { autoEnableSound(); sound?.uiClick?.('click'); selectPeriod(b.dataset.period); };
  walkButton.onclick = () => { autoEnableSound(); sound?.uiClick?.('zoom'); interactions?.closeDialogue?.(); explorer.toggleWalk(); };
  const toastEl = byId('toast');
  let toastTimer = 0;
  function showToast(text, ms = 3200) {
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastEl.style.opacity = '1';
    toastTimer = setTimeout(() => {
      toastEl.style.opacity = '0';
      setTimeout(() => { toastEl.hidden = true; }, 380);
    }, ms);
  }
  const photoButton = byId('photo');
  const photoBar = byId('photo-bar');
  const photoShutter = byId('photo-shutter');
  const photoExit = byId('photo-exit');
  function setPhotoMode(on) {
    doc.body.dataset.photoMode = String(on);
    if (photoBar) photoBar.hidden = !on;
    if (on) {
      interactions?.closeDialogue?.();
      if (stampsDrawer) stampsDrawer.hidden = true;
      stampsBtn?.setAttribute('aria-expanded', 'false');
    }
  }
  function capturePostcard() {
    finish.render(scene, camera, sky);
    const src = renderer.domElement;
    const cvs = doc.createElement('canvas');
    cvs.width = src.width;
    cvs.height = src.height;
    const ctx = cvs.getContext('2d');
    ctx.drawImage(src, 0, 0);
    // Crisp vermilion traditional Chinese seal in the bottom-right corner: 「广东·德庆 金林水乡」
    const unit = Math.max(44, Math.round(Math.min(src.width, src.height) * 0.068));
    const margin = Math.round(unit * 0.48);
    const sealW = Math.round(unit * 2.55);
    const sealH = Math.round(unit * 1.16);
    const sx = cvs.width - margin - sealW;
    const sy = cvs.height - margin - sealH;
    ctx.save();
    ctx.translate(sx + sealW * 0.5, sy + sealH * 0.5);
    ctx.rotate(-0.025);
    ctx.fillStyle = 'rgba(164, 52, 36, 0.90)';
    ctx.fillRect(-sealW * 0.5, -sealH * 0.5, sealW, sealH);
    ctx.strokeStyle = 'rgba(252, 245, 232, 0.88)';
    ctx.lineWidth = Math.max(2, Math.round(unit * 0.045));
    const inset = Math.max(4, Math.round(unit * 0.09));
    ctx.strokeRect(-sealW * 0.5 + inset, -sealH * 0.5 + inset, sealW - inset * 2, sealH - inset * 2);
    ctx.fillStyle = '#fcf6ea';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(unit * 0.30)}px "Noto Serif SC", "Songti SC", serif`;
    ctx.fillText('广东 · 德庆', 0, -sealH * 0.16);
    ctx.font = `700 ${Math.round(unit * 0.36)}px "Noto Serif SC", "Songti SC", serif`;
    ctx.fillText('金林水乡', 0, sealH * 0.20);
    ctx.restore();
    const placeName = byId('place')?.textContent || '金林水乡';
    const a = doc.createElement('a');
    a.download = '金林星球_明信片_' + placeName + '.png';
    a.href = cvs.toDataURL('image/png');
    a.click();
    showToast('已加盖「广东·德庆 金林水乡」朱红印章并保存高清明信片！', 3000);
    setPhotoMode(false);
  }
  if (photoButton) photoButton.onclick = () => setPhotoMode(doc.body.dataset.photoMode !== 'true');
  if (photoShutter) photoShutter.onclick = () => { sound?.playGameplaySfx?.('shutter'); capturePostcard(); };
  if (photoExit) photoExit.onclick = () => setPhotoMode(false);

  // Unified 「水乡行囊」 (Stamps / Cozy Quests / Save-Load-JSON / Guide) + Guiding Firefly Wind
  const stampsBtn = byId('stamps-btn');
  const stampsCountEl = byId('stamps-count');
  const stampsDrawer = byId('stamps-drawer');
  const stampsList = byId('stamps-list');
  const questsList = byId('quests-list');
  const saveSlotsEl = byId('save-slots');
  const stampsSub = byId('stamps-sub');
  const stampsClose = byId('stamps-close');
  const stampPopup = byId('stamp-popup');
  const stampSealText = byId('stamp-seal-text');
  const stampTitle = byId('stamp-title');
  const stampDesc = byId('stamp-desc');
  const bagTabButtons = [...doc.querySelectorAll('[data-bag-tab]')];
  const bagPanels = [...doc.querySelectorAll('[data-bag-panel]')];
  let stampPopupTimer = 0;

  guide = createGuideSystem(scene, camera);
  byId('guide-wind')?.addEventListener('click', () => {
    if (!explorer.state.walk) explorer.toggleWalk();
    guide.summon(explorer.state);
    sound?.chime?.('discover');
  });
  byId('guide-clear')?.addEventListener('click', () => guide.setTarget(null));

  function captureSnapshot() {
    return {
      ...explorer.getSnapshot(),
      period,
      stamps: treasures ? treasures.getCollectedIds() : [],
      place: byId('place')?.textContent || '金林水乡',
    };
  }

  function applySnapshot(data, label = '存档') {
    if (!data || typeof data !== 'object') return false;
    if (data.period && ['morning', 'day', 'dusk', 'night'].includes(data.period)) {
      selectPeriod(data.period);
    }
    if (Array.isArray(data.stamps)) treasures?.restoreCollected(data.stamps);
    if (Array.isArray(data.quests)) saveMgr?.restoreQuests(data.quests);
    explorer.restoreSnapshot(data);
    updatePetSwitchLabel?.();
    interactions?.closeDialogue?.();
    renderBagDrawer();
    showToast(`已读取「${label}」· ${data.place || '金林水乡'}`, 2600);
    return true;
  }

  function trackWithWind(target) {
    if (!explorer.state.walk) explorer.toggleWalk();
    guide.setTarget(target, true, explorer.state);
    if (stampsDrawer) stampsDrawer.hidden = true;
    stampsBtn?.setAttribute('aria-expanded', 'false');
    showToast(`流萤微风已起，指引前往「${target.name}」（按 G 可随时再次唤风）`, 3000);
  }

  saveMgr = createSaveAndQuestManager({
    onQuestProgress(q, msg, retTarget) {
      sound?.chime?.('discover');
      renderBagDrawer();
      showToast(msg, 4200);
      if (guide.target?.id === q.id && retTarget) {
        guide.setTarget({ id: q.id, name: retTarget.name || '稻田大叔', x: retTarget.x, z: retTarget.z }, true, explorer.state);
      }
    },
    onQuestComplete(q, done, total) {
      sound?.chime?.('quest');
      if (q.id === 'q_paddy' && actors?.uncle) {
        interactions?.deliverGiftToPlayer?.(actors.uncle.x, actors.uncle.z);
      }
      saveMgr.saveSlot('auto', captureSnapshot());
      renderBagDrawer();
      showToast(`委托完成 · ${q.title}（${done}/${total}）：${q.doneNote}`, 4200);
      interactions?.setFestiveProgress?.(treasures.count + done);
      if (guide.target?.id === q.id) guide.setTarget(null);
    },
    onStorageError(_err, actionName) {
      showToast(`浏览器存储空间不足，无法${actionName}（可点击「导出存档」备份）`, 3600);
    },
  });

  function renderStampDrawer() {
    renderBagDrawer();
  }

  function renderBagDrawer() {
    if (!treasures) return;
    if (stampsCountEl) stampsCountEl.textContent = `${treasures.count}/${treasures.total}`;
    if (stampsSub) {
      stampsSub.textContent = `印章 ${treasures.count}/${treasures.total} · 乡里委托 ${saveMgr.questCount}/${saveMgr.questTotal}`;
    }
    if (stampsList) {
      stampsList.innerHTML = '';
      for (const item of treasures.items) {
        const done = treasures.has(item.id);
        const li = doc.createElement('li');
        if (done) li.className = 'done';
        li.innerHTML = `
          <div class="stamp-badge">${done ? item.stamp : '未集'}</div>
          <div class="stamp-meta">
            <strong>${item.place} · ${done ? item.item : '待寻风物'}</strong>
            <span>${done ? item.note : item.clue}</span>
          </div>
          <div class="item-actions">
            <button type="button" class="mini-btn accent" data-act="wind">引路</button>
            <button type="button" class="mini-btn" data-act="fly">飞往</button>
          </div>`;
        li.querySelector('[data-act="wind"]').onclick = (ev) => {
          ev.stopPropagation();
          trackWithWind({ id: item.id, name: item.place, x: item.x, z: item.z });
        };
        li.querySelector('[data-act="fly"]').onclick = (ev) => {
          ev.stopPropagation();
          explorer.select(item.view);
          if (stampsDrawer) stampsDrawer.hidden = true;
          stampsBtn?.setAttribute('aria-expanded', 'false');
        };
        stampsList.appendChild(li);
      }
    }
    if (questsList) {
      questsList.innerHTML = '';
      for (const q of saveMgr.quests) {
        const done = saveMgr.hasQuest(q.id);
        const li = doc.createElement('li');
        li.className = `quest-item${done ? ' done' : ''}`;
        li.innerHTML = `
          <div class="quest-badge">${done ? '✓' : '游'}</div>
          <div class="quest-meta">
            <strong>${q.title}</strong>
            <span>${done ? q.doneNote : q.desc}</span>
          </div>
          ${done ? '' : '<button type="button" class="mini-btn accent">引路</button>'}`;
        const btn = li.querySelector('button');
        if (btn) {
          btn.onclick = () => {
            const tgt = saveMgr.activeTargetFor ? saveMgr.activeTargetFor(q, actors?.uncle) : q.target;
            trackWithWind({ id: q.id, name: tgt.name || q.target.name, x: tgt.x, z: tgt.z });
          };
        }
        questsList.appendChild(li);
      }
    }
    if (saveSlotsEl) {
      saveSlotsEl.innerHTML = '';
      const defs = [
        { key: 'auto', label: '自动存档', manual: false },
        { key: '1', label: '存档位 1 (Ctrl+S)', manual: true },
        { key: '2', label: '存档位 2', manual: true },
        { key: '3', label: '存档位 3', manual: true },
      ];
      for (const d of defs) {
        const data = saveMgr.readSlot(d.key);
        const row = doc.createElement('div');
        row.className = 'save-slot';
        const metaText = data
          ? `${data.place || '金林水乡'} · 印章 ${(data.stamps || []).length}/8 · ${data.savedAt || ''}`
          : '尚无存档记录';
        row.innerHTML = `
          <div class="save-slot-info">
            <strong>${d.label}</strong>
            <span>${metaText}</span>
          </div>
          <div class="save-slot-btns">
            ${d.manual ? '<button type="button" class="mini-btn accent" data-op="save">保存</button>' : ''}
            ${data ? '<button type="button" class="mini-btn" data-op="load">读取</button>' : ''}
            ${data && d.manual ? '<button type="button" class="mini-btn" data-op="del">删</button>' : ''}
          </div>`;
        row.querySelector('[data-op="save"]')?.addEventListener('click', () => {
          const ok = saveMgr.saveSlot(d.key, captureSnapshot());
          renderBagDrawer();
          if (ok) showToast(`已保存至「${d.label}」`, 2000);
        });
        row.querySelector('[data-op="load"]')?.addEventListener('click', () => {
          applySnapshot(saveMgr.readSlot(d.key), d.label);
        });
        row.querySelector('[data-op="del"]')?.addEventListener('click', () => {
          saveMgr.deleteSlot(d.key);
          renderBagDrawer();
        });
        saveSlotsEl.appendChild(row);
      }
    }
  }

  function switchBagTab(tabName) {
    for (const b of bagTabButtons) b.setAttribute('aria-selected', String(b.dataset.bagTab === tabName));
    for (const p of bagPanels) p.hidden = p.dataset.bagPanel !== tabName;
  }
  for (const b of bagTabButtons) b.onclick = () => switchBagTab(b.dataset.bagTab);

  byId('save-export')?.addEventListener('click', () => {
    const payload = {
      version: 6,
      savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      ...captureSnapshot(),
      quests: saveMgr.quests.filter((q) => saveMgr.hasQuest(q.id)).map((q) => q.id),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '金林星球_存档.json';
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('已导出存档文件「金林星球_存档.json」', 2400);
  });
  const saveFileInput = byId('save-file');
  byId('save-import')?.addEventListener('click', () => saveFileInput?.click());
  saveFileInput?.addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      applySnapshot(data, file.name);
    } catch {
      showToast('存档文件格式无效，请选择金林星球导出的 .json 文件', 3000);
    }
    saveFileInput.value = '';
  });

  treasures = createTreasureSystem(scene, {
    sound,
    onCollect(meta, count, total) {
      saveMgr.saveSlot('auto', captureSnapshot());
      interactions?.setFestiveProgress?.(count + saveMgr.questCount);
      if (guide.target?.id === meta.id) guide.setTarget(null);
      renderStampDrawer();
      if (stampPopup && stampSealText && stampTitle && stampDesc) {
        clearTimeout(stampPopupTimer);
        stampSealText.textContent = meta.stamp;
        stampTitle.textContent = `盖章成功 · ${meta.place}（${count}/${total}）`;
        stampDesc.textContent = `寻得「${meta.item}」：${meta.note}`;
        stampPopup.hidden = false;
        stampPopupTimer = setTimeout(() => {
          stampPopup.hidden = true;
        }, 4600);
      }
      if (count === total) {
        interactions?.launchFireworks?.(5, 42, 4);
        showToast('🎆 恭喜集齐全部 8 枚「金林风物印章」！半月塘庆典烟花已绽放！', 4800);
      }
    },
  });
  renderBagDrawer();

  function toggleBagDrawer() {
    if (!stampsDrawer) return;
    const open = stampsDrawer.hidden;
    stampsDrawer.hidden = !open;
    stampsBtn?.setAttribute('aria-expanded', String(open));
    if (open) renderBagDrawer();
  }
  if (stampsBtn && stampsDrawer) stampsBtn.onclick = toggleBagDrawer;
  if (stampsClose && stampsDrawer) {
    stampsClose.onclick = () => {
      stampsDrawer.hidden = true;
      stampsBtn?.setAttribute('aria-expanded', 'false');
    };
  }

  // Interactive Painted Village Minimap + Photo Studio Pose Controls
  const mapBtn = byId('map-btn');
  const mapDrawer = byId('minimap-drawer');
  const mapClose = byId('minimap-close');
  const mapCanvas = byId('minimap-canvas');
  const mapCtx = mapCanvas?.getContext('2d');
  const MAP_PINS = [
    { view: 'gate', name: '门楼', x: -88, z: 90 },
    { view: 'wheel', name: '水车', x: -73, z: 12 },
    { view: 'alley', name: '古巷', x: -48, z: 37 },
    { view: 'hall', name: '公祠', x: 1, z: 2 },
    { view: 'pond', name: '半月塘', x: 5, z: 42 },
    { view: 'waterside', name: '水巷', x: 16, z: 25 },
    { view: 'canal', name: '古圳', x: 25, z: -25 },
    { view: 'lake', name: '北秀湖', x: -37, z: -58 },
    { view: 'fields', name: '稻田', x: 20, z: -85 },
  ];
  const worldToMap = (wx, wz) => [160 + wx * 1.32, 160 + wz * 1.32];
  let lastMapDraw = 0;
  drawMinimapIfOpen = (ws) => {
    if (!mapDrawer || mapDrawer.hidden || !mapCtx) return;
    if (tick - lastMapDraw < 0.14) return;
    lastMapDraw = tick;
    const ctx = mapCtx;
    ctx.clearRect(0, 0, 320, 320);
    // Soft water bodies (Beixiu Lake, Half-Moon Pond, Canal)
    ctx.fillStyle = '#79c6de';
    ctx.beginPath(); ctx.ellipse(...worldToMap(-39, -58), 32, 22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(...worldToMap(5, 44), 22, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#79c6de'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(...worldToMap(-78, 14)); ctx.lineTo(...worldToMap(-14, -42));
    ctx.moveTo(...worldToMap(24, -84)); ctx.lineTo(...worldToMap(24, -20)); ctx.lineTo(...worldToMap(14, 24)); ctx.lineTo(...worldToMap(6, 40));
    ctx.stroke();
    // Uncollected wind treasures (golden stars)
    for (const t of treasures?.items || []) {
      if (treasures.has(t.id)) continue;
      const [tx, tz] = worldToMap(t.x, t.z);
      ctx.fillStyle = '#f5a623';
      ctx.beginPath(); ctx.arc(tx, tz, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff8dc'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // Landmark pins
    ctx.font = '600 10.5px sans-serif';
    ctx.textAlign = 'center';
    for (const p of MAP_PINS) {
      const [px, pz] = worldToMap(p.x, p.z);
      ctx.fillStyle = 'rgba(255,253,248,0.92)';
      ctx.beginPath(); ctx.roundRect(px - 19, pz - 9, 38, 18, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(44,125,160,0.45)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#1f3940';
      ctx.fillText(p.name, px, pz + 3.5);
    }
    // Live player marker
    if (ws) {
      const [ux, uz] = worldToMap(ws.x, ws.z);
      ctx.fillStyle = '#e06b48';
      ctx.beginPath(); ctx.arc(ux, uz, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke();
    }
  };
  if (mapBtn && mapDrawer) {
    mapBtn.onclick = () => {
      const open = mapDrawer.hidden;
      mapDrawer.hidden = !open;
      mapBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        if (stampsDrawer) stampsDrawer.hidden = true;
        lastMapDraw = -1;
        drawMinimapIfOpen(explorer.state);
      }
    };
  }
  if (mapClose && mapDrawer) {
    mapClose.onclick = () => {
      mapDrawer.hidden = true;
      mapBtn?.setAttribute('aria-expanded', 'false');
    };
  }
  mapCanvas?.addEventListener('click', (ev) => {
    const rect = mapCanvas.getBoundingClientRect();
    const cx = ((ev.clientX - rect.left) / rect.width) * 320;
    const cy = ((ev.clientY - rect.top) / rect.height) * 320;
    let best = null, bestD = 28;
    for (const p of MAP_PINS) {
      const [px, pz] = worldToMap(p.x, p.z);
      const d = Math.hypot(cx - px, cy - pz);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) {
      explorer.select(best.view);
      mapDrawer.hidden = true;
      mapBtn?.setAttribute('aria-expanded', 'false');
    }
  });
  byId('minimap-boat-btn')?.addEventListener('click', () => {
    if (mapDrawer) mapDrawer.hidden = true;
    explorer.startBoatCruise();
    showToast('🚣 已登上乌篷木船泛舟北秀湖！（按 Space 或 F 随时靠岸）', 3600);
  });
  byId('minimap-fw-btn')?.addEventListener('click', () => {
    if (mapDrawer) mapDrawer.hidden = true;
    explorer.select('pond');
    interactions?.launchFireworks?.(5, 42, 3);
    showToast('🎆 半月塘水乡庆典烟花已绽放！', 3000);
  });
  for (const b of doc.querySelectorAll('.photo-pose-btn')) {
    b.onclick = () => performShibaAction(b.dataset.photoPose);
  }

  // Cantonese Villager Portrait Dialogue & Physics Basketball
  interactions = createInteractions(scene, camera, {
    sound,
    standingHeight: explorer.standingHeight,
    editsDoc,
    onNpcColliderSync: (id, nx, nz, deleted) => {
      if (deleted) explorer.removeNpcCollider(id);
      else explorer.upsertNpcCollider(id, nx, nz, 0.48);
    },
    onDogPet: () => explorer.petDog(),
    onBallKick: () => saveMgr.completeQuest('q_ball'),
    onBallScore: (score, side) => {
      saveMgr.completeQuest('q_ball');
      showToast(`🏀 ${side}进球啦！累计得分：${score} 球`, 2600);
    },
    onRequestPeriod: selectPeriod,
    onStartBoatCruise: () => {
      explorer.startBoatCruise();
      showToast('🚣 已登上乌篷木船泛舟北秀湖！（按 Space 或 F 随时靠岸下船）', 3600);
    },
    onFeedKoi: (kx, kz) => {
      dressing.attractKoi?.(kx, kz);
      actors?.attractKoi?.(kx, kz);
      sound?.playGameplaySfx?.('koi_feed');
    },
    onToast: showToast,
    onDialogueChange: (v) => {
      explorer.setDialogueFocus(v);
      if (v?.name === '稻田大叔' && saveMgr?.paddyChecked) saveMgr.completeQuest('q_paddy');
      if (v && (v.name === '陈阿婆' || v.name === '福伯')) saveMgr?.completeQuest('q_tea');
    },
    getActivePet: () => explorer.activeCharacter,
    onRequestTreasureHint: () => {
      const hint = treasures.nearestHint(explorer.state.x, explorer.state.z);
      if (hint?.meta) {
        guide.setTarget(
          { id: hint.meta.id, name: hint.meta.place, x: hint.meta.x, z: hint.meta.z },
          true,
          explorer.state,
        );
      }
      return hint;
    },
  });
  for (const v of interactions.villagerData || []) {
    if (!v.deleted && v.editId) explorer.upsertNpcCollider(v.editId, v.x, v.z, 0.48);
  }
  interactions.setFestiveProgress?.(treasures.count + saveMgr.questCount);

  // Load fur-shaded playable Shiba Inu & Calico Cat, Farming Uncle, Animated Koi & Clean Lingnan Props
  loadGameActors(scene, assets.stats.footprints, { x: 22, z: -79, yaw: -0.75 }, editsDoc)
    .then((loaded) => {
      actors = loaded;
      explorer.setAvatars({
        dogHero: loaded.dogHero,
        huskyHero: loaded.huskyHero,
        catHero: loaded.catHero,
      });
      if (!loaded.editableActors?.find((a) => a.editId === 'npc:uncle')?.deleted) {
        explorer.upsertNpcCollider('npc:uncle', loaded.uncle.x, loaded.uncle.z, 0.55);
      }
      explorer.setCollision(
        assets.stats.footprints,
        bridgeDeckHeight,
        assets.solidAt,
        dressing.yardFootprints,
        dressing.getActiveTrees?.(),
        loaded.getGroundColliders?.(),
      );
      interactions.addExtraVillager({
        editId: 'npc:uncle',
        x: loaded.uncle.x,
        z: loaded.uncle.z,
        deleted: Boolean(loaded.editableActors?.find((a) => a.editId === 'npc:uncle')?.deleted),
        name: '稻田大叔',
        lines: [
          '今年北田的稻禾长势真好，小柴犬跑进稻田里还会拨开稻穗呢！',
          '我在这儿翻一翻田埂泥土，引水渠的水刚好流过来。',
          '按 F 键小柴犬还会开心叫一声、摇尾巴，快去村里找各位街坊聊聊天吧！',
        ],
      });
      editor?.syncActorsLoaded?.();
    })
    .catch((err) => console.warn('角色模型载入失败，已回退默认模型：', err));

  editor = createEditor({
    scene,
    camera,
    renderer,
    explorer,
    assets,
    dressing,
    interactions,
    getActors: () => actors,
    store: editsStore,
    showToast,
    onSyncColliders() {
      explorer.setCollision(
        assets.stats.footprints,
        bridgeDeckHeight,
        assets.solidAt,
        dressing.yardFootprints,
        dressing.getActiveTrees?.(),
        actors?.getGroundColliders?.(),
      );
      explorer.clearNpcColliders();
      for (const v of interactions.villagerData || []) {
        if (!v.deleted && v.editId) explorer.upsertNpcCollider(v.editId, v.x, v.z, 0.48);
      }
      if (actors?.uncle) {
        const uRec = actors.editableActors?.find((a) => a.editId === 'npc:uncle');
        interactions.syncExtraVillager?.('npc:uncle', actors.uncle.x, actors.uncle.z, uRec?.deleted);
        if (!uRec?.deleted) explorer.upsertNpcCollider('npc:uncle', actors.uncle.x, actors.uncle.z, 0.55);
      }
    },
  });
  globalThis.__jinlinEditor = editor;
  byId('edit-enter-btn')?.addEventListener('click', () => editor.toggle());

  // Distinguish clean click/tap from camera drag on #world for 3D light interactions
  const worldEl = byId('world');
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downX = 0,
    downY = 0,
    downT = 0;
  worldEl.addEventListener('pointerdown', (e) => {
    if (editor?.active) return;
    downX = e.clientX;
    downY = e.clientY;
    downT = performance.now();
  });
  worldEl.addEventListener('pointerup', (e) => {
    if (editor?.active) return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 7 || performance.now() - downT > 420) return;
    if (doc.body.dataset.photoMode === 'true') return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    if (treasures.pickAt(raycaster)) return;
    interactions.pickAt(raycaster, explorer.dogRoot);
  });

  // Playable pet (Shiba Inu / Husky / Calico Cat) 1–4 quick-action HUD, pet switcher & keyboard triggers
  const PET_BUBBLES_BY_CHAR = {
    cat: {
      wave_paw: '喵呜～ 伸小爪同街坊打声招呼！🐾',
      play_bow: '喵！压低身子扑过来玩啦～ 🧶',
      sniff_dig: '呼噜呼噜… 闻闻附近有什么好宝贝！👃',
      happy_spin: '喵呜！原地转个灵巧圈圈！💫',
      belly_roll: '太阳暖烘烘，晒着肚皮打个呼噜滚～ ♡',
      found_near: '喵呜！香味就在前面不远处！✨',
      all_done: '全部八枚风物都找齐啦！喵～ ♡',
      idle_voice: '喵呜～ ♡',
      voice_fn: 'meow',
      name: '三花猫',
    },
    dog: {
      wave_paw: '汪！同街坊挥手打个招呼～ 🐾',
      play_bow: '嗷呜！一齐玩啦～ 🦴',
      sniff_dig: '吸吸嗅… 闻下附近有咩风物先！👃',
      happy_spin: '转个开心圈圈！💫',
      belly_roll: '草地暖笠笠，打个滚先～ ♡',
      found_near: '汪汪！宝贝就在前面不远处！✨',
      all_done: '全部八枚风物都找齐啦！♡',
      idle_voice: '汪汪！♡',
      voice_fn: 'bark',
      name: '小柴犬',
    },
    husky: {
      wave_paw: '嗷呜！哈士奇帅气招招手～ 🐾',
      play_bow: '呜汪！一齐奔跑玩耍啦～ 🦴',
      sniff_dig: '吸吸嗅… 搜寻附近水乡秘宝先！👃',
      happy_spin: '转个大风车圈圈！💫',
      belly_roll: '软绵绵草地打滚最写意啦！♡',
      found_near: '嗷呜！秘宝就在前面不远处！✨',
      all_done: '全部八枚风物都找齐啦！♡',
      idle_voice: '嗷呜～ ♡',
      voice_fn: 'bark',
      name: '哈士奇',
    },
  };
  const petSwitchBtn = byId('pet-switch-btn');
  function updatePetSwitchLabel() {
    const ch = explorer.activeCharacter;
    const labelMap = { dog: '🐕 柴犬', husky: '🐺 哈士奇', cat: '🐱 三花猫' };
    const sp = petSwitchBtn?.querySelector('span');
    if (sp) sp.textContent = labelMap[ch] || '🐕 柴犬';
  }
  function cyclePet() {
    autoEnableSound();
    if (!explorer.state.walk) explorer.toggleWalk();
    const nextChar = explorer.switchCharacter();
    updatePetSwitchLabel();
    const persona = PET_BUBBLES_BY_CHAR[nextChar] || PET_BUBBLES_BY_CHAR.dog;
    const petId = nextChar === 'dog' ? 'shiba' : nextChar;
    sound?.petVocal?.(petId, 'switch');
    interactions.showDogBubble(persona.idle_voice);
    const labelMap = {
      dog: '柴犬 · 嗅探范围更广',
      husky: '哈士奇 · 冲刺更快、顶球更猛',
      cat: '三花猫 · 跳跃更高、身姿轻盈',
    };
    showToast(`已切换伙伴：${labelMap[nextChar] || nextChar}（快捷键 C）`, 2200);
  }
  if (petSwitchBtn) petSwitchBtn.onclick = cyclePet;

  let toggleGreet = false;
  function performShibaAction(actKey) {
    autoEnableSound();
    if (!explorer.state.walk) explorer.toggleWalk();
    let useKey = actKey;
    if (actKey === 'wave_paw') {
      toggleGreet = !toggleGreet;
      useKey = toggleGreet ? 'wave_paw' : 'play_bow';
    }
    const ch = explorer.activeCharacter;
    const petId = ch === 'dog' ? 'shiba' : ch;
    const persona = PET_BUBBLES_BY_CHAR[ch] || PET_BUBBLES_BY_CHAR.dog;
    const clip = explorer.triggerPetAction?.(useKey);
    if (useKey === 'sniff_dig') {
      const hint = treasures.nearestHint(explorer.state.x, explorer.state.z);
      const sniffRadius = explorer.petTrait?.sniffRange || 14;
      if (hint?.meta) {
        if (hint.dist < sniffRadius) {
          guide.summon(explorer.state);
          showToast(`${persona.name}嗅到宝藏气息：「${hint.meta.place} · ${hint.meta.item}」就在 ${Math.round(hint.dist)} 米外！`, 2600);
          interactions.showDogBubble(persona.found_near);
          sound?.chime?.('discover');
        } else {
          showToast(`小鼻哥嗅探中：最近风物「${hint.meta.place}」约 ${Math.round(hint.dist)} 米外（按 G 唤流萤引路）`, 2400);
          interactions.showDogBubble(persona.sniff_dig);
        }
      } else {
        interactions.showDogBubble(persona.all_done);
      }
      sound?.petActionSfx?.(petId, 'sniff_dig');
    } else {
      sound?.petActionSfx?.(petId, useKey);
      interactions.showDogBubble(persona[useKey] || persona.idle_voice);
    }
    if (clip) interactions.reactToTrick?.(clip, explorer.state);
    for (const b of doc.querySelectorAll('#shiba-actions button[data-pet-act]')) {
      b.classList.toggle('is-active', b.dataset.petAct === actKey);
    }
    setTimeout(() => {
      for (const b of doc.querySelectorAll('#shiba-actions button[data-pet-act]')) b.classList.remove('is-active');
    }, 1100);
  }
  for (const b of doc.querySelectorAll('#shiba-actions button[data-pet-act]')) {
    b.onclick = () => performShibaAction(b.dataset.petAct);
  }

  // Keyboard shortcuts: Ctrl+S quick-save, Tab bag drawer, G guiding wind, 1-4 pet actions, C switch pet, V shoulder, F interact, E dialogue, Esc close
  window.addEventListener('keydown', (e) => {
    if (editor?.active) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      const ok = saveMgr.saveSlot('1', captureSnapshot());
      renderBagDrawer();
      if (ok) showToast('已快速保存至「存档位 1」', 2000);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      toggleBagDrawer();
    } else if (e.code === 'Digit1' && explorer.state.walk && !e.repeat) {
      performShibaAction('wave_paw');
    } else if (e.code === 'Digit2' && explorer.state.walk && !e.repeat) {
      performShibaAction('sniff_dig');
    } else if (e.code === 'Digit3' && explorer.state.walk && !e.repeat) {
      performShibaAction('happy_spin');
    } else if (e.code === 'Digit4' && explorer.state.walk && !e.repeat) {
      performShibaAction('belly_roll');
    } else if (e.code === 'KeyG' && !e.repeat) {
      if (!explorer.state.walk) explorer.toggleWalk();
      if (guide.target) {
        guide.summon(explorer.state);
        showToast(`流萤微风吹向「${guide.target.name}」`, 2200);
      } else {
        const hint = treasures.nearestHint(explorer.state.x, explorer.state.z);
        const pendingQ = saveMgr.quests.find((q) => !saveMgr.hasQuest(q.id));
        if (hint?.meta) {
          trackWithWind({ id: hint.meta.id, name: hint.meta.place, x: hint.meta.x, z: hint.meta.z });
        } else if (pendingQ) {
          const tgt = saveMgr.activeTargetFor ? saveMgr.activeTargetFor(pendingQ, actors?.uncle) : pendingQ.target;
          trackWithWind({ id: pendingQ.id, name: tgt.name || pendingQ.target.name, x: tgt.x, z: tgt.z });
        } else {
          showToast('全部印章与委托均已完成，自在漫步吧！', 2400);
        }
      }
    } else if (e.code === 'KeyC' && explorer.state.walk && !e.repeat) {
      cyclePet();
    } else if (e.code === 'KeyV' && explorer.state.walk && !e.repeat) {
      const side = explorer.toggleShoulder();
      showToast(side === 'right' ? '越肩视角：右肩' : '越肩视角：左肩', 1600);
    } else if (e.code === 'KeyF' && explorer.state.walk && !e.repeat) {
      if (explorer.isBoating) {
        explorer.stopBoatCruise();
        showToast('已稳稳靠岸回到北秀湖石桥码头～', 2000);
      } else {
        const kind = explorer.petHero();
        const envHit = interactions.interactEnvironment?.(explorer.state);
        if (kind && !envHit) interactions.showDogBubble(kind === 'cat' ? '喵呜～ ♡' : '汪汪！♡');
      }
    } else if (e.code === 'KeyM' && !e.repeat) {
      soundButton?.click();
    } else if (e.code === 'KeyE' && explorer.state.walk && !e.repeat) {
      autoEnableSound();
      interactions.interactNearby(explorer.state);
    } else if (e.code === 'Escape') {
      if (interactions.isDialogueOpen) {
        e.preventDefault();
        interactions.closeDialogue();
      } else if (doc.body.dataset.photoMode === 'true') setPhotoMode(false);
      else if (stampsDrawer && !stampsDrawer.hidden) {
        stampsDrawer.hidden = true;
        stampsBtn?.setAttribute('aria-expanded', 'false');
      }
    }
  });
  soundButton.onclick = async () => {
    const on = await sound.toggle();
    syncSoundButton(on);
  };
  for (const b of doc.querySelectorAll('[data-movement]')) {
    b.onpointerdown = (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      explorer.setTouchKey(b.dataset.movement, true);
    };
    b.onlostpointercapture = () => explorer.setTouchKey(b.dataset.movement, false);
  }
  doc.addEventListener('visibilitychange', () => {
    sound.setSuspended?.(doc.hidden);
    if (doc.hidden) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    } else if (!frameId) {
      last = 0;
      frames = [];
      frameId = requestAnimationFrame(draw);
    }
  });
  selectPeriod(period);
  renderer.shadowMap.needsUpdate = true;
  draw(performance.now());
  if (doc.body.dataset.ready === 'error') return;
  doc.body.dataset.placements = assets.stats.placements;
  doc.body.dataset.waterwheels = assets.stats.wheels;
  doc.body.dataset.ready = 'true';
  status.hidden = true;
  if (innerWidth <= 760) showToast('滑动环绕 · 双指缩放 · 点「漫步」进村', 3000);
}
start().catch(fail);
