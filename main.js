// Electron main process — Derelict Empires Cartographer
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const hb = require("./hyperborea");

let win, dirty = false;
function create() {
  win = new BrowserWindow({
    width: 1600, height: 950, minWidth: 1000, minHeight: 640,
    backgroundColor: "#070a12", title: "Derelict Empires Cartographer",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Window", submenu: [{ role: "reload", accelerator: "F5" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "togglefullscreen" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "quit" }] },
  ]));
  win.loadFile(path.join(__dirname, "app", "index.html"));
  win.on("close", (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win, { type: "question", buttons: ["Quit without saving", "Cancel"], defaultId: 1, cancelId: 1, title: "Unsaved changes", message: "You have unsaved changes. Quit anyway?" });
    if (r === 1) e.preventDefault();
  });
  win.webContents.on("will-prevent-unload", (e) => e.preventDefault()); // close handler above asks instead
}
function refocus() { if (win && !win.isDestroyed()) { win.focus(); win.webContents.focus(); } }
ipcMain.handle("saveFile", async (_e, o) => {
  let p = o.path;
  if (!p) {
    const r = await dialog.showSaveDialog(win, { defaultPath: o.defaultName, filters: o.filters || [] });
    refocus();
    if (r.canceled || !r.filePath) return null;
    p = r.filePath;
  }
  fs.writeFileSync(p, o.encoding === "base64" ? Buffer.from(o.data, "base64") : o.data, o.encoding === "base64" ? undefined : "utf8");
  return p;
});
ipcMain.handle("openFile", async (_e, o) => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: o.filters || [] });
  refocus();
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  return { path: p, name: path.basename(p), text: fs.readFileSync(p, "utf8") };
});
// Autosave: a file in the app's data folder (localStorage holds only about 5 MB, too little for a big map).
// Written beside the old one and then swapped in, so a crash part-way leaves the last good autosave.
const autosaveFile = () => path.join(app.getPath("userData"), "autosave.demap");
ipcMain.handle("autosaveWrite", async (_e, text) => {
  const f = autosaveFile(), tmp = f + "." + process.pid + ".tmp";
  try { await fs.promises.writeFile(tmp, text, "utf8"); await fs.promises.rename(tmp, f); return { ok: true }; }
  catch (err) { fs.promises.unlink(tmp).catch(() => {}); return { error: err.message }; }
});
ipcMain.on("autosaveRead", (e) => { try { e.returnValue = fs.readFileSync(autosaveFile(), "utf8"); } catch (err) { e.returnValue = null; } }); // null: none yet
// Export to Hyperborea (hyperborea.js)
// Installed by the Tool Manager the Cartographer isn't near the game, but it's started in the Derelict Empires folder.
ipcMain.handle("hbGuess", () => hb.guessProject(__dirname) || hb.guessProject(process.cwd()));
ipcMain.handle("hbPick", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Hyperborea project folder (with the .hbproject file)", properties: ["openDirectory"] });
  refocus();
  if (r.canceled || !r.filePaths.length) return null;
  return hb.resolveProject(r.filePaths[0]) || { error: "No Hyperborea project there (a folder with a .hbproject file and a Content folder)." };
});
ipcMain.handle("hbScan", (_e, dir) => { try { return hb.scan(dir); } catch (err) { return { error: err.message }; } });
ipcMain.handle("hbColonyData", (_e, dir) => { try { return hb.colonyData(dir); } catch (err) { return { error: err.message }; } });
ipcMain.handle("hbExport", (_e, o) => { try { return hb.exportMap(o); } catch (err) { return { error: err.message }; } });
ipcMain.on("showItem", (_e, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); });
ipcMain.on("openExternal", (_e, url) => { if (/^(obsidian|https?):/i.test(url)) shell.openExternal(url); });
ipcMain.on("setDirty", (_e, d) => { dirty = !!d; });
ipcMain.on("setTitle", (_e, t) => { if (win) win.setTitle(t); });
app.whenReady().then(create);
app.on("window-all-closed", () => app.quit());
