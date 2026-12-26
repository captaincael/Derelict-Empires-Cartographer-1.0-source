// Derelict Empires Cartographer — application controller.
(function () {
  const DE = window.DE;
  const $ = (q, el) => (el || document).querySelector(q);
  const $$ = (q, el) => Array.from((el || document).querySelectorAll(q));
  const esc = DE.esc;

  const G = DE.Galaxy(), V = DE.SystemView(), H = DE.History(40);
  const S = {
    p: null, path: null, dirty: false, autosaveDirty: false,
    view: "galaxy", sysId: null,
    tool: "select", faction: "concord", sectorPaint: null, brush: 1.5,
    selected: new Set(), selSector: null, selBody: null, selTheme: null,
    editKf: null, ownVer: 0, ownCache: { key: null, map: null },
    play: null, rec: null, secPerKf: 1.6, smooth: true, overlay: true,
    addMode: "auto", activeLayer: null, anchor: "c", laneStart: null, mouse: { sx: 0, sy: 0, wx: 0, wy: 0, inside: false }, drag: null, space: false,
    needs: true, closed: {},
  };
  window.DEAPP = S; // debugging aid
  S._G = G;

  const cv = $("#cv"), ctx = cv.getContext("2d");
  let W = 800, Hh = 600, DPR = 1;

  // ======================= helpers =======================
  // In-app confirm/alert. Native confirm()/alert() in Electron on Windows leave text inputs
  // unable to receive typed characters until the window loses focus, so we never use them.
  function ask(msg, o) {
    o = o || {};
    return new Promise((resolve) => {
      S.asking = true;
      const el = document.createElement("div"); el.className = "ask";
      el.innerHTML = `<div class="dlg ask-dlg"><div class="content" style="white-space:pre-wrap">${esc(msg)}</div><div class="foot">${o.alert ? "" : `<button data-r="0">${esc(o.cancel || "Cancel")}</button>`}<button class="${o.danger ? "danger-solid" : "primary"}" data-r="1">${esc(o.ok || "OK")}</button></div></div>`;
      document.body.appendChild(el);
      const prevFocus = document.activeElement;
      const done = (v) => { document.removeEventListener("keydown", onKey, true); el.remove(); S.asking = false; if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus(); resolve(v); };
      const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(!!o.alert); } else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(true); } else e.stopPropagation(); };
      document.addEventListener("keydown", onKey, true);
      el.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (b) done(b.dataset.r === "1"); else if (e.target === el) done(!!o.alert); });
      setTimeout(() => { const b = el.querySelector('[data-r="1"]'); if (b) b.focus(); }, 0);
    });
  }
  function toast(msg, ms) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms || 2200); }
  function commit() { H.push(S.p); markDirty(); }
  function markDirty() { S.dirty = true; S.autosaveDirty = true; updateTitle(); if (window.native && window.native.setDirty) window.native.setDirty(true); }
  function redraw() { S.needs = true; }
  function updateTitle() { DE.io.setTitle((S.dirty ? "• " : "") + (S.p ? S.p.name : "") + " — Derelict Empires Cartographer"); }
  function changed(what) { G.invalidate(what); if (what === "all" || what === "owners" || (Array.isArray(what) && what.includes("owners"))) bumpOwners(); redraw(); }
  function bumpOwners() { S.ownVer++; for (const k in G.caches) if (k.startsWith("terr_")) delete G.caches[k]; S.ownCache.key = null; }
  const sys = () => (S.sysId ? DE.systemById(S.p, S.sysId) : null);
  // The selected moon: its index in the selected planet's moons, or -1 (S.selMoon only counts while its planet is selected).
  function selMoonIdx() {
    const m = S.selMoon, s = sys(); if (!m || !s || m.body !== S.selBody) return -1;
    const bd = s.bodies.find((x) => x.id === m.body); return bd && bd.moons && m.mi < bd.moons.length ? m.mi : -1;
  }
  const kfs = () => DE.sortedKeyframes(S.p);
  const editIdx = () => (S.editKf ? kfs().findIndex((k) => k.id === S.editKf) : -1);
  function ownersNow() {
    const idx = editIdx(), key = idx + ":" + S.ownVer;
    if (S.ownCache.key !== key) { S.ownCache = { key, map: DE.ownersAtIndex(S.p, idx) }; }
    return S.ownCache.map;
  }
  function ownerOf(id) { return ownersNow().get(id) || ""; }
  function setOwner(s, fid) {
    if (S.editKf) { const kf = S.p.timeline.keyframes.find((k) => k.id === S.editKf); kf.changes = kf.changes || {}; kf.changes[s.id] = fid; }
    else s.owner = fid;
  }
  function factionCounts(owners) { const m = new Map(); for (const v of owners.values()) if (v) m.set(v, (m.get(v) || 0) + 1); return m; }

  // ======================= project load =======================
  function setProject(p, path) {
    S.p = p; S.path = path || null; S.selected.clear(); S.selSector = null; S.selBody = null; S.editKf = null;
    S.view = "galaxy"; S.sysId = null; S.laneStart = null;
    if (!S.p.factions.find((f) => f.id === S.faction)) S.faction = S.p.factions[0] ? S.p.factions[0].id : "";
    S.sectorPaint = S.p.sectors[0] ? S.p.sectors[0].id : null;
    DE.migrate(p); loadLayerImages(p);
    if (!DE.layerById(p, S.activeLayer)) S.activeLayer = DE.roleLayer(p, "core").id;
    DE.cleanupSectors(S.p);
    changed("all"); G.frame(S.p, W, Hh); renderAll();
    S.dirty = false; updateTitle();
  }
  function loadLayerImages(p, prev) {
    for (const L of p.layers) if (L.kind === "image" && L.src && !L._img) {
      const old = prev && prev.layers ? prev.layers.find((x) => x.id === L.id && x.src === L.src && x._img) : null;
      if (old) L._img = old._img; else DE.io.loadImage(L.src).then((im) => { L._img = im; redraw(); }).catch(() => {});
    }
  }
  // ---- layer helpers
  const layerOfSys = (s) => DE.layerById(S.p, s.layer);
  const layerVisible = (L) => !L || L.visible !== false;
  const editableSys = (s) => { const L = layerOfSys(s); return layerVisible(L) && !(L && L.locked); };
  const visibleSys = (s) => layerVisible(layerOfSys(s));
  function activeLayer() { return DE.layerById(S.p, S.activeLayer); }
  // content layer that receives new systems / sectors
  function targetContentLayer() {
    const A = activeLayer();
    if (A && A.kind === "content" && !A.locked && A.visible !== false) return A;
    const L = S.p.layers.slice().reverse().find((x) => x.kind === "content" && !x.locked && x.visible !== false);
    return L || DE.roleLayer(S.p, "core");
  }
  function sectorEditable(sid) { const sec = DE.sectorById(S.p, sid); if (!sec) return true; const L = DE.layerById(S.p, sec.layer); return layerVisible(L) && !(L && L.locked); }
  function genOpts() { return Object.assign({}, DE.DEFAULT_GEN, S.p && S.p.genOptions ? S.p.genOptions : {}); }

  // ======================= canvas =======================
  function resize() {
    const r = cv.getBoundingClientRect(); DPR = window.devicePixelRatio || 1; W = r.width; Hh = r.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(Hh * DPR); redraw();
  }
  new ResizeObserver(resize).observe($("#stage"));

  function playbackState(now) {
    const P = S.play, K = kfs(); const n = K.length;
    let pos = (now - P.t0) / 1000 / S.secPerKf; if (P.startPos) pos += P.startPos;
    const end = n; let done = false;
    if (pos >= end) { pos = end; if ((now - P.t0) / 1000 / S.secPerKf + (P.startPos || 0) > end + 1.2) done = true; }
    const i = Math.floor(pos), frac = pos - i;
    const dateOf = (j) => (j <= 0 ? (S.p.timeline.startDate != null ? S.p.timeline.startDate : (K[0] ? K[0].date - 1 : 0)) : K[j - 1].date);
    const ci = Math.min(i, n), ni = Math.min(i + 1, n);
    const keyA = "pb" + ci + ":" + S.ownVer, keyB = "pb" + ni + ":" + S.ownVer;
    P.maps = P.maps || {};
    if (!P.maps[ci]) P.maps[ci] = DE.ownersAtIndex(S.p, ci - 1);
    if (!P.maps[ni]) P.maps[ni] = DE.ownersAtIndex(S.p, ni - 1);
    const bt = S.smooth && ni !== ci ? DE.clamp((frac - 0.55) / 0.45, 0, 1) : 0;
    const date = dateOf(ci) + (dateOf(ni) - dateOf(ci)) * (ni !== ci ? frac : 0);
    const shown = bt > 0.5 ? P.maps[ni] : P.maps[ci];
    const counts = factionCounts(shown);
    const board = S.p.factions.filter((f) => counts.get(f.id)).map((f) => ({ name: f.name, color: f.color, count: counts.get(f.id) })).sort((a, b) => b.count - a.count).slice(0, 8);
    const label = ci > 0 ? K[ci - 1].label : (S.p.timeline.startLabel || "");
    return { done, pos, owners: P.maps[ci], key: keyA, blend: bt > 0 ? { owners2: P.maps[ni], key2: keyB, t: bt } : null,
      overlay: { date: DE.formatDate(S.p, date), caption: label, captionAlpha: pos >= end ? 1 : DE.clamp(frac * 4, 0, 1), board: S.overlay ? board : null, title: S.p.name, watermark: S.rec && S.rec.watermark ? S.rec.watermark : "" } };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const animSys = S.view === "system" && V.animate;
    if (!S.needs && !S.play && !animSys) return;
    S.needs = false;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (S.view === "system" && sys()) {
      V.t = now / 1000;
      const mi = selMoonIdx();
      V.render(ctx, W, Hh, S.p, sys(), { selected: mi >= 0 ? null : S.selBody, selectedMoon: mi >= 0 ? { body: S.selBody, mi } : null, owner: ownerOf(S.sysId) });
      return;
    }
    let opts;
    if (S.play) {
      const st = playbackState(now);
      opts = { owners: st.owners, ownersKey: st.key, blend: st.blend, overlay: S.overlay || S.rec ? st.overlay : null, coreRim: false };
      if (S.rec) recordFrame(st);
      updateTimelineHead(st.pos);
      $("#tlDate").textContent = st.overlay.date;
      if (st.done) stopPlay();
    } else {
      const idx = editIdx();
      opts = { owners: ownersNow(), ownersKey: idx + ":" + S.ownVer, selected: S.selected, hoverId: S.hover, laneStart: S.laneStart, mouseWorld: [S.mouse.wx, S.mouse.wy], highlight: EX.open ? EX.matched : null };
      if (S.drag && S.drag.type === "layer") opts.layerDrag = { id: S.drag.L.id, dx: S.drag.dx, dy: S.drag.dy };
      if (S.tool === "bounds") opts.bounds = { handles: true, preview: S.drag && S.drag.type === "bounds" ? S.drag.pv : null, lost: S.drag && S.drag.lost };
      if ((S.tool === "owner" || S.tool === "sector") && S.mouse.inside) opts.brush = { x: S.mouse.wx, y: S.mouse.wy, r: S.brush * S.p.cell };
    }
    G.render(ctx, W, Hh, S.p, opts);
  }
  requestAnimationFrame(frame);

  // ======================= tools =======================
  const TOOLS = [
    { id: "select", icon: "➤", key: "V", tip: "Select / move systems (double-click opens the solar system)" },
    { id: "add", icon: "✦", key: "A", tip: "Add star system" },
    { id: "lane", icon: "⟋", key: "L", tip: "Hyperlane: click two systems to connect / disconnect; click a lane to delete it" },
    { id: "owner", icon: "⬢", key: "B", tip: "Ownership brush (Alt = unclaim)" },
    { id: "fill", icon: "◩", key: "G", tip: "Fill: click a system to give its whole sector to the faction (Shift = flood along lanes)" },
    { id: "sector", icon: "▦", key: "P", tip: "Sector painter (Alt = erase to void)" },
    { id: "erase", icon: "✕", key: "X", tip: "Delete systems" },
    { id: "move", icon: "✥", key: "M", tip: "Move layer: drag to pan the active layer (content layers snap to whole chunks; arrow keys nudge)" },
    { id: "bounds", icon: "⬚", key: "C", tip: "Map bounds: drag the border handles to resize or crop the map" },
  ];
  function renderTools() {
    const el = $("#tools");
    el.innerHTML = TOOLS.map((t) => `<button data-tool="${t.id}" title="${esc(t.tip)} (${t.key})" class="${S.tool === t.id ? "on" : ""}">${t.icon}<span class="k">${t.key}</span></button>`).join("") +
      `<hr><button data-act="frame" title="Frame galaxy (F)">⛶</button>`;
  }
  $("#tools").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.tool) setTool(b.dataset.tool); if (b.dataset.act) act(b.dataset.act); });
  function setTool(t) { S.tool = t; S.laneStart = null; renderTools(); renderInspector(); redraw(); }

  // ======================= mouse =======================
  function evPos(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function updateMouse(e) {
    const [sx, sy] = evPos(e); S.mouse.sx = sx; S.mouse.sy = sy;
    const [wx, wy] = G.screenToWorld(sx, sy, W, Hh); S.mouse.wx = wx; S.mouse.wy = wy;
  }
  function paintOwner(alt) {
    const r = S.brush * S.p.cell, fid = alt ? "" : S.faction;
    let n = 0;
    for (const s of S.p.systems) if (editableSys(s) && (s.x - S.mouse.wx) ** 2 + (s.y - S.mouse.wy) ** 2 <= r * r && ownerOf(s.id) !== fid) { setOwner(s, fid); n++; }
    if (n) { bumpOwners(); redraw(); }
  }
  function paintSector(alt) {
    const p = S.p, r = S.brush, cx = S.mouse.wx / p.cell, cy = S.mouse.wy / p.cell, val = alt ? -1 : S.sectorPaint;
    if (val == null) return;
    let n = 0;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= p.gw || y >= p.gh) continue;
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > r * r) continue;
      const i = y * p.gw + x; if (p.cells[i] >= 0 && !sectorEditable(p.cells[i])) continue;
      if (p.cells[i] !== val) { p.cells[i] = val; if (p.density && val >= 0 && p.density[i] < 0.2) p.density[i] = 0.3; n++; }
    }
    if (n) { G.invalidate(["sector", "sborder", "glow"]); bumpOwners(); redraw(); S.sectorDirty = true; }
  }

  cv.addEventListener("contextmenu", (e) => e.preventDefault());
  cv.addEventListener("mousedown", (e) => {
    updateMouse(e); if (S.play) return;
    const pan = e.button === 1 || e.button === 2 || S.space;
    if (S.view === "system") { systemMouseDown(e, pan); return; }
    if (pan) { if (e.button === 2 && S.tool === "lane" && S.laneStart) { S.laneStart = null; redraw(); return; } S.drag = { type: "pan", sx: S.mouse.sx, sy: S.mouse.sy, cx: G.cam.x, cy: G.cam.y }; return; }
    const hitR = 12 / G.cam.z, hit = G.hitSystem(S.p, S.mouse.wx, S.mouse.wy, hitR, editableSys);
    switch (S.tool) {
      case "move": {
        const L = activeLayer();
        if (!L || (L.kind !== "content" && L.kind !== "image")) { toast("Select a content or image layer in the Layers panel to move it"); break; }
        if (L.locked) { toast("Layer is locked"); break; }
        if (L.visible === false) { toast("Layer is hidden"); break; }
        S.drag = { type: "layer", L, start: [S.mouse.wx, S.mouse.wy], dx: 0, dy: 0 }; break;
      }
      case "bounds": {
        const h = boundsHandleAt(); if (!h) { S.drag = { type: "pan", sx: S.mouse.sx, sy: S.mouse.sy, cx: G.cam.x, cy: G.cam.y }; break; }
        S.drag = { type: "bounds", h, start: [S.mouse.wx, S.mouse.wy], pv: { x0: 0, y0: 0, x1: S.p.gw, y1: S.p.gh } }; break;
      }
      case "select":
        if (hit) {
          if (e.shiftKey) { S.selected.has(hit.id) ? S.selected.delete(hit.id) : S.selected.add(hit.id); }
          else if (!S.selected.has(hit.id)) { S.selected.clear(); S.selected.add(hit.id); }
          S.selSector = null;
          S.drag = { type: "move", start: [S.mouse.wx, S.mouse.wy], moved: false, orig: [...S.selected].map((id) => { const s = DE.systemById(S.p, id); return [s, s.x, s.y]; }) };
        } else {
          if (!e.shiftKey) S.selected.clear();
          const sid = DE.sectorIdAt(S.p, S.mouse.wx, S.mouse.wy); S.selSector = sid >= 0 ? sid : null;
          S.drag = { type: "pan", sx: S.mouse.sx, sy: S.mouse.sy, cx: G.cam.x, cy: G.cam.y, click: true };
        }
        renderInspector(); redraw(); break;
      case "add": {
        if (hit) { S.selected = new Set([hit.id]); renderInspector(); break; }
        if (S.mouse.wx < 0 || S.mouse.wy < 0 || S.mouse.wx >= DE.worldW(S.p) || S.mouse.wy >= DE.worldH(S.p)) { toast("Outside the map bounds. Use the Bounds tool (C) to enlarge the map."); break; }
        commit();
        const secAt = DE.sectorById(S.p, DE.sectorIdAt(S.p, S.mouse.wx, S.mouse.wy));
        const empty = S.addMode === "empty" || (S.addMode === "auto" && (!secAt || secAt.kind === "core"));
        const s = empty ? DE.emptySystem(S.p, S.mouse.wx, S.mouse.wy) : DE.newSystem(S.p, S.mouse.wx, S.mouse.wy);
        s.layer = targetContentLayer().id;
        S.p.systems.push(s); S.selected = new Set([s.id]); changed("owners"); renderInspector();
        if (empty) toast("Empty Core system placed. Press Enter to build it.");
        break;
      }
      case "lane": {
        if (!hit) {
          const li = G.hitLane(S.p, S.mouse.wx, S.mouse.wy, 6 / G.cam.z);
          if (li >= 0) { commit(); S.p.lanes.splice(li, 1); redraw(); toast("Lane removed"); }
          else S.laneStart = null;
          break;
        }
        if (!S.laneStart) { S.laneStart = hit.id; redraw(); break; }
        if (S.laneStart === hit.id) { S.laneStart = null; redraw(); break; }
        commit();
        const a = S.laneStart, b = hit.id, i = S.p.lanes.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
        if (i >= 0) { S.p.lanes.splice(i, 1); toast("Lane removed"); } else S.p.lanes.push([a, b]);
        S.laneStart = e.shiftKey ? b : null; redraw(); break;
      }
      case "owner": commit(); S.drag = { type: "owner", alt: e.altKey }; paintOwner(e.altKey); break;
      case "fill": {
        if (!hit) break; commit();
        const fid = e.altKey ? "" : S.faction;
        if (e.shiftKey) {
          const from = ownerOf(hit.id), adj = laneAdj(), q = [hit.id], seen = new Set(q);
          while (q.length) { const id = q.pop(); setOwner(DE.systemById(S.p, id), fid); for (const n of adj.get(id) || []) if (!seen.has(n) && ownerOf(n) === from) { seen.add(n); q.push(n); } }
        } else {
          const sid = DE.sectorIdAt(S.p, hit.x, hit.y);
          for (const s of S.p.systems) if (DE.sectorIdAt(S.p, s.x, s.y) === sid) setOwner(s, fid);
        }
        bumpOwners(); redraw(); renderInspector(); break;
      }
      case "sector":
        if (e.ctrlKey) { const sid = DE.sectorIdAt(S.p, S.mouse.wx, S.mouse.wy); if (sid >= 0) { S.sectorPaint = sid; renderInspector(); } break; }
        if (S.sectorPaint != null && !e.altKey && !sectorEditable(S.sectorPaint)) { toast("That sector's layer is locked or hidden"); break; }
        commit(); S.drag = { type: "sector", alt: e.altKey }; paintSector(e.altKey); break;
      case "erase":
        if (hit) { commit(); deleteSystems([hit.id]); }
        break;
    }
  });
  window.addEventListener("mousemove", (e) => {
    if (!S.p) return;
    updateMouse(e);
    const r = cv.getBoundingClientRect(); S.mouse.inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (S.view === "system") { systemMouseMove(e); return; }
    const d = S.drag;
    if (d) {
      if (d.type === "pan") { G.cam.x = d.cx - (S.mouse.sx - d.sx) / G.cam.z; G.cam.y = d.cy - (S.mouse.sy - d.sy) / G.cam.z; if (Math.abs(S.mouse.sx - d.sx) + Math.abs(S.mouse.sy - d.sy) > 3) d.click = false; }
      else if (d.type === "move") {
        const dx = S.mouse.wx - d.start[0], dy = S.mouse.wy - d.start[1];
        if (!d.moved && Math.hypot(dx, dy) * G.cam.z > 3) { d.moved = true; commit(); }
        if (d.moved) { for (const [s, x, y] of d.orig) { s.x = x + dx; s.y = y + dy; } bumpOwners(); }
      }
      else if (d.type === "layer") {
        let dx = S.mouse.wx - d.start[0], dy = S.mouse.wy - d.start[1];
        if (d.L.kind === "content" || e.shiftKey) { const c = S.p.cell; dx = Math.round(dx / c) * c; dy = Math.round(dy / c) * c; }
        d.dx = dx; d.dy = dy;
      }
      else if (d.type === "bounds") {
        const c = S.p.cell, dxc = Math.round((S.mouse.wx - d.start[0]) / c), dyc = Math.round((S.mouse.wy - d.start[1]) / c), h = d.h;
        const pv = { x0: 0, y0: 0, x1: S.p.gw, y1: S.p.gh };
        if (h.includes("w")) pv.x0 = Math.min(dxc, S.p.gw - 4); if (h.includes("e")) pv.x1 = Math.max(S.p.gw + dxc, 4);
        if (h.includes("n")) pv.y0 = Math.min(dyc, S.p.gh - 4); if (h.includes("s")) pv.y1 = Math.max(S.p.gh + dyc, 4);
        pv.x1 = Math.min(pv.x1, pv.x0 + 600); pv.y1 = Math.min(pv.y1, pv.y0 + 600);
        d.pv = pv; d.lost = DE.countCropped(S.p, pv.x1 - pv.x0, pv.y1 - pv.y0, -pv.x0, -pv.y0);
      }
      else if (d.type === "owner") paintOwner(d.alt);
      else if (d.type === "sector") paintSector(d.alt);
      redraw();
    } else if (S.mouse.inside) {
      const hit = G.hitSystem(S.p, S.mouse.wx, S.mouse.wy, 12 / G.cam.z, editableSys);
      const hid = hit ? hit.id : null; if (hid !== S.hover) { S.hover = hid; redraw(); }
      if (S.tool === "owner" || S.tool === "sector" || S.laneStart) redraw();
      if (S.tool === "bounds") { const h = boundsHandleAt(); cv.style.cursor = h ? ({ n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize" })[h] : "grab"; }
      else cv.style.cursor = S.tool === "move" ? "move" : "crosshair";
    }
    updateStatus();
  });
  window.addEventListener("mouseup", () => {
    const d = S.drag; S.drag = null;
    if (!d) return;
    if (d.type === "move" && d.moved) { renderInspector(); }
    if (d.type === "layer" && (d.dx || d.dy)) { commit(); DE.shiftLayer(S.p, d.L, d.dx, d.dy); DE.cleanupSectors(S.p); changed("all"); renderInspector(); }
    if (d.type === "bounds") {
      const pv = d.pv;
      if (pv.x0 || pv.y0 || pv.x1 !== S.p.gw || pv.y1 !== S.p.gh) applyResize(pv.x1 - pv.x0, pv.y1 - pv.y0, -pv.x0, -pv.y0);
      redraw();
    }
    if (d.type === "sector" && S.sectorDirty) { S.sectorDirty = false; DE.cleanupSectors(S.p); renderInspector(); }
    if (d.type === "owner") renderInspector();
    if (d.type === "sysdrag" && d.moved) { DE.designate(sys()); renderInspector(); }
    if (d.type === "sysorbit" || d.type === "syspan") { cv.style.cursor = ""; renderInspector(); }
  });
  cv.addEventListener("dblclick", (e) => {
    updateMouse(e); if (S.view !== "galaxy") return;
    const hit = G.hitSystem(S.p, S.mouse.wx, S.mouse.wy, 12 / G.cam.z, visibleSys); if (hit) openSystem(hit.id);
  });
  cv.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (S.view === "system") { updateMouse(e); V.zoomAt(S.mouse.sx, S.mouse.sy, Math.exp(-e.deltaY * 0.0015), W, Hh); redraw(); return; }
    if (S.view !== "galaxy") return;
    updateMouse(e);
    const f = Math.exp(-e.deltaY * 0.0015), z0 = G.cam.z, z1 = DE.clamp(z0 * f, 0.03, 8);
    const [wx, wy] = [S.mouse.wx, S.mouse.wy];
    G.cam.z = z1; G.cam.x = wx - (S.mouse.sx - W / 2) / z1; G.cam.y = wy - (S.mouse.sy - Hh / 2) / z1;
    redraw(); updateStatus();
  }, { passive: false });
  cv.addEventListener("mouseleave", () => { S.mouse.inside = false; redraw(); });

  function boundsHandleAt() {
    const tol = 10 / G.cam.z;
    for (const [id, x, y] of G.boundsHandles(S.p)) if (Math.abs(S.mouse.wx - x) < tol && Math.abs(S.mouse.wy - y) < tol) return id;
    // edges anywhere along the border
    const W2 = DE.worldW(S.p), H2 = DE.worldH(S.p), x = S.mouse.wx, y = S.mouse.wy, inY = y > 0 && y < H2, inX = x > 0 && x < W2;
    if (inY && Math.abs(x) < tol) return "w"; if (inY && Math.abs(x - W2) < tol) return "e";
    if (inX && Math.abs(y) < tol) return "n"; if (inX && Math.abs(y - H2) < tol) return "s";
    return null;
  }
  async function applyResize(nw, nh, ox, oy) {
    const lost = DE.countCropped(S.p, nw, nh, ox, oy);
    if (lost && !(await ask(`Cropping will delete ${lost} systems outside the new bounds. Continue?`, { ok: "Crop", danger: true }))) { redraw(); return; }
    commit();
    DE.resizeMap(S.p, nw, nh, ox, oy);
    G.cam.x += ox * S.p.cell; G.cam.y += oy * S.p.cell;
    DE.cleanupSectors(S.p); changed("all"); renderInspector(); updateStatus();
    toast(`Map is now ${S.p.gw} × ${S.p.gh} chunks` + (lost ? ` (${lost} systems cropped)` : ""));
  }
  function fitBoundsToContent(pad) {
    const p = S.p; pad = pad == null ? 2 : pad;
    let x0 = p.gw, y0 = p.gh, x1 = 0, y1 = 0;
    for (let i = 0; i < p.cells.length; i++) if (p.cells[i] >= 0) { const x = i % p.gw, y = (i / p.gw) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
    for (const s of p.systems) { const x = Math.floor(s.x / p.cell), y = Math.floor(s.y / p.cell); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
    if (x1 <= x0) return toast("Nothing on the map to fit");
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    applyResize(x1 - x0, y1 - y0, -x0, -y0);
  }
  const FIT_PAD = 2; // chunks between the fitted galaxy and the map edge
  async function fitGalaxyToBounds() {
    if (S.view !== "galaxy") closeSystem();
    const p = S.p, t = DE.fitTransform(p, FIT_PAD);
    if (!t) return toast("Nothing on the map to fit");
    if (Math.abs(t.k - 1) < 0.005 && Math.abs(t.tx - t.from.x0) < p.cell / 2 && Math.abs(t.ty - t.from.y0) < p.cell / 2) return toast("The galaxy already fills the bounds");
    const pct = Math.round((t.k - 1) * 100);
    const what = pct >= 0 ? `Enlarge the galaxy ${pct}%` : `Shrink the galaxy ${-pct}%`;
    if (!(await ask(`${what} (×${t.k.toFixed(2)}) to fill the ${p.gw} × ${p.gh} chunk bounds?\n\nSystems ${pct >= 0 ? "spread out" : "move closer together"} with their sectors, glow and image layers; planets and lanes stay as they are. Sector borders are redrawn on the chunk grid, so an edge can shift by a chunk. Undo is available.`, { ok: "Fit" }))) return;
    commit();
    const r = DE.fitGalaxyToBounds(p, FIT_PAD);
    DE.cleanupSectors(p); changed("all"); G.frame(p, W, Hh); renderInspector(); updateStatus();
    toast(`Galaxy scaled ×${r.k.toFixed(2)} to the bounds` + (r.moved ? ` · ${r.moved} system${r.moved > 1 ? "s" : ""} near a sector border now in the neighbouring sector` : ""), r.moved ? 6000 : 2200);
  }
  function updateStatus() {
    const p = S.p; if (!p) return;
    if (S.view === "system") { $("#status").textContent = "Drag a body to move it between rings · drag space to orbit the view · right-drag to pan · wheel to zoom · T top-down · F reset view · Esc back to the galaxy"; return; }
    const cx = Math.floor(S.mouse.wx / p.cell), cy = Math.floor(S.mouse.wy / p.cell), oob = cx < 0 || cy < 0 || cx >= p.gw || cy >= p.gh, sec = DE.sectorById(p, DE.sectorIdAt(p, S.mouse.wx, S.mouse.wy));
    $("#status").textContent = `${oob ? "Outside bounds" : "Chunk " + cx + "," + cy}  ·  ${p.gw}×${p.gh}  ·  ${activeLayer() ? "Layer: " + activeLayer().name : ""}  ·  ${sec ? sec.name + " (" + (sec.kind === "core" ? "Core" : "Oblivion") + ")" : "Void"}  ·  zoom ${G.cam.z.toFixed(2)}  ·  ${p.systems.length} systems  ·  ${p.lanes.length} lanes`;
  }
  function laneAdj() { const adj = new Map(); for (const [a, b] of S.p.lanes) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); } return adj; }
  function deleteSystems(ids) {
    const set = new Set(ids);
    S.p.systems = S.p.systems.filter((s) => !set.has(s.id));
    S.p.lanes = S.p.lanes.filter(([a, b]) => !set.has(a) && !set.has(b));
    for (const kf of S.p.timeline.keyframes) for (const id of ids) if (kf.changes) delete kf.changes[id];
    for (const id of ids) S.selected.delete(id);
    changed("owners"); renderInspector();
  }

  // ======================= system view =======================
  function openSystem(id) {
    S.view = "system"; S.sysId = id; S.selBody = null; S.selMoon = null; S.laneStart = null; V.resetCam();
    const s = sys(); DE.designate(s);
    renderAll(); redraw();
  }
  function closeSystem() { S.view = "galaxy"; S.selBody = null; S.selected = new Set([S.sysId]); renderAll(); redraw(); }
  // System view mouse: drag a body to move it between rings; drag empty space (or a star) to orbit the camera;
  // right/middle-drag or Space-drag to pan; wheel to zoom.
  function systemMouseDown(e, pan) {
    if (pan) { S.drag = { type: "syspan", sx: S.mouse.sx, sy: S.mouse.sy, px: V.cam.px, py: V.cam.py }; return; }
    const s = sys(), hit = V.hit(s, S.mouse.sx, S.mouse.sy);
    S.selBody = hit ? hit.id : null;
    S.selMoon = hit && hit.type === "moon" ? { body: hit.id, mi: hit.mi } : null;
    if (hit && hit.type === "body") {
      const b = s.bodies.find((x) => x.id === hit.id);
      S.drag = { type: "sysdrag", body: b, moved: false, sx: S.mouse.sx, sy: S.mouse.sy };
    } else S.drag = { type: "sysorbit", sx: S.mouse.sx, sy: S.mouse.sy, yaw: V.cam.yaw, pitch: V.cam.pitch };
    renderInspector(); redraw();
  }
  function systemMouseMove() {
    const d = S.drag; if (!d) return;
    if (d.type === "syspan") { V.cam.px = d.px + (S.mouse.sx - d.sx); V.cam.py = d.py + (S.mouse.sy - d.sy); redraw(); return; }
    if (d.type === "sysorbit") {
      V.cam.yaw = d.yaw - (S.mouse.sx - d.sx) * 0.4;
      V.cam.pitch = DE.clamp(d.pitch + (S.mouse.sy - d.sy) * 0.3, 5, 90);
      cv.style.cursor = "grabbing"; redraw(); return;
    }
    if (d.type !== "sysdrag") return;
    if (!d.moved && Math.hypot(S.mouse.sx - d.sx, S.mouse.sy - d.sy) > 4) { d.moved = true; commit(); }
    if (!d.moved) return;
    const b = d.body;
    b.ring = V.ringAt(S.mouse.sx, S.mouse.sy);
    b.angle = V.angleFor(b, V.angleAt(S.mouse.sx, S.mouse.sy));
    if (b.ring > (sys().rings || 0)) sys().rings = b.ring;
    redraw();
  }

  // ======================= inspector =======================
  function section(id, title, body, extra) {
    const closed = S.closed[id];
    return `<div class="sec ${closed ? "closed" : ""}" data-sec="${id}"><h3>${esc(title)}<span>${extra || (closed ? "▸" : "▾")}</span></h3><div class="body">${body}</div></div>`;
  }
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(label)}</option>`;
  const factionOptions = (cur) => opt("", "— Unclaimed —", cur) + S.p.factions.map((f) => opt(f.id, f.name, cur)).join("");

  function renderInspector() {
    const el = $("#inspector"); if (!S.p) return;
    el.innerHTML = S.view === "system" ? systemInspector() : galaxyInspector();
  }
  function editingNote() {
    if (!S.editKf) return `<div class="hint">Editing <b>base state</b>. Select a keyframe in the timeline to paint changes for that date.</div>`;
    const kf = S.p.timeline.keyframes.find((k) => k.id === S.editKf);
    return `<div class="hint">Editing keyframe <b style="color:var(--gold)">${esc(DE.formatDate(S.p, kf.date))}</b> — ownership changes are recorded on the timeline.</div>`;
  }
  function factionPalette() {
    const counts = factionCounts(ownersNow());
    return `<div class="palette">` + [{ id: "", name: "Unclaimed", color: "#333a4a" }].concat(S.p.factions).map((f) =>
      `<div class="item ${S.faction === f.id ? "on" : ""}" data-pickfaction="${esc(f.id)}"><span class="sw" style="background:${esc(f.color)}"></span><span class="grow">${esc(f.name)}</span><span class="n">${f.id ? counts.get(f.id) || 0 : ""}</span></div>`).join("") + `</div>`;
  }
  function layersSection() {
    const p = S.p, A = activeLayer();
    const cnt = (L) => L.kind === "content" ? p.systems.filter((x) => x.layer === L.id).length + " sys" : "";
    const icon = (L) => (L.kind === "content" ? "◆" : L.kind === "image" ? "▣" : "✧");
    let b = `<div class="layers">` + p.layers.slice().reverse().map((L) =>
      `<div class="item layer ${A && A.id === L.id ? "on" : ""} ${L.visible === false ? "off" : ""}" draggable="true" data-layer="${esc(L.id)}">
        <button class="icon tiny" data-leye="${esc(L.id)}" title="Show / hide">${L.visible === false ? "○" : "●"}</button>
        <button class="icon tiny" data-llock="${esc(L.id)}" title="Lock">${L.locked ? "🔒" : "·"}</button>
        <span class="lk k-${L.kind}">${icon(L)}</span><span class="grow">${esc(L.name)}</span><span class="n">${cnt(L)}</span></div>`).join("") + `</div>`;
    b += `<div class="btns"><button data-act="laddc" title="New content layer (systems + sectors)">+ Layer</button><button data-act="laddi" title="Image layer (reference art, backdrop)">+ Image</button><button class="icon" data-act="lup" title="Move up">↑</button><button class="icon" data-act="ldown" title="Move down">↓</button><button data-act="lmerge" title="Merge into the content layer below">Merge ↓</button><button class="danger" data-act="ldel">Delete</button></div>`;
    if (A) {
      b += `<div class="row"><label>Name</label><input type="text" value="${esc(A.name)}" data-lfield="name"></div>`;
      b += `<div class="row"><label>Opacity</label><input type="range" min="0" max="1" step="0.01" value="${A.opacity != null ? A.opacity : 1}" data-lopacity><span>${Math.round((A.opacity != null ? A.opacity : 1) * 100)}%</span></div>`;
      if (A.kind === "image") {
        b += `<div class="row"><label>Blend</label><select data-lblend>${[["source-over", "Normal"], ["screen", "Screen"], ["lighter", "Linear dodge (add)"], ["multiply", "Multiply"], ["overlay", "Overlay"], ["soft-light", "Soft light"], ["color", "Color"], ["luminosity", "Luminosity"]].map(([v, n]) => opt(v, n, A.blend || "source-over")).join("")}</select></div>`;
        b += `<div class="row"><label>Position</label><input type="number" step="0.5" value="${+(A.x / p.cell).toFixed(2)}" data-limg="x"><input type="number" step="0.5" value="${+(A.y / p.cell).toFixed(2)}" data-limg="y"><span class="n">chunks</span></div>`;
        b += `<div class="row"><label>Width</label><input type="number" step="1" min="1" value="${+(A.w / p.cell).toFixed(1)}" data-limg="w"><span class="n">chunks (keeps aspect)</span></div>`;
        b += `<div class="btns"><button data-act="lfit">Fit to map</button><button data-act="lstretch">Stretch to map</button><button data-act="lreplace">Replace image…</button></div>`;
      } else if (A.kind === "content") {
        const ns = p.sectors.filter((x) => x.layer === A.id).length, nsy = p.systems.filter((x) => x.layer === A.id).length;
        b += `<div class="hint">${nsy} systems · ${ns} sectors${A.role ? " · " + (A.role === "oblivion" ? "procedural target (Regenerate Oblivion rebuilds this layer)" : "Core layer") : " · kept when the Oblivion is regenerated"}. New systems and sectors go into the active content layer.</div>`;
        b += `<div class="btns"><button data-act="ltosel" ${S.selected.size ? "" : "disabled"}>Move ${S.selected.size || ""} selected systems here</button><button data-act="lselect">Select layer's systems</button></div>`;
      } else b += `<div class="hint">Effect layer. Drag it in the stack to change what draws on top, or hide it.</div>`;
    }
    return section("layers", "Layers", b);
  }
  async function addImageLayer(replace) {
    const f = await DE.io.openDataURL("image/*"); if (!f) return;
    const im = await DE.io.loadImage(f.url), p = S.p; commit();
    const W2 = DE.worldW(p), H2 = DE.worldH(p), sc = Math.min(W2 / im.width, H2 / im.height);
    if (replace) { const A = activeLayer(); A.src = f.url; A._img = im; A.h = A.w * im.height / im.width; }
    else {
      const L = { id: DE.uid("L"), name: f.name.replace(/\.[^.]+$/, ""), kind: "image", src: f.url, _img: im, x: (W2 - im.width * sc) / 2, y: (H2 - im.height * sc) / 2, w: im.width * sc, h: im.height * sc, opacity: 0.6, blend: "source-over", visible: true };
      const ai = p.layers.findIndex((x) => x.id === S.activeLayer);
      p.layers.splice(ai < 0 ? 1 : ai + 1, 0, L); S.activeLayer = L.id;
    }
    redraw(); renderInspector();
  }
  function moveLayerTo(id, targetId, above) {
    const p = S.p, from = p.layers.findIndex((x) => x.id === id); if (from < 0 || id === targetId) return;
    commit(); const [L] = p.layers.splice(from, 1);
    let ti = p.layers.findIndex((x) => x.id === targetId); if (ti < 0) ti = p.layers.length;
    p.layers.splice(above ? ti + 1 : ti, 0, L); redraw(); renderInspector();
  }
  function coreGuide() {
    return `<div class="hint"><b style="color:var(--gold)">Building the Core by hand</b><br>
      1. <b>P</b> Sector painter: pick or create a <i>Core</i> sector and paint its region.<br>
      2. <b>A</b> Add system: click inside the Core to place an empty, locked system.<br>
      3. Press <b>Enter</b> to open it, then add stars, planets, moons and structures and link lore notes.<br>
      4. <b>Generate</b> with <i>Keep hand-made Core</i> on (or Ctrl+R) fills the Oblivion around it.</div>`;
  }
  function coreWorldsSection() {
    const p = S.p, core = new Set(p.sectors.filter((s) => s.kind === "core").map((s) => s.id));
    const list = p.systems.filter((s) => s.handcrafted || core.has(DE.sectorIdAt(p, s.x, s.y))).sort((a, b) => a.name.localeCompare(b.name));
    let b = `<div class="list">` + (list.length ? list.map((s) => `<div class="item ${S.selected.has(s.id) ? "on" : ""}" data-gosys="${s.id}"><span class="sw" style="background:${DE.starType(s.stars[0] ? s.stars[0].type : 8).color};border-radius:50%"></span><span class="grow">${esc(s.name)}</span>${s.locked ? '<span class="tag core">locked</span>' : ""}<span class="n">${s.bodies.filter((x) => x.kind === "planet").length} pl</span></div>`).join("") : `<div class="hint">No Core systems yet.</div>`) + `</div>`;
    b += `<div class="btns"><button data-act="corelockall">Lock all Core systems</button><button data-act="newsector">+ New Core sector</button></div>`;
    return section("coreworlds", `Core worlds (${list.length})`, b);
  }
  function galaxyInspector() {
    const p = S.p; let h = "";
    // ---- tool options
    const tool = TOOLS.find((t) => t.id === S.tool);
    let tb = `<div class="hint">${esc(tool.tip)}</div>`;
    if (S.tool === "owner" || S.tool === "fill") {
      tb += editingNote() + factionPalette();
      if (S.tool === "owner") tb += `<div class="row"><label>Brush</label><input type="range" min="0.5" max="8" step="0.25" value="${S.brush}" data-brush><span>${S.brush}</span></div>`;
    } else if (S.tool === "move") {
      const A = activeLayer();
      tb += `<div class="hint">Active layer: <b>${esc(A ? A.name : "none")}</b>${A && A.kind === "fx" ? " (effect layers can't be moved)" : ""}. Drag on the map to pan it. Content layers snap to whole chunks and carry their sectors and systems with them. Image layers move freely; hold Shift to snap them. Arrow keys nudge by one chunk.</div>`;
    } else if (S.tool === "bounds") {
      tb += `<div class="hint">Drag the edge or corner handles to resize the map. Dragging the left or top edge grows the map on that side. Dragging inward crops.</div>`;
      tb += `<div class="row"><label>Width</label><input type="number" id="bW" min="4" max="600" value="${p.gw}"><label style="width:auto">Height</label><input type="number" id="bH" min="4" max="600" value="${p.gh}"></div>`;
      tb += `<div class="row"><label>Anchor</label><div class="anchor">${["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"].map((a) => `<button data-anchor="${a}" class="${S.anchor === a ? "on" : ""}"></button>`).join("")}</div></div>`;
      tb += `<div class="btns"><button class="primary" data-act="boundsapply">Apply size</button><button data-act="boundsfit">Fit to content</button></div>`;
      tb += `<div class="hint">Fit to content shrinks the bounds around the galaxy. Fit galaxy to bounds does the opposite: it scales the galaxy (systems, sectors, glow and image layers) to fill the bounds, keeping its shape, ${FIT_PAD} chunks in from the edge.</div>`;
      tb += `<div class="btns"><button data-act="fitgalaxy">Fit galaxy to bounds</button></div>`;
    } else if (S.tool === "add") {
      tb += `<div class="row"><label>New systems</label><select data-addmode>${opt("auto", "Auto: empty in Core, rolled elsewhere", S.addMode)}${opt("empty", "Always empty (hand-build)", S.addMode)}${opt("roll", "Always roll from theme", S.addMode)}</select></div>`;
      tb += coreGuide();
    } else if (S.tool === "sector") {
      tb += `<div class="hint">Ctrl+click on the map picks its sector. Alt paints void.</div>`;
      tb += `<div class="row"><label>Brush</label><input type="range" min="0.5" max="8" step="0.25" value="${S.brush}" data-brush><span>${S.brush}</span></div>`;
      tb += `<div class="list">` + p.sectors.map((s) => `<div class="item ${S.sectorPaint === s.id ? "on" : ""}" data-pickpaint="${s.id}"><span class="sw" style="background:${esc(DE.themeById(p, s.theme).color)}"></span><span class="grow">${esc(s.name)}</span>${s.kind === "core" ? '<span class="tag core">Core</span>' : ""}<span class="n">${s.cellCount || 0}</span></div>`).join("") + `</div>`;
      tb += `<div class="btns"><button data-act="newsector">+ New sector</button></div>`;
    }
    h += section("tool", "Tool — " + tool.id, tb);
    h += layersSection();

    // ---- selection
    const sel = [...S.selected].map((id) => DE.systemById(p, id)).filter(Boolean);
    if (sel.length === 1) {
      const s = sel[0], sec = DE.sectorOf(p, s), planets = s.bodies.filter((b) => b.kind === "planet");
      let b = `<div class="row"><label>Name</label><input type="text" value="${esc(s.name)}" data-sysfield="name"></div>`;
      b += `<div class="row"><label>Owner</label><select data-sysowner>${factionOptions(ownerOf(s.id))}</select></div>`;
      b += S.editKf ? `<div class="hint">Owner change is recorded on the selected keyframe.</div>` : "";
      b += `<div class="row"><label>Capital</label><input type="checkbox" data-sysbool="capital" ${s.capital ? "checked" : ""}> <label style="width:auto">Locked (survives regen)</label><input type="checkbox" data-sysbool="locked" ${s.locked ? "checked" : ""}></div>`;
      b += `<div class="row"><label>Surveyed</label><input type="checkbox" data-sysbool="surveyed" ${s.surveyed ? "checked" : ""}><span class="hint" style="margin-left:6px">its planets' hazards are known</span></div>`;
      b += `<div class="hint">${s.stars.map((x) => esc(DE.starType(x.type).name)).join(" + ")} · ${planets.length} planets · ${s.bodies.length - planets.length} other<br>${sec ? esc(sec.name) + " · " + (sec.kind === "core" ? "Core" : "Oblivion") + " · " + esc(DE.themeById(p, sec.theme).name) : "Outside any sector"}</div>`;
      b += `<div class="row"><label>Notes</label></div><textarea data-sysfield="notes">${esc(s.notes || "")}</textarea>`;
      b += `<div class="btns"><button class="primary" data-act="opensys">Open solar system ⏎</button><button data-act="regensys">Re-roll contents</button><button class="danger" data-act="delsel">Delete</button></div>`;
      h += section("sel", "Star system", b);
    } else if (sel.length > 1) {
      let b = `<div class="hint">${sel.length} systems selected.</div><div class="row"><label>Set owner</label><select data-multiowner>${opt("__", "…", "__")}${factionOptions("__")}</select></div>`;
      const nSurv = sel.filter((x) => x.surveyed).length;
      b += `<div class="row"><label>Surveyed</label><span class="n">${nSurv} of ${sel.length}</span></div>`;
      b += `<div class="btns"><button data-act="survsel">Mark surveyed</button><button data-act="unsurvsel">Mark unsurveyed</button></div>`;
      b += `<div class="btns"><button class="danger" data-act="delsel">Delete selected</button></div>`;
      h += section("sel", "Selection", b);
    } else if (S.selSector != null && DE.sectorById(p, S.selSector)) {
      h += section("sel", "Sector", sectorEditor(DE.sectorById(p, S.selSector)));
    }

    // ---- sectors
    let sb = `<div class="list">` + p.sectors.slice().sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "core" ? -1 : 1)).map((s) =>
      `<div class="item ${S.selSector === s.id ? "on" : ""}" data-selsector="${s.id}"><span class="sw" style="background:${esc(DE.themeById(p, s.theme).color)}"></span><span class="grow">${esc(s.name)}</span>${s.kind === "core" ? '<span class="tag core">Core</span>' : '<span class="tag">Oblivion</span>'}</div>`).join("") + `</div>`;
    sb += `<div class="hint">Core sectors are handcrafted and static. Oblivion sectors are rebuilt by <i>Generate → Regenerate Oblivion</i>.</div>`;
    h += section("sectors", `Sectors (${p.sectors.length})`, sb);
    h += coreWorldsSection();

    // ---- factions
    const counts = factionCounts(ownersNow());
    let fb = `<div class="list">` + p.factions.map((f, i) => `<div class="item" data-fi="${i}"><input type="color" value="${esc(f.color)}" data-fcolor="${i}"><input type="text" value="${esc(f.name)}" data-fname="${i}"><span class="n">${counts.get(f.id) || 0}</span><button class="icon danger" data-fdel="${i}" title="Remove faction">×</button></div>`).join("") + `</div>`;
    fb += `<div class="btns"><button data-act="addfaction">+ Faction</button></div>`;
    h += section("factions", "Factions", fb);

    // ---- themes
    let thb = `<div class="list">` + p.themes.map((t) => `<div class="item ${S.selTheme === t.id ? "on" : ""}" data-seltheme="${esc(t.id)}"><span class="sw" style="background:${esc(t.color)}"></span><span class="grow">${esc(t.name)}</span></div>`).join("") + `</div>`;
    const th = S.selTheme && p.themes.find((t) => t.id === S.selTheme);
    if (th) {
      thb += `<div class="row"><label>Name</label><input type="text" value="${esc(th.name)}" data-tfield="name"></div><div class="row"><label>Color</label><input type="color" value="${esc(th.color)}" data-tfield="color"></div>`;
      for (const [k, lbl] of [["density", "System density"], ["despoiled", "Despoiled worlds"], ["ruins", "Ruins chance"], ["structures", "Structures"], ["lanes", "Lane richness"]])
        thb += `<div class="row"><label>${lbl}</label><input type="range" min="0" max="1" step="0.01" value="${th[k]}" data-tnum="${k}"><span>${(+th[k]).toFixed(2)}</span></div>`;
      thb += `<textarea data-tfield="desc">${esc(th.desc || "")}</textarea>`;
    }
    thb += `<div class="btns"><button data-act="addtheme">+ Theme</button></div>`;
    h += section("themes", "Constellation themes", thb);

    h += nameListsSection();

    // ---- map
    let mb = `<div class="row"><label>Map name</label><input type="text" value="${esc(p.name)}" data-pfield="name"></div>`;
    mb += `<div class="row"><label>Date prefix</label><input type="text" value="${esc(p.calendar.prefix || "")}" data-cal="prefix"><label style="width:auto">suffix</label><input type="text" style="width:50px" value="${esc(p.calendar.suffix || "")}" data-cal="suffix"></div>`;
    mb += `<div class="row"><label>Base date</label><input type="number" value="${p.timeline.startDate != null ? p.timeline.startDate : ""}" placeholder="auto" data-tlstart><label style="width:auto">caption</label><input type="text" value="${esc(p.timeline.startLabel || "")}" data-tlstartlabel></div>`;
    mb += `<div class="row"><label>Map bounds</label><span>${p.gw} × ${p.gh} chunks</span><button data-act="toolbounds">Resize…</button></div>`;
    mb += `<div class="row"><label>Obsidian vault</label><input type="text" value="${esc(p.vault || "Derelict Empires Obsidain")}" data-pfield="vault"></div>`;
    mb += `<div class="hint">Seed ${p.seed} · ${p.gw}×${p.gh} chunks · ${p.systems.length} systems · ${p.lanes.length} lanes · ${p.sectors.length} sectors · ${p.timeline.keyframes.length} keyframes</div>`;
    h += section("map", "Map", mb);
    return h;
  }
  // ---- name lists: CSV files of planet and sector names
  function nameListsSection() {
    const p = S.p, N = DE.nameLists(p), num = (n) => n.toLocaleString("en-US");
    // Without the start the files' names share, or long ones all look alike in the narrow panel.
    const short = (kind, file) => {
      const all = N[kind].map((L) => L.file); let n = 0;
      if (all.length > 1) while (all.every((x) => n < x.length && x[n] === all[0][n])) n++;
      while (n && !/[\s_\-.]/.test(file[n - 1])) n--;
      return file.slice(n) || file;
    };
    const files = (kind) => `<div class="list">` + (N[kind].length ? N[kind].map((L) => `<div class="item" style="cursor:default" title="${esc(L.file)}"><input type="checkbox" data-nlon="${esc(L.id)}" data-kind="${kind}" ${L.on ? "checked" : ""} title="Use this file"><span class="grow">${esc(short(kind, L.file))}</span><span class="n">${num(L.count)}</span><button class="icon danger" data-nldel="${esc(L.id)}" data-kind="${kind}" title="Remove this file from the map">×</button></div>`).join("") : `<div class="hint">No files: built-in names are used.</div>`) + `</div>`;
    let planets = 0; for (const s of p.systems) for (const b of s.bodies) if (b.kind === "planet") planets++;
    const cp = DE.nameCapacity(p, "planets"), cs = DE.nameCapacity(p, "sectors"), need = Math.ceil(planets * N.share);
    let b = `<h4 class="nlh">Planets</h4>` + files("planets");
    b += `<div class="btns"><button data-act="nladdp">+ Planet name CSVs…</button><button data-act="nlrenp" ${cp ? "" : "disabled"} title="Give this map's planets names from the files">Rename planets</button></div>`;
    if (N.planets.length) {
      b += `<div class="row"><label>Files</label><select data-nlmix>${opt("sector", "One file per sector", N.mix)}${opt("mixed", "Mixed everywhere", N.mix)}</select></div>`;
      b += `<div class="row"><label>Planets named</label><input type="range" min="0" max="1" step="0.05" value="${N.share}" data-nlshare><span>${Math.round(N.share * 100)}%</span></div>`;
      b += `<div class="hint ${cp && need > cp ? "warn" : ""}">${num(cp)} different names for ${num(need)} of ${num(planets)} planets.${cp && need > cp ? " Not enough: add a file or name fewer." : ""}</div>`;
    }
    b += `<h4 class="nlh">Sectors</h4>` + files("sectors");
    b += `<div class="btns"><button data-act="nladds">+ Sector name CSVs…</button><button data-act="nlrens" ${cs ? "" : "disabled"} title="Give this map's sectors names from the files">Rename sectors</button></div>`;
    b += `<div class="hint">A file needs a <b>Name</b> column (or names in the first column). New galaxies, systems and sectors use the files that are ticked. The files are saved in the map.</div>`;
    return section("names", "Name lists", b);
  }
  // Changes p.nameLists through a copy: maps made from this one share it.
  function editNameLists(fn) { const N = DE.nameLists(S.p); N.planets = N.planets.map((L) => Object.assign({}, L)); N.sectors = N.sectors.map((L) => Object.assign({}, L)); fn(N); S.p.nameLists = N; }
  async function addNameFiles(kind) {
    const files = await DE.io.openTexts(".csv,.txt"); if (!files.length) return;
    const lists = [], empty = [];
    for (const f of files) { const names = DE.parseNameCSV(f.text); names.length ? lists.push(DE.makeNameList(f.name, names)) : empty.push(f.name); }
    if (lists.length) {
      commit();
      editNameLists((N) => { for (const L of lists) { const i = N[kind].findIndex((x) => x.file.toLowerCase() === L.file.toLowerCase()); if (i >= 0) N[kind][i] = L; else N[kind].push(L); } }); // the same file again: its new version
      renderInspector();
    }
    const n = lists.reduce((t, L) => t + L.count, 0);
    toast((lists.length ? `${n.toLocaleString("en-US")} ${kind === "planets" ? "planet" : "sector"} names from ${lists.length} file${lists.length > 1 ? "s" : ""}` : "") + (empty.length ? `${lists.length ? " · " : ""}No names in ${empty.join(", ")}` : ""), 3500);
  }
  async function renameFromLists(kind) {
    const p = S.p, planets = kind === "planets", list = planets ? DE.renameablePlanets(p) : DE.renameableSectors(p), what = planets ? "planet" : "sector";
    if (!list.length) return toast(`No ${what}s to rename: Core, locked and hand-typed names are kept`, 3500);
    if (!(await ask(`Rename ${list.length.toLocaleString("en-US")} ${what}${list.length > 1 ? "s" : ""} from the name files?\n\nThe Core, ${planets ? "locked systems" : "locked layers"} and names you typed yourself are kept. Undo is available.`, { ok: "Rename" }))) return;
    commit(); const r = planets ? DE.renamePlanets(p, Math.floor(Math.random() * 1e9)) : DE.renameSectors(p, Math.floor(Math.random() * 1e9));
    if (planets) redraw(); else changed("all");
    renderInspector(); toast(`${r.done.toLocaleString("en-US")} ${what}s renamed` + (r.short ? ` · the files ran out, ${r.short.toLocaleString("en-US")} ${planets ? "have only a numeral" : "have built-in names"}` : ""), 4000);
  }
  function sectorEditor(s) {
    const p = S.p, n = p.systems.filter((x) => DE.sectorIdAt(p, x.x, x.y) === s.id).length;
    let b = `<div class="row"><label>Name</label><input type="text" value="${esc(s.name)}" data-secfield="name"></div>`;
    b += `<div class="row"><label>Type</label><select data-secfield="kind">${opt("core", "Core (static, handcrafted)", s.kind)}${opt("oblivion", "Oblivion (procedural)", s.kind)}</select></div>`;
    b += `<div class="row"><label>Theme</label><select data-secfield="theme">${p.themes.map((t) => opt(t.id, t.name, s.theme)).join("")}</select></div>`;
    b += `<div class="hint">${esc(DE.themeById(p, s.theme).desc || "")}</div>`;
    b += `<div class="hint">Chunk ID ${s.centroid ? Math.round(s.centroid[0]) + "," + Math.round(s.centroid[1]) : "-"} · ${s.cellCount || 0} cells · ${n} systems</div>`;
    b += `<div class="btns"><button data-act="secselect">Select systems</button><button data-act="secfill">Give to active faction</button><button data-act="secregen">Re-roll systems</button><button class="danger" data-act="secdel">Delete</button></div>`;
    return b;
  }

  function systemInspector() {
    const p = S.p, s = sys(); if (!s) return "";
    let h = "";
    let b = `<div class="row"><label>Name</label><input type="text" value="${esc(s.name)}" data-sysfield="name"></div>`;
    b += `<div class="row"><label>Owner</label><select data-sysowner>${factionOptions(ownerOf(s.id))}</select></div>`;
    b += `<div class="row"><label>Base heat</label><input type="number" min="0" max="10" step="0.5" value="${s.baseHeat != null ? s.baseHeat : 6}" data-sysnum="baseHeat"><label style="width:auto">Rings</label><input type="number" min="1" max="20" value="${s.rings || 6}" data-sysnum="rings"></div>`;
    b += `<div class="row"><label>Capital</label><input type="checkbox" data-sysbool="capital" ${s.capital ? "checked" : ""}><label style="width:auto">Locked</label><input type="checkbox" data-sysbool="locked" ${s.locked ? "checked" : ""}></div>`;
    b += `<div class="row"><label>Surveyed</label><input type="checkbox" data-sysbool="surveyed" ${s.surveyed ? "checked" : ""}><span class="hint" style="margin-left:6px">its planets' hazards are known</span></div>`;
    b += `<div class="row"><label>Animate orbits</label><input type="checkbox" data-vtog="animate" ${V.animate ? "checked" : ""}><label style="width:auto">Heat bands</label><input type="checkbox" data-vtog="showHeat" ${V.showHeat ? "checked" : ""}></div>`;
    b += `<div class="row"><label>EVE spacing</label><input type="checkbox" data-vspacing ${V.spacing === "eve" ? "checked" : ""} title="Each ring 30% further out than the last, as the game spaces orbits"><label style="width:auto">Drop lines</label><input type="checkbox" data-vtog="dropLines" ${V.dropLines ? "checked" : ""}></div>`;
    b += `<div class="row"><label>Scale</label>${V.MODES.map((m) => `<button data-act="vmode-${m}" class="${V.mode === m ? "on" : ""}" title="${{ map: "Rings evenly or 30% apart, bodies at readable sizes: for editing (M cycles)", log: "The game's real orbits, distances on a log scale (M cycles)", true: "Real distances and sizes, linear: zoom down to a planet and its moons (M cycles)" }[m]}">${{ map: "Map", log: "Log", true: "True" }[m]}</button>`).join("")}</div>`;
    { const R = DE.realOf(s), outer = R.orbits.length ? R.orbits[R.orbits.length - 1].a : 0;
      b += `<div class="hint">In the game: ${R.orbits.length} orbit${R.orbits.length === 1 ? "" : "s"}, ${DE.fmtDistance(R.orbits.length ? R.orbits[0].a : 0)} to ${DE.fmtDistance(outer)}; the system ${DE.fmtDistance(R.radius)} across its space${R.fit < 1 ? ` (drawn in to ${Math.round(R.fit * 100)}% to fit it)` : ""}.</div>`; }
    b += `<div class="row"><label>View</label><button data-act="viewtop" title="T">${V.cam.pitch >= 89 ? "Tilted" : "Top-down"}</button><button data-act="viewreset" title="F">Reset view</button></div>`;
    b += `<div class="row"><label>Orbit tilts</label><button data-act="tiltreroll">Re-roll</button><button data-act="tiltflat">Flatten all</button></div>`;
    b += `<div class="row"><label>Orbit shapes</label><button data-act="eccreroll" title="New eccentricities and periapses">Re-roll</button><button data-act="ecccircle" title="Every orbit a circle">Circular</button></div>`;
    b += `<textarea data-sysfield="notes" placeholder="Notes / lore">${esc(s.notes || "")}</textarea>`;
    b += loreRow(s.lore, "data-sysfield=\"lore\"");
    b += `<div class="btns"><button data-act="back">← Galaxy (Esc)</button><button data-act="regensys">Re-roll contents</button><button class="danger" data-act="clearbodies">Clear all bodies</button></div>`;
    h += section("sys", s.name + " System", b);

    h += section("add", "Add", `<div class="btns"><button data-add="planet">+ Planet</button><button data-add="belt">+ Asteroid belt</button><button data-add="cloud">+ Gas cloud</button><button data-add="structure">+ Structure</button><button data-add="star">+ Star</button></div><div class="hint">New bodies go on the next empty ring. Drag bodies on the map to change ring/position.</div>`);

    // hierarchy
    let tb = `<div class="list" style="max-height:300px">`;
    s.stars.forEach((st, i) => { tb += `<div class="item ${S.selBody === "star:" + i ? "on" : ""}" data-selbody="star:${i}"><span class="sw" style="background:${DE.starType(st.type).color};border-radius:50%"></span><span class="grow">${esc(st.designation || "")}</span><span class="n">${esc(DE.starType(st.type).name)}</span></div>`; });
    s.bodies.slice().sort((a, b) => a.ring - b.ring).forEach((bd) => {
      const col = bd.kind === "planet" ? DE.planetType(bd.type).color : bd.kind === "structure" ? "#e6c35a" : "#8a8f99";
      tb += `<div class="item ${S.selBody === bd.id && selMoonIdx() < 0 ? "on" : ""}" data-selbody="${bd.id}"><span class="sw" style="background:${col};${bd.kind === "planet" ? "border-radius:50%" : ""}"></span><span class="grow">${esc(bd.designation || bd.type)}</span><span class="n">R${bd.ring}</span></div>`;
      (bd.moons || []).forEach((m, j) => { const f = DE.factionById(S.p, m.owner); tb += `<div class="item ${S.selBody === bd.id && selMoonIdx() === j ? "on" : ""}" style="padding-left:22px" data-selmoon="${bd.id}|${j}"${f ? ` title="Colony of ${esc(f.name)}"` : ""}><span class="sw" style="background:${DE.planetType(m.type).color};border-radius:50%;width:9px;height:9px${f ? `;box-shadow:0 0 0 2px ${esc(f.color)}` : ""}"></span><span class="grow">${esc(m.designation || "")}</span><span class="n">${esc(m.type)}</span></div>`; });
    });
    tb += `</div>`;
    h += section("tree", "Bodies", tb);

    // selected body editor
    if (S.selBody && S.selBody.startsWith("star:")) {
      const i = +S.selBody.split(":")[1], st = s.stars[i];
      if (st) {
        let e = `<div class="row"><label>Type</label><select data-starfield="type">${DE.STAR_TYPES.map((t) => opt(t.id, t.id + " · " + t.name, st.type)).join("")}</select></div>`;
        e += `<div class="row"><label>Scale</label><input type="range" min="0.2" max="3" step="0.05" value="${st.scale}" data-starnum="scale"><span>${st.scale}</span></div>`;
        { const r = DE.realOf(s).stars[i];
          if (r) e += `<div class="hint real">In the game: radius ${fmtSun(r.radius)} · ${r.mass.toPrecision(2)} suns' mass · ${r.lum.toPrecision(2)} suns' light${i > 0 ? ` · ${DE.fmtDistance(Math.hypot(...r.offset))} from ${esc(s.stars[0].designation || "the first star")}` : ""}</div>`; }
        e += `<div class="btns">${s.stars.length > 1 ? `<button class="danger" data-act="delstar">Remove star</button>` : ""}</div>`;
        h += section("body", st.designation || "Star", e);
      }
    } else if (S.selBody) {
      const bd = s.bodies.find((x) => x.id === S.selBody), mi = selMoonIdx();
      if (bd && mi >= 0) h += section("body", bd.moons[mi].designation || "Moon", moonEditor(bd, mi));
      else if (bd) h += section("body", bd.designation || bd.type, bodyEditor(bd, s));
    }
    return h;
  }
  function loreRow(val, attr) {
    return `<div class="row"><label>Lore note</label><input type="text" value="${esc(val || "")}" ${attr} placeholder="e.g. Astrapolis v2" list="loreNotes"><button class="icon" data-act="openlore" data-lore="${esc(val || "")}" title="Open in Obsidian">↗</button></div>`;
  }
  function moonEditor(bd, j) {
    const m = bd.moons[j], mt = DE.tiltOf(m, "moon", bd.id + ":m" + j), deg = Math.round((((m.angle || 0) * 180) / Math.PI % 360 + 360) % 360);
    let e = `<div class="hint">Moon ${esc(bd.numeral || "")}-${DE.letter(j)} of ${esc(bd.designation || bd.type)}</div>`;
    e += `<div class="row"><label>Proper name</label><input type="text" value="${esc(m.proper || "")}" data-mfield="proper" data-mi="${j}" placeholder="(numeral only)"></div>`;
    e += `<div class="row"><label>Type</label><select data-mfield="type" data-mi="${j}">${DE.PLANET_CLASSES.map((c) => `<optgroup label="${c} worlds">${DE.PLANET_TYPES.filter((t) => t.cls === c).map((t) => opt(t.name, t.name, m.type)).join("")}</optgroup>`).join("")}</select></div>`;
    e += `<div class="row"><label>Size (scale)</label><input type="range" min="0.1" max="1" step="0.01" value="${m.size}" data-mnum="size" data-mi="${j}"><span>${m.size}</span></div>`;
    { const rb = DE.realOf(sys()).bodies[bd.id], r = rb && rb.moons ? rb.moons[j] : null;
      if (r) e += `<div class="hint real">In the game: ${DE.fmtDistance(r.a)} from its planet · a month of ${DE.fmtPeriod(r.period)} · radius ${fmtEarth(r.radius, r.radiusEarths)}</div>`; }
    e += `<div class="row"><label>Position</label><input type="range" min="0" max="359" step="1" value="${deg}" data-mangle data-mi="${j}" title="Where it sits round its planet"><span>${deg}°</span></div>`;
    e += `<div class="row"><label>Inclination</label><input type="range" min="0" max="90" step="0.5" value="${mt.incl}" data-mtilt="incl" data-mi="${j}"><span>${mt.incl}°</span></div>`;
    e += `<div class="row"><label>Tilt direction</label><input type="range" min="0" max="359" step="1" value="${mt.node}" data-mtilt="node" data-mi="${j}"><span>${mt.node}°</span></div>`;
    { const me = DE.eccOf(m, "moon", bd.id + ":m" + j);
      e += `<div class="row"><label>Eccentricity</label><input type="range" min="0" max="0.6" step="0.005" value="${me.ecc}" data-mecc="ecc" data-mi="${j}" title="0: a circle · higher: a longer ellipse, the planet off-centre"><span>${me.ecc}</span></div>`;
      e += `<div class="row"><label>Periapsis</label><input type="range" min="0" max="359" step="1" value="${me.peri}" data-mecc="peri" data-mi="${j}" title="Where round its planet it comes closest"><span>${me.peri}°</span></div>`; }
    e += `<div class="row"><label>Colony owner</label><select data-mfield="owner" data-mi="${j}">${factionOptions(m.owner || "")}</select></div>`;
    if (m.owner) e += `<div class="row"><label>Colony</label><span class="n" style="flex:1">${esc(colonySummary(m))}</span><button data-colonyedit="${j}">Set up…</button></div>`;
    const tset = new Set(m.traits || []);
    e += `<div class="traits">` + Object.entries(DE.TRAITS).map(([g, list]) => `<h4>${g}</h4>` + list.map((t) => `<label><input type="checkbox" data-mtrait="${esc(t)}" data-mi="${j}" ${tset.has(t) ? "checked" : ""}>${esc(t)}</label>`).join("")).join("") + `</div>`;
    e += `<div class="btns"><button data-act="selplanet">← ${esc(bd.designation || "Planet")}</button><button class="danger" data-mdel="${j}">Delete moon</button></div>`;
    return e;
  }
  function discEditor(bd, s) {
    const dc = DE.discOf(bd);
    let e = `<div class="row" style="margin-top:8px"><label>Disc</label><input type="checkbox" data-discon ${dc ? "checked" : ""} title="A ring of rock or ice round this planet"></div>`;
    if (!dc) return e;
    const row = (label, k, min, max, step, title) => `<div class="row"><label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${dc[k]}" data-disc="${k}" title="${title}"><span>${discText(k, dc[k])}</span></div>`;
    e += `<div class="row"><label>Disc type</label><select data-disctype>${DE.DISC_TYPES.map((t) => opt(t, t, dc.type)).join("")}</select></div>`;
    e += row("Inner edge", "inner", DE.DISC_MIN, DE.DISC_MAX - DE.DISC_GAP, 0.05, "In planet radii from the planet's centre (1 is its surface)");
    e += row("Outer edge", "outer", DE.DISC_MIN + DE.DISC_GAP, DE.DISC_MAX, 0.05, "In planet radii from the planet's centre");
    e += row("Disc density", "density", 0.25, 3, 0.05, "How many rocks, times the default");
    e += row("Disc clumpiness", "clump", 0, 2, 0.05, "0: even all round · 1: as a belt · 2: tight clumps and empty stretches");
    e += row("Disc tilt", "incl", 0, 90, 0.5, "Degrees out of the system plane");
    e += row("Disc direction", "node", 0, 359, 1, "Where round the planet the disc rises above the plane");
    e += `<div class="hint real" data-discreal>${discReal(bd, s)}</div>`;
    return e;
  }
  const discText = (k, v) => (k === "inner" || k === "outer" ? +v.toFixed(2) + " R" : k === "density" ? "×" + v : k === "clump" ? "" + v : v + "°");
  function discReal(bd, s) {
    const r = DE.realOf(s).bodies[bd.id], dc = DE.discOf(bd);
    return r ? `In the game: ${DE.fmtDistance(r.radius * dc.inner)} to ${DE.fmtDistance(r.radius * dc.outer)} from the planet's centre` : "";
  }
  function bodyEditor(bd, s) {
    let e = "";
    if (bd.kind === "planet") {
      e += `<div class="row"><label>Proper name</label><input type="text" value="${esc(bd.proper || "")}" data-bfield="proper" placeholder="(numeral only)" list="uniqueWorlds"></div>`;
      e += `<div class="row"><label>Type</label><select data-bfield="type">${DE.PLANET_CLASSES.map((c) => `<optgroup label="${c} worlds">${DE.PLANET_TYPES.filter((t) => t.cls === c).map((t) => opt(t.name, t.name, bd.type)).join("")}</optgroup>`).join("")}</select></div>`;
      e += `<div class="row"><label>Size (scale)</label><input type="range" min="0.2" max="3" step="0.02" value="${bd.size}" data-bnum="size"><span>${bd.size}</span></div>`;
    } else if (bd.kind === "structure") {
      e += `<div class="row"><label>Name</label><input type="text" value="${esc(bd.proper || "")}" data-bfield="proper" placeholder="optional"></div>`;
      e += `<div class="row"><label>Type</label><select data-bfield="type">${DE.STRUCTURE_TYPES.map((t) => opt(t, t, bd.type)).join("")}</select></div>`;
      e += `<div class="row"><label>Derelict</label><input type="checkbox" data-bbool="derelict" ${bd.derelict ? "checked" : ""}></div>`;
    } else if (bd.kind === "belt") {
      const types = DE.BELT_TYPES.includes(bd.type) ? DE.BELT_TYPES : DE.BELT_TYPES.concat([bd.type]);
      e += `<div class="row"><label>Type</label><select data-bfield="type">${types.map((t) => opt(t, t, bd.type)).join("")}</select></div>`;
      const bs = DE.beltSettings(bd);
      e += `<div class="row"><label>Name</label><input type="text" value="${esc(bd.proper || "")}" data-bfield="proper" placeholder="${esc(bd.designation || "")}"></div>`;
      e += `<div class="row"><label>Width</label><input type="range" min="0.3" max="2.5" step="0.05" value="${bs.width}" data-belt="width"><span>×${bs.width}</span></div>`;
      e += `<div class="row"><label>Density</label><input type="range" min="0.25" max="3" step="0.05" value="${bs.density}" data-belt="density"><span>×${bs.density}</span></div>`;
      e += `<div class="row"><label>Clumpiness</label><input type="range" min="0" max="2" step="0.05" value="${bs.clump}" data-belt="clump" title="0: even all round · 1: default · 2: tight clumps and empty stretches"><span>${bs.clump}</span></div>`;
      e += `<div class="hint">In the game: rocky or icy asteroids. Width and density are times the game's default belt; it's selectable there, with ore, rare ore and gas deposits rolled for its type.</div>`;
    } else {
      e += `<div class="row"><label>Type</label><input type="text" value="${esc(bd.type)}" data-bfield="type"></div>`;
    }
    e += `<div class="row"><label>Ring</label><input type="number" min="1" max="20" value="${bd.ring}" data-bnum="ring"><span class="n">heat ${DE.ringHeat(s, bd.ring)}</span></div>`;
    { const r = DE.realOf(s).bodies[bd.id];
      if (r && r.kind === "planet") e += `<div class="hint real">In the game: orbit ${DE.fmtDistance(r.a)} · a year of ${DE.fmtPeriod(r.period)} · radius ${fmtEarth(r.radius, r.radiusEarths)} · ${r.mass.toPrecision(2)} Earths' mass${r.moons.length ? "<br>Moons: " + r.moons.map((m, j) => `${esc(bd.numeral || "")}-${DE.letter(j)} ${DE.fmtDistance(m.a)} out, a month of ${DE.fmtPeriod(m.period)}`).join(" · ") : ""}</div>`;
      else if (r && r.kind === "belt") e += `<div class="hint real">In the game: orbit ${DE.fmtDistance(r.a)} · ${DE.fmtDistance(r.width)} wide (${DE.fmtDistance(r.a - r.width / 2)} to ${DE.fmtDistance(r.a + r.width / 2)})</div>`;
      else if (bd.kind === "cloud" || bd.kind === "structure") e += `<div class="hint real">Not in the game yet: ${bd.kind === "cloud" ? "clouds" : "structures"} aren't spawned.</div>`; }
    { const tl = DE.tiltOf(bd, bd.kind === "belt" ? "belt" : "planet");
      e += `<div class="row"><label>Inclination</label><input type="range" min="0" max="90" step="0.5" value="${tl.incl}" data-btilt="incl"><span>${tl.incl}°</span></div>`;
      e += `<div class="row"><label>Tilt direction</label><input type="range" min="0" max="359" step="1" value="${tl.node}" data-btilt="node" title="Where round the star the orbit rises above the plane"><span>${tl.node}°</span></div>`; }
    if (bd.kind !== "belt") { const be = DE.eccOf(bd, "planet");
      e += `<div class="row"><label>Eccentricity</label><input type="range" min="0" max="0.6" step="0.005" value="${be.ecc}" data-becc="ecc" title="0: a circle · higher: a longer ellipse, the star off-centre"><span>${be.ecc}</span></div>`;
      e += `<div class="row"><label>Periapsis</label><input type="range" min="0" max="359" step="1" value="${be.peri}" data-becc="peri" title="Where round the star the orbit comes closest"><span>${be.peri}°</span></div>`; }
    if (bd.kind !== "belt") e += `<div class="row"><label>Colony owner</label><select data-bfield="owner">${factionOptions(bd.owner || "")}</select></div>`;
    if (bd.kind === "planet" && bd.owner) e += `<div class="row"><label>Colony</label><span class="n" style="flex:1">${esc(colonySummary(bd))}</span><button data-colonyedit="body">Set up…</button></div>`;
    if (bd.kind === "planet") {
      const tset = new Set(bd.traits || []);
      e += `<div class="traits">` + Object.entries(DE.TRAITS).map(([g, list]) => `<h4>${g}</h4>` + list.map((t) => `<label><input type="checkbox" data-trait="${esc(t)}" ${tset.has(t) ? "checked" : ""}>${esc(t)}</label>`).join("")).join("") + `</div>`;
      e += discEditor(bd, s);
      e += `<div class="row" style="margin-top:8px"><label>Moons</label><button data-act="addmoon">+ Moon</button></div>`;
      (bd.moons || []).forEach((m, j) => {
        e += `<div class="row"><span class="n" style="width:24px">${bd.numeral || ""}-${DE.letter(j)}</span><input type="text" value="${esc(m.proper || "")}" placeholder="name" data-mfield="proper" data-mi="${j}" style="width:90px"><select data-mfield="type" data-mi="${j}">${DE.PLANET_TYPES.map((t) => opt(t.name, t.name, m.type)).join("")}</select><button class="icon danger" data-mdel="${j}">×</button></div>`;
        { const mt = DE.tiltOf(m, "moon", bd.id + ":m" + j); e += `<div class="row"><span class="n" style="width:24px"></span><label style="width:auto">Tilt</label><input type="range" min="0" max="90" step="1" value="${mt.incl}" data-mtilt="incl" data-mi="${j}" style="flex:1"><span>${mt.incl}°</span></div>`; }
        e += `<div class="row moon-owner"><span class="n" style="width:24px"></span><label style="width:auto">Colony owner</label><select data-mfield="owner" data-mi="${j}">${factionOptions(m.owner || "")}</select>${m.owner ? `<button data-colonyedit="${j}" title="${esc(colonySummary(m))}">Set up…</button>` : ""}</div>`;
      });
      e += `<div class="hint">Seed ${bd.seed || "-"}</div>`;
    }
    e += loreRow(bd.lore, "data-bfield=\"lore\"");
    e += `<textarea data-bfield="notes" placeholder="Notes">${esc(bd.notes || "")}</textarea>`;
    e += `<div class="btns"><button class="danger" data-act="delbody">Delete body</button></div>`;
    return e;
  }

  // ---- inspector events
  const insp = $("#inspector");
  insp.addEventListener("click", async (e) => {
    const t = e.target;
    const h3 = t.closest(".sec>h3"); if (h3) { const id = h3.parentElement.dataset.sec; S.closed[id] = !S.closed[id]; h3.parentElement.classList.toggle("closed"); return; }
    const it = t.closest("[data-pickfaction]"); if (it) { S.faction = it.dataset.pickfaction; renderInspector(); return; }
    const pp = t.closest("[data-pickpaint]"); if (pp) { S.sectorPaint = +pp.dataset.pickpaint; renderInspector(); return; }
    const ss = t.closest("[data-selsector]"); if (ss) { S.selSector = +ss.dataset.selsector; S.selected.clear(); if (S.tool === "sector") S.sectorPaint = S.selSector; const sec = DE.sectorById(S.p, S.selSector); if (sec && sec.centroid) { G.cam.x = (sec.centroid[0] + 0.5) * S.p.cell; G.cam.y = (sec.centroid[1] + 0.5) * S.p.cell; } renderInspector(); redraw(); return; }
    if (t.dataset.leye) { const L = DE.layerById(S.p, t.dataset.leye); L.visible = L.visible === false; markDirty(); bumpOwners(); renderInspector(); redraw(); return; }
    if (t.dataset.llock) { const L = DE.layerById(S.p, t.dataset.llock); L.locked = !L.locked; markDirty(); renderInspector(); return; }
    if (t.dataset.anchor) { S.anchor = t.dataset.anchor; renderInspector(); return; }
    const ly = t.closest("[data-layer]"); if (ly) { S.activeLayer = ly.dataset.layer; renderInspector(); updateStatus(); return; }
    const gs = t.closest("[data-gosys]"); if (gs) { const s = DE.systemById(S.p, gs.dataset.gosys); if (!s) return; if (e.detail >= 2) { openSystem(s.id); return; } S.selected = new Set([s.id]); S.selSector = null; G.cam.x = s.x; G.cam.y = s.y; G.cam.z = Math.max(G.cam.z, 0.8); renderInspector(); redraw(); return; }
    const th = t.closest("[data-seltheme]"); if (th) { S.selTheme = S.selTheme === th.dataset.seltheme ? null : th.dataset.seltheme; renderInspector(); return; }
    const sm = t.closest("[data-selmoon]"); if (sm) { const [id, j] = sm.dataset.selmoon.split("|"); S.selBody = id; S.selMoon = { body: id, mi: +j }; renderInspector(); redraw(); return; }
    const sb = t.closest("[data-selbody]"); if (sb) { S.selBody = sb.dataset.selbody; S.selMoon = null; renderInspector(); redraw(); return; }
    if (t.dataset.fdel != null) { const i = +t.dataset.fdel, f = S.p.factions[i]; if (!(await ask(`Remove faction "${f.name}"? Its systems become unclaimed.`, { ok: "Remove", danger: true }))) return; commit(); S.p.factions.splice(i, 1); S.p.systems.forEach((s) => { if (s.owner === f.id) s.owner = ""; }); S.p.timeline.keyframes.forEach((k) => { for (const id in k.changes || {}) if (k.changes[id] === f.id) k.changes[id] = ""; }); changed("owners"); renderInspector(); return; }
    if (t.dataset.nldel) { commit(); editNameLists((N) => { N[t.dataset.kind] = N[t.dataset.kind].filter((L) => L.id !== t.dataset.nldel); }); renderInspector(); return; }
    if (t.dataset.add) { addBody(t.dataset.add); return; }
    if (t.dataset.colonyedit != null) { const bd = sys().bodies.find((x) => x.id === S.selBody); if (!bd) return; const o = t.dataset.colonyedit === "body" ? bd : bd.moons[+t.dataset.colonyedit]; if (o) colonyDialog(o, o.designation || bd.designation || ""); return; }
    if (t.dataset.mdel != null) { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd.moons.splice(+t.dataset.mdel, 1); S.selMoon = null; DE.designate(sys()); renderInspector(); redraw(); return; }
    if (t.dataset.act === "openlore") { const inp = t.parentElement.querySelector("input"); openLore(inp ? inp.value : ""); return; }
    if (t.dataset.act) act(t.dataset.act);
  });
  function openLore(note) {
    note = (note || "").replace(/^\[\[|\]\]$/g, "").trim();
    if (!note) return toast("Type a note name first, e.g. Astrapolis v2");
    const url = "obsidian://open?vault=" + encodeURIComponent(S.p.vault || "Derelict Empires Obsidain") + "&file=" + encodeURIComponent(note);
    if (window.native && window.native.openExternal) window.native.openExternal(url); else window.open(url);
  }
  insp.addEventListener("dragstart", (e) => { const ly = e.target.closest("[data-layer]"); if (!ly) return; e.dataTransfer.setData("text/layer", ly.dataset.layer); e.dataTransfer.effectAllowed = "move"; });
  insp.addEventListener("dragover", (e) => { const ly = e.target.closest("[data-layer]"); if (!ly) return; e.preventDefault(); $$(".layer.dropabove,.layer.dropbelow").forEach((x) => x.classList.remove("dropabove", "dropbelow")); const r = ly.getBoundingClientRect(); ly.classList.add(e.clientY < r.top + r.height / 2 ? "dropabove" : "dropbelow"); });
  insp.addEventListener("drop", (e) => { const ly = e.target.closest("[data-layer]"); if (!ly) return; e.preventDefault(); const id = e.dataTransfer.getData("text/layer"); const r = ly.getBoundingClientRect(); moveLayerTo(id, ly.dataset.layer, e.clientY < r.top + r.height / 2); });
  insp.addEventListener("dragend", () => $$(".layer.dropabove,.layer.dropbelow").forEach((x) => x.classList.remove("dropabove", "dropbelow")));
  let typingCommitted = null;
  function commitOncePer(key) { if (typingCommitted !== key) { commit(); typingCommitted = key; } }
  insp.addEventListener("focusin", () => { typingCommitted = null; });
  insp.addEventListener("input", (e) => {
    const t = e.target, p = S.p, d = t.dataset;
    if (d.brush != null) { S.brush = +t.value; t.nextElementSibling.textContent = t.value; return; }
    if (d.sysfield) { const s = S.view === "system" ? sys() : DE.systemById(p, [...S.selected][0]); if (!s) return; commitOncePer("sf" + s.id + d.sysfield); s[d.sysfield] = t.value; if (d.sysfield === "name") DE.designate(s); redraw(); return; }
    if (d.fname != null) { commitOncePer("fn" + d.fname); p.factions[+d.fname].name = t.value; G.invalidate(); bumpOwners(); redraw(); return; }
    if (d.fcolor != null) { commitOncePer("fc" + d.fcolor); p.factions[+d.fcolor].color = t.value; bumpOwners(); redraw(); return; }
    if (d.tnum) { const th = p.themes.find((x) => x.id === S.selTheme); commitOncePer("tn" + d.tnum); th[d.tnum] = +t.value; t.nextElementSibling.textContent = (+t.value).toFixed(2); return; }
    if (d.tfield) { const th = p.themes.find((x) => x.id === S.selTheme); commitOncePer("tf" + d.tfield); th[d.tfield] = t.value; G.invalidate(["sector_sectors"]); redraw(); return; }
    if (d.lopacity != null) { const L = activeLayer(); commitOncePer("lo" + L.id); L.opacity = +t.value; t.nextElementSibling.textContent = Math.round(t.value * 100) + "%"; redraw(); return; }
    if (d.lfield === "name") { const L = activeLayer(); commitOncePer("ln" + L.id); L.name = t.value; return; }
    if (d.pfield) { commitOncePer("pf"); p[d.pfield] = t.value; updateTitle(); return; }
    if (d.nlshare != null) { commitOncePer("nls"); editNameLists((N) => { N.share = +t.value; }); t.nextElementSibling.textContent = Math.round(t.value * 100) + "%"; return; }
    if (d.cal) { commitOncePer("cal" + d.cal); p.calendar[d.cal] = t.value; renderTimeline(); return; }
    if (d.tlstartlabel != null) { commitOncePer("tsl"); p.timeline.startLabel = t.value; return; }

    if (d.secfield === "name") { const s = DE.sectorById(p, S.selSector); commitOncePer("sn"); s.name = t.value; delete s.listed; redraw(); return; }
    if (d.starnum) { const st = sys().stars[+S.selBody.split(":")[1]]; commitOncePer("st" + d.starnum); st[d.starnum] = +t.value; t.nextElementSibling.textContent = t.value; redraw(); return; }
    if (d.belt) { const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("bl" + bd.id + d.belt); bd[d.belt] = +t.value; t.nextElementSibling.textContent = (d.belt === "clump" ? "" : "×") + t.value; redraw(); return; }
    if (d.disc) {
      const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("ds" + bd.id + d.disc);
      const dc = DE.discOf(bd); dc[d.disc] = +t.value;
      // the edges push each other, so the disc always has some width
      if (d.disc === "inner") dc.outer = +Math.max(dc.outer, dc.inner + DE.DISC_GAP).toFixed(2);
      if (d.disc === "outer") dc.inner = +Math.min(dc.inner, dc.outer - DE.DISC_GAP).toFixed(2);
      bd.disc = dc;
      for (const k of ["inner", "outer", d.disc]) { const el = insp.querySelector(`[data-disc="${k}"]`); if (el !== t) el.value = dc[k]; el.nextElementSibling.textContent = discText(k, dc[k]); }
      insp.querySelector("[data-discreal]").textContent = discReal(bd, sys());
      redraw(); return;
    }
    if (d.btilt) { const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("bt" + bd.id + d.btilt); const tl = DE.tiltOf(bd, bd.kind === "belt" ? "belt" : "planet"); bd.incl = tl.incl; bd.node = tl.node; bd[d.btilt] = +t.value; t.nextElementSibling.textContent = t.value + "°"; redraw(); return; }
    if (d.becc) { const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("be" + bd.id + d.becc); const sh = DE.eccOf(bd, "planet"); bd.ecc = sh.ecc; bd.peri = sh.peri; bd[d.becc] = +t.value; t.nextElementSibling.textContent = t.value + (d.becc === "peri" ? "°" : ""); redraw(); return; }
    if (d.mecc) { const bd = sys().bodies.find((x) => x.id === S.selBody), m = bd.moons[+d.mi]; commitOncePer("me" + bd.id + d.mi + d.mecc); const sh = DE.eccOf(m, "moon", bd.id + ":m" + d.mi); m.ecc = sh.ecc; m.peri = sh.peri; m[d.mecc] = +t.value; t.nextElementSibling.textContent = t.value + (d.mecc === "peri" ? "°" : ""); redraw(); return; }
    if (d.mnum === "size") { const bd = sys().bodies.find((x) => x.id === S.selBody), m = bd.moons[+d.mi]; commitOncePer("ms" + bd.id + d.mi); m.size = +t.value; t.nextElementSibling.textContent = t.value; redraw(); return; }
    if (d.mangle != null) { const bd = sys().bodies.find((x) => x.id === S.selBody), m = bd.moons[+d.mi]; commitOncePer("ma" + bd.id + d.mi); m.angle = (+t.value * Math.PI) / 180; t.nextElementSibling.textContent = t.value + "°"; redraw(); return; }
    if (d.mtilt) { const bd = sys().bodies.find((x) => x.id === S.selBody), m = bd.moons[+d.mi]; commitOncePer("mt" + bd.id + d.mi); const tl = DE.tiltOf(m, "moon", bd.id + ":m" + d.mi); m.incl = tl.incl; m.node = tl.node; m[d.mtilt] = +t.value; t.nextElementSibling.textContent = t.value + "°"; redraw(); return; }
    if (d.bnum === "size") { const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("bs" + bd.id); bd.size = +t.value; t.nextElementSibling.textContent = t.value; redraw(); return; }
    if (d.bfield === "proper" || d.bfield === "notes" || d.bfield === "lore" || (d.bfield === "type" && t.tagName === "INPUT")) { const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("bf" + bd.id + d.bfield); bd[d.bfield] = t.value; if (d.bfield === "proper") delete bd.listed; DE.designate(sys()); redraw(); return; }
    if (d.mfield === "proper") { const bd = sys().bodies.find((x) => x.id === S.selBody); commitOncePer("mf" + bd.id + d.mi); bd.moons[+d.mi].proper = t.value; DE.designate(sys()); return; }
  });
  insp.addEventListener("change", (e) => {
    const t = e.target, p = S.p, d = t.dataset;
    if (d.sysowner != null) { const s = S.view === "system" ? sys() : DE.systemById(p, [...S.selected][0]); commit(); setOwner(s, t.value); bumpOwners(); redraw(); renderInspector(); return; }
    if (d.multiowner != null) { if (t.value === "__") return; commit(); for (const id of S.selected) setOwner(DE.systemById(p, id), t.value); bumpOwners(); redraw(); renderInspector(); return; }
    if (d.sysbool) { const s = S.view === "system" ? sys() : DE.systemById(p, [...S.selected][0]); commit(); s[d.sysbool] = t.checked; redraw(); return; }
    if (d.sysnum) { const s = sys(); commit(); s[d.sysnum] = +t.value; redraw(); renderInspector(); return; }
    if (d.nlon) { commit(); editNameLists((N) => { N[d.kind].find((L) => L.id === d.nlon).on = t.checked; }); renderInspector(); return; }
    if (d.nlmix != null) { commit(); editNameLists((N) => { N.mix = t.value; }); return; }
    if (d.nlshare != null) { renderInspector(); return; }
    if (d.vtog) { V[d.vtog] = t.checked; redraw(); return; }
    if (d.vspacing != null) { V.spacing = t.checked ? "eve" : "even"; redraw(); return; }
    if (d.addmode != null) { S.addMode = t.value; return; }
    if (d.lblend != null) { const L = activeLayer(); commit(); L.blend = t.value; redraw(); return; }
    if (d.limg) { const L = activeLayer(); commit(); const v = +t.value * S.p.cell; if (d.limg === "w") { const ar = L.h / L.w; L.w = Math.max(S.p.cell * 0.5, v); L.h = L.w * ar; } else L[d.limg] = v; redraw(); return; }
    if (d.lfield === "name") { renderInspector(); return; }
    if (d.secfield === "kind" || d.secfield === "theme") { const s = DE.sectorById(p, S.selSector); commit(); s[d.secfield] = t.value; changed(["sector", "sborder"]); renderInspector(); return; }
    if (d.tlstart != null) { commit(); p.timeline.startDate = t.value === "" ? null : +t.value; renderTimeline(); return; }
    if (d.starfield === "type") { const st = sys().stars[+S.selBody.split(":")[1]]; commit(); st.type = +t.value; if (+S.selBody.split(":")[1] === 0) sys().baseHeat = DE.starType(st.type).heat; renderInspector(); redraw(); changed(); return; }
    if (d.bfield === "type" || d.bfield === "owner") { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd[d.bfield] = t.value; DE.designate(sys()); renderInspector(); redraw(); return; }
    if (d.discon != null) { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); if (t.checked) bd.disc = DE.newDisc(bd, DE.ringHeat(sys(), bd.ring)); else delete bd.disc; renderInspector(); redraw(); return; }
    if (d.disctype != null) { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd.disc = Object.assign(DE.discOf(bd), { type: t.value }); redraw(); return; }
    if (d.bbool) { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd[d.bbool] = t.checked; redraw(); return; }
    if (d.bnum === "ring") { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd.ring = DE.clamp(+t.value, 1, 20); if (bd.ring > (sys().rings || 0)) sys().rings = bd.ring; DE.designate(sys()); renderInspector(); redraw(); return; }
    if (d.mtrait) { const bd = sys().bodies.find((x) => x.id === S.selBody), m = bd.moons[+d.mi]; commit(); const set = new Set(m.traits || []); t.checked ? set.add(d.mtrait) : set.delete(d.mtrait); m.traits = [...set]; return; }
    if (d.trait) { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); const set = new Set(bd.traits || []); t.checked ? set.add(d.trait) : set.delete(d.trait); bd.traits = [...set]; return; }
    if (d.mfield === "type") { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd.moons[+d.mi].type = t.value; renderInspector(); redraw(); return; }
    if (d.mfield === "owner") { const bd = sys().bodies.find((x) => x.id === S.selBody), m = bd.moons[+d.mi]; commit(); if (t.value) m.owner = t.value; else delete m.owner; renderInspector(); redraw(); return; }
    if (d.fname != null || d.fcolor != null || d.sysfield === "name") renderInspector();
  });

  function addBody(kind) {
    const s = sys(); commit();
    const used = new Set(s.bodies.filter((b) => b.kind !== "structure").map((b) => b.ring));
    let ring = 1; while (used.has(ring)) ring++;
    if (ring > (s.rings || 0)) s.rings = ring;
    const rng = DE.RNG(Math.random() * 1e9), names = DE.NameGen(rng);
    const sec = DE.sectorOf(S.p, s), theme = DE.themeById(S.p, sec ? sec.theme : "frontier");
    if (kind === "planet") DE.useNameLists(names, S.p, sec ? sec.id : 0);
    let b;
    if (kind === "star") { if (s.stars.length >= 4) return toast("Max 4 stars"); s.stars.push({ type: 1, scale: 0.6 }); S.selBody = "star:" + (s.stars.length - 1); }
    else {
      if (kind === "planet") b = DE.genPlanet(ring, DE.ringHeat(s, ring), theme, rng, names);
      else if (kind === "belt") b = { id: DE.uid("B"), kind: "belt", ring, angle: 0, type: DE.ringHeat(s, ring) <= 2 ? "Ice Field" : "Asteroid Belt", traits: [] };
      else if (kind === "cloud") b = { id: DE.uid("B"), kind: "cloud", ring, angle: Math.random() * 6.28, type: "Gas Cloud", traits: [] };
      else b = { id: DE.uid("B"), kind: "structure", ring: Math.max(1, ring - 1), angle: Math.random() * 6.28, type: DE.STRUCTURE_TYPES[0], traits: [], derelict: false };
      s.bodies.push(b); S.selBody = b.id;
    }
    DE.tiltSystem(s, "fill"); DE.eccSystem(s, "fill");
    DE.designate(s); renderInspector(); redraw();
  }

  // ======================= actions =======================
  async function act(a) {
    closeMenus();
    const p = S.p;
    switch (a) {
      case "new": if (!(await confirmDiscard())) return; {
        const np = DE.newProject({ name: "Untitled Galaxy" }); np.factions = p.factions; np.themes = p.themes; np.vault = p.vault; np.nameLists = p.nameLists;
        np.density = new Float32Array(np.gw * np.gh);
        np.sectors.push({ id: 0, name: "Core Worlds", kind: "core", theme: "core", seed: [np.gw / 2, np.gh / 2], layer: "L-core" });
        H.clear(); setProject(np); S.sectorPaint = 0; S.selSector = 0; setTool("sector"); S.brush = 3;
        S.activeLayer = "L-core"; G.frame(np, W, Hh); renderInspector(); redraw();
        toast("Empty map: paint your Core region, then place systems with A", 4500);
      } break;
      case "open": return openFile();
      case "save": return saveFile(false);
      case "saveas": return saveFile(true);
      case "recover": try { const m = DE.io.readAutosave(); if (!m) return toast("No autosave found"); if (!(await confirmDiscard())) return; H.clear(); setProject(m); toast("Autosave restored"); } catch (err) { ask("Could not restore: " + err.message, { alert: true }); } break;
      case "generate": return genDialog();
      case "regen": {
        if (!p.sectors.length) return toast("Generate a galaxy first");
        if (!(await ask("Regenerate all Oblivion sectors?\n\nThe galaxy is re-centred on your Core and the Oblivion grows outward from the Core's border with a new seed. Core sectors, locked systems and every layer other than Oblivion are kept.", { ok: "Regenerate" }))) return;
        commit(); const o = genOpts(); o.seed = Math.floor(Math.random() * 1e9); o.gw = p.gw; o.gh = p.gh;
        if (o.shape === "image") o.shape = "spiral"; // the mask image isn't stored in the map file
        DE.regenerateOblivion(p, o); p.genOptions = Object.assign({}, o);
        S.selected.clear(); S.selSector = null; changed("all"); renderAll(); toast("Oblivion regenerated (seed " + o.seed + ")"); break;
      }
      case "relanes": commit(); { const o = genOpts(); o.seed = Math.floor(Math.random() * 1e9); DE.genLanes(p, o, false); } redraw(); toast(p.lanes.length + " lanes"); break;
      case "reempires": commit(); { const o = genOpts(); o.seed = Math.floor(Math.random() * 1e9); DE.seedEmpires(p, o); } changed("owners"); renderInspector(); break;
      case "undo": { const r = H.undo(p); if (r) { keepUi(r); toast("Undo"); } break; }
      case "redo": { const r = H.redo(p); if (r) { keepUi(r); toast("Redo"); } break; }
      case "frame": if (S.view === "galaxy") { G.frame(p, W, Hh); redraw(); } break;
      case "backdrop": return addImageLayer();

      case "png": return exportPNG(false);
      case "pngfull": return exportPNG(true);
      case "record": return recordDialog();
      case "ue5": return exportUE5();
      case "sectormap": return exportSectorMap();
      case "maskmap": return exportMask();
      case "opensys": { const id = [...S.selected][0]; if (id) openSystem(id); break; }
      case "back": closeSystem(); break;
      case "selplanet": S.selMoon = null; renderInspector(); redraw(); break;
      case "viewtop": V.topDown(V.cam.pitch < 89); renderInspector(); redraw(); break;
      case "viewreset": V.resetCam(); renderInspector(); redraw(); break;
      case "vmode-map": case "vmode-log": case "vmode-true": V.mode = a.slice(6); V.resetCam(); renderInspector(); redraw(); break;
      case "tiltreroll": { const s = sys(); if (!s) return; commit(); DE.tiltSystem(s, "reroll"); renderInspector(); redraw(); break; }
      case "tiltflat": { const s = sys(); if (!s) return; commit(); DE.tiltSystem(s, "flat"); renderInspector(); redraw(); break; }
      case "eccreroll": { const s = sys(); if (!s) return; commit(); DE.eccSystem(s, "reroll"); renderInspector(); redraw(); break; }
      case "ecccircle": { const s = sys(); if (!s) return; commit(); DE.eccSystem(s, "circular"); renderInspector(); redraw(); break; }
      case "survsel": case "unsurvsel": {
        const on = a === "survsel", list = [...S.selected].map((id) => DE.systemById(p, id)).filter(Boolean);
        if (!list.length) return;
        commit(); list.forEach((x) => { if (on) x.surveyed = true; else delete x.surveyed; });
        redraw(); renderInspector(); toast(`${list.length} system${list.length > 1 ? "s" : ""} marked ${on ? "surveyed" : "unsurveyed"}`); break;
      }
      case "delsel": if (S.view === "galaxy" && S.selected.size) { commit(); deleteSystems([...S.selected]); } break;
      case "regensys": {
        const s = S.view === "system" ? sys() : DE.systemById(p, [...S.selected][0]); if (!s) return;
        commit(); const rng = DE.RNG(Math.random() * 1e9), sec = DE.sectorOf(p, s);
        DE.genSystemContents(s, DE.themeById(p, sec ? sec.theme : "frontier"), rng, DE.useNameLists(DE.NameGen(rng), p, sec ? sec.id : 0)); S.selBody = null; renderInspector(); redraw(); break;
      }
      case "addfaction": commit(); p.factions.push({ id: DE.uid("F"), name: "New Faction", color: "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0") }); renderInspector(); break;
      case "nladdp": return addNameFiles("planets");
      case "nladds": return addNameFiles("sectors");
      case "nlrenp": return renameFromLists("planets");
      case "nlrens": return renameFromLists("sectors");
      case "addtheme": commit(); { const id = DE.uid("T"); p.themes.push({ id, name: "New Theme", color: "#7a8ab0", density: 0.3, despoiled: 0.2, ruins: 0.2, structures: 0.3, lanes: 0.8, desc: "" }); S.selTheme = id; } renderInspector(); break;
      case "newsector": { commit(); const id = Math.max(-1, ...p.sectors.map((s) => s.id)) + 1; p.sectors.push({ id, name: DE.NameGen(DE.RNG(Math.random() * 1e9), new Set(p.sectors.map((s) => s.name))).sector(), kind: "core", theme: "core", seed: [0, 0], layer: targetContentLayer().id }); { const book = DE.NameBook(p, "sectors"); if (book) book.sector(p.sectors[p.sectors.length - 1]); } S.sectorPaint = id; S.selSector = id; renderInspector(); toast("New Core sector — paint it onto the map"); break; }
      case "secselect": S.selected = new Set(p.systems.filter((s) => DE.sectorIdAt(p, s.x, s.y) === S.selSector).map((s) => s.id)); renderInspector(); redraw(); break;
      case "secfill": commit(); p.systems.forEach((s) => { if (DE.sectorIdAt(p, s.x, s.y) === S.selSector) setOwner(s, S.faction); }); bumpOwners(); redraw(); renderInspector(); break;
      case "secregen": {
        const sec = DE.sectorById(p, S.selSector); if (!sec) return; commit();
        const ids = p.systems.filter((s) => DE.sectorIdAt(p, s.x, s.y) === sec.id && !s.locked).map((s) => s.id);
        deleteSystems(ids); const o = genOpts(); o.seed = Math.floor(Math.random() * 1e9);
        DE.genSystems(p, o, new Set([sec.id])); DE.genLanes(p, o, true); changed("owners"); renderInspector(); break;
      }
      case "secdel": {
        const sec = DE.sectorById(p, S.selSector); if (!sec || !(await ask(`Delete sector "${sec.name}"? Its cells become void (systems are kept).`, { ok: "Delete", danger: true }))) return;
        commit(); for (let i = 0; i < p.cells.length; i++) if (p.cells[i] === sec.id) p.cells[i] = -1; p.sectors = p.sectors.filter((s) => s !== sec); S.selSector = null;
        changed("all"); renderInspector(); break;
      }
      case "delstar": { const s = sys(); commit(); s.stars.splice(+S.selBody.split(":")[1], 1); S.selBody = null; DE.designate(s); renderInspector(); redraw(); break; }
      case "delbody": { const s = sys(); commit(); s.bodies = s.bodies.filter((b) => b.id !== S.selBody); S.selBody = null; DE.designate(s); renderInspector(); redraw(); break; }
      case "addmoon": { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd.moons = bd.moons || []; bd.moons.push({ id: DE.uid("M"), type: "Barren", size: 0.25, proper: "", traits: [], angle: Math.random() * 6.28 }); DE.tiltSystem(sys(), "fill"); DE.eccSystem(sys(), "fill"); DE.designate(sys()); renderInspector(); redraw(); break; }
      case "kfadd": addKeyframe(); break;
      case "explorer": toggleExplorer(); break;
      case "toolbounds": setTool("bounds"); G.frame(p, W, Hh, 0.25); redraw(); break;
      case "boundsapply": {
        const nw = Math.max(4, +$("#bW").value || p.gw), nh = Math.max(4, +$("#bH").value || p.gh), a = S.anchor;
        const ox = a.includes("w") ? 0 : a.includes("e") ? nw - p.gw : Math.floor((nw - p.gw) / 2);
        const oy = a.startsWith("n") ? 0 : a.startsWith("s") ? nh - p.gh : Math.floor((nh - p.gh) / 2);
        applyResize(nw, nh, ox, oy); break;
      }
      case "boundsfit": fitBoundsToContent(2); break;
      case "fitgalaxy": return fitGalaxyToBounds();
      case "hyperborea": return hyperboreaDialog();
      case "laddc": { commit(); const L = { id: DE.uid("L"), name: "Layer " + (p.layers.filter((x) => x.kind === "content").length + 1), kind: "content", visible: true, opacity: 1 };
        const ai = p.layers.findIndex((x) => x.id === S.activeLayer); p.layers.splice(ai < 0 ? p.layers.length - 1 : ai + 1, 0, L); S.activeLayer = L.id; renderInspector(); redraw(); break; }
      case "laddi": return addImageLayer(false);
      case "lreplace": return addImageLayer(true);
      case "lup": case "ldown": { const i = p.layers.findIndex((x) => x.id === S.activeLayer), j = i + (a === "lup" ? 1 : -1); if (i < 0 || j < 0 || j >= p.layers.length) return; commit(); [p.layers[i], p.layers[j]] = [p.layers[j], p.layers[i]]; renderInspector(); redraw(); break; }
      case "lmerge": {
        const i = p.layers.findIndex((x) => x.id === S.activeLayer), A = p.layers[i];
        if (!A || A.kind !== "content") return toast("Only content layers can be merged");
        let j = i - 1; while (j >= 0 && p.layers[j].kind !== "content") j--;
        if (j < 0) return toast("No content layer below to merge into");
        const B = p.layers[j]; commit();
        p.systems.forEach((x) => { if (x.layer === A.id) x.layer = B.id; }); p.sectors.forEach((x) => { if (x.layer === A.id) x.layer = B.id; });
        p.layers.splice(i, 1); S.activeLayer = B.id; changed("all"); renderInspector(); toast(`Merged into ${B.name}`); break;
      }
      case "ldel": {
        const A = activeLayer(); if (!A) return;
        if (A.kind === "fx") return toast("Effect layers can be hidden but not deleted");
        const nsys = p.systems.filter((x) => x.layer === A.id), nsec = p.sectors.filter((x) => x.layer === A.id);
        if (!(await ask(`Delete layer "${A.name}"` + (A.kind === "content" ? ` with its ${nsys.length} systems and ${nsec.length} sectors?` : "?"), { ok: "Delete", danger: true }))) return;
        commit();
        if (A.kind === "content") { const ids = new Set(nsec.map((x) => x.id)); for (let i = 0; i < p.cells.length; i++) if (ids.has(p.cells[i])) p.cells[i] = -1; p.sectors = p.sectors.filter((x) => !ids.has(x.id)); deleteSystems(nsys.map((x) => x.id)); }
        p.layers = p.layers.filter((x) => x !== A); S.activeLayer = (p.layers.find((x) => x.kind === "content") || p.layers[0]).id;
        changed("all"); renderInspector(); break;
      }
      case "lfit": case "lstretch": { const A = activeLayer(); if (!A || A.kind !== "image" || !A._img) return; commit(); const W2 = DE.worldW(p), H2 = DE.worldH(p);
        if (a === "lstretch") Object.assign(A, { x: 0, y: 0, w: W2, h: H2 }); else { const sc = Math.min(W2 / A._img.width, H2 / A._img.height); Object.assign(A, { w: A._img.width * sc, h: A._img.height * sc, x: (W2 - A._img.width * sc) / 2, y: (H2 - A._img.height * sc) / 2 }); }
        redraw(); renderInspector(); break; }
      case "ltosel": { const A = activeLayer(); if (!A || A.kind !== "content") return toast("Pick a content layer"); commit(); for (const id of S.selected) { const x = DE.systemById(p, id); if (x) x.layer = A.id; } changed("all"); renderInspector(); toast(`Moved ${S.selected.size} systems to ${A.name}`); break; }
      case "lselect": { const A = activeLayer(); S.selected = new Set(p.systems.filter((x) => x.layer === A.id).map((x) => x.id)); setTool("select"); redraw(); break; }
      case "clearbodies": { const s = sys(); if (!s || !s.bodies.length || !(await ask("Remove every planet, belt and structure from " + s.name + "?", { ok: "Clear", danger: true }))) return; commit(); s.bodies = []; S.selBody = null; DE.designate(s); renderInspector(); redraw(); break; }
      case "corelockall": { commit(); const core = new Set(p.sectors.filter((x) => x.kind === "core").map((x) => x.id)); let n = 0; p.systems.forEach((s) => { if (core.has(DE.sectorIdAt(p, s.x, s.y)) || s.handcrafted) { s.locked = true; n++; } }); redraw(); renderInspector(); toast(n + " Core systems locked"); break; }

      case "kfdel": { const kf = p.timeline.keyframes.find((k) => k.id === S.editKf); if (!kf) return; commit(); p.timeline.keyframes = p.timeline.keyframes.filter((k) => k !== kf); S.editKf = null; bumpOwners(); renderTimeline(); renderInspector(); redraw(); break; }
      case "kfdup": { // carry this keyframe's full state forward as a new keyframe
        const kf = p.timeline.keyframes.find((k) => k.id === S.editKf); if (!kf) return; addKeyframe(kf.date + 1); break; }
    }
  }
  function keepUi(np) {
    const view = S.view, sid = S.sysId, sel = new Set(S.selected), cam = Object.assign({}, G.cam), ek = S.editKf, sb = S.selBody, path = S.path;
    loadLayerImages(np, S.p);
    S.p = np; S.path = path;
    if (!DE.layerById(np, S.activeLayer)) S.activeLayer = DE.roleLayer(np, "core").id;
    S.selected = new Set([...sel].filter((id) => DE.systemById(np, id)));
    S.editKf = np.timeline.keyframes.find((k) => k.id === ek) ? ek : null;
    if (view === "system" && DE.systemById(np, sid)) { S.view = "system"; S.sysId = sid; S.selBody = sb; } else { S.view = "galaxy"; }
    Object.assign(G.cam, cam); DE.cleanupSectors(np);
    changed("all"); markDirty(); renderAll();
  }
  async function confirmDiscard() { return !S.dirty || (await ask("Discard unsaved changes?", { ok: "Discard", danger: true })); }

  // ---------- file ----------
  async function openFile() {
    if (!(await confirmDiscard())) return;
    try {
      const f = await DE.io.openText(".json,.demap", [{ name: "Derelict Empires map", extensions: ["demap", "json"] }]);
      if (!f) return;
      const p = DE.deserialize(f.text); H.clear(); setProject(p, f.path); toast("Opened " + (f.name || f.path));
    } catch (err) { ask("Could not open file: " + err.message, { alert: true }); }
  }
  async function saveFile(as) {
    const text = DE.serialize(S.p);
    const name = (S.p.name || "galaxy").replace(/[^\w\- ]+/g, "") + ".demap";
    const path = await DE.io.saveText(text, name, as ? null : S.path, [{ name: "Derelict Empires map", extensions: ["demap"] }]);
    if (!path) return;
    if (DE.io.native) S.path = path;
    S.dirty = false; updateTitle(); if (window.native && window.native.setDirty) window.native.setDirty(false);
    toast("Saved " + (typeof path === "string" ? path.split(/[\\/]/).pop() : ""));
  }
  let autosaving = false, autosaveFailed = false;
  async function autosave() {
    if (!S.autosaveDirty || !S.p || autosaving) return;
    autosaving = true; S.autosaveDirty = false;
    try { await DE.io.autosave(DE.serialize(S.p)); autosaveFailed = false; }
    catch (e) {
      S.autosaveDirty = true; // tried again next time
      if (!autosaveFailed) toast(`Autosave failed (${e.message}). Save with Ctrl+S.`, 8000);
      autosaveFailed = true;
    }
    autosaving = false;
  }
  setInterval(autosave, 15000);

  // ---------- exports ----------
  function canvasToBlob(c) { return new Promise((res) => c.toBlob(res, "image/png")); }
  async function exportPNG(full) {
    const p = S.p, c = document.createElement("canvas");
    let w, h, cam;
    if (full) { const a = p.gw / p.gh; w = a >= 1 ? 4096 : Math.round(4096 * a); h = a >= 1 ? Math.round(4096 / a) : 4096; cam = G.fitCam(p, w, h, 0.03); }
    else { w = Math.round(W * 2); h = Math.round(Hh * 2); cam = { x: G.cam.x, y: G.cam.y, z: G.cam.z * 2 }; }
    c.width = w; c.height = h; const cx = c.getContext("2d");
    if (S.view === "system") { cx.scale(2, 2); V.render(cx, W, Hh, p, sys(), { selected: null }); }
    else { const idx = editIdx(); G.render(cx, w, h, p, { cam, owners: ownersNow(), ownersKey: idx + ":" + S.ownVer, coreRim: true }); }
    await DE.io.saveBlob(await canvasToBlob(c), (p.name || "galaxy") + (S.view === "system" ? "_" + sys().name : "") + ".png", [{ name: "PNG image", extensions: ["png"] }]);
    toast("PNG exported");
  }
  function gUId(prefix, name, n) { return prefix + "-" + String(name).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") + "-" + String(n).padStart(4, "0"); }
  async function exportUE5() {
    const p = S.p, counter = new Map(); const next = (k) => { counter.set(k, (counter.get(k) || 0) + 1); return counter.get(k); };
    const fIdx = new Map(p.factions.map((f, i) => [f.id, i]));
    const sysG = new Map();
    p.systems.forEach((s) => sysG.set(s.id, gUId("SYSTEM", s.name, next("S" + s.name))));
    const out = {
      schemaVersion: 1, exporter: "Derelict Empires Cartographer",
      galaxy: { name: p.name, seed: p.seed, gridWidth: p.gw, gridHeight: p.gh, cellSize: p.cell, worldWidth: DE.worldW(p), worldHeight: DE.worldH(p) },
      factions: p.factions.map((f, i) => ({ owner_country_id: i, id: f.id, name: f.name, color: f.color })),
      themes: p.themes.map((t) => ({ id: t.id, name: t.name, color: t.color, density: t.density, despoiled: t.despoiled, ruins: t.ruins, structures: t.structures, lanes: t.lanes, description: t.desc })),
      layers: p.layers.filter((L) => L.kind === "content").map((L) => ({ id: L.id, name: L.name, role: L.role || "" })),
      sectors: p.sectors.map((s) => ({ sectorId: s.id, layer: s.layer, gUId: "SECTOR-" + String(s.id).padStart(4, "0"), name: s.name, kind: s.kind === "core" ? "Core" : "Oblivion", isStatic: s.kind === "core", theme: DE.themeById(p, s.theme).name, themeId: s.theme, chunkId: s.centroid ? Math.round(s.centroid[0]) + "," + Math.round(s.centroid[1]) : "", cellCount: s.cellCount || 0 })),
      systems: p.systems.map((s) => {
        DE.designate(s);
        const sec = DE.sectorOf(p, s);
        return {
          gUId: sysG.get(s.id), system_Name: s.name, layer: s.layer, sectorId: sec ? sec.id : -1, sectorKind: sec ? (sec.kind === "core" ? "Core" : "Oblivion") : "None",
          position: { x: +s.x.toFixed(2), y: +s.y.toFixed(2) }, gridCell: { x: Math.floor(s.x / p.cell), y: Math.floor(s.y / p.cell) },
          owner_country_id: fIdx.has(s.owner) ? fIdx.get(s.owner) : -1, capital: !!s.capital, surveyed: !!s.surveyed, locked: !!s.locked, handcrafted: !!s.handcrafted || (sec ? sec.kind === "core" : false), loreNote: s.lore || "", seed: s.seed || 0, baseHeat: s.baseHeat, rings: s.rings, notes: s.notes || "",
          stars: s.stars.map((st) => ({ designation: st.designation, typeId: st.type, type: DE.starType(st.type).name, scale: st.scale })),
          bodies: s.bodies.map((b) => {
            const tl = DE.tiltOf(b, b.kind === "belt" ? "belt" : "planet");
            const sh = DE.eccOf(b, b.kind === "belt" ? "belt" : "planet");
            const base = { kind: b.kind, ring: b.ring, ringHeat: DE.ringHeat(s, b.ring), angle: +b.angle.toFixed(3), inclination: tl.incl, ascendingNode: tl.node, eccentricity: sh.ecc, periapsis: sh.peri, designation: b.designation, type: b.type, notes: b.notes || "", loreNote: b.lore || "",
              owner_country_id: fIdx.has(b.owner) ? fIdx.get(b.owner) : -1 };
            if (b.kind === "planet") Object.assign(base, {
              planetData: { planet_Display_Name: b.designation, planet_Name: b.proper || b.designation, gUId: gUId("PLANET", b.designation, next("P" + b.designation)), seed: b.seed || 0, type: b.type, planetClass: DE.planetType(b.type).cls, scale: b.size, environmental_Conditions: b.traits || [], planet_Amount_Of_Traits: (b.traits || []).length, resource_Deposits: [], mesh: "None", material: "None" },
              colony: b.colony || null,
              disc: ((dc) => dc && { type: dc.type, innerRadius: dc.inner, outerRadius: dc.outer, density: dc.density, clump: dc.clump, inclination: dc.incl, ascendingNode: dc.node })(DE.discOf(b)),
              moons: (b.moons || []).map((m, j) => ({ inclination: DE.tiltOf(m, "moon", b.id + ":m" + j).incl, ascendingNode: DE.tiltOf(m, "moon", b.id + ":m" + j).node, eccentricity: DE.eccOf(m, "moon", b.id + ":m" + j).ecc, periapsis: DE.eccOf(m, "moon", b.id + ":m" + j).peri, angle: +(m.angle || 0).toFixed(3), colony: m.colony || null, owner_country_id: fIdx.has(m.owner) ? fIdx.get(m.owner) : -1, planet_Display_Name: m.designation, planet_Name: m.proper || m.designation, gUId: gUId("MOON", m.designation, next("M" + m.designation)), type: m.type, scale: m.size, environmental_Conditions: m.traits || [] })) });
            if (b.kind === "structure") base.derelict = !!b.derelict;
            if (b.kind === "belt") Object.assign(base, DE.beltSettings(b));
            return base;
          }),
        };
      }),
      lanes: p.lanes.map(([a, b]) => ({ a: sysG.get(a), b: sysG.get(b) })),
      timeline: DE.sortedKeyframes(p).map((k) => ({ date: k.date, label: k.label, changes: Object.entries(k.changes || {}).map(([id, f]) => ({ system: sysG.get(id), owner_country_id: fIdx.has(f) ? fIdx.get(f) : -1 })) })),
    };
    await DE.io.saveText(JSON.stringify(out, null, "\t"), (p.name || "galaxy").replace(/[^\w\- ]+/g, "") + "_UE5.json", null, [{ name: "JSON", extensions: ["json"] }]);
    toast("UE5 galaxy data exported");
  }
  async function exportSectorMap() {
    const p = S.p, c = document.createElement("canvas"); c.width = p.gw; c.height = p.gh;
    const cx = c.getContext("2d"), img = cx.createImageData(p.gw, p.gh);
    const kind = new Map(p.sectors.map((s) => [s.id, s.kind]));
    for (let i = 0; i < p.gw * p.gh; i++) { const id = p.cells[i]; if (id < 0) { img.data[i * 4 + 3] = 255; continue; } const v = id + 1;
      img.data[i * 4] = v & 255; img.data[i * 4 + 1] = (v >> 8) & 255; img.data[i * 4 + 2] = kind.get(id) === "core" ? 255 : 0; img.data[i * 4 + 3] = 255; }
    cx.putImageData(img, 0, 0);
    await DE.io.saveBlob(await canvasToBlob(c), (p.name || "galaxy") + "_sector_ids.png", [{ name: "PNG image", extensions: ["png"] }]);
    toast("Sector ID map: 1 px per chunk. R+G·256 = sectorId+1, B=255 for Core");
  }
  async function exportMask() {
    const p = S.p, N = p.gw, SC = 8, c = document.createElement("canvas"); c.width = p.gw * SC; c.height = p.gh * SC;
    const cx = c.getContext("2d"); cx.fillStyle = "#000"; cx.fillRect(0, 0, c.width, c.height);
    const kind = new Map(p.sectors.map((s) => [s.id, s.kind]));
    for (let i = 0; i < p.gw * p.gh; i++) { const id = p.cells[i]; if (id < 0) continue; cx.fillStyle = kind.get(id) === "core" ? "#ffffff" : "#808080"; cx.fillRect((i % N) * SC, ((i / N) | 0) * SC, SC, SC); }
    await DE.io.saveBlob(await canvasToBlob(c), (p.name || "galaxy") + "_core_oblivion_mask.png", [{ name: "PNG image", extensions: ["png"] }]);
    toast("Mask: white = Core, grey = Oblivion, black = void");
  }

  // ---------- colony setup (a planet's or moon's "colony" block; the game's Galaxy/MapColonies reads it) ----------
  // { capital, level (0: automatic), buildings: [{ building, count }] (empty: automatic) }. No block: all automatic.
  // radii for the real-scale readouts
  function fmtEarth(m, earths) { return Math.round(m / 1000).toLocaleString("en-US") + " km (" + earths.toFixed(earths < 1 ? 2 : 1) + " Earth" + (Math.abs(earths - 1) < 0.005 ? "" : "s") + ")"; }
  function fmtSun(m) { const suns = m / 6.957e8; return (m >= 1e9 ? (m / 1e9).toPrecision(3) + " million km" : Math.round(m / 1000).toLocaleString("en-US") + " km") + " (" + (suns >= 0.01 ? suns.toPrecision(3) : suns.toExponential(1)) + " suns)"; }
  function colonySummary(o) {
    const c = o && o.colony;
    if (!c) return "Automatic setup";
    const n = (c.buildings || []).reduce((a, b) => a + (b.count || 0), 0);
    return [c.capital ? "Capital" : "", c.level ? "PAI level " + c.level : "Automatic population", n ? n + " buildings" : "Automatic buildings"].filter(Boolean).join(" · ");
  }
  async function colonyDialog(o, title) {
    const N = window.native, p = S.p;
    const dir = localStorage.getItem("de_hb_project") || (N && N.hbGuess ? await N.hbGuess() : "");
    const data = N && N.hbColonyData && dir ? await N.hbColonyData(dir) : { error: "The colony editor reads the buildings from the game project: needs the desktop app and a project (Export → Hyperborea level)." };
    const buildings = data.buildings || [], pai = data.pai || [];
    const c = JSON.parse(JSON.stringify(o.colony || { capital: false, level: 0, buildings: [] }));
    c.buildings = c.buildings || [];
    let autoBuildings = !c.buildings.length;
    const nameCount = new Map(); for (const b of buildings) nameCount.set(b.name, (nameCount.get(b.name) || 0) + 1);
    const label = (b) => `${b.name}${nameCount.get(b.name) > 1 ? " (" + b.file.replace(/_/g, " ") + ")" : ""} · T${b.tier} · ${b.labor} pop${b.labor === 1 ? "" : "s"}${b.upkeep ? " · " + b.upkeep + " cr/mo" : ""}`;
    const byPath = new Map(buildings.map((b) => [b.path, b]));
    modal(`<h2>Colony — ${esc(title)}</h2><div class="content" id="cdBody"></div><div class="foot"><button id="cdClear" class="danger" style="margin-right:auto">Clear (all automatic)</button><button data-close>Cancel</button><button class="primary" id="cdSave">Save</button></div>`);
    const body = $("#cdBody");
    const render = () => {
      let h = data.error ? `<div class="hint warn">${esc(data.error)}</div>` : "";
      h += `<div class="row"><label>Capital</label><input type="checkbox" id="cdCap" ${c.capital ? "checked" : ""}><span class="hint" style="margin-left:6px">the faction's capital (one per faction); with automatic buildings it gets a Research Center</span></div>`;
      const lv = pai.length ? pai : Array.from({ length: 20 }, (_, i) => ({ level: i + 1, pops: 0, description: "" }));
      h += `<div class="row"><label>Population</label><select id="cdLevel">${opt(0, "Automatic — as large as its farmland can feed", c.level || 0)}${lv.map((l) => opt(l.level, `PAI level ${l.level}${l.pops ? " · " + l.pops + (l.pops === 1 ? " pop" : " pops") : ""}`, c.level || 0)).join("")}</select></div>`;
      const L = lv.find((l) => l.level === c.level);
      if (L && L.description) h += `<div class="hint">${esc(L.description)}</div>`;
      h += `<div class="row"><label>Buildings</label><div class="seg"><button data-cdauto="1" class="${autoBuildings ? "on" : ""}">Automatic</button><button data-cdauto="0" class="${autoBuildings ? "" : "on"}">These buildings</button></div></div>`;
      if (autoBuildings) h += `<div class="hint">Farms on its best farmland until it's fed, light industry, mines on its richest mineral ground, machine bays for the machinery.</div>`;
      else {
        h += `<div class="list" style="max-height:none">` + c.buildings.map((e, i) => {
          const known = byPath.has(e.building);
          const opts = (known ? "" : opt(e.building, e.building.split("/").pop() + " (not in the project)", e.building)) + buildings.map((b) => opt(b.path, `${b.category}: ${label(b)}`, e.building)).join("");
          return `<div class="row"><select data-cdb="${i}" style="flex:1;min-width:0">${opts}</select><input type="number" min="1" max="40" value="${e.count}" data-cdn="${i}" style="width:56px"><button class="icon danger" data-cddel="${i}">×</button></div>`;
        }).join("") + `</div>`;
        h += `<div class="btns"><button id="cdAdd" ${buildings.length ? "" : "disabled"}>+ Building</button></div>`;
        const used = c.buildings.reduce((a, e) => a + (byPath.has(e.building) ? byPath.get(e.building).labor : 0) * (e.count || 0), 0);
        const pops = L ? L.pops : 0;
        h += `<div class="hint ${pops && used > pops ? "warn" : ""}">Pops used ${used}${pops ? " of " + pops : ""}${pops && used > pops ? ": the game places what the pops allow, in this order" : ""}. Farms go on its best farmland and mines on its richest mineral ground. The spaceport is always added.</div>`;
      }
      body.innerHTML = h;
    };
    body.addEventListener("click", (e) => {
      const t = e.target;
      if (t.dataset.cdauto) { autoBuildings = t.dataset.cdauto === "1"; if (!autoBuildings && !c.buildings.length && buildings.length) c.buildings.push({ building: buildings[0].path, count: 1 }); render(); }
      else if (t.id === "cdAdd") { c.buildings.push({ building: buildings[0].path, count: 1 }); render(); }
      else if (t.dataset.cddel != null) { c.buildings.splice(+t.dataset.cddel, 1); render(); }
    });
    body.addEventListener("change", (e) => {
      const t = e.target;
      if (t.id === "cdCap") c.capital = t.checked;
      else if (t.id === "cdLevel") { c.level = +t.value; render(); }
      else if (t.dataset.cdb != null) c.buildings[+t.dataset.cdb].building = t.value;
      else if (t.dataset.cdn != null) { c.buildings[+t.dataset.cdn].count = Math.max(1, Math.round(+t.value || 1)); render(); }
    });
    const done = (block) => {
      commit();
      if (block && block.capital) // one capital per faction
        for (const s of p.systems) for (const b of s.bodies) for (const x of [b, ...(b.moons || [])])
          if (x !== o && x.colony && x.colony.capital && x.owner === o.owner) x.colony.capital = false;
      if (block) o.colony = block; else delete o.colony;
      closeModal(); renderInspector(); redraw();
      toast(block ? "Colony set up: " + colonySummary(o) : "Colony setup cleared (automatic)");
    };
    $("#cdSave").onclick = () => {
      const block = { capital: !!c.capital, level: c.level || 0, buildings: autoBuildings ? [] : c.buildings.filter((e) => e.building && e.count > 0) };
      done(block.capital || block.level || block.buildings.length ? block : null);
    };
    $("#cdClear").onclick = () => done(null);
    render();
  }

  // ---------- export to a Hyperborea project ----------
  // Writes the map to <project>/Content/assets/data/Maps/<file>.demap and points a level's DE.GalaxyMap at it
  // (main process: hyperborea.js). The editor reloads a level that changes on disk; the map is read at Play.
  async function hyperboreaDialog() {
    const N = window.native;
    if (!N || !N.hbScan) return ask("Exporting to Hyperborea needs the desktop app (it writes into the project folder).", { alert: true });
    const p = S.p, mapName = (p.name || "galaxy").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "galaxy";
    let dir = localStorage.getItem("de_hb_project") || (await N.hbGuess()) || "", info = null;
    const st = { mode: localStorage.getItem("de_hb_mode") || "overwrite", level: localStorage.getItem("de_hb_level") || "", template: "", newLevel: mapName, mapFile: "", mapEdited: false, upp: null };
    const km = (px, upp) => (px * upp / 100000).toFixed(1).replace(/\.0$/, "");
    const mapBase = (rel) => (rel || "").split("/").pop().replace(/\.demap$/i, "");
    const levelLabel = (l) => l.level + (l.map ? "  —  " + mapBase(l.map) : "  —  no map");
    modal(`<h2>Export to Hyperborea</h2><div class="content" id="hbBody"></div><div class="foot"><button data-close>Cancel</button><button class="primary" id="hbGo">Export</button></div>`);
    const body = $("#hbBody");
    const pickDefaults = () => {
      if (!info || info.error) return;
      const first = (info.levels.find((l) => l.map) || info.levels[0] || {}).level || "";
      if (!info.levels.some((l) => l.level === st.level)) st.level = first;
      if (!info.levels.some((l) => l.level === st.template)) st.template = first;
      const src = info.levels.find((l) => l.level === (st.mode === "new" ? st.template : st.level));
      st.upp = src && src.unitsPerPixel ? src.unitsPerPixel : st.upp || 5000;
      if (!st.scaleEdited) for (const k of ["orbit", "moon", "planet", "star"]) st[k] = src ? src[k + "Scale"] || 1 : 1;
      st.reach = src ? { range: src.cameraRange || 0, clip: src.farClip || 0 } : { range: 0, clip: 0 };
      if (!st.playerEdited) st.player = src && src.playerFaction ? src.playerFaction : "";
      if (!st.mapEdited) st.mapFile = st.mode === "overwrite" && src && src.map ? mapBase(src.map) : mapName;
    };
    const render = () => {
      let h = `<div class="row"><label>Project</label><input type="text" id="hbDir" value="${esc(dir)}" placeholder="the folder with the .hbproject file" spellcheck="false"><button id="hbBrowse">Browse…</button></div>`;
      if (!info || info.error) {
        h += `<div class="hint">${esc(info && info.error ? info.error : "Pick the game's Hyperborea project folder (the one with its .hbproject file).")}</div>`;
        body.innerHTML = h; $("#hbGo").disabled = true; return;
      }
      $("#hbGo").disabled = false;
      const lv = (cur) => info.levels.map((l) => opt(l.level, levelLabel(l), cur)).join("");
      h += `<div class="hint">${esc(info.project)} · ${info.levels.length} levels · ${info.maps.length} maps in Content/assets/${esc(info.mapDir)}</div>`;
      h += `<div class="row"><label>Export to</label><div class="seg"><button data-hbmode="overwrite" class="${st.mode === "overwrite" ? "on" : ""}">Overwrite a level</button><button data-hbmode="new" class="${st.mode === "new" ? "on" : ""}">New level</button></div></div>`;
      if (st.mode === "overwrite") {
        h += `<div class="row"><label>Level</label><select id="hbLevel">${lv(st.level)}</select></div>`;
        const L = info.levels.find((l) => l.level === st.level);
        h += `<div class="hint">${L && L.map ? "Its map is replaced; the rest of the level (sky, camera, settings) stays." : "This level has no galaxy map yet: a Galaxy entity with one is added."}</div>`;
      } else {
        h += `<div class="row"><label>Level name</label><input type="text" id="hbNew" value="${esc(st.newLevel)}" spellcheck="false"><span class="n">.flecs</span></div>`;
        h += `<div class="row"><label>Copy of</label><select id="hbTpl">${lv(st.template)}</select></div>`;
        h += `<div class="hint">The new level starts as a copy of this one (sky, camera, settings) with its map set to this galaxy.</div>`;
      }
      h += `<div class="row"><label>Map file</label><span class="n">${esc(info.mapDir)}/</span><input type="text" id="hbMap" value="${esc(st.mapFile)}" spellcheck="false"><span class="n">.demap</span></div>`;
      const rel = info.mapDir + "/" + st.mapFile + ".demap";
      const users = info.levels.filter((l) => l.map === rel && !(st.mode === "overwrite" && l.level === st.level)).map((l) => l.level);
      if (info.maps.some((m) => m.toLowerCase() === (st.mapFile + ".demap").toLowerCase()))
        h += `<div class="hint warn">That map file exists and is replaced${users.length ? `: ${esc(users.join(", "))} ${users.length > 1 ? "use" : "uses"} it too and will show this galaxy` : ""}.</div>`;
      h += `<div class="row"><label>Units per pixel</label><input type="number" id="hbUpp" value="${st.upp}" min="1" step="100"><span class="n">cm</span></div>`;
      // DE.SystemScale: each system spread out about its stars (orbits) and planets (moons); sizes stay.
      h += `<div class="row"><label>System scale</label><span class="n">orbits ×</span><input type="number" id="hbOrbit" value="${st.orbit}" min="0.1" max="100" step="0.5" style="width:70px"><span class="n">moons ×</span><input type="number" id="hbMoon" value="${st.moon}" min="0.1" max="100" step="0.5" style="width:70px"></div>`;
      h += `<div class="row"><label>Body size</label><span class="n">planets ×</span><input type="number" id="hbPlanet" value="${st.planet}" min="0.1" max="100" step="0.5" style="width:70px"><span class="n">stars ×</span><input type="number" id="hbStar" value="${st.star}" min="0.1" max="100" step="0.5" style="width:70px"></div>`;
      h += `<div class="hint">Planets ${st.orbit}× as far from their star, moons ${st.moon}× from their planet; planets and moons ${st.planet}× and stars ${st.star}× the size (a star stops short of its innermost orbit). Units per pixel follows the orbit scale, so systems keep their spacing.</div>`;
      // The faction the player plays. Every owned planet and moon becomes its faction's colony at Play.
      const holdings = new Map(), add = (fid, k) => { if (!fid) return; const c = holdings.get(fid) || { sys: 0, col: 0 }; c[k]++; holdings.set(fid, c); };
      for (const s of p.systems) { add(s.owner, "sys"); for (const bd of s.bodies) { if (bd.kind === "planet") add(bd.owner, "col"); for (const m of bd.moons || []) add(m.owner, "col"); } }
      const playerF = p.factions.find((f) => f.name === st.player || f.id === st.player), cur = playerF ? playerF.name : st.player;
      let fopts = opt("", "— none: the game's own player faction —", cur);
      if (st.player && !playerF) fopts += opt(st.player, st.player + " (not on this map)", cur);
      fopts += p.factions.map((f) => { const c = holdings.get(f.id); return opt(f.name, f.name + (c ? `  —  ${c.sys} systems, ${c.col} colonies` : ""), cur); }).join("");
      h += `<div class="row"><label>Player faction</label><select id="hbPlayer">${fopts}</select></div>`;
      const cols = [...holdings.values()].reduce((n, c) => n + c.col, 0);
      h += `<div class="hint">At Play the player is tagged into this faction, and the map's ${cols} planet and moon ${cols === 1 ? "colony is" : "colonies are"} founded for their owners.</div>`;
      const b = DE.contentBox(p), upp = +st.upp || 0;
      h += `<div class="hint">In the game: bounds ${km(DE.worldW(p), upp)} × ${km(DE.worldH(p), upp)} km${b ? `, galaxy ${km(b.x1 - b.x0, upp)} × ${km(b.y1 - b.y0, upp)} km` : ""}, centred on the bounds' centre · ${p.systems.length} systems, ${p.lanes.length} lanes.</div>`;
      // The level's camera must reach the bounds' corners (they're centred on the origin).
      const reach = Math.hypot(DE.worldW(p), DE.worldH(p)) * 0.5 * upp / 100, R = st.reach || {};
      const short = [R.range > 0 && R.range < reach ? `Camera_MaxRange ${km(R.range * 100, 1)} km` : "", R.clip > 0 && R.clip < reach ? `far clip ${km(R.clip * 100, 1)} km` : ""].filter(Boolean);
      if (short.length) h += `<div class="hint warn">The level's ${short.join(" and ")} ${short.length > 1 ? "are" : "is"} short of the map's corners (${km(reach * 100, 1)} km out): raise ${short.length > 1 ? "them" : "it"} in the level, or the camera can't reach the edge.</div>`;
      body.innerHTML = h;
    };
    const load = async (d) => {
      dir = d || ""; info = dir ? await N.hbScan(dir) : null;
      if (info && !info.error) { dir = info.dir; localStorage.setItem("de_hb_project", dir); }
      pickDefaults(); render();
    };
    body.addEventListener("click", async (e) => {
      const t = e.target;
      if (t.id === "hbBrowse") { const r = await N.hbPick(); if (!r) return; if (r.error) { info = r; render(); return; } await load(r); return; }
      if (t.dataset.hbmode) { st.mode = t.dataset.hbmode; pickDefaults(); render(); }
    });
    body.addEventListener("change", (e) => {
      const t = e.target;
      if (t.id === "hbDir") return load(t.value.trim());
      if (t.id === "hbLevel") st.level = t.value;
      else if (t.id === "hbTpl") st.template = t.value;
      else if (t.id === "hbPlayer") { st.player = t.value; st.playerEdited = true; return; }
      else return;
      pickDefaults(); render();
    });
    // Typing updates the size and map-file notes after a pause, keeping the caret.
    body.addEventListener("input", (e) => {
      const t = e.target;
      if (t.id === "hbNew") st.newLevel = t.value;
      else if (t.id === "hbMap") { st.mapFile = t.value.trim(); st.mapEdited = true; }
      else if (t.id === "hbUpp") st.upp = t.value;
      else if (["hbOrbit", "hbMoon", "hbPlanet", "hbStar"].includes(t.id)) {
        const v = +t.value;
        if (!(v >= 0.1 && v <= 100)) return;
        if (t.id === "hbOrbit") { if (+st.orbit > 0 && +st.upp > 0) st.upp = Math.round(+st.upp * v / +st.orbit); st.orbit = v; }
        else st[t.id.slice(2).toLowerCase()] = v;
        st.scaleEdited = true;
      }
      else return;
      clearTimeout(body._t);
      body._t = setTimeout(() => {
        const f = document.activeElement, id = f && f.id, pos = f && f.selectionStart;
        render();
        const g = id && $("#" + id); if (g) { g.focus(); try { g.setSelectionRange(pos, pos); } catch (err) { /* number inputs */ } }
      }, 400);
    });
    $("#hbGo").onclick = async () => {
      if (!info || info.error) return;
      const r = await N.hbExport({ project: dir, mapText: DE.serialize(Object.assign({}, p, { nameLists: undefined })), mapFile: st.mapFile, mode: st.mode, level: st.level, template: st.template, newLevel: st.newLevel, unitsPerPixel: +st.upp, playerFaction: st.player || "", overwriteMap: true, orbitScale: +st.orbit, moonScale: +st.moon, planetScale: +st.planet, starScale: +st.star });
      if (!r || r.error) return ask("Export failed: " + (r ? r.error : "no answer from the app"), { alert: true });
      localStorage.setItem("de_hb_mode", st.mode); localStorage.setItem("de_hb_level", r.level);
      closeModal();
      toast(`Exported to ${r.level}`, 4000);
      const msg = `Exported "${p.name}" to ${info.project}:\n\n  level   Content/${r.level}\n  map     Content/assets/${r.map}\n\n` +
        (st.mode === "new" ? "Open the new level from the editor's Content Browser (Levels). " : "The editor reloads the level when it changes on disk. ") + "The galaxy is built when you press Play.";
      if (await ask(msg, { ok: "Show in folder", cancel: "Close" })) N.showItem(r.levelPath);
    };
    await load(dir);
  }

  // ======================= timeline =======================
  function renderTimeline() {
    const p = S.p, K = kfs(), track = $("#tlTrack");
    let h = `<div class="base ${!S.editKf ? "on" : ""}" data-kf="">Base</div>`;
    if (!K.length) h += `<div class="empty">No keyframes yet — add one to start a history of borders.</div>`;
    const lo = K.length ? K[0].date : 0, hi = K.length ? K[K.length - 1].date : 1, span = Math.max(hi - lo, 1e-6);
    K.forEach((k) => { const x = K.length === 1 ? 50 : 4 + ((k.date - lo) / span) * 92; h += `<div class="kf ${S.editKf === k.id ? "on" : ""}" data-kf="${k.id}" style="left:calc(60px + (100% - 80px) * ${x / 100})" title="${esc(DE.formatDate(p, k.date) + " — " + (k.label || ""))}"></div>`; });
    h += `<div class="head hidden" id="tlHead"></div>`;
    track.innerHTML = h;
    const kf = K.find((k) => k.id === S.editKf);
    let e = "";
    if (kf) e += `<input type="number" step="0.25" value="${kf.date}" data-kfdate title="Date"><input type="text" class="lbl" value="${esc(kf.label || "")}" placeholder="Event caption" data-kflabel><span class="n">${Object.keys(kf.changes || {}).length} changes</span><button data-act="kfdup" title="New keyframe one year later">+1y</button><button class="danger" data-act="kfdel">Delete</button>`;
    e += `<button data-act="kfadd">+ Keyframe</button><label title="Seconds per keyframe during playback">⏱<input type="number" step="0.1" min="0.2" value="${S.secPerKf}" data-spk style="width:52px"></label><label><input type="checkbox" data-smooth ${S.smooth ? "checked" : ""}> smooth</label><label><input type="checkbox" data-ov ${S.overlay ? "checked" : ""}> overlay</label>`;
    $("#tlEdit").innerHTML = e;
    $("#tlDate").textContent = kf ? DE.formatDate(p, kf.date) : "Base state";
  }
  function updateTimelineHead(pos) {
    const hd = $("#tlHead"); if (!hd) return; hd.classList.remove("hidden");
    const K = kfs(); if (!K.length) return;
    const lo = K[0].date, hi = K[K.length - 1].date, span = Math.max(hi - lo, 1e-6);
    const i = Math.floor(pos), f = pos - i;
    const xAt = (j) => (j <= 0 ? -4 : K.length === 1 ? 50 : 4 + ((K[Math.min(j, K.length) - 1].date - lo) / span) * 92);
    const x = xAt(i) + (xAt(i + 1) - xAt(i)) * (i + 1 <= K.length ? f : 0);
    hd.style.left = `calc(60px + (100% - 80px) * ${x / 100})`;
  }
  function addKeyframe(date) {
    const K = kfs(); commit();
    const d = date != null ? date : K.length ? K[K.length - 1].date + 1 : (S.p.timeline.startDate != null ? S.p.timeline.startDate + 1 : 1);
    const kf = { id: DE.uid("KF"), date: d, label: "", changes: {} };
    S.p.timeline.keyframes.push(kf); S.editKf = kf.id; bumpOwners();
    if (S.tool !== "owner" && S.tool !== "fill") setTool("owner");
    renderTimeline(); renderInspector(); redraw(); toast("Keyframe added — paint ownership changes for " + DE.formatDate(S.p, d));
  }
  $("#tlTrack").addEventListener("click", (e) => {
    const k = e.target.closest("[data-kf]"); if (!k || S.play) return;
    S.editKf = k.dataset.kf || null; bumpOwners(); renderTimeline(); renderInspector(); redraw();
  });
  $("#tlEdit").addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) act(b.dataset.act); });
  $("#tlEdit").addEventListener("change", (e) => {
    const t = e.target, kf = S.p.timeline.keyframes.find((k) => k.id === S.editKf);
    if (t.dataset.kfdate != null && kf) { commit(); kf.date = +t.value; bumpOwners(); renderTimeline(); redraw(); }
    if (t.dataset.kflabel != null && kf) { commit(); kf.label = t.value; }
    if (t.dataset.spk != null) S.secPerKf = Math.max(0.2, +t.value || 1.6);
    if (t.dataset.smooth != null) S.smooth = t.checked;
    if (t.dataset.ov != null) S.overlay = t.checked;
  });
  function startPlay(fromStart) {
    if (!kfs().length) return toast("Add keyframes to play a timeline");
    if (S.view !== "galaxy") closeSystem();
    const startPos = fromStart ? 0 : Math.max(0, editIdx() + 1);
    S.play = { t0: performance.now(), startPos: startPos >= kfs().length ? 0 : startPos };
    $("#tlPlay").textContent = "❚❚"; G.invalidate(); redraw();
  }
  function stopPlay() {
    S.play = null; $("#tlPlay").textContent = "▶"; const hd = $("#tlHead"); if (hd) hd.classList.add("hidden");
    if (S.rec) finishRecording();
    renderTimeline(); G.invalidate(); bumpOwners(); redraw();
  }
  $("#tlPlay").addEventListener("click", () => (S.play ? stopPlay() : startPlay(false)));
  $("#tlRec").addEventListener("click", () => (S.rec ? stopPlay() : recordDialog()));

  // ---------- recording ----------
  function recordDialog() {
    if (!kfs().length) return toast("Add keyframes first — the video plays the timeline");
    modal(`<h2>Record timeline video</h2><div class="content">
      <div class="hint">Plays the whole timeline with the current camera framing and saves an MP4 video (H.264), in the style of the HOI4 "Mapped" timelapses.</div>
      <div class="row"><label>Resolution</label><select id="rRes">${opt("1280x720", "1280 × 720", "1920x1080")}${opt("1920x1080", "1920 × 1080", "1920x1080")}${opt("2560x1440", "2560 × 1440", "")}${opt("3840x2160", "3840 × 2160 (4K)", "")}${opt("1080x1920", "1080 × 1920 (vertical)", "")}</select></div>
      <div class="row"><label>Frame rate</label><select id="rFps">${opt(30, "30 fps", 60)}${opt(60, "60 fps", 60)}</select></div>
      <div class="row"><label>Seconds per keyframe</label><input type="number" id="rSpk" step="0.1" min="0.2" value="${S.secPerKf}"></div>
      <div class="row"><label>Title</label><input type="text" id="rTitle" value="${esc(S.p.name)}"></div>
      <div class="row"><label>Watermark</label><input type="text" id="rWm" value="" placeholder="optional, bottom-right"></div>
      <div class="row"><label>Leaderboard</label><input type="checkbox" id="rBoard" ${S.overlay ? "checked" : ""}> <label style="width:auto">Smooth border transitions</label><input type="checkbox" id="rSmooth" ${S.smooth ? "checked" : ""}></div>
    </div><div class="foot"><button data-close>Cancel</button><button class="primary" id="rGo">● Start recording</button></div>`);
    $("#rGo").onclick = () => {
      const [w, h] = $("#rRes").value.split("x").map(Number);
      S.secPerKf = +$("#rSpk").value || 1.6; S.smooth = $("#rSmooth").checked; S.overlay = $("#rBoard").checked;
      const title = $("#rTitle").value, wm = $("#rWm").value, fps = +$("#rFps").value || 60;
      closeModal(); startRecording(w, h, fps, title, wm);
    };
  }
  function startRecording(w, h, fps, title, wm) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const stream = c.captureStream(fps);
    const types = ["video/mp4;codecs=avc1.640033", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    const mime = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!mime) return ask("Video recording is not supported here.", { alert: true });
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(w * h * 4 * (fps / 30)) });
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    // match current framing: scale zoom so the same world width is visible
    const zf = Math.min(w / W, h / Hh);
    S.rec = { c, cx: c.getContext("2d"), rec, chunks, cam: { x: G.cam.x, y: G.cam.y, z: G.cam.z * zf }, title, watermark: wm, mime };
    rec.start(250);
    $("#tlRec").classList.add("on");
    startPlay(true);
    toast("Recording… click ● again to stop early");
  }
  function recordFrame(st) {
    const R = S.rec, w = R.c.width, h = R.c.height;
    const ov = Object.assign({}, st.overlay, { title: R.title, watermark: R.watermark, board: S.overlay ? st.overlay.board : null });
    G.render(R.cx, w, h, S.p, { cam: R.cam, owners: st.owners, ownersKey: st.key, blend: st.blend, overlay: ov, coreRim: false });
  }
  function finishRecording() {
    const R = S.rec; S.rec = null; $("#tlRec").classList.remove("on");
    R.rec.onstop = async () => {
      const mp4 = R.mime.startsWith("video/mp4"), ext = mp4 ? "mp4" : "webm";
      const blob = new Blob(R.chunks, { type: mp4 ? "video/mp4" : "video/webm" });
      await DE.io.saveBlob(blob, (S.p.name || "galaxy").replace(/[^\w\- ]+/g, "") + "_timeline." + ext, [{ name: mp4 ? "MP4 video" : "WebM video", extensions: [ext] }]);
      toast("Video saved");
    };
    R.rec.stop();
  }

  // ======================= generate dialog =======================
  let maskPixels = null;
  function maskToPixels(gw, gh) {
    if (!maskPixels) return null;
    const c = document.createElement("canvas"); c.width = gw; c.height = gh; const cx = c.getContext("2d"); cx.drawImage(maskPixels.im, 0, 0, gw, gh);
    const d = cx.getImageData(0, 0, gw, gh).data, mp = new Float32Array(gw * gh);
    for (let i = 0; i < mp.length; i++) mp[i] = ((d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255) * (d[i * 4 + 3] / 255);
    return mp;
  }
  // paint a density field (and optional preserved Core cells) into a canvas
  function paintDensity(c, d, gw, gh, coreCells) {
    const tmp = document.createElement("canvas"); tmp.width = gw; tmp.height = gh;
    const tx = tmp.getContext("2d"), img = tx.createImageData(gw, gh);
    for (let i = 0; i < gw * gh; i++) {
      const v = d[i], on = v > 0.16;
      if (coreCells && coreCells.has(i)) { img.data.set([230, 190, 90, 255], i * 4); continue; }
      img.data.set(on ? [80 + v * 90, 90 + v * 70, 200 + v * 40, 255] : [8, 11, 20, 255], i * 4);
    }
    tx.putImageData(img, 0, 0);
    const cx = c.getContext("2d"); cx.imageSmoothingEnabled = false; cx.fillStyle = "#04060b"; cx.fillRect(0, 0, c.width, c.height);
    const sc = Math.min(c.width / gw, c.height / gh); cx.drawImage(tmp, (c.width - gw * sc) / 2, (c.height - gh * sc) / 2, gw * sc, gh * sc);
  }
  function genDialog() {
    const o = genOpts(); o.seed = Math.floor(Math.random() * 1e9);
    if (!DE.SHAPES.some(([k]) => k === o.shape)) o.shape = "spiral";
    const hasCore = S.p.sectors.some((s) => s.kind === "core") || S.p.systems.some((s) => s.locked);
    const num = (id, label, v, min, max, step, title) => `<div class="row"${title ? ` title="${esc(title)}"` : ""}><label>${label}</label><input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step || 1}"></div>`;
    const rng = (id, label, v, min, max, step) => `<div class="row"><label>${label}</label><input type="range" id="${id}" value="${v}" min="${min}" max="${max}" step="${step}"><span class="n" id="${id}V">${v}</span></div>`;
    modal(`<h2>Generate procedural galaxy</h2><div class="content">
      <div class="shapegrid" id="gShapes">${DE.SHAPES.map(([k, n]) => `<button data-shape="${k}" class="${o.shape === k ? "on" : ""}" title="${esc(n)}"><canvas width="64" height="64" data-thumb="${k}"></canvas><span>${esc(n)}</span></button>`).join("")}</div>
      <div class="hint" id="gMaskInfo">${maskPixels ? "Mask image loaded (bright = galaxy)." : "“From image” uses a picture as the galaxy mask: bright pixels become settleable space, like a land map."}</div>
      <div class="genwrap">
        <div class="genparams">
          ${rng("gSize", "Galaxy size", o.size || 1, 0.3, 1.6, 0.05)}
          ${rng("gRot", "Rotation°", o.rotation || 0, 0, 360, 5)}
          ${rng("gArms", "Arms / spokes", o.arms, 1, 8, 1)}
          ${rng("gTwist", "Arm twist", o.twist, 0, 8, 0.1)}
          ${rng("gAW", "Arm width", o.armWidth || 0.55, 0.2, 1.2, 0.05)}
          ${rng("gBar", "Bar length", o.bar || 0.32, 0.1, 0.6, 0.02)}
          ${rng("gLump", "Lumpiness", o.lumpiness || 0, 0, 1, 0.05)}
          <div class="row"><label></label><button id="gEve" title="An irregular, lobed galaxy with many regions, as EVE's New Eden from above">EVE-like preset</button></div>
        </div>
        <div class="genprev"><canvas id="gPrev" width="300" height="300"></canvas><div class="hint" id="gPrevInfo"></div></div>
      </div>
      <div class="row"><label>Keep hand-made Core</label><input type="checkbox" id="gKeep" ${hasCore ? "checked" : ""} ${hasCore ? "" : "disabled"}><span class="hint">${hasCore ? "Core sectors, locked systems and non-Oblivion layers stay. The galaxy is centred on the Core and the Oblivion grows outward from its border. Map size stays at the current bounds." : "No Core sectors on this map yet."}</span></div>
      <div class="grid2">
        ${num("gSeed", "Seed", o.seed, 0, 2e9)}<div class="row"><label></label><button id="gReseed">🎲 New seed</button></div>
        ${num("gW", "Width (chunks)", S.p.gw || o.gw || 100, 30, 300)}${num("gH", "Height (chunks)", S.p.gh || o.gh || 100, 30, 300)}
        ${num("gSectors", "Sectors", o.sectorCount, 2, 300)}${num("gCore", "Core sectors", o.coreSectors, 0, 50, 1, "New Core sectors (only when not keeping a hand-made Core)")}
        ${num("gDensity", "System density ×", o.density, 0.1, 3, 0.05)}${num("gReach", "Lane reach (chunks)", o.laneReach, 1, 8, 0.1)}
        ${num("gExtra", "Extra lanes", o.lanesExtra, 0, 1, 0.05)}${num("gDeg", "Max lanes / system", o.maxDegree, 1, 10)}
        ${num("gEmp", "Seed empires", o.empires, 0, 14)}${num("gClaim", "Claimed share", o.claimed, 0, 1, 0.05)}
      </div>
      <div class="hint">Your factions, themes and name lists are kept. Undo is available.</div>
    </div><div class="foot"><button data-close>Cancel</button><button class="primary" id="gGo">Generate</button></div>`);
    let shape = o.shape;
    // thumbnails
    for (const c of $$("[data-thumb]")) {
      const k = c.dataset.thumb;
      if (k === "image") { const x = c.getContext("2d"); x.fillStyle = "#04060b"; x.fillRect(0, 0, 64, 64); x.fillStyle = "#7fd4ff"; x.font = "26px Segoe UI"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("🖼", 32, 34); continue; }
      const d = DE.buildDensity(Object.assign({}, DE.DEFAULT_GEN, { shape: k, seed: 4242, gw: 48, gh: 48 }));
      paintDensity(c, d, 48, 48);
    }
    const v = (id) => +$("#" + id).value;
    const keep = () => $("#gKeep") && $("#gKeep").checked;
    const readOpts = () => Object.assign({}, o, {
      shape, seed: v("gSeed"), gw: DE.clamp(Math.round(v("gW")), 30, 300), gh: DE.clamp(Math.round(v("gH")), 30, 300),
      size: v("gSize"), rotation: v("gRot"), arms: v("gArms"), twist: v("gTwist"), armWidth: v("gAW"), bar: v("gBar"),
      lumpiness: v("gLump"),
      sectorCount: v("gSectors"), coreSectors: v("gCore"), density: v("gDensity"), laneReach: v("gReach"), lanesExtra: v("gExtra"), maxDegree: v("gDeg"), empires: v("gEmp"), claimed: v("gClaim"),
    });
    let tPrev = 0;
    const preview = () => {
      clearTimeout(tPrev);
      tPrev = setTimeout(() => {
        if (!$("#gPrev")) return; // dialog already closed
        const go = readOpts(); let d, core = null;
        if (keep()) {
          go.gw = S.p.gw; go.gh = S.p.gh;
          d = DE.coreAwareDensity(S.p, go, shape === "image" ? maskToPixels(go.gw, go.gh) : null);
          const ids = DE.preservedSectorIds(S.p); core = new Set(); for (let i = 0; i < S.p.cells.length; i++) if (ids.has(S.p.cells[i])) core.add(i);
        } else d = DE.buildDensity(go, shape === "image" ? maskToPixels(go.gw, go.gh) : null);
        paintDensity($("#gPrev"), d, go.gw, go.gh, core);
        let on = 0; for (const x of d) if (x > 0.16) on++;
        $("#gPrevInfo").textContent = `${go.gw}×${go.gh} chunks · ${Math.round((on / d.length) * 100)}% settleable` + (core ? " · gold = your Core" : "");
      }, 60);
    };
    $(".dlg").addEventListener("input", (e) => { const t = e.target; if (t.type === "range") { const s2 = $("#" + t.id + "V"); if (s2) s2.textContent = t.value; } preview(); });
    $("#gKeep") && $("#gKeep").addEventListener("change", () => { $("#gW").disabled = $("#gH").disabled = keep(); preview(); });
    $("#gW").disabled = $("#gH").disabled = keep();
    $("#gReseed").onclick = () => { $("#gSeed").value = Math.floor(Math.random() * 1e9); preview(); };
    $("#gEve").onclick = () => {
      const E = DE.EVE_PRESET, set = (id, val) => { const el = $("#" + id); if (!el) return; el.value = val; const lb = $("#" + id + "V"); if (lb) lb.textContent = val; };
      set("gLump", E.lumpiness); set("gSectors", E.sectorCount); set("gReach", E.laneReach); set("gExtra", E.lanesExtra);
      if (!keep()) set("gCore", E.coreSectors);
      shape = E.shape; $$("#gShapes button").forEach((x) => x.classList.toggle("on", x.dataset.shape === shape)); preview();
    };
    $("#gShapes").onclick = async (e) => {
      const b = e.target.closest("[data-shape]"); if (!b) return;
      if (b.dataset.shape === "image") {
        const f = await DE.io.openDataURL("image/*"); if (!f) return;
        const im = await DE.io.loadImage(f.url); maskPixels = { im }; $("#gMaskInfo").textContent = "Mask image loaded: " + f.name + " (bright = galaxy).";
      }
      shape = b.dataset.shape; $$("#gShapes button").forEach((x) => x.classList.toggle("on", x === b)); preview();
    };
    preview();
    $("#gGo").onclick = () => {
      const go = readOpts(); clearTimeout(tPrev);
      if (shape === "image" && !maskPixels) return toast("Load a mask image first");
      const k = keep();
      if (k) { go.gw = S.p.gw; go.gh = S.p.gh; }
      const mp = shape === "image" ? maskToPixels(go.gw, go.gh) : null;
      closeModal();
      commit();
      if (k) {
        const t0 = performance.now(), p = S.p;
        p.genOptions = Object.assign({}, go, { maskImage: null });
        DE.regenerateOblivion(p, go, mp);
        if (go.empires > 0) DE.seedEmpiresAround(p, go);
        changed("all"); renderAll(); markDirty();
        toast(`Generated around your Core: ${p.systems.length} systems in ${p.sectors.length} sectors (${Math.round(performance.now() - t0)} ms)`, 4000);
        return;
      }
      const np = DE.newProject({ name: S.p.name, gw: go.gw, gh: go.gh, seed: go.seed }); np.factions = S.p.factions; np.themes = S.p.themes; np.calendar = S.p.calendar; np.vault = S.p.vault; np.nameLists = S.p.nameLists;
      const t0 = performance.now(); DE.generateGalaxy(np, go, mp);
      const path = S.path; setProject(np, path); markDirty();
      toast(`Generated ${np.systems.length} systems in ${np.sectors.length} sectors (${Math.round(performance.now() - t0)} ms)`, 3500);
    };
  }
  function modal(html) { const m = $("#modal"); m.innerHTML = `<div class="dlg">${html}</div>`; m.classList.remove("hidden"); m.onclick = (e) => { if (e.target === m || e.target.hasAttribute("data-close")) closeModal(); }; }
  function closeModal() { $("#modal").classList.add("hidden"); $("#modal").innerHTML = ""; }

  // ======================= menus / topbar =======================
  function closeMenus() { $$(".menu.open").forEach((m) => m.classList.remove("open")); }
  $("#topbar").addEventListener("click", (e) => {
    const m = e.target.closest(".menu>button"); if (m) { const menu = m.parentElement, was = menu.classList.contains("open"); closeMenus(); if (!was) menu.classList.add("open"); return; }
    const b = e.target.closest("[data-act]"); if (b) { act(b.dataset.act); return; }
    const md = e.target.closest("[data-mode]"); if (md) { G.mode = md.dataset.mode; $$("#modeSeg button").forEach((x) => x.classList.toggle("on", x === md)); if (S.view !== "galaxy") closeSystem(); redraw(); return; }
    const cr = e.target.closest("[data-crumb]"); if (cr) closeSystem();
  });
  const FX_TOG = { showLanes: "lanes", showGlow: "glow", showGrid: "grid", showLabels: "labels", showTerritory: "territory" };
  $("#topbar").addEventListener("change", (e) => {
    const t = e.target; if (!t.dataset.tog) return;
    if (FX_TOG[t.dataset.tog]) { const L = S.p.layers.find((x) => x.fx === FX_TOG[t.dataset.tog]); if (L) { L.visible = t.checked; markDirty(); renderInspector(); } }
    else G[t.dataset.tog] = t.checked;
    redraw();
  });
  function syncViewToggles() { for (const k in FX_TOG) { const cb = document.querySelector(`[data-tog="${k}"]`), L = S.p && S.p.layers.find((x) => x.fx === FX_TOG[k]); if (cb && L) cb.checked = L.visible !== false; } }
  $("#topbar").addEventListener("mousedown", (e) => { if (e.target.closest('[data-menu="view"]')) syncViewToggles(); });
  document.addEventListener("mousedown", (e) => { if (!e.target.closest(".menu")) closeMenus(); });
  // buttons shouldn't keep keyboard focus (Enter/Space are editor shortcuts)
  document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) b.blur(); });
  $("#topbar").addEventListener("mouseover", (e) => { const m = e.target.closest(".menu"); if (m && $(".menu.open") && !m.classList.contains("open")) { closeMenus(); m.classList.add("open"); } });

  function renderCrumb() {
    $("#crumb").innerHTML = S.view === "system" && sys() ? `<a data-crumb>Galaxy</a> › ${esc(sys().name)} System` : "";
  }
  function ensureDatalists() {
    if (document.getElementById("uniqueWorlds")) return;
    const uw = ["Astrapolis", "Astrevia", "Ganzir", "Isis", "Pax Portatus", "Sibbolex", "Virellis"];
    const notes = ["Astrapolis v2", "Astrevia  v2", "Ganzir", "Isis v2", "Pax Portatus v2", "Sibbolex", "Virellis", "Concordian Empire v2", "Black Estoc Battlestation v3", "Eidolon war v3", "The Breach of the Core"];
    const mk = (id, arr) => { const d = document.createElement("datalist"); d.id = id; d.innerHTML = arr.map((x) => `<option value="${esc(x)}">`).join(""); document.body.appendChild(d); };
    mk("uniqueWorlds", uw); mk("loreNotes", notes);
  }
  function renderAll() { ensureDatalists(); if (EX.open) { buildIndex(); renderExplorer(); } renderTools(); renderInspector(); renderTimeline(); renderCrumb(); updateStatus(); $("#tools").style.visibility = S.view === "system" ? "hidden" : "visible"; }

  // ======================= keyboard =======================
  window.addEventListener("keydown", (e) => {
    if (S.asking) return;
    if (e.key === "Escape" && EX.open && document.activeElement && document.activeElement.closest && document.activeElement.closest("#explorer")) { toggleExplorer(false); return; }
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === "z" && !e.shiftKey) { if (!typing) { e.preventDefault(); act("undo"); } return; }
      if (k === "y" || (k === "z" && e.shiftKey)) { if (!typing) { e.preventDefault(); act("redo"); } return; }
      if (k === "s") { e.preventDefault(); act(e.shiftKey ? "saveas" : "save"); return; }
      if (k === "o") { e.preventDefault(); act("open"); return; }
      if (k === "n") { e.preventDefault(); act("new"); return; }
      if (k === "g") { e.preventDefault(); act("generate"); return; }
      if (k === "f") { e.preventDefault(); toggleExplorer(); return; }
      if (k === "r") { e.preventDefault(); act("regen"); return; }
      if (k === "a" && !typing && S.view === "galaxy") { e.preventDefault(); S.selected = new Set(S.p.systems.map((s) => s.id)); renderInspector(); redraw(); return; }
      return;
    }
    if (typing) return;
    if (!$("#modal").classList.contains("hidden")) { if (k === "escape") closeModal(); return; }
    if (k === " ") { e.preventDefault(); if (!S.space) { S.space = true; } return; }
    if (k === "escape") { if (S.play) stopPlay(); else if (S.view === "system") closeSystem(); else { S.selected.clear(); S.laneStart = null; S.selSector = null; renderInspector(); redraw(); } return; }
    if (k === "enter" && S.view === "galaxy" && S.selected.size === 1) { openSystem([...S.selected][0]); return; }
    if ((k === "delete" || k === "backspace")) { if (S.view === "system" && selMoonIdx() >= 0) { const bd = sys().bodies.find((x) => x.id === S.selBody); commit(); bd.moons.splice(selMoonIdx(), 1); S.selMoon = null; DE.designate(sys()); renderInspector(); redraw(); } else if (S.view === "system" && S.selBody && !S.selBody.startsWith("star:")) act("delbody"); else act("delsel"); return; }
    if (S.view === "system" && k === "f") { V.resetCam(); redraw(); renderInspector(); return; }
    if (S.view === "system" && k === "t") { V.topDown(V.cam.pitch < 89); redraw(); renderInspector(); return; }
    if (S.view === "system" && k === "m") { V.mode = V.MODES[(V.MODES.indexOf(V.mode) + 1) % V.MODES.length]; V.resetCam(); redraw(); renderInspector(); return; }
    if (k === "f") { act("frame"); return; }
    if (k === "p" && e.shiftKey) { S.play ? stopPlay() : startPlay(false); return; }
    if (S.view === "galaxy") { const t = TOOLS.find((x) => x.key.toLowerCase() === k); if (t) setTool(t.id); }
    if (S.view === "galaxy" && ["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(k) && (S.tool === "move")) {
      e.preventDefault(); const L = activeLayer(); if (!L || L.locked || (L.kind !== "content" && L.kind !== "image")) return;
      const st = S.p.cell * (e.shiftKey && L.kind === "content" ? 5 : 1), dx = k === "arrowleft" ? -st : k === "arrowright" ? st : 0, dy = k === "arrowup" ? -st : k === "arrowdown" ? st : 0;
      commit(); DE.shiftLayer(S.p, L, dx, dy); DE.cleanupSectors(S.p); changed("all"); renderInspector(); return;
    }
    if (k === "[") { S.brush = Math.max(0.5, S.brush - 0.5); renderInspector(); redraw(); }
    if (k === "]") { S.brush = Math.min(8, S.brush + 0.5); renderInspector(); redraw(); }
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === " ") {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      // a tap of space (no drag) toggles playback
      if (S.space && !typing && !S.drag && !S.spaceUsed) { S.play ? stopPlay() : startPlay(false); }
      S.space = false; S.spaceUsed = false;
    }
  });
  cv.addEventListener("mousedown", () => { if (S.space) S.spaceUsed = true; }, true);
  window.addEventListener("beforeunload", (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });

  // ======================= explorer (search the galaxy) =======================
  // colony: "" all, "yes" colonised planets / moons / structures / clouds, "no" everything else
  const noFilters = () => ({ obj: "", type: "", cls: "", trait: "", owner: "__all", colony: "", region: "", theme: "", layer: "" });
  const EX = { checked: new Set(), open: false, rows: [], q: "", f: noFilters(), group: "type", sort: ["name", 1], highlight: true, matched: null };
  const OBJ_LABEL = { system: "System", star: "Star", planet: "Planet", moon: "Moon", structure: "Structure", belt: "Belt", cloud: "Cloud" };
  function buildIndex() {
    const p = S.p, owners = ownersNow(), rows = [];
    const secCache = new Map();
    for (const s of p.systems) {
      let sec = secCache.get(s.id); if (sec === undefined) { sec = DE.sectorOf(p, s); secCache.set(s.id, sec); }
      const L = DE.layerById(p, s.layer), th = sec ? DE.themeById(p, sec.theme) : null;
      const base = { sysId: s.id, system: s.name, owner: owners.get(s.id) || "", sector: sec ? sec.name : "", region: sec ? (sec.kind === "core" ? "Core" : "Oblivion") : "Void", theme: th ? th.name : "", layer: L ? L.name : "" };
      DE.designate(s);
      rows.push(Object.assign({}, base, { obj: "system", name: s.name, type: s.stars.map((x) => DE.starType(x.type).name).join(" + "), cls: "", traits: [], ring: "", extra: (s.capital ? "Capital " : "") + (s.surveyed ? "Surveyed " : "") + (s.locked ? "Locked " : "") + (s.handcrafted ? "Handcrafted" : ""), id: s.id }));
      s.stars.forEach((st, i) => rows.push(Object.assign({}, base, { obj: "star", name: st.designation || s.name, type: DE.starType(st.type).name, cls: "", traits: [], ring: 0, id: "star:" + i })));
      for (const b of s.bodies) {
        const own = b.owner || base.owner;
        if (b.kind === "planet") {
          rows.push(Object.assign({}, base, { obj: "planet", owner: own, name: b.designation || b.type, type: b.type, cls: DE.planetType(b.type).cls, traits: b.traits || [], ring: b.ring, id: b.id, colony: !!b.owner }));
          (b.moons || []).forEach((m) => rows.push(Object.assign({}, base, { obj: "moon", owner: m.owner || own, colony: !!m.owner, name: m.designation || m.type, type: m.type, cls: DE.planetType(m.type).cls, traits: m.traits || [], ring: b.ring, id: b.id, moonId: m.id })));
        } else rows.push(Object.assign({}, base, { obj: b.kind, owner: own, colony: !!b.owner, name: b.designation || b.type, type: b.type + (b.derelict ? " (derelict)" : ""), baseType: b.type, cls: "", traits: [], ring: b.ring, id: b.id, derelict: !!b.derelict }));
      }
    }
    for (const r of rows) r.key = r.sysId + "|" + r.obj + "|" + r.id + "|" + (r.moonId || "");
    EX.rows = rows;
    if (EX.checked) { const keys = new Set(rows.map((r) => r.key)); for (const k of [...EX.checked]) if (!keys.has(k)) EX.checked.delete(k); }
  }
  const facName = (id) => { const f = DE.factionById(S.p, id); return f ? f.name : "Unclaimed"; };
  function exFilter() {
    const f = EX.f, words = EX.q.toLowerCase().split(/\s+/).filter(Boolean);
    return EX.rows.filter((r) => {
      if (f.obj && (f.obj === "belt" ? !(r.obj === "belt" || r.obj === "cloud") : r.obj !== f.obj)) return false;
      if (f.type && (r.baseType || r.type) !== f.type && r.type !== f.type) return false;
      if (f.cls && r.cls !== f.cls) return false;
      if (f.trait && !r.traits.includes(f.trait)) return false;
      if (f.owner !== "__all" && r.owner !== f.owner) return false;
      if (f.colony && !!r.colony !== (f.colony === "yes")) return false;
      if (f.region && r.region !== f.region) return false;
      if (f.theme && r.theme !== f.theme) return false;
      if (f.layer && r.layer !== f.layer) return false;
      if (words.length) {
        const hay = (r.name + " " + r.type + " " + r.cls + " " + r.traits.join(" ") + " " + r.system + " " + r.sector + " " + r.theme + " " + facName(r.owner) + " " + OBJ_LABEL[r.obj] + " " + (r.extra || "") + (r.colony ? " colony" : "")).toLowerCase();
        for (const w of words) if (!hay.includes(w)) return false;
      }
      return true;
    });
  }
  const GROUPS = { type: ["Type", (r) => r.baseType || r.type], obj: ["Object", (r) => OBJ_LABEL[r.obj]], cls: ["Planet class", (r) => r.cls || "—"], owner: ["Owner", (r) => facName(r.owner)], sector: ["Sector", (r) => r.sector || "Void"], region: ["Core / Oblivion", (r) => r.region], theme: ["Theme", (r) => r.theme || "—"], trait: ["Trait", null], system: ["System", (r) => r.system] };
  const PRESETS = [
    ["Black Estoc Battlestations", { obj: "structure", type: "Black Estoc Battlestation" }],
    ["Habitable worlds", { obj: "planet", trait: "Habitable" }],
    ["Virgin worlds", { obj: "planet", cls: "Virgin" }],
    ["Despoiled worlds", { obj: "planet", cls: "Despoiled" }],
    ["Ruins", { obj: "planet", q: "ruins" }],
    ["Derelicts", { obj: "structure", q: "derelict" }],
    ["Locust Spires", { obj: "structure", type: "Locust Spire" }],
    ["Gas giants", { obj: "planet", type: "Gas Giant" }],
    ["Colonies", { colony: "yes" }],
    ["Capitals", { obj: "system", q: "capital" }],
    ["Surveyed systems", { obj: "system", q: "surveyed" }],
    ["Binary+ systems", { obj: "system", q: "+" }],
  ];
  function exOptions() {
    const uniq = (fn) => [...new Set(EX.rows.map(fn).filter(Boolean))].sort();
    const typeRows = EX.f.obj ? EX.rows.filter((r) => (EX.f.obj === "belt" ? r.obj === "belt" || r.obj === "cloud" : r.obj === EX.f.obj)) : EX.rows;
    return { types: [...new Set(typeRows.map((r) => r.baseType || r.type))].sort(), traits: Object.values(DE.TRAITS).flat(), sectors: uniq((r) => r.sector), themes: uniq((r) => r.theme), layers: uniq((r) => r.layer) };
  }
  function renderExplorer() {
    let el = $("#explorer");
    if (!EX.open) { if (el) el.classList.add("hidden"); EX.matched = null; redraw(); return; }
    if (!el) {
      el = document.createElement("div"); el.id = "explorer"; $("#stage").appendChild(el);
      el.addEventListener("input", exInput); el.addEventListener("change", exInput); el.addEventListener("click", exClick); el.addEventListener("dblclick", exDbl);
      makeDraggable(el);
    }
    el.classList.remove("hidden");
    const oldWrap = el.querySelector(".ex-tablewrap"), keepScroll = oldWrap ? oldWrap.scrollTop : 0;
    const o = exOptions(), f = EX.f, res = exFilter();
    // summary
    const [glabel, gfn] = GROUPS[EX.group], counts = new Map();
    for (const r of res) { const keys = EX.group === "trait" ? (r.traits.length ? r.traits : ["(no traits)"]) : [gfn(r)]; for (const k of keys) counts.set(k, (counts.get(k) || 0) + 1); }
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1]), max = groups.length ? groups[0][1] : 1;
    const sysSet = new Set(res.map((r) => r.sysId)); EX.matched = EX.highlight ? sysSet : null;
    // sort + cap results
    const [sk, sd] = EX.sort, val = (r) => (sk === "owner" ? facName(r.owner) : sk === "obj" ? OBJ_LABEL[r.obj] : r[sk] == null ? "" : r[sk]);
    const sorted = res.slice().sort((a, b) => { const x = val(a), y = val(b); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sd; });
    const CAP = 400, shown = sorted.slice(0, CAP);
    const sel = (id, label, cur, opts2, all) => `<label class="exf"><span>${label}</span><select data-exf="${id}">${opt(all == null ? "" : all, "All", cur)}${opts2.map((x) => (Array.isArray(x) ? opt(x[0], x[1], cur) : opt(x, x, cur))).join("")}</select></label>`;
    const th = (k, l) => `<th data-sort="${k}" class="${sk === k ? (sd > 0 ? "asc" : "desc") : ""}">${l}</th>`;
    el.innerHTML = `<div class="ex-head" data-drag><b>🔭 Explorer</b><span class="n">${EX.rows.length.toLocaleString()} objects indexed${S.editKf ? " · owners at selected keyframe" : ""}</span><span class="sep"></span><button class="icon" data-exact="refresh" title="Re-index">⟳</button><button class="icon" data-exact="close" title="Close (Ctrl+F)">✕</button></div>
      <div class="ex-body">
        <input type="search" id="exQ" placeholder="Search names, types, traits, sectors, factions…  e.g. black estoc, habitable jungle, corsair" value="${esc(EX.q)}">
        <div class="ex-presets">${PRESETS.map(([n], i) => `<button data-preset="${i}">${esc(n)}</button>`).join("")}<button data-exact="clear" class="danger">Clear filters</button></div>
        <div class="ex-filters">
          ${sel("obj", "Object", f.obj, [["system", "Systems"], ["star", "Stars"], ["planet", "Planets"], ["moon", "Moons"], ["structure", "Structures"], ["belt", "Belts & clouds"]])}
          ${sel("type", "Type", f.type, o.types)}
          ${sel("cls", "Class", f.cls, DE.PLANET_CLASSES)}
          ${sel("trait", "Trait", f.trait, o.traits)}
          ${sel("owner", "Owner", f.owner, [["", "Unclaimed"]].concat(S.p.factions.map((x) => [x.id, x.name])), "__all")}
          ${sel("colony", "Colony", f.colony || "", [["yes", "Colonies"], ["no", "Not colonies"]])}
          ${sel("region", "Region", f.region, ["Core", "Oblivion", "Void"])}
          ${sel("theme", "Theme", f.theme, o.themes)}
          ${sel("layer", "Layer", f.layer, o.layers)}
        </div>
        <div class="ex-summary">
          <div class="ex-count"><span class="big">${res.length.toLocaleString()}</span> matches in <b>${sysSet.size.toLocaleString()}</b> systems
            <label class="exf"><span>Count by</span><select data-exgroup>${Object.entries(GROUPS).map(([k, [l]]) => opt(k, l, EX.group)).join("")}</select></label>
            <label><input type="checkbox" data-exhl ${EX.highlight ? "checked" : ""}> highlight on map</label></div>
          <div class="ex-groups">${groups.slice(0, 40).map(([k, n]) => `<div class="ex-g" data-gk="${esc(k)}" title="Filter to ${esc(k)}"><span class="gl">${esc(k)}</span><span class="gb"><i style="width:${Math.max(2, (n / max) * 100)}%"></i></span><span class="gn">${n.toLocaleString()}</span></div>`).join("") || `<div class="hint">Nothing matches.</div>`}${groups.length > 40 ? `<div class="hint">…and ${groups.length - 40} more groups</div>` : ""}</div>
        </div>
        <div class="ex-tablewrap"><table class="ex-table"><thead><tr><th class="cb"><input type="checkbox" data-excheckall title="Check all shown" ${shown.length && shown.every((r) => EX.checked.has(r.key)) ? "checked" : ""}></th>${th("obj", "Object")}${th("name", "Name")}${th("type", "Type")}${th("system", "System")}${th("sector", "Sector")}${th("owner", "Owner")}${th("ring", "Ring")}<th></th></tr></thead><tbody>
          ${shown.map((r, i) => `<tr data-row="${i}" class="${EX.checked.has(r.key) ? "chk" : ""}"><td class="cb"><input type="checkbox" data-excheck="${i}" ${EX.checked.has(r.key) ? "checked" : ""}></td><td><span class="ob ob-${r.obj}">${OBJ_LABEL[r.obj]}</span></td><td>${esc(r.name)}</td><td>${esc(r.type)}${r.traits.length ? `<div class="tr">${r.traits.map(esc).join(" · ")}</div>` : ""}</td><td>${esc(r.system)}</td><td>${esc(r.sector)}${r.region === "Core" ? ' <span class="tag core">Core</span>' : ""}</td><td>${r.owner ? `<span class="sw" style="background:${esc((DE.factionById(S.p, r.owner) || {}).color || "#555")}"></span>` : ""}${esc(facName(r.owner))}${r.colony ? ' <span class="n">colony</span>' : ""}</td><td>${r.ring === "" ? "" : r.ring}</td><td class="del"><button class="icon danger" data-exdel="${i}" title="Delete this ${OBJ_LABEL[r.obj].toLowerCase()} (Ctrl+Z to undo)">✕</button></td></tr>`).join("")}
        </tbody></table>${res.length > CAP ? `<div class="hint" style="padding:6px">Showing the first ${CAP} of ${res.length.toLocaleString()}. Refine the search to narrow it down.</div>` : ""}</div>
        <div class="btns"><button class="danger" data-exact="delchecked" ${EX.checked.size ? "" : "disabled"}>🗑 Delete checked (${EX.checked.size})</button><button class="danger" data-exact="delall" ${res.length ? "" : "disabled"}>🗑 Delete all ${res.length.toLocaleString()} matches</button><button data-exact="selectall">Select the ${sysSet.size} matching systems on the map</button><button data-exact="csv">Export results (CSV)</button><span class="hint">Click a row to fly there · double-click to open the solar system</span></div>
      </div>`;
    EX.shown = shown;
    const nw = el.querySelector(".ex-tablewrap"); if (nw) nw.scrollTop = keepScroll;
    redraw();
  }
  function exInput(e) {
    const t = e.target;
    if (t.id === "exQ") { EX.q = t.value; clearTimeout(EX.t); EX.t = setTimeout(() => { const pos = t.selectionStart; renderExplorer(); const q = $("#exQ"); q.focus(); q.setSelectionRange(pos, pos); }, 140); return; }
    if (e.type !== "change") return;
    if (t.dataset.exf) { EX.f[t.dataset.exf] = t.value; if (t.dataset.exf === "obj") EX.f.type = ""; renderExplorer(); }
    if (t.dataset.exgroup != null) { EX.group = t.value; renderExplorer(); }
    if (t.dataset.exhl != null) { EX.highlight = t.checked; renderExplorer(); }
  }
  function exClick(e) {
    const t = e.target;
    if (t.dataset.excheckall != null) { for (const r of EX.shown) t.checked ? EX.checked.add(r.key) : EX.checked.delete(r.key); renderExplorer(); return; }
    if (t.dataset.excheck != null) { const r = EX.shown[+t.dataset.excheck]; t.checked ? EX.checked.add(r.key) : EX.checked.delete(r.key); renderExplorer(); return; }
    const dl = t.closest("[data-exdel]");
    if (dl) { const r = EX.shown[+dl.dataset.exdel]; deleteRows([r]); return; }
    const a = t.closest("[data-exact]");
    if (a) {
      const k = a.dataset.exact;
      if (k === "close") { EX.open = false; renderExplorer(); }
      if (k === "refresh") { buildIndex(); renderExplorer(); toast("Re-indexed"); }
      if (k === "clear") { EX.q = ""; EX.f = noFilters(); renderExplorer(); }
      if (k === "selectall") { S.selected = new Set(exFilter().map((r) => r.sysId)); if (S.view !== "galaxy") closeSystem(); setTool("select"); renderInspector(); redraw(); toast(S.selected.size + " systems selected"); }
      if (k === "csv") exportCSV();
      if (k === "delchecked") { const rows = EX.rows.filter((r) => EX.checked.has(r.key)); if (rows.length) askDelete(rows); }
      if (k === "delall") { const rows = exFilter(); if (rows.length) askDelete(rows); }
      return;
    }
    const pr = t.closest("[data-preset]");
    if (pr) { const [, P] = PRESETS[+pr.dataset.preset]; EX.q = P.q || ""; EX.f = Object.assign(noFilters(), P); delete EX.f.q; renderExplorer(); return; }
    const g = t.closest("[data-gk]");
    if (g) {
      const k = g.dataset.gk, map = { type: "type", cls: "cls", region: "region", theme: "theme", trait: "trait" };
      if (EX.group === "owner") { const fct = S.p.factions.find((x) => x.name === k); EX.f.owner = fct ? fct.id : ""; }
      else if (EX.group === "obj") { const ent = Object.entries(OBJ_LABEL).find(([, l]) => l === k); EX.f.obj = ent ? (ent[0] === "cloud" ? "belt" : ent[0]) : ""; }
      else if (map[EX.group]) EX.f[map[EX.group]] = k === "—" ? "" : k;
      else EX.q = k;
      renderExplorer(); return;
    }
    const sh = t.closest("[data-sort]");
    if (sh) { const k = sh.dataset.sort; EX.sort = EX.sort[0] === k ? [k, -EX.sort[1]] : [k, 1]; renderExplorer(); return; }
    const row = t.closest("[data-row]");
    if (row) {
      const r = EX.shown[+row.dataset.row], s = DE.systemById(S.p, r.sysId); if (!s) return;
      $$(".ex-table tr.on").forEach((x) => x.classList.remove("on")); row.classList.add("on");
      if (S.view !== "galaxy") closeSystem();
      S.selected = new Set([s.id]); G.cam.x = s.x; G.cam.y = s.y; G.cam.z = Math.max(G.cam.z, 0.9); renderInspector(); redraw();
    }
  }
  function exDbl(e) {
    const row = e.target.closest("[data-row]"); if (!row) return;
    const r = EX.shown[+row.dataset.row]; if (!DE.systemById(S.p, r.sysId)) return;
    openSystem(r.sysId);
    if (r.obj !== "system") {
      S.selBody = r.id; S.selMoon = null;
      if (r.obj === "moon") { const bd = sys().bodies.find((x) => x.id === r.id), j = bd ? (bd.moons || []).findIndex((m) => m.id === r.moonId) : -1; if (j >= 0) S.selMoon = { body: r.id, mi: j }; }
      renderInspector(); redraw();
    }
  }
  async function askDelete(rows) {
    const by = new Map(); for (const r of rows) by.set(OBJ_LABEL[r.obj], (by.get(OBJ_LABEL[r.obj]) || 0) + 1);
    const what = [...by.entries()].map(([k, n]) => `${n.toLocaleString()} ${k.toLowerCase()}${n === 1 ? "" : "s"}`).join(", ");
    const sysNote = rows.some((r) => r.obj === "system") ? "\n\nDeleting a system also removes everything in it and its hyperlanes." : "";
    if (await ask(`Delete ${what}?${sysNote}\n\nYou can undo this with Ctrl+Z.`, { ok: "Delete", danger: true })) deleteRows(rows);
  }
  // Remove explorer rows from the map (one undo step).
  function deleteRows(rows) {
    if (!rows.length) return;
    commit();
    const p = S.p, sysDel = new Set(rows.filter((r) => r.obj === "system").map((r) => r.sysId));
    let n = 0, skipped = 0;
    const bySys = new Map();
    for (const r of rows) { if (r.obj === "system" || sysDel.has(r.sysId)) continue; if (!bySys.has(r.sysId)) bySys.set(r.sysId, []); bySys.get(r.sysId).push(r); }
    for (const [sid, list] of bySys) {
      const s = DE.systemById(p, sid); if (!s) continue;
      const bodyDel = new Set(list.filter((r) => ["planet", "structure", "belt", "cloud"].includes(r.obj)).map((r) => r.id));
      const moonDel = new Set(list.filter((r) => r.obj === "moon").map((r) => r.moonId));
      const starIdx = list.filter((r) => r.obj === "star").map((r) => +r.id.split(":")[1]).sort((a, b) => b - a);
      const before = s.bodies.length; s.bodies = s.bodies.filter((b) => !bodyDel.has(b.id)); n += before - s.bodies.length;
      for (const b of s.bodies) if (b.moons) { const m0 = b.moons.length; b.moons = b.moons.filter((m) => !moonDel.has(m.id)); n += m0 - b.moons.length; }
      for (const i of starIdx) { if (s.stars.length > 1) { s.stars.splice(i, 1); n++; } else skipped++; }
      DE.designate(s);
      if (S.view === "system" && S.sysId === sid && S.selBody && (bodyDel.has(S.selBody) || S.selBody.startsWith("star:"))) S.selBody = null;
    }
    if (sysDel.size) {
      if (S.view === "system" && sysDel.has(S.sysId)) { S.view = "galaxy"; S.sysId = null; S.selBody = null; }
      n += sysDel.size; deleteSystems([...sysDel]);
    }
    for (const r of rows) EX.checked.delete(r.key);
    changed("owners"); buildIndex(); renderAll(); redraw();
    toast(`Deleted ${n.toLocaleString()} object${n === 1 ? "" : "s"}` + (skipped ? ` (${skipped} kept: a system needs at least one star)` : "") + " · Ctrl+Z to undo", 3500);
  }
  async function exportCSV() {
    const res = exFilter(), q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const lines = [["Object", "Name", "Type", "Class", "Traits", "System", "Sector", "Region", "Theme", "Layer", "Owner", "Ring"].join(",")];
    for (const r of res) lines.push([OBJ_LABEL[r.obj], r.name, r.type, r.cls, r.traits.join("; "), r.system, r.sector, r.region, r.theme, r.layer, facName(r.owner), r.ring].map(q).join(","));
    await DE.io.saveText(lines.join("\n"), (S.p.name || "galaxy").replace(/[^\w\- ]+/g, "") + "_explorer.csv", null, [{ name: "CSV", extensions: ["csv"] }]);
    toast(`Exported ${res.length} rows`);
  }
  function makeDraggable(el) {
    el.addEventListener("mousedown", (e) => {
      const h = e.target.closest("[data-drag]"); if (!h || e.target.closest("button")) return;
      const r = el.getBoundingClientRect(), pr = el.parentElement.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      const mv = (ev) => { el.style.left = DE.clamp(ev.clientX - pr.left - ox, 0, pr.width - 80) + "px"; el.style.top = DE.clamp(ev.clientY - pr.top - oy, 0, pr.height - 40) + "px"; el.style.right = "auto"; };
      const up = () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); };
      window.addEventListener("mousemove", mv); window.addEventListener("mouseup", up); e.preventDefault();
    });
    // keep map events from firing underneath
    for (const ev of ["mousedown", "wheel", "dblclick"]) el.addEventListener(ev, (e) => e.stopPropagation());
  }
  function toggleExplorer(force) {
    EX.open = force != null ? force : !EX.open;
    if (EX.open) { buildIndex(); renderExplorer(); setTimeout(() => { const q = $("#exQ"); if (q) q.focus(); }, 0); } else renderExplorer();
  }

  // ======================= boot =======================
  function boot() {
    resize();
    let restored = false;
    try { const m = DE.io.readAutosave(); if (m) { setProject(m); restored = true; toast("Restored your last session (autosave)"); } } catch (e) { toast("The autosave couldn't be read: " + e.message, 8000); }
    if (!restored) {
      const p = DE.newProject({ name: "The Derelict Reach", seed: 1337 });
      const o = Object.assign({}, DE.DEFAULT_GEN, { seed: 1337 });
      DE.generateGalaxy(p, o);
      // a small sample history so the timeline has something to play
      const K = [{ d: 1, l: "The Lex Accords are signed" }, { d: 40, l: "Marcher Rebellion" }, { d: 120, l: "Corsair raids on the frontier" }];
      const rng = DE.RNG(7);
      let owners = new Map(p.systems.map((s) => [s.id, s.owner]));
      const adj = new Map(p.systems.map((s) => [s.id, []])); for (const [a, b] of p.lanes) { adj.get(a).push(b); adj.get(b).push(a); }
      p.timeline.startDate = 0; p.timeline.startLabel = "The Fall of the Concordian Empire";
      K.forEach((k, i) => {
        const changes = {};
        for (let step = 0; step < 70; step++) {
          const s = rng.pick(p.systems), o2 = owners.get(s.id); if (!o2) continue;
          for (const n of adj.get(s.id)) if (owners.get(n) !== o2 && rng.chance(0.5)) { changes[n] = o2; owners.set(n, o2); }
        }
        if (i === 1) { const mag = p.systems.filter((s) => owners.get(s.id) === "magino").slice(0, 25); mag.forEach((s) => { changes[s.id] = "marcher"; owners.set(s.id, "marcher"); }); }
        p.timeline.keyframes.push({ id: DE.uid("KF"), date: k.d, label: k.l, changes });
      });
      setProject(p);
    }
    renderAll();
  }
  boot();
  // tools/shot.js (screenshots for checking the system view) opens the page as index.html#shot: a way in for it.
  if (location.hash === "#shot") window.DE_SHOT = { openSystem, V, S, redraw, renderInspector };
})();
