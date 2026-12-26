// Name lists: CSV files of planet and sector names, kept inside the map (p.nameLists).
// Without any, the generator's built-in names are used, exactly as before.
(function () {
  const DE = window.DE;
  const BUILT_IN_SHARE = 0.65; // the generator's own share of planets with a proper name

  // p.nameLists = { planets: [list], sectors: [list], share: 0..1, mix: "sector" | "mixed" }
  // list = { id, file, on, count, names: "one\nname\nper line" } (a string, so undo snapshots stay cheap)
  DE.nameLists = (p) => Object.assign({ planets: [], sectors: [], share: BUILT_IN_SHARE, mix: "sector" }, p.nameLists);

  // ---------- CSV ----------
  // Takes the "Name" column (or the first column when there's no such header). A Weight of 0 leaves a name out.
  DE.parseNameCSV = function (text) {
    text = String(text).replace(/^\uFEFF/, "");
    const first = text.split(/\r?\n/, 1)[0], sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = []; let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else if (c === '"' && !cell) quoted = true;
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { row.push(cell); cell = ""; rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell); rows.push(row);
    const head = rows[0].map((x) => x.trim().toLowerCase());
    let col = head.findIndex((x) => x === "name" || x === "names"), wcol = -1;
    if (col >= 0) { wcol = head.indexOf("weight"); rows.shift(); } else col = 0;
    const out = [], seen = new Set();
    for (const r of rows) {
      const n = (r[col] || "").replace(/\s+/g, " ").trim(), k = n.toLowerCase();
      if (!n || seen.has(k)) continue;
      if (wcol >= 0 && (r[wcol] || "").trim() !== "" && +r[wcol] === 0) continue;
      seen.add(k); out.push(n);
    }
    return out;
  };
  DE.makeNameList = (file, names) => ({ id: DE.uid("N"), file: file.replace(/\.(csv|txt)$/i, ""), on: true, count: names.length, names: names.join("\n") });

  // Different names available in the switched-on files of a kind.
  const caps = new Map();
  DE.nameCapacity = function (p, kind) {
    const on = DE.nameLists(p)[kind].filter((L) => L.on), key = on.map((L) => L.id).join("|");
    const c = caps.get(kind); if (c && c.key === key) return c.n;
    const s = new Set(); for (const L of on) for (const n of L.names.split("\n")) if (n) s.add(n.toLowerCase());
    caps.set(kind, { key, n: s.size }); return s.size;
  };

  // ---------- Drawing names ----------
  // Hands out names no planet (or sector) on the map has yet. Each file is read in order from a random row and wraps
  // round, so a file ordered to keep look-alike names apart stays that way. Returns null when no file is on.
  // It has its own random rolls: adding files doesn't change the galaxy a seed makes.
  // `skip`: planets or sectors about to be renamed, whose present names are free again.
  DE.NameBook = function (p, kind, seed, skip) {
    const cfg = DE.nameLists(p), rng = DE.RNG(seed != null ? seed : Math.random() * 1e9);
    const lists = cfg[kind].filter((L) => L.on && L.count).map((L) => { const names = L.names.split("\n"); return { names, at: Math.floor(rng() * names.length), left: names.length }; });
    if (!lists.length) return null;
    const used = new Set(), take = (o, n) => { if (n && !(skip && skip.has(o))) used.add(n.toLowerCase()); };
    if (kind === "sectors") for (const s of p.sectors) take(s, s.name);
    else for (const s of p.systems) for (const b of s.bodies) if (b.kind === "planet") { take(b, b.proper); for (const m of b.moons || []) take(m, m.proper); }
    const from = (L) => {
      while (L.left > 0) { const n = L.names[L.at]; L.at = (L.at + 1) % L.names.length; L.left--; const k = n.toLowerCase(); if (!used.has(k)) { used.add(k); return n; } }
      return null;
    };
    return {
      // key: the sector's id. A sector sticks to one file (sector files take turns); a file that runs out passes on to the next.
      next(key) {
        const i0 = kind === "planets" && cfg.mix === "mixed" ? Math.floor(rng() * lists.length) : Math.max(0, key | 0) % lists.length;
        for (let i = 0; i < lists.length; i++) { const n = from(lists[(i0 + i) % lists.length]); if (n) return n; }
        return null;
      },
      // roll: 0..1, decides whether this planet gets a proper name at all
      planet(pl, roll, key) {
        delete pl.listed;
        if (roll >= cfg.share) { pl.proper = ""; return true; }
        const n = this.next(key); if (!n) return false; // out of names: the built-in one stays
        pl.proper = n; pl.listed = true; return true;
      },
      sector(sec) { const n = this.next(sec.id); if (!n) return false; sec.name = n; sec.listed = true; return true; },
    };
  };
  // Lets a NameGen name planets from the map's files (for a system in sector `sid`).
  DE.useNameLists = function (names, p, sid, seed) { names.book = DE.NameBook(p, "planets", seed); names.key = sid; return names; };

  // ---------- Renaming what's on the map ----------
  let sylSet = null, baseSet = null;
  const builtInProper = (n) => { if (!sylSet) { sylSet = new Set(); for (const a of DE.MOON_SYL_A) for (const b of DE.MOON_SYL_B) sylSet.add(a + b); } return sylSet.has(n.replace(/ [IVX]+$/, "")); };
  const builtInSector = (n) => {
    if (!baseSet) { baseSet = new Set(DE.NAMES); for (const a of DE.GERMAN_PREFIX) for (const b of DE.GERMAN_SUFFIX) baseSet.add(a + b); }
    const m = /^(.*) (Reach|March|Expanse|Verge|Drift|Hollow|Marches|Deep|Belt|Cluster|Gulf)( [IVX]+)?$/.exec(n); return !!m && baseSet.has(m[1]);
  };
  const lockedLayer = (p, id) => { const L = DE.layerById(p, id); return !!(L && L.locked); };
  // Planets the lists may rename: outside the Core and locked systems or layers, and not named by hand.
  DE.renameablePlanets = function (p) {
    const core = new Set(p.sectors.filter((s) => s.kind === "core").map((s) => s.id)), out = [];
    for (const s of p.systems) {
      const sid = DE.sectorIdAt(p, s.x, s.y);
      if (s.locked || s.handcrafted || core.has(sid) || lockedLayer(p, s.layer)) continue;
      for (const b of s.bodies) if (b.kind === "planet" && (!b.proper || b.listed || builtInProper(b.proper))) out.push({ sys: s, pl: b, sid });
    }
    return out;
  };
  DE.renameableSectors = (p) => p.sectors.filter((s) => s.kind !== "core" && !lockedLayer(p, s.layer) && (s.listed || builtInSector(s.name)));
  // Both return { done, short }: how many got a name from the files, and how many found them used up.
  DE.renamePlanets = function (p, seed) {
    const list = DE.renameablePlanets(p), book = DE.NameBook(p, "planets", seed, new Set(list.map((x) => x.pl))), rng = DE.RNG((seed || 0) + 1);
    const r = { done: 0, short: 0 }; if (!book) return r;
    for (const { pl, sid } of list) { if (!book.planet(pl, rng(), sid)) { pl.proper = ""; r.short++; } else if (pl.listed) r.done++; }
    for (const s of new Set(list.map((x) => x.sys))) DE.designate(s);
    return r;
  };
  DE.renameSectors = function (p, seed) {
    const list = DE.renameableSectors(p), book = DE.NameBook(p, "sectors", seed, new Set(list)), r = { done: 0, short: 0 }; if (!book) return r;
    const names = DE.NameGen(DE.RNG((seed || 0) + 1), new Set(p.sectors.map((s) => s.name)));
    for (const s of list) { if (book.sector(s)) r.done++; else { r.short++; if (s.listed) { s.name = names.sector(); delete s.listed; } } } // its old name may have gone to another sector
    return r;
  };
})();
