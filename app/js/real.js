// A system at real scale, exactly as the game makes it (Derelict Empires: Galaxy/RealScale.cpp realScaleSystem, fed by
// Galaxy/CartographerMap.cpp buildMapSystem). The game turns each ring into a real orbit, each size into a real
// radius, from the same rolls on the same ids, so what the Cartographer shows is what the game spawns. Nothing here is
// saved: the map stays rings and sizes.
//
// Kept in step with the game by a parity test there (Tests/TravelTests.cpp, "Cartographer real scale"), which spawns
// the frozen test map and checks it against tools/real-parity.js's output. Change one, change both.
//
// The maths is the game's, in its units (UE: cm), with float where the game keeps a float; results are in metres.
(function () {
  const DE = window.DE;
  const D2R = Math.PI / 180, TAU = Math.PI * 2;

  // ---------- Constants (Galaxy/RealScale.h) ----------
  const AU_UE = 1.495978707e13, EARTH_UE = 6.371e8, SUN_UE = 6.957e10;
  const GM_SUN = 1.32712440018e20, GM_EARTH = 3.986004418e14, DAY = 86400;
  const UE_TO_M = 0.01;
  const MAX_RADIUS_UE = (2e13 * 0.45) / UE_TO_M; // a system's space (Galaxy.cpp kRealSystemSpacing) x 0.45
  const BELT_WIDTH_FRACTION = 0.15;               // RealScale.h kRealBeltWidthFraction
  const STAR_CORE_UE = 900.279297;                // every star type's mesh (Star_Model.mesh) at scale 1
  DE.REAL = { AU_M: AU_UE * UE_TO_M, EARTH_M: EARTH_UE * UE_TO_M, SUN_M: SUN_UE * UE_TO_M, LIGHT_MINUTE_M: 299792458 * 60 };

  // Real ranges per star type (solar units) and the type's scale range: RealScale.cpp kStars.
  const STARS = {
    "Yellow Dwarf": [0.8, 1.2, 0.85, 1.25, 0.85, 1.2, 0.5, 2.0],
    "Red Dwarf": [0.44, 0.66, 0.15, 0.6, 0.12, 0.6, 0.002, 0.07],
    "Brown Dwarf": [0.36, 0.54, 0.08, 0.12, 0.03, 0.075, 1e-5, 1e-4],
    "White Dwarf": [0.32, 0.48, 0.008, 0.02, 0.5, 1.0, 1e-4, 1e-2],
    "Neutron Star": [0.24, 0.36, 1.4e-5, 1.8e-5, 1.2, 2.0, 1e-5, 1e-4],
    "Supernova Remnant": [0.96, 1.44, 1.4e-5, 1.8e-5, 1.3, 1.8, 1e-3, 1e-2],
    "Stellar Fragment Field": [0.72, 1.08, 0.02, 0.06, 0.3, 0.6, 1e-3, 1e-2],
    "Blue Giant": [1.12, 1.68, 5.0, 12.0, 8.0, 18.0, 2e3, 5e4],
    "Blue Supergiant": [1.6, 2.4, 25.0, 60.0, 20.0, 40.0, 1e5, 4e5],
    "Red Giant": [1.28, 1.92, 15.0, 80.0, 0.8, 3.0, 100.0, 1000.0],
    "Red Supergiant": [1.84, 2.76, 300.0, 900.0, 10.0, 25.0, 2e4, 1.5e5],
    "Yellow Supergiant": [1.52, 2.28, 40.0, 150.0, 8.0, 15.0, 5e3, 5e4],
  };
  // The game's planet types for the Cartographer's names: [its TypeName, ScaleRange lo, hi] (the type assets).
  const PLANETS = {
    "Terran": ["Terrain", 1, 1], "Archipelago": ["Archipelago", 1, 1], "Arid": ["Arid", 0.4, 0.8], "Jungle": ["Jungle", 1, 1],
    "Tundra": ["Tundra", 1, 1], "Water": ["Water", 1, 1], "Barren": ["Barren", 1, 1], "Desert": ["Desert", 1, 1],
    "Frozen": ["Frozen World", 1, 1], "Gas Giant": ["Gas Giant", 2, 3], "Cryovolcanic": ["Cryovolcanic", 0.4, 0.9],
    "Volcanic": ["Volcanic World", 1, 1], "Rocky-Unstable": ["Rocky-Unstable", 1, 1], "Toxic": ["Toxic", 0.7, 1.1],
    "Glassed": ["Glassed", 0.7, 1.2], "Gouged World": ["Gouged World", 0.7, 1.2], "Scorched": ["Scorched", 0.7, 1.2],
    "Shattered": ["Shattered", 0.6, 1.1], "Virus Bombed": ["Virus Bombed", 0.7, 1.2], "Plague World": ["Plague World", 0.7, 1.2],
    "Irradiated": ["Irradiated", 0.6, 1.1], "Debris Ring": ["Debris Ring", 0.5, 0.9],
  };
  const STAR_NAMES = ["Red Dwarf", "Red Giant", "Blue Giant", "Blue Supergiant", "Red Supergiant", "White Dwarf", "Neutron Star",
    "Yellow Dwarf", "Brown Dwarf", "Yellow Supergiant", "Supernova Remnant", "Stellar Fragment Field"]; // cartographerStarTypeName

  // ---------- Rolls (RealScale.cpp roll: FNV-1a 64 over UTF-8, then a mix) ----------
  const enc = new TextEncoder(), M64 = (1n << 64n) - 1n;
  function roll(key, what) {
    let h = 1469598103934665603n;
    for (const c of enc.encode(key + "#real#" + what)) h = ((h ^ BigInt(c)) * 1099511628211n) & M64;
    h ^= h >> 33n;
    h = (h * 0xff51afd7ed558ccdn) & M64;
    h ^= h >> 33n;
    return Number(h >> 11n) / 9007199254740992;
  }
  DE.realRoll = roll;
  function fnv32(s) { let h = 2166136261 >>> 0; for (const c of enc.encode(s)) { h ^= c; h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  const clamp01 = (t) => Math.min(1, Math.max(0, t));
  const lerp = (a, b, t) => a + (b - a) * clamp01(t);
  const logLerp = (a, b, t) => a * Math.pow(b / a, clamp01(t));
  const f32 = Math.fround;

  function realStar(type, t) {
    const r = STARS[type] || STARS["Yellow Dwarf"];
    return { radius: logLerp(r[2], r[3], t), mass: logLerp(r[4], r[5], t), lum: logLerp(r[6], r[7], t) };
  }
  function planetRadiusEarths(typeName, t) {
    if (typeName.indexOf("Gas") >= 0) return t < 0.3 ? lerp(3.5, 4.5, t / 0.3) : lerp(8.0, 13.0, (t - 0.3) / 0.7);
    if (typeName === "Debris Ring") return lerp(0.15, 0.4, t);
    if (typeName === "Shattered") return lerp(0.2, 0.8, t);
    return lerp(0.3, 1.8, t);
  }
  function planetMassEarths(typeName, rE) {
    if (typeName.indexOf("Gas") >= 0) return rE < 6 ? 14.5 * Math.pow(rE / 3.9, 2) : 318 * Math.pow(rE / 11.2, 2.5);
    return Math.pow(Math.max(rE, 0.01), 3.7);
  }
  // [typeName, t]: where a body is in its type's size range (planetT)
  function planetT(type, scale, key) {
    const p = PLANETS[type];
    if (!p) return ["", roll(key, "size")];
    const lo = Math.min(p[1], p[2]), hi = Math.max(p[1], p[2]);
    return [p[0], hi - lo > 1e-4 ? clamp01((scale - lo) / (hi - lo)) : roll(key, "size")];
  }
  // radians per day round a mass GM (m^3/s^2) at a semi-major axis in UE units (realMeanMotion)
  function meanMotion(aUE, gm) { const a = Math.max(aUE, 1) * 0.01; return Math.sqrt(gm / (a * a * a)) * DAY; }
  // how far from its focus a body at `angle` is on an orbit of semi-major 1 (orbitPoint's length)
  const ellipseR = (angle, e, periDeg) => (e > 0 ? (1 - e * e) / (1 + e * Math.cos(angle - periDeg * D2R)) : 1);

  // ---------- The system ----------
  // Returns, in metres (and days):
  //   stars[i]: { name, type, radius, mass (suns), lum (suns), offset: [x, y, z] from the system's centre (the map's
  //              plane: x, y; z up) }
  //   orbits:   [{ a, kind: "planet" | "belt" | "empty", ring, id }] the centre star's, innermost first
  //   bodies:   { [id]: planet: { a, radius, radiusEarths, mass (earths), period, ecc, peri, moons: [{ a, distance,
  //              radius, radiusEarths, period }] } | belt: { a, width } }
  //   radius:   the system's (its space's) radius
  //   fit:      1, or < 1 where the system was drawn in to fit its space
  DE.realSystem = function (sys) {
    // Stars (MapStar: type, scale > 0 else 1; none: one Yellow Dwarf).
    const mapStars = sys.stars && sys.stars.length ? sys.stars : [{ type: 8, scale: 1 }];
    const n = mapStars.length;
    const stars = mapStars.map((st, i) => {
      const type = STAR_NAMES[(+st.type || 8) - 1] || "Yellow Dwarf";
      let scale = f32(st.scale != null ? +st.scale : 1);
      if (!(scale > 0)) scale = 1;
      const key = "STAR-" + sys.id + "-" + i, row = STARS[type] || STARS["Yellow Dwarf"];
      const t = row[1] > row[0] ? (scale - row[0]) / (row[1] - row[0]) : roll(key, "size");
      return Object.assign({ key, type, scale, core: f32(scale * STAR_CORE_UE) }, realStar(type, t));
    });

    // The bodies the game spawns (planets and belts; clouds and structures aren't yet), and the rings.
    const planets = [], belts = [];
    let rings = Math.max(1, sys.rings != null ? Math.trunc(+sys.rings) : 5);
    for (const b of sys.bodies || []) {
      const ring = Math.max(1, b.ring != null ? Math.trunc(+b.ring) : 1);
      if (b.kind === "planet") planets.push({ b, ring, angle: f32(+b.angle || 0) });
      else if (b.kind === "belt") belts.push({ b, ring });
      else continue;
      rings = Math.max(rings, ring);
    }
    planets.sort((p, q) => (p.ring !== q.ring ? p.ring - q.ring : p.angle - q.angle)); // stable, as the game's

    // The centre star's orbits in the game's order: each ring's belts, then its planets, else an empty orbit. All on one
    // ring share its radius, so their real order is this order.
    const orbits = [];
    for (let r = 1; r <= rings; r++) {
      let used = false;
      for (const x of belts) if (x.ring === r) { x.orbit = orbits.length; orbits.push({ kind: "belt", ring: r, id: x.b.id }); used = true; }
      for (const x of planets) if (x.ring === r) { x.orbit = orbits.length; orbits.push({ kind: "planet", ring: r, id: x.b.id }); used = true; }
      if (!used) orbits.push({ kind: "empty", ring: r, id: null });
    }

    // A: each star's orbits (only the centre star has any), innermost first.
    const outer = stars.map((s) => 10 * s.radius * SUN_UE);
    {
      const s0 = stars[0], starRadius = s0.radius * SUN_UE;
      let a = lerp(0.2, 0.5, roll(s0.key, "first orbit")) * Math.sqrt(s0.lum) * AU_UE;
      a = Math.min(Math.max(a, 0.03 * AU_UE), 5 * AU_UE);
      a = Math.max(a, 3 * starRadius);
      const byRank = [];
      for (let k = 0; k < orbits.length; k++) { if (k > 0) a *= lerp(1.4, 2.0, roll(s0.key, "spacing " + k)); byRank.push(a); }
      if (byRank.length > 1) {
        const first = byRank[0], last = byRank[byRank.length - 1];
        const target = Math.max(50 * AU_UE, first * Math.pow(1.2, byRank.length - 1));
        if (last > target) { const p = Math.log(target / first) / Math.log(last / first); for (let k = 0; k < byRank.length; k++) byRank[k] = first * Math.pow(byRank[k] / first, p); }
      }
      orbits.forEach((o, k) => (o.aUE = byRank[k]));
      outer[0] = byRank.length ? byRank[byRank.length - 1] : 10 * starRadius;
    }

    // B: companions round the centre star (buildMapSystem), then far enough apart to keep their own orbits.
    const offset = stars.map(() => [0, 0, 0]);
    for (let i = 1; i < n; i++) {
      const angle = (TAU * (i - 1)) / (n - 1) + (fnv32(sys.id) % 628) / 100;
      const d = f32(f32(stars[0].core + stars[i].core) + 300);
      offset[i] = [Math.cos(angle) * d, Math.sin(angle) * d, 0];
    }
    let spread = 1;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const apart = Math.hypot(offset[i][0] - offset[j][0], offset[i][1] - offset[j][1], offset[i][2] - offset[j][2]);
      if (apart > 1e-3) spread = Math.max(spread, (1.6 * (outer[i] + outer[j])) / apart);
    }
    if (n > 1) {
      for (const o of offset) { o[0] *= spread; o[1] *= spread; o[2] *= spread; }
      for (let i = 1; i < n; i++) if (Math.hypot(offset[i][0] - offset[0][0], offset[i][1] - offset[0][1], offset[i][2] - offset[0][2]) < 1e-3) offset[i] = [offset[0][0] + 1.6 * (outer[0] + outer[i]), offset[0][1], offset[0][2]];
    }

    // C: the system's radius; one too big for its space is drawn in.
    let radius = 0;
    for (let i = 0; i < n; i++) radius = Math.max(radius, Math.hypot(...offset[i]) + outer[i]);
    radius *= 1.2;
    let fit = 1;
    if (radius > MAX_RADIUS_UE) {
      fit = MAX_RADIUS_UE / radius; radius = MAX_RADIUS_UE;
      for (const o of offset) { o[0] *= fit; o[1] *= fit; o[2] *= fit; }
      for (const o of orbits) o.aUE *= fit;
    }

    // D: planets and their moons; belts.
    const gmStar = stars[0].mass * GM_SUN, bodies = {};
    for (const x of planets) {
      const b = x.b, key = "PLANET-" + b.id, aUE = orbits[x.orbit].aUE;
      let size = f32(b.size != null ? +b.size : 1); if (!(size > 0)) size = 1;
      const [typeName, t] = planetT(b.type, size, key);
      const rE = planetRadiusEarths(typeName, t), rp = rE * EARTH_UE, gm = planetMassEarths(typeName, rE) * GM_EARTH;
      const sh = DE.eccOf(b, "planet"), ecc = f32(sh.ecc), peri = f32(sh.peri);
      const now = aUE * ellipseR(x.angle, ecc, peri); // where it starts: on its ellipse
      const hill = now * Math.cbrt(gm / (3 * gmStar));
      const out = { kind: "planet", a: aUE * UE_TO_M, radius: rp * UE_TO_M, radiusEarths: rE, mass: gm / GM_EARTH,
        period: TAU / meanMotion(aUE, gmStar), ecc, peri, moons: [] };
      // Moons, innermost first in the map's order: 4-15 planet radii out, each next 1.4-2x, inside 0.4 of the Hill sphere.
      const moons = b.moons || [];
      if (moons.length) {
        let d = rp * lerp(4, 15, roll(key, "first moon"));
        const ds = [];
        for (let m = 0; m < moons.length; m++) { if (m > 0) d *= lerp(1.4, 2.0, roll(key, "moon spacing " + m)); ds.push(d); }
        const cap = hill > 0 ? 0.4 * hill : ds[ds.length - 1];
        if (ds[ds.length - 1] > cap) { const k = cap / ds[ds.length - 1]; for (let m = 0; m < ds.length; m++) ds[m] *= k; }
        moons.forEach((mm, m) => {
          const dist = Math.max(ds[m], 2.5 * rp), mkey = "MOON-" + (mm.id || "");
          let msize = f32(mm.size != null ? +mm.size : 0.5); if (!(msize > 0)) msize = 1;
          const [mType, mt] = planetT(mm.type, msize, mkey);
          const r = Math.min(rp * lerp(0.05, 0.4, mt), planetRadiusEarths(mType, mt) * EARTH_UE);
          const mgm = planetMassEarths(mType, r / EARTH_UE) * GM_EARTH;
          const msh = DE.eccOf(mm, "moon", b.id + ":m" + m), me = Math.min(f32(msh.ecc), 0.9);
          const nu = f32(+mm.angle || 0) - f32(msh.peri) * D2R;
          const aM = (dist * (1 + me * Math.cos(nu))) / (1 - me * me); // the orbit the game fits through its start
          out.moons.push({ a: aM * UE_TO_M, distance: dist * UE_TO_M, radius: r * UE_TO_M, radiusEarths: r / EARTH_UE,
            period: TAU / meanMotion(aM, gm + mgm) });
        });
      }
      bodies[b.id] = out;
    }
    for (const x of belts) {
      const aUE = orbits[x.orbit].aUE, w = Math.min(3, Math.max(0.2, f32(x.b.width != null ? +x.b.width : 1)));
      bodies[x.b.id] = { kind: "belt", a: aUE * UE_TO_M, width: BELT_WIDTH_FRACTION * Math.max(f32(w), 0.05) * aUE * UE_TO_M };
    }

    return {
      stars: stars.map((s, i) => ({ name: (sys.name || "") + " " + (DE.STAR_DESIGNATIONS[i] || "Star " + (i + 1)), type: s.type,
        radius: s.radius * SUN_UE * UE_TO_M, mass: s.mass, lum: s.lum, offset: offset[i].map((v) => v * UE_TO_M) })),
      orbits: orbits.map((o) => ({ a: o.aUE * UE_TO_M, kind: o.kind, ring: o.ring, id: o.id })),
      bodies, radius: radius * UE_TO_M, fit,
    };
  };

  // Cached per system and what it depends on (the view asks every frame).
  const cache = new Map();
  DE.realOf = function (sys) {
    const sig = JSON.stringify([sys.id, sys.name, sys.rings, sys.stars, (sys.bodies || []).map((b) => [b.id, b.kind, b.ring, b.angle, b.type, b.size,
      b.width, b.ecc, b.peri, (b.moons || []).map((m) => [m.id, m.type, m.size, m.angle, m.ecc, m.peri])])]);
    const hit = cache.get(sys.id);
    if (hit && hit.sig === sig) return hit.real;
    const real = DE.realSystem(sys);
    cache.set(sys.id, { sig, real });
    return real;
  };

  // ---------- Readouts ----------
  DE.fmtDistance = function (m) {
    const au = m / DE.REAL.AU_M;
    if (au >= 0.1) return (au >= 10 ? au.toFixed(1) : au.toFixed(2)) + " AU";
    const km = m / 1000;
    return km >= 1e6 ? (km / 1e6).toFixed(2) + " million km" : km >= 1000 ? Math.round(km).toLocaleString("en-US") + " km" : km.toFixed(km < 10 ? 2 : 0) + " km";
  };
  DE.fmtPeriod = function (days) {
    if (days >= 730) return (days / 365.25).toFixed(1) + " years";
    if (days >= 2) return days.toFixed(days >= 100 ? 0 : 1) + " days";
    return (days * 24).toFixed(1) + " hours";
  };
})();
