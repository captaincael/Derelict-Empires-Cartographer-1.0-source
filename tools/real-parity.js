// The real-scale numbers the Cartographer shows (app/js/real.js) for every system of a map, keyed as the game names
// what it spawns, for the game's parity test (Derelict Empires: Tests/TravelTests.cpp "Cartographer real scale").
//   node tools/real-parity.js <map.demap> <out.json>
// Metres. Stars by GUID (STAR-<system>-<i>), planets PLANET-<id>, moons MOON-<id>, belts by their ring seed.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const [mapPath, outPath] = process.argv.slice(2);
if (!mapPath || !outPath) { console.error("usage: node tools/real-parity.js <map.demap> <out.json>"); process.exit(2); }

const ctx = { window: { DE: {} }, TextEncoder, console, Math, JSON, Map, Set, BigInt, Number, String, Object, Array };
ctx.window.window = ctx.window;
ctx.DE = ctx.window.DE; // a browser global (data.js writes to it bare)
vm.createContext(ctx);
for (const f of ["data.js", "core.js", "system.js", "real.js"])
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "app", "js", f), "utf8"), ctx, { filename: f });
const DE = ctx.window.DE;

// The game's positiveSeed (CartographerMap.cpp): FNV-1a 32 over the bytes, & 0x7ffffffe, + 1.
const enc = new TextEncoder();
const positiveSeed = (s) => { let h = 2166136261 >>> 0; for (const c of enc.encode(s)) { h ^= c; h = Math.imul(h, 16777619) >>> 0; } return ((h & 0x7ffffffe) >>> 0) + 1; };

const map = JSON.parse(fs.readFileSync(mapPath, "utf8"));
const out = { map: path.basename(mapPath), stars: {}, planets: {}, moons: {}, belts: {} };
for (const sys of map.systems || []) {
  const r = DE.realSystem(sys);
  r.stars.forEach((s, i) => (out.stars["STAR-" + sys.id + "-" + i] = { radius: s.radius, offset: s.offset }));
  for (const b of sys.bodies || []) {
    const x = r.bodies[b.id];
    if (!x) continue;
    if (x.kind === "belt") { out.belts[String(positiveSeed(b.id))] = { a: x.a, width: x.width }; continue; }
    out.planets["PLANET-" + b.id] = { a: x.a, radius: x.radius };
    (b.moons || []).forEach((m, j) => (out.moons["MOON-" + m.id] = { a: x.moons[j].a, radius: x.moons[j].radius }));
  }
}
fs.writeFileSync(outPath, JSON.stringify(out, null, 1));
console.log(`${Object.keys(out.stars).length} stars, ${Object.keys(out.planets).length} planets, ${Object.keys(out.moons).length} moons, ${Object.keys(out.belts).length} belts -> ${outPath}`);
