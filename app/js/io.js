// File I/O: uses the Electron bridge (window.native) when present, browser fallbacks otherwise.
(function () {
  const DE = window.DE;
  const N = window.native || null;
  function download(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  async function blobToB64(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer()); let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }
  DE.io = {
    native: !!N,
    // returns saved path (native) or the name (browser)
    async saveText(text, suggested, path, filters) {
      if (N) return await N.saveFile({ path: path || null, defaultName: suggested, data: text, encoding: "utf8", filters });
      download(new Blob([text], { type: "application/json" }), suggested); return suggested;
    },
    async saveBlob(blob, suggested, filters) {
      if (N) return await N.saveFile({ path: null, defaultName: suggested, data: await blobToB64(blob), encoding: "base64", filters });
      download(blob, suggested); return suggested;
    },
    async openText(accept, filters) {
      if (N) return await N.openFile({ filters, encoding: "utf8" });
      return new Promise((res) => {
        const inp = document.getElementById("fileInput"); inp.accept = accept || ""; inp.value = "";
        inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => res({ name: f.name, path: null, text: r.result }); r.readAsText(f); };
        inp.click();
      });
    },
    // Several text files at once: [{ name, text }]
    async openTexts(accept) {
      return new Promise((res) => {
        const inp = document.getElementById("fileInput"); inp.accept = accept || ""; inp.value = ""; inp.multiple = true;
        inp.oncancel = () => { inp.multiple = false; res([]); };
        inp.onchange = () => { const fs = Array.from(inp.files); inp.multiple = false; Promise.all(fs.map(async (f) => ({ name: f.name, text: await f.text() }))).then(res); };
        inp.click();
      });
    },
    async openDataURL(accept) {
      return new Promise((res) => {
        const inp = document.getElementById("fileInput"); inp.accept = accept || "image/*"; inp.value = "";
        inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => res({ name: f.name, url: r.result }); r.readAsDataURL(f); };
        inp.click();
      });
    },
    // Autosave: a file in the app; localStorage in a browser, and for one left by an older version.
    async autosave(text) {
      if (N && N.autosaveWrite) {
        const r = await N.autosaveWrite(text); if (r.error) throw new Error(r.error);
        localStorage.removeItem("de_autosave"); // the older version's: out of date now
      } else localStorage.setItem("de_autosave", text);
    },
    // The autosaved map, or null when there's none. Throws when there is one but it can't be read.
    readAutosave() {
      let bad = null;
      for (const get of [() => (N && N.autosaveRead ? N.autosaveRead() : null), () => localStorage.getItem("de_autosave")]) {
        try { const t = get(); if (t) return DE.deserialize(t); } catch (e) { bad = bad || e; }
      }
      if (bad) throw bad;
      return null;
    },
    loadImage(url) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; }); },
    setTitle(t) { document.title = t; if (N && N.setTitle) N.setTitle(t); },
  };
})();
