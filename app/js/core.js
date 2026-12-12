// Core: RNG, noise, project model, serialization, history.
(function () {
  const DE = window.DE;

  // ---------- RNG ----------
  DE.hashStr = function (s) {
    let h = 2166136261 >>> 0;
    s = String(s);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
  DE.RNG = function (seed) {
    let a = (typeof seed === "number" ? seed : DE.hashStr(seed)) >>> 0;
    const next = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.range = (lo, hi) => lo + next() * (hi - lo);
    next.int = (lo, hi) => Math.floor(lo + next() * (hi - lo + 1));
    next.pick = (arr) => arr[Math.floor(next() * arr.length)];
    next.chance = (p) => next() < p;
    next.weighted = (arr, wf) => {
      let tot = 0; for (const x of arr) tot += wf(x);
      let r = next() * tot;
      for (const x of arr) { r -= wf(x); if (r <= 0) return x; }
      return arr[arr.length - 1];
    };
    next.seed32 = () => Math.floor(next() * 2147483647);
    return next;
  };

  // ---------- Value noise ----------
  DE.Noise = function (seed) {
    const perm = new Uint16Array(512);
    const rng = DE.RNG(seed);
    const p = []; for (let i = 0; i < 256; i++) p.push(i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    const vals = new Float32Array(256); for (let i = 0; i < 256; i++) vals[i] = rng();
    const fade = (t) => t * t * (3 - 2 * t);
    const v = (x, y) => vals[perm[(perm[x & 255] + y) & 511] & 255];
    const n2 = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const u = fade(xf), w = fade(yf);
      const a = v(xi, yi), b = v(xi + 1, yi), c = v(xi, yi + 1), d = v(xi + 1, yi + 1);
      return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
    };
    return {
      n2,
      fbm(x, y, oct = 4) {
        let s = 0, amp = 0.5, f = 1, norm = 0;
        for (let i = 0; i < oct; i++) { s += amp * n2(x * f, y * f); norm += amp; amp *= 0.5; f *= 2; }
        return s / norm;
      },
    };
  };

  // ---------- Helpers ----------
  DE.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  DE.roman = function (n) {
    const m = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];
    let s = ""; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s;
  };
  DE.letter = (i) => String.fromCharCode(97 + (i % 26));
  DE.uid = (p) => p + "-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  DE.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  DE.hexToRgb = function (hex) {
    hex = (hex || "#888888").replace("#", "");
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  DE.rgba = (hex, a) => { const [r, g, b] = DE.hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
  DE.starType = (id) => DE.STAR_TYPES.find((s) => s.id === +id) || DE.STAR_TYPES[7];
  DE.planetType = (name) => DE.PLANET_TYPES.find((p) => p.name === name) || DE.PLANET_TYPES[6];

  // ---------- Names ----------
  DE.NameGen = function (rng, used) {
    used = used || new Set();
    const uniq = (fn) => { for (let i = 0; i < 40; i++) { const n = fn(); if (!used.has(n)) { used.add(n); return n; } } const n = fn() + " " + DE.roman(rng.int(2, 9)); used.add(n); return n; };
    return {
      used,
      system() {
        return uniq(() => rng.chance(0.62) ? rng.pick(DE.NAMES)
          : rng.pick(DE.GERMAN_PREFIX) + rng.pick(DE.GERMAN_SUFFIX));
      },
      proper() {
        return uniq(() => rng.pick(DE.MOON_SYL_A) + rng.pick(DE.MOON_SYL_B));
      },
      sector() {
        const tails = ["Reach","March","Expanse","Verge","Drift","Hollow","Marches","Deep","Expanse","Belt","Cluster","Gulf"];
        return uniq(() => (rng.chance(0.5) ? rng.pick(DE.NAMES) : rng.pick(DE.GERMAN_PREFIX) + rng.pick(DE.GERMAN_SUFFIX)) + " " + rng.pick(tails));
      },
    };
  };

  // ---------- Project ----------
  DE.newProject = function (opts) {
    opts = opts || {};
    const gw = opts.gw || opts.grid || 100, gh = opts.gh || opts.grid || 100;
    return {
      app: "DerelictEmpiresCartographer",
      version: 1,
      name: opts.name || "Untitled Galaxy",
      seed: opts.seed != null ? opts.seed : Math.floor(Math.random() * 1e9),
      gw, gh, // map bounds in chunks (width × height)
      cell: 40, // world units per grid cell
      layers: DE.defaultLayers(),
      calendar: { suffix: "AF", prefix: "Year " },
      factions: JSON.parse(JSON.stringify(DE.DEFAULT_FACTIONS)),
      themes: JSON.parse(JSON.stringify(DE.DEFAULT_THEMES)),
      sectors: [],
      cells: new Int16Array(gw * gh).fill(-1),
      density: null, // Float32Array gw*gh (galaxy glow), optional
      systems: [],
      lanes: [],
      timeline: { keyframes: [] },
      genOptions: null,
      nextSector: 0,
    };
  };

  DE.worldW = (p) => p.gw * p.cell;
  DE.worldH = (p) => p.gh * p.cell;
  DE.cellAt = function (p, x, y) {
    const cx = Math.floor(x / p.cell), cy = Math.floor(y / p.cell);
    if (cx < 0 || cy < 0 || cx >= p.gw || cy >= p.gh) return -1;
    return cy * p.gw + cx;
  };

  // ---------- Layers (bottom → top) ----------
  DE.defaultLayers = function () {
    return [
      { id: "L-glow", name: "Galaxy glow", kind: "fx", fx: "glow", visible: true, opacity: 1 },
      { id: "L-grid", name: "Chunk grid", kind: "fx", fx: "grid", visible: false, opacity: 1 },
      { id: "L-terr", name: "Territory", kind: "fx", fx: "territory", visible: true, opacity: 1 },
      { id: "L-lanes", name: "Hyperlanes", kind: "fx", fx: "lanes", visible: true, opacity: 1 },
      { id: "L-obl", name: "Oblivion", kind: "content", role: "oblivion", visible: true, opacity: 1 },
      { id: "L-core", name: "Core Worlds", kind: "content", role: "core", visible: true, opacity: 1 },
      { id: "L-labels", name: "Labels", kind: "fx", fx: "labels", visible: true, opacity: 1 },
    ];
  };
  DE.layerById = (p, id) => p.layers.find((L) => L.id === id) || null;
  DE.roleLayer = function (p, role) {
    let L = p.layers.find((x) => x.kind === "content" && x.role === role);
    if (!L) {
      L = { id: "L-" + role, name: role === "core" ? "Core Worlds" : "Oblivion", kind: "content", role, visible: true, opacity: 1 };
      const labels = p.layers.findIndex((x) => x.fx === "labels");
      p.layers.splice(labels < 0 ? p.layers.length : labels, 0, L);
    }
    return L;
  };
  // Put every sector/system on a valid content layer; upgrade old files.
  DE.migrate = function (p) {
    if (p.gw == null) { p.gw = p.grid || 100; p.gh = p.grid || 100; }
    delete p.grid;
    if (!p.layers) {
      p.layers = DE.defaultLayers();
      if (p.backdrop) {
        p.layers.splice(1, 0, { id: DE.uid("L"), name: "Backdrop", kind: "image", src: p.backdrop, x: 0, y: 0, w: DE.worldW(p), h: DE.worldH(p), opacity: p.backdropAlpha != null ? p.backdropAlpha : 0.5, blend: "source-over", visible: true });
      }
    }
    delete p.backdrop; delete p.backdropAlpha; delete p.backdropImg;
    for (const fx of ["glow", "grid", "territory", "lanes", "labels"]) if (!p.layers.some((L) => L.fx === fx)) {
      const d = DE.defaultLayers().find((L) => L.fx === fx); fx === "labels" ? p.layers.push(d) : p.layers.unshift(d);
    }
    // Wreckage Fields are gone: they're asteroid belts now (as the game reads them).
    for (const sys of p.systems || []) for (const b of sys.bodies || []) if (b.kind === "belt" && b.type === "Wreckage Field") b.type = "Asteroid Belt";
    const ids = new Set(p.layers.filter((L) => L.kind === "content").map((L) => L.id));
    for (const sec of p.sectors) if (!ids.has(sec.layer)) sec.layer = DE.roleLayer(p, sec.kind === "core" ? "core" : "oblivion").id;
    const secLayer = new Map(p.sectors.map((x) => [x.id, x]));
    for (const sys of p.systems) if (!ids.has(sys.layer) && !DE.layerById(p, sys.layer)) {
      const sec = secLayer.get(DE.sectorIdAt(p, sys.x, sys.y));
      sys.layer = sys.handcrafted ? DE.roleLayer(p, "core").id : sec ? sec.layer : DE.roleLayer(p, "oblivion").id;
    }
    return p;
  };

  // Resize map bounds: new size nw×nh chunks; ox/oy = chunks added on the left/top (negative crops).
  DE.resizeMap = function (p, nw, nh, ox, oy) {
    nw = Math.max(4, Math.round(nw)); nh = Math.max(4, Math.round(nh)); ox = Math.round(ox); oy = Math.round(oy);
    const cells = new Int16Array(nw * nh).fill(-1), dens = new Float32Array(nw * nh);
    for (let y = 0; y < p.gh; y++) for (let x = 0; x < p.gw; x++) {
      const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= nw || Y >= nh) continue;
      cells[Y * nw + X] = p.cells[y * p.gw + x]; if (p.density) dens[Y * nw + X] = p.density[y * p.gw + x];
    }
    const dx = ox * p.cell, dy = oy * p.cell, W = nw * p.cell, H = nh * p.cell;
    p.gw = nw; p.gh = nh; p.cells = cells; p.density = dens;
    for (const s of p.systems) { s.x += dx; s.y += dy; }
    const gone = new Set(p.systems.filter((s) => s.x < 0 || s.y < 0 || s.x >= W || s.y >= H).map((s) => s.id));
    p.systems = p.systems.filter((s) => !gone.has(s.id));
    p.lanes = p.lanes.filter(([a, b]) => !gone.has(a) && !gone.has(b));
    for (const kf of p.timeline.keyframes) for (const id of gone) if (kf.changes) delete kf.changes[id];
    for (const L of p.layers) if (L.kind === "image") { L.x += dx; L.y += dy; }
    for (const sec of p.sectors) { if (sec.seed) sec.seed = [sec.seed[0] + ox, sec.seed[1] + oy]; }
    return gone.size;
  };
  // The galaxy's extent in pixels: its sector cells and its systems (null when the map is empty).
  DE.contentBox = function (p) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < p.cells.length; i++) if (p.cells[i] >= 0) {
      const x = (i % p.gw) * p.cell, y = ((i / p.gw) | 0) * p.cell;
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x + p.cell > x1) x1 = x + p.cell; if (y + p.cell > y1) y1 = y + p.cell;
    }
    for (const s of p.systems) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y); }
    return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
  };
  // The transform that scales the galaxy (evenly, keeping its shape) to fill the bounds less `pad` chunks a side,
  // centred: x' = (x - from.x0) * k + to.x0.
  DE.fitTransform = function (p, pad) {
    const b = DE.contentBox(p); if (!b) return null;
    const pw = pad * p.cell, W = DE.worldW(p) - 2 * pw, H = DE.worldH(p) - 2 * pw;
    if (W <= 0 || H <= 0) return null;
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0, k = Math.min(W / bw, H / bh);
    return { k, from: b, tx: pw + (W - bw * k) / 2, ty: pw + (H - bh * k) / 2 };
  };
  // Fit the galaxy to the map bounds: systems, sector cells, galaxy glow, image layers and sector seeds are scaled
  // and centred together (a system's planets and lanes are untouched). Returns { k: the scale, moved: systems that
  // now share a chunk with another sector's system and so fall in its sector }, or null with nothing to fit.
  DE.fitGalaxyToBounds = function (p, pad) {
    const t = DE.fitTransform(p, pad == null ? 2 : pad); if (!t) return null;
    const { k, from } = t;
    const X = (x) => (x - from.x0) * k + t.tx, Y = (y) => (y - from.y0) * k + t.ty;
    const oldOf = (s) => DE.cellAt(p, s.x, s.y);
    // Cells: each new chunk takes the old chunk under its centre.
    const cells = new Int16Array(p.gw * p.gh).fill(-1), dens = p.density ? new Float32Array(p.gw * p.gh) : null;
    for (let cy = 0; cy < p.gh; cy++) for (let cx = 0; cx < p.gw; cx++) {
      const ox = ((cx + 0.5) * p.cell - t.tx) / k + from.x0, oy = ((cy + 0.5) * p.cell - t.ty) / k + from.y0;
      const o = DE.cellAt(p, ox, oy); if (o < 0) continue;
      cells[cy * p.gw + cx] = p.cells[o]; if (dens) dens[cy * p.gw + cx] = p.density[o];
    }
    // Systems keep their sector: a chunk that a system lands on takes the system's old sector (when shrinking,
    // sampling can miss a thin edge).
    const keepSector = p.systems.map((s) => { const o = oldOf(s); return o < 0 ? -1 : p.cells[o]; });
    p.systems.forEach((s, i) => {
      s.x = DE.clamp(X(s.x), 0, DE.worldW(p) - 1e-3); s.y = DE.clamp(Y(s.y), 0, DE.worldH(p) - 1e-3);
      const c = DE.cellAt(p, s.x, s.y); if (c >= 0 && keepSector[i] >= 0) cells[c] = keepSector[i];
    });
    p.cells = cells; if (dens) p.density = dens;
    // Two systems of different sectors in one chunk: the chunk can only be one sector's (shrinking does this).
    const moved = p.systems.filter((s, i) => keepSector[i] >= 0 && DE.sectorIdAt(p, s.x, s.y) !== keepSector[i]).length;
    for (const L of p.layers) if (L.kind === "image") { L.x = X(L.x); L.y = Y(L.y); L.w *= k; L.h *= k; }
    for (const sec of p.sectors) if (sec.seed) sec.seed = [Math.round(X(sec.seed[0] * p.cell) / p.cell), Math.round(Y(sec.seed[1] * p.cell) / p.cell)];
    return { k, moved };
  };
  DE.countCropped = function (p, nw, nh, ox, oy) {
    const dx = ox * p.cell, dy = oy * p.cell, W = nw * p.cell, H = nh * p.cell;
    return p.systems.filter((s) => s.x + dx < 0 || s.y + dy < 0 || s.x + dx >= W || s.y + dy >= H).length;
  };

  // Move a layer. Content layers move in whole chunks (their sectors move with them).
  DE.shiftLayer = function (p, L, dx, dy) {
    if (L.kind === "image") { L.x += dx; L.y += dy; return; }
    if (L.kind !== "content") return;
    const cx = Math.round(dx / p.cell), cy = Math.round(dy / p.cell);
    if (!cx && !cy) return;
    const mine = new Set(p.sectors.filter((s) => s.layer === L.id).map((s) => s.id));
    if (mine.size) {
      const cells = p.cells.slice(), dens = p.density ? p.density.slice() : null, moved = [];
      for (let i = 0; i < cells.length; i++) if (mine.has(p.cells[i])) { moved.push([i % p.gw, (i / p.gw) | 0, p.cells[i], dens ? dens[i] : 0]); cells[i] = -1; }
      for (const [x, y, v, d] of moved) {
        const X = x + cx, Y = y + cy; if (X < 0 || Y < 0 || X >= p.gw || Y >= p.gh) continue;
        cells[Y * p.gw + X] = v; if (dens) dens[Y * p.gw + X] = Math.max(dens[Y * p.gw + X], d);
      }
      p.cells = cells; if (dens) p.density = dens;
    }
    for (const s of p.systems) if (s.layer === L.id) { s.x += cx * p.cell; s.y += cy * p.cell; }
  };
  DE.sectorIdAt = function (p, x, y) { const c = DE.cellAt(p, x, y); return c < 0 ? -1 : p.cells[c]; };
  DE.sectorById = function (p, id) { return p.sectors.find((s) => s.id === id) || null; };
  DE.sectorOf = function (p, sys) { return DE.sectorById(p, DE.sectorIdAt(p, sys.x, sys.y)); };
  DE.themeById = function (p, id) { return p.themes.find((t) => t.id === id) || p.themes[0]; };
  DE.factionById = function (p, id) { return id ? p.factions.find((f) => f.id === id) || null : null; };
  DE.systemById = function (p, id) { return p.systems.find((s) => s.id === id) || null; };

  // Designations: "Cipolin I Corvax", moons "Cipolin I-a Helion", stars "Cipolin Primus"
  DE.designate = function (sys) {
    sys.stars.forEach((st, i) => { st.designation = sys.name + " " + (DE.STAR_DESIGNATIONS[i] || "Star " + (i + 1)); });
    const planets = sys.bodies.filter((b) => b.kind === "planet").sort((a, b) => a.ring - b.ring || a.angle - b.angle);
    planets.forEach((pl, i) => {
      pl.numeral = DE.roman(i + 1);
      pl.designation = sys.name + " " + pl.numeral + (pl.proper ? " " + pl.proper : "");
      (pl.moons || []).forEach((m, j) => {
        m.designation = sys.name + " " + pl.numeral + "-" + DE.letter(j) + (m.proper ? " " + m.proper : "");
      });
    });
    sys.bodies.filter((b) => b.kind !== "planet").forEach((b) => {
      // belts as the game names them (Galaxy/Belts.cpp beltLabel)
      const label = b.kind === "belt" ? (b.type === "Ice Field" ? b.type : "Belt") : b.kind === "cloud" ? "Cloud" : (b.type || "Structure");
      b.designation = b.proper ? b.proper : sys.name + " " + label + " (Ring " + b.ring + ")";
    });
  };

  // ---------- Serialization ----------
  function i16ToB64(arr) {
    const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    let s = ""; const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function b64ToBytes(b64) { const s = atob(b64); const u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
  DE.serialize = function (p, pretty) {
    const o = Object.assign({}, p);
    o.cells = i16ToB64(p.cells);
    o.density = p.density ? i16ToB64(new Int16Array(Array.from(p.density, (v) => Math.round(v * 1000)))) : null;
    // runtime-only keys start with "_" (loaded images, cached positions)
    return JSON.stringify(o, (k, v) => (k && k[0] === "_" ? undefined : v), pretty ? 1 : 0);
  };
  DE.deserialize = function (text) {
    const o = JSON.parse(text);
    if (o.app !== "DerelictEmpiresCartographer") throw new Error("Not a Derelict Empires Cartographer map file.");
    const base = DE.newProject({ gw: o.gw || o.grid, gh: o.gh || o.grid });
    const p = Object.assign(base, o);
    p.cells = new Int16Array(b64ToBytes(o.cells).buffer);
    if (o.density) { const d = new Int16Array(b64ToBytes(o.density).buffer); p.density = Float32Array.from(d, (v) => v / 1000); }
    p.timeline = p.timeline || { keyframes: [] };
    p.systems.forEach((s) => { s.bodies = s.bodies || []; s.stars = s.stars || []; });
    if (!o.layers) p.layers = null;
    return DE.migrate(p);
  };

  // ---------- History (undo/redo) ----------
  DE.History = function (limit) {
    const undo = [], redo = [];
    return {
      push(p) { undo.push(DE.serialize(p)); if (undo.length > (limit || 40)) undo.shift(); redo.length = 0; },
      undo(p) { if (!undo.length) return null; redo.push(DE.serialize(p)); return DE.deserialize(undo.pop()); },
      redo(p) { if (!redo.length) return null; undo.push(DE.serialize(p)); return DE.deserialize(redo.pop()); },
      clear() { undo.length = 0; redo.length = 0; },
      get canUndo() { return undo.length > 0; },
      get canRedo() { return redo.length > 0; },
    };
  };

  // ---------- Timeline ----------
  DE.sortedKeyframes = (p) => p.timeline.keyframes.slice().sort((a, b) => a.date - b.date);
  // Owner map (sysId -> factionId|"") at a given keyframe index (-1 = base state)
  DE.ownersAtIndex = function (p, idx) {
    const m = new Map();
    for (const s of p.systems) m.set(s.id, s.owner || "");
    const kfs = DE.sortedKeyframes(p);
    for (let i = 0; i <= idx && i < kfs.length; i++) {
      const ch = kfs[i].changes || {};
      for (const k in ch) if (m.has(k)) m.set(k, ch[k]);
    }
    return m;
  };
  DE.formatDate = function (p, d) {
    const c = p.calendar || {};
    const yr = Math.floor(d), mo = Math.floor((d - yr) * 12 + 1e-6);
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return (c.prefix || "") + yr + (c.showMonths ? " " + months[DE.clamp(mo, 0, 11)] : "") + " " + (c.suffix || "");
  };
})();
