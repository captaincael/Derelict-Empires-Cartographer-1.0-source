// Export to a Hyperborea project (main process side): find the project's levels, write the map as a .demap
// under Content/assets/data/Maps and point a level's DE.GalaxyMap at it, overwriting a level or making a new one
// from a template level.
//
// A Hyperborea project is a folder with a *.hbproject file and a Content folder. Levels are Content/**/*.flecs
// (Flecs Script). The game reads a map through the DE.GalaxyMap component on a level entity:
//   DE.GalaxyMap: {File: "data/Maps/After_the_Fall.demap", UnitsPerPixel: 5000, bDrawLanes: true, bDrawOrbits: true}
// File is relative to Content/assets. UnitsPerPixel is UE units (cm) per map pixel. PlayerFaction (optional) is the
// map faction the player plays. At Play the game founds every owned planet and moon as its faction's colony.
// How spread out each solar system is comes from a DE.SystemScale component on another level entity:
//   DE.SystemScale: {OrbitScale: 5, MoonOrbitScale: 3, PlanetSizeScale: 2.5, StarSizeScale: 8}
// planets 5x as far from their star, moons 3x from their planet, planets 2.5x and stars 8x the size. No
// SystemScale: all 1.
const fs = require("fs");
const path = require("path");

const MAP_DIR = "data/Maps"; // under Content/assets
const GALAXY_MAP_LINE = /^([ \t]*)DE\.GalaxyMap:\s*\{[^\n]*\}[ \t]*$/m;
const SYSTEM_SCALE_LINE = /^([ \t]*)DE\.SystemScale:\s*\{[^\n]*\}[ \t]*$/m;
const num = (text, key, dflt) => { const m = text.match(new RegExp("\\b" + key + ":\\s*([-\\d.eE+]+)")); return m ? +m[1] : dflt; };

function projectFileIn(dir) {
  try { return fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith(".hbproject")) || null; } catch (e) { return null; }
}

// The project folder for a path the user picked: the folder itself, its parent (Content picked), or the folder of
// a picked .hbproject file.
function resolveProject(p) {
  if (!p) return null;
  let dir = p;
  try { if (fs.statSync(p).isFile()) dir = path.dirname(p); } catch (e) { return null; }
  for (const d of [dir, path.dirname(dir)]) if (projectFileIn(d) && fs.existsSync(path.join(d, "Content"))) return d;
  return null;
}

// A likely project next to the tool: <Derelict Empires>/Derelict_Empires_Hyperborea/*/ (the tool lives in
// <Derelict Empires>/Tools/<tool folder>[/resources/app]).
function guessProject(fromDir) {
  let d = fromDir;
  for (let i = 0; i < 5; i++) {
    const hb = path.join(d, "Derelict_Empires_Hyperborea");
    if (fs.existsSync(hb)) {
      for (const sub of fs.readdirSync(hb)) { const r = resolveProject(path.join(hb, sub)); if (r) return r; }
    }
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return null;
}

function readGalaxyMap(text) {
  const m = text.match(GALAXY_MAP_LINE);
  if (!m) return null;
  const file = (m[0].match(/File:\s*"([^"]*)"/) || [])[1] || "";
  const upp = +((m[0].match(/UnitsPerPixel:\s*([-\d.eE+]+)/) || [])[1] || 5000);
  const playerFaction = (m[0].match(/PlayerFaction:\s*"((?:[^"\\]|\\.)*)"/) || [])[1] || "";
  return { file, unitsPerPixel: upp, playerFaction };
}

// The level's system scale: { orbit, moon, planet, star }, all 1 without a DE.SystemScale.
const SCALE_KEYS = { orbit: "OrbitScale", moon: "MoonOrbitScale", planet: "PlanetSizeScale", star: "StarSizeScale" };
function readSystemScale(text) {
  const m = text.match(SYSTEM_SCALE_LINE), out = {};
  for (const [k, key] of Object.entries(SCALE_KEYS)) out[k] = m ? num(m[0], key, 1) : 1;
  return out;
}

// How far the level's camera reaches, in metres: Camera_MaxRange (0 unlimited) and the far clip (0 unknown).
function readCameraReach(text) {
  const cam = (text.match(/^[ \t]*DE\.StrategyCamera:\s*\{[^\n]*\}/m) || [""])[0];
  const clip = (text.match(/^[ \t]*Camera:\s*\{[^\n]*\}/m) || [""])[0];
  return { maxRange: num(cam, "Camera_MaxRange", 0), farClip: num(clip, "farClip", 0) };
}

