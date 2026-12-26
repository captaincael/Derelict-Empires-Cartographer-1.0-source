// Procedural generation: galaxy mask -> sectors (Core / Oblivion) -> systems -> lanes -> empires.
(function () {
  const DE = window.DE;

  DE.DEFAULT_GEN = {
    seed: 1337, gw: 100, gh: 100, shape: "spiral", arms: 4, twist: 3.2, armWidth: 0.55, size: 1.0, rotation: 0, bar: 0.32,
    sectorCount: 28, coreSectors: 3, density: 1.0, binaryChance: 0.18,
    lanesExtra: 0.45, laneReach: 3.2, maxDegree: 5,
    empires: 6, claimed: 0.55, maskImage: null,
    // How much the outline breaks into lobes and bays (buildDensity).
    lumpiness: 0,
  };
  // EVE's New Eden from above: an irregular, lobed blob with many regions.
  DE.EVE_PRESET = { shape: "irregular", lumpiness: 0.6, sectorCount: 64, coreSectors: 6, laneReach: 3.2, lanesExtra: 0.35 };

  // ---------- Galaxy mask / density ----------
  // ---------- Galaxy formations ----------
  DE.SHAPES = [
    ["spiral", "Spiral"], ["barred", "Barred spiral"], ["ringed", "Ringed spiral"], ["flocculent", "Flocculent"],
    ["lenticular", "Lenticular"], ["elliptical", "Elliptical"], ["disc", "Disc"], ["ring", "Ring"],
    ["cartwheel", "Cartwheel"], ["irregular", "Irregular"], ["clusters", "Clusters"], ["interacting", "Interacting pair"],
    ["shattered", "Shattered"], ["uniform", "Uniform field"], ["image", "From image…"],
  ];

  // Density field (0..~1.4) per chunk. Options: shape, seed, gw, gh, size (×map), rotation (deg),
  // arms, twist, armWidth, bar, and cx/cy/rscale to centre the galaxy on a point (e.g. the Core).
  DE.buildDensity = function (o, maskPixels) {
    const GW = o.gw || o.grid, GH = o.gh || o.grid, d = new Float32Array(GW * GH), M = Math.min(GW, GH);
    const cx = o.cx != null ? o.cx : GW / 2, cy = o.cy != null ? o.cy : GH / 2;
    const R = (M / 2) * (o.size || 1) * (o.rscale || 1);
    const rot = ((o.rotation || 0) * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);
    const nz = DE.Noise(o.seed + 11), nz2 = DE.Noise(o.seed + 23), nzL = DE.Noise(o.seed + 31), rng = DE.RNG(o.seed + 5);
    const lump = DE.clamp(o.lumpiness || 0, 0, 1);
    const arms = Math.max(1, o.arms || 4), twist = o.twist != null ? o.twist : 3.2, aw = o.armWidth || 0.55, barLen = o.bar || 0.32;
    const blobs = []; for (let i = 0; i < 9; i++) blobs.push([rng.range(-0.75, 0.75), rng.range(-0.75, 0.75), rng.range(0.12, 0.3)]);
    const shards = []; for (let i = 0; i < 30; i++) shards.push([rng.range(-1.1, 1.1), rng.range(-1.1, 1.1), rng.chance(0.27)]);
    // interacting pair: two discs + tidal bridge and tail (polyline)
    const gA = [-0.42, 0.14, 0.52], gB = [0.52, -0.24, 0.36];
    const tail = []; { const bez = (p0, p1, p2, t) => [(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]];
      for (let i = 0; i <= 24; i++) tail.push(bez([gA[0] + 0.3, gA[1] - 0.25], [0.15, -0.75], [gB[0], gB[1] - 0.1], i / 24));
      for (let i = 0; i <= 24; i++) tail.push(bez([gA[0] - 0.2, gA[1] + 0.35], [-0.2, 1.0], [0.55, 0.75], i / 24)); }
    const distPoly = (x, y, pts) => { let best = 1e9; for (let i = 0; i < pts.length - 1; i++) { if (i === 24) continue;
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let t = l2 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dd = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2; if (dd < best) best = dd; } return best; };
    const armF = (r, th, n, tw, w, phase, logBase) => {
      let a = 0;
      for (let k = 0; k < n; k++) {
        let dth = th - ((k / n) * Math.PI * 2 + (phase || 0) + Math.log(r / (logBase || 1) + 0.05) * tw);
        dth = Math.atan2(Math.sin(dth), Math.cos(dth));
        a = Math.max(a, Math.exp(-(dth * dth) / (w * w * 0.35)));
      }
      return a;
    };
    const spiralVal = (r, th, n) => {
      const bulge = Math.exp(-(r * r) / 0.035);
      return r > 0.98 ? 0 : Math.max(bulge, armF(r, th, arms, twist, aw) * Math.max(0, 1 - r) * 1.25) * (0.55 + 0.9 * n);
    };
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const px = (x + 0.5 - cx) / R, py = (y + 0.5 - cy) / R;
      const u = px * cr + py * sr, v = -px * sr + py * cr;
      const r = Math.hypot(u, v), th = Math.atan2(v, u);
      const n = nz.fbm(x / 9, y / 9, 4);
      let val = 0;
      switch (o.shape) {
        case "image": val = maskPixels ? maskPixels[y * GW + x] * (0.75 + 0.5 * n) : 0; break;
        case "spiral": val = spiralVal(r, th, n); break;
        case "barred": {
          const au = Math.abs(u);
          const bar = Math.exp(-(v * v) / 0.0045) * (au < barLen ? 1 : Math.exp(-((au - barLen) ** 2) / 0.004));
          const startW = DE.clamp((r - barLen * 0.75) / (barLen * 0.35), 0, 1);
          const arm = armF(Math.max(r, barLen), th, Math.max(2, arms), twist * 0.8, aw, 0, barLen) * startW * Math.max(0, 1 - r) * 1.35;
          val = r > 0.98 ? 0 : Math.max(Math.exp(-(r * r) / 0.02), bar * 0.95, arm) * (0.55 + 0.9 * n);
          break;
        }
        case "ringed": val = Math.max(spiralVal(r * 1.12, th, n), Math.exp(-((r - 0.88) ** 2) / 0.0035) * (0.55 + 0.9 * n)); break;
        case "flocculent": {
          const patch = nz2.fbm(x / 4.5, y / 4.5, 3);
          const arm = armF(r, th + (patch - 0.5) * 0.9, arms * 3, twist * 0.9, aw * 0.55) * Math.max(0, 1 - r) * 1.4;
          val = r > 0.98 ? 0 : Math.max(Math.exp(-(r * r) / 0.03), arm * (patch > 0.42 ? 1 : 0.12)) * (0.6 + 0.8 * n);
          break;
        }
        case "lenticular": { const e = Math.hypot(u, v * 2.4); val = Math.pow(Math.max(0, 1 - e), 0.7) * (0.8 + 0.4 * n) + Math.exp(-(e * e) / 0.03) * 0.6; break; }
        case "elliptical": { const e = Math.hypot(u * 0.8, v * 1.35); val = Math.max(0, 1 - e) * (0.6 + 0.8 * n); break; }
        case "disc": val = Math.max(0, 1 - r * 1.05) * (0.5 + 1.0 * n) + Math.exp(-(r * r) / 0.03) * 0.5; break;
        case "ring": val = Math.exp(-Math.pow(r - 0.62, 2) / 0.022) * (0.5 + n) + Math.exp(-(r * r) / 0.01) * 0.7; break;
        case "cartwheel": {
          const spk = Math.max(4, arms * 2);
          const ring = Math.exp(-((r - 0.78) ** 2) / 0.006) * (0.6 + 0.8 * n);
          const spoke = Math.exp(-(Math.sin((th * spk) / 2) ** 2) / 0.03) * (r > 0.14 && r < 0.78 ? 1 : 0) * (0.35 + 0.6 * n);
          val = Math.max(ring, spoke, Math.exp(-(r * r) / 0.012));
          break;
        }
        case "irregular": {
          const b = nz2.fbm(u * 1.7 + 10, v * 1.7 + 10, 4);
          val = DE.clamp((b - 0.4) * 3.2, 0, 1) * Math.max(0, 1.15 - r) + Math.exp(-((u - 0.18) ** 2 + (v + 0.12) ** 2) / 0.05) * 0.6 * n;
          break;
        }
        case "clusters": for (const [bx, by, br] of blobs) val = Math.max(val, Math.exp(-((u - bx) ** 2 + (v - by) ** 2) / (br * br))); val *= 0.5 + n; break;
        case "interacting": {
          for (const [gx, gy, gr] of [gA, gB]) {
            const lu = (u - gx) / gr, lv = (v - gy) / gr, lr = Math.hypot(lu, lv), lt = Math.atan2(lv, lu);
            if (lr < 1) val = Math.max(val, Math.max(Math.exp(-(lr * lr) / 0.04), armF(lr, lt, 2, 2.6, 0.6) * (1 - lr) * 1.3) * (0.55 + 0.9 * n));
          }
          val = Math.max(val, Math.exp(-distPoly(u, v, tail) / 0.005) * (0.35 + 0.8 * n));
          break;
        }
        case "shattered": {
          let f1 = 1e9, f2 = 1e9, gone = false;
          for (const [sx, sy, rm] of shards) { const dd = Math.hypot(u - sx, v - sy); if (dd < f1) { f2 = f1; f1 = dd; gone = rm; } else if (dd < f2) f2 = dd; }
          val = spiralVal(r, th, n) * (gone ? 0.05 : 1) * (f2 - f1 < 0.045 ? 0 : 1);
          break;
        }
        case "uniform": {
          const edge = DE.clamp(Math.min(x, GW - 1 - x, y, GH - 1 - y) / (Math.min(GW, GH) * 0.06), 0, 1);
          val = (0.45 + 0.7 * n) * edge;
          break;
        }
        default: val = spiralVal(r, th, n);
      }
      // Lumpiness: low-frequency lobes cut into the outline (more towards the rim), leaving bays between them.
      if (lump > 0 && o.shape !== "image" && o.shape !== "uniform") {
        const lobe = nzL.fbm(u * 1.6 + 5, v * 1.6 + 5, 3), rim = DE.clamp((r - 0.25) / 0.6, 0, 1);
        val *= 1 - lump * rim * DE.clamp((0.52 - lobe) * 4, 0, 1);
      }
      d[y * GW + x] = DE.clamp(val, 0, 1.4);
    }
    return d;
  };

  // Sector ids that survive Oblivion regeneration (Core + any layer other than Oblivion)
  DE.preservedSectorIds = function (p) {
    const obl = DE.roleLayer(p, "oblivion");
    return new Set(p.sectors.filter((s) => s.kind === "core" || s.layer !== obl.id).map((s) => s.id));
  };
  // Galaxy density centred on the Core, growing outward from the Core's outer border.
  DE.coreAwareDensity = function (p, o, maskPixels) {
    const GW = p.gw, GH = p.gh, keep = DE.preservedSectorIds(p), M = Math.min(GW, GH);
    const core = []; for (let i = 0; i < GW * GH; i++) if (keep.has(p.cells[i])) core.push(i);
    const o2 = Object.assign({}, o, { gw: GW, gh: GH });
    if (core.length && o.shape !== "image" && o.shape !== "uniform") {
      let sx = 0, sy = 0; for (const i of core) { sx += i % GW; sy += (i / GW) | 0; }
      o2.cx = sx / core.length + 0.5; o2.cy = sy / core.length + 0.5;
      let cr = 0; for (const i of core) cr = Math.max(cr, Math.hypot((i % GW) + 0.5 - o2.cx, ((i / GW) | 0) + 0.5 - o2.cy));
      // galaxy must comfortably contain the Core
      o2.rscale = Math.max(1, (cr * 1.8) / ((M / 2) * (o.size || 1)));
    }
    const d = DE.buildDensity(o2, maskPixels);
    if (core.length) {
      // distance (chunks) from the Core border → Oblivion starts right at the edge, no void moat
      const dist = new Int16Array(GW * GH).fill(-1), q = [];
      for (const i of core) { dist[i] = 0; q.push(i); }
      for (let h = 0; h < q.length; h++) {
        const i = q[h], x = i % GW, y = (i / GW) | 0, di = dist[i]; if (di >= 14) continue;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue; const j = ny * GW + nx;
          if (dist[j] < 0) { dist[j] = di + 1; q.push(j); }
        }
      }
      for (let i = 0; i < GW * GH; i++) {
        if (dist[i] === 0) d[i] = Math.max(d[i], 0.5);
        else if (dist[i] > 0) d[i] = Math.max(d[i], 0.55 * Math.exp(-(dist[i] - 1) / 3.2));
      }
    }
    return d;
  };

  // ---------- Sectors ----------
  // keepCore: preserve existing Core sectors (and their cells) — only Oblivion is rebuilt.
  DE.genSectors = function (p, o, keepSet) {
    const keepCore = !!keepSet;
    const GW = p.gw, GH = p.gh, G = GW, rng = DE.RNG(o.seed + 101), nz = DE.Noise(o.seed + 77);
    const names = DE.NameGen(rng, new Set());
    const coreIds = new Set();
    if (keepCore) p.sectors.filter((s) => keepSet.has(s.id)).forEach((s) => { coreIds.add(s.id); names.used.add(s.name); });
    const inGalaxy = (i) => p.density[i] > 0.16;
    // Cells available for new sectors
    const free = [];
    for (let i = 0; i < GW * GH; i++) {
      if (keepCore && coreIds.has(p.cells[i])) continue;
      if (inGalaxy(i)) free.push(i); else if (!(keepCore && coreIds.has(p.cells[i]))) p.cells[i] = -1;
    }
    const keptSectors = keepCore ? p.sectors.filter((s) => coreIds.has(s.id)) : [];
    p.sectors = keptSectors;
    let nextId = keepCore ? Math.max(-1, ...keptSectors.map((s) => s.id)) + 1 : 0;
    const want = Math.max(1, Math.round(o.sectorCount - keptSectors.length));
    // Best-candidate seed placement
    const seeds = [];
    for (let k = 0; k < want && free.length; k++) {
      let best = null, bestD = -1;
      for (let c = 0; c < 18; c++) {
        const i = free[Math.floor(rng() * free.length)];
        const x = i % G, y = (i / G) | 0;
        let md = 1e9; for (const s of seeds) md = Math.min(md, (s.x - x) ** 2 + (s.y - y) ** 2);
        if (md > bestD) { bestD = md; best = { x, y }; }
      }
      seeds.push(best);
    }
    // Sort seeds by distance to centre so the innermost become Core when not keeping core
    const c0 = GW / 2, c1 = GH / 2;
    seeds.sort((a, b) => Math.hypot(a.x - c0, a.y - c1) - Math.hypot(b.x - c0, b.y - c1));
    const oblThemes = p.themes.filter((t) => t.id !== "core");
    const book = DE.NameBook(p, "sectors", o.seed + 505); // the map's sector name files, if any
    seeds.forEach((s, k) => {
      const isCore = !keepCore && k < o.coreSectors;
      const theme = isCore ? "core" : rng.pick(oblThemes).id;
      p.sectors.push({ id: nextId + k, name: names.sector(), kind: isCore ? "core" : "oblivion", theme, seed: [s.x, s.y], locked: false, layer: DE.roleLayer(p, isCore ? "core" : "oblivion").id });
      if (book) book.sector(p.sectors[p.sectors.length - 1]);
    });
    // Assign free cells to nearest (warped) seed => organic borders
    for (const i of free) {
      const x = i % G, y = (i / G) | 0;
      const wx = x + (nz.fbm(x / 7, y / 7, 3) - 0.5) * 9, wy = y + (nz.fbm(x / 7 + 40, y / 7 + 40, 3) - 0.5) * 9;
      let best = -1, bd = 1e18;
      for (let k = 0; k < seeds.length; k++) { const dd = (seeds[k].x - wx) ** 2 + (seeds[k].y - wy) ** 2; if (dd < bd) { bd = dd; best = k; } }
      p.cells[i] = best < 0 ? -1 : nextId + best;
    }
    p.nextSector = nextId + seeds.length;
    DE.cleanupSectors(p);
  };

  DE.cleanupSectors = function (p) {
    const counts = new Map();
    for (const c of p.cells) if (c >= 0) counts.set(c, (counts.get(c) || 0) + 1);
    p.sectors = p.sectors.filter((s) => counts.has(s.id) || s.kind === "core");
    for (const s of p.sectors) {
      // recompute centroid
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < p.cells.length; i++) if (p.cells[i] === s.id) { sx += i % p.gw; sy += (i / p.gw) | 0; n++; }
      s.centroid = n ? [sx / n, sy / n] : s.seed || [0, 0];
      s.cellCount = n;
    }
  };

  // ---------- Systems ----------
  DE.genSystemContents = function (sys, theme, rng, names) {
    const o = { binaryChance: 0.18 };
    const st = rng.weighted(DE.STAR_TYPES, (s) => s.weight);
    sys.stars = [{ type: st.id, scale: +(st.r * rng.range(0.85, 1.15)).toFixed(2) }];
    if (rng.chance(o.binaryChance)) {
      const s2 = rng.weighted(DE.STAR_TYPES.filter((s) => s.r <= st.r + 0.2), (s) => s.weight);
      sys.stars.push({ type: s2.id, scale: +(s2.r * rng.range(0.7, 1.0)).toFixed(2) });
    }
    sys.baseHeat = st.heat;
    const rings = DE.clamp(Math.round(rng.range(3, 8) + st.r * 1.2), 2, 11);
    sys.rings = rings;
    sys.bodies = [];
    for (let ring = 1; ring <= rings; ring++) {
      const heat = DE.ringHeat(sys, ring);
      const r = rng();
      const pStruct = 0.05 + theme.structures * 0.12;
      if (r < 0.6) sys.bodies.push(DE.genPlanet(ring, heat, theme, rng, names));
      else if (r < 0.72) sys.bodies.push({ id: DE.uid("B"), kind: "belt", ring, angle: 0, type: (rng.chance(theme.despoiled), heat <= 2 ? "Ice Field" : "Asteroid Belt"), traits: [] }); // the roll stays, so a seed still makes the same galaxy
      else if (r < 0.77) sys.bodies.push({ id: DE.uid("B"), kind: "cloud", ring, angle: rng.range(0, 6.283), type: "Gas Cloud", traits: [] });
      else if (r < 0.77 + pStruct) {
        const pool = theme.id === "locust" ? ["Locust Spire", "Megastructure", "Research Station"]
          : theme.id === "battlefields" || theme.id === "echoes" ? ["Derelict Hulk", "Orbital Defense Station", "Black Estoc Battlestation"]
          : DE.STRUCTURE_TYPES.slice(0, 8);
        sys.bodies.push({ id: DE.uid("B"), kind: "structure", ring, angle: rng.range(0, 6.283), type: rng.pick(pool), traits: [], derelict: rng.chance(0.4 + theme.ruins * 0.5) });
      }
    }
    DE.designate(sys);
    DE.tiltSystem(sys, "fill"); DE.eccSystem(sys, "fill"); // orbit tilts and shapes come from each body's id, so they don't change the random rolls above
  };

  DE.ringHeat = function (sys, ring) {
    const base = sys.baseHeat != null ? sys.baseHeat : 6;
    const rings = sys.rings || 6;
    return DE.clamp(Math.round((base + 2 - (ring - 1) * ((base + 3) / Math.max(rings, 3))) * 10) / 10, 0, 10);
  };

  DE.genPlanet = function (ring, heat, theme, rng, names) {
    const despoiled = rng.chance(theme.despoiled);
    let pool = DE.PLANET_TYPES.filter((t) => (despoiled ? t.cls === "Despoiled" : t.cls !== "Despoiled") && heat >= t.heat[0] - 0.5 && heat <= t.heat[1] + 0.5);
    if (!pool.length) pool = DE.PLANET_TYPES.filter((t) => t.cls === "Dead");
    const t = rng.weighted(pool, (x) => (x.cls === "Virgin" ? 0.45 : 1) * (x.name === "Gas Giant" && heat < 4 ? 3 : 1));
    const size = +rng.range(t.size[0], t.size[1]).toFixed(2);
    let roll; // the built-in name is always rolled, so a seed makes the same galaxy with or without name files
    const pl = { id: DE.uid("P"), kind: "planet", ring, angle: rng.range(0, 6.283), type: t.name, size, traits: [], moons: [], proper: (roll = rng()) < 0.65 ? names.proper() : "", seed: rng.seed32(), notes: "" };
    if (names.book) names.book.planet(pl, roll, names.key);
    // Traits
    if (heat >= 8.5) pl.traits.push(rng.chance(0.5) ? "Extremely Hot" : "Hot"); else if (heat <= 1.5) pl.traits.push(rng.chance(0.5) ? "Extreme Cold" : "Cold");
    if (t.cls === "Virgin" && rng.chance(0.6)) pl.traits.push(rng.pick(DE.TRAITS.Positive));
    if (t.cls === "Despoiled") pl.traits.push(rng.pick(DE.TRAITS.Despoiled));
    if (rng.chance(0.35)) pl.traits.push(rng.pick(DE.TRAITS.Negative));
    if (rng.chance(theme.ruins * (t.cls === "Dead" ? 0.3 : 0.8))) pl.traits.push(rng.pick(DE.TRAITS.Special));
    pl.traits = [...new Set(pl.traits)];
    const moonN = t.name === "Gas Giant" ? rng.int(1, 4) : rng.chance(0.4) ? rng.int(1, 2) : 0;
    for (let i = 0; i < moonN; i++) {
      const mt = rng.pick(DE.PLANET_TYPES.filter((x) => ["Barren", "Frozen", "Cryovolcanic", "Volcanic", "Rocky-Unstable", "Water", "Toxic"].includes(x.name)));
      pl.moons.push({ id: DE.uid("M"), type: mt.name, size: +rng.range(0.15, 0.45).toFixed(2), proper: rng.chance(0.5) ? names.proper() : "", traits: [], angle: rng.range(0, 6.283) });
    }
    DE.rollDisc(pl, heat); // from the planet's own seed, so the rolls above and after stay the same
    return pl;
  };

  // Empty, locked, handcrafted system for building Core worlds by hand.
  DE.emptySystem = function (p, x, y) {
    const names = DE.NameGen(DE.RNG(Math.random() * 1e9), new Set(p.systems.map((s) => s.name)));
    const sys = { id: DE.uid("SYS"), name: names.system(), x, y, owner: "", capital: false, notes: "", lore: "", seed: Math.floor(Math.random() * 2147483647),
      stars: [{ type: 8, scale: 1.0 }], bodies: [], baseHeat: 6, rings: 6, locked: true, handcrafted: true, layer: DE.roleLayer(p, "core").id };
    DE.designate(sys);
    return sys;
  };

  DE.newSystem = function (p, x, y, rng, names) {
    rng = rng || DE.RNG(Math.random() * 1e9);
    names = names || DE.NameGen(rng, new Set(p.systems.map((s) => s.name)));
    const sec = DE.sectorById(p, DE.sectorIdAt(p, x, y));
    const theme = DE.themeById(p, sec ? sec.theme : "frontier");
    const sys = { id: DE.uid("SYS"), name: names.system(), x, y, owner: "", capital: false, notes: "", seed: rng.seed32(), stars: [], bodies: [] };
    if (!names.book) DE.useNameLists(names, p, sec ? sec.id : 0);
    DE.genSystemContents(sys, theme, rng, names);
    return sys;
  };

  DE.genSystems = function (p, o, onlySectorIds) {
    const G = p.gw, cs = p.cell;
    const rng = DE.RNG(o.seed + 303);
    const names = DE.useNameLists(DE.NameGen(rng, new Set(p.systems.map((s) => s.name))), p, 0, o.seed + 404);
    const added = [];
    for (let i = 0; i < p.gw * p.gh; i++) {
      const sid = p.cells[i]; if (sid < 0) continue;
      if (onlySectorIds && !onlySectorIds.has(sid)) continue;
      const sec = DE.sectorById(p, sid); if (!sec) continue;
      const theme = DE.themeById(p, sec.theme);
      const dens = p.density ? p.density[i] : 0.6;
      const prob = DE.clamp(theme.density * o.density * (0.35 + dens * 0.9), 0, 0.92);
      if (!rng.chance(prob)) continue; // void cell
      const x = ((i % G) + 0.5 + rng.range(-0.33, 0.33)) * cs, y = (((i / G) | 0) + 0.5 + rng.range(-0.33, 0.33)) * cs;
      const sys = { id: DE.uid("SYS"), name: names.system(), x, y, owner: "", capital: false, notes: "", seed: rng.seed32(), stars: [], bodies: [], layer: sec.layer || DE.roleLayer(p, "oblivion").id };
      names.key = sid;
      DE.genSystemContents(sys, theme, rng, names);
      p.systems.push(sys); added.push(sys);
    }
    return added;
  };

  // ---------- Lanes ----------
  function segIntersect(a, b, c, d) {
    const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
    return o1 * o2 < 0 && o3 * o4 < 0;
  }
  function distPtSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0; t = DE.clamp(t, 0, 1);
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  DE.genLanes = function (p, o, keepExisting) {
    const rng = DE.RNG(o.seed + 909), cs = p.cell, reach = o.laneReach * cs;
    const byId = new Map(p.systems.map((s) => [s.id, s]));
    if (!keepExisting) p.lanes = [];
    p.lanes = p.lanes.filter(([a, b]) => byId.has(a) && byId.has(b));
    // spatial hash
    const B = cs * 2, hash = new Map();
    const key = (x, y) => Math.floor(x / B) + "," + Math.floor(y / B);
    for (const s of p.systems) { const k = key(s.x, s.y); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(s); }
    const near = (x, y, r) => { const out = []; const n = Math.ceil(r / B); const bx = Math.floor(x / B), by = Math.floor(y / B);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const a = hash.get((bx + i) + "," + (by + j)); if (a) out.push(...a); } return out; };
    const cand = [], seen = new Set();
    for (const s of p.systems) {
      const ns = near(s.x, s.y, reach).filter((t) => t !== s).map((t) => [t, Math.hypot(t.x - s.x, t.y - s.y)]).filter((x) => x[1] <= reach).sort((a, b) => a[1] - b[1]).slice(0, 7);
      for (const [t, d] of ns) { const k = s.id < t.id ? s.id + "|" + t.id : t.id + "|" + s.id; if (seen.has(k)) continue; seen.add(k); cand.push([s, t, d]); }
    }
    cand.sort((a, b) => a[2] - b[2]);
    // edge buckets for crossing checks
    const eb = new Map(); const deg = new Map();
    const lanesSet = new Set(p.lanes.map(([a, b]) => (a < b ? a + "|" + b : b + "|" + a)));
    const addBuckets = (a, b) => { const minx = Math.floor(Math.min(a.x, b.x) / B), maxx = Math.floor(Math.max(a.x, b.x) / B), miny = Math.floor(Math.min(a.y, b.y) / B), maxy = Math.floor(Math.max(a.y, b.y) / B);
      for (let i = minx; i <= maxx; i++) for (let j = miny; j <= maxy; j++) { const k = i + "," + j; if (!eb.has(k)) eb.set(k, []); eb.get(k).push([a, b]); } };
    const crosses = (a, b) => { const minx = Math.floor(Math.min(a.x, b.x) / B), maxx = Math.floor(Math.max(a.x, b.x) / B), miny = Math.floor(Math.min(a.y, b.y) / B), maxy = Math.floor(Math.max(a.y, b.y) / B);
      for (let i = minx; i <= maxx; i++) for (let j = miny; j <= maxy; j++) { const l = eb.get(i + "," + j); if (l) for (const [c, d] of l) { if (c === a || c === b || d === a || d === b) continue; if (segIntersect(a, b, c, d)) return true; } } return false; };
    const blocked = (a, b) => { for (const t of near((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) / 2 + cs)) { if (t === a || t === b) continue; if (distPtSeg(t, a, b) < cs * 0.28) return true; } return false; };
    for (const [a, b] of p.lanes) { const A = byId.get(a), Bs = byId.get(b); addBuckets(A, Bs); deg.set(a, (deg.get(a) || 0) + 1); deg.set(b, (deg.get(b) || 0) + 1); }
    // union-find
    const parent = new Map(p.systems.map((s) => [s.id, s.id]));
    const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    for (const [a, b] of p.lanes) parent.set(find(a), find(b));
    const add = (a, b) => { p.lanes.push([a.id, b.id]); lanesSet.add(a.id < b.id ? a.id + "|" + b.id : b.id + "|" + a.id); addBuckets(a, b); deg.set(a.id, (deg.get(a.id) || 0) + 1); deg.set(b.id, (deg.get(b.id) || 0) + 1); parent.set(find(a.id), find(b.id)); };
    const themeOf = (s) => { const sec = DE.sectorOf(p, s); return DE.themeById(p, sec ? sec.theme : "frontier"); };
    // pass 1: spanning forest
    for (const [a, b] of cand) {
      if (find(a.id) === find(b.id)) continue;
      if (crosses(a, b) || blocked(a, b)) continue;
      add(a, b);
    }
    // pass 2: extra lanes, thinned by theme (Quarantine has few lanes)
    for (const [a, b] of cand) {
      const k = a.id < b.id ? a.id + "|" + b.id : b.id + "|" + a.id; if (lanesSet.has(k)) continue;
      if ((deg.get(a.id) || 0) >= o.maxDegree || (deg.get(b.id) || 0) >= o.maxDegree) continue;
      const tl = (themeOf(a).lanes + themeOf(b).lanes) / 2;
      if (!rng.chance(o.lanesExtra * tl)) continue;
      if (crosses(a, b) || blocked(a, b)) continue;
      add(a, b);
    }
    // pass 3: bridge isolated clusters so the whole galaxy is reachable
    for (let guard = 0; guard < 400; guard++) {
      const comps = new Map();
      for (const s of p.systems) { const r = find(s.id); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(s); }
      if (comps.size <= 1) break;
      const list = [...comps.values()].sort((a, b) => a.length - b.length);
      const small = list[0], smallRoot = find(small[0].id);
      const pairs = [];
      for (const a of small) for (const b of p.systems) { if (find(b.id) === smallRoot) continue; pairs.push([a, b, (a.x - b.x) ** 2 + (a.y - b.y) ** 2]); }
      pairs.sort((x, y) => x[2] - y[2]);
      let done = false;
      for (let i = 0; i < Math.min(pairs.length, 40); i++) { const [a, b] = pairs[i]; if (!crosses(a, b)) { add(a, b); done = true; break; } }
      if (!done && pairs.length) add(pairs[0][0], pairs[0][1]);
    }
  };

  // ---------- Empires ----------
  DE.seedEmpires = function (p, o) {
    const rng = DE.RNG(o.seed + 555);
    p.systems.forEach((s) => { s.owner = ""; s.capital = false; });
    const playable = p.factions.filter((f) => !["ancient", "sovereign", "wait", "fracturer", "locust"].includes(f.id));
    const facs = playable.slice(0, Math.min(o.empires, playable.length));
    if (!facs.length || !p.systems.length) return;
    const adj = new Map(p.systems.map((s) => [s.id, []]));
    for (const [a, b] of p.lanes) { adj.get(a).push(b); adj.get(b).push(a); }
    const byId = new Map(p.systems.map((s) => [s.id, s]));
    // capitals: farthest point sampling (prefer systems with lanes)
    const pool = p.systems.filter((s) => adj.get(s.id).length > 0);
    const caps = [rng.pick(pool)];
    while (caps.length < facs.length) {
      let best = null, bd = -1;
      for (let c = 0; c < 60; c++) { const s = rng.pick(pool); let md = 1e18; for (const k of caps) md = Math.min(md, (k.x - s.x) ** 2 + (k.y - s.y) ** 2); if (md > bd) { bd = md; best = s; } }
      caps.push(best);
    }
    // Round-robin growth: each empire expands from its own frontier (cheapest step first),
    // turns weighted by a random strength, so empires stay comparable in size.
    const target = Math.floor(p.systems.length * o.claimed);
    const mkHeap = () => { const h = []; return {
      push(x) { h.push(x); let i = h.length - 1; while (i > 0) { const j = (i - 1) >> 1; if (h[j][0] <= h[i][0]) break; [h[i], h[j]] = [h[j], h[i]]; i = j; } },
      pop() { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[i], h[m]] = [h[m], h[i]]; i = m; } } return top; },
      get size() { return h.length; } }; };
    const heaps = facs.map(() => mkHeap());
    const strength = facs.map(() => rng.range(0.6, 1.5));
    caps.forEach((c, i) => { heaps[i].push([0, c.id]); c.capital = true; });
    let claimed = 0, guard = 0;
    while (claimed < target && guard++ < p.systems.length * 40) {
      const live = facs.map((_, i) => i).filter((i) => heaps[i].size);
      if (!live.length) break;
      const fi = rng.weighted(live, (i) => strength[i]);
      while (heaps[fi].size) {
        const [d, id] = heaps[fi].pop(); const s = byId.get(id);
        if (s.owner) continue;
        s.owner = facs[fi].id; claimed++;
        for (const n of adj.get(id)) { const t = byId.get(n); if (!t.owner) heaps[fi].push([d + Math.hypot(t.x - s.x, t.y - s.y) * rng.range(0.7, 1.4), n]); }
        break;
      }
    }
  };

  // Grow empires into unclaimed space, keeping owners you assigned by hand.
  DE.seedEmpiresAround = function (p, o) {
    const kept = new Map(p.systems.filter((s) => s.owner).map((s) => [s.id, [s.owner, s.capital]]));
    if (!kept.size) return DE.seedEmpires(p, o);
    DE.seedEmpires(p, Object.assign({}, o, { claimed: o.claimed }));
    for (const s of p.systems) if (kept.has(s.id)) { s.owner = kept.get(s.id)[0]; s.capital = kept.get(s.id)[1]; }
  };

  // ---------- Full pipeline ----------
  DE.generateGalaxy = function (p, o, maskPixels) {
    p.gw = o.gw || o.grid; p.gh = o.gh || o.grid; p.seed = o.seed;
    p.cells = new Int16Array(p.gw * p.gh).fill(-1);
    DE.roleLayer(p, "core"); DE.roleLayer(p, "oblivion");
    p.density = DE.buildDensity(o, maskPixels);
    p.sectors = []; p.systems = []; p.lanes = []; p.timeline = { keyframes: [] };
    DE.genSectors(p, o, null);
    DE.genSystems(p, o);
    DE.genLanes(p, o, false);
    if (o.empires > 0) DE.seedEmpires(p, o);
    p.genOptions = Object.assign({}, o, { maskImage: null });
  };

  // Regenerate Oblivion sectors only — the Core is static & handcrafted.
  // Oblivion is rebuilt around the Core: the galaxy is centred on the Core and grows out from its border.
  DE.regenerateOblivion = function (p, o, maskPixels) {
    o = Object.assign({}, o, { gw: p.gw, gh: p.gh });
    const obl = DE.roleLayer(p, "oblivion");
    // Preserved: Core sectors, sectors on any layer other than Oblivion, locked systems, systems on other layers.
    const coreIds = DE.preservedSectorIds(p);
    p.density = DE.coreAwareDensity(p, o, maskPixels);
    const keep = p.systems.filter((s) => coreIds.has(DE.sectorIdAt(p, s.x, s.y)) || s.locked || s.layer !== obl.id);
    const keepIds = new Set(keep.map((s) => s.id));
    p.systems = keep.slice(); // a copy: genSystems adds to p.systems, and keep must stay the kept ones
    p.lanes = p.lanes.filter(([a, b]) => keepIds.has(a) && keepIds.has(b));
    for (const kf of p.timeline.keyframes) for (const k in kf.changes || {}) if (!keepIds.has(k)) delete kf.changes[k];
    DE.genSectors(p, o, coreIds);
    p.sectors.forEach((s) => { if (!coreIds.has(s.id)) s.layer = obl.id; });
    const newSec = new Set(p.sectors.filter((s) => !coreIds.has(s.id)).map((s) => s.id));
    // don't double-spawn on cells that already hold a locked system
    const added = DE.genSystems(p, o, newSec).filter((s) => {
      for (const k of keep) if (Math.hypot(k.x - s.x, k.y - s.y) < p.cell * 0.6) return false; return true; });
    p.systems = keep.concat(added);
    DE.genLanes(p, o, true);
  };
})();
