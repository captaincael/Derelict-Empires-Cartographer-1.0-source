// Galaxy view renderer — draws the Photoshop-style layer stack (bottom → top),
// the map-bounds border, faction territory (HOI-style), sectors, lanes and systems.
(function () {
  const DE = window.DE;
  const PX_PER_CELL = 6;

  DE.Galaxy = function () {
    const G = {
      cam: { x: 2000, y: 2000, z: 0.2 },
      caches: {},
      showSectorBorders: true, showNames: true,
      mode: "political", // political | sectors | kind
    };

    const bgStars = [];
    { const r = DE.RNG(42); for (let i = 0; i < 900; i++) bgStars.push([r(), r(), r() * 1.2 + 0.2, r()]); }

    G.worldToScreen = (x, y, w, h, cam) => { cam = cam || G.cam; return [(x - cam.x) * cam.z + w / 2, (y - cam.y) * cam.z + h / 2]; };
    G.screenToWorld = (sx, sy, w, h, cam) => { cam = cam || G.cam; return [(sx - w / 2) / cam.z + cam.x, (sy - h / 2) / cam.z + cam.y]; };

    // Frame the whole map bounds
    G.frame = function (p, w, h, pad) {
      const WW = DE.worldW(p), WH = DE.worldH(p); pad = pad == null ? 0.08 : pad;
      G.cam.x = WW / 2; G.cam.y = WH / 2;
      G.cam.z = Math.min(w / (WW * (1 + pad)), h / (WH * (1 + pad)));
    };
    G.fitCam = function (p, w, h, pad) { const sv = Object.assign({}, G.cam); G.frame(p, w, h, pad); const c = Object.assign({}, G.cam); Object.assign(G.cam, sv); return c; };

    // Invalidate caches by key prefix (no arg = all)
    G.invalidate = function (what) {
      if (!what || what === "all") { G.caches = {}; return; }
      for (const pre of [].concat(what)) for (const k in G.caches) if (k.startsWith(pre)) delete G.caches[k];
    };

    const layerOf = (p) => { const m = new Map(); for (const L of p.layers) m.set(L.id, L); return m; };

    // ---------- Glow (nebula) ----------
    function glowCanvas(p) {
      if (G.caches.glow) return G.caches.glow;
      const NW = p.gw, NH = p.gh, c = document.createElement("canvas"); c.width = NW; c.height = NH;
      const ctx = c.getContext("2d"), img = ctx.createImageData(NW, NH);
      const nz = DE.Noise((p.seed || 1) + 999);
      for (let i = 0; i < NW * NH; i++) {
        const d = p.density ? p.density[i] || 0 : (p.cells[i] >= 0 ? 0.5 : 0);
        const x = i % NW, y = (i / NW) | 0, n = nz.fbm(x / 6, y / 6, 3);
        img.data[i * 4] = 70 + 90 * n + d * 60; img.data[i * 4 + 1] = 60 + 50 * d; img.data[i * 4 + 2] = 150 + 80 * (1 - n);
        img.data[i * 4 + 3] = DE.clamp(d * 0.55, 0, 0.75) * 255;
      }
      ctx.putImageData(img, 0, 0);
      return (G.caches.glow = c);
    }

    // ---------- Sector fill / borders per content layer ----------
    function sectorIdsOfLayer(p, L) { return new Set(p.sectors.filter((s) => s.layer === L.id).map((s) => s.id)); }
    function sectorCanvas(p, L, mode) {
      const key = "sector_" + mode + "_" + L.id;
      if (G.caches[key]) return G.caches[key];
      const NW = p.gw, NH = p.gh, c = document.createElement("canvas"); c.width = NW; c.height = NH;
      const ctx = c.getContext("2d"), img = ctx.createImageData(NW, NH);
      const colorOf = new Map();
      for (const s of p.sectors) if (s.layer === L.id) colorOf.set(s.id, DE.hexToRgb(mode === "kind" ? (s.kind === "core" ? "#d9b45a" : "#5b3f8f") : DE.themeById(p, s.theme).color));
      for (let i = 0; i < NW * NH; i++) {
        const col = colorOf.get(p.cells[i]); if (!col) continue;
        img.data[i * 4] = col[0]; img.data[i * 4 + 1] = col[1]; img.data[i * 4 + 2] = col[2]; img.data[i * 4 + 3] = 70;
      }
      ctx.putImageData(img, 0, 0);
      return (G.caches[key] = c);
    }
    function sectorBorders(p, L) {
      const key = "sborder_" + L.id;
      if (G.caches[key]) return G.caches[key];
      const NW = p.gw, NH = p.gh, cs = p.cell, mine = sectorIdsOfLayer(p, L);
      const core = new Set(p.sectors.filter((s) => s.layer === L.id && s.kind === "core").map((s) => s.id));
      const inner = new Path2D(), outer = new Path2D(), rim = new Path2D();
      const edge = (pa, x0, y0, x1, y1) => { pa.moveTo(x0, y0); pa.lineTo(x1, y1); };
      for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
        const a = p.cells[y * NW + x];
        const nb = [[x + 1, y, (x + 1) * cs, y * cs, (x + 1) * cs, (y + 1) * cs], [x, y + 1, x * cs, (y + 1) * cs, (x + 1) * cs, (y + 1) * cs]];
        for (const [xx, yy, x0, y0, x1, y1] of nb) {
          const b = xx < NW && yy < NH ? p.cells[yy * NW + xx] : -1;
          if (a === b || !(mine.has(a) || mine.has(b))) continue;
          edge(a < 0 || b < 0 || !mine.has(a) || !mine.has(b) ? outer : inner, x0, y0, x1, y1);
          if (core.has(a) !== core.has(b)) edge(rim, x0, y0, x1, y1);
        }
        if (x === 0 && mine.has(a)) edge(outer, 0, y * cs, 0, (y + 1) * cs);
        if (y === 0 && mine.has(a)) edge(outer, x * cs, 0, (x + 1) * cs, 0);
      }
      return (G.caches[key] = { inner, outer, rim });
    }

    // ---------- Territory ----------
    G.territory = function (p, owners, cacheKey, visibleSys) {
      const key = "terr_" + cacheKey;
      if (cacheKey != null && G.caches[key]) return G.caches[key];
      const NW = p.gw * PX_PER_CELL, NH = p.gh * PX_PER_CELL, scale = p.cell / PX_PER_CELL;
      const dist = new Float32Array(NW * NH).fill(1e12), own = new Int16Array(NW * NH).fill(-2);
      const fIndex = new Map(p.factions.map((f, i) => [f.id, i]));
      const Rp = Math.ceil((p.cell * 1.75) / scale);
      for (const s of visibleSys || p.systems) {
        const oi = fIndex.has(owners.get(s.id)) ? fIndex.get(owners.get(s.id)) : -1;
        const cx = s.x / scale, cy = s.y / scale;
        const x0 = Math.max(0, Math.floor(cx - Rp)), x1 = Math.min(NW - 1, Math.ceil(cx + Rp));
        const y0 = Math.max(0, Math.floor(cy - Rp)), y1 = Math.min(NH - 1, Math.ceil(cy + Rp));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
          if (d > Rp * Rp) continue;
          const i = y * NW + x;
          if (d < dist[i]) { dist[i] = d; own[i] = oi; }
        }
      }
      for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
        const c = Math.floor(y / PX_PER_CELL) * p.gw + Math.floor(x / PX_PER_CELL);
        if (p.cells[c] < 0 && own[y * NW + x] >= 0 && dist[y * NW + x] > (PX_PER_CELL * 0.9) ** 2) own[y * NW + x] = -1;
      }
      const c = document.createElement("canvas"); c.width = NW; c.height = NH;
      const ctx = c.getContext("2d"), img = ctx.createImageData(NW, NH);
      const cols = p.factions.map((f) => DE.hexToRgb(f.color));
      for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
        const i = y * NW + x, o = own[i]; if (o < 0) continue;
        let border = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= NW || yy >= NH || own[yy * NW + xx] !== o) { border = true; break; }
        }
        const col = cols[o];
        img.data[i * 4] = border ? Math.min(255, col[0] * 1.15 + 20) : col[0];
        img.data[i * 4 + 1] = border ? Math.min(255, col[1] * 1.15 + 20) : col[1];
        img.data[i * 4 + 2] = border ? Math.min(255, col[2] * 1.15 + 20) : col[2];
        img.data[i * 4 + 3] = border ? 235 : 105;
      }
      ctx.putImageData(img, 0, 0);
      const labels = [], seen = new Uint8Array(NW * NH), stack = [];
      for (let i = 0; i < NW * NH; i++) {
        if (own[i] < 0 || seen[i]) continue;
        const o = own[i]; let n = 0, sx = 0, sy = 0, minx = NW, maxx = 0, miny = NH, maxy = 0;
        stack.push(i); seen[i] = 1;
        while (stack.length) {
          const j = stack.pop(), x = j % NW, y = (j / NW) | 0;
          n++; sx += x; sy += y; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
          if (x > 0 && !seen[j - 1] && own[j - 1] === o) { seen[j - 1] = 1; stack.push(j - 1); }
          if (x < NW - 1 && !seen[j + 1] && own[j + 1] === o) { seen[j + 1] = 1; stack.push(j + 1); }
          if (y > 0 && !seen[j - NW] && own[j - NW] === o) { seen[j - NW] = 1; stack.push(j - NW); }
          if (y < NH - 1 && !seen[j + NW] && own[j + NW] === o) { seen[j + NW] = 1; stack.push(j + NW); }
        }
        if (n > PX_PER_CELL * PX_PER_CELL * 1.5) labels.push({ f: o, x: (sx / n) * scale, y: (sy / n) * scale, area: n * scale * scale, w: (maxx - minx) * scale, h: (maxy - miny) * scale });
      }
      const biggest = new Map(); for (const L of labels) biggest.set(L.f, Math.max(biggest.get(L.f) || 0, L.area));
      const res = { canvas: c, labels: labels.filter((L) => L.area >= biggest.get(L.f) * 0.35) };
      if (cacheKey != null) G.caches[key] = res;
      return res;
    };

    // ---------- Main render ----------
    // opts: owners, ownersKey, blend, selected, hoverId, laneStart, mouseWorld, brush, overlay, cam,
    //       layerDrag {id, dx, dy}, bounds {handles:bool, preview:{x0,y0,x1,y1} (chunks)}
    G.render = function (ctx, w, h, p, opts) {
      opts = opts || {};
      const cam = opts.cam || G.cam, z = cam.z, WW = DE.worldW(p), WH = DE.worldH(p);
      const LM = layerOf(p), drag = opts.layerDrag;
      const visLayer = (id) => { const L = LM.get(id); return !L || L.visible !== false; };
      const visSys = p.systems.filter((s) => visLayer(s.layer));
      const hiddenSig = p.layers.filter((L) => L.kind === "content" && L.visible === false).map((L) => L.id).join(",");
      const off = (s) => (drag && s.layer === drag.id ? [drag.dx, drag.dy] : [0, 0]);
      const posOf = (s) => { const o = off(s); return [s.x + o[0], s.y + o[1]]; };

      ctx.save();
      ctx.fillStyle = "#04060b"; ctx.fillRect(0, 0, w, h);
      for (const [sx, sy, sz, b] of bgStars) {
        const px = ((sx * w * 1.3 - cam.x * z * 0.02 * sz) % w + w) % w, py = ((sy * h * 1.3 - cam.y * z * 0.02 * sz) % h + h) % h;
        ctx.fillStyle = `rgba(200,210,255,${0.15 + b * 0.45})`; ctx.fillRect(px, py, sz, sz);
      }
      ctx.translate(w / 2, h / 2); ctx.scale(z, z); ctx.translate(-cam.x, -cam.y);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      // faint fill inside the map bounds
      ctx.fillStyle = "rgba(40,55,95,0.10)"; ctx.fillRect(0, 0, WW, WH);

      let terr = null;
      const getTerr = () => {
        if (terr || G.mode !== "political" || !opts.owners) return terr;
        terr = G.territory(p, opts.owners, opts.ownersKey + "|" + hiddenSig, visSys);
        return terr;
      };

      for (const L of p.layers) {
        if (L.visible === false) continue;
        ctx.globalAlpha = L.opacity != null ? L.opacity : 1;
        if (L.kind === "image") {
          if (!L._img) continue;
          const o = drag && drag.id === L.id ? [drag.dx, drag.dy] : [0, 0];
          ctx.globalCompositeOperation = L.blend || "source-over";
          ctx.drawImage(L._img, L.x + o[0], L.y + o[1], L.w, L.h);
          ctx.globalCompositeOperation = "source-over";
        } else if (L.kind === "fx") {
          if (L.fx === "glow") { ctx.globalCompositeOperation = "lighter"; ctx.drawImage(glowCanvas(p), 0, 0, WW, WH); ctx.globalCompositeOperation = "source-over"; }
          else if (L.fx === "grid") {
            if (z > 0.12) { ctx.strokeStyle = "rgba(120,140,200,0.10)"; ctx.lineWidth = 1 / z; ctx.beginPath();
              for (let i = 0; i <= p.gw; i++) { ctx.moveTo(i * p.cell, 0); ctx.lineTo(i * p.cell, WH); }
              for (let i = 0; i <= p.gh; i++) { ctx.moveTo(0, i * p.cell); ctx.lineTo(WW, i * p.cell); }
              ctx.stroke(); }
          } else if (L.fx === "territory") {
            const t = getTerr();
            if (t) {
              if (opts.blend && opts.blend.t > 0) {
                const t2 = G.territory(p, opts.blend.owners2, opts.blend.key2 + "|" + hiddenSig, visSys);
                const a0 = ctx.globalAlpha;
                ctx.globalAlpha = a0 * (1 - opts.blend.t); ctx.drawImage(t.canvas, 0, 0, WW, WH);
                ctx.globalAlpha = a0 * opts.blend.t; ctx.drawImage(t2.canvas, 0, 0, WW, WH);
                if (opts.blend.t > 0.5) terr = t2;
              } else ctx.drawImage(t.canvas, 0, 0, WW, WH);
            }
          } else if (L.fx === "lanes") {
            const byId = new Map(visSys.map((s) => [s.id, s]));
            ctx.lineWidth = Math.max(1 / z, 0.8); ctx.strokeStyle = "rgba(130,170,240,0.36)"; ctx.beginPath();
            for (const [a, b] of p.lanes) { const A = byId.get(a), B = byId.get(b); if (!A || !B) continue; const pa = posOf(A), pb = posOf(B); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); }
            ctx.stroke();
          } else if (L.fx === "labels") {
            drawLabels(ctx, p, z, getTerr(), LM);
          }
        } else if (L.kind === "content") {
          const o = drag && drag.id === L.id ? [drag.dx, drag.dy] : [0, 0];
          ctx.save(); ctx.translate(o[0], o[1]);
          if (G.mode === "sectors" || G.mode === "kind") ctx.drawImage(sectorCanvas(p, L, G.mode), 0, 0, WW, WH);
          if (G.showSectorBorders) {
            const sb = sectorBorders(p, L);
            ctx.lineWidth = Math.max(1.2 / z, 1.5); ctx.strokeStyle = G.mode === "political" ? "rgba(170,180,230,0.16)" : "rgba(200,210,255,0.4)"; ctx.stroke(sb.inner);
            ctx.lineWidth = Math.max(1.6 / z, 2); ctx.strokeStyle = "rgba(150,170,255,0.28)"; ctx.stroke(sb.outer);
            if (opts.coreRim !== false) { ctx.setLineDash([6 / z, 4 / z]); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = "rgba(230,190,90,0.6)"; ctx.stroke(sb.rim); ctx.setLineDash([]); }
          }
          ctx.restore();
          drawSystems(ctx, p, z, cam, w, h, visSys.filter((s) => s.layer === L.id), posOf);
        }
      }
      ctx.globalAlpha = 1;

      // overlays: lane rubber band, selection, hover, brush
      const byIdAll = new Map(p.systems.map((s) => [s.id, s]));
      const rs = DE.clamp(2.4 / z, 2.5, 14);
      if (opts.laneStart) { const A = byIdAll.get(opts.laneStart); if (A && opts.mouseWorld) { ctx.setLineDash([5 / z, 4 / z]); ctx.strokeStyle = "#9fd0ff"; ctx.lineWidth = 1.5 / z; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(opts.mouseWorld[0], opts.mouseWorld[1]); ctx.stroke(); ctx.setLineDash([]); } }
      const ring = (s, col, wd) => { const [x, y] = posOf(s); ctx.strokeStyle = col; ctx.lineWidth = wd / z; ctx.beginPath(); ctx.arc(x, y, rs * 3, 0, 6.283); ctx.stroke(); };
      if (opts.hoverId) { const s = byIdAll.get(opts.hoverId); if (s && visLayer(s.layer)) ring(s, "rgba(255,255,255,0.5)", 1.5); }
      if (opts.highlight && opts.highlight.size) {
        ctx.strokeStyle = "rgba(255,210,90,0.95)"; ctx.lineWidth = 2 / z; ctx.beginPath();
        for (const id of opts.highlight) { const s = byIdAll.get(id); if (!s || !visLayer(s.layer)) continue; const [x, y] = posOf(s); ctx.moveTo(x + rs * 4, y); ctx.arc(x, y, rs * 4, 0, 6.283); }
        ctx.stroke();
      }
      if (opts.selected) for (const id of opts.selected) { const s = byIdAll.get(id); if (s && visLayer(s.layer)) ring(s, "#7fd4ff", 2.2); }
      if (opts.brush) { ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 1.2 / z; ctx.setLineDash([4 / z, 3 / z]); ctx.beginPath(); ctx.arc(opts.brush.x, opts.brush.y, opts.brush.r, 0, 6.283); ctx.stroke(); ctx.setLineDash([]); }

      drawBounds(ctx, p, z, cam, w, h, opts.bounds);
      ctx.restore();
      if (opts.overlay) G.drawOverlay(ctx, w, h, p, opts);
    };

    function drawSystems(ctx, p, z, cam, w, h, list, posOf) {
      const rs = DE.clamp(2.4 / z, 2.5, 14), showNames = G.showNames && z > 0.55;
      ctx.font = `${11 / z}px "Segoe UI", sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      const x0 = cam.x - w / 2 / z - 80, x1 = cam.x + w / 2 / z + 80, y0 = cam.y - h / 2 / z - 80, y1 = cam.y + h / 2 / z + 80;
      for (const s of list) {
        const [sx, sy] = posOf(s);
        if (sx < x0 || sx > x1 || sy < y0 || sy > y1) continue;
        const st = DE.starType(s.stars[0] ? s.stars[0].type : 8);
        const r = rs * (0.75 + Math.min(st.r, 2) * 0.25);
        if (z > 0.35) { ctx.fillStyle = DE.rgba(st.glow, 0.25); ctx.beginPath(); ctx.arc(sx, sy, r * 2.4, 0, 6.283); ctx.fill(); }
        ctx.fillStyle = st.color; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.283); ctx.fill();
        if (s.stars.length > 1) { ctx.fillStyle = DE.starType(s.stars[1].type).color; ctx.beginPath(); ctx.arc(sx + r * 1.3, sy - r * 0.9, r * 0.55, 0, 6.283); ctx.fill(); }
        if (s.capital) { ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 1.5 / z; ctx.beginPath(); const q = r * 2.2; ctx.moveTo(sx, sy - q); ctx.lineTo(sx + q, sy); ctx.lineTo(sx, sy + q); ctx.lineTo(sx - q, sy); ctx.closePath(); ctx.stroke(); }
        if (s.surveyed) { ctx.strokeStyle = "rgba(120,230,210,0.85)"; ctx.lineWidth = 1.2 / z; ctx.beginPath(); ctx.arc(sx, sy, r * 1.6, 0, 6.283); ctx.stroke(); }
        if (s.locked && z > 0.4) { ctx.fillStyle = "#e6c35a"; ctx.fillRect(sx - r * 2.2, sy - r * 2.2, r * 0.9, r * 0.9); }
        if (showNames) { ctx.fillStyle = "rgba(225,230,255,0.85)"; ctx.fillText(s.name, sx + r * 2 + 2 / z, sy); }
      }
    }

    function drawLabels(ctx, p, z, terr, LM) {
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (terr) {
        // Biggest territories first; small states always get a readable label (allowed to spill
        // past their borders) and are nudged above/below their territory to avoid overlapping.
        const mapW = DE.worldW(p), mapH = DE.worldH(p), minFs = 14 / z, placed = [];
        const font = (fs) => `700 ${fs}px "Segoe UI", Rajdhani, sans-serif`;
        const items = terr.labels.filter((L) => p.factions[L.f]).slice().sort((a, b) => b.area - a.area);
        for (const L of items) {
          const name = p.factions[L.f].name.toUpperCase();
          let fs = Math.min(Math.sqrt(L.area) * 0.2, L.h * 0.3, Math.min(mapW, mapH) * 0.05);
          ctx.font = font(fs);
          let tw = ctx.measureText(name).width + fs * 0.12 * name.length;
          const maxW = Math.min(L.w * 0.8, mapW * 0.6);
          if (tw > maxW) { fs *= maxW / tw; tw = maxW; }
          if (fs < minFs) { tw *= minFs / fs; fs = minFs; }
          const pad = fs * 0.25, hit = (y) => placed.some((r) => L.x - tw / 2 - pad < r.x1 && L.x + tw / 2 + pad > r.x0 && y - fs / 2 - pad < r.y1 && y + fs / 2 + pad > r.y0);
          const tries = [L.y, L.y - L.h / 2 - fs * 0.7, L.y + L.h / 2 + fs * 0.7, L.y - fs * 1.3, L.y + fs * 1.3];
          const y = tries.find((t) => !hit(t)); const ly = y != null ? y : tries[0];
          placed.push({ x0: L.x - tw / 2, x1: L.x + tw / 2, y0: ly - fs / 2, y1: ly + fs / 2 });
          ctx.font = font(fs);
          ctx.save(); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = fs * 0.12 + "px";
          ctx.lineWidth = Math.max(fs * 0.16, 2.5 / z); ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.strokeText(name, L.x, ly);
          ctx.fillStyle = "rgba(255,255,255,0.86)"; ctx.fillText(name, L.x, ly); ctx.restore();
        }
      }
      if (G.mode === "sectors" || G.mode === "kind") for (const s of p.sectors) {
        const lay = LM.get(s.layer); if (lay && lay.visible === false) continue;
        if (!s.centroid || !s.cellCount) continue;
        const fs = Math.sqrt(s.cellCount) * p.cell * 0.13; if (fs * z < 8) continue;
        const cx = (s.centroid[0] + 0.5) * p.cell, cy = (s.centroid[1] + 0.5) * p.cell;
        ctx.font = `600 ${fs}px "Segoe UI", sans-serif`;
        ctx.fillStyle = s.kind === "core" ? "rgba(255,225,150,0.8)" : "rgba(220,225,255,0.6)"; ctx.fillText(s.name, cx, cy);
        ctx.font = `500 ${fs * 0.5}px "Segoe UI", sans-serif`; ctx.fillStyle = "rgba(200,205,240,0.5)";
        ctx.fillText((s.kind === "core" ? "CORE · " : "OBLIVION · ") + DE.themeById(p, s.theme).name, cx, cy + fs * 0.85);
      }
    }

    // ---------- Map bounds border ----------
    G.boundsHandles = function (p) {
      const W = DE.worldW(p), H = DE.worldH(p);
      return [["nw", 0, 0], ["n", W / 2, 0], ["ne", W, 0], ["e", W, H / 2], ["se", W, H], ["s", W / 2, H], ["sw", 0, H], ["w", 0, H / 2]];
    };
    function drawBounds(ctx, p, z, cam, w, h, b) {
      const W = DE.worldW(p), H = DE.worldH(p);
      // dim everything outside the bounds
      const ext = 1e6;
      ctx.fillStyle = "rgba(0,0,0,0.42)"; ctx.beginPath();
      ctx.rect(-ext, -ext, ext * 2 + W, ext * 2 + H); ctx.rect(0, 0, W, H); ctx.fill("evenodd");
      // frame
      ctx.strokeStyle = "rgba(120,160,230,0.25)"; ctx.lineWidth = 6 / z; ctx.strokeRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(170,200,255,0.75)"; ctx.lineWidth = 1.4 / z; ctx.strokeRect(0, 0, W, H);
      // corner brackets
      const q = Math.min(W, H) * 0.04; ctx.strokeStyle = "#e6c35a"; ctx.lineWidth = 2.5 / z; ctx.beginPath();
      for (const [x, y, dx, dy] of [[0, 0, 1, 1], [W, 0, -1, 1], [W, H, -1, -1], [0, H, 1, -1]]) { ctx.moveTo(x + dx * q, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * q); }
      ctx.stroke();
      // size label
      ctx.font = `600 ${12 / z}px "Segoe UI", sans-serif`; ctx.fillStyle = "rgba(200,215,255,0.75)"; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
      if (!(b && b.preview)) ctx.fillText(`${p.gw} × ${p.gh} chunks`, 0, -6 / z);
      if (b && b.preview) {
        const pv = b.preview, cs = p.cell;
        ctx.setLineDash([8 / z, 5 / z]); ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 2 / z;
        ctx.strokeRect(pv.x0 * cs, pv.y0 * cs, (pv.x1 - pv.x0) * cs, (pv.y1 - pv.y0) * cs); ctx.setLineDash([]);
        ctx.fillStyle = "#7fd4ff"; ctx.textBaseline = "bottom";
        ctx.fillText(`${pv.x1 - pv.x0} × ${pv.y1 - pv.y0} chunks` + (b.lost ? `  ·  ${b.lost} systems will be cropped` : ""), pv.x0 * cs, pv.y0 * cs - 6 / z);
      }
      if (b && b.handles) {
        const sz = 9 / z;
        for (const [, x, y] of G.boundsHandles(p)) { ctx.fillStyle = "#0d1220"; ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 1.5 / z; ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz); ctx.strokeRect(x - sz / 2, y - sz / 2, sz, sz); }
      }
    }

    // ---------- Cinematic overlay ----------
    G.drawOverlay = function (ctx, w, h, p, opts) {
      const ov = opts.overlay, u = Math.min(w, h) / 1080;
      ctx.save();
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      if (ov.title) { ctx.font = `600 ${22 * u}px "Segoe UI", sans-serif`; ctx.fillStyle = "rgba(220,225,255,0.75)"; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = 4 * u + "px"; ctx.fillText(ov.title.toUpperCase(), w / 2, 26 * u); ctx.letterSpacing = "0px"; }
      ctx.font = `700 ${52 * u}px "Segoe UI", sans-serif`; ctx.lineWidth = 6 * u; ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.strokeText(ov.date, w / 2, 56 * u); ctx.fillStyle = "#fff"; ctx.fillText(ov.date, w / 2, 56 * u);
      if (ov.caption) {
        ctx.globalAlpha = ov.captionAlpha != null ? ov.captionAlpha : 1;
        ctx.font = `500 ${28 * u}px "Segoe UI", sans-serif`;
        const tw = ctx.measureText(ov.caption).width + 50 * u;
        ctx.fillStyle = "rgba(5,8,16,0.72)"; ctx.fillRect(w / 2 - tw / 2, h - 110 * u, tw, 56 * u);
        ctx.fillStyle = "#e6c35a"; ctx.fillRect(w / 2 - tw / 2, h - 110 * u, 4 * u, 56 * u);
        ctx.fillStyle = "#f0f2ff"; ctx.textBaseline = "middle"; ctx.fillText(ov.caption, w / 2, h - 82 * u); ctx.globalAlpha = 1;
      }
      if (ov.board && ov.board.length) {
        const x = 28 * u, y0 = 28 * u, rowH = 34 * u, bw = 300 * u, max = ov.board[0].count || 1;
        ctx.fillStyle = "rgba(5,8,16,0.62)"; ctx.fillRect(x - 12 * u, y0 - 12 * u, bw + 24 * u, rowH * ov.board.length + 24 * u);
        ov.board.forEach((r, i) => {
          const y = y0 + i * rowH;
          ctx.fillStyle = DE.rgba(r.color, 0.9); ctx.fillRect(x, y + 5 * u, Math.max(4 * u, (bw - 60 * u) * (r.count / max)), rowH - 10 * u);
          ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.font = `600 ${15 * u}px "Segoe UI", sans-serif`;
          ctx.fillStyle = "#fff"; ctx.lineWidth = 3 * u; ctx.strokeStyle = "rgba(0,0,0,0.6)";
          ctx.strokeText(r.name, x + 8 * u, y + rowH / 2); ctx.fillText(r.name, x + 8 * u, y + rowH / 2);
          ctx.textAlign = "right"; ctx.fillText(String(r.count), x + bw, y + rowH / 2);
        });
      }
      if (ov.watermark) { ctx.textAlign = "right"; ctx.textBaseline = "bottom"; ctx.font = `500 ${14 * u}px "Segoe UI", sans-serif`; ctx.fillStyle = "rgba(220,225,255,0.4)"; ctx.fillText(ov.watermark, w - 20 * u, h - 16 * u); }
      ctx.restore();
    };

    // filter(s) -> bool decides which systems are hittable (visible/unlocked layers)
    G.hitSystem = function (p, wx, wy, radiusWorld, filter) {
      let best = null, bd = radiusWorld * radiusWorld;
      for (const s of p.systems) { if (filter && !filter(s)) continue; const d = (s.x - wx) ** 2 + (s.y - wy) ** 2; if (d < bd) { bd = d; best = s; } }
      return best;
    };
    G.hitLane = function (p, wx, wy, tol) {
      const byId = new Map(p.systems.map((s) => [s.id, s]));
      let best = -1, bd = tol;
      p.lanes.forEach(([a, b], i) => {
        const A = byId.get(a), B = byId.get(b); if (!A || !B) return;
        const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy; let t = l2 ? ((wx - A.x) * dx + (wy - A.y) * dy) / l2 : 0; t = DE.clamp(t, 0, 1);
        const d = Math.hypot(wx - A.x - t * dx, wy - A.y - t * dy); if (d < bd) { bd = d; best = i; }
      });
      return best;
    };
    return G;
  };
})();