// The level's text with its DE.SystemScale set from `scale` ({ orbit, moon, planet, star }; a missing one is left
// as it is): the line's members updated (others kept), or a SystemScale entity added (none for all 1).
function withSystemScale(text, scale) {
  const set = Object.entries(SCALE_KEYS).filter(([k]) => scale[k] !== undefined).map(([k, key]) => [key, +scale[k]]);
  const m = text.match(SYSTEM_SCALE_LINE);
  if (m) {
    let v = m[0].trim();
    for (const [key, val] of set) {
      const re = new RegExp("(\\b" + key + ":\\s*)[^,}]+");
      v = re.test(v) ? v.replace(re, (_m, a) => a + val) : v.replace(/\}\s*$/, () => `, ${key}: ${val}}`);
    }
    return text.replace(SYSTEM_SCALE_LINE, () => m[1] + v);
  }
  if (set.every(([, val]) => val === 1)) return text;
  const v = `DE.SystemScale: {${set.map(([key, val]) => `${key}: ${val}`).join(", ")}}`;
  return text.replace(/\s*$/, "") + `\n\n// How spread out solar systems are and how big their bodies (Cartographer export).\nSystemScale {\n  ${v}\n}\n`;
}

function listLevels(content) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!(rel === "" && e.name === "assets")) walk(path.join(dir, e.name), rel + e.name + "/"); continue; }
      if (!e.name.toLowerCase().endsWith(".flecs")) continue;
      const text = fs.readFileSync(path.join(dir, e.name), "utf8");
      const gm = readGalaxyMap(text), sc = readSystemScale(text), cam = readCameraReach(text);
      out.push({ level: rel + e.name, map: gm ? gm.file : null, unitsPerPixel: gm ? gm.unitsPerPixel : null, playerFaction: gm ? gm.playerFaction : "",
        orbitScale: sc.orbit, moonScale: sc.moon, planetScale: sc.planet, starScale: sc.star, cameraRange: cam.maxRange, farClip: cam.farClip });
    }
  };
  walk(content, "");
  return out.sort((a, b) => (!!b.map - !!a.map) || a.level.localeCompare(b.level));
}

function scan(projectDir) {
  const dir = resolveProject(projectDir);
  if (!dir) return { error: "No Hyperborea project there (a folder with a .hbproject file and a Content folder)." };
  const content = path.join(dir, "Content"), mapsDir = path.join(content, "assets", MAP_DIR);
  const maps = fs.existsSync(mapsDir) ? fs.readdirSync(mapsDir).filter((f) => f.toLowerCase().endsWith(".demap")) : [];
  return { dir, project: projectFileIn(dir).replace(/\.hbproject$/i, ""), levels: listLevels(content), maps, mapDir: MAP_DIR };
}

// A plain file name: letters, digits, spaces, - and _ (no folders).
function safeName(s, ext) {
  let base = String(s || "").trim();
  if (base.toLowerCase().endsWith(ext)) base = base.slice(0, -ext.length);
  base = base.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_");
  return base ? base + ext : "";
}

const flecsString = (s) => JSON.stringify(String(s)); // "..." with \ and " escaped

// The DE.GalaxyMap value. An existing one keeps every member this doesn't set (draw flags, PlayerFaction when
// playerFaction is undefined, anything added later).
function galaxyMapValue(mapRel, upp, playerFaction, old) {
  const set = { File: flecsString(mapRel), UnitsPerPixel: String(upp) };
  if (playerFaction !== undefined) set.PlayerFaction = flecsString(playerFaction);
  if (!old)
    return `DE.GalaxyMap: {File: ${set.File}, UnitsPerPixel: ${set.UnitsPerPixel}, bDrawLanes: true, bDrawOrbits: true` +
      (playerFaction ? `, PlayerFaction: ${set.PlayerFaction}` : "") + "}";
  let v = old.trim();
  for (const [k, val] of Object.entries(set)) {
    const re = new RegExp("(\\b" + k + ":\\s*)(\"(?:[^\"\\\\]|\\\\.)*\"|[^,}]+)");
    v = re.test(v) ? v.replace(re, (_m, a) => a + val) : v.replace(/\}\s*$/, () => `, ${k}: ${val}}`);
  }
  return v;
}

// The level's text pointing at the map: its DE.GalaxyMap line updated, or a Galaxy entity with one added.
function withGalaxyMap(text, mapRel, upp, playerFaction) {
  const m = text.match(GALAXY_MAP_LINE);
  if (m) return text.replace(GALAXY_MAP_LINE, () => m[1] + galaxyMapValue(mapRel, upp, playerFaction, m[0]));
  return text.replace(/\s*$/, "") + `\n\nGalaxy {\n  ${galaxyMapValue(mapRel, upp, playerFaction, null)}\n}\n`;
}

