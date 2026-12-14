import { CATEGORY_LABELS, CATEGORY_ORDER } from './registry.js';
import { LIBRARY_CATALOG } from './library.js';
import { views } from '../explore.js';

function normDeg(deg) {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (Math.abs(d + 180) < 1e-4) d = 180;
  return d;
}

export function createEditorUI(callbacks) {
  const doc = document;
  const container = doc.createElement('div');
  container.id = 'jinlin-editor-ui';
  container.hidden = true;

  const viewOpts = Object.entries(views)
    .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
    .join('');

  container.innerHTML = `
    <div id="ed-toolbar">
      <div class="ed-grp">
        <button id="ed-exit" type="button" class="ed-btn primary" title="退出编辑 (快捷键 \`)">退出编辑</button>
      </div>
      <div class="ed-grp">
        <button data-ed-tool="translate" type="button" class="ed-btn active" title="移动物体 (1 / G)">移动 1</button>
        <button data-ed-tool="rotate" type="button" class="ed-btn" title="旋转物体 (2 / R)">旋转 2</button>
        <button data-ed-tool="scale" type="button" class="ed-btn" title="放大缩小物体 (3 / X)">缩放 3</button>
        <button data-ed-tool="brush" type="button" class="ed-btn" title="植被区域笔刷 (4 / B)">笔刷 4</button>
      </div>
      <div class="ed-grp">
        <button id="ed-cam-toggle" type="button" class="ed-btn" title="切换观察者 / 鸟瞰视角 (Tab)">观察者视角</button>
        <button id="ed-cam-zoom-out" type="button" class="ed-btn ed-btn-sq" title="拉远视角">−</button>
        <button id="ed-cam-zoom-in" type="button" class="ed-btn ed-btn-sq" title="拉近视角">+</button>
        <button id="ed-cam-north" type="button" class="ed-btn" title="视角朝向正北 (N)">指北 N</button>
        <button id="ed-bird-tilt" type="button" class="ed-btn" hidden title="切换正俯视 / 斜俯立体鸟瞰">斜俯</button>
        <select id="ed-obs-speed" class="ed-select" title="观察者飞行速度">
          <option value="10">慢速</option>
          <option value="22" selected>中速</option>
          <option value="44">快速</option>
        </select>
        <button id="ed-overlay-btn" type="button" class="ed-btn" title="叠加道路与水系图层">图层</button>
        <select id="ed-view-jump" class="ed-select" title="跳转预设机位"><option value="">跳转地标…</option>${viewOpts}</select>
      </div>
      <div class="ed-grp">
        <select id="ed-grid-snap" class="ed-select" title="网格吸附">
          <option value="0">自由吸附</option>
          <option value="0.5">0.5 m 网格</option>
          <option value="1">1.0 m 网格</option>
        </select>
        <button id="ed-patrol-preview" type="button" class="ed-btn" title="预览所有 NPC 巡逻动画 (P)">巡逻预览 P</button>
      </div>
      <div class="ed-grp" id="ed-brush-bar" hidden>
        <select id="ed-brush-mode" class="ed-select">
          <option value="erase">擦除草木</option>
          <option value="regrow">重生成草木</option>
        </select>
        <label style="font-size:11px">半径 <input id="ed-brush-radius" type="range" min="1" max="12" step="0.5" value="3.5" style="width:68px;vertical-align:middle" /></label>
        <label id="ed-brush-density-wrap" hidden style="font-size:11px">密度 <input id="ed-brush-density" type="range" min="0.2" max="2" step="0.2" value="1" style="width:52px;vertical-align:middle" /></label>
      </div>
      <div class="ed-grp">
        <button id="ed-undo" type="button" class="ed-btn" disabled title="撤销 (Ctrl+Z)">撤销</button>
        <button id="ed-redo" type="button" class="ed-btn" disabled title="重做 (Ctrl+Shift+Z)">重做</button>
      </div>
      <div class="ed-grp">
        <button id="ed-val-pill" type="button" class="ed-btn" title="点击跳转到下一个问题物体">⚠ 0 / ⛔ 0</button>
      </div>
      <div class="ed-grp">
        <span id="ed-source-badge" style="font-size:11px;color:#5b6d65;padding:0 3px">默认</span>
        <button id="ed-save" type="button" class="ed-btn" title="保存到浏览器 (Ctrl+S)">保存</button>
        <button id="ed-export" type="button" class="ed-btn">导出</button>
        <button id="ed-import" type="button" class="ed-btn">导入</button>
        <input id="ed-import-file" type="file" accept=".json" hidden />
        <button id="ed-reset-all" type="button" class="ed-btn danger" title="清空所有修改">重置</button>
      </div>
    </div>

    <aside id="ed-outliner" class="ed-panel">
      <div class="ed-panel-head">
        <div class="ed-panel-title"><span>场景大纲</span><span id="ed-total-count" style="font-weight:400;font-size:11px">0</span></div>
        <input id="ed-search" class="ed-search" type="search" placeholder="搜索物体 / NPC / 树木…" />
        <div id="ed-cat-filters" class="ed-cat-chips"></div>
      </div>
      <div id="ed-outliner-list" class="ed-scroll"></div>
    </aside>

    <aside id="ed-right" class="ed-panel">
      <div class="ed-tabs" role="tablist">
        <button type="button" data-ed-rtab="inspector" aria-selected="true">属性检查</button>
        <button type="button" data-ed-rtab="library" aria-selected="false">素材库 (L)</button>
      </div>
      <div id="ed-inspector-pane" class="ed-scroll"></div>
      <div id="ed-library-pane" class="ed-scroll" hidden>
        <input id="ed-lib-search" class="ed-search" type="search" placeholder="搜索素材…" />
        <div id="ed-lib-cats" class="ed-cat-chips" style="margin-top:6px"></div>
        <div id="ed-lib-hint" class="ed-note" style="margin-top:6px;display:none"></div>
        <div id="ed-lib-grid" class="ed-lib-grid"></div>
      </div>
    </aside>

    <div id="ed-quick-bar" hidden></div>
    <div id="ed-status-bar">观察者视角 · 左键拖空白转向 · 滚轮前后推进 · WASD 移动 · Q/E 升降 · 双击对焦 · Tab 切鸟瞰</div>
    <div id="ed-drag-badge" hidden></div>
    <div id="ed-marquee" hidden></div>

    <div id="ed-confirm-modal" hidden>
      <div class="ed-modal-card">
        <h4>有未保存的地图修改</h4>
        <p>是否保存当前编辑结果到浏览器后再退出编辑模式？</p>
        <div class="ed-modal-btns">
          <button id="ed-modal-cancel" type="button" class="ed-btn">取消</button>
          <button id="ed-modal-discard" type="button" class="ed-btn danger">放弃并退出</button>
          <button id="ed-modal-save" type="button" class="ed-btn primary">保存并退出</button>
        </div>
      </div>
    </div>
  `;
  doc.body.appendChild(container);

  const el = (id) => doc.getElementById(id);
  const outlinerList = el('ed-outliner-list');
  const inspectorPane = el('ed-inspector-pane');
  const quickBar = el('ed-quick-bar');
  const dragBadge = el('ed-drag-badge');
  const libGrid = el('ed-lib-grid');
  const libCats = el('ed-lib-cats');
  const libSearch = el('ed-lib-search');
  const libHint = el('ed-lib-hint');
  const catFiltersEl = el('ed-cat-filters');
  const searchInput = el('ed-search');
  const collapsedCats = new Set(['tree', 'prop']);
  let activeRightTab = 'inspector';
  let libFilter = '全部';

  function renderCategoryFilters(enabledSet) {
    catFiltersEl.innerHTML = '';
    for (const cat of CATEGORY_ORDER) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `ed-chip${enabledSet.has(cat) ? ' on' : ''}`;
      btn.textContent = CATEGORY_LABELS[cat];
      btn.onclick = () => callbacks.onToggleCategory(cat);
      catFiltersEl.appendChild(btn);
    }
  }

  function renderOutliner(items, selectedIds, enabledSet) {
    const q = searchInput.value.trim().toLowerCase();
    const filtered = items.filter((it) => {
      if (it.hidden && !q) return true;
      if (q) {
        return it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q) || (it.role || '').toLowerCase().includes(q);
      }
      return enabledSet.has(it.category);
    });
    el('ed-total-count').textContent = `${filtered.length} 项`;
    outlinerList.innerHTML = '';

    for (const cat of CATEGORY_ORDER) {
      const groupItems = filtered.filter((it) => !it.deleted && it.category === cat);
      if (!groupItems.length) continue;
      const wrap = doc.createElement('div');
      wrap.className = 'ed-cat-group';
      const isClosed = collapsedCats.has(cat) && !q;
      const hdr = doc.createElement('div');
      hdr.className = 'ed-cat-header';
      hdr.innerHTML = `<span>${isClosed ? '▸' : '▾'} ${CATEGORY_LABELS[cat]} (${groupItems.length})</span>`;
      hdr.onclick = () => {
        if (collapsedCats.has(cat)) collapsedCats.delete(cat);
        else collapsedCats.add(cat);
        renderOutliner(items, selectedIds, enabledSet);
      };
      wrap.appendChild(hdr);

      if (!isClosed) {
        for (const it of groupItems) {
          const row = doc.createElement('div');
          row.className = `ed-item-row${selectedIds.includes(it.id) ? ' selected' : ''}`;
          const hasErr = it.warnings?.some((w) => w.level === 'error');
          const hasWarn = it.warnings?.length > 0;
          const badge = hasErr ? '⛔' : hasWarn ? '⚠' : it.dirty ? '●' : '';
          row.innerHTML = `
            <span class="ed-item-name" title="${it.id}">${it.name}</span>
            ${badge ? `<span style="font-size:11px;color:${hasErr ? '#f87171' : hasWarn ? '#fbbf24' : '#34d399'}">${badge}</span>` : ''}
            <button type="button" class="ed-row-icon" data-act="hide" title="隐藏/显示 (H)">${it.hidden ? '🙈' : '👁'}</button>
            <button type="button" class="ed-row-icon" data-act="lock" title="锁定">${it.locked ? '🔒' : '🔓'}</button>
          `;
          row.onclick = (e) => {
            const act = e.target?.dataset?.act;
            if (act === 'hide') {
              e.stopPropagation();
              callbacks.onToggleHide(it.id);
              return;
            }
            if (act === 'lock') {
              e.stopPropagation();
              callbacks.onToggleLock(it.id);
              return;
            }
            callbacks.onSelectFromOutliner(it.id, e.shiftKey);
          };
          wrap.appendChild(row);
        }
      }
      outlinerList.appendChild(wrap);
    }

    const deletedItems = filtered.filter((it) => it.deleted);
    if (deletedItems.length) {
      const wrap = doc.createElement('div');
      wrap.className = 'ed-cat-group';
      const isClosed = collapsedCats.has('deleted') && !q;
      const hdr = doc.createElement('div');
      hdr.className = 'ed-cat-header';
      hdr.innerHTML = `<span>${isClosed ? '▸' : '▾'} 已删除 (${deletedItems.length})</span>`;
      hdr.onclick = () => {
        if (collapsedCats.has('deleted')) collapsedCats.delete('deleted');
        else collapsedCats.add('deleted');
        renderOutliner(items, selectedIds, enabledSet);
      };
      wrap.appendChild(hdr);
      if (!isClosed) {
        for (const it of deletedItems) {
          const row = doc.createElement('div');
          row.className = 'ed-item-row';
          row.innerHTML = `<span class="ed-item-name">${it.name}</span><button type="button" class="ed-btn" style="height:22px;padding:0 6px;font-size:11px">恢复</button>`;
          row.querySelector('button').onclick = () => callbacks.onRestoreDeleted(it.id);
          wrap.appendChild(row);
        }
      }
      outlinerList.appendChild(wrap);
    }
  }

  function renderQuickBar(selectedItems, toolMode, hideForSpecialMode = false) {
    if (!selectedItems.length || hideForSpecialMode) {
      quickBar.hidden = true;
      return;
    }
    quickBar.hidden = false;
    const label = selectedItems.length === 1 ? selectedItems[0].name : `已选 ${selectedItems.length} 项`;
    quickBar.innerHTML = `
      <span class="ed-qb-name" title="${label}">${label}</span>
      <span class="ed-qb-sep"></span>
      <button type="button" class="ed-btn ed-qb-btn${toolMode === 'translate' ? ' active' : ''}" data-qb-tool="translate" title="移动 (1)">移动</button>
      <button type="button" class="ed-btn ed-qb-btn${toolMode === 'rotate' ? ' active' : ''}" data-qb-tool="rotate" title="旋转 (2)：拖拽物体或青色光环">旋转</button>
      <button type="button" class="ed-btn ed-qb-btn${toolMode === 'scale' ? ' active' : ''}" data-qb-tool="scale" title="缩放 (3)：拖拽物体或粉色光环">缩放</button>
      <span class="ed-qb-sep"></span>
      <button type="button" class="ed-btn ed-qb-btn" data-qb-rot="-15" title="逆时针旋转 15° (快捷键 ,)">↺15°</button>
      <button type="button" class="ed-btn ed-qb-btn" data-qb-rot="15" title="顺时针旋转 15° (快捷键 .)">↻15°</button>
      <button type="button" class="ed-btn ed-qb-btn" data-qb-scale="0.9" title="缩小 10% (快捷键 [)">缩小</button>
      <button type="button" class="ed-btn ed-qb-btn" data-qb-scale="1.1" title="放大 10% (快捷键 ])">放大</button>
      <span class="ed-qb-sep"></span>
      <button type="button" class="ed-btn ed-qb-btn" data-qb-act="frame" title="镜头对焦 (F)">对焦</button>
      <button type="button" class="ed-btn ed-qb-btn danger" data-qb-act="del" title="删除 (Del)">删除</button>
    `;
    for (const b of quickBar.querySelectorAll('[data-qb-tool]')) {
      b.onclick = () => callbacks.onSetTool(b.dataset.qbTool);
    }
    for (const b of quickBar.querySelectorAll('[data-qb-rot]')) {
      b.onclick = () => callbacks.onQuickRotate(Number(b.dataset.qbRot));
    }
    for (const b of quickBar.querySelectorAll('[data-qb-scale]')) {
      b.onclick = () => callbacks.onQuickScaleFactor(Number(b.dataset.qbScale));
    }
    quickBar.querySelector('[data-qb-act="frame"]').onclick = () => callbacks.onFrameSelected();
    quickBar.querySelector('[data-qb-act="del"]').onclick = () => callbacks.onDeleteSelected();
  }

  function renderInspector(selectedItems, isPatrolEditMode) {
    if (!selectedItems.length) {
      inspectorPane.innerHTML = `<div style="padding:18px 8px;color:#5b6d65;font-size:12.5px;line-height:1.7">
        未选中物体。<br/>
        · 点击 3D 物体或左侧大纲选中，<b>双击</b>可快速对焦<br/>
        · 切换到「<b>旋转 2</b>」或「<b>缩放 3</b>」后，可直接拖动物体或手柄调节<br/>
        · 按住 <b>Shift + 左键</b> 框选或多个加选<br/>
        · 切换到「素材库」可点击或拖放新物体进地图
      </div>`;
      return;
    }

    if (selectedItems.length > 1) {
      inspectorPane.innerHTML = `
        <div style="font-size:13.5px;font-weight:700;margin-bottom:8px;color:#263b32">已多选 ${selectedItems.length} 个物体</div>
        <div class="ed-note">多选时可切换「旋转 2 / 缩放 3」直接拖拽，或用下方快捷按钮批量旋转缩放，松手自动各自贴地。</div>
        <div class="ed-section-title">批量旋转</div>
        <div class="ed-preset-row">
          <button type="button" class="ed-mini-btn" data-qrot="-90">-90°</button>
          <button type="button" class="ed-mini-btn" data-qrot="-15">-15°</button>
          <button type="button" class="ed-mini-btn" data-qrot="15">+15°</button>
          <button type="button" class="ed-mini-btn" data-qrot="90">+90°</button>
        </div>
        <div class="ed-section-title">批量缩放</div>
        <div class="ed-preset-row">
          <button type="button" class="ed-mini-btn" data-qscale-mul="0.85">-15%</button>
          <button type="button" class="ed-mini-btn" data-qscale-mul="0.9">-10%</button>
          <button type="button" class="ed-mini-btn" data-qscale-set="1">1×</button>
          <button type="button" class="ed-mini-btn" data-qscale-mul="1.1">+10%</button>
          <button type="button" class="ed-mini-btn" data-qscale-mul="1.18">+18%</button>
        </div>
        <div class="ed-section-title">批量操作</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button id="ed-multi-clear-grass" type="button" class="ed-btn">清理脚下植被</button>
          <button id="ed-multi-reset" type="button" class="ed-btn">重置选中项</button>
          <button id="ed-multi-del" type="button" class="ed-btn danger">批量删除 (Del)</button>
        </div>
      `;
      for (const b of inspectorPane.querySelectorAll('[data-qrot]')) {
        b.onclick = () => callbacks.onQuickRotate(Number(b.dataset.qrot));
      }
      for (const b of inspectorPane.querySelectorAll('[data-qscale-mul]')) {
        b.onclick = () => callbacks.onQuickScaleFactor(Number(b.dataset.qscaleMul));
      }
      for (const b of inspectorPane.querySelectorAll('[data-qscale-set]')) {
        b.onclick = () => callbacks.onQuickSetScale(Number(b.dataset.qscaleSet));
      }
      el('ed-multi-clear-grass').onclick = () => callbacks.onClearGrassUnderSelection();
      el('ed-multi-reset').onclick = () => callbacks.onResetSelected();
      el('ed-multi-del').onclick = () => callbacks.onDeleteSelected();
      return;
    }

    const item = selectedItems[0];
    const movedDist = item.baseSpec ? Math.hypot(item.x - (item.baseSpec.x || 0), item.z - (item.baseSpec.z || 0)) : 0;
    const bldgMovedWarn = item.category === 'building' && movedDist > 1.5;

    let warnHtml = '';
    for (const w of item.warnings || []) {
      warnHtml += `<div class="ed-note${w.level === 'error' ? ' err' : ''}">${w.level === 'error' ? '⛔' : '⚠'} ${w.msg}</div>`;
    }
    if (bldgMovedWarn) {
      warnHtml += `<div class="ed-note">提示：建筑已移动 ${movedDist.toFixed(1)}m，原地形平台与庭院铺装不会跟随。</div>`;
    }

    const yawDeg = normDeg(((item.yaw || 0) * 180) / Math.PI);
    const scaleVal = Math.max(0.2, Math.min(5, item.scale || 1));

    let patrolHtml = '';
    if (item.category === 'npc') {
      const p = item.patrol || { mode: 'none', radius: 0.35, speed: 0.65, loop: 'pingpong', points: [] };
      const pathAllowed = item.canWalk !== false;
      const walkNote = !pathAllowed
        ? '<div class="ed-note">该 NPC 为固定坐姿/栖木/特殊姿态，不支持路径巡逻。</div>'
        : !item.hasNativeWalk
          ? '<div class="ed-note" style="background:#e0f2fe;color:#075985">模型无原生 Walk 剪辑，已自动启用程序步态行走。</div>'
          : '';
      const ptsHtml = (p.points || [])
        .map(
          (pt, idx) => `
          <div class="ed-wp-row">
            <strong>#${idx + 1}</strong>
            <span>(${pt.x.toFixed(1)}, ${pt.z.toFixed(1)})</span>
            <label>停 <input type="number" step="0.5" min="0" max="10" data-wp-wait="${idx}" value="${pt.wait || 0}" />s</label>
            <button type="button" class="ed-row-icon" data-wp-del="${idx}" title="删除路径点">✕</button>
          </div>`,
        )
        .join('');
      patrolHtml = `
        <div class="ed-section-title">NPC 对话与巡逻路径</div>
        <div class="ed-form-row"><span>称呼</span><input id="ed-npc-name" type="text" value="${(item.name || '').replaceAll('"', '&quot;')}" /></div>
        <div class="ed-form-row"><span>首句台词</span><input id="ed-npc-line" type="text" value="${((item.lines || [])[0] || '').replaceAll('"', '&quot;')}" /></div>
        ${walkNote}
        <div class="ed-form-row">
          <span>巡逻模式</span>
          <select id="ed-patrol-mode">
            <option value="none"${p.mode === 'none' ? ' selected' : ''}>静止</option>
            <option value="wander"${p.mode === 'wander' ? ' selected' : ''}>原地徘徊</option>
            <option value="path"${p.mode === 'path' ? ' selected' : ''}${!pathAllowed ? ' disabled' : ''}>路径巡逻</option>
          </select>
        </div>
        ${
          p.mode === 'wander'
            ? `<div class="ed-form-row"><span>徘徊半径</span><input id="ed-patrol-radius" type="number" step="0.1" min="0.1" max="6" value="${p.radius || 0.35}" /></div>`
            : ''
        }
        ${
          p.mode === 'path'
            ? `
            <div class="ed-form-row">
              <span>循环方式</span>
              <select id="ed-patrol-loop">
                <option value="pingpong"${p.loop !== 'loop' ? ' selected' : ''}>往返折返</option>
                <option value="loop"${p.loop === 'loop' ? ' selected' : ''}>闭环循环</option>
              </select>
            </div>
            <div class="ed-form-row"><span>行走速度</span><input id="ed-patrol-speed" type="number" step="0.05" min="0.3" max="1.5" value="${p.speed || 0.65}" /></div>
            <div style="display:flex;gap:6px;margin-bottom:6px">
              <button id="ed-patrol-edit-btn" type="button" class="ed-btn${isPatrolEditMode ? ' active' : ''}" style="flex:1">${isPatrolEditMode ? '完成路径绘制' : '编辑路径（地面点击添点）'}</button>
              <button id="ed-patrol-clear" type="button" class="ed-btn">清空</button>
            </div>
            <div>${ptsHtml || '<div style="font-size:11px;color:#64748b">点击「编辑路径」后在地面点击添加路径点</div>'}</div>`
            : ''
        }
      `;
    }

    inspectorPane.innerHTML = `
      ${warnHtml}
      <div style="font-size:14px;font-weight:700;color:#263b32">${item.name}</div>
      <div style="font-size:11px;color:#64748b;margin-bottom:10px">${CATEGORY_LABELS[item.category] || item.category} · ${item.id}</div>

      <div class="ed-xform-card">
        <div class="ed-xform-head">
          <span>旋转朝向</span>
          <div class="ed-xform-num"><input id="ed-inp-yaw" type="number" step="5" value="${yawDeg.toFixed(1)}" /><span>°</span></div>
        </div>
        <input id="ed-rng-yaw" class="ed-slider" type="range" min="-180" max="180" step="1" value="${yawDeg.toFixed(1)}" />
        <div class="ed-preset-row">
          <button type="button" class="ed-mini-btn" data-qrot="-90">-90°</button>
          <button type="button" class="ed-mini-btn" data-qrot="-15">-15°</button>
          <button type="button" class="ed-mini-btn" data-qyaw-set="0">0°</button>
          <button type="button" class="ed-mini-btn" data-qrot="15">+15°</button>
          <button type="button" class="ed-mini-btn" data-qrot="90">+90°</button>
        </div>
      </div>

      <div class="ed-xform-card">
        <div class="ed-xform-head">
          <span>大小缩放</span>
          <div class="ed-xform-num"><input id="ed-inp-scale" type="number" step="0.05" min="0.2" max="5" value="${scaleVal.toFixed(2)}" /><span>×</span></div>
        </div>
        <input id="ed-rng-scale" class="ed-slider" type="range" min="0.2" max="5" step="0.02" value="${scaleVal.toFixed(2)}" />
        <div class="ed-preset-row">
          <button type="button" class="ed-mini-btn" data-qscale-set="0.5">0.5×</button>
          <button type="button" class="ed-mini-btn" data-qscale-mul="0.9">-10%</button>
          <button type="button" class="ed-mini-btn" data-qscale-set="1">1×</button>
          <button type="button" class="ed-mini-btn" data-qscale-mul="1.1">+10%</button>
          <button type="button" class="ed-mini-btn" data-qscale-set="2">2×</button>
        </div>
      </div>

      <div class="ed-section-title">位置与贴地</div>
      <div class="ed-form-row"><span>X (东西)</span><input id="ed-inp-x" type="number" step="0.1" value="${item.x.toFixed(2)}" /></div>
      <div class="ed-form-row"><span>Z (南北)</span><input id="ed-inp-z" type="number" step="0.1" value="${item.z.toFixed(2)}" /></div>
      <div class="ed-form-row"><span>高度偏移</span><input id="ed-inp-elev" type="number" step="0.02" value="${(item.elevOff || 0).toFixed(2)}" /></div>
      <div class="ed-form-row"><span>贴地规则</span>
        <div style="display:flex;gap:10px;align-items:center">
          <label><input id="ed-chk-ground" type="checkbox" ${item.groundLocked !== false ? 'checked' : ''} /> 贴地</label>
          <label><input id="ed-chk-water" type="checkbox" ${item.onWater ? 'checked' : ''} /> 贴水</label>
        </div>
      </div>
      ${patrolHtml}
      <div class="ed-section-title">快捷操作</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button id="ed-btn-frame" type="button" class="ed-btn">对焦 F</button>
        <button id="ed-btn-dup" type="button" class="ed-btn">复制 Ctrl+D</button>
        <button id="ed-btn-clean-grass" type="button" class="ed-btn">清理脚下植被</button>
        ${item.isAdded ? '' : '<button id="ed-btn-reset" type="button" class="ed-btn">重置默认</button>'}
        <button id="ed-btn-del" type="button" class="ed-btn danger">删除 Del</button>
      </div>
    `;

    const bindNum = (domId, applyFn) => {
      const inp = el(domId);
      if (!inp) return;
      inp.onchange = () => {
        const val = parseFloat(inp.value);
        if (Number.isFinite(val)) applyFn(val);
      };
    };
    bindNum('ed-inp-x', (v) => callbacks.onNumericEdit(item.id, { x: v }));
    bindNum('ed-inp-z', (v) => callbacks.onNumericEdit(item.id, { z: v }));
    bindNum('ed-inp-yaw', (v) => callbacks.onNumericEdit(item.id, { yaw: (v * Math.PI) / 180 }));
    bindNum('ed-inp-scale', (v) => callbacks.onNumericEdit(item.id, { scale: Math.max(0.2, Math.min(5, v)) }));
    bindNum('ed-inp-elev', (v) => callbacks.onNumericEdit(item.id, { elevOff: v }));

    // Live interactive sliders (60fps visual preview + single Undo commit on release)
    const yawRng = el('ed-rng-yaw');
    const yawInp = el('ed-inp-yaw');
    if (yawRng) {
      yawRng.onpointerdown = () => callbacks.onSliderStart(item.id);
      yawRng.oninput = () => {
        const deg = parseFloat(yawRng.value);
        if (!Number.isFinite(deg)) return;
        if (yawInp) yawInp.value = deg.toFixed(1);
        callbacks.onSliderLive(item.id, { yaw: (deg * Math.PI) / 180 });
      };
      yawRng.onchange = () => callbacks.onSliderCommit(item.id, '旋转物体');
    }

    const scaleRng = el('ed-rng-scale');
    const scaleInp = el('ed-inp-scale');
    if (scaleRng) {
      scaleRng.onpointerdown = () => callbacks.onSliderStart(item.id);
      scaleRng.oninput = () => {
        const sc = Math.max(0.2, Math.min(5, parseFloat(scaleRng.value)));
        if (!Number.isFinite(sc)) return;
        if (scaleInp) scaleInp.value = sc.toFixed(2);
        callbacks.onSliderLive(item.id, { scale: sc });
      };
      scaleRng.onchange = () => callbacks.onSliderCommit(item.id, '缩放物体');
    }

    for (const b of inspectorPane.querySelectorAll('[data-qrot]')) {
      b.onclick = () => callbacks.onQuickRotate(Number(b.dataset.qrot));
    }
    for (const b of inspectorPane.querySelectorAll('[data-qyaw-set]')) {
      b.onclick = () => callbacks.onQuickSetYaw(Number(b.dataset.qyawSet));
    }
    for (const b of inspectorPane.querySelectorAll('[data-qscale-mul]')) {
      b.onclick = () => callbacks.onQuickScaleFactor(Number(b.dataset.qscaleMul));
    }
    for (const b of inspectorPane.querySelectorAll('[data-qscale-set]')) {
      b.onclick = () => callbacks.onQuickSetScale(Number(b.dataset.qscaleSet));
    }

    el('ed-chk-ground').onchange = (e) => callbacks.onNumericEdit(item.id, { groundLocked: e.target.checked });
    el('ed-chk-water').onchange = (e) => callbacks.onNumericEdit(item.id, { onWater: e.target.checked });

    el('ed-btn-frame').onclick = () => callbacks.onFrameSelected();
    el('ed-btn-dup').onclick = () => callbacks.onDuplicateSelected();
    el('ed-btn-clean-grass').onclick = () => callbacks.onClearGrassUnderSelection();
    el('ed-btn-reset')?.addEventListener('click', () => callbacks.onResetSelected());
    el('ed-btn-del').onclick = () => callbacks.onDeleteSelected();

    if (item.category === 'npc') {
      el('ed-npc-name')?.addEventListener('change', (e) => callbacks.onNumericEdit(item.id, { name: e.target.value }));
      el('ed-npc-line')?.addEventListener('change', (e) => {
        const lines = [...(item.lines || [])];
        lines[0] = e.target.value;
        callbacks.onNumericEdit(item.id, { lines });
      });
      el('ed-patrol-mode')?.addEventListener('change', (e) => {
        const nextPatrol = { ...(item.patrol || { radius: 0.35, speed: 0.65, loop: 'pingpong', points: [] }), mode: e.target.value };
        if (nextPatrol.mode === 'path' && (!nextPatrol.points || !nextPatrol.points.length)) {
          nextPatrol.points = [{ x: Number(item.x.toFixed(2)), z: Number(item.z.toFixed(2)), wait: 2 }];
        }
        callbacks.onPatrolChange(item.id, nextPatrol);
      });
      el('ed-patrol-radius')?.addEventListener('change', (e) => {
        const nextPatrol = { ...(item.patrol || {}), radius: Math.max(0.1, Number(e.target.value) || 0.35) };
        callbacks.onPatrolChange(item.id, nextPatrol);
      });
      el('ed-patrol-loop')?.addEventListener('change', (e) => {
        const nextPatrol = { ...(item.patrol || {}), loop: e.target.value };
        callbacks.onPatrolChange(item.id, nextPatrol);
      });
      el('ed-patrol-speed')?.addEventListener('change', (e) => {
        const nextPatrol = { ...(item.patrol || {}), speed: Math.max(0.3, Math.min(1.5, Number(e.target.value) || 0.65)) };
        callbacks.onPatrolChange(item.id, nextPatrol);
      });
      el('ed-patrol-edit-btn')?.addEventListener('click', () => callbacks.onTogglePatrolDraw(item.id));
      el('ed-patrol-clear')?.addEventListener('click', () => {
        callbacks.onPatrolChange(item.id, { ...(item.patrol || {}), points: [] });
      });
      for (const wpInp of inspectorPane.querySelectorAll('[data-wp-wait]')) {
        wpInp.onchange = (e) => {
          const idx = Number(e.target.dataset.wpWait);
          const pts = (item.patrol.points || []).map((pt, j) => (j === idx ? { ...pt, wait: Math.max(0, Number(e.target.value) || 0) } : pt));
          callbacks.onPatrolChange(item.id, { ...item.patrol, points: pts });
        };
      }
      for (const delBtn of inspectorPane.querySelectorAll('[data-wp-del]')) {
        delBtn.onclick = (e) => {
          const idx = Number(e.target.dataset.wpDel);
          const pts = (item.patrol.points || []).filter((_, j) => j !== idx);
          callbacks.onPatrolChange(item.id, { ...item.patrol, points: pts });
        };
      }
    }
  }

  function renderLibrary(placingTemplate, renderThumbFn) {
    const groups = ['全部', '组件', '道具', '树木', '动物', '木船', 'NPC'];
    libCats.innerHTML = '';
    for (const g of groups) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = `ed-chip${libFilter === g ? ' on' : ''}`;
      b.textContent = g;
      b.onclick = () => {
        libFilter = g;
        renderLibrary(placingTemplate, renderThumbFn);
      };
      libCats.appendChild(b);
    }

    if (placingTemplate) {
      libHint.style.display = 'block';
      libHint.textContent = `放置模式：「${placingTemplate.label}」— 点击地面或水面连续摆放（Esc 结束）`;
    } else {
      libHint.style.display = 'none';
    }

    const q = libSearch.value.trim().toLowerCase();
    libGrid.innerHTML = '';
    for (const tpl of LIBRARY_CATALOG) {
      if (libFilter !== '全部' && tpl.group !== libFilter) continue;
      if (q && !tpl.label.toLowerCase().includes(q) && !tpl.assetKey.toLowerCase().includes(q)) continue;
      const card = doc.createElement('div');
      card.className = `ed-lib-card${placingTemplate?.assetKey === tpl.assetKey && placingTemplate?.category === tpl.category ? ' placing' : ''}`;
      card.draggable = true;
      const thumbUrl = renderThumbFn?.(tpl);
      card.innerHTML = `
        <div class="ed-lib-thumb">${thumbUrl ? `<img src="${thumbUrl}" alt="" />` : `<span>${tpl.icon}</span>`}</div>
        <span>${tpl.label}</span>
      `;
      card.ondragstart = (ev) => {
        ev.dataTransfer?.setData('application/x-jinlin-asset', JSON.stringify(tpl));
      };
      card.onclick = () => callbacks.onPickLibraryTemplate(tpl);
      libGrid.appendChild(card);
    }
  }

  // Bind static UI controls
  el('ed-exit').onclick = () => callbacks.onRequestExit();
  for (const b of container.querySelectorAll('[data-ed-tool]')) {
    b.onclick = () => callbacks.onSetTool(b.dataset.edTool);
  }
  el('ed-cam-toggle').onclick = () => callbacks.onToggleCamera();
  el('ed-cam-zoom-in').onclick = () => callbacks.onZoomStep(1);
  el('ed-cam-zoom-out').onclick = () => callbacks.onZoomStep(-1);
  el('ed-cam-north').onclick = () => callbacks.onResetNorth();
  el('ed-bird-tilt').onclick = () => callbacks.onToggleBirdTilt();
  el('ed-obs-speed').onchange = (e) => callbacks.onSetFlySpeed(Number(e.target.value));
  el('ed-overlay-btn').onclick = () => callbacks.onToggleOverlay();
  el('ed-view-jump').onchange = (e) => {
    if (e.target.value) callbacks.onJumpView(e.target.value);
    e.target.value = '';
  };
  el('ed-grid-snap').onchange = (e) => callbacks.onSetGridSnap(e.target.value);
  el('ed-patrol-preview').onclick = () => callbacks.onTogglePatrolPreview();
  el('ed-brush-mode').onchange = (e) => {
    el('ed-brush-density-wrap').hidden = e.target.value !== 'regrow';
    callbacks.onSetBrushMode(e.target.value);
  };
  el('ed-brush-radius').oninput = (e) => callbacks.onSetBrushRadius(e.target.value);
  el('ed-brush-density').oninput = (e) => callbacks.onSetBrushDensity(e.target.value);
  el('ed-undo').onclick = () => callbacks.onUndo();
  el('ed-redo').onclick = () => callbacks.onRedo();
  el('ed-val-pill').onclick = () => callbacks.onCycleValidation();
  el('ed-save').onclick = () => callbacks.onSave();
  el('ed-export').onclick = () => callbacks.onExport();
  el('ed-import').onclick = () => el('ed-import-file').click();
  el('ed-import-file').onchange = async (e) => {
    const f = e.target.files?.[0];
    if (f) await callbacks.onImport(await f.text(), f.name);
    e.target.value = '';
  };
  el('ed-reset-all').onclick = () => callbacks.onResetAll();

  searchInput.oninput = () => callbacks.onOutlinerFilterChange();
  libSearch.oninput = () => callbacks.onLibrarySearchChange();

  for (const tBtn of container.querySelectorAll('[data-ed-rtab]')) {
    tBtn.onclick = () => switchRightTab(tBtn.dataset.edRtab);
  }
  function switchRightTab(tab) {
    activeRightTab = tab;
    for (const b of container.querySelectorAll('[data-ed-rtab]')) {
      b.setAttribute('aria-selected', String(b.dataset.edRtab === tab));
    }
    el('ed-inspector-pane').hidden = tab !== 'inspector';
    el('ed-library-pane').hidden = tab !== 'library';
    if (tab === 'library') callbacks.onLibraryOpen();
  }

  el('ed-modal-cancel').onclick = () => { el('ed-confirm-modal').hidden = true; };
  el('ed-modal-discard').onclick = () => { el('ed-confirm-modal').hidden = true; callbacks.onConfirmExit(false); };
  el('ed-modal-save').onclick = () => { el('ed-confirm-modal').hidden = true; callbacks.onConfirmExit(true); };

  return {
    container,
    setVisible(v) { container.hidden = !v; },
    switchRightTab,
    get activeRightTab() { return activeRightTab; },
    renderCategoryFilters,
    renderOutliner,
    renderInspector,
    renderQuickBar,
    renderLibrary,
    setToolUI(tool) {
      for (const b of container.querySelectorAll('[data-ed-tool]')) {
        b.classList.toggle('active', b.dataset.edTool === tool);
      }
      el('ed-brush-bar').hidden = tool !== 'brush';
    },
    setCameraUI(mode, overlayOn, birdTilted = true, flySpeed = 22) {
      const isBird = mode === 'birdseye';
      el('ed-cam-toggle').textContent = isBird ? '鸟瞰视角' : '观察者视角';
      el('ed-overlay-btn').classList.toggle('active', Boolean(overlayOn));
      const tiltBtn = el('ed-bird-tilt');
      tiltBtn.hidden = !isBird;
      tiltBtn.textContent = birdTilted ? '斜俯' : '正俯';
      tiltBtn.classList.toggle('active', !birdTilted);
      const spdSel = el('ed-obs-speed');
      spdSel.hidden = isBird;
      if (!isBird) {
        const match = flySpeed <= 14 ? '10' : flySpeed >= 34 ? '44' : '22';
        spdSel.value = match;
      }
      el('ed-status-bar').textContent = isBird
        ? '鸟瞰视角 · 左键拖空白平移 · 右键/Alt旋转俯仰 · 滚轮定点缩放 · 双击对焦 · Shift+左键框选 · Tab 切观察者'
        : '观察者视角 · 左键/右键拖空白环顾 · 滚轮前后推进 · 中键/空格+拖拽平移 · WASD飞行 · Q/E升降 · 双击对焦 · Tab 切鸟瞰';
    },
    setPatrolPreviewUI(on) {
      el('ed-patrol-preview').setAttribute('aria-pressed', String(Boolean(on)));
    },
    setHistoryUI(canUndo, canRedo) {
      el('ed-undo').disabled = !canUndo;
      el('ed-redo').disabled = !canRedo;
    },
    setValidationUI(warnings, errors) {
      const btn = el('ed-val-pill');
      btn.textContent = `⚠ ${warnings} / ⛔ ${errors}`;
      btn.style.color = errors > 0 ? '#b91c1c' : warnings > 0 ? '#b45309' : '#15803d';
    },
    setSourceLabel(sourceType, dirty) {
      const map = { default: '默认', builtin: '内置', local: '本地' };
      el('ed-source-badge').textContent = `${map[sourceType] || sourceType}${dirty ? '*' : ''}`;
    },
    setBrushRadiusSlider(r) {
      el('ed-brush-radius').value = String(r);
    },
    setDragBadge(text, clientX, clientY, visible) {
      if (!visible) {
        dragBadge.hidden = true;
        return;
      }
      dragBadge.hidden = false;
      dragBadge.textContent = text;
      dragBadge.style.left = Math.min(window.innerWidth - 190, Math.max(12, clientX + 16)) + 'px';
      dragBadge.style.top = Math.max(56, clientY - 34) + 'px';
    },
    setMarqueeRect(x0, y0, x1, y1, show) {
      const m = el('ed-marquee');
      if (!show) { m.hidden = true; return; }
      m.hidden = false;
      m.style.left = Math.min(x0, x1) + 'px';
      m.style.top = Math.min(y0, y1) + 'px';
      m.style.width = Math.abs(x1 - x0) + 'px';
      m.style.height = Math.abs(y1 - y0) + 'px';
    },
    showExitConfirm() {
      el('ed-confirm-modal').hidden = false;
    },
  };
}
