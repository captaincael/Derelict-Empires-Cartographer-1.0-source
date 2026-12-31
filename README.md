# Derelict Empires Cartographer — source (v1.0)

Desktop galaxy / sector / solar-system map editor for *Derelict Empires*.
Electron app; the editor itself is plain HTML/CSS/JS (no build step).

## Run from source
Needs Node.js 18+ (https://nodejs.org).

    npm install
    npm start

## Build the Windows .exe

    npm run build-win

The portable app is written to `dist/Derelict Empires Cartographer-win32-x64/`.

    npm run release                                 (that, zipped)
    npm run release -- --publish --notes notes.md   (and published on GitHub, where the Tool Manager installs it from:
                                                     bump the version in package.json, commit and push first)

## Layout

| File | What it does |
|---|---|
| `main.js` | Electron main process: window, native open/save dialogs, unsaved-changes prompt, opening Obsidian links |
| `hyperborea.js` | Export to a Hyperborea project: finds its levels, writes the `.demap`, points a level's `DE.GalaxyMap` at it and sets its `DE.SystemScale` |
| `preload.js` | Safe bridge (`window.native`) between the page and the main process |
| `app/index.html`, `app/style.css` | UI shell |
| `app/js/data.js` | Reference data from the vault: star types, planet types, traits, themes, factions, name pools |
| `app/js/core.js` | RNG/noise, project model, layers, map bounds resize, layer moves, save format, undo history, timeline |
| `app/js/names.js` | Name lists: reads CSV files of planet and sector names, hands them out, renames an existing map |
| `app/js/gen.js` | Procedural generation: galaxy shape → sectors (Core/Oblivion) → systems → hyperlanes → empires |
| `app/js/galaxy.js` | Galaxy renderer: layer stack, territory borders, sectors, lanes, bounds frame, video overlay |
| `app/js/system.js` | Solar-system view renderer |
| `app/js/io.js` | File I/O (native in Electron, browser fallback) |
| `app/js/app.js` | Application controller: tools, inspector, layers panel, timeline, recording, exports |

You can also open `app/index.html` directly in Chrome or Edge to try changes quickly. Saving then goes through downloads instead of native dialogs.

See `GUIDE.md` for the user guide.