// o: { project, mapText, mapFile, mode: "overwrite"|"new", level, template, newLevel, unitsPerPixel, playerFaction, overwriteMap,
//      orbitScale, moonScale, planetScale, starScale } (a scale undefined: the level's own is kept)
// playerFaction: the map faction the player plays ("" none, undefined keeps the level's).
function exportMap(o) {
  const s = scan(o.project);
  if (s.error) return s;
  const content = path.join(s.dir, "Content");
  const mapFile = safeName(o.mapFile, ".demap");
  if (!mapFile) return { error: "Give the map file a name." };
  const upp = +o.unitsPerPixel;
  if (!(upp > 0)) return { error: "Units per pixel must be above 0." };
  const scaleOk = (v) => v === undefined || (+v >= 0.1 && +v <= 100);
  if (![o.orbitScale, o.moonScale, o.planetScale, o.starScale].every(scaleOk)) return { error: "System scales must be between 0.1 and 100." };
  const mapRel = MAP_DIR + "/" + mapFile, mapAbs = path.join(content, "assets", MAP_DIR, mapFile);

  let levelRel, levelText;
  if (o.mode === "new") {
    const name = safeName(o.newLevel, ".flecs");
    if (!name) return { error: "Give the new level a name." };
    levelRel = name;
    if (fs.existsSync(path.join(content, levelRel))) return { error: `A level ${levelRel} already exists. Pick another name, or overwrite it.` };
    const tpl = s.levels.find((l) => l.level === o.template);
    if (!tpl) return { error: "Pick a template level." };
    levelText = fs.readFileSync(path.join(content, tpl.level), "utf8");
  } else {
    const lv = s.levels.find((l) => l.level === o.level);
    if (!lv) return { error: "Pick the level to overwrite." };
    levelRel = lv.level;
    levelText = fs.readFileSync(path.join(content, levelRel), "utf8");
  }

  // Another level's map isn't replaced by accident: the same file is fine only when asked, or when it's the one
  // this level already uses.
  if (fs.existsSync(mapAbs) && !o.overwriteMap) {
    const own = o.mode !== "new" && (readGalaxyMap(levelText) || {}).file === mapRel;
    if (!own) return { error: `${mapRel} already exists.`, mapExists: true, users: s.levels.filter((l) => l.map === mapRel).map((l) => l.level) };
  }

  fs.mkdirSync(path.dirname(mapAbs), { recursive: true });
  fs.writeFileSync(mapAbs, o.mapText, "utf8");
  let out = withGalaxyMap(levelText, mapRel, upp, o.playerFaction);
  out = withSystemScale(out, { orbit: o.orbitScale, moon: o.moonScale, planet: o.planetScale, star: o.starScale });
  fs.writeFileSync(path.join(content, levelRel), out, "utf8");
  return { ok: true, project: s.dir, level: levelRel, map: mapRel, levelPath: path.join(content, levelRel), mapPath: mapAbs };
}

// What the colony editor offers: the project's colony buildings and its PAI levels (pops per level).
function readHbdata(file) {
  const text = fs.readFileSync(file, "utf8");
  const type = (text.match(/^type\s*=\s*(\S+)/m) || [])[1] || "";
  return { type, data: JSON.parse(text.slice(text.indexOf("{"))) };
}
function colonyData(projectDir) {
  const dir = resolveProject(projectDir);
  if (!dir) return { error: "No Hyperborea project found. Set it in Export → Hyperborea level." };
  const assets = path.join(dir, "Content", "assets");
  const buildings = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.toLowerCase().endsWith(".hbdata")) continue;
      try {
        // DE::Building (Category, LaborCost, MonthlyUpkeep); files from before the game owned the type had one type
        // per category and the building in Building_Data (Labor_Point_Cost, Monthly_Credit_Upkeep).
        const { type, data } = readHbdata(p);
        if (/BuildingTree|Spaceport/i.test(type) || data.Category === "Spaceport") continue; // the spaceport is always added
        const b = data.Building_Data || data;
        if (!b || b.Name == null) continue;
        const rel = path.relative(assets, p).split(path.sep).join("/");
        buildings.push({ path: rel, name: b.Name, file: path.basename(p, ".hbdata"), tier: b.Tier || 1,
          labor: Math.max(0, b.LaborCost ?? b.Labor_Point_Cost ?? 0), upkeep: b.MonthlyUpkeep ?? b.Monthly_Credit_Upkeep ?? 0,
          category: rel.split("/").slice(-2, -1)[0].replace(/_/g, " ") });
      } catch (err) { /* not a building */ }
    }
  };
  walk(path.join(assets, "data", "Colony_Management", "Buildings"));
  buildings.sort((a, b) => a.category.localeCompare(b.category) || a.tier - b.tier || a.name.localeCompare(b.name));
  let pai = [];
  try {
    const chart = readHbdata(path.join(assets, "data", "Colony_Management", "PAI", "DA_PAI_LevelChart_Default.hbdata")).data;
    let pops = 0;
    // DE::PaiLevelChart {Levels: [{PopsGained}]}; older files: {Chart: {Levels: [{Pops_Points_Gained}]}}.
    pai = ((chart.Chart || chart).Levels || []).map((l) => { pops += Math.max(0, l.PopsGained ?? l.Pops_Points_Gained ?? 0); return { level: l.Level, pops, description: l.Description || "" }; });
  } catch (err) { /* no chart: levels without pops */ }
  return { dir, buildings, pai };
}

module.exports = { colonyData, scan, exportMap, resolveProject, guessProject, withGalaxyMap, readGalaxyMap, withSystemScale, readSystemScale, readCameraReach, safeName };
