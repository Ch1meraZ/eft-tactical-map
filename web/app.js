/* EFT // TACTICAL MAP — local companion UI */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };

  const ICONS = {
    exit: '<svg viewBox="0 0 24 24"><path d="M10 3H4v18h6v-2H6V5h4V3Zm3.3 3.3 5.7 5.7-5.7 5.7-1.4-1.4 3.3-3.3H8v-2h7.2l-3.3-3.3 1.4-1.4Z"/></svg>',
    transit: '<svg viewBox="0 0 24 24"><path d="m7 3 7 7H9v4H4v8H2V12h5V3h0Zm10 2 5 5-5 5-1.4-1.4 2.6-2.6H11V9h7.2l-2.6-2.6L17 5Z"/></svg>',
    player: '<svg viewBox="0 0 24 24"><path d="M12 2 21 21l-9-4.3L3 21 12 2Z" fill="#ffb347" stroke="#2b1c06" stroke-width="1.2"/></svg>'
  };

  const S = {
    boot: null,
    maps: [],
    mapById: {},
    extracts: {},
    labels: {},
    map: null,
    floor: null,
    view: { x: 0, y: 0, zoom: 1 },
    fitZoom: 1,
    svgRoot: null,
    position: null,
    drawings: [],
    activeStroke: null,
    drawing: false,
    panning: false,
    panStart: null,
    tool: 'pen',
    penColor: store.get('eft.penColor', '#ffb347'),
    penWidth: Number(store.get('eft.penWidth', 3)),
    autoMap: store.get('eft.autoMap', true),
    autoFloor: store.get('eft.autoFloor', true),
    autoDeleteScreenshots: false,
    showExtracts: store.get('eft.showExtracts', true),
    showLabels: store.get('eft.showLabels', false),
    showTeam: store.get('eft.showTeam', false),
    author: store.get('eft.author', null),
    playerId: store.get('eft.playerId', null),
    nickname: store.get('eft.nickname', '干员'),
    myColor: store.get('eft.myColor', '#ffb347'),
    lastFloorByMap: store.get('eft.lastFloorByMap', {}),
    lastSeq: 0,
    lastShotName: null,
    mapLoadToken: 0,
    team: [],
    renderQueued: false,
    logMapId: null
  };

  if (!S.author) { S.author = 'ink-' + Math.random().toString(36).slice(2, 10); store.set('eft.author', S.author); }
  if (!S.playerId) { S.playerId = 'op-' + Math.random().toString(36).slice(2, 12); store.set('eft.playerId', S.playerId); }

  const dom = {
    viewport: $('#viewport'), stage: $('#mapStage'), canvas: $('#drawCanvas'),
    markers: $('#markerLayer'), labels: $('#labelLayer'), interaction: $('#interaction'),
    mapList: $('#mapList'), floorBar: $('#floorBar'), toast: $('#toast'),
    loading: $('#loading'), empty: $('#emptyOverlay'),
    mapName: $('#mapName'), mapNameEn: $('#mapNameEn'), floorName: $('#floorName'),
    autoBadge: $('#autoBadge'),
    posCard: $('#positionCard'), posMap: $('#posMap'), posFloor: $('#posFloor'),
    posX: $('#posX'), posY: $('#posY'), posZ: $('#posZ'), posTime: $('#posTime'),
    posFov: $('#posFov'), historyList: $('#historyList'), extractList: $('#extractList'),
    extractCount: $('#extractCount'), teamList: $('#teamList'), teamCount: $('#teamCount'),
    watcherDot: $('#watcherDot'), watcherText: $('#watcherText'), watcherSub: $('#watcherSub'),
    logDot: $('#logDot'), logStatus: $('#logStatus'), watcherStatus: $('#watcherStatus'),
    dataStamp: $('#dataStamp'), serverStamp: $('#serverStamp'),
    pathNote: $('#pathNote'),
    coord: $('#coordReadout'), zoomText: $('#zoomText'), shareState: $('#shareState'),
    nickname: $('#nickname'), myColorDot: $('#myColorDot'), help: $('#helpModal'),
    settings: $('#settingsModal'), settingsShots: $('#settingsShots'), settingsLogs: $('#settingsLogs'),
    settingsShotsInfo: $('#settingsShotsInfo'), settingsLogsInfo: $('#settingsLogsInfo'),
    saveSettings: $('#saveSettings'), autoDeleteToggle: $('#autoDeleteToggle'),
    discoverBtn: $('#discoverBtn'), discoverInfo: $('#discoverInfo'),
    cleanupShotsInfo: $('#cleanupShotsInfo'), cleanupLogsInfo: $('#cleanupLogsInfo'),
    cleanShotsBtn: $('#cleanShotsBtn'), cleanLogsBtn: $('#cleanLogsBtn')
  };

  // ------------------------------------------------------------------ utils
  function toast(msg, type = '', ms = 3200) {
    dom.toast.textContent = msg;
    dom.toast.className = 'toast' + (type ? ' ' + type : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => dom.toast.classList.add('hidden'), ms);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function worldToPixel(x, z, cfg = S.map) {
    if (!cfg) return { x: 0, y: 0 };
    const [sx, ox, sz, oz] = cfg.transform;
    const rad = (cfg.rotation || 0) * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const rx = x * c - z * s;
    const rz = x * s + z * c;
    return { x: sx * rx + ox, y: sz * rz + oz };
  }

  function pixelToWorld(px, py, cfg = S.map) {
    if (!cfg) return { x: 0, z: 0 };
    const [sx, ox, sz, oz] = cfg.transform;
    const rad = (cfg.rotation || 0) * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const rx = (px - ox) / sx;
    const rz = (py - oz) / sz;
    return { x: rx * c + rz * s, z: -rx * s + rz * c };
  }

  function toScreen(px, py) {
    return { x: px * S.view.zoom + S.view.x, y: py * S.view.zoom + S.view.y };
  }

  function viewportSize() {
    const r = dom.viewport.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }

  function fitMap(animate = false) {
    if (!S.map) return;
    const { w, h } = viewportSize();
    const pad = 34;
    const c = S.map.content || [0, 0, S.map.width, S.map.height];
    const cw = Math.max(20, c[2] - c[0]);
    const ch = Math.max(20, c[3] - c[1]);
    const z = clamp(Math.min((w - pad * 2) / cw, (h - pad * 2) / ch), 0.02, 12);
    S.fitZoom = z;
    S.view.zoom = z;
    S.view.x = w / 2 - ((c[0] + c[2]) / 2) * z;
    S.view.y = h / 2 - ((c[1] + c[3]) / 2) * z;
    applyView();
  }

  function setView(zoom, x, y) {
    S.view.zoom = clamp(zoom, 0.02, 14);
    S.view.x = x;
    S.view.y = y;
    applyView();
  }

  function applyView() {
    if (!S.map) return;
    dom.stage.style.transform = `translate(${S.view.x}px, ${S.view.y}px) scale(${S.view.zoom})`;
    dom.zoomText.textContent = Math.round(S.view.zoom * 100) + '%';
    scheduleRender();
  }

  function scheduleRender() {
    if (S.renderQueued) return;
    S.renderQueued = true;
    requestAnimationFrame(() => {
      S.renderQueued = false;
      drawCanvas();
      positionMarkers();
    });
  }

  function focusWorld(x, z, targetZoom = null, animate = false) {
    if (!S.map) return;
    const p = worldToPixel(x, z);
    const z2 = clamp(targetZoom ?? Math.max(S.fitZoom * 1.05, 0.45), 0.05, 9);
    const { w, h } = viewportSize();
    setView(z2, w / 2 - p.x * z2, h / 2 - p.y * z2);
  }

  function currentFloor() {
    return S.map?.floors.find(f => f.name === S.floor) || S.map?.floors[0];
  }

  function floorBy(name) {
    return S.map?.floors.find(f => f.name === name) || null;
  }

  // --------------------------------------------------------------- map list
  function renderMapList() {
    const q = ($('#mapSearch').value || '').trim().toLowerCase();
    const order = S.maps;
    dom.mapList.innerHTML = '';
    let n = 0;
    for (const m of order) {
      if (q && !(m.name + ' ' + m.nameEn + ' ' + m.id).toLowerCase().includes(q)) continue;
      n++;
      const btn = document.createElement('button');
      btn.className = 'map-item' + (S.map?.id === m.id ? ' active' : '');
      btn.dataset.map = m.id;
      const code = m.code || (m.nameEn || m.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
      btn.innerHTML = `<span class="code">${esc(code)}</span><span class="nm">${esc(m.name)}</span>` +
        (S.logMapId === m.id ? '<span class="hot" title="日志中的当前地图"></span>' : '') +
        `<span class="badge">${m.extractCount || 0}</span>`;
      btn.onclick = () => selectMap(m.id, { manual: true });
      dom.mapList.appendChild(btn);
    }
    $('#mapCount').textContent = `${n}/${S.dataset?.expectedMaps || S.maps.length} MAPS`;
  }

  function renderFloorBar() {
    if (!S.map) { dom.floorBar.innerHTML = ''; return; }
    const base = S.map.floors[0];
    let html = `<span class="floor-label">LEVEL</span>`;
    for (const f of S.map.floors) {
      const active = f.name === S.floor;
      const noArt = !f.base && !f.art && !f.image;
      html += `<button class="floor-btn${active ? ' active' : ''}${noArt ? ' no-art' : ''}" data-floor="${esc(f.name)}" title="${noArt ? '此层无独立底图，使用地面层地图' : esc(f.name)}">` +
        `<span class="art-dot"></span>${esc(f.nameCn || f.name)}</button>`;
    }
    if (S.autoFloor) html += `<span class="floor-auto-note">AUTO-FLOOR · Y 坐标</span>`;
    dom.floorBar.innerHTML = html;
    $$('.floor-btn', dom.floorBar).forEach(b => {
      b.onclick = () => selectFloor(b.dataset.floor, { manual: true });
    });
  }

  // --------------------------------------------------------------- artwork
  async function selectMap(mapId, opts = {}) {
    const cfg = S.mapById[mapId];
    if (!cfg) return;
    if (S.map?.id === mapId) {
      if (opts.floor) selectFloor(opts.floor, opts);
      return;
    }
    const token = ++S.mapLoadToken;
    S.map = cfg;
    S.floor = null;
    S.svgRoot = null;
    S.tileBase = null;
    S.tileFloor = null;
    store.set('eft.lastMap', mapId);
    dom.loading.classList.remove('hidden');
    dom.stage.innerHTML = '';
    dom.markers.innerHTML = '';
    dom.labels.innerHTML = '';
    S.drawings = [];
    S.activeStroke = null;
    updateHeader();
    renderMapList();

    try {
      if ((cfg.kind === 'svg' || cfg.image.endsWith('.svg'))) {
        const res = await fetch(cfg.image, { cache: 'force-cache' });
        if (!res.ok) throw new Error('地图底图加载失败');
        const text = await res.text();
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        if (doc.querySelector('parsererror')) throw new Error('SVG 解析失败');
        const root = document.importNode(doc.documentElement, true);
        root.setAttribute('width', cfg.width);
        root.setAttribute('height', cfg.height);
        root.style.width = cfg.width + 'px';
        root.style.height = cfg.height + 'px';
        root.style.display = 'block';
        if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${cfg.width} ${cfg.height}`);
        root.classList.add('map-svg');
        dom.stage.appendChild(root);
        S.svgRoot = root;
      } else {
        const stack = document.createElement('div');
        stack.className = 'tile-stack';
        stack.style.width = cfg.width + 'px';
        stack.style.height = cfg.height + 'px';
        const baseImg = document.createElement('img');
        baseImg.className = 'map-image tile-base';
        baseImg.draggable = false;
        baseImg.alt = cfg.name + ' base';
        baseImg.style.width = cfg.width + 'px';
        baseImg.style.height = cfg.height + 'px';
        baseImg.src = cfg.image;
        const floorImg = document.createElement('img');
        floorImg.className = 'map-image tile-floor';
        floorImg.draggable = false;
        floorImg.alt = cfg.name + ' floor';
        floorImg.style.width = cfg.width + 'px';
        floorImg.style.height = cfg.height + 'px';
        floorImg.style.display = 'none';
        stack.appendChild(baseImg);
        stack.appendChild(floorImg);
        await new Promise((resolve, reject) => {
          baseImg.onload = resolve;
          baseImg.onerror = () => reject(new Error('地图底图加载失败'));
          if (baseImg.complete && baseImg.naturalWidth) resolve();
        });
        if (token !== S.mapLoadToken) return;
        dom.stage.appendChild(stack);
        S.tileBase = baseImg;
        S.tileFloor = floorImg;
      }
    } catch (err) {
      if (token !== S.mapLoadToken) return;
      dom.loading.classList.add('hidden');
      dom.empty.classList.remove('hidden');
      dom.empty.innerHTML = `<b>地图加载失败</b>${esc(err.message)}<br>请检查 data/images 是否完整。`;
      toast(err.message, 'err', 6000);
      return;
    }
    if (token !== S.mapLoadToken) return;
    dom.loading.classList.add('hidden');
    dom.empty.classList.add('hidden');

    const targetFloor = (opts.floor && floorBy(opts.floor)?.name) ||
      (S.autoFloor && S.position?.mapId === mapId && S.position.floor && floorBy(S.position.floor)?.name) ||
      (floorBy(S.lastFloorByMap[mapId] || '')?.name) ||
      cfg.floors[0].name;
    applyFloor(targetFloor, { skipLoad: true });
    fitMap();
    if (S.position?.mapId === mapId && S.position.coords) {
      S.position.floor = S.position.floor || targetFloor;
      setTimeout(() => focusWorld(S.position.x, S.position.z), 30);
    }
    await loadDrawings();
    updateHeader();
    updatePositionPanel();
    renderExtracts();
    renderLabels();
    renderTeam();
  }

  function applyFloor(floorName, opts = {}) {
    if (!S.map) return;
    const floor = floorBy(floorName) || S.map.floors[0];
    S.floor = floor.name;
    S.lastFloorByMap[S.map.id] = S.floor;
    store.set('eft.lastFloorByMap', S.lastFloorByMap);
    if (S.svgRoot) {
      const base = S.map.baseArt;
      const art = floor.base ? base : (floor.art || base);
      const groups = [...S.svgRoot.children].filter(el => el.tagName && el.tagName.toLowerCase() === 'g');
      const ids = new Set(groups.map(g => g.id).filter(Boolean));
      if (groups.length) {
        for (const g of groups) {
          let show;
          if (ids.size && base) {
            show = g.id === base || g.id === art;
          } else {
            show = !g.id || g.id === art;
          }
          g.style.display = show ? '' : 'none';
        }
      }
    }
    if ((S.map.kind === 'tiles' || S.map.mime === 'image/png')) {
      if (S.tileBase) {
        const src = floor.base ? S.map.image : (floor.image || S.map.image);
        if (S.tileBase.getAttribute('src') !== src) S.tileBase.src = src;
        if (S.tileFloor) {
          const fsrc = floor.image || S.map.image;
          if (S.tileFloor.getAttribute('src') !== fsrc) S.tileFloor.src = fsrc;
          S.tileFloor.style.display = floor.base ? 'none' : 'block';
          S.tileBase.style.opacity = floor.base ? '1' : '0.9';
        }
      }
    }
    renderFloorBar();
    updateHeader();
    updatePositionPanel();
    renderExtracts();
    renderLabels();
    positionMarkers();
    loadDrawings();
  }

  function selectFloor(floorName, opts = {}) {
    if (!S.map || !floorBy(floorName)) return;
    if (opts.manual) {
      S.autoFloor = false;
      store.set('eft.autoFloor', false);
      syncToggles();
      toast('已手动选择楼层；自动分层已关闭，可再次点击顶部开关恢复。');
    }
    S.positionForDisplay = null;
    applyFloor(floorName);
  }

  async function selectMapManual(mapId) {
    const cfg = S.mapById[mapId];
    if (!cfg) return;
    await selectMap(mapId, { manual: true, floor: null });
    if (S.position?.mapId !== mapId) {
      // keep last manual floor if it exists on the new map
      const keep = floorBy(S.floor)?.name;
      if (!keep) applyFloor(cfg.floors[0].name);
    }
  }

  // --------------------------------------------------------------- draws
  function resizeCanvas() {
    const { w, h } = viewportSize();
    const dpr = window.devicePixelRatio || 1;
    dom.canvas.width = Math.max(1, Math.round(w * dpr));
    dom.canvas.height = Math.max(1, Math.round(h * dpr));
    dom.canvas.style.width = w + 'px';
    dom.canvas.style.height = h + 'px';
  }

  function drawPath(ctx, pts, color, width) {
    if (!pts || !pts.length) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(0.8, width * clamp(S.view.zoom, 0.55, 2.2));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 2;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const ctx = dom.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
    for (const st of S.drawings) {
      if (!st.points || st.points.length === 0) continue;
      const pts = st.points.map(p => toScreen(p[0], p[1]));
      drawPath(ctx, pts, st.color || '#ffb347', st.width || 3);
    }
    if (S.activeStroke) {
      const pts = S.activeStroke.points.map(p => toScreen(p[0], p[1]));
      drawPath(ctx, pts, S.activeStroke.color, S.activeStroke.width);
    }
  }

  async function loadDrawings() {
    if (!S.map || !S.floor) return;
    try {
      const d = await api(`/api/drawings?map_id=${encodeURIComponent(S.map.id)}&floor=${encodeURIComponent(S.floor)}`);
      S.drawings = d.drawings || [];
    } catch (e) {
      S.drawings = [];
      toast('笔迹加载失败：' + e.message, 'err');
    }
    drawCanvas();
  }

  async function persistStrokes(strokes, deletedIds = []) {
    if (!S.map) return;
    try {
      await api('/api/drawings/batch', {
        method: 'POST',
        body: JSON.stringify({
          mapId: S.map.id, floor: S.floor, author: S.author,
          strokes, deletedIds
        })
      });
    } catch (e) {
      toast('笔迹保存失败：' + e.message, 'err', 5000);
    }
  }

  // --------------------------------------------------------------- render
  function updateHeader() {
    if (!S.map) return;
    dom.mapName.textContent = S.map.name;
    dom.mapNameEn.textContent = (S.map.nameEn || S.map.id).toUpperCase();
    const f = currentFloor();
    dom.floorName.textContent = f?.nameCn || S.floor || '';
    dom.autoBadge.textContent = (S.autoMap && S.autoFloor) ? '自动' : (!S.autoMap ? '手动' : '部分自动');
    dom.autoBadge.classList.toggle('off', !(S.autoMap && S.autoFloor));
    document.title = `${S.map.name} · ${f?.nameCn || ''} — EFT TACTICAL MAP`;
  }

  function syncToggles() {
    $('#autoMapBtn').classList.toggle('on', S.autoMap);
    $('#autoFloorBtn').classList.toggle('on', S.autoFloor);
    $('#extractBtn').classList.toggle('on', S.showExtracts);
    $('#labelsBtn').classList.toggle('on', S.showLabels);
    $('#shareBtn').classList.toggle('on', S.showTeam);
    dom.shareState.textContent = S.showTeam ? '共享中' : '共享关闭';
  }

  function updatePositionPanel() {
    const p = S.position;
    if (!p || !p.coords) {
      dom.posCard.classList.add('empty');
      $('.pos-empty', dom.posCard)?.classList.remove('hidden');
      $('.pos-data', dom.posCard)?.classList.add('hidden');
      return;
    }
    dom.posCard.classList.remove('empty');
    $('.pos-empty', dom.posCard)?.classList.add('hidden');
    $('.pos-data', dom.posCard)?.classList.remove('hidden');
    dom.posMap.textContent = p.mapName || S.mapById[p.mapId]?.name || '—';
    dom.posFloor.textContent = floorBy(p.floor)?.nameCn || p.floor || '—';
    dom.posX.textContent = Number(p.x).toFixed(1);
    dom.posY.textContent = Number(p.y).toFixed(1);
    dom.posZ.textContent = Number(p.z).toFixed(1);
    dom.posTime.textContent = p.timeText || '—';
    dom.posFov.textContent = p.fov ? `FOV ${p.fov}` : '';
  }

  function playerMarker() {
    if (!S.position || !S.map || S.position.mapId !== S.map.id) return null;
    if (S.position.floor && S.floor && S.position.floor !== S.floor) return null;
    if (!Number.isFinite(S.position.x)) return null;
    return S.position;
  }

  function renderExtracts() {
    if (!S.map) return;
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    const floors = S.map.floors.length;
    const base = S.map.floors[0]?.name;
    let onFloor = all;
    let otherFloor = [];
    if (floors > 1) {
      onFloor = all.filter(e => (e.floor || base) === S.floor);
      otherFloor = all.filter(e => (e.floor || base) !== S.floor);
    }
    if (!S.showExtracts) { onFloor = []; otherFloor = []; }
    const player = playerMarker();
    const dist = (e) => player ? Math.hypot(e.x - player.x, e.z - player.z) : null;
    onFloor = onFloor.map(e => ({ e, d: dist(e), off: false }));
    otherFloor = otherFloor.map(e => ({ e, d: dist(e), off: true }));
    onFloor.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    otherFloor.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    S._visibleExtracts = [...onFloor, ...otherFloor];
    dom.extractCount.textContent = onFloor.length + otherFloor.length;
    renderExtractList([...onFloor, ...otherFloor]);
  }

  function factionColor(f) {
    return f === 'pmc' ? '#6de09a' : f === 'scav' ? '#ffbd57' : f === 'shared' ? '#65c7ff' : '#bd9dff';
  }

  function floorShort(name) {
    const f = S.map?.floors.find(x => x.name === name);
    return f?.nameCn || name || '';
  }

  function renderExtractList(items) {
    if (!items.length) {
      dom.extractList.innerHTML = `<div class="extract-empty">本层暂无撤离点数据${S.showExtracts ? '' : '（已隐藏）'}</div>`;
      return;
    }
    dom.extractList.innerHTML = '';
    for (const { e, d, off } of items.slice(0, 40)) {
      const row = document.createElement('div');
      row.className = 'extract-row' + (off ? ' otherfloor' : '');
      const fl = S.map.floors.find(f => f.name === (e.floor || S.map.floors[0].name));
      row.innerHTML = `<span class="fdot" style="background:${factionColor(e.faction)}"></span>` +
        `<span class="nm">${esc(e.nameCn || e.name)}</span>` +
        `<span class="fac">${esc(e.factionCn || e.faction)}</span>` +
        `<span class="dist">${d == null ? (off ? (fl?.nameCn || '') : '') : Math.round(d) + 'm'}</span>`;
      row.title = `${e.nameCn || e.name} · ${e.name}${off ? '（位于 ' + (fl?.nameCn || e.floor || '其他层') + '）' : ''}`;
      row.onclick = () => focusWorld(e.x, e.z, Math.max(S.view.zoom, 1.2));
      dom.extractList.appendChild(row);
    }
  }

  function renderLabels() {
    dom.labels.innerHTML = '';
    if (!S.showLabels || !S.map) return;
    const labels = S.labels[S.map.id] || [];
    if (!labels.length) return;
    if (S.map.floors.length > 1 && S.floor !== S.map.floors[0].name) return;
    if (S.view.zoom < 0.35) return;
    for (const l of labels) {
      if (!l.text) continue;
      const p = worldToPixel(l.x, l.z);
      const s = toScreen(p.x, p.y);
      if (s.x < -100 || s.y < -40 || s.x > viewportSize().w + 100 || s.y > viewportSize().h + 40) continue;
      const el = document.createElement('div');
      el.className = 'map-label';
      el.style.left = s.x + 'px';
      el.style.top = s.y + 'px';
      el.style.fontSize = clamp((l.size || 90) / 100 * 9.5 * Math.max(0.8, S.view.zoom * 0.7), 6, 13) + 'px';
      el.textContent = l.text;
      dom.labels.appendChild(el);
    }
  }

  function renderTeam() {
    if (!S.map) return;
    dom.teamList.innerHTML = '';
    const others = S.team.filter(t => t.player_id !== S.playerId);
    dom.teamCount.textContent = others.length;
    if (!others.length) {
      dom.teamList.innerHTML = `<div class="team-empty">${S.showTeam ? '暂无其他干员共享位置' : '共享位置后显示'}</div>`;
      return;
    }
    for (const t of others) {
      const row = document.createElement('div');
      row.className = 'team-row';
      row.style.color = t.color || '#ffb347';
      row.innerHTML = `<span class="tcolor"></span><span class="tname">${esc(t.nickname || '干员')}</span>` +
        `<span class="tiny">${Math.round(Math.hypot(t.x - (S.position?.x ?? t.x), t.z - (S.position?.z ?? t.z)))}m</span>`;
      dom.teamList.appendChild(row);
    }
  }

  function createExtractElement(e, off = false) {
    const p = worldToPixel(e.x, e.z);
    const s = toScreen(p.x, p.y);
    if (s.x < -160 || s.y < -80 || s.x > viewportSize().w + 200 || s.y > viewportSize().h + 80) return null;
    const el = document.createElement('div');
    el.className = `extract-marker ${e.faction || 'shared'}${e.requirements ? ' require' : ''}${off ? ' off-floor' : ''}`;
    el.style.left = s.x + 'px';
    el.style.top = s.y + 'px';
    const fac = e.type === 'transit' ? 'TRANSIT' : ({ pmc: 'PMC', scav: 'SCAV', shared: 'SHARED' }[e.faction] || '');
    el.innerHTML = `<div class="node">${ICONS[e.type === 'transit' ? 'transit' : 'exit']}</div>` +
      `<div class="label"><span>${esc(e.nameCn || e.name)}</span><span class="fac">${fac}${off ? ' · ' + esc(floorShort(e.floor)) : ''}</span></div>`;
    el.title = `${e.nameCn || e.name}（${e.name}） · ${e.factionCn || e.faction}` +
      (off ? '（其他楼层）' : '') +
      (e.requirements?.length ? '\n需要：' + e.requirements.map(r => `${r.name} ×${r.count}`).join('，') : '') +
      `\nX ${e.x.toFixed(1)}  Z ${e.z.toFixed(1)}`;
    const focus = (ev) => {
      ev.stopPropagation();
      focusWorld(e.x, e.z, Math.max(S.view.zoom, 1.35));
      el.classList.add('hover');
      setTimeout(() => el.classList.remove('hover'), 900);
    };
    el.addEventListener('click', focus);
    el.querySelector('.label')?.addEventListener('click', focus);
    el.querySelector('.node')?.addEventListener('click', focus);
    return el;
  }

  function positionMarkers() {
    if (!S.map) return;
    dom.markers.innerHTML = '';
    // extracts
    if (S.showExtracts) {
      const layers = [];
      for (const { e, off } of (S._visibleExtracts || [])) {
        const el = createExtractElement(e, off);
        if (el) {
          dom.markers.appendChild(el);
          layers.push(el);
        }
      }
      // greedy label collision: hide labels that fight for space
      const boxes = [];
      for (const el of layers) {
        if (!el || el.classList.contains('label-hidden')) continue;
        const lab = el.querySelector('.label');
        if (!lab) continue;
        const x = parseFloat(el.style.left) + 13;
        const y = parseFloat(el.style.top) - 10;
        const w = Math.min(260, (lab.textContent || '').length * 9.2 + 22);
        const h = 17;
        let collide = boxes.some(b => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y);
        let yy = y;
        if (collide) {
          yy = y + 21;
          collide = boxes.some(b => x < b.x + b.w && x + w > b.x && yy < b.y + b.h && yy + h > b.y);
        }
        if (collide) {
          el.classList.add('label-hidden');
        } else {
          lab.style.top = (yy - (parseFloat(el.style.top) - 10)) + 'px';
          boxes.push({ x, y: yy, w, h });
        }
      }
    }
    // player
    const p = playerMarker();
    if (p) {
      const px = worldToPixel(p.x, p.z);
      const s = toScreen(px.x, px.y);
      const el = document.createElement('div');
      el.className = 'player-marker';
      el.style.left = s.x + 'px';
      el.style.top = s.y + 'px';
      el.innerHTML = `<div class="pulse"></div><div class="ring"></div>` +
        `<div class="arrow" style="transform:rotate(${p.rotation || 0}deg)">${ICONS.player}</div>` +
        `<div class="tag">YOU · ${Math.round(p.y)}m</div>`;
      dom.markers.appendChild(el);
    }
    // shared team positions
    for (const t of S.team) {
      if (!t || t.player_id === S.playerId) continue;
      if (t.map_id !== S.map.id) continue;
      if (t.floor && S.floor && t.floor !== S.floor) continue;
      const px = worldToPixel(t.x, t.z);
      const s = toScreen(px.x, px.y);
      const el = document.createElement('div');
      el.className = 'team-marker';
      el.style.color = t.color || '#55e0ff';
      el.style.left = s.x + 'px';
      el.style.top = s.y + 'px';
      el.innerHTML = `<div class="node"></div><div class="tag"><b>${esc(t.nickname || '干员')}</b></div>`;
      dom.markers.appendChild(el);
    }
    renderLabels();
  }

  function renderHistory(history) {
    const items = history || [];
    $('#historyCount').textContent = items.length;
    dom.historyList.innerHTML = '';
    if (!items.length) {
      dom.historyList.innerHTML = '<div class="team-empty">暂无截图记录</div>';
      return;
    }
    for (const h of items.slice(0, 30)) {
      const row = document.createElement('div');
      row.className = 'history-item' + (h.name === S.lastShotName ? ' active' : '');
      const time = (h.timeText || '').slice(11) || '--:--';
      const coord = h.coords ? `${h.x.toFixed(0)}, ${h.y.toFixed(0)}, ${h.z.toFixed(0)}` : '无坐标数据';
      row.innerHTML = `<span class="hi-time">${esc(time)}</span><div class="hi-main">` +
        `<div class="hi-map">当前地图 <span class="tiny">${esc(h.floor || '')}</span></div>` +
        `<div class="hi-co">${esc(coord)}</div></div>`;
      row.onclick = () => {
        S.lastShotName = h.name;
        if (h.coords) applyShot(h);
        else toast('该截图没有坐标数据。', 'warn');
        renderHistory(S.boot?.history || lastHistory);
      };
      dom.historyList.appendChild(row);
    }
  }

  let lastHistory = [];

  function headingFromShot(shot) {
    const q = shot?.quat;
    if (!q || q.length < 4) return 0;
    const [qx, qy, qz, qw] = q;
    const dx = 2 * (qx * qz + qw * qy);
    const dz = 1 - 2 * (qx * qx + qy * qy);
    const rad = ((S.map?.rotation || 0) * Math.PI) / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const rx = dx * c - dz * s;
    const rz = dx * s + dz * c;
    return (Math.atan2(rx, rz) * 180 / Math.PI + 360) % 360;
  }

  function detectFloorLocal(point) {
    if (!S.map) return 'Ground Level';
    const base = S.map.floors[0].name;
    for (const floor of S.map.floors.slice(1)) {
      for (const ext of floor.extents || []) {
        const [lo, hi] = ext.height || [-1e9, 1e9];
        if (point.y < lo || point.y > hi) continue;
        if (!ext.bounds || !ext.bounds.length) return floor.name;
        for (const [a, b] of ext.bounds) {
          if (point.x >= Math.min(a[0], b[0]) && point.x <= Math.max(a[0], b[0]) &&
              point.z >= Math.min(a[1], b[1]) && point.z <= Math.max(a[1], b[1])) {
            return floor.name;
          }
        }
      }
    }
    return base;
  }

  // A screenshot only updates the player position on the CURRENT map.  Map
  // switching is driven exclusively by the initial page load and log updates.
  function applyShot(shot, opts = {}) {
    if (!shot || !shot.coords || !S.map) return;
    const detected = detectFloorLocal(shot);
    const targetFloor = S.autoFloor ? detected : S.floor;
    if (S.autoFloor && floorBy(targetFloor) && targetFloor !== S.floor) {
      applyFloor(targetFloor);
    }
    S.position = {
      ...shot,
      mapId: S.map.id,
      mapName: S.map.name,
      floor: targetFloor || S.floor,
      rotation: headingFromShot(shot)
    };
    S.lastShotName = shot.name;
    updatePositionPanel();
    positionMarkers();
    focusWorld(shot.x, shot.z);
    // Only delete after the position is on screen.  If the page is not open,
    // the map has not loaded, or the file has no coordinates, the file stays.
    if (opts.allowDelete && S.autoDeleteScreenshots && shot.name && !shot._deleteAck) {
      shot._deleteAck = true;
      api('/api/screenshots/ack', {
        method: 'POST',
        body: JSON.stringify({ name: shot.name })
      }).then(r => {
        if (r.deleted) {
          toast('位置已识别，截图已自动删除', '', 2600);
        } else if (r.reason && !['disabled', 'not_recognised', 'outside_screenshots'].includes(r.reason)) {
          toast('位置已识别，但截图自动删除失败：' + r.reason, 'warn', 6000);
        }
      }).catch(() => { shot._deleteAck = false; });
    }
  }

  // ------------------------------------------------------------- state poll
  function handleLogUpdate(log, watcher) {
    const previousLogMap = S.logMapId;
    updateLogStatus(log, watcher);
    if (S.autoMap && log?.mapId && log.mapId !== previousLogMap) {
      const target = S.mapById[log.mapId];
      if (target) {
        S.position = null;
        updatePositionPanel();
        toast(`日志更新 · 自动切换到 ${target.name}`, '', 3600);
        return selectMap(log.mapId, { floor: null, fromLog: true });
      }
    }
    return null;
  }

  async function pollState() {
    try {
      const st = await api('/api/state');
      const mapSwitch = handleLogUpdate(st.log, st.watcher);
      if (st.seq !== S.lastSeq && st.latest) {
        S.lastSeq = st.seq;
        S.boot.history = st.history || S.boot.history;
        renderHistory(st.history || S.boot.history);
        if (mapSwitch) await mapSwitch;
        const latest = st.latest;
        toast(latest.coords ? '新截图 · 当前位置已更新' : '新截图 · 文件名中没有坐标', latest.coords ? '' : 'warn', 3200);
        applyShot(latest, { allowDelete: true });
      } else if (st.latest) {
        // keep history fresh when the watcher trims its list
        S.boot.history = st.history || S.boot.history;
      }
    } catch (e) {
      dom.watcherDot.className = 'dot err';
      dom.watcherText.textContent = '本地服务连接中断';
      dom.watcherSub.textContent = e.message;
    }
  }

  function updateLogStatus(log, watcher) {
    if (log?.available) {
      dom.logDot.className = 'dot on';
      dom.logStatus.textContent = `日志：${log.mapName || log.mapId || '未知'} · ${log.at?.slice(11) || ''}`;
      if (log.staleSeconds != null && log.staleSeconds > 3600) {
        dom.logDot.className = 'dot warn';
      }
      const newLogMap = log.mapId || null;
      if (S.logMapId !== newLogMap) {
        S.logMapId = newLogMap;
        renderMapList();
      }
    } else {
      dom.logDot.className = 'dot warn';
      dom.logStatus.textContent = '日志：' + (log?.error || '未找到记录');
      if (S.logMapId !== null) {
        S.logMapId = null;
        renderMapList();
      }
    }
    if (watcher?.error) {
      dom.watcherDot.className = 'dot err';
      dom.watcherText.textContent = '截图目录异常';
      dom.watcherSub.textContent = watcher.error;
    } else {
      dom.watcherDot.className = 'dot on';
      dom.watcherText.textContent = `截图监视中 · ${watcher?.count ?? 0} 张`;
      dom.watcherSub.textContent = '只读访问 · 新截图自动定位';
    }
    dom.watcherStatus.textContent = `截图：${watcher?.count ?? 0} 张 · 新截图自动解析`;
  }

  // ------------------------------------------------------------- positions
  async function pollPositions() {
    if (!S.map) return;
    try {
      const q = `/api/positions?map_id=${encodeURIComponent(S.map.id)}&floor=${encodeURIComponent(S.floor || '')}`;
      const d = await api(q);
      S.team = d.positions || [];
      renderTeam();
      positionMarkers();
    } catch (e) {
      // silent; this endpoint is optional
    }
  }

  async function publishPosition() {
    if (!S.showTeam || !S.position?.coords || !S.map) return;
    if (S.position.mapId !== S.map.id) return;
    try {
      await api('/api/positions', {
        method: 'POST',
        body: JSON.stringify({
          mapId: S.map.id, floor: S.floor, playerId: S.playerId,
          nickname: S.nickname || '干员', color: S.myColor,
          x: S.position.x, y: S.position.y, z: S.position.z,
          heading: S.position.rotation || 0, source: 'local'
        })
      });
      dom.shareState.textContent = '共享中';
    } catch (e) {
      dom.shareState.textContent = '共享失败';
    }
  }

  async function clearMyPosition() {
    try {
      await api(`/api/positions?player_id=${encodeURIComponent(S.playerId)}`, { method: 'DELETE' });
      S.team = S.team.filter(t => t.player_id !== S.playerId);
      renderTeam();
      positionMarkers();
      toast('已清除你的共享位置。');
    } catch (e) { toast('清除失败：' + e.message, 'err'); }
  }

  // ------------------------------------------------------------- interactions
  function pointerImage(ev) {
    const r = dom.viewport.getBoundingClientRect();
    const sx = ev.clientX - r.left;
    const sy = ev.clientY - r.top;
    return { x: (sx - S.view.x) / S.view.zoom, y: (sy - S.view.y) / S.view.zoom, sx, sy };
  }

  function startPan(ev) {
    S.panning = true;
    S.panStart = { x: ev.clientX, y: ev.clientY, vx: S.view.x, vy: S.view.y };
    dom.viewport.classList.add('dragging');
    dom.interaction.setPointerCapture?.(ev.pointerId);
  }

  function movePan(ev) {
    if (!S.panning || !S.panStart) return;
    const dx = ev.clientX - S.panStart.x;
    const dy = ev.clientY - S.panStart.y;
    S.view.x = S.panStart.vx + dx;
    S.view.y = S.panStart.vy + dy;
    applyView();
  }

  function endPan() {
    S.panning = false;
    S.panStart = null;
    dom.viewport.classList.remove('dragging');
  }

  function eraseAt(imagePt) {
    const radius = 16 / S.view.zoom;
    const deleted = [];
    S.drawings = S.drawings.filter(st => {
      if (st.author && st.author !== S.author) return true;
      const hit = (st.points || []).some(p => Math.hypot(p[0] - imagePt.x, p[1] - imagePt.y) <= radius);
      if (hit) deleted.push(st.id);
      return !hit;
    });
    drawCanvas();
    if (deleted.length) persistStrokes([], deleted);
  }

  dom.interaction.addEventListener('pointerdown', (ev) => {
    if (ev.button === 1 || ev.button === 2 || S.tool === 'pan') {
      ev.preventDefault();
      startPan(ev);
      return;
    }
    if (ev.button !== 0) return;
    const pt = pointerImage(ev);
    if (S.tool === 'eraser') {
      dom.interaction.setPointerCapture?.(ev.pointerId);
      eraseAt(pt);
      S.erasing = true;
      return;
    }
    if (S.tool === 'pen') {
      dom.interaction.setPointerCapture?.(ev.pointerId);
      S.activeStroke = {
        id: crypto.randomUUID ? crypto.randomUUID() : 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
        author: S.author, color: S.penColor, width: S.penWidth,
        points: [[pt.x, pt.y]], createdAt: Date.now()
      };
      S.drawing = true;
      drawCanvas();
    }
  });

  dom.interaction.addEventListener('pointermove', (ev) => {
    if (S.panning) { movePan(ev); return; }
    if (S.erasing) { eraseAt(pointerImage(ev)); return; }
    if (!S.drawing || !S.activeStroke) return;
    const pt = pointerImage(ev);
    const pts = S.activeStroke.points;
    const last = pts[pts.length - 1];
    if (Math.hypot(pt.x - last[0], pt.y - last[1]) * S.view.zoom >= 1.2) {
      pts.push([pt.x, pt.y]);
      drawCanvas();
    }
  });

  function finishPointer(ev) {
    if (S.panning) { endPan(); return; }
    if (S.erasing) { S.erasing = false; return; }
    if (!S.drawing || !S.activeStroke) return;
    S.drawing = false;
    const st = S.activeStroke;
    S.activeStroke = null;
    if (st.points.length === 1) st.points.push([st.points[0][0] + 0.01, st.points[0][1] + 0.01]);
    S.drawings.push(st);
    drawCanvas();
    persistStrokes([{
      id: st.id, color: st.color, width: st.width, points: st.points, createdAt: st.createdAt
    }]);
  }
  dom.interaction.addEventListener('pointerup', finishPointer);
  dom.interaction.addEventListener('pointercancel', finishPointer);
  dom.interaction.addEventListener('contextmenu', e => e.preventDefault());
  dom.interaction.addEventListener('dblclick', (ev) => {
    const r = dom.viewport.getBoundingClientRect();
    const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
    const px = (sx - S.view.x) / S.view.zoom, py = (sy - S.view.y) / S.view.zoom;
    const nz = clamp(S.view.zoom * 1.7, 0.02, 14);
    setView(nz, sx - px * nz, sy - py * nz);
  });

  dom.interaction.addEventListener('pointermove', (ev) => {
    if (S.panning || S.drawing) return;
    const r = dom.viewport.getBoundingClientRect();
    const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
    const p = pixelToWorld((sx - S.view.x) / S.view.zoom, (sy - S.view.y) / S.view.zoom);
    const f = currentFloor();
    let yHint = '';
    if (f) {
      const ext = (f.extents || [])[0];
      if (ext) {
        const [a, b] = ext.height;
        const yy = (a <= -10000) ? b : (b >= 10000 ? a : (a + b) / 2);
        yHint = ` · Y≈${Math.round(yy)}`;
      }
    }
    dom.coord.textContent = `X ${p.x.toFixed(1)}   Z ${p.z.toFixed(1)}${yHint}   · 滚轮缩放 · 拖动平移`;
  });

  dom.viewport.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = dom.viewport.getBoundingClientRect();
    const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
    const px = (sx - S.view.x) / S.view.zoom, py = (sy - S.view.y) / S.view.zoom;
    const factor = Math.exp(-ev.deltaY * 0.0014);
    const nz = clamp(S.view.zoom * factor, 0.02, 14);
    setView(nz, sx - px * nz, sy - py * nz);
  }, { passive: false });

  // --------------------------------------------------------------- toolbar
  function setTool(tool) {
    S.tool = tool;
    $$('.tool[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
    dom.viewport.classList.remove('tool-pen', 'tool-eraser', 'tool-pan');
    dom.viewport.classList.add('tool-' + tool);
  }

  $$('.tool[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  $$('.swatch').forEach(b => {
    if (b.dataset.color === S.penColor) b.classList.add('active');
    b.onclick = () => {
      $$('.swatch').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      S.penColor = b.dataset.color;
      store.set('eft.penColor', S.penColor);
      setTool('pen');
    };
  });
  $('#penWidth').value = S.penWidth;
  $('#penWidth').oninput = (e) => {
    S.penWidth = Number(e.target.value);
    store.set('eft.penWidth', S.penWidth);
  };
  $('#undoBtn').onclick = async () => {
    const own = [...S.drawings].reverse().find(s => !s.author || s.author === S.author);
    if (!own) { toast('没有可撤销的笔迹。'); return; }
    S.drawings = S.drawings.filter(s => s !== own);
    drawCanvas();
    persistStrokes([], [own.id]);
  };
  $('#clearInkBtn').onclick = async () => {
    if (!S.map) return;
    if (!confirm(`清空「${S.map.name} / ${currentFloor()?.nameCn}」上你的笔迹？`)) return;
    try {
      await api('/api/drawings/clear', {
        method: 'POST',
        body: JSON.stringify({ mapId: S.map.id, floor: S.floor, author: S.author })
      });
      S.drawings = [];
      drawCanvas();
      toast('已清空本层笔迹。');
    } catch (e) { toast('清空失败：' + e.message, 'err'); }
  };

  // zoom buttons
  $('#zoomIn').onclick = () => {
    const { w, h } = viewportSize();
    const px = (w / 2 - S.view.x) / S.view.zoom, py = (h / 2 - S.view.y) / S.view.zoom;
    const nz = clamp(S.view.zoom * 1.3, 0.02, 14);
    setView(nz, w / 2 - px * nz, h / 2 - py * nz);
  };
  $('#zoomOut').onclick = () => {
    const { w, h } = viewportSize();
    const px = (w / 2 - S.view.x) / S.view.zoom, py = (h / 2 - S.view.y) / S.view.zoom;
    const nz = clamp(S.view.zoom / 1.3, 0.02, 14);
    setView(nz, w / 2 - px * nz, h / 2 - py * nz);
  };
  $('#fitBtn').onclick = () => fitMap();

  // toggles
  $('#autoMapBtn').onclick = () => {
    S.autoMap = !S.autoMap; store.set('eft.autoMap', S.autoMap); syncToggles(); updateHeader();
    toast(S.autoMap ? '自动换图已开启。' : '自动换图已关闭，可手动选择地图。');
  };
  $('#autoFloorBtn').onclick = () => {
    S.autoFloor = !S.autoFloor; store.set('eft.autoFloor', S.autoFloor); syncToggles(); updateHeader(); renderFloorBar();
    toast(S.autoFloor ? '自动分层已开启。' : '自动分层已关闭，可手动选择楼层。');
  };
  $('#extractBtn').onclick = () => {
    S.showExtracts = !S.showExtracts; store.set('eft.showExtracts', S.showExtracts); syncToggles();
    renderExtracts(); positionMarkers();
  };
  $('#labelsBtn').onclick = () => {
    S.showLabels = !S.showLabels; store.set('eft.showLabels', S.showLabels); syncToggles(); renderLabels();
  };
  $('#shareBtn').onclick = async () => {
    S.showTeam = !S.showTeam; store.set('eft.showTeam', S.showTeam); syncToggles();
    if (S.showTeam) {
      toast('位置共享已开启（仅本地/局域网 API，可随时清除）。');
      publishPosition();
      pollPositions();
    } else {
      await clearMyPosition();
      toast('位置共享已关闭，已清除你的共享位置。');
    }
  };
  $('#centerPlayerBtn').onclick = () => {
    const p = playerMarker();
    if (p) focusWorld(p.x, p.z, Math.max(S.view.zoom, 1.2));
    else toast('暂无可用位置。', 'warn');
  };
  $('#clearPosBtn').onclick = clearMyPosition;
  $('#rescanBtn').onclick = async () => {
    try {
      const d = await api('/api/rescan-logs', { method: 'POST', body: '{}' });
      const switched = handleLogUpdate(d.log, { count: S.boot?.watcher?.count });
      if (switched) await switched;
      toast(`日志已重扫 · ${d.events} 个定位事件`);
      renderMapList();
    } catch (e) { toast('重扫失败：' + e.message, 'err'); }
  };
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
    if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
    return n + ' B';
  }

  function renderCleanup(cleanup) {
    const s = cleanup?.screenshots || { count: 0, bytes: 0 };
    const l = cleanup?.logs || { count: 0, sessions: 0, bytes: 0 };
    dom.cleanupShotsInfo.textContent = `${s.count} 个文件 · ${fmtBytes(s.bytes)}`;
    dom.cleanupLogsInfo.textContent = `${l.sessions || 0} 个战局日志 · ${fmtBytes(l.bytes)}`;
    dom.cleanShotsBtn.disabled = !s.count;
    dom.cleanLogsBtn.disabled = !l.count;
  }

  async function refreshCleanup() {
    try {
      const d = await api('/api/cleanup');
      renderCleanup(d.cleanup);
      return d;
    } catch { return null; }
  }

  async function openSettings() {
    try {
      const d = await api('/api/settings');
      dom.settingsShots.value = d.paths.screenshots || '';
      dom.settingsLogs.value = d.paths.logs || '';
      dom.settingsShotsInfo.textContent = d.exists.screenshots
        ? `目录存在 · 当前 ${d.screenshotCount} 张截图`
        : '目录不存在，请检查路径';
      dom.settingsShotsInfo.className = 'setting-info ' + (d.exists.screenshots ? 'ok' : 'err');
      const scan = d.logScan || {};
      const logText = d.exists.logs
        ? `目录存在 · ${scan.folders || 0} 个战局日志 · 最近 ${scan.latestAt || '无'} · 已读取 ${d.logEvents} 条事件${d.logError ? ' · ' + d.logError : ''}`
        : '目录不存在，请检查路径';
      dom.settingsLogsInfo.textContent = logText;
      dom.settingsLogsInfo.className = 'setting-info ' + (d.exists.logs && !d.logError ? 'ok' : 'err');
      dom.autoDeleteToggle.checked = !!d.autoDeleteScreenshots;
      renderCleanup(d.cleanup);
      dom.saveSettings.disabled = false;
      dom.settings.classList.remove('hidden');
      setTimeout(() => dom.settingsShots.focus(), 80);
    } catch (e) {
      toast('读取设置失败：' + e.message, 'err', 5000);
    }
  }

  async function saveSettings() {
    const shots = dom.settingsShots.value.trim();
    const logs = dom.settingsLogs.value.trim();
    if (!shots || !logs) {
      toast('截图目录和日志目录都不能为空。', 'warn');
      return;
    }
    dom.saveSettings.disabled = true;
    dom.saveSettings.textContent = '正在保存…';
    try {
      const d = await api('/api/settings', {
        method: 'POST',
        body: JSON.stringify({
          screenshots_dir: shots,
          logs_dir: logs,
          auto_delete_screenshots: dom.autoDeleteToggle.checked
        })
      });
      S.autoDeleteScreenshots = !!d.autoDeleteScreenshots;
      if (S.boot) S.boot.paths = { screenshots: d.paths.screenshots, logs: d.paths.logs };
      dom.pathNote.textContent = `截图 ${d.paths.screenshots}\n日志 ${d.paths.logs} (只读)`;
      S.lastSeq = d.watcher?.seq ?? S.lastSeq;
      S.boot ||= {};
      S.boot.history = [];
      try {
        const st = await api('/api/state');
        S.boot.history = st.history || [];
        S.lastSeq = st.seq;
        renderHistory(S.boot.history);
        const switched = handleLogUpdate(st.log, st.watcher);
        if (switched) await switched;
      } catch {}
      renderCleanup(d.cleanup);
      dom.settings.classList.add('hidden');
      const warn = d.exists?.screenshots && d.exists?.logs ? '' : '（目录暂不可用）';
      toast(`设置已保存${warn} · 截图 ${d.screenshotCount ?? 0} 张 · 日志 ${d.logEvents ?? 0} 条`);
      setTimeout(pollState, 900);
    } catch (e) {
      toast('保存失败：' + e.message, 'err', 7000);
    } finally {
      dom.saveSettings.disabled = false;
      dom.saveSettings.textContent = '保存并重连';
    }
  }

  async function deleteAllScreenshots() {
    const d = await refreshCleanup();
    if (!d) return;
    const n = d.cleanup.screenshots.count;
    if (!n) { toast('没有可删除的截图。'); return; }
    if (!confirm(`确定永久删除截图目录中的 ${n} 个截图文件？\n\n${d.paths.screenshots}\n\n此操作不可恢复。`)) return;
    dom.cleanShotsBtn.disabled = true;
    try {
      const r = await api('/api/cleanup/screenshots', {
        method: 'POST', body: JSON.stringify({ confirm: true })
      });
      const st = await api('/api/state');
      S.boot.history = st.history || [];
      S.lastSeq = st.seq;
      renderHistory(S.boot.history);
      await refreshCleanup();
      const failText = r.failed.slice(0, 2).map(f => `${f.name}: ${f.error}`).join('；');
      toast(`已删除 ${r.deleted} 个截图${r.failed.length ? `，${r.failed.length} 个失败：${failText}` : ''}。`,
        r.failed.length ? 'warn' : '', r.failed.length ? 9000 : 4200);
    } catch (e) {
      toast('删除截图失败：' + e.message, 'err', 5000);
    } finally {
      await refreshCleanup();
    }
  }

  async function deleteAllLogs() {
    const d = await refreshCleanup();
    if (!d) return;
    const n = d.cleanup.logs.count;
    if (!n) { toast('没有可删除的日志。'); return; }
    if (!confirm(`确定永久删除 ${d.cleanup.logs.sessions} 个战局日志文件夹（共 ${fmtBytes(d.cleanup.logs.bytes)}）？\n\n${d.paths.logs}\n\n此操作不可恢复。`)) return;
    dom.cleanLogsBtn.disabled = true;
    try {
      const r = await api('/api/cleanup/logs', {
        method: 'POST', body: JSON.stringify({ confirm: true })
      });
      try {
        const st = await api('/api/state');
        updateLogStatus(st.log, st.watcher);
      } catch {}
      await refreshCleanup();
      const failText = r.failed.slice(0, 2).map(f => `${f.name}: ${f.error}`).join('；');
      toast(`已删除 ${r.deleted} 个日志${r.failed.length ? `，${r.failed.length} 个失败：${failText}` : ''}。`,
        r.failed.length ? 'warn' : '', r.failed.length ? 9000 : 4200);
    } catch (e) {
      toast('删除日志失败：' + e.message, 'err', 5000);
    } finally {
      await refreshCleanup();
    }
  }

  dom.cleanShotsBtn.onclick = deleteAllScreenshots;
  dom.cleanLogsBtn.onclick = deleteAllLogs;

  dom.discoverBtn.onclick = async () => {
    dom.discoverBtn.disabled = true;
    dom.discoverInfo.textContent = '正在扫描常见安装位置…';
    dom.discoverInfo.className = 'setting-info';
    try {
      const d = await api('/api/discover-paths');
      if (d.best?.screenshots) dom.settingsShots.value = d.best.screenshots;
      if (d.best?.logs) dom.settingsLogs.value = d.best.logs;
      const log = d.logs?.[0];
      dom.discoverInfo.textContent = d.best?.logs
        ? `检测到 ${d.logs.length} 个日志目录，最佳：${log.folders} 个战局 · ${log.latestAt || '无日期'}`
        : '未自动找到 EFT 日志目录，请手动填写';
      dom.discoverInfo.className = 'setting-info ' + (d.best?.logs ? 'ok' : 'err');
      if (d.best?.screenshots) dom.settingsShotsInfo.textContent = '已填入检测到的截图目录，保存后生效';
      if (d.best?.logs) dom.settingsLogsInfo.textContent = '已填入检测到的日志目录，保存后生效';
      toast(d.best?.logs ? '路径已检测，请确认后点击保存。' : '未找到日志路径，请手动选择。',
        d.best?.logs ? '' : 'warn', 5000);
    } catch (e) {
      dom.discoverInfo.textContent = '检测失败：' + e.message;
      dom.discoverInfo.className = 'setting-info err';
    } finally {
      dom.discoverBtn.disabled = false;
    }
  };

  $('#settingsBtn').onclick = openSettings;
  $('#closeSettings').onclick = () => dom.settings.classList.add('hidden');
  $('#cancelSettings').onclick = () => dom.settings.classList.add('hidden');
  dom.settings.onclick = (e) => { if (e.target === dom.settings) dom.settings.classList.add('hidden'); };
  dom.saveSettings.onclick = saveSettings;
  dom.settingsShots.onkeydown = (e) => { if (e.key === 'Enter') saveSettings(); };
  dom.settingsLogs.onkeydown = (e) => { if (e.key === 'Enter') saveSettings(); };

  $('#helpBtn').onclick = () => dom.help.classList.remove('hidden');
  $('#closeHelp').onclick = () => dom.help.classList.add('hidden');
  dom.help.onclick = (e) => { if (e.target === dom.help) dom.help.classList.add('hidden'); };

  // nickname / color
  dom.nickname.value = S.nickname;
  dom.nickname.onchange = () => {
    S.nickname = dom.nickname.value.trim() || '干员';
    store.set('eft.nickname', S.nickname);
    if (S.showTeam) publishPosition();
  };
  dom.myColorDot.style.background = S.myColor;
  dom.myColorDot.style.boxShadow = `0 0 6px ${S.myColor}`;
  const COLORS = ['#ffb347', '#55e0ff', '#ff5c5c', '#9bff6a', '#b18cff', '#ffffff'];
  dom.myColorDot.onclick = () => {
    S.myColor = COLORS[(COLORS.indexOf(S.myColor) + 1) % COLORS.length];
    store.set('eft.myColor', S.myColor);
    dom.myColorDot.style.background = S.myColor;
    dom.myColorDot.style.boxShadow = `0 0 6px ${S.myColor}`;
    if (S.showTeam) publishPosition();
  };

  // search
  $('#mapSearch').oninput = renderMapList;

  // keyboard
  window.addEventListener('keydown', (ev) => {
    const tag = (ev.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (ev.ctrlKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      $('#undoBtn').click();
      return;
    }
    if (ev.ctrlKey && ev.key === ',') { ev.preventDefault(); openSettings(); return; }
    if (ev.key === '1') setTool('pen');
    if (ev.key === '2') setTool('eraser');
    if (ev.key === '3') setTool('pan');
    if (ev.key.toLowerCase() === 'f') fitMap();
    if (ev.key === 'Escape') {
      dom.help.classList.add('hidden');
      dom.settings.classList.add('hidden');
    }
  });

  // resize
  new ResizeObserver(() => {
    resizeCanvas();
    scheduleRender();
  }).observe(dom.viewport);

  window.addEventListener('beforeunload', () => {
    if (S.showTeam) {
      fetch(`/api/positions?player_id=${encodeURIComponent(S.playerId)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
  });

  // --------------------------------------------------------------- boot
  async function boot() {
    setTool('pen');
    resizeCanvas();
    try {
      S.boot = await api('/api/bootstrap');
    } catch (e) {
      dom.loading.classList.add('hidden');
      dom.empty.classList.remove('hidden');
      dom.empty.innerHTML = `<b>无法连接本地服务</b>${esc(e.message)}<br>请确认 app.py 正在运行。`;
      return;
    }
    S.maps = S.boot.maps;
    S.mapById = Object.fromEntries(S.maps.map(m => [m.id, m]));
    S.extracts = S.boot.extracts || {};
    S.labels = S.boot.labels || {};
    S.lastSeq = S.boot.watcher?.seq || 0;
    S.logMapId = S.boot.log?.mapId || null;
    S.autoDeleteScreenshots = !!S.boot.autoDeleteScreenshots;
    S.dataset = S.boot.dataset || null;
    if (S.boot.positionTtl) S.positionTtl = S.boot.positionTtl;
    $('#mapCount').textContent = S.dataset?.complete
      ? `${S.dataset.maps}/${S.dataset.expectedMaps} MAPS`
      : S.maps.length + ' MAPS';
    dom.dataStamp.textContent = '快照 ' + (S.boot.version?.markersSnapshot || '').slice(0, 10);
    dom.serverStamp.textContent = 'LOCAL API · 本地服务';
    dom.pathNote.textContent = `截图 ${S.boot.paths?.screenshots || ''}\n日志 ${S.boot.paths?.logs || ''} (只读)`;
    dom.watcherText.textContent = '截图监视中';
    dom.watcherSub.textContent = '只读访问 · 新截图自动定位';
    updateLogStatus(S.boot.log, S.boot.watcher);
    renderMapList();
    renderHistory(S.boot.history);
    syncToggles();

    const latest = S.boot.latest;
    const lastMap = store.get('eft.lastMap', null);
    const initialMap = (S.autoMap && S.boot.log?.mapId && S.mapById[S.boot.log.mapId])
      ? S.boot.log.mapId
      : (lastMap && S.mapById[lastMap] ? lastMap : S.maps[0]?.id);
    await selectMap(initialMap, { manual: true });
    // Do not restore an old screenshot position on page load: local raids have
    // no log binding, so the first position appears with the next new screenshot.
    S.position = null;
    updatePositionPanel();
    if (latest?.coords && latest.mapId === initialMap) {
      // Legacy history only: older versions stored a log-resolved map id.
      applyShot(latest);
    }

    setInterval(pollState, 1200);
    setInterval(pollPositions, 3000);
    setInterval(() => { if (S.showTeam) publishPosition(); }, 12000);
    pollPositions();
  }

  // expose for debugging / future website integration
  window.EFTMap = { state: S, applyShot, selectMap, focusWorld, api };
  boot();
})();
