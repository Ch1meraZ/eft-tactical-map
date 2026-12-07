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
    switch: '<svg viewBox="0 0 24 24"><path d="M13.2 2 4 14h6l-1.2 8L19 10h-6l.2-8Z"/></svg>',
    teamDir: '<svg viewBox="0 0 24 24"><path d="M12 2 18 12 12 9 6 12Z"/></svg>',
    player: '<svg viewBox="0 0 24 24"><path d="M12 2 21 21l-9-4.3L3 21 12 2Z" fill="currentColor" stroke="#2b1c06" stroke-width="1.2"/></svg>'
  };

  const S = {
    boot: null,
    maps: [],
    mapById: {},
    extracts: {},
    switches: {},
    labels: {},
    map: null,
    floor: null,
    assoc: null,
    view: { x: 0, y: 0, zoom: 1 },
    fitZoom: 1,
    svgRoot: null,
    tileBase: null,
    tileFloor: null,
    tileFloorImgs: {},
    tileStack: null,
    position: null,
    drawings: [],
    activeStroke: null,
    drawing: false,
    panning: false,
    panStart: null,
    tool: 'pan',
    mapMode: store.get('eft.mapMode', 'local'),
    onlineServer: store.get('eft.onlineServer', ''),
    onlineRaid: store.get('eft.onlineRaid', 'default'),
    onlineClientId: store.get('eft.onlineClientId', 'web-' + Math.random().toString(36).slice(2, 12)),
    onlineConnected: false,
    onlineError: '',
    onlineCursor: 0,
    onlinePending: [],
    onlineSeen: [],
    onlineDrawings: {},
    onlineSyncTimer: null,
    onlineRetryTimer: null,
    onlineSyncing: false,
    onlineStartupChecked: false,
    onlinePrompted: false,
    onlineResyncPending: true,
    onlineMemos: [],
    onlinePlayers: [],
    memos: [],
    tasks: {},
    taskMeta: null,
    activeTaskIds: [],
    showTasks: store.get('eft.showTasks', true),
    taskMarkerPlayers: store.get('eft.taskMarkerPlayers', null),
    taskWindowPlayerId: null,
    taskWindowPinned: false,
    taskHintTimer: null,
    panelDragId: null,
    penColor: store.get('eft.penColor', '#ffb347'),
    playerColor: store.get('eft.playerColor', store.get('eft.myColor', store.get('eft.penColor', '#ffb347'))),
    penOpacity: clamp(Number(store.get('eft.penOpacity', 1)), 0.1, 1),
    penWidth: Number(store.get('eft.penWidth', 3)),
    autoMap: store.get('eft.autoMap', true),
    autoFloor: store.get('eft.autoFloor', true),
    autoDeleteScreenshots: false,
    showExtracts: store.get('eft.showExtracts', true),
    showLabels: store.get('eft.showLabels', false),
    showTeam: store.get('eft.showTeam', true),
    author: store.get('eft.author', null),
    playerId: store.get('eft.playerId', null),
    nickname: store.get('eft.nickname', '玩家'),
    lastFloorByMap: store.get('eft.lastFloorByMap', {}),
    lastSeq: 0,
    lastShotName: null,
    mapLoadToken: 0,
    team: [],
    renderQueued: false,
    logMapId: null,
    setupStep: 1,
    setupData: null
  };

  if (!S.author) { S.author = 'ink-' + Math.random().toString(36).slice(2, 10); store.set('eft.author', S.author); }
  if (!S.playerId) { S.playerId = 'op-' + Math.random().toString(36).slice(2, 12); store.set('eft.playerId', S.playerId); }
  if (S.nickname === '干员') { S.nickname = '玩家'; store.set('eft.nickname', S.nickname); }
  store.set('eft.onlineClientId', S.onlineClientId);
  if (S.mapMode !== 'online' && S.mapMode !== 'local') S.mapMode = 'local';
  if (!/^#[0-9a-f]{6}$/i.test(S.penColor)) S.penColor = '#ffb347';
  if (!/^#[0-9a-f]{6}$/i.test(S.playerColor)) S.playerColor = '#ffb347';
  if (!Array.isArray(S.taskMarkerPlayers)) {
    S.taskMarkerPlayers = [S.playerId];
  }

  const dom = {
    viewport: $('#viewport'), stage: $('#mapStage'), canvas: $('#drawCanvas'),
    rightbar: $('.rightbar'),
    markers: $('#markerLayer'), labels: $('#labelLayer'), interaction: $('#interaction'),
    mapList: $('#mapList'), floorBar: $('#floorBar'), toast: $('#toast'),
    loading: $('#loading'), empty: $('#emptyOverlay'),
    mapName: $('#mapName'), mapNameEn: $('#mapNameEn'), floorName: $('#floorName'),
    autoBadge: $('#autoBadge'),
    posCard: $('#positionCard'), posMap: $('#posMap'), posFloor: $('#posFloor'),
    posX: $('#posX'), posY: $('#posY'), posZ: $('#posZ'), posTime: $('#posTime'),
    posFov: $('#posFov'), historyList: $('#historyList'), extractList: $('#extractList'),
    extractCount: $('#extractCount'), teamList: $('#teamList'), teamCount: $('#teamCount'),
    linkLayer: $('#linkLayer'), assocBanner: $('#assocBanner'), assocTitle: $('#assocTitle'),
    assocDetail: $('#assocDetail'), assocClose: $('#assocClose'),
    watcherDot: $('#watcherDot'), watcherText: $('#watcherText'), watcherSub: $('#watcherSub'),
    logDot: $('#logDot'), logStatus: $('#logStatus'), watcherStatus: $('#watcherStatus'),
    dataStamp: $('#dataStamp'), serverStamp: $('#serverStamp'),
    pathNote: $('#pathNote'),
    coord: $('#coordReadout'), zoomText: $('#zoomText'), shareState: $('#shareState'),
    nickname: $('#nickname'), myColorDot: $('#myColorDot'), help: $('#helpModal'),
    settings: $('#settingsModal'), settingsShots: $('#settingsShots'), settingsLogs: $('#settingsLogs'),
    settingsShotsInfo: $('#settingsShotsInfo'), settingsLogsInfo: $('#settingsLogsInfo'),
    saveSettings: $('#saveSettings'), autoDeleteToggle: $('#autoDeleteToggle'),
    playerColorCustom: $('#playerColorCustom'),
    brushColorCustom: $('#brushColorCustom'),
    playerColorPopover: $('#playerColorPopover'), playerColorPreview: $('#playerColorPreview'),
    playerColorHex: $('#playerColorHex'), playerColorClose: $('#playerColorClose'),
    opacityBtn: $('#opacityBtn'), opacityPopover: $('#opacityPopover'),
    penOpacity: $('#penOpacity'), penOpacityText: $('#penOpacityText'),
    browseSettingsShots: $('#browseSettingsShots'), browseSettingsLogs: $('#browseSettingsLogs'),
    setup: $('#setupModal'), setupShots: $('#setupShots'), setupLogs: $('#setupLogs'),
    setupShotsInfo: $('#setupShotsInfo'), setupLogsInfo: $('#setupLogsInfo'),
    setupStep1: $('#setupStep1'), setupStep2: $('#setupStep2'),
    setupStepLabel: $('#setupStepLabel'), setupProgressBar: $('#setupProgressBar'),
    setupBack: $('#setupBack'), setupNext: $('#setupNext'), setupFinish: $('#setupFinish'),
    setupLater: $('#setupLater'), setupDiscoverBtn: $('#setupDiscoverBtn'),
    browseSetupShots: $('#browseSetupShots'), browseSetupLogs: $('#browseSetupLogs'),
    modeLocalBtn: $('#modeLocalBtn'), modeOnlineBtn: $('#modeOnlineBtn'),
    onlineDot: $('#onlineDot'), onlineConfig: $('#onlineConfig'), onlineServer: $('#onlineServer'),
    onlineSaveBtn: $('#onlineSaveBtn'), onlineStatus: $('#onlineStatus'), onlineAlert: $('#onlineAlert'),
    onlineArea: $('#onlineArea'), onlinePrompt: $('#onlinePromptModal'),
    onlinePromptMsg: $('#onlinePromptMsg'), onlinePromptLocal: $('#onlinePromptLocal'),
    onlinePromptKeep: $('#onlinePromptKeep'), onlinePromptNew: $('#onlinePromptNew'),
    raidInput: $('#raidInput'), raidApplyBtn: $('#raidApplyBtn'), raidActive: $('#raidActive'),
    memoInput: $('#memoInput'), memoAddBtn: $('#memoAddBtn'), memoList: $('#memoList'), memoCount: $('#memoCount'),
    discoverBtn: $('#discoverBtn'), discoverInfo: $('#discoverInfo'),
    cleanupShotsInfo: $('#cleanupShotsInfo'), cleanupLogsInfo: $('#cleanupLogsInfo'),
    cleanShotsBtn: $('#cleanShotsBtn'), cleanLogsBtn: $('#cleanLogsBtn'),
    tasksBtn: $('#tasksBtn'), taskLayer: $('#taskLayer'), taskPlayers: $('#taskPlayers'),
    taskQuick: $('#taskQuick'), taskCount: $('#taskCount'), taskMarkerBtn: $('#taskMarkerBtn'),
    taskWindow: $('#taskWindow'), taskWindowKicker: $('#taskWindowKicker'),
    taskWindowPlayer: $('#taskWindowPlayer'), taskWindowList: $('#taskWindowList'),
    taskPinBtn: $('#taskPinBtn'), taskWindowClose: $('#taskWindowClose'), taskHint: $('#taskHint')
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
    S.assoc = null;
    clearAssocBanner();
    S.floor = null;
    S.svgRoot = null;
    S.tileBase = null;
    S.tileFloor = null;
    S.tileFloorImgs = {};
    S.tileStack = null;
    store.set('eft.lastMap', mapId);
    dom.loading.classList.remove('hidden');
    dom.stage.innerHTML = '';
    dom.markers.innerHTML = '';
    dom.labels.innerHTML = '';
    if (dom.taskLayer) dom.taskLayer.innerHTML = '';
    S.drawings = [];
    S.activeStroke = null;
    updateHeader();
    renderMapList();

    try {
      if ((cfg.kind === 'svg' || (cfg.image.endsWith('.svg') && cfg.kind !== 'layers'))) {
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
        stack.appendChild(baseImg);
        const floorImgs = {};
        const floorLoads = [];
        for (const f of cfg.floors) {
          if (f.base || !f.image) continue;
          const floorImg = document.createElement('img');
          floorImg.className = 'map-image tile-floor';
          floorImg.draggable = false;
          floorImg.alt = cfg.name + ' ' + f.name;
          floorImg.dataset.floor = f.name;
          floorImg.style.width = cfg.width + 'px';
          floorImg.style.height = cfg.height + 'px';
          floorImg.style.opacity = '0';
          floorImg.src = f.image;
          stack.appendChild(floorImg);
          floorImgs[f.name] = floorImg;
          floorLoads.push(new Promise((resolve) => {
            floorImg.onload = resolve;
            floorImg.onerror = resolve;
            if (floorImg.complete) resolve();
          }));
        }
        await new Promise((resolve, reject) => {
          baseImg.onload = resolve;
          baseImg.onerror = () => reject(new Error('地图底图加载失败'));
          if (baseImg.complete && baseImg.naturalWidth) resolve();
        });
        await Promise.all(floorLoads);
        if (token !== S.mapLoadToken) return;
        dom.stage.appendChild(stack);
        S.tileBase = baseImg;
        S.tileFloor = null;
        S.tileFloorImgs = floorImgs;
        S.tileStack = stack;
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
    renderTaskWindow();
  }

  function applyFloor(floorName, opts = {}) {
    if (!S.map) return;
    if (S.assoc) {
      S.assoc = null;
      clearAssocBanner();
    }
    const floor = floorBy(floorName) || S.map.floors[0];
    S.floor = floor.name;
    S.lastFloorByMap[S.map.id] = S.floor;
    store.set('eft.lastFloorByMap', S.lastFloorByMap);
    if (S.svgRoot) {
      const base = S.map.baseArt;
      const art = floor.base ? base : (floor.art || base);
      const groups = [...S.svgRoot.children].filter(el => el.tagName && el.tagName.toLowerCase() === 'g');
      const ids = new Set(groups.map(g => g.id).filter(Boolean));
      for (const g of groups) {
        let visible;
        if (ids.size && base) {
          visible = g.id === base || g.id === art;
        } else {
          visible = !g.id || g.id === art;
        }
        g.style.display = visible ? '' : 'none';
        g.style.opacity = '';
        g.style.filter = '';
        g.style.transition = '';
        g.classList.toggle('layer-current', visible);
        g.classList.remove('layer-dim');
      }
      // Keep the selected floor above the base reference layer.
      if (art && art !== base) {
        const currentGroup = groups.find(g => g.id === art);
        if (currentGroup) S.svgRoot.appendChild(currentGroup);
      }
    }
    if ((S.map.kind === 'tiles' || S.map.kind === 'layers' || S.map.mime === 'image/png')) {
      if (S.tileBase) {
        S.tileBase.style.opacity = '1';
        S.tileBase.style.filter = 'none';
        for (const name of Object.keys(S.tileFloorImgs || {})) {
          const img = S.tileFloorImgs[name];
          const current = name === floor.name;
          img.style.display = current ? 'block' : 'none';
          img.style.opacity = '1';
          img.style.filter = 'none';
          img.style.zIndex = '2';
          if (current && S.tileStack) S.tileStack.appendChild(img);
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
    S.assoc = null;
    clearAssocBanner();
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

  function drawRectShape(ctx, pts, color, width) {
    const a = pts[0], b = pts[pts.length - 1];
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.8, width * clamp(S.view.zoom, 0.55, 2.2));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function drawEllipseShape(ctx, pts, color, width) {
    const a = pts[0], b = pts[pts.length - 1];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.8, width * clamp(S.view.zoom, 0.55, 2.2));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawPin(ctx, pt, color, width) {
    const size = clamp(10 + width * 0.8, 11, 18);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.shadowColor = 'rgba(0,0,0,.6)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(12,10,7,.92)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-1.4, -3.2, -size * 0.72, -size * 0.44, -size * 0.72, -size * 0.92);
    ctx.arc(0, -size * 0.92, size * 0.72, Math.PI, Math.PI * 2, false);
    ctx.bezierCurveTo(size * 0.72, -size * 0.44, 1.4, -3.2, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(0, -size * 0.92, Math.max(1.8, size * 0.19), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,248,220,.95)';
    ctx.fill();
    ctx.restore();
  }

  function drawDrawing(ctx, st) {
    if (!st || !st.points || !st.points.length) return;
    const pts = st.points.map(p => toScreen(p[0], p[1]));
    const color = st.color || '#ffb347';
    const width = st.width || 3;
    ctx.save();
    ctx.globalAlpha = clamp(Number(st.opacity ?? 1), 0.1, 1);
    if (st.type === 'rect') drawRectShape(ctx, pts, color, width);
    else if (st.type === 'ellipse') drawEllipseShape(ctx, pts, color, width);
    else if (st.type === 'pin') drawPin(ctx, pts[0], color, width);
    else drawPath(ctx, pts, color, width);
    ctx.restore();
  }

  function drawCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const ctx = dom.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
    for (const st of S.drawings) drawDrawing(ctx, st);
    if (S.activeStroke) drawDrawing(ctx, S.activeStroke);
  }

  async function loadDrawings() {
    if (!S.map || !S.floor) return;
    try {
      const d = await api('/api/drawings/all');
      S.drawings = (d.drawings || []).filter(x => (x.map_id || x.mapId) === S.map.id);
    } catch (e) {
      S.drawings = [];
      toast('笔迹加载失败：' + e.message, 'err');
    }
    mergeOnlineDrawings();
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
    if (onlineEnabled()) {
      for (const st of strokes || []) {
        enqueueOnlineOp({ type: 'stroke', mapId: S.map.id, floor: S.floor, stroke: st });
      }
      if (deletedIds && deletedIds.length) {
        enqueueOnlineOp({ type: 'erase', mapId: S.map.id, floor: S.floor, deletedIds });
      }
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
    $('#tasksBtn')?.classList.toggle('on', S.showTasks);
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
    if (!Number.isFinite(S.position.x)) return null;
    return S.position;
  }

  function extractKey(e) {
    return [e.name || '', e.floor || (S.map?.floors[0]?.name || ''), e.faction || ''].join('|');
  }

  function switchExtracts(sw) {
    if (!sw || !S.map) return [];
    const base = S.map.floors[0]?.name;
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    return all.filter(e => (sw.extracts || []).some(a =>
      a.name === e.name && (!a.floor || a.floor === (e.floor || base))
    ));
  }

  function extractSwitches(e) {
    if (!e || !S.map) return [];
    const base = S.map.floors[0]?.name;
    return (S.switches[S.map.id] || []).filter(sw =>
      (sw.extracts || []).some(a => a.name === e.name &&
        (!a.floor || a.floor === (e.floor || base)))
    );
  }

  function activeExtracts() {
    if (!S.assoc || !S.map) return [];
    if (S.assoc.kind === 'switch') {
      const sw = (S.switches[S.map.id] || []).find(s => s.id === S.assoc.key);
      return sw ? switchExtracts(sw) : [];
    }
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    const target = all.find(e => extractKey(e) === S.assoc.key);
    return target ? [target] : [];
  }

  function activeSwitches() {
    if (!S.assoc || !S.map) return [];
    if (S.assoc.kind === 'switch') {
      return (S.switches[S.map.id] || []).filter(s => s.id === S.assoc.key);
    }
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    const target = all.find(e => extractKey(e) === S.assoc.key);
    return target ? extractSwitches(target) : [];
  }

  function isActiveExtract(e) {
    return activeExtracts().some(x => extractKey(x) === extractKey(e));
  }

  function isActiveSwitch(sw) {
    return activeSwitches().some(x => x.id === sw.id);
  }

  function clearAssocBanner() {
    dom.assocBanner?.classList.add('hidden');
  }

  function updateAssocBanner() {
    if (!S.assoc || !S.map) return clearAssocBanner();
    if (S.assoc.kind === 'switch') {
      const sw = (S.switches[S.map.id] || []).find(s => s.id === S.assoc.key);
      if (!sw) return clearAssocBanner();
      const ex = switchExtracts(sw);
      dom.assocTitle.textContent = `拉闸点：${sw.nameCn || sw.name}`;
      dom.assocDetail.textContent = ex.length
        ? `关联撤离点：${ex.map(e => `${e.nameCn || e.name}${e.floor ? '（' + floorShort(e.floor) + '）' : ''}`).join('、')}`
        : '未找到关联撤离点';
      dom.assocBanner.classList.remove('hidden');
      return;
    }
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    const e = all.find(x => extractKey(x) === S.assoc.key);
    if (!e) return clearAssocBanner();
    const switches = extractSwitches(e);
    dom.assocTitle.textContent = `撤离点：${e.nameCn || e.name}`;
    dom.assocDetail.textContent = switches.length
      ? `关联拉闸点：${switches.map(s => s.nameCn || s.name).join('、')}`
      : '未找到关联拉闸点';
    dom.assocBanner.classList.remove('hidden');
  }

  function setAssociation(kind, key) {
    if (!kind) {
      S.assoc = null;
    } else if (S.assoc?.kind === kind && S.assoc.key === key) {
      S.assoc = null;
    } else {
      S.assoc = { kind, key };
    }
    updateAssocBanner();
    renderExtracts();
    positionMarkers();
  }

  function renderExtracts() {
    if (!S.map) return;
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    const allSwitches = S.switches[S.map.id] || [];
    const floors = S.map.floors.length;
    const base = S.map.floors[0]?.name;
    let onFloor = all;
    let otherFloor = [];
    let onSwitches = allSwitches;
    let otherSwitches = [];
    if (floors > 1) {
      onFloor = all.filter(e => (e.floor || base) === S.floor);
      otherFloor = all.filter(e => (e.floor || base) !== S.floor);
      onSwitches = allSwitches.filter(s => (s.floor || base) === S.floor);
      otherSwitches = allSwitches.filter(s => (s.floor || base) !== S.floor);
    }
    if (!S.showExtracts) {
      onFloor = []; otherFloor = []; onSwitches = []; otherSwitches = [];
      S.assoc = null;
      clearAssocBanner();
    }
    const player = playerMarker();
    const dist = (p) => player ? Math.hypot(p.x - player.x, p.z - player.z) : null;
    onFloor = onFloor.map(e => ({ e, d: dist(e), off: false }));
    otherFloor = otherFloor.map(e => ({ e, d: dist(e), off: true }));
    onSwitches = onSwitches.map(s => ({ s, d: dist(s), off: false }));
    otherSwitches = otherSwitches.map(s => ({ s, d: dist(s), off: true }));
    onFloor.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    otherFloor.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    onSwitches.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    otherSwitches.sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
    S._visibleExtracts = [...onFloor, ...otherFloor];
    S._visibleSwitches = [...onSwitches, ...otherSwitches];
    dom.extractCount.textContent = `${onFloor.length + otherFloor.length} / ${onSwitches.length + otherSwitches.length}`;
    renderExtractList([...onFloor, ...otherFloor], [...onSwitches, ...otherSwitches]);
  }

  function factionColor(f) {
    return f === 'pmc' ? '#6de09a' : f === 'scav' ? '#ffbd57' : f === 'shared' ? '#65c7ff' : '#bd9dff';
  }

  function floorShort(name) {
    const f = S.map?.floors.find(x => x.name === name);
    return f?.nameCn || name || '';
  }

  function renderExtractList(items, switchItems = []) {
    if (!items.length && !switchItems.length) {
      dom.extractList.innerHTML = `<div class="extract-empty">本层暂无撤离点/拉闸数据${S.showExtracts ? '' : '（已隐藏）'}</div>`;
      return;
    }
    dom.extractList.innerHTML = '';
    for (const { s, d, off } of switchItems.slice(0, 24)) {
      const row = document.createElement('div');
      row.className = 'extract-row switch-row' + (off ? ' otherfloor' : '') + (isActiveSwitch(s) ? ' active' : '');
      const fl = S.map.floors.find(f => f.name === (s.floor || S.map.floors[0].name));
      row.innerHTML = `<span class="switch-ico">⚡</span>` +
        `<span class="nm">${esc(s.nameCn || s.name)}</span>` +
        `<span class="fac">拉闸</span>` +
        `<span class="dist">${d == null ? (off ? (fl?.nameCn || '') : '') : Math.round(d) + 'm'}</span>`;
      row.title = `${s.nameCn || s.name} · ${s.name}` +
        (off ? '（位于 ' + (fl?.nameCn || s.floor || '其他层') + '）' : '') +
        (s.hint ? '\n' + s.hint : '');
      row.onclick = () => {
        focusWorld(s.x, s.z, Math.max(S.view.zoom, 1.3));
        setAssociation('switch', s.id);
      };
      dom.extractList.appendChild(row);
    }
    for (const { e, d, off } of items.slice(0, 40)) {
      const row = document.createElement('div');
      row.className = 'extract-row' + (off ? ' otherfloor' : '') + (isActiveExtract(e) ? ' active' : '');
      const fl = S.map.floors.find(f => f.name === (e.floor || S.map.floors[0].name));
      row.innerHTML = `<span class="fdot" style="background:${factionColor(e.faction)}"></span>` +
        `<span class="nm">${esc(e.nameCn || e.name)}</span>` +
        `<span class="fac">${esc(e.factionCn || e.faction)}</span>` +
        `<span class="dist">${d == null ? (off ? (fl?.nameCn || '') : '') : Math.round(d) + 'm'}</span>`;
      row.title = `${e.nameCn || e.name} · ${e.name}${off ? '（位于 ' + (fl?.nameCn || e.floor || '其他层') + '）' : ''}`;
      row.onclick = () => {
        focusWorld(e.x, e.z, Math.max(S.view.zoom, 1.2));
        setAssociation('extract', extractKey(e));
      };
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
      dom.teamList.innerHTML = `<div class="team-empty">${onlineEnabled() ? '暂无其他在线玩家' : (S.showTeam ? '暂无其他玩家共享位置' : '共享位置后显示')}</div>`;
      return;
    }
    for (const t of others) {
      const row = document.createElement('div');
      row.className = 'team-row';
      row.style.color = t.color || '#ffb347';
      row.innerHTML = `<span class="tcolor"></span><span class="tname">${esc(t.nickname || '玩家')}</span>` +
        `<span class="tiny">${t.floor && S.floor && t.floor !== S.floor ? esc(floorShort(t.floor)) + ' · ' : ''}${Math.round(Math.hypot(t.x - (S.position?.x ?? t.x), t.z - (S.position?.z ?? t.z)))}m</span>`;
      dom.teamList.appendChild(row);
    }
  }

  // --------------------------------------------------------------- tasks
  function knownTaskIds(ids) {
    return (Array.isArray(ids) ? ids : []).filter(id => !!S.tasks[id]);
  }

  function applyActiveTasks(ids) {
    const next = knownTaskIds(ids);
    const changed = next.length !== S.activeTaskIds.length ||
      next.some((id, i) => id !== S.activeTaskIds[i]);
    if (!changed) return;
    S.activeTaskIds = next;
    renderTaskPanel();
    renderTaskMarkers();
    if (S.taskWindowPlayerId === S.playerId) renderTaskWindow();
    if (onlineEnabled()) scheduleOnlineSync(120);
  }

  function selfTaskPlayer() {
    return {
      playerId: S.playerId, nickname: S.nickname || '玩家',
      color: S.playerColor, tasks: S.activeTaskIds, self: true
    };
  }

  function taskPlayerById(playerId) {
    if (!playerId) return null;
    if (playerId === S.playerId) return selfTaskPlayer();
    return (S.onlinePlayers || []).find(p => p.playerId === playerId) || null;
  }

  function taskPanelPlayers() {
    if (!onlineEnabled()) return [selfTaskPlayer()];
    const rows = [selfTaskPlayer()];
    for (const p of (S.onlinePlayers || [])) {
      if (!p || p.playerId === S.playerId) continue;
      rows.push({ ...p, tasks: Array.isArray(p.tasks) ? p.tasks : [] });
    }
    return rows;
  }

  function playerTaskList(player) {
    return knownTaskIds(player?.tasks || []);
  }

  function taskMapsText(task) {
    const names = (task?.maps || []).map(id => S.mapById[id]?.name).filter(Boolean);
    return names.length ? names.join(' / ') : '无地图目标';
  }

  function taskRequirements(task, limit = 4) {
    const rows = [];
    for (const obj of task?.objectives || []) {
      if (!obj.desc) continue;
      const n = Number(obj.count);
      rows.push({
        desc: obj.desc,
        optional: !!obj.optional,
        count: Number.isFinite(n) && n > 0 ? n : null
      });
      if (rows.length >= limit) break;
    }
    return rows;
  }

  function requirementCountHTML(row) {
    return row.count ? `<span class="task-req-count">需要 ${row.count}</span>` : '';
  }

  function requirementText(row) {
    return row.count ? `${row.desc} · 需要 ${row.count}` : row.desc;
  }

  function taskOnCurrentMap(task) {
    return !!S.map && (task?.maps || []).includes(S.map.id);
  }

  function taskCardHTML(task, otherMap = false) {
    const reqs = taskRequirements(task);
    const reqHTML = reqs.length
      ? `<ul class="task-card-req">${reqs.map(r =>
          `<li class="${r.optional ? 'optional' : ''}">${esc(r.desc)} ${requirementCountHTML(r)}${r.optional ? ' <span class="req-opt">可选</span>' : ''}</li>`
        ).join('')}</ul>`
      : `<div class="task-card-empty">暂无文字需求，查看游戏内任务详情。</div>`;
    return `<div class="task-card${otherMap ? ' other-map' : ''}" data-task-id="${esc(task.id)}">
      <div class="task-card-head"><span class="task-card-name">${esc(task.name)}</span>
      <span class="task-card-level">Lv.${Number(task.minLevel) || 1}</span></div>
      <div class="task-card-maps">${esc(taskMapsText(task))}</div>
      ${reqHTML}
      <div class="task-card-foot">${(task.objectives || []).length} 项目标</div>
    </div>`;
  }

  function renderTaskPanel() {
    if (!dom.taskPlayers || !dom.taskQuick) return;
    const online = onlineEnabled();
    const players = taskPanelPlayers();
    const ownCount = S.activeTaskIds.length;
    if (dom.taskCount) dom.taskCount.textContent = String(ownCount);
    if (dom.taskMarkerBtn) {
      dom.taskMarkerBtn.classList.toggle('active', !!S.showTasks);
      dom.taskMarkerBtn.textContent = S.showTasks ? '显示地点' : '已隐藏';
    }
    const rows = players.map(p => {
      const self = p.playerId === S.playerId;
      const shown = S.taskMarkerPlayers.includes(p.playerId);
      return `<div class="task-player-row${self ? ' self' : ''}" data-player-id="${esc(p.playerId)}">
        <span class="tp-dot" style="background:${esc(p.color || S.playerColor)}"></span>
        <span class="tp-name">${esc(p.nickname || '玩家')}</span>
        <span class="tp-count">${playerTaskList(p).length}</span>
        <button class="tp-eye${shown ? ' on' : ''}" data-eye-player="${esc(p.playerId)}" style="--tp-color:${esc(p.color || S.playerColor)}" title="${shown ? '隐藏该玩家任务地点' : '显示该玩家任务地点'}" aria-label="${shown ? '隐藏该玩家任务地点' : '显示该玩家任务地点'}" aria-pressed="${shown}"><span class="tp-eye-dot"></span></button>
      </div>`;
    }).join('');
    dom.taskPlayers.innerHTML = rows || '<div class="task-player-empty">等待玩家信息…</div>';

    if (!online) {
      const items = S.activeTaskIds.map(id => S.tasks[id]).filter(Boolean).slice(0, 30);
      dom.taskQuick.innerHTML = items.length ? items.map(t =>
        `<div class="task-quick-item" data-task-id="${esc(t.id)}">
          <span class="tqi-mark">◆</span>
          <span class="tqi-name">${esc(t.name)}<span class="tqi-desc">${esc(requirementText(taskRequirements(t, 1)[0] || { desc: '查看详情' }))}</span></span>
          <span class="tqi-map">${esc(taskMapsText(t))}</span>
        </div>`).join('')
        : '<div class="task-quick-empty">日志中未识别到待完成任务。进入游戏或接受任务后会自动更新。</div>';
    } else {
      dom.taskQuick.innerHTML = '<div class="task-quick-empty">点击玩家查看其任务；“显示/隐藏”用于控制该玩家任务地点是否出现在地图上。</div>';
    }
  }

  function closeTaskWindow() {
    S.taskWindowPlayerId = null;
    S.taskWindowPinned = false;
    if (dom.taskWindow) dom.taskWindow.classList.add('hidden');
    if (dom.taskPinBtn) {
      dom.taskPinBtn.classList.remove('pinned');
      dom.taskPinBtn.textContent = '固定';
    }
  }

  function renderTaskWindow() {
    if (!S.taskWindowPlayerId || !dom.taskWindow) return;
    const player = taskPlayerById(S.taskWindowPlayerId);
    if (!player) { closeTaskWindow(); return; }
    if (onlineEnabled() && !player.self && !(S.onlinePlayers || []).some(p => p.playerId === player.playerId)) {
      closeTaskWindow();
      return;
    }
    const tasks = playerTaskList(player).map(id => S.tasks[id]).filter(Boolean);
    dom.taskWindowKicker.textContent = (player.self
      ? (onlineEnabled() ? '我的任务 · 同战局' : '我的任务 · 本地')
      : '同战局玩家任务') + (S.map ? ' · ' + (S.map.name || '') : '');
    dom.taskWindowPlayer.textContent = `${player.nickname || '玩家'} · ${tasks.length}`;
    const current = [];
    const others = [];
    for (const task of tasks) {
      (taskOnCurrentMap(task) ? current : others).push(task);
    }
    const sections = [];
    if (current.length) {
      sections.push(`<div class="task-window-section current">当前地图 · ${esc(S.map?.name || '')}</div>` +
        current.map(task => taskCardHTML(task, false)).join(''));
    }
    if (others.length) {
      sections.push('<div class="task-window-section other">其他地图</div>' +
        others.map(task => taskCardHTML(task, true)).join(''));
    }
    dom.taskWindowList.innerHTML = sections.length
      ? sections.join('')
      : '<div class="task-window-empty">没有可显示的任务。任务识别后会自动更新。</div>';
    dom.taskWindow.classList.remove('hidden');
    dom.taskWindow.classList.toggle('pinned', S.taskWindowPinned);
    dom.taskPinBtn.classList.toggle('pinned', S.taskWindowPinned);
    dom.taskPinBtn.textContent = S.taskWindowPinned ? '已固定' : '固定';
  }

  function openTaskWindow(playerId) {
    const player = taskPlayerById(playerId);
    if (!player) return;
    if (S.taskWindowPlayerId !== playerId) S.taskWindowPinned = false;
    S.taskWindowPlayerId = playerId;
    renderTaskWindow();
  }

  function syncTaskWindowPlayer() {
    if (!S.taskWindowPlayerId) return;
    if (S.taskWindowPlayerId === S.playerId) {
      if (S.taskWindowPlayerId) renderTaskWindow();
      return;
    }
    if (!onlineEnabled() || !(S.onlinePlayers || []).some(p => p.playerId === S.taskWindowPlayerId)) {
      closeTaskWindow();
    } else {
      renderTaskWindow();
    }
  }

  function hideTaskHint() {
    clearTimeout(S.taskHintTimer);
    if (dom.taskHint) {
      dom.taskHint.classList.add('hidden');
      dom.taskHint.dataset.open = '';
    }
  }

  function showTaskHint(taskId, playerId, ev) {
    const task = S.tasks[taskId];
    if (!task || !dom.taskHint) return;
    const player = taskPlayerById(playerId) || selfTaskPlayer();
    const reqs = taskRequirements(task, 3);
    dom.taskHint.innerHTML = `<div class="th-name">${esc(task.name)}</div>
      <div class="th-meta">${esc(player.nickname || '玩家')} · ${esc(taskMapsText(task))}</div>
      ${reqs.length ? reqs.map(r => `<div class="th-line">• ${esc(r.desc)} ${requirementCountHTML(r)}</div>`).join('') : '<div class="th-line th-empty">暂无文字需求</div>'}
      <div class="th-line th-empty">在拖动模式下点击任务点/区域查看；再次点击可关闭。</div>`;
    dom.taskHint.classList.remove('hidden');
    const width = dom.taskHint.offsetWidth || 300;
    const height = dom.taskHint.offsetHeight || 120;
    let left = (ev?.clientX || 0) + 14;
    let top = (ev?.clientY || 0) + 14;
    if (left + width > window.innerWidth - 10) left = window.innerWidth - width - 10;
    if (top + height > window.innerHeight - 10) top = window.innerHeight - height - 10;
    dom.taskHint.style.left = Math.max(8, left) + 'px';
    dom.taskHint.style.top = Math.max(8, top) + 'px';
    clearTimeout(S.taskHintTimer);
    S.taskHintTimer = setTimeout(hideTaskHint, 9000);
  }

  function taskVisibilityPlayers() {
    const allowed = new Set([S.playerId, ...(S.onlinePlayers || []).map(p => p.playerId)]);
    S.taskMarkerPlayers = S.taskMarkerPlayers.filter(id => allowed.has(id));
  }

  function taskPlayerColor(playerId) {
    if (playerId === S.playerId) return S.playerColor;
    return (S.onlinePlayers || []).find(p => p.playerId === playerId)?.color || S.playerColor;
  }

  function appendTaskPin(group, x, y, color) {
    // Thumbtack: plastic cap, collar, shaded neck and a metal needle.
    // Drawn as vector shapes; the reference image is not embedded.
    const pin = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    pin.setAttribute('class', 'task-pin');
    pin.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    pin.setAttribute('filter', 'drop-shadow(0 2px 2px rgba(0,0,0,.62))');
    const ns = (name, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      return node;
    };
    // Needle shadow / tip.
    pin.appendChild(ns('line', {
      x1: 0, y1: 0, x2: 0, y2: -7.2,
      stroke: 'rgba(8,10,8,.92)', 'stroke-width': 2.7, 'stroke-linecap': 'round'
    }));
    pin.appendChild(ns('line', {
      x1: 0, y1: 0, x2: 0, y2: -7.0,
      stroke: '#d7dce2', 'stroke-width': 1.25, 'stroke-linecap': 'round'
    }));
    pin.appendChild(ns('line', {
      x1: -.35, y1: -2.4, x2: -.35, y2: -6.4,
      stroke: 'rgba(255,255,255,.8)', 'stroke-width': .55, 'stroke-linecap': 'round'
    }));
    // Lower collar.
    pin.appendChild(ns('ellipse', {
      cx: 0, cy: -7.0, rx: 6.9, ry: 2.7,
      fill: color, 'fill-opacity': .96, stroke: 'rgba(12,10,7,.9)', 'stroke-width': .85
    }));
    pin.appendChild(ns('ellipse', {
      cx: 0, cy: -7.6, rx: 5.4, ry: 1.55,
      fill: 'rgba(255,255,255,.22)'
    }));
    // Neck and head.
    pin.appendChild(ns('path', {
      d: 'M -3.05 -7.6 L -3.05 -14.3 Q 0 -15.5 3.05 -14.3 L 3.05 -7.6 Z',
      fill: color, 'fill-opacity': .98, stroke: 'rgba(12,10,7,.85)', 'stroke-width': .8
    }));
    pin.appendChild(ns('path', {
      d: 'M 1.2 -8.0 L 3.05 -8.0 L 3.05 -14.3 Q 2.4 -14.8 1.6 -15.0 Z',
      fill: 'rgba(20,10,4,.26)'
    }));
    pin.appendChild(ns('line', {
      x1: -2.55, y1: -8.3, x2: -2.55, y2: -13.2,
      stroke: 'rgba(255,255,255,.26)', 'stroke-width': .7, 'stroke-linecap': 'round'
    }));
    pin.appendChild(ns('ellipse', {
      cx: 0, cy: -15.1, rx: 7.2, ry: 3.5,
      fill: color, stroke: 'rgba(12,10,7,.9)', 'stroke-width': .9
    }));
    pin.appendChild(ns('ellipse', {
      cx: 0, cy: -15.9, rx: 5.8, ry: 2.15,
      fill: 'rgba(255,255,255,.28)'
    }));
    pin.appendChild(ns('ellipse', {
      cx: -2.2, cy: -16.35, rx: 2.2, ry: .85,
      fill: 'rgba(255,255,255,.48)'
    }));
    // Generous transparent hit target.
    pin.appendChild(ns('circle', {
      cx: 0, cy: -9, r: 16, fill: 'transparent', 'pointer-events': 'all'
    }));
    group.appendChild(pin);
  }

  function renderTaskMarkers() {
    if (!dom.taskLayer) return;
    dom.taskLayer.innerHTML = '';
    if (!S.map || !S.showTasks) {
      dom.taskLayer.classList.remove('task-clickable');
      return;
    }
    const { w, h } = viewportSize();
    dom.taskLayer.setAttribute('viewBox', `0 0 ${w} ${h}`);
    dom.taskLayer.classList.toggle('task-clickable', S.tool === 'pan');
    taskVisibilityPlayers();
    const drawings = [];
    for (const playerId of S.taskMarkerPlayers) {
      const player = taskPlayerById(playerId);
      if (!player) continue;
      const color = taskPlayerColor(playerId);
      for (const taskId of playerTaskList(player)) {
        const task = S.tasks[taskId];
        if (!task) continue;
        for (const obj of task.objectives || []) {
          for (const place of obj.places || []) {
            if (place.mapId !== S.map.id) continue;
            const pts = (place.points || []).map(([x, z]) => {
              const p = worldToPixel(x, z);
              return toScreen(p.x, p.y);
            }).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
            if (!pts.length) continue;
            const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            g.setAttribute('class', 'task-shape' + (place.floor && S.floor && place.floor !== S.floor ? ' off-floor' : ''));
            g.dataset.taskId = taskId;
            g.dataset.playerId = playerId;
            const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
            title.textContent = `${task.name} · ${obj.desc || ''}` + (obj.count ? ` · 需要 ${obj.count}` : '');
            g.appendChild(title);
            if (place.shape === 'area' && pts.length >= 3) {
              const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
              poly.setAttribute('points', pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
              poly.setAttribute('fill', color);
              poly.setAttribute('fill-opacity', '.18');
              poly.setAttribute('stroke', color);
              poly.setAttribute('stroke-opacity', '.95');
              poly.setAttribute('stroke-width', '1.6');
              poly.setAttribute('stroke-dasharray', '7 4');
              poly.setAttribute('vector-effect', 'non-scaling-stroke');
              g.appendChild(poly);
              const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
              const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
              appendTaskPin(g, cx, cy, color);
            } else {
              appendTaskPin(g, pts[0].x, pts[0].y, color);
            }
            dom.taskLayer.appendChild(g);
            drawings.push(g);
          }
        }
      }
    }
    // Task names stay hidden until hover; keep the DOM light for large sets.
    if (drawings.length > 260) {
      drawings.slice(260).forEach(g => { g.style.display = 'none'; });
    }
  }

  function createExtractElement(e, off = false) {
    const p = worldToPixel(e.x, e.z);
    const s = toScreen(p.x, p.y);
    if (s.x < -160 || s.y < -80 || s.x > viewportSize().w + 200 || s.y > viewportSize().h + 80) return null;
    const active = isActiveExtract(e);
    const el = document.createElement('div');
    el.className = `extract-marker ${e.faction || 'shared'}${e.requirements ? ' require' : ''}${off ? ' off-floor' : ''}${active ? ' assoc-active' : ''}`;
    el.style.left = s.x + 'px';
    el.style.top = s.y + 'px';
    const fac = e.type === 'transit' ? 'TRANSIT' : ({ pmc: 'PMC', scav: 'SCAV', shared: 'SHARED' }[e.faction] || '');
    const linked = extractSwitches(e).length;
    el.innerHTML = `<div class="node">${ICONS[e.type === 'transit' ? 'transit' : 'exit']}</div>` +
      `<div class="label"><span>${esc(e.nameCn || e.name)}</span><span class="fac">${fac}${linked ? ' · ⚡关联' : ''}${off ? ' · ' + esc(floorShort(e.floor)) : ''}</span></div>`;
    el.title = `${e.nameCn || e.name}（${e.name}） · ${e.factionCn || e.faction}` +
      (off ? '（其他楼层）' : '') +
      (e.requirements?.length ? '\n需要：' + e.requirements.map(r => `${r.name} ×${r.count}`).join('，') : '') +
      (linked ? `\n关联拉闸点：${extractSwitches(e).map(x => x.nameCn || x.name).join('、')}` : '') +
      `\nX ${e.x.toFixed(1)}  Z ${e.z.toFixed(1)}`;
    const focus = (ev) => {
      ev.stopPropagation();
      focusWorld(e.x, e.z, Math.max(S.view.zoom, 1.35));
      setAssociation('extract', extractKey(e));
    };
    el.addEventListener('click', focus);
    el.querySelector('.label')?.addEventListener('click', focus);
    el.querySelector('.node')?.addEventListener('click', focus);
    return el;
  }

  function createSwitchElement(sw, off = false) {
    const p = worldToPixel(sw.x, sw.z);
    const s = toScreen(p.x, p.y);
    if (s.x < -180 || s.y < -90 || s.x > viewportSize().w + 220 || s.y > viewportSize().h + 90) return null;
    const active = isActiveSwitch(sw);
    const el = document.createElement('div');
    el.className = `extract-marker switch-marker${off ? ' off-floor' : ''}${active ? ' assoc-active' : ''}`;
    el.style.left = s.x + 'px';
    el.style.top = s.y + 'px';
    const typeCn = sw.type === 'power' ? '电源' : sw.type === 'button' ? '按钮' : '拉闸';
    const linked = switchExtracts(sw).length;
    el.innerHTML = `<div class="node">${ICONS.switch}</div>` +
      `<div class="label"><span>${esc(sw.nameCn || sw.name)}</span><span class="fac">${typeCn}${linked ? ' · ' + linked + ' 撤离' : ''}${off ? ' · ' + esc(floorShort(sw.floor)) : ''}</span></div>`;
    el.title = `${sw.nameCn || sw.name}（${sw.name}）` +
      (off ? '（其他楼层）' : '') +
      (sw.hint ? '\n' + sw.hint : '') +
      (linked ? `\n关联撤离点：${switchExtracts(sw).map(e => e.nameCn || e.name).join('、')}` : '') +
      `\nX ${sw.x.toFixed(1)}  Z ${sw.z.toFixed(1)}`;
    const focus = (ev) => {
      ev.stopPropagation();
      focusWorld(sw.x, sw.z, Math.max(S.view.zoom, 1.35));
      setAssociation('switch', sw.id);
    };
    el.addEventListener('click', focus);
    el.querySelector('.label')?.addEventListener('click', focus);
    el.querySelector('.node')?.addEventListener('click', focus);
    return el;
  }

  function drawAssociationLines() {
    const svg = dom.linkLayer;
    if (!svg) return;
    svg.innerHTML = '';
    if (!S.assoc || !S.map || !S.showExtracts) return;
    const all = (S.extracts[S.map.id] || []).filter(e => e.type === 'extract');
    let center = null;
    let targets = [];
    if (S.assoc.kind === 'switch') {
      center = (S.switches[S.map.id] || []).find(s => s.id === S.assoc.key);
      targets = center ? switchExtracts(center) : [];
    } else {
      center = all.find(e => extractKey(e) === S.assoc.key);
      targets = center ? extractSwitches(center) : [];
    }
    if (!center || !targets.length) return;
    const { w, h } = viewportSize();
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    const screenPoint = (p) => {
      const ip = worldToPixel(p.x, p.z);
      return toScreen(ip.x, ip.y);
    };
    const a = screenPoint(center);
    for (const target of targets) {
      const b = screenPoint(target);
      const add = (cls) => {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', a.x);
        line.setAttribute('y1', a.y);
        line.setAttribute('x2', b.x);
        line.setAttribute('y2', b.y);
        line.setAttribute('class', cls);
        svg.appendChild(line);
      };
      add('assoc-line-glow');
      add('assoc-line');
      add('assoc-line dot');
      for (const pt of [a, b]) {
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', pt.x);
        circle.setAttribute('cy', pt.y);
        circle.setAttribute('r', '4');
        circle.setAttribute('fill', '#ffd166');
        circle.setAttribute('opacity', '0.9');
        circle.setAttribute('filter', 'drop-shadow(0 0 4px #ffd166)');
        svg.appendChild(circle);
      }
    }
  }

  function positionMarkers() {
    if (!S.map) return;
    dom.markers.innerHTML = '';
    // extracts + extraction switches
    if (S.showExtracts) {
      const layers = [];
      for (const { e, off } of (S._visibleExtracts || [])) {
        const el = createExtractElement(e, off);
        if (el) {
          dom.markers.appendChild(el);
          layers.push(el);
        }
      }
      for (const { s, off } of (S._visibleSwitches || [])) {
        const el = createSwitchElement(s, off);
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
    drawAssociationLines();
    // player
    const p = playerMarker();
    if (p) {
      const px = worldToPixel(p.x, p.z);
      const s = toScreen(px.x, px.y);
      const el = document.createElement('div');
      el.className = 'player-marker';
      el.style.left = s.x + 'px';
      el.style.top = s.y + 'px';
      el.style.color = S.playerColor || '#ffb347';
      const floorText = p.floor && S.floor && p.floor !== S.floor ? ` · ${floorShort(p.floor)}` : '';
      el.innerHTML = `<div class="pulse"></div><div class="ring"></div>` +
        `<div class="arrow" style="transform:rotate(${p.rotation || 0}deg)">${ICONS.player}</div>` +
        `<div class="tag">YOU${floorText} · ${Math.round(p.y)}m</div>`;
      dom.markers.appendChild(el);
    }
    // shared team positions: show all floors at once
    for (const t of S.team) {
      if (!t || t.player_id === S.playerId) continue;
      if ((t.map_id || t.mapId) !== S.map.id) continue;
      const px = worldToPixel(t.x, t.z);
      const s = toScreen(px.x, px.y);
      const el = document.createElement('div');
      el.className = 'team-marker';
      el.style.color = t.color || '#55e0ff';
      el.style.left = s.x + 'px';
      el.style.top = s.y + 'px';
      const floorText = t.floor && S.floor && t.floor !== S.floor ? ` · ${floorShort(t.floor)}` : '';
      el.innerHTML = `<div class="dir" style="transform:rotate(${Number(t.heading) || 0}deg)"></div>` +
        `<div class="node"></div><div class="tag"><b>${esc(t.nickname || '玩家')}</b>${floorText}</div>`;
      dom.markers.appendChild(el);
    }
    renderLabels();
    renderTaskMarkers();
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
    focusWorld(shot.x, shot.z, S.view.zoom);
    if (onlineEnabled()) scheduleOnlineSync(60);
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
      if (Array.isArray(st.log?.activeTaskIds)) applyActiveTasks(st.log.activeTaskIds);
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
    if (onlineEnabled()) return;
    try {
      const q = `/api/positions?map_id=${encodeURIComponent(S.map.id)}`;
      const d = await api(q);
      S.team = d.positions || [];
      renderTeam();
      positionMarkers();
    } catch (e) {
      // silent; this endpoint is optional
    }
  }

  async function publishPosition() {
    if (!S.map) return;
    if (onlineEnabled()) {
      if (S.position?.coords && S.position.mapId === S.map.id) scheduleOnlineSync(50);
      return;
    }
    if (!S.showTeam || !S.position?.coords) return;
    if (S.position.mapId !== S.map.id) return;
    try {
      await api('/api/positions', {
        method: 'POST',
        body: JSON.stringify({
          mapId: S.map.id, floor: S.floor, playerId: S.playerId,
          nickname: S.nickname || '玩家', color: S.playerColor,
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

  // --------------------------------------------------------------- memos
  const MEMO_KEY = 'eft.memos';

  function memoScope() {
    return onlineEnabled() ? 'raid:' + (S.onlineRaid || 'default') : 'local';
  }

  function loadMemos() {
    const all = store.get(MEMO_KEY, {}) || {};
    const rows = Array.isArray(all[memoScope()]) ? all[memoScope()] : [];
    S.memos = rows.slice(0, 50).map(m => ({
      id: String(m.id || ''),
      text: String(m.text || '').slice(0, 300),
      createdAt: Number(m.createdAt) || Date.now()
    })).filter(m => m.id && m.text);
  }

  function saveMemos() {
    const all = store.get(MEMO_KEY, {}) || {};
    all[memoScope()] = S.memos;
    store.set(MEMO_KEY, all);
  }

  function memoTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function memoGroupHeader(label, color, count) {
    const head = document.createElement('div');
    head.className = 'memo-group-head';
    head.innerHTML = `<span class="memo-dot" style="background:${esc(color || '#ffb347')};box-shadow:0 0 6px ${esc(color || '#ffb347')}"></span>` +
      `<b>${esc(label)}</b><span>${count}</span>`;
    return head;
  }

  function renderMemos() {
    if (!dom.memoList) return;
    dom.memoList.innerHTML = '';
    dom.memoCount.textContent = String(S.memos.length);

    const own = document.createElement('div');
    own.className = 'memo-group';
    own.appendChild(memoGroupHeader('我的备忘', S.playerColor, S.memos.length));
    if (!S.memos.length) {
      const empty = document.createElement('div');
      empty.className = 'memo-empty';
      empty.textContent = onlineEnabled()
        ? '写下需要记住的事项；在线时会分享给同战局玩家。'
        : '写下需要记住的事项；本地模式只有自己可见。';
      own.appendChild(empty);
    } else {
      for (const memo of S.memos) {
        const row = document.createElement('div');
        row.className = 'memo-item';
        row.innerHTML = `<span class="memo-text">${esc(memo.text)}</span>` +
          `<button class="memo-del" data-memo-id="${esc(memo.id)}" title="删除这条备忘">×</button>`;
        row.querySelector('.memo-del').onclick = () => deleteMemo(memo.id);
        own.appendChild(row);
      }
    }
    dom.memoList.appendChild(own);

    if (!onlineEnabled()) return;
    const groups = (S.onlineMemos || []).filter(g =>
      g.clientId !== S.onlineClientId && g.playerId !== S.playerId && Array.isArray(g.items) && g.items.length
    );
    if (!groups.length) {
      const hint = document.createElement('div');
      hint.className = 'memo-empty';
      hint.textContent = S.onlineConnected
        ? '暂未看到同战局玩家的备忘。'
        : '在线未连接，其他玩家备忘暂不可见。';
      dom.memoList.appendChild(hint);
      return;
    }
    for (const group of groups) {
      const sec = document.createElement('div');
      sec.className = 'memo-group';
      sec.appendChild(memoGroupHeader(group.nickname || '玩家', group.color, group.items.length));
      for (const memo of group.items) {
        const row = document.createElement('div');
        row.className = 'memo-item read-only';
        row.title = memoTime(memo.createdAt ? Number(memo.createdAt) : 0);
        row.innerHTML = `<span class="memo-text">${esc(memo.text || '')}</span>`;
        sec.appendChild(row);
      }
      dom.memoList.appendChild(sec);
    }
  }

  function addMemo() {
    const text = String(dom.memoInput.value || '').trim();
    if (!text) { toast('请先输入备忘内容。', 'warn'); return; }
    if (S.memos.length >= 50) { toast('每人最多 50 条备忘。', 'warn'); return; }
    S.memos.push({
      id: crypto.randomUUID ? crypto.randomUUID() : 'memo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      text: text.slice(0, 300),
      createdAt: Date.now()
    });
    saveMemos();
    dom.memoInput.value = '';
    renderMemos();
    if (onlineEnabled()) scheduleOnlineSync(80);
  }

  function deleteMemo(id) {
    const before = S.memos.length;
    S.memos = S.memos.filter(m => m.id !== id);
    if (S.memos.length === before) return;
    saveMemos();
    renderMemos();
    if (onlineEnabled()) scheduleOnlineSync(80);
  }

  // ---------------------------------------------------------- online mode
  function onlineBase() {
    return (S.onlineServer || '').replace(/\/+$/, '');
  }

  function onlineEnabled() {
    return S.mapMode === 'online';
  }

  function onlineKey(mapId, floor) {
    return (mapId || '') + '|' + (floor || '');
  }

  function normalizeServer(value) {
    let v = String(value || '').trim();
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
    return v.replace(/\/+$/, '');
  }

  function onlineErrorText(err) {
    const text = String((err && (err.message || err)) || '');
    if (!text) return '无法连接服务器';
    if (/Failed to fetch|NetworkError|Load failed/i.test(text)) {
      return '无法连接服务器（网络错误或 CORS 被拒绝）';
    }
    if (/abort/i.test(text)) return '连接服务器超时';
    return text;
  }

  async function onlineFetch(path, options = {}, timeout = 4500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const init = { ...options, signal: ctrl.signal };
      init.headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
      const res = await fetch(onlineBase() + path, init);
      const text = await res.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch {}
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function setOnlineStatus(ok, text, isChecking = false) {
    if (!onlineEnabled()) return;
    dom.onlineStatus.textContent = text || (ok ? '已连接' : '连接异常');
    dom.onlineAlert.classList.toggle('hidden', !!ok);
    if (ok) {
      dom.onlineDot.className = 'dot on';
      if (S.onlineError) toast('在线同步已恢复。', '', 3000);
      S.onlineError = '';
    } else {
      dom.onlineDot.className = 'dot err';
      dom.onlineAlert.textContent = text || '连接异常，正在尝试重连…';
      S.onlineError = text || '连接异常';
    }
  }

  function setOnlineChecking(text) {
    if (!onlineEnabled()) return;
    dom.onlineDot.className = 'dot warn';
    dom.onlineStatus.textContent = text || '正在检测服务器…';
    dom.onlineAlert.classList.add('hidden');
  }

  function updateOnlineModeUI() {
    const online = onlineEnabled();
    dom.modeLocalBtn.classList.toggle('active', !online);
    dom.modeOnlineBtn.classList.toggle('active', online);
    dom.onlineConfig.classList.toggle('hidden', !online);
    $$('.online-only').forEach(el => el.classList.toggle('hidden', !online));
    dom.onlineServer.value = S.onlineServer || '';
    dom.raidInput.value = S.onlineRaid || 'default';
    dom.raidActive.textContent = S.onlineRaid || '默认';
    if (online && S.map) {
      mergeOnlineDrawings();
      drawCanvas();
    }
    if (!online) {
      clearTimeout(S.onlineSyncTimer);
      clearTimeout(S.onlineRetryTimer);
      S.onlineSyncTimer = null;
      S.onlineRetryTimer = null;
      S.onlineConnected = false;
      S.onlineError = '';
      dom.onlineDot.className = 'dot';
      dom.onlineAlert.classList.add('hidden');
      S.drawings = S.drawings.filter(st => !st._remote);
      drawCanvas();
      S.team = [];
      S.onlineMemos = [];
      S.onlinePlayers = [];
      if (S.taskWindowPlayerId && S.taskWindowPlayerId !== S.playerId) closeTaskWindow();
      taskVisibilityPlayers();
      renderTaskPanel();
      renderTaskMarkers();
      renderTeam();
      positionMarkers();
    }
    renderMemos();
    renderTaskPanel();
    if (dom.taskLayer) renderTaskMarkers();
  }

  function showOnlinePrompt(message) {
    if (S.onlinePrompted) return;
    S.onlinePrompted = true;
    dom.onlinePromptMsg.textContent = message || '无法连接服务器。';
    dom.onlinePrompt.classList.remove('hidden');
  }

  function scheduleOnlineSync(delay = 2500) {
    clearTimeout(S.onlineSyncTimer);
    if (!onlineEnabled() || !S.onlineServer) return;
    S.onlineSyncTimer = setTimeout(syncOnline, delay);
  }

  function onlinePayload() {
    const batch = S.onlinePending.slice(0, 50);
    let position = null;
    if (S.position?.coords && S.map && S.position.mapId === S.map.id) {
      position = {
        map_id: S.map.id, floor: S.floor,
        x: S.position.x, y: S.position.y, z: S.position.z,
        heading: S.position.rotation || 0
      };
    }
    return {
      clientId: S.onlineClientId,
      playerId: S.playerId,
      author: S.author,
      nickname: S.nickname || '玩家',
      color: S.playerColor,
      raidId: S.onlineRaid || 'default',
      mapId: S.map?.id || '',
      floor: S.floor || '',
      cursor: S.onlineCursor,
      ops: batch,
      position,
      memos: S.memos,
      tasks: S.activeTaskIds
    };
  }

  async function buildOnlineResyncOps() {
    try {
      const d = await api('/api/drawings/all');
      const rows = Array.isArray(d.drawings) ? d.drawings.slice(0, 2000) : [];
      const stamp = Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      return rows.map(st => ({
        opId: S.onlineClientId + '-snap-' + stamp + '-' + st.id,
        clientId: S.onlineClientId,
        author: S.author,
        type: 'stroke',
        mapId: st.map_id || st.mapId,
        floor: st.floor,
        stroke: {
          id: st.id,
          type: st.type || 'stroke',
          author: S.author,
          color: st.color || '#ffb347',
          width: st.width || 3,
          opacity: Number(st.opacity ?? 1),
          points: st.points || [],
          createdAt: st.created_at || st.createdAt || Date.now()
        },
        ts: Date.now()
      }));
    } catch {
      return [];
    }
  }

  async function syncOnline() {
    if (!onlineEnabled() || !S.onlineServer || S.onlineSyncing) return;
    S.onlineSyncing = true;
    let resyncOps = null;
    try {
      if (S.onlineResyncPending) {
        resyncOps = await buildOnlineResyncOps();
        if (!onlineEnabled()) return;
      }
      const payload = onlinePayload();
      if (resyncOps) {
        payload.resync = true;
        payload.ops = resyncOps;
      }
      const sent = payload.ops.length;
      const d = await onlineFetch('/api/online/sync', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (!onlineEnabled()) return;
      S.onlineConnected = true;
      S.onlineCursor = Number(d.cursor) || 0;
      if (resyncOps) {
        S.onlinePending = [];
        S.onlineResyncPending = false;
      } else if (sent) {
        S.onlinePending = S.onlinePending.slice(sent);
      }
      setOnlineStatus(true, `已连接 · 战局 ${S.onlineRaid || 'default'}`);
      applyOnlineOps(d.ops || []);
      S.onlinePlayers = Array.isArray(d.players) ? d.players : [];
      S.onlineMemos = Array.isArray(d.memos) ? d.memos : [];
      applyOnlinePositions(d.positions || []);
      taskVisibilityPlayers();
      syncTaskWindowPlayer();
      renderTaskPanel();
      renderTaskMarkers();
      renderMemos();
      scheduleOnlineSync(2500);
    } catch (e) {
      if (!onlineEnabled()) return;
      S.onlineConnected = false;
      S.onlineResyncPending = true;
      S.onlineCursor = 0;
      setOnlineStatus(false, '连接异常，正在重连：' + onlineErrorText(e));
      scheduleOnlineSync(3000);
    } finally {
      S.onlineSyncing = false;
    }
  }

  async function beginOnline(startup = false) {
    updateOnlineModeUI();
    if (!onlineEnabled()) return;
    if (!S.onlineServer) {
      setOnlineChecking('请先输入服务器地址');
      if (startup) showOnlinePrompt('尚未配置在线服务器地址。');
      return;
    }
    if (startup && !S.onlineStartupChecked) {
      S.onlineStartupChecked = true;
      setOnlineChecking('正在检测服务器连接…');
      let ok = false;
      try {
        const d = await onlineFetch('/api/health', {}, 4000);
        ok = !!d.ok;
      } catch (e) {
        S.onlineError = onlineErrorText(e);
      }
      if (!onlineEnabled()) return;
      if (!ok) {
        const message = S.onlineError || '无法连接服务器，请检查地址或服务端状态。';
        setOnlineStatus(false, '连接失败：' + message);
        showOnlinePrompt(message);
        scheduleOnlineSync(3000);
        return;
      }
    }
    scheduleOnlineSync(0);
  }

  function onlineLeave(raidId = S.onlineRaid, server = S.onlineServer) {
    if (!server) return;
    const payload = JSON.stringify({
      raidId: raidId || 'default',
      clientId: S.onlineClientId
    });
    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
        navigator.sendBeacon(server.replace(/\/+$/, '') + '/api/online/leave', blob);
      } else {
        fetch(server.replace(/\/+$/, '') + '/api/online/leave', {
          method: 'POST', body: payload, keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' }
        }).catch(() => {});
      }
    } catch {}
  }

  function setMapMode(mode, opts = {}) {
    const leaving = S.mapMode === 'online' && mode !== 'online';
    if (leaving) onlineLeave();
    S.mapMode = mode === 'online' ? 'online' : 'local';
    store.set('eft.mapMode', S.mapMode);
    if (leaving) S.onlineMemos = [];
    loadMemos();
    renderMemos();
    updateOnlineModeUI();
    if (opts.keepScroll !== true && dom.rightbar) dom.rightbar.scrollTop = 0;
    if (S.mapMode === 'online') {
      S.onlineResyncPending = true;
      S.onlineCursor = 0;
      if (!S.onlineServer) {
        try { dom.onlineServer.focus({ preventScroll: true }); } catch { dom.onlineServer.focus(); }
        setOnlineChecking('请输入服务器地址');
      } else {
        beginOnline(!!opts.startup);
      }
    } else {
      toast('已切换到本地模式。');
    }
  }

  function applyOnlineOps(ops) {
    if (!Array.isArray(ops) || !ops.length) return;
    let changed = false;
    for (const op of ops) {
      if (!op || !op.opId) continue;
      if (S.onlineSeen.includes(op.opId)) continue;
      S.onlineSeen.push(op.opId);
      if (S.onlineSeen.length > 1200) S.onlineSeen = S.onlineSeen.slice(-600);
      if (op.clientId === S.onlineClientId) continue;
      if (op.type === 'purge') {
        purgeOnlinePlayer(op);
        changed = true;
        continue;
      }
      const key = onlineKey(op.mapId, op.floor);
      if (!S.onlineDrawings[key]) S.onlineDrawings[key] = [];
      const onMap = S.map && op.mapId === S.map.id;
      if (op.type === 'stroke' && op.stroke) {
        const st = {
          ...op.stroke,
          author: op.author || op.stroke.author || '玩家',
          map_id: op.mapId,
          floor: op.floor,
          opacity: Number(op.stroke.opacity ?? 1),
          _remote: true
        };
        if (!S.onlineDrawings[key].some(x => x.id === st.id)) {
          S.onlineDrawings[key].push(st);
          if (onMap && !S.drawings.some(x => x.id === st.id)) {
            S.drawings.push(st);
            changed = true;
          }
        }
      } else if (op.type === 'erase') {
        const ids = new Set(op.deletedIds || []);
        S.onlineDrawings[key] = S.onlineDrawings[key].filter(x => !ids.has(x.id));
        if (onMap) {
          S.drawings = S.drawings.filter(x => !ids.has(x.id));
          changed = true;
        }
      } else if (op.type === 'clear') {
        const author = op.author;
        S.onlineDrawings[key] = S.onlineDrawings[key].filter(x => x.author !== author);
        if (onMap) {
          S.drawings = S.drawings.filter(x => x.author !== author);
          changed = true;
        }
      }
    }
    if (changed) drawCanvas();
  }

  function purgeOnlinePlayer(op) {
    const author = op.author;
    const playerId = op.playerId;
    const clientId = op.clientId;
    if (author) {
      S.drawings = S.drawings.filter(st => !(st._remote && st.author === author));
    }
    for (const key of Object.keys(S.onlineDrawings)) {
      S.onlineDrawings[key] = S.onlineDrawings[key].filter(st => {
        if (author && st.author === author) return false;
        return true;
      });
    }
    if (playerId) S.team = S.team.filter(p => p.player_id !== playerId);
    S.onlineMemos = (S.onlineMemos || []).filter(g =>
      g.clientId !== clientId && g.playerId !== playerId
    );
    renderTeam();
    renderMemos();
    drawCanvas();
    positionMarkers();
  }

  function applyOnlinePositions(positions) {
    if (!onlineEnabled() || !Array.isArray(positions)) return;
    const mapId = S.map?.id;
    S.team = positions.filter(p => {
      const m = p.map_id || p.mapId;
      return m === mapId;
    });
    renderTeam();
    positionMarkers();
  }

  function mergeOnlineDrawings() {
    if (!S.map || !S.floor) return;
    const prefix = S.map.id + '|';
    const ids = new Set(S.drawings.map(s => s.id));
    for (const key of Object.keys(S.onlineDrawings)) {
      if (!key.startsWith(prefix)) continue;
      for (const st of S.onlineDrawings[key]) {
        if (!ids.has(st.id)) {
          S.drawings.push(st);
          ids.add(st.id);
        }
      }
    }
  }

  function enqueueOnlineOp(op) {
    if (!onlineEnabled()) return;
    op.opId = S.onlineClientId + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    op.clientId = S.onlineClientId;
    op.author = op.author || S.author;
    op.raidId = S.onlineRaid || 'default';
    op.mapId = op.mapId || S.map?.id;
    op.floor = op.floor || S.floor;
    op.ts = Date.now();
    S.onlinePending.push(op);
    if (S.onlinePending.length > 300) S.onlinePending = S.onlinePending.slice(-300);
    scheduleOnlineSync(80);
  }

  dom.modeLocalBtn.onclick = () => setMapMode('local');
  dom.modeOnlineBtn.onclick = () => setMapMode('online');
  dom.onlineSaveBtn.onclick = () => {
    const server = normalizeServer(dom.onlineServer.value);
    if (!server) { toast('请输入服务器地址。', 'warn'); return; }
    if (S.mapMode === 'online' && S.onlineServer && S.onlineServer !== server) {
      onlineLeave(S.onlineRaid, S.onlineServer);
    }
    S.onlineServer = server;
    store.set('eft.onlineServer', server);
    dom.onlineServer.value = server;
    S.onlineResyncPending = true;
    S.onlineCursor = 0;
    if (S.mapMode !== 'online') setMapMode('online');
    else beginOnline(false);
  };
  dom.onlineServer.onkeydown = (ev) => { if (ev.key === 'Enter') dom.onlineSaveBtn.click(); };
  dom.raidApplyBtn.onclick = () => {
    const raid = (dom.raidInput.value || '').trim() || 'default';
    const oldRaid = S.onlineRaid;
    if (onlineEnabled() && oldRaid !== raid) onlineLeave(oldRaid);
    S.onlineRaid = raid;
    store.set('eft.onlineRaid', raid);
    dom.raidActive.textContent = raid;
    S.onlineCursor = 0;
    S.onlineSeen = [];
    S.onlineDrawings = {};
    S.onlinePending = [];
    S.onlineResyncPending = true;
    S.team = [];
    S.onlineMemos = [];
    S.memos = [];
    loadMemos();
    renderMemos();
    updateOnlineModeUI();
    loadDrawings();
    toast('已切换到战局 ' + raid);
    if (onlineEnabled()) scheduleOnlineSync(0);
  };
  dom.raidInput.onkeydown = (ev) => { if (ev.key === 'Enter') dom.raidApplyBtn.click(); };
  dom.onlinePromptLocal.onclick = () => {
    dom.onlinePrompt.classList.add('hidden');
    setMapMode('local');
  };
  dom.onlinePromptKeep.onclick = () => {
    dom.onlinePrompt.classList.add('hidden');
    setOnlineStatus(false, '连接失败，正在重试…');
    scheduleOnlineSync(2000);
  };
  dom.onlinePromptNew.onclick = () => {
    dom.onlinePrompt.classList.add('hidden');
    try { dom.onlineServer.focus({ preventScroll: true }); } catch { dom.onlineServer.focus(); }
    setOnlineChecking('请输入新的服务器地址');
  };
  dom.assocClose.onclick = () => setAssociation(null);
  dom.memoAddBtn.onclick = addMemo;
  dom.memoInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      addMemo();
    }
  });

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

  function drawingHit(st, x, z, radius) {
    const pts = st.points || [];
    if (!pts.length) return false;
    const type = st.type || 'stroke';
    if (type === 'pin') return Math.hypot(pts[0][0] - x, pts[0][1] - z) <= radius + 10 / S.view.zoom;
    if (type === 'rect' || type === 'ellipse') {
      const a = pts[0], b = pts[pts.length - 1];
      const minX = Math.min(a[0], b[0]) - radius, maxX = Math.max(a[0], b[0]) + radius;
      const minZ = Math.min(a[1], b[1]) - radius, maxZ = Math.max(a[1], b[1]) + radius;
      if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
      if (type === 'rect') return true;
      const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
      const rx = Math.abs(b[0] - a[0]) / 2 + radius;
      const rz = Math.abs(b[1] - a[1]) / 2 + radius;
      return ((x - cx) / Math.max(rx, 0.1)) ** 2 + ((z - cz) / Math.max(rz, 0.1)) ** 2 <= 1;
    }
    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(pts[i][0] - x, pts[i][1] - z) <= radius) return true;
    }
    return false;
  }

  function eraseAt(imagePt) {
    const radius = 16 / S.view.zoom;
    const deleted = [];
    S.drawings = S.drawings.filter(st => {
      if (st.author && st.author !== S.author) return true;
      const hit = drawingHit(st, imagePt.x, imagePt.y, radius);
      if (hit) deleted.push(st.id);
      return !hit;
    });
    drawCanvas();
    if (deleted.length) persistStrokes([], deleted);
  }

  function addPin(pt) {
    if (!S.map) return;
    const pin = {
      id: crypto.randomUUID ? crypto.randomUUID() : 'pin-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      type: 'pin', author: S.author, color: S.penColor, width: S.penWidth, opacity: S.penOpacity,
      map_id: S.map.id, floor: S.floor,
      points: [[pt.x, pt.y]], createdAt: Date.now()
    };
    S.drawings.push(pin);
    drawCanvas();
    persistStrokes([{
      id: pin.id, type: 'pin', color: pin.color, width: pin.width,
      opacity: pin.opacity, points: pin.points, createdAt: pin.createdAt
    }]);
    toast('已添加图钉标点。', '', 1400);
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
    if (S.tool === 'pin') {
      return;
    }
    if (S.tool === 'pen' || S.tool === 'rect' || S.tool === 'ellipse') {
      dom.interaction.setPointerCapture?.(ev.pointerId);
      const shape = S.tool === 'rect' || S.tool === 'ellipse';
      S.activeStroke = {
        id: crypto.randomUUID ? crypto.randomUUID() : 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
        type: shape ? S.tool : 'stroke',
        author: S.author, color: S.penColor, width: S.penWidth, opacity: S.penOpacity,
        map_id: S.map.id, floor: S.floor,
        points: shape ? [[pt.x, pt.y], [pt.x, pt.y]] : [[pt.x, pt.y]],
        createdAt: Date.now()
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
    if (S.activeStroke.type === 'rect' || S.activeStroke.type === 'ellipse') {
      S.activeStroke.points[1] = [pt.x, pt.y];
      drawCanvas();
      return;
    }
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
    if (st.type === 'rect' || st.type === 'ellipse') {
      const [a, b] = st.points;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) st.points[1] = [a[0] + 8, a[1] + 8];
    } else if (st.points.length === 1) {
      st.points.push([st.points[0][0] + 0.01, st.points[0][1] + 0.01]);
    }
    S.drawings.push(st);
    drawCanvas();
    persistStrokes([{
      id: st.id, type: st.type || 'stroke', color: st.color, width: st.width,
      opacity: st.opacity ?? 1, points: st.points, createdAt: st.createdAt
    }]);
  }
  dom.interaction.addEventListener('pointerup', finishPointer);
  dom.interaction.addEventListener('pointercancel', finishPointer);
  dom.interaction.addEventListener('click', (ev) => {
    if (S.tool !== 'pin' || ev.button !== 0) return;
    addPin(pointerImage(ev));
  });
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
    dom.viewport.classList.remove('tool-pen', 'tool-eraser', 'tool-pan', 'tool-rect', 'tool-ellipse', 'tool-pin');
    dom.viewport.classList.add('tool-' + tool);
    if (dom.taskLayer) dom.taskLayer.classList.toggle('task-clickable', tool === 'pan' && !!S.showTasks);
  }

  $$('.tool[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  function syncPenUI() {
    $$('.swatch').forEach(x =>
      x.classList.toggle('active', String(x.dataset.color).toLowerCase() === String(S.penColor).toLowerCase())
    );
    if (dom.playerColorCustom) {
      dom.playerColorCustom.value = /^#[0-9a-f]{6}$/i.test(S.playerColor) ? S.playerColor : '#ffb347';
    }
    if (dom.brushColorCustom) {
      dom.brushColorCustom.value = /^#[0-9a-f]{6}$/i.test(S.penColor) ? S.penColor : '#ffb347';
    }
    if (dom.penOpacity) dom.penOpacity.value = String(Math.round(S.penOpacity * 100));
    if (dom.penOpacityText) dom.penOpacityText.textContent = Math.round(S.penOpacity * 100) + '%';
    if (dom.myColorDot) {
      dom.myColorDot.style.background = S.playerColor;
      dom.myColorDot.style.boxShadow = `0 0 6px ${S.playerColor}`;
    }
    if (dom.playerColorPreview) dom.playerColorPreview.style.background = S.playerColor;
    if (dom.playerColorHex) dom.playerColorHex.textContent = S.playerColor;
  }

  function setPenColor(color) {
    if (!/^#[0-9a-f]{6}$/i.test(String(color))) return;
    S.penColor = String(color).toLowerCase();
    store.set('eft.penColor', S.penColor);
    syncPenUI();
  }

  function setPlayerColor(color) {
    if (!/^#[0-9a-f]{6}$/i.test(String(color))) return;
    S.playerColor = String(color).toLowerCase();
    store.set('eft.playerColor', S.playerColor);
    store.set('eft.myColor', S.playerColor);
    syncPenUI();
    positionMarkers();
    renderTaskPanel();
    renderTaskWindow();
    renderTaskMarkers();
    renderMemos();
    if (onlineEnabled()) scheduleOnlineSync(80);
  }

  function closePlayerColorPopover() {
    if (!dom.playerColorPopover) return;
    dom.playerColorPopover.classList.add('hidden');
    dom.myColorDot.classList.remove('open');
  }

  function positionPlayerColorPopover() {
    const dot = dom.myColorDot.getBoundingClientRect();
    const pop = dom.playerColorPopover.getBoundingClientRect();
    let left = dot.right - pop.width;
    left = Math.max(10, Math.min(window.innerWidth - pop.width - 10, left));
    let top = dot.bottom + 8;
    if (top + pop.height > window.innerHeight - 10) top = dot.top - pop.height - 8;
    top = Math.max(10, top);
    dom.playerColorPopover.style.left = left + 'px';
    dom.playerColorPopover.style.top = top + 'px';
  }

  dom.playerColorClose.onclick = () => closePlayerColorPopover();
  dom.myColorDot.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  dom.myColorDot.onclick = () => {
    closeOpacityPopover();
    const show = dom.playerColorPopover.classList.contains('hidden');
    dom.playerColorPopover.classList.toggle('hidden', !show);
    dom.myColorDot.classList.toggle('open', show);
    if (show) {
      positionPlayerColorPopover();
    }
  };
  document.addEventListener('pointerdown', (ev) => {
    if (dom.playerColorPopover.classList.contains('hidden')) return;
    if (dom.playerColorPopover.contains(ev.target) || dom.myColorDot.contains(ev.target)) return;
    closePlayerColorPopover();
  });
  window.addEventListener('resize', closePlayerColorPopover);

  $$('.swatch').forEach(b => {
    b.onclick = () => setPenColor(b.dataset.color);
  });
  dom.playerColorCustom.oninput = () => setPlayerColor(dom.playerColorCustom.value);
  dom.brushColorCustom.oninput = () => setPenColor(dom.brushColorCustom.value);
  dom.penOpacity.oninput = () => {
    S.penOpacity = clamp(Number(dom.penOpacity.value) / 100, 0.1, 1);
    store.set('eft.penOpacity', S.penOpacity);
    syncPenUI();
  };
  function closeOpacityPopover() {
    if (!dom.opacityPopover) return;
    dom.opacityPopover.classList.add('hidden');
    dom.opacityBtn.classList.remove('active');
  }
  function positionOpacityPopover() {
    const btn = dom.opacityBtn.getBoundingClientRect();
    const pop = dom.opacityPopover.getBoundingClientRect();
    const left = Math.min(window.innerWidth - pop.width - 10, btn.right + 8);
    const top = Math.max(10, Math.min(window.innerHeight - pop.height - 10, btn.top - 4));
    dom.opacityPopover.style.left = Math.max(10, left) + 'px';
    dom.opacityPopover.style.top = top + 'px';
  }
  dom.opacityBtn.onclick = (ev) => {
    ev.stopPropagation();
    const show = dom.opacityPopover.classList.contains('hidden');
    dom.opacityPopover.classList.toggle('hidden', !show);
    dom.opacityBtn.classList.toggle('active', show);
    if (show) {
      positionOpacityPopover();
      dom.penOpacity.focus({ preventScroll: true });
    }
  };
  document.addEventListener('pointerdown', (ev) => {
    if (dom.opacityPopover.classList.contains('hidden')) return;
    if (dom.opacityPopover.contains(ev.target) || dom.opacityBtn.contains(ev.target)) return;
    closeOpacityPopover();
  });
  window.addEventListener('resize', closeOpacityPopover);
  syncPenUI();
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
      S.drawings = S.drawings.filter(st =>
        !(st.author && st.author === S.author && (st.floor || S.map.floors[0].name) === S.floor)
      );
      drawCanvas();
      if (onlineEnabled()) {
        enqueueOnlineOp({ type: 'clear', mapId: S.map.id, floor: S.floor });
      }
      toast('已清空本层你的笔迹。');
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
    if (!S.showExtracts) {
      S.assoc = null;
      clearAssocBanner();
      dom.linkLayer.innerHTML = '';
    }
    renderExtracts(); positionMarkers();
  };
  $('#labelsBtn').onclick = () => {
    S.showLabels = !S.showLabels; store.set('eft.showLabels', S.showLabels); syncToggles(); renderLabels();
  };
  function setShowTasks(value) {
    S.showTasks = !!value;
    store.set('eft.showTasks', S.showTasks);
    syncToggles();
    renderTaskPanel();
    renderTaskMarkers();
  }
  $('#tasksBtn').onclick = () => setShowTasks(!S.showTasks);
  dom.taskMarkerBtn.onclick = () => setShowTasks(!S.showTasks);
  dom.taskPlayers.addEventListener('click', (ev) => {
    const eye = ev.target.closest('[data-eye-player]');
    if (eye) {
      ev.stopPropagation();
      const pid = eye.dataset.eyePlayer;
      if (S.taskMarkerPlayers.includes(pid)) {
        S.taskMarkerPlayers = S.taskMarkerPlayers.filter(x => x !== pid);
      } else {
        S.taskMarkerPlayers.push(pid);
      }
      store.set('eft.taskMarkerPlayers', S.taskMarkerPlayers);
      renderTaskPanel();
      renderTaskMarkers();
      return;
    }
    const row = ev.target.closest('[data-player-id]');
    if (row) openTaskWindow(row.dataset.playerId);
  });
  dom.taskQuick.addEventListener('click', (ev) => {
    const item = ev.target.closest('[data-task-id]');
    if (!item) return;
    openTaskWindow(S.playerId);
    const card = dom.taskWindowList.querySelector(`[data-task-id="${CSS.escape(item.dataset.taskId)}"]`);
    card?.scrollIntoView({ block: 'nearest' });
  });
  dom.taskPinBtn.onclick = () => {
    S.taskWindowPinned = !S.taskWindowPinned;
    renderTaskWindow();
  };
  dom.taskWindowClose.onclick = () => closeTaskWindow();
  document.addEventListener('pointerdown', (ev) => {
    if (!dom.taskHint.classList.contains('hidden') &&
        !dom.taskHint.contains(ev.target)) hideTaskHint();
    if (dom.taskWindow.classList.contains('hidden') || S.taskWindowPinned) return;
    if (dom.taskWindow.contains(ev.target)) return;
    closeTaskWindow();
  });
  dom.taskLayer.addEventListener('click', (ev) => {
    if (S.tool !== 'pan' || !S.showTasks) return;
    const shape = ev.target.closest?.('.task-shape');
    if (!shape) return;
    ev.stopPropagation();
    const taskId = shape.dataset.taskId;
    const playerId = shape.dataset.playerId;
    if (dom.taskHint.dataset.open === taskId + '|' + playerId) {
      hideTaskHint();
      dom.taskHint.dataset.open = '';
      return;
    }
    dom.taskHint.dataset.open = taskId + '|' + playerId;
    showTaskHint(taskId, playerId, ev);
  });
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

  function isLocalHost() {
    const host = (location.hostname || '').toLowerCase();
    return host === '' || host === 'localhost' || host === '127.0.0.1' ||
      host === '::1' || host === '0.0.0.0';
  }

  async function checkFolder(path) {
    if (!path) return null;
    try {
      return await api('/api/check-path?path=' + encodeURIComponent(path));
    } catch {
      return null;
    }
  }

  async function pickFolder(initial, title) {
    if (!isLocalHost()) {
      toast('远程访问不能浏览主机文件夹，请手动输入路径。', 'warn', 5000);
      return null;
    }
    try {
      const bridge = window.chrome?.webview?.hostObjects?.folderPicker;
      if (bridge && typeof bridge.PickFolder === 'function') {
        const selected = await bridge.PickFolder(initial || '');
        return selected || null;
      }
    } catch (e) {
      // 继续使用浏览器版服务端选择器
    }
    try {
      const d = await api('/api/pick-folder', {
        method: 'POST',
        body: JSON.stringify({ initial: initial || '', title: title || '选择文件夹' })
      });
      return d.cancelled ? null : (d.path || null);
    } catch (e) {
      toast('打开文件夹选择器失败：' + e.message, 'err', 6000);
      return null;
    }
  }

  async function updateFolderInfo(input, info, kind) {
    const path = (input.value || '').trim();
    if (!path) {
      info.textContent = kind === 'shots' ? '选择包含 EFT 截图的文件夹' : '选择 EFT 日志文件夹';
      info.className = 'setting-info';
      return;
    }
    info.textContent = '正在检查目录…';
    info.className = 'setting-info';
    const d = await checkFolder(path);
    if (!d || !d.exists) {
      info.textContent = '目录不存在或不是文件夹';
      info.className = 'setting-info err';
      return;
    }
    if (kind === 'shots') {
      info.textContent = `目录存在 · ${d.screenshots} 张截图`;
      info.className = 'setting-info ok';
    } else {
      info.textContent = `目录存在 · ${d.logFolders} 个战局日志`;
      info.className = 'setting-info ' + (d.logFolders ? 'ok' : 'err');
    }
  }

  function setSetupStep(step) {
    S.setupStep = step;
    const first = step === 1;
    dom.setupStep1.classList.toggle('hidden', !first);
    dom.setupStep2.classList.toggle('hidden', first);
    dom.setupStepLabel.textContent = `${step} / 2`;
    dom.setupProgressBar.style.width = (step === 1 ? 50 : 100) + '%';
    dom.setupBack.classList.toggle('hidden', first);
    dom.setupNext.classList.toggle('hidden', !first);
    dom.setupFinish.classList.toggle('hidden', first);
    if (first) updateFolderInfo(dom.setupShots, dom.setupShotsInfo, 'shots');
    else updateFolderInfo(dom.setupLogs, dom.setupLogsInfo, 'logs');
  }

  async function openSetup() {
    try {
      const d = await api('/api/setup');
      S.setupData = d;
      dom.setupShots.value = d.current?.screenshots || d.defaults?.screenshots || '';
      dom.setupLogs.value = d.current?.logs || d.defaults?.logs || '';
      setSetupStep(1);
      dom.setup.classList.remove('hidden');
    } catch (e) {
      toast('读取首次设置失败：' + e.message, 'err', 5000);
    }
  }

  async function finishSetup() {
    const shots = dom.setupShots.value.trim();
    const logs = dom.setupLogs.value.trim();
    if (!shots || !logs) {
      toast('截图目录和日志目录都不能为空。', 'warn');
      return;
    }
    dom.setupFinish.disabled = true;
    dom.setupFinish.textContent = '正在保存…';
    try {
      const d = await api('/api/setup', {
        method: 'POST',
        body: JSON.stringify({ screenshots_dir: shots, logs_dir: logs })
      });
      S.boot.setupCompleted = true;
      S.autoDeleteScreenshots = !!d.autoDeleteScreenshots;
      S.boot.paths = { screenshots: d.paths.screenshots, logs: d.paths.logs };
      dom.pathNote.textContent = `截图 ${d.paths.screenshots}\n日志 ${d.paths.logs} (只读)`;
      S.lastSeq = d.watcher?.seq ?? S.lastSeq;
      try {
        const st = await api('/api/state');
        S.boot.history = st.history || [];
        S.lastSeq = st.seq;
        renderHistory(S.boot.history);
        updateLogStatus(st.log, st.watcher);
      } catch {}
      dom.setup.classList.add('hidden');
      toast('首次设置完成，开始使用。');
      setTimeout(pollState, 700);
    } catch (e) {
      toast('保存失败：' + e.message, 'err', 7000);
    } finally {
      dom.setupFinish.disabled = false;
      dom.setupFinish.textContent = '保存并开始';
    }
  }

  dom.setupNext.onclick = async () => {
    if (!dom.setupShots.value.trim()) {
      toast('请先选择截图目录。', 'warn');
      return;
    }
    setSetupStep(2);
  };
  dom.setupBack.onclick = () => setSetupStep(1);
  dom.setupFinish.onclick = finishSetup;
  dom.setupLater.onclick = () => {
    dom.setup.classList.add('hidden');
    toast('已跳过首次设置，可随时在右上角齿轮中设置路径。', 'warn', 6000);
  };
  dom.setupDiscoverBtn.onclick = async () => {
    try {
      const d = await api('/api/discover-paths');
      if (d.best?.logs) dom.setupLogs.value = d.best.logs;
      if (d.best?.screenshots && !dom.setupShots.value.trim()) dom.setupShots.value = d.best.screenshots;
      updateFolderInfo(dom.setupLogs, dom.setupLogsInfo, 'logs');
      toast(d.best?.logs ? '已填入检测到的日志路径。' : '未找到日志路径，请手动选择。',
        d.best?.logs ? '' : 'warn');
    } catch (e) {
      toast('自动检测失败：' + e.message, 'err', 5000);
    }
  };
  dom.browseSetupShots.onclick = async () => {
    const path = await pickFolder(dom.setupShots.value.trim(), '选择 EFT 截图目录');
    if (path) {
      dom.setupShots.value = path;
      updateFolderInfo(dom.setupShots, dom.setupShotsInfo, 'shots');
    }
  };
  dom.browseSetupLogs.onclick = async () => {
    const path = await pickFolder(dom.setupLogs.value.trim(), '选择 EFT 日志目录');
    if (path) {
      dom.setupLogs.value = path;
      updateFolderInfo(dom.setupLogs, dom.setupLogsInfo, 'logs');
    }
  };
  dom.browseSettingsShots.onclick = async () => {
    const path = await pickFolder(dom.settingsShots.value.trim(), '选择 EFT 截图目录');
    if (path) {
      dom.settingsShots.value = path;
      updateFolderInfo(dom.settingsShots, dom.settingsShotsInfo, 'shots');
    }
  };
  dom.browseSettingsLogs.onclick = async () => {
    const path = await pickFolder(dom.settingsLogs.value.trim(), '选择 EFT 日志目录');
    if (path) {
      dom.settingsLogs.value = path;
      updateFolderInfo(dom.settingsLogs, dom.settingsLogsInfo, 'logs');
    }
  };
  if (!isLocalHost()) {
    [dom.browseSetupShots, dom.browseSetupLogs, dom.browseSettingsShots, dom.browseSettingsLogs]
      .forEach(b => b.classList.add('hidden'));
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
    S.nickname = dom.nickname.value.trim() || '玩家';
    store.set('eft.nickname', S.nickname);
    renderTaskPanel();
    if (S.taskWindowPlayerId === S.playerId) renderTaskWindow();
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
    if (ev.key === '4') setTool('rect');
    if (ev.key === '5') setTool('ellipse');
    if (ev.key === '6') setTool('pin');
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
    if (onlineEnabled()) onlineLeave();
    if (S.showTeam) {
      fetch(`/api/positions?player_id=${encodeURIComponent(S.playerId)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
  });

  // ----------------------------------------------------- right panel layout
  const PANEL_ORDER_KEY = 'eft.panelOrder';
  const PANEL_HEIGHT_KEY = 'eft.panelHeights';
  let panelDragId = null;

  function rightPanels() {
    return $$('.rightbar > .panel[data-panel]');
  }

  function panelMinHeight(panel) {
    const head = panel.querySelector(':scope > .panel-head');
    return Math.max(70, (head?.offsetHeight || 30) + 36);
  }

  function applyPanelOrder() {
    const saved = store.get(PANEL_ORDER_KEY, null);
    if (!Array.isArray(saved) || !saved.length) return;
    const byId = new Map(rightPanels().map(p => [p.dataset.panel, p]));
    for (const id of saved) {
      const p = byId.get(id);
      if (p) dom.rightbar.appendChild(p);
    }
  }

  function savePanelOrder() {
    store.set(PANEL_ORDER_KEY, rightPanels().map(p => p.dataset.panel));
  }

  function savePanelHeights() {
    const heights = {};
    for (const p of rightPanels()) {
      if (p.style.height) heights[p.dataset.panel] = Math.round(parseFloat(p.style.height));
    }
    store.set(PANEL_HEIGHT_KEY, heights);
  }

  function applyPanelHeights() {
    const heights = store.get(PANEL_HEIGHT_KEY, null);
    if (!heights || typeof heights !== 'object') return;
    for (const p of rightPanels()) {
      const h = Number(heights[p.dataset.panel]);
      if (!Number.isFinite(h) || h <= 0) continue;
      const max = Math.max(panelMinHeight(p), dom.rightbar.clientHeight - 24);
      p.style.height = clamp(h, panelMinHeight(p), max) + 'px';
      p.style.maxHeight = p.style.height;
    }
  }

  function startPanelResize(ev, panel, handle) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const startY = ev.clientY;
    const startH = panel.getBoundingClientRect().height;
    const minH = panelMinHeight(panel);
    const maxH = Math.max(minH, dom.rightbar.clientHeight - 24);
    dom.rightbar.classList.add('panel-resizing');
    handle.setPointerCapture?.(ev.pointerId);
    const onMove = (e) => {
      // Only the bottom edge resizes the panel; moving down grows it.
      const h = clamp(startH + (e.clientY - startY), minH, maxH);
      panel.style.height = h + 'px';
      panel.style.maxHeight = h + 'px';
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      dom.rightbar.classList.remove('panel-resizing');
      savePanelHeights();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  }

  function initRightPanels() {
    if (!dom.rightbar) return;
    applyPanelOrder();
    for (const panel of rightPanels()) {
      panel.classList.add('panel-resizable');
      if (!panel.querySelector(':scope > .panel-head')) continue;
      const bottom = document.createElement('div');
      bottom.className = 'panel-resize-handle bottom';
      bottom.title = '拖动底部边缘调整栏位高度';
      panel.appendChild(bottom);
      bottom.addEventListener('pointerdown', e => startPanelResize(e, panel, bottom));

      const head = panel.querySelector(':scope > .panel-head');
      head.draggable = true;
      head.title = head.title || '拖动调整栏位顺序';
      head.addEventListener('dragstart', (e) => {
        panelDragId = panel.dataset.panel;
        panel.classList.add('dragging');
        try {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', panelDragId);
        } catch {}
      });
      head.addEventListener('dragend', () => {
        panel.classList.remove('dragging');
        panelDragId = null;
        savePanelOrder();
      });
    }

    dom.rightbar.addEventListener('dragover', (e) => {
      if (!panelDragId) return;
      e.preventDefault();
      const drag = rightPanels().find(p => p.dataset.panel === panelDragId);
      const target = e.target.closest?.('.rightbar > .panel[data-panel]');
      if (!drag || !target || target === drag) return;
      const rect = target.getBoundingClientRect();
      if (e.clientY < rect.top + rect.height / 2) target.before(drag);
      else target.after(drag);
    });
    dom.rightbar.addEventListener('drop', (e) => {
      if (!panelDragId) return;
      e.preventDefault();
      savePanelOrder();
    });
    applyPanelHeights();
  }

  async function loadTaskCatalog() {
    try {
      const d = await api('/api/tasks');
      S.taskMeta = d.meta || null;
      S.tasks = d.tasks && typeof d.tasks === 'object' ? d.tasks : {};
      applyActiveTasks(d.activeTaskIds || []);
      renderTaskPanel();
      renderTaskMarkers();
    } catch (e) {
      console.warn('task catalogue failed', e);
      toast('任务数据加载失败：' + e.message, 'warn', 5000);
    }
  }

  // --------------------------------------------------------------- boot
  async function boot() {
    setTool('pan');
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
    S.switches = S.boot.switches || {};
    S.labels = S.boot.labels || {};
    initRightPanels();
    await loadTaskCatalog();
    loadMemos();
    renderMemos();    S.lastSeq = S.boot.watcher?.seq || 0;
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
    if (!S.boot.setupCompleted) {
      // A fresh install should always start in local mode, even if an old
      // browser profile in the same WebView2 user data folder saved "online".
      S.mapMode = 'local';
      store.set('eft.mapMode', S.mapMode);
      setTimeout(openSetup, 250);
    }
    updateOnlineModeUI();
    if (onlineEnabled()) {
      beginOnline(true);
    }

    setInterval(pollState, 1200);
    setInterval(pollPositions, 3000);
    setInterval(() => { if (S.showTeam) publishPosition(); }, 12000);
    pollPositions();
  }

  // expose for debugging / future website integration
  window.EFTMap = { state: S, applyShot, selectMap, selectFloor, focusWorld, detectFloorLocal, api, leaveOnline: () => onlineLeave() };
  boot();
})();
