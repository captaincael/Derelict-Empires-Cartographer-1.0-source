// Screenshots of the system view, for checking it: the Cartographer opened on a map (in a user-data folder of its
// own, so the real autosave is untouched), one system, each scale mode.
//   npx electron tools/shot.js <map.demap> <system name> <out folder> [zoom ...] [--focus=<numeral or name>]
//                              [--select=<numeral, name or star:i>]
// Writes <system>-<mode>[-z<zoom>].png for map, log and true (true at each zoom given, default 1), true mode centred on
// the body given by --focus.
"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path"), os = require("os");
const [mapPath, sysName, outDir, ...zooms] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const focus = (process.argv.find((a) => a.startsWith("--focus=")) || "").slice(8);
const select = (process.argv.find((a) => a.startsWith("--select=")) || "").slice(9); // a body (numeral or name) or star:<i>
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "cartographer-shot-")));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1600, height: 950, show: true, backgroundColor: "#070a12",
    webPreferences: { preload: path.join(__dirname, "..", "preload.js"), contextIsolation: true, nodeIntegration: false } });
  const page = path.join(__dirname, "..", "app", "index.html");
  await win.loadFile(page, { hash: "shot" });
  await win.webContents.executeJavaScript(`localStorage.setItem("de_autosave", ${JSON.stringify(fs.readFileSync(mapPath, "utf8"))}); true`);
  await win.loadFile(page, { hash: "shot" }); // boots from the "autosave"
  await wait(800);
  const ok = await win.webContents.executeJavaScript(`(() => {
    const T = window.DE_SHOT, s = T && T.S.p.systems.find((x) => x.name === ${JSON.stringify(sysName)});
    if (!s) return false; T.openSystem(s.id); T.V.animate = false;
    const sel = ${JSON.stringify(select)}, b = s.bodies.find((x) => x.numeral === sel || x.proper === sel);
    if (sel) { T.S.selBody = b ? b.id : sel; T.renderInspector(); }
    return true; })()`);
  if (!ok) { console.error("no system named " + sysName); app.exit(1); return; }
  fs.mkdirSync(outDir, { recursive: true });
  const shots = [["map", 1], ["log", 1], ...(zooms.length ? zooms : ["1"]).map((z) => ["true", +z])];
  for (const [mode, zoom] of shots) {
    await win.webContents.executeJavaScript(`(() => { const T = window.DE_SHOT; T.V.mode = "${mode}"; T.V.resetCam(); T.V.cam.zoom = ${zoom}; T.renderInspector(); T.redraw(); return true; })()`);
    if (focus && mode === "true") // pan so the body is in the middle (its screen spot from the last draw)
      for (let k = 0; k < 3; k++) {
        await wait(100);
        await win.webContents.executeJavaScript(`(() => { const T = window.DE_SHOT, s = T.S.p.systems.find((x) => x.id === T.S.sysId);
          const b = s.bodies.find((x) => x.numeral === ${JSON.stringify(focus)} || x.proper === ${JSON.stringify(focus)});
          if (!b || !b._pos) return false; T.V.cam.px += (T.V.P.cx - T.V.cam.px) - b._pos[0]; T.V.cam.py += (T.V.P.cy - T.V.cam.py) - b._pos[1]; T.redraw(); return true; })()`);
      }
    if (select) await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('[data-sec="body"]'); if (s) s.scrollIntoView(); return true; })()`);
    await wait(400);
    const img = await win.webContents.capturePage();
    const file = path.join(outDir, `${sysName}-${mode}${mode === "true" ? "-z" + zoom : ""}.png`);
    fs.writeFileSync(file, img.toPNG());
    console.log(file);
  }
  app.exit(0);
});
