// Solar system view: a 3D view (projected onto the 2D canvas) of stars, tilted orbits, planets, moons, belts,
// clouds and structures. Orbits sit in the system plane (x, y) when flat; z is up out of the plane. Each body and
// moon has an inclination (`incl`, degrees from the plane) and a node (`node`, degrees round the star where its
// orbit rises up through the plane). A body's `angle` is where it sits round the star, as before.
// Orbits are ellipses with the star at one focus (Keplerian, as OpenVerse has them): `ecc` is the eccentricity
// (0 a circle) and `peri` (degrees round the star, measured as `angle` is) where the orbit comes closest. The ring's
// radius is the semi-major axis. Bodies go round at Kepler's pace: faster near the star, slower far out.
(function () {
  const DE = window.DE;
  const D2R = Math.PI / 180, TAU = Math.PI * 2;

  // ---------- Orbit tilt (data) ----------
  // A body's default tilt comes from its id, so a body keeps the same tilt every time it's drawn, saved or not.
  // Planets: mostly a few degrees, sometimes up to 15, now and then a steep one. Belts stay near the plane.
  // Moons tilt more freely round their planet.
  DE.rollTilt = function (key, kind) {
    const r = DE.RNG(DE.hashStr(String(key) + "#tilt")), u = r();
    let incl;
    if (kind === "belt") incl = r.range(0, 4);
    else if (kind === "moon") incl = u < 0.6 ? r.range(0, 10) : u < 0.92 ? r.range(10, 30) : r.range(30, 60);
    else incl = u < 0.7 ? r.range(0, 5) : u < 0.94 ? r.range(5, 15) : r.range(15, 35);
    return { incl: Math.round(incl * 10) / 10, node: Math.round(r.range(0, 360)) };
  };
  const tiltKind = (b) => (b.kind === "belt" ? "belt" : "planet");

  // ---------- Orbit shape (data) ----------
  // A body's default eccentricity and periapsis come from its id, as its tilt does. Planets: mostly near-circular,
  // some 0.08-0.2, now and then up to 0.4. Moons rounder. Belts stay circular (the game's rings are round).
  DE.rollEcc = function (key, kind) {
    if (kind === "belt") return { ecc: 0, peri: 0 };
    const r = DE.RNG(DE.hashStr(String(key) + "#ecc")), u = r();
    let ecc;
    if (kind === "moon") ecc = u < 0.7 ? r.range(0, 0.05) : u < 0.95 ? r.range(0.05, 0.15) : r.range(0.15, 0.3);
    else ecc = u < 0.65 ? r.range(0, 0.08) : u < 0.93 ? r.range(0.08, 0.2) : r.range(0.2, 0.4);
    return { ecc: Math.round(ecc * 1000) / 1000, peri: Math.round(r.range(0, 360)) };
  };
  DE.eccOf = function (o, kind, key) {
    if (kind === "belt") return { ecc: 0, peri: 0 };
    if (o.ecc != null && o.peri != null) return { ecc: DE.clamp(+o.ecc, 0, 0.9), peri: +o.peri };
    return DE.rollEcc(o.id || key, kind);
  };
  // incl, node, ecc and peri together
  DE.orbitOf = function (o, kind, key) { return Object.assign(DE.tiltOf(o, kind, key), DE.eccOf(o, kind, key)); };
  // mode "fill": give bodies without a shape their default; "reroll": new random shapes; "circular": all round.
  DE.eccSystem = function (sys, mode) {
    const apply = (o, kind, key) => {
      if (kind === "belt") { delete o.ecc; delete o.peri; return; }
      if (mode === "circular") { o.ecc = 0; o.peri = 0; return; }
      if (mode === "fill" && o.ecc != null && o.peri != null) return;
      const e = DE.rollEcc(mode === "reroll" ? (o.id || key) + ":" + Math.random() : o.id || key, kind);
      o.ecc = e.ecc; o.peri = e.peri;
    };
    for (const b of sys.bodies) {
      apply(b, tiltKind(b), b.id);
      (b.moons || []).forEach((m, j) => apply(m, "moon", b.id + ":m" + j));
    }
  };

  // Kepler's equation. True anomaly <-> mean anomaly (radians) for eccentricity e < 1.
  DE.trueToMean = function (nu, e) {
    if (e <= 0) return nu;
    const w = Math.atan2(Math.sin(nu), Math.cos(nu)), turns = nu - w; // solve in -pi..pi, keep the whole turns
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(w / 2), Math.sqrt(1 + e) * Math.cos(w / 2));
    return turns + E - e * Math.sin(E);
  };
  DE.meanToTrue = function (M, e) {
    if (e <= 0) return M;
    const Mw = Math.atan2(Math.sin(M), Math.cos(M)), turns = M - Mw; // solve in -pi..pi, keep the whole turns
    let E = e < 0.8 ? Mw : Math.PI * Math.sign(Mw || 1);
    for (let k = 0; k < 12; k++) { const dE = (E - e * Math.sin(E) - Mw) / (1 - e * Math.cos(E)); E -= dE; if (Math.abs(dE) < 1e-12) break; }
    return turns + 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  };
  // Where a body at `angle` (radians round the star) is after its mean anomaly has moved on by dM, on an orbit of
  // eccentricity e with periapsis at periDeg.
  DE.keplerAdvance = function (angle, e, periDeg, dM) {
    if (e <= 0) return angle + dM;
    const w = periDeg * D2R;
    return w + DE.meanToTrue(DE.trueToMean(angle - w, e) + dM, e);
  };
  DE.tiltOf = function (o, kind, key) {
    if (o.incl != null && o.node != null) return { incl: +o.incl, node: +o.node };
    return DE.rollTilt(o.id || key, kind);
  };
  // mode "fill": give bodies without a tilt their default; "reroll": new random tilts; "flat": all in the plane.
  DE.tiltSystem = function (sys, mode) {
    const apply = (o, kind, key) => {
      if (mode === "flat") { o.incl = 0; o.node = 0; return; }
      if (mode === "fill" && o.incl != null && o.node != null) return;
      const t = DE.rollTilt(mode === "reroll" ? (o.id || key) + ":" + Math.random() : o.id || key, kind);
      o.incl = t.incl; o.node = t.node;
    };
    for (const b of sys.bodies) {
      apply(b, tiltKind(b), b.id);
      (b.moons || []).forEach((m, j) => apply(m, "moon", b.id + ":m" + j));
    }
  };

  // Belt types: the game builds each from its own meshes and dust (Galaxy/Visuals.h RingStyle).
  DE.BELT_TYPES = ["Asteroid Belt", "Ice Field"];
  DE.beltColour = (type) => (type === "Ice Field" ? [200, 222, 245] : [190, 180, 160]);

  // A belt's settings (saved on the body; the game reads the same): width and rock density (x the game's default),
  // clumpiness 0 (even) .. 1 (default) .. 2 (tight clumps).
  DE.beltSettings = (b) => ({ width: b.width != null ? +b.width : 1, density: b.density != null ? +b.density : 1, clump: b.clump != null ? +b.clump : 1 });

  // A belt's specks, as the game lays its rocks out (Galaxy/Visuals.cpp): densest mid-band and thinning to the edges,
  // clumps and thin stretches round the ring, maybe a gap across it, mostly small. In units of the band:
  // [angle, across (-0.5..0.5), height (-0.5..0.5), size 0..1]. As many as the game's rocks would be, in proportion
  // (its density and width), capped for drawing. Cached per belt and settings.
  const beltCache = new Map();
  DE.beltSpecks = function (b) {
    const st = DE.beltSettings(b), key = [b.id, b.type, st.width, st.density, st.clump].join("|");
    if (beltCache.has(key)) return beltCache.get(key);
    if (beltCache.size > 400) beltCache.clear();
    const r = DE.RNG(DE.hashStr(b.id)), clump = Math.min(2, Math.max(0, st.clump));
    const n = Math.round(Math.min(2400, Math.max(60, 520 * st.density * st.width)));
    const waves = [0, 1, 2, 3].map((k) => [2 + Math.floor(r() * 8), r() * TAU, (0.4 + r() * 0.6) / (k + 1)]);
    const ampSum = waves.reduce((a, w) => a + w[2], 0);
    const gap = r() < 0.5, gapAt = 0.3 + r() * 0.4, gapW = 0.03 + r() * 0.04;
    const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 60; tries++) {
      const a = r() * TAU, t = r();
      let fill = sm(t / 0.5) * sm((1 - t) / 0.5);
      if (gap) fill *= 1 - 0.92 * Math.exp(-(((t - gapAt) / gapW) ** 2));
      let v = 0; for (const [f, ph, am] of waves) v += am * Math.sin(f * a + ph);
      const round = Math.min(1, Math.max(0.15, 1 - 0.4 * clump + (0.55 * clump * v) / ampSum));
      if (r() >= fill * round) continue;
      const bell = (r() + r() + r()) / 1.5 - 1, s = r();
      out.push([a, t - 0.5, bell * 0.5 * (0.35 + 0.65 * fill), s * s * s]);
    }
    beltCache.set(key, out);
    return out;
  };

  // Position on a tilted orbit with semi-major axis r, at `angle` round the star. With incl 0 and ecc 0 this is
  // (r cos angle, r sin angle, 0). An eccentric orbit has the star at a focus: r(1-e^2)/(1+e cos(angle-peri)) out.
  DE.orbitPoint = function (r, angle, inclDeg, nodeDeg, out, ecc, periDeg) {
    if (ecc > 0) r = (r * (1 - ecc * ecc)) / (1 + ecc * Math.cos(angle - (periDeg || 0) * D2R));
    const i = inclDeg * D2R, O = nodeDeg * D2R, u = angle - O;
    const cu = Math.cos(u), su = Math.sin(u), ci = Math.cos(i), cO = Math.cos(O), sO = Math.sin(O);
    out = out || [0, 0, 0];
    out[0] = r * (cu * cO - su * ci * sO);
    out[1] = r * (cu * sO + su * ci * cO);
    out[2] = r * su * Math.sin(i);
    return out;
  };

  DE.SystemView = function () {
    const V = {
      t: 0, animate: true, speed: 1, showHeat: true,
      spacing: "eve",   // "eve": each ring 30% further out than the last (as the game spaces orbits); "even": equal gaps
      dropLines: true,  // lines from tilted bodies down to the system plane
      cam: { yaw: 0, pitch: 40, zoom: 1, px: 0, py: 0 },
    };
    V.GROWTH = 1.3;
    V.DEFAULT_PITCH = 40;

    // ---------- Layout (world units) ----------
    V.ringRadius = (i) => (V.spacing === "even" ? 1 + i : 1.6 * Math.pow(V.GROWTH, i - 1));
    V.ringFromRadius = (r) => {
      const i = V.spacing === "even" ? r - 1 : 1 + Math.log(Math.max(r, 1e-3) / 1.6) / Math.log(V.GROWTH);
      return DE.clamp(Math.round(i), 1, 30);
    };
    // where a ring's band starts and ends (halfway to the neighbouring rings)
    V.ringEdge = (i) => (i <= 0.5 ? V.ringRadius(1) * 0.55 : (V.ringRadius(Math.floor(i)) + V.ringRadius(Math.ceil(i))) / 2);
    // angular speed: further out is slower (Kepler-like)
    V.orbitSpeed = (ring) => (V.animate ? 0.08 * Math.pow(V.ringRadius(ring) / V.ringRadius(1), -1.5) : 0);

    V.resetCam = function () { Object.assign(V.cam, { yaw: 0, pitch: V.DEFAULT_PITCH, zoom: 1, px: 0, py: 0 }); };
    V.topDown = function (on) { V.cam.pitch = on ? 90 : V.DEFAULT_PITCH; };

    // ---------- Projection ----------
    V.setup = function (sys, w, h) {
      const rings = Math.max(sys.rings || 1, ...sys.bodies.map((b) => b.ring), 1);
      const Rmax = V.ringEdge(rings + 0.5);
      const fit = (Math.min(w, h) * 0.45) / Rmax, c = V.cam;
      const yaw = c.yaw * D2R, pitch = DE.clamp(c.pitch, 5, 90) * D2R;
      return {
        rings, Rmax, w, h, fit, k: fit * c.zoom, cx: w / 2 + c.px, cy: h / 2 + c.py,
        cyaw: Math.cos(yaw), syaw: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch), f: Rmax * 5,
        // on-screen size of planets, stars' minimum etc.: grows with zoom, but slower than distances do
        zs: Math.pow(c.zoom, 0.6) * DE.clamp(Math.min(w, h) / 700, 0.6, 1.6),
      };
    };
    // world point → [screen x, screen y, depth (bigger = nearer the viewer), perspective scale]
    V.project = function (P, x, y, z, out) {
      const x1 = x * P.cyaw - y * P.syaw, y1 = x * P.syaw + y * P.cyaw;
      const depth = y1 * P.cp + z * P.sp, s = P.f / (P.f - depth);
      out = out || [0, 0, 0, 0];
      out[0] = P.cx + x1 * P.k * s;
      out[1] = P.cy + (y1 * P.sp - z * P.cp) * P.k * s;
      out[2] = depth; out[3] = s;
      return out;
    };
    // a direction (no perspective) → [screen dx, screen dy, depth]
    V.projectDir = function (P, x, y, z) {
      const x1 = x * P.cyaw - y * P.syaw, y1 = x * P.syaw + y * P.cyaw;
      return [x1, y1 * P.sp - z * P.cp, y1 * P.cp + z * P.sp];
    };
    // screen point → the point of the system plane (z = 0) under it, [x, y]
    V.unproject = function (P, sx, sy) {
      const ax = (sx - P.cx) / P.k, ay = (sy - P.cy) / P.k;
      const y1 = (ay * P.f) / (P.f * P.sp + ay * P.cp);
      const x1 = (ax * (P.f - y1 * P.cp)) / P.f;
      return [x1 * P.cyaw + y1 * P.syaw, -x1 * P.syaw + y1 * P.cyaw];
    };

    // ---------- Body helpers ----------
    // where a body is now: its mean anomaly moves on evenly, so it hurries round periapsis (Kepler)
    V.bodyAngle = (b, sh) => { sh = sh || DE.eccOf(b, tiltKind(b)); return DE.keplerAdvance(b.angle, sh.ecc, sh.peri, V.t * V.orbitSpeed(b.ring) * V.speed); };
    // the `angle` to save so a body shows at `now` at the current time (dragging it)
    V.angleFor = (b, now) => { const sh = DE.eccOf(b, tiltKind(b)); return DE.keplerAdvance(now, sh.ecc, sh.peri, -V.t * V.orbitSpeed(b.ring) * V.speed); };
    V.planetRadius = (b, P, s) => DE.clamp(3.5 + b.size * 6.5, 3, 26) * P.zs * (s || 1);
    V.starPositions = function (sys) {
      const n = sys.stars.length, R1 = V.ringRadius(1);
      return sys.stars.map((st, i) => {
        if (n < 2) return [0, 0, 0];
        const a = V.t * 0.15 * V.speed * (V.animate ? 1 : 0) + (i / n) * TAU;
        return [Math.cos(a) * R1 * 0.3, Math.sin(a) * R1 * 0.3, 0];
      });
    };

    const ORBIT_STEPS = 128;
    function orbitPath(P, r, tilt) {
      const pts = [], tmp = [0, 0, 0];
      for (let k = 0; k <= ORBIT_STEPS; k++) {
        DE.orbitPoint(r, (k / ORBIT_STEPS) * TAU, tilt.incl, tilt.node, tmp, tilt.ecc, tilt.peri);
        pts.push(V.project(P, tmp[0], tmp[1], tmp[2]));
      }
      return pts;
    }
    function planeRing(P, r, steps) {
      const pts = [];
      for (let k = 0; k <= steps; k++) { const a = (k / steps) * TAU; pts.push(V.project(P, Math.cos(a) * r, Math.sin(a) * r, 0)); }
      return pts;
    }

    // ---------- Render ----------
    V.render = function (ctx, w, h, p, sys, opts) {
      opts = opts || {};
      const P = V.setup(sys, w, h);
      V.P = P;
      V.hits = []; V.beltHits = [];
      ctx.save();

      // backdrop
      const st0 = DE.starType(sys.stars[0] ? sys.stars[0].type : 8);
      const sc = V.project(P, 0, 0, 0);
      const bg = ctx.createRadialGradient(sc[0], sc[1], 0, sc[0], sc[1], Math.max(w, h) * 0.7);
      bg.addColorStop(0, DE.rgba(st0.glow, 0.11)); bg.addColorStop(0.5, "#05070d"); bg.addColorStop(1, "#020306");
      ctx.fillStyle = "#020306"; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      const r = DE.RNG(DE.hashStr(sys.id));
      for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(210,220,255,${r() * 0.5})`; ctx.fillRect(r() * w, r() * h, r() < 0.1 ? 2 : 1, r() < 0.1 ? 2 : 1); }

      // ----- the system plane: heat bands, ring guides, ring labels
      const strokePts = (pts) => { ctx.beginPath(); pts.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); };
      let lastLabel = null;
      for (let i = 1; i <= P.rings; i++) {
        if (V.showHeat) {
          const heat = DE.ringHeat(sys, i), t = heat / 10;
          ctx.fillStyle = `rgba(${Math.round(60 + 195 * t)},${Math.round(90 + 40 * (1 - Math.abs(t - 0.5) * 2))},${Math.round(255 - 200 * t)},0.05)`;
          const outer = planeRing(P, V.ringEdge(i + 0.5), 96), inner = planeRing(P, V.ringEdge(i - 0.5), 96).reverse();
          ctx.beginPath(); outer.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
          inner.forEach((q) => ctx.lineTo(q[0], q[1])); ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = "rgba(140,160,220,0.16)"; ctx.lineWidth = 1; ctx.setLineDash([2, 5]);
        strokePts(planeRing(P, V.ringRadius(i), 128)); ctx.stroke(); ctx.setLineDash([]);
        if (opts.showRingLabels !== false) {
          const la = -0.9 - i * 0.07, q = V.project(P, Math.cos(la) * V.ringRadius(i), Math.sin(la) * V.ringRadius(i), 0);
          // skip a label that would sit on top of the previous ring's (inner rings are close together)
          if (lastLabel && Math.hypot(q[0] - lastLabel[0], q[1] - lastLabel[1]) < 34) continue;
          lastLabel = q;
          ctx.fillStyle = "rgba(160,170,210,0.45)"; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
          ctx.fillText("R" + i + " · " + DE.ringHeat(sys, i), q[0] + 4, q[1]);
        }
      }

      // ----- belts (drawn on the plane layer: thousands of specks aren't depth-sorted)
      const tmp = [0, 0, 0];
      for (const b of sys.bodies) {
        if (b.kind !== "belt") continue;
        const tilt = DE.tiltOf(b, "belt"), R = V.ringRadius(b.ring), width = (V.ringEdge(b.ring + 0.5) - V.ringEdge(b.ring - 0.5)) * 0.35 * DE.beltSettings(b).width;
        const [cr, cg, cb] = DE.beltColour(b.type), spin = V.t * 0.01 * (V.animate ? 1 : 0);
        ctx.fillStyle = `rgba(${cr},${cg},${cb},0.6)`;
        for (const [a0, across, h, size] of DE.beltSpecks(b)) {
          DE.orbitPoint(R + across * width, a0 + spin, tilt.incl, tilt.node, tmp);
          const q = V.project(P, tmp[0], tmp[1], tmp[2] + h * width * 0.3), sz = 1 + size * 2.4 * Math.min(P.zs, 2);
          ctx.fillRect(q[0], q[1], sz, sz);
        }
        const path = orbitPath(P, R, tilt);
        if (opts.selected === b.id) {
          ctx.strokeStyle = "rgba(127,212,255,0.35)"; ctx.lineWidth = Math.max(4, width * P.k * 0.8); strokePts(path); ctx.stroke();
        }
        V.beltHits.push({ id: b.id, pts: path });
        const lq = V.project(P, ...DE.orbitPoint(R, 0.5 + b.ring * 0.9, tilt.incl, tilt.node)); // labels spread round the star
        b._pos = [lq[0], lq[1]];
        ctx.fillStyle = "rgba(200,200,220,0.6)"; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
        ctx.fillText(b.type, lq[0], lq[1] + 6);
      }

      // ----- everything else is depth-sorted: orbit segments, drop lines, stars, bodies
      const items = []; // [depth, draw()]
      // orbit lines of non-belt bodies
      for (const b of sys.bodies) {
        if (b.kind === "belt") continue;
        const tilt = DE.orbitOf(b, tiltKind(b)), path = orbitPath(P, V.ringRadius(b.ring), tilt);
        const sel = opts.selected === b.id;
        const col = sel ? "rgba(127,212,255,0.75)" : b.kind === "planet" ? "rgba(150,170,230,0.32)" : "rgba(220,200,150,0.25)";
        // the body itself: its own orbit line passes behind it where they meet
        const bw = DE.orbitPoint(V.ringRadius(b.ring), V.bodyAngle(b, tilt), tilt.incl, tilt.node, null, tilt.ecc, tilt.peri), bq = V.project(P, bw[0], bw[1], bw[2]);
        const near = (b.kind === "planet" ? V.planetRadius(b, P, bq[3]) : 10 * P.zs) * 2;
        for (let k = 0; k < path.length - 1; k++) {
          const a = path[k], c = path[k + 1];
          let dep = (a[2] + c[2]) / 2 - 1e-3;
          const ex = c[0] - a[0], ey = c[1] - a[1], l2 = ex * ex + ey * ey, tt = l2 ? DE.clamp(((bq[0] - a[0]) * ex + (bq[1] - a[1]) * ey) / l2, 0, 1) : 0;
          if (Math.hypot(a[0] + tt * ex - bq[0], a[1] + tt * ey - bq[1]) < near) dep = Math.min(dep, bq[2] - 1e-3);
          items.push([dep, () => { ctx.strokeStyle = col; ctx.lineWidth = sel ? 1.6 : 1; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke(); }]);
        }
      }
      // stars
      const nS = sys.stars.length, starPos = V.starPositions(sys);
      sys.stars.forEach((s, i) => {
        const T = DE.starType(s.type), q = V.project(P, ...starPos[i]);
        const sr = DE.clamp(V.ringRadius(1) * 0.22 * (0.45 + s.scale * 0.35) * P.k * q[3], 5 * P.zs, V.ringRadius(1) * 0.55 * P.k);
        s._pos = [q[0], q[1], sr];
        items.push([q[2], () => {
          const [sx, sy] = q;
          const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 3.2);
          g.addColorStop(0, DE.rgba(T.color, 1)); g.addColorStop(0.3, DE.rgba(T.color, 0.9)); g.addColorStop(0.36, DE.rgba(T.glow, 0.45)); g.addColorStop(1, DE.rgba(T.glow, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, sr * 3.2, 0, TAU); ctx.fill();
          if (T.id === 12) { const rr = DE.RNG(i + 7); ctx.fillStyle = T.color; for (let k = 0; k < 40; k++) { const a = rr() * TAU, d = rr() * sr * 1.6; ctx.fillRect(sx + Math.cos(a) * d, sy + Math.sin(a) * d, 2, 2); } }
          if (opts.selected === "star:" + i) { ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, sr * 1.25, 0, TAU); ctx.stroke(); }
        }]);
        V.hits.push({ type: "star", id: "star:" + i, x: q[0], y: q[1], r: sr * 1.3, depth: q[2] });
      });
      const sun = V.project(P, ...(starPos[0] || [0, 0, 0]));

      // bodies
      const showDrop = V.dropLines && P.sp < 0.995;
      for (const b of sys.bodies) {
        if (b.kind === "belt") continue;
        const tilt = DE.orbitOf(b, tiltKind(b)), a = V.bodyAngle(b, tilt), wp = DE.orbitPoint(V.ringRadius(b.ring), a, tilt.incl, tilt.node, null, tilt.ecc, tilt.peri);
        const q = V.project(P, wp[0], wp[1], wp[2]), [x, y, depth, s] = q;
        b._pos = [x, y];
        const sel = opts.selected === b.id;
        if (showDrop && Math.abs(wp[2]) * P.k * P.cp > 2) {
          const f = V.project(P, wp[0], wp[1], 0);
          items.push([Math.min(depth, f[2]) - 2e-3, () => {
            ctx.strokeStyle = wp[2] > 0 ? "rgba(150,200,255,0.28)" : "rgba(255,170,130,0.28)"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(f[0], f[1]); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = "rgba(170,190,240,0.45)"; ctx.beginPath(); ctx.ellipse(f[0], f[1], 2.5, 2.5 * P.sp, 0, 0, TAU); ctx.fill();
          }]);
        }
        let hitR = 10 * P.zs;
        if (b.kind === "cloud") {
          const cr = (V.ringEdge(b.ring + 0.5) - V.ringEdge(b.ring - 0.5)) * 0.45 * P.k * s;
          items.push([depth, () => {
            const g = ctx.createRadialGradient(x, y, 0, x, y, cr); g.addColorStop(0, "rgba(160,120,220,0.45)"); g.addColorStop(1, "rgba(160,120,220,0)");
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, cr, 0, TAU); ctx.fill();
          }]);
          hitR = Math.max(hitR, cr * 0.5);
        } else if (b.kind === "structure") {
          const qd = 7 * P.zs * s;
          items.push([depth, () => {
            ctx.fillStyle = b.derelict ? "#8a7a6a" : "#e6c35a"; ctx.strokeStyle = "#000"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x, y - qd); ctx.lineTo(x + qd, y); ctx.lineTo(x, y + qd); ctx.lineTo(x - qd, y); ctx.closePath(); ctx.fill(); ctx.stroke();
          }]);
          hitR = qd + 3;
        } else {
          const T = DE.planetType(b.type), pr = V.planetRadius(b, P, s);
          hitR = pr + 4;
          // moons: tilted orbits round the planet, in screen pixels so they stay readable at any zoom
          const moons = (b.moons || []).map((m, j) => {
            const mt = DE.orbitOf(m, "moon", b.id + ":m" + j), md = pr + (6 + j * 5) * P.zs * s;
            // round its planet at Kepler's pace, outer moons slower (mean motion ~ a^-1.5 of its slot)
            const ma = DE.keplerAdvance(m.angle || j * 2, mt.ecc, mt.peri, (V.t * 0.4 * V.speed * (V.animate ? 1 : 0)) / Math.pow(j + 1, 1.5));
            const ring = [];
            for (let k = 0; k <= 48; k++) { const d = V.projectDir(P, ...DE.orbitPoint(1, (k / 48) * TAU, mt.incl, mt.node, null, mt.ecc, mt.peri)); ring.push([x + d[0] * md, y + d[1] * md, d[2]]); }
            const d = V.projectDir(P, ...DE.orbitPoint(1, ma, mt.incl, mt.node, null, mt.ecc, mt.peri));
            const mr = DE.clamp(1.5 + m.size * 4, 1.5, 4) * P.zs * s;
            m._pos = [x + d[0] * md, y + d[1] * md];
            // a moon in front of its planet is picked before the planet, one behind it after
            V.hits.push({ type: "moon", id: b.id, mi: j, x: m._pos[0], y: m._pos[1], r: Math.max(mr + 3, 6), depth: depth + (d[2] >= 0 ? 1e-3 : -1e-3) });
            return { m, ring, front: d[2] >= 0, mr };
          });
          const drawMoonRings = (front) => {
            ctx.lineWidth = 1;
            for (let j = 0; j < moons.length; j++) for (let k = 0; k < moons[j].ring.length - 1; k++) {
              const mo = moons[j], u = mo.ring[k], v = mo.ring[k + 1];
              ctx.strokeStyle = j === selMoon ? "rgba(127,212,255,0.6)" : "rgba(160,170,220,0.18)";
              if ((u[2] + v[2] >= 0) !== front) continue;
              ctx.beginPath(); ctx.moveTo(u[0], u[1]); ctx.lineTo(v[0], v[1]); ctx.stroke();
            }
          };
          const selMoon = opts.selectedMoon && opts.selectedMoon.body === b.id ? opts.selectedMoon.mi : -1;
          const drawMoons = (front) => {
            for (let j = 0; j < moons.length; j++) {
              const mo = moons[j];
              if (mo.front !== front) continue;
              const mT = DE.planetType(mo.m.type);
              ctx.fillStyle = mT.color; ctx.beginPath(); ctx.arc(mo.m._pos[0], mo.m._pos[1], mo.mr, 0, TAU); ctx.fill();
              if (j === selMoon) {
                ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mo.m._pos[0], mo.m._pos[1], mo.mr + 4, 0, TAU); ctx.stroke();
                ctx.font = "600 11px Segoe UI, sans-serif"; ctx.fillStyle = "rgba(200,235,255,0.95)"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
                ctx.fillText((b.numeral || "") + "-" + DE.letter(j) + (mo.m.proper ? " " + mo.m.proper : ""), mo.m._pos[0] + mo.mr + 7, mo.m._pos[1]);
              }
              if (mo.m.owner) { const fc = DE.factionById(p, mo.m.owner); if (fc) { ctx.strokeStyle = fc.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(mo.m._pos[0], mo.m._pos[1], mo.mr + 2, 0, TAU); ctx.stroke(); } }
            }
          };
          items.push([depth, () => {
            drawMoonRings(false); drawMoons(false);
            // lit from the star: shade the side facing away from it
            const la = Math.atan2(y - sun[1], x - sun[0]);
            const g = ctx.createRadialGradient(x - Math.cos(la) * pr * 0.5, y - Math.sin(la) * pr * 0.5, pr * 0.1, x, y, pr);
            g.addColorStop(0, T.color); g.addColorStop(1, T.c2);
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, pr, 0, TAU); ctx.fill();
            if (T.name === "Gas Giant") { ctx.save(); ctx.clip(); ctx.strokeStyle = "rgba(255,240,220,0.18)"; ctx.lineWidth = pr * 0.18; for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(x - pr, y + k * pr * 0.35); ctx.lineTo(x + pr, y + k * pr * 0.35); ctx.stroke(); } ctx.restore(); }
            if (T.name === "Debris Ring" || T.name === "Shattered") { ctx.strokeStyle = "rgba(200,190,170,0.5)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y, pr * 1.8, pr * 0.55, -0.4, 0, TAU); ctx.stroke(); }
            ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.beginPath(); ctx.arc(x, y, pr, la - Math.PI / 2, la + Math.PI / 2); ctx.closePath(); ctx.fill();
            if (b.owner) { const fc = DE.factionById(p, b.owner); if (fc) { ctx.strokeStyle = fc.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, pr + 3, 0, TAU); ctx.stroke(); } }
            drawMoonRings(true); drawMoons(true);
          }]);
        }
        const rad = hitR;
        items.push([depth + 1e-4, () => {
          if (sel) { ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rad + 3, 0, TAU); ctx.stroke(); }
          if (opts.labels !== false) {
            ctx.textAlign = "center"; ctx.textBaseline = "top";
            ctx.font = (b.kind === "planet" ? "600 11px" : "10px") + " Segoe UI, sans-serif";
            ctx.fillStyle = b.kind === "planet" ? "rgba(230,235,255,0.9)" : "rgba(220,200,150,0.8)";
            const label = b.kind === "planet" ? (b.numeral || "") + (b.proper ? " " + b.proper : "") : b.type;
            ctx.fillText(label, x, y + rad + 2);
          }
        }]);
        V.hits.push({ type: "body", id: b.id, x, y, r: hitR, depth });
      }
      items.sort((a, b) => a[0] - b[0]);
      for (const it of items) it[1]();

      // header
      ctx.textAlign = "left"; ctx.textBaseline = "top";
      ctx.font = "700 24px Segoe UI, sans-serif"; ctx.fillStyle = "#eef0ff"; ctx.fillText(sys.name + " System", 22, 18);
      const sec = DE.sectorOf(p, sys), th = sec ? DE.themeById(p, sec.theme) : null, own = DE.factionById(p, opts.owner != null ? opts.owner : sys.owner);
      ctx.font = "13px Segoe UI, sans-serif"; ctx.fillStyle = "rgba(200,205,240,0.75)";
      ctx.fillText([sys.stars.map((s) => DE.starType(s.type).name).join(" + "), sec ? sec.name + " (" + (sec.kind === "core" ? "Core" : "Oblivion") + ")" : "No sector", th ? th.name : "", own ? "Held by " + own.name : "Unclaimed"].filter(Boolean).join("  ·  "), 22, 50);
      if (opts.showCompass !== false) drawCompass(ctx, P, w, h);
      ctx.restore();
    };

    // little axis gizmo: the plane's orientation and how far the view is tilted
    function drawCompass(ctx, P, w, h) {
      const ox = w - 46, oy = h - 46, L = 22;
      ctx.lineWidth = 1.5; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.strokeStyle = "rgba(140,160,220,0.35)"; ctx.beginPath();
      for (let k = 0; k <= 40; k++) { const a = (k / 40) * TAU, d = V.projectDir(P, Math.cos(a), Math.sin(a), 0); k ? ctx.lineTo(ox + d[0] * L, oy + d[1] * L) : ctx.moveTo(ox + d[0] * L, oy + d[1] * L); }
      ctx.stroke();
      const axis = (v, col, label) => { const d = V.projectDir(P, ...v); ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + d[0] * L, oy + d[1] * L); ctx.stroke(); ctx.fillStyle = col; ctx.fillText(label, ox + d[0] * (L + 8), oy + d[1] * (L + 8)); };
      axis([1, 0, 0], "rgba(255,140,120,0.8)", "x"); axis([0, 1, 0], "rgba(140,230,150,0.8)", "y"); axis([0, 0, 1], "rgba(130,180,255,0.8)", "up");
      ctx.fillStyle = "rgba(180,190,230,0.5)"; ctx.fillText(Math.round(V.cam.pitch) + "°", ox, oy + L + 14);
    }

    // ---------- Picking ----------
    V.hit = function (sys, x, y) {
      const hs = (V.hits || []).slice().sort((a, b) => b.depth - a.depth);
      for (const h of hs) if ((h.type === "body" || h.type === "moon") && Math.hypot(h.x - x, h.y - y) < h.r) return h.type === "moon" ? { type: "moon", id: h.id, mi: h.mi } : { type: "body", id: h.id };
      for (const h of hs) if (h.type === "star" && Math.hypot(h.x - x, h.y - y) < h.r) return { type: "star", id: h.id };
      for (const bh of V.beltHits || []) {
        for (let k = 0; k < bh.pts.length - 1; k++) {
          const a = bh.pts[k], c = bh.pts[k + 1], dx = c[0] - a[0], dy = c[1] - a[1], l2 = dx * dx + dy * dy;
          const t = l2 ? DE.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1) : 0;
          if (Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) < 7) return { type: "body", id: bh.id };
        }
      }
      return null;
    };
    // the ring / angle under the mouse, measured on the system plane
    V.ringAt = function (x, y) {
      if (!V.P) return 1;
      const [wx, wy] = V.unproject(V.P, x, y);
      return V.ringFromRadius(Math.hypot(wx, wy));
    };
    V.angleAt = function (x, y) {
      if (!V.P) return 0;
      const [wx, wy] = V.unproject(V.P, x, y);
      return Math.atan2(wy, wx);
    };
    // zoom about a screen point
    V.zoomAt = function (sx, sy, factor, w, h) {
      const c = V.cam, z1 = DE.clamp(c.zoom * factor, 0.3, 25), f = z1 / c.zoom;
      const ax = sx - w / 2, ay = sy - h / 2;
      c.px = ax - (ax - c.px) * f; c.py = ay - (ay - c.py) * f; c.zoom = z1;
    };
    return V;
  };
})();
