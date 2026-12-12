// Solar system view: stars, heat-banded orbit rings, planets, moons, belts, clouds, structures.
(function () {
  const DE = window.DE;
  DE.SystemView = function () {
    const V = { t: 0, animate: true, speed: 1, showHeat: true, cam: { x: 0, y: 0, z: 1 } };

    V.layout = function (sys, w, h) {
      const rings = Math.max(sys.rings || 1, ...sys.bodies.map((b) => b.ring), 1);
      const maxR = Math.min(w, h) * 0.46;
      const r0 = Math.min(w, h) * 0.085;
      const gap = (maxR - r0) / Math.max(rings, 1);
      return { rings, r0, gap, cx: w / 2, cy: h / 2, ringR: (i) => r0 + gap * (i - 0.5) + gap * 0.5 };
    };

    V.bodyPos = function (sys, b, L) {
      const r = L.ringR(b.ring), spd = V.animate ? 0.06 / Math.pow(b.ring, 1.2) : 0;
      const a = b.angle + V.t * spd * V.speed;
      return [L.cx + Math.cos(a) * r, L.cy + Math.sin(a) * r, a, r];
    };
    V.planetRadius = (b, L) => DE.clamp(4 + b.size * Math.min(L.gap * 0.22, 11), 3, L.gap * 0.42);

    V.render = function (ctx, w, h, p, sys, opts) {
      opts = opts || {};
      const L = V.layout(sys, w, h);
      ctx.save();
      const bg = ctx.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, Math.max(w, h) * 0.7);
      const st0 = DE.starType(sys.stars[0] ? sys.stars[0].type : 8);
      bg.addColorStop(0, DE.rgba(st0.glow, 0.11)); bg.addColorStop(0.5, "#05070d"); bg.addColorStop(1, "#020306");
      ctx.fillStyle = "#020306"; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      const r = DE.RNG(DE.hashStr(sys.id));
      for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(210,220,255,${r() * 0.5})`; ctx.fillRect(r() * w, r() * h, r() < 0.1 ? 2 : 1, r() < 0.1 ? 2 : 1); }

      // heat bands + orbits
      for (let i = 1; i <= L.rings; i++) {
        const rr = L.ringR(i);
        if (V.showHeat) {
          const heat = DE.ringHeat(sys, i), t = heat / 10;
          const col = `rgba(${Math.round(60 + 195 * t)},${Math.round(90 + 40 * (1 - Math.abs(t - 0.5) * 2))},${Math.round(255 - 200 * t)},0.045)`;
          ctx.strokeStyle = col; ctx.lineWidth = L.gap * 0.9; ctx.beginPath(); ctx.arc(L.cx, L.cy, rr, 0, 6.283); ctx.stroke();
        }
        ctx.strokeStyle = "rgba(140,160,220,0.22)"; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.arc(L.cx, L.cy, rr, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
        if (opts.showRingLabels !== false) { ctx.fillStyle = "rgba(160,170,210,0.45)"; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "left"; const la = -0.9 - i * 0.07; ctx.fillText("R" + i + " · " + DE.ringHeat(sys, i), L.cx + Math.cos(la) * rr + 4, L.cy + Math.sin(la) * rr); }
      }

      // stars
      const nS = sys.stars.length, starBase = L.r0 * 0.42;
      sys.stars.forEach((s, i) => {
        const T = DE.starType(s.type), sr = DE.clamp(starBase * (0.45 + s.scale * 0.35), 5, L.r0 * 0.7);
        let sx = L.cx, sy = L.cy;
        if (nS > 1) { const a = V.t * 0.15 * V.speed * (V.animate ? 1 : 0) + (i / nS) * 6.283; sx += Math.cos(a) * L.r0 * 0.45; sy += Math.sin(a) * L.r0 * 0.45; }
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 3.2);
        g.addColorStop(0, DE.rgba(T.color, 1)); g.addColorStop(0.3, DE.rgba(T.color, 0.9)); g.addColorStop(0.36, DE.rgba(T.glow, 0.45)); g.addColorStop(1, DE.rgba(T.glow, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, sr * 3.2, 0, 6.283); ctx.fill();
        if (T.id === 12) { const rr = DE.RNG(i + 7); ctx.fillStyle = T.color; for (let k = 0; k < 40; k++) { const a = rr() * 6.283, d = rr() * sr * 1.6; ctx.fillRect(sx + Math.cos(a) * d, sy + Math.sin(a) * d, 2, 2); } }
        if (opts.selected === "star:" + i) { ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, sr * 1.25, 0, 6.283); ctx.stroke(); }
        s._pos = [sx, sy, sr];
      });

      // bodies
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      for (const b of sys.bodies) {
        const [x, y, a, rr] = V.bodyPos(sys, b, L);
        b._pos = [x, y];
        const sel = opts.selected === b.id;
        if (b.kind === "belt") {
          const rg = DE.RNG(DE.hashStr(b.id)); ctx.fillStyle = b.type === "Wreckage Field" ? "rgba(220,150,110,0.6)" : "rgba(190,180,160,0.55)";
          for (let k = 0; k < 340; k++) { const aa = rg() * 6.283 + V.t * 0.01 * (V.animate ? 1 : 0), d = rr + (rg() - 0.5) * L.gap * 0.35; ctx.fillRect(L.cx + Math.cos(aa) * d, L.cy + Math.sin(aa) * d, rg() < 0.2 ? 2 : 1.2, rg() < 0.2 ? 2 : 1.2); }
          if (sel) { ctx.strokeStyle = "rgba(127,212,255,0.7)"; ctx.lineWidth = L.gap * 0.4; ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(L.cx, L.cy, rr, 0, 6.283); ctx.stroke(); ctx.globalAlpha = 1; }
          b._pos = [L.cx + Math.cos(-0.6) * rr, L.cy + Math.sin(-0.6) * rr];
          ctx.fillStyle = "rgba(200,200,220,0.6)"; ctx.font = "10px Segoe UI, sans-serif"; ctx.fillText(b.type, b._pos[0], b._pos[1] + 6);
          continue;
        }
        if (b.kind === "cloud") {
          const g = ctx.createRadialGradient(x, y, 0, x, y, L.gap * 0.6); g.addColorStop(0, "rgba(160,120,220,0.45)"); g.addColorStop(1, "rgba(160,120,220,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, L.gap * 0.6, 0, 6.283); ctx.fill();
        } else if (b.kind === "structure") {
          const q = 7; ctx.fillStyle = b.derelict ? "#8a7a6a" : "#e6c35a"; ctx.strokeStyle = "#000"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, y - q); ctx.lineTo(x + q, y); ctx.lineTo(x, y + q); ctx.lineTo(x - q, y); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else {
          const T = DE.planetType(b.type), pr = V.planetRadius(b, L);
          // moons
          (b.moons || []).forEach((m, j) => {
            const ma = (m.angle || j * 2) + V.t * 0.4 * V.speed * (V.animate ? 1 : 0) / (j + 1), md = pr + 6 + j * 5;
            ctx.strokeStyle = "rgba(160,170,220,0.15)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, md, 0, 6.283); ctx.stroke();
            const mT = DE.planetType(m.type); ctx.fillStyle = mT.color; ctx.beginPath(); ctx.arc(x + Math.cos(ma) * md, y + Math.sin(ma) * md, DE.clamp(1.5 + m.size * 4, 1.5, 4), 0, 6.283); ctx.fill();
            m._pos = [x + Math.cos(ma) * md, y + Math.sin(ma) * md];
            if (m.owner) { const f = DE.factionById(p, m.owner); if (f) { ctx.strokeStyle = f.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(m._pos[0], m._pos[1], DE.clamp(1.5 + m.size * 4, 1.5, 4) + 2, 0, 6.283); ctx.stroke(); } }
          });
          const g = ctx.createRadialGradient(x - Math.cos(a) * pr * 0.5, y - Math.sin(a) * pr * 0.5, pr * 0.1, x, y, pr);
          g.addColorStop(0, T.color); g.addColorStop(1, T.c2);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, pr, 0, 6.283); ctx.fill();
          if (T.name === "Gas Giant") { ctx.save(); ctx.clip(); ctx.strokeStyle = "rgba(255,240,220,0.18)"; ctx.lineWidth = pr * 0.18; for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(x - pr, y + k * pr * 0.35); ctx.lineTo(x + pr, y + k * pr * 0.35); ctx.stroke(); } ctx.restore(); }
          if (T.name === "Debris Ring" || T.name === "Shattered") { ctx.strokeStyle = "rgba(200,190,170,0.5)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y, pr * 1.8, pr * 0.55, -0.4, 0, 6.283); ctx.stroke(); }
          // terminator shadow (away from star)
          ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.beginPath(); ctx.arc(x, y, pr, a - Math.PI / 2, a + Math.PI / 2); ctx.closePath(); ctx.fill();
          if (b.owner) { const f = DE.factionById(p, b.owner); if (f) { ctx.strokeStyle = f.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, pr + 3, 0, 6.283); ctx.stroke(); } }
        }
        if (sel) { ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, (b.kind === "planet" ? V.planetRadius(b, L) : 8) + 6, 0, 6.283); ctx.stroke(); }
        if (opts.labels !== false) {
          ctx.font = (b.kind === "planet" ? "600 11px" : "10px") + " Segoe UI, sans-serif";
          ctx.fillStyle = b.kind === "planet" ? "rgba(230,235,255,0.9)" : "rgba(220,200,150,0.8)";
          const label = b.kind === "planet" ? (b.numeral || "") + (b.proper ? " " + b.proper : "") : b.type;
          ctx.fillText(label, x, y + (b.kind === "planet" ? V.planetRadius(b, L) : 8) + 5);
        }
      }
      // header
      ctx.textAlign = "left"; ctx.textBaseline = "top";
      ctx.font = "700 24px Segoe UI, sans-serif"; ctx.fillStyle = "#eef0ff"; ctx.fillText(sys.name + " System", 22, 18);
      const sec = DE.sectorOf(p, sys), th = sec ? DE.themeById(p, sec.theme) : null, own = DE.factionById(p, opts.owner != null ? opts.owner : sys.owner);
      ctx.font = "13px Segoe UI, sans-serif"; ctx.fillStyle = "rgba(200,205,240,0.75)";
      ctx.fillText([sys.stars.map((s) => DE.starType(s.type).name).join(" + "), sec ? sec.name + " (" + (sec.kind === "core" ? "Core" : "Oblivion") + ")" : "No sector", th ? th.name : "", own ? "Held by " + own.name : "Unclaimed"].filter(Boolean).join("  ·  "), 22, 50);
      ctx.restore();
      V.L = L;
    };

    V.hit = function (sys, x, y) {
      for (let i = sys.bodies.length - 1; i >= 0; i--) {
        const b = sys.bodies[i]; if (!b._pos) continue;
        const r = b.kind === "planet" ? V.planetRadius(b, V.L) + 4 : 10;
        if (Math.hypot(b._pos[0] - x, b._pos[1] - y) < r) return { type: "body", id: b.id };
      }
      for (let i = 0; i < sys.stars.length; i++) { const s = sys.stars[i]; if (s._pos && Math.hypot(s._pos[0] - x, s._pos[1] - y) < s._pos[2] * 1.3) return { type: "star", id: "star:" + i }; }
      // belt hit by ring distance
      if (V.L) { const d = Math.hypot(x - V.L.cx, y - V.L.cy); for (const b of sys.bodies) if (b.kind === "belt" && Math.abs(d - V.L.ringR(b.ring)) < V.L.gap * 0.25) return { type: "body", id: b.id }; }
      return null;
    };
    V.ringAt = function (x, y) {
      if (!V.L) return 1; const d = Math.hypot(x - V.L.cx, y - V.L.cy);
      return DE.clamp(Math.round((d - V.L.r0) / V.L.gap), 1, 30);
    };
    return V;
  };
})();
