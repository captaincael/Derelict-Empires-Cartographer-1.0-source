Tags: #Tool #ProceduralGeneration #GalaxyMap
**status:** v1.0
author: Caelen Pagnucco (built with Claude)
last_updated: 2026-11-11

# Derelict Empires Cartographer

![[Cartographer screenshot.png]]

Desktop map editor for the galaxy, its sectors, and every solar system. Its political map and timelapse videos follow the HOI4 "Mapped" style.

**Run it:** unzip `Derelict Empires Cartographer-win32-x64.zip` anywhere (outside OneDrive is best), then open `Derelict Empires Cartographer.exe`. No install is needed. Windows SmartScreen may warn the first time because the app is unsigned: choose *More info → Run anyway*.

Maps save as `.demap` files (JSON).

---

## How it maps to the design docs

| Design doc | In the tool |
|---|---|
| [[Chunk based generation]]: 100×100 grid, chunks roll a theme, cells roll system-or-void, chunk IDs `x,y` | Generator grid (30–200 chunks). Each cell rolls for a system or a void. The status bar shows the chunk ID under the cursor. |
| [[ogs_maptool]]: provinces → **sectors**, land → **Core** (static, handcrafted), ocean → **Oblivion** (procedural every new game), "land map / boundary map" input | Sectors are Core or Oblivion. **Generate → Regenerate Oblivion** rebuilds only the Oblivion sectors. Core sectors and *Locked* systems are never touched. **Generate → From image** takes a picture as the galaxy mask (your land map). |
| [[AProceduralAConstellation]] + Themes folder | Each sector has a constellation theme: Frontier Wilds, Abandon-Sector, Battlefields, Echoes of War, Locust Zone, Quarantine Zone, plus Core Worlds. The theme sets system density, despoiled-world rate, ruins, structures and lane richness. All of these are editable in *Constellation themes*. |
| [[Stars Types]] (d12) | All 12 star types, weighted. Binary systems are possible (up to 4 stars). |
| [[Star Systemprogen v1]]: "base heat, each ring gets a mod" | Each system has a base heat set by its star. Every ring derives its own heat, which drives which planet types can spawn there. Rings are colour-banded hot→cold in the system view. |
| [[Planets classes]] / Planet Types / Traits folders | Virgin, Dead and Despoiled planet types, with your full trait list (Positive / Negative / Despoiled / Special ruins). |
| [[System Naming Structure]] | Automatic designations: *Cipolin Primus*, *Cipolin I Corvax*, *Cipolin I-a Helion*. |
| Colony Name Libraries | System names draw on the Cartographers "drifted" pool and the Germanic prefix + suffix registers. |
| Faction Profiles | Default factions: Concordian Remnant, Magino Diktat, Portatus, House of Commons, Marcher Presidium, Corsair Clans, Locust, crisis factions and others. All are editable. |

---

## Galaxy view

**Tools** (left bar, or press the key):

- **V Select / move**: click to select, Shift+click to add to the selection, drag to move. Double-click (or Enter) opens the solar system. Click empty space to select that sector.
- **A Add system**: click to place a new, randomly rolled system that follows its sector's theme.
- **L Hyperlane**: click two systems to connect or disconnect them. Shift keeps chaining. Click a lane to delete it.
- **B Ownership brush**: paints the active faction onto systems. Alt unclaims. `[` and `]` change the brush size.
- **G Fill**: click a system to give its whole sector to the faction. Shift+click flood-fills along lanes through same-owner systems.
- **P Sector painter**: paints chunks into the chosen sector. Ctrl+click picks a sector from the map, Alt erases to void, and *+ New sector* creates a Core sector to paint.
- **X Delete systems**
- **M Move layer**: pan the active layer (see *Layers*)
- **C Map bounds**: resize or crop the map (see *Map bounds*)

**Navigation:** mouse wheel zooms, and right-drag, middle-drag or Space+drag pans. **F** frames the galaxy.

**Map modes** (top right):

- **Political**: faction territory with HOI-style borders and names
- **Themes**: sectors coloured by constellation theme
- **Core / Oblivion**: gold for Core, purple for Oblivion

**Generate menu:**

- New procedural galaxy (15 formations, see *Galaxy formations*). Settings: seed, number of sectors and Core sectors, density, lane settings, and starting empires grown along the lanes.
- Regenerate Oblivion sectors (Ctrl+R): keeps Core sectors and locked systems.
- Rebuild lanes, and re-seed empires.

## Surveyed systems

A system's panel has a **Surveyed** checkbox (in the galaxy view and the solar system view). With several systems selected, **Mark surveyed** / **Mark unsurveyed** set them all, and the panel shows how many already are. A surveyed system has a thin teal ring around its star.

In the game, every planet and moon of a surveyed system starts surveyed, so its hazard rating shows in the planet panel instead of "Hazards Hidden". The UE5 export carries `surveyed` per system, and the Explorer finds them with `surveyed` or the *Surveyed systems* quick search.

## Explorer (search the galaxy)

Open it with **🔭 Explorer** in the top bar, or **Ctrl+F**. It's a floating window you can drag by its title bar and resize from the corner. Esc closes it.

- **Indexes every object**: systems, stars, planets, moons, structures, belts and clouds.
- **Search box**: type any words, such as `black estoc`, `habitable jungle`, `corsair derelict` or `ruins`. Every word must match somewhere in the name, type, class, traits, system, sector, theme or owner.
- **Quick searches**: Black Estoc Battlestations, Habitable worlds, Virgin / Despoiled worlds, Ruins, Derelicts, Locust Spires, Gas giants, Colonies, Capitals, Surveyed systems, and Binary+ systems.
- **Filters**: Object, Type, Planet class, Trait, Owner, Colony, Core/Oblivion region, Theme and Layer.
  - **Colony** keeps only colonies (planets, moons, structures and clouds with a colony owner) or only the rest. With **Owner** it lists one faction's colonies; with **Object: Moons** only colonised moons. Colonies are marked *colony* in the Owner column, and `colony` also works in the search box.
- **Counts**: the total number of matches and the number of systems they're in, plus a bar chart counted by type, object, class, owner, sector, region, theme, trait or system. Click a bar to filter to it.
- **Results table**: sortable columns. Click a row to fly to that system; double-click to open the solar system with that planet or structure selected.
- **Highlight on map**: draws a gold ring around every system with a match.
- **Select the matching systems**: selects them all on the map, so you can paint owners, move them to a layer, and so on.
- **Export results (CSV)**: saves the current results as a spreadsheet.
- **Deleting**: each row has a **✕** button that deletes that object straight away. Tick rows and use **🗑 Delete checked**, or use **🗑 Delete all N matches**; both ask for confirmation first.
  - Deleting a system removes everything in it and its lanes.
  - A system's last star is never deleted.
  - Every delete can be undone with Ctrl+Z.
- **Owners**: when a timeline keyframe is selected, the Explorer shows owners as of that date.

## Galaxy formations

**Generate → New procedural galaxy** shows a thumbnail grid of 15 formations and a **live preview** that updates as you change settings. When you're generating around a hand-made Core, the Core shows in gold.

| Formation | Look |
|---|---|
| Spiral | Classic logarithmic arms with a central bulge |
| Barred spiral | A central bar, with arms starting from its ends |
| Ringed spiral | A spiral wrapped by an outer ring |
| Flocculent | Many short, patchy, broken arm fragments |
| Lenticular | A flattened lens-shaped disc with a bright bulge and no arms |
| Elliptical | A smooth oval |
| Disc | A round, evenly filled disc |
| Ring | A hollow ring around a small nucleus |
| Cartwheel | An outer ring joined to the nucleus by spokes |
| Irregular | Asymmetric, noise-shaped clouds |
| Clusters | Separate star clumps |
| Interacting pair | Two colliding galaxies with tidal bridges and tails |
| Shattered | A spiral cracked into fragments, with missing pieces and void rifts between them (fits the post-Fall setting) |
| Uniform field | Fills the whole map rectangle, for non-galactic sector maps |
| From image | Your own mask image |

Shape controls:

- **Galaxy size** and **Rotation** work for every formation.
- **Arms / spokes** applies to spirals, the barred spiral and the cartwheel.
- **Arm twist** and **Arm width** shape the spiral arms.
- **Bar length** applies to the barred spiral.
- **🎲 New seed** re-rolls the noise.

### Regenerating around the Core

The Core is the centre of the setting, so both **Regenerate Oblivion** (Ctrl+R) and generating with *Keep hand-made Core* place the galaxy around it:

- The formation is **centred on your Core**, even if the Core sits off-centre on the map.
- It is scaled up so it comfortably contains the Core.
- The Oblivion **grows outward from the Core's outer border**. Every chunk touching the Core becomes Oblivion space, so there is never a void gap around the Core.
- Ctrl+R re-rolls with a new seed but keeps the last formation and shape settings you used.

## Building the Core by hand

1. **File → New empty map.** This opens a blank grid with one Core sector, "Core Worlds", and the sector painter already selected. Paint your Core region. *+ New Core sector* adds more.
2. **A (Add system).** Clicking inside a Core sector places an **empty, locked, handcrafted** system: a single Yellow Dwarf and nothing else. The *New systems* dropdown switches between Auto, Always empty and Always roll.
3. Press **Enter** (or double-click) to open the system and build it.
   - Add stars, planets, moons, belts and structures.
   - Set types, sizes, rings and traits.
   - Name planets: the box suggests your unique worlds (Astrapolis, Isis, Ganzir…).
   - **Lore note** links a system or planet to a vault note. The ↗ button opens it in Obsidian; the vault name is set in the *Map* panel.
   - *Clear all bodies* gives you a blank system.
4. The **Core worlds** panel lists every handcrafted system. Click one to fly to it, double-click to open it. *Lock all Core systems* is also there.
5. **Generate → New procedural galaxy** with **Keep hand-made Core** checked builds the Oblivion around your Core in the chosen shape. Ctrl+R re-rolls only the Oblivion. Factions you assigned by hand keep their systems.
6. The UE5 export marks these systems `handcrafted: true` and includes `loreNote`.

## Name lists (CSV)

The **Name lists** panel (above *Map*) takes your own CSV files of planet and sector names. Several can be picked at once.

- A file needs a **Name** column, or names in its first column. A **Weight** of 0 leaves a name out; other weights are ignored.
- Untick a file to stop using it, × removes it. Adding a file with the same name again replaces it.
- **Files**: *One file per sector* gives each sector's planets one file (sectors take turns through the files); *Mixed everywhere* picks a file for each planet. Sector name files always take turns.
- **Planets named**: the share of planets with a proper name; the rest have only their numeral.
- New galaxies, regenerated Oblivion, and new systems, planets and sectors use the ticked files. **Rename planets** and **Rename sectors** apply them to the map you have, keeping the Core, locked systems and layers, and names you typed yourself.
- No name from the files is given out twice on a map. Files are read in order from a random row, wrapping round. When every file runs out, new planets get built-in names and renamed ones only their numeral.
- System and moon names stay built-in. The files are saved in the map (not in the Hyperborea export), and a seed makes the same galaxy with or without them.

## Map bounds

The map has a visible border with gold corners, its size in chunks, and the area outside it dimmed. Width and height can differ.

- **Bounds tool (C)**: drag any edge or corner handle. Dragging outward enlarges the map on that side; dragging inward crops it. A live preview shows the new size and how many systems would be cropped.
- The tool panel also has exact **Width / Height** fields with a 9-point **Anchor**, like Photoshop's Canvas Size, plus **Fit to content** to trim the map around everything on it.
- The generator takes separate width and height. The galaxy stays round and centred on wide maps.
- **Fit galaxy to bounds** (tool panel, or *View → Fit galaxy to bounds*) is the opposite of *Fit to content*: it scales the galaxy evenly to fill the bounds, 2 chunks in from the edge, and centres it. Systems, sector cells, the galaxy glow, image layers and sector seeds move together; planets and lanes are unchanged. Sector borders are redrawn on the chunk grid, so a system right on a border can end up in the neighbouring sector (the toast says how many). Shrinking a galaxy does this more often than enlarging one. Undo is available.
- Exports use the real size: the UE5 JSON has `gridWidth` / `gridHeight`, and the PNG maps are sized to match.

## Layers (Photoshop-style)

The **Layers** panel (right side) lists the stack top to bottom.

- **●** shows or hides a layer. **🔒 / ·** locks or unlocks it.
- Drag a row, or use **↑ ↓**, to change the drawing order. Each layer has its own **opacity**.
- **Content layers** (◆) hold systems and the sectors painted for them. *Core Worlds* and *Oblivion* exist by default. **+ Layer** adds your own, for example "Derelict landmarks" or "Locust incursion".
  - New systems and sectors go into the active content layer.
  - **Move N selected systems here** reassigns systems to a layer, and **Merge ↓** combines a layer with the content layer below it.
  - Hidden or locked layers can't be selected, painted or edited.
  - *Regenerate Oblivion* only rebuilds the Oblivion layer. Every other content layer is kept.
- **Image layers** (▣) are for reference art, sketches or backdrops. Each has blend modes (Normal, Screen, Add, Multiply, Overlay…), position, width with aspect kept, **Fit / Stretch to map**, and **Replace image**.
- **Effect layers** (✧): Galaxy glow, Chunk grid, Territory, Hyperlanes and Labels. You can reorder or hide them; for example, drag Labels below Territory, or hide Hyperlanes.
- **Move tool (M)**: drag on the map to pan the active layer.
  - Content layers move in whole chunks and carry their sectors with them. Sectors they land on are overwritten, and cells they leave become void.
  - Image layers move freely; hold Shift to snap to chunks.
  - Arrow keys nudge by one chunk (Shift+arrow moves five chunks on content layers).
  - Lanes stay attached to their systems, so after a big move you may want **Generate → Rebuild lanes**.

## Solar system view

Open a system by double-clicking it.

The system is shown in 3D, like EVE Online's in-space view: every orbit is a circle round the star, tilted a little out of the system plane.

- **Camera**: drag empty space to orbit the view round the star; right-drag (or Space-drag) to pan; the mouse wheel zooms towards the cursor. **T** switches between top-down and the tilted view, **F** resets the view. The gizmo in the bottom-right corner shows the plane's axes and the camera's tilt.
- **Orbit tilts**: each planet, belt, cloud and structure has an **Inclination** (degrees out of the plane) and a **Tilt direction** (where round the star the orbit rises above the plane), set in its panel. Each moon has its own **Tilt** in its planet's panel. Most planets are tilted a few degrees, some up to 15°, now and then a steep one; belts stay near the plane; moons tilt more. A body's default tilt comes from its id, so it stays the same until you change it. **Orbit tilts: Re-roll** gives the whole system new tilts; **Flatten all** puts every orbit back in the plane.
- **Drop lines**: dashed lines from tilted bodies down to the plane (blue above it, orange below), so you can read how high or low a body sits.
- **EVE spacing**: each ring is 30% further out than the last (the game spaces orbits the same way), so inner planets crowd the star and outer ones are far apart. Untick it for evenly spaced rings.
- **Scale: Map / Log / True** (or **M** to cycle). The game makes each system real size (real orbits in AU, real planet and star sizes), from the same rings and sizes and the same rolls, so these show it as the game will:
  - **Map**: the rings as above, bodies at readable sizes. For editing. Each ring's label also gives its real distance (R3 · heat · 0.58 AU).
  - **Log**: the game's real orbits, distances on a log scale so the inner and outer orbits both fit. A ruler out from the star marks 0.1, 0.2, 0.5, 1, 2, 5... AU. Bodies at readable sizes.
  - **True**: real distances and sizes, linear. Planets are dots with labels (a label that would sit on another is left out), with a scale bar (km, AU, light-minutes). The wheel zooms from the whole system down to a planet and its moons at their real distances. Orbits go round at their real periods.
  - Nothing new is saved: the map is still rings and sizes. Two bodies on one ring get their own real orbits in the game, one a little further out than the other.
- **Real-scale readouts**: the system's panel gives its orbits' range and its real size (and how much it was drawn in, if it was too big for its space). A planet's panel gives its real orbit, year, radius and mass, and each moon's distance and month; a belt's its orbit and width; a moon's its distance, month and radius; a star's its radius, mass, light and how far it is from the first star.
- Drag planets, structures and clouds to move them between rings (the ring under the mouse is read on the system plane, in any scale mode).
- **Belts**: a belt's **Type** is Asteroid Belt or Ice Field (cold rings start as Ice Fields). **Width**, **Density** (times the game's default belt) and **Clumpiness** (0 even, 1 default, 2 tight clumps) are saved in the map and used by the game, and the preview draws the belt as the game lays out its rocks. Give it a **Name**, or it's called "System Belt (Ring n)" (or "Ice Field"). In the game each belt is selectable, with ore, rare ore and gas deposits rolled for its type.
- **Planet discs**: tick **Disc** in a planet's panel to give it a ring of rock or ice. **Inner edge** and **Outer edge** are in planet radii from its centre (1 is the surface); **Density** and **Clumpiness** work as a belt's; **Disc tilt** and **Disc direction** tip it out of the system plane. Generated Debris Ring worlds always have one, most Shattered worlds and some gas giants do; planets in maps you already have stay as they are until you tick it. Discs are saved in the map (`disc` on the planet) and the UE5 export (`disc`, radii in planet radii). The game spawns them from the map with the same edges, tilt, density and clumpiness, as rock or ice.
- **Moons**: click a moon on the map or in the Bodies list to select it. Its panel has its name, type, size, position round its planet, inclination and tilt direction, colony owner and traits. **Delete** removes the selected moon (not its planet); the button at the bottom goes back to the planet.
- Tilts are saved in the map (`incl`, `node` on each body and moon) and the UE5 export (`inclination`, `ascendingNode`). The game spawns planets, moons and asteroid belts on the same tilted orbits; bodies saved without a tilt get the same default tilt there as here.
- The inspector covers: star types and scale, base heat and ring count, planet type, size, proper name, colony owner, traits, moons, structures (including derelict hulks), and notes.
- **Colony setup**: a planet or moon with a colony owner has a **Set up…** button (next to the owner). It sets how the colony starts in the game, and is saved in the map, so exporting over a level keeps it:
  - **Capital**: the faction's capital (one per faction; ticking it clears the others). With automatic buildings it gets a Research Center.
  - **Population**: a PAI level (with its pops), or *Automatic*: as large as the planet's own farmland can feed.
  - **Buildings**: *Automatic* (farms on the best farmland until it's fed, light industry, mines on the richest mineral ground, machine bays), or exactly the buildings you list, with counts. The list comes from the game project's building data, so it's the same as the game's. The game places them in order while the pops last (a note warns when they don't fit), farms on the best farmland and mines on the richest mineral ground. The spaceport is always added.
  - **Clear** puts everything back to automatic.
- Moons have their own **Colony owner** (under each moon in the planet's panel; click a moon in the Bodies list to open its planet). A colonised moon gets a ring in its owner's colour on the system view and in the Bodies list. The Explorer lists it under its own owner, and the UE5 export gives each moon an `owner_country_id`.
- *Re-roll contents* regenerates the system using its sector's theme.
- Esc returns to the galaxy.

### Real scale and the game (for developers)

`app/js/real.js` is the game's real-scale maths (Derelict Empires: `Galaxy/RealScale.cpp` `realScaleSystem`, fed by `Galaxy/CartographerMap.cpp` `buildMapSystem`), with the game's star and planet type tables. A game test (`Tests/TravelTests.cpp`, "the Cartographer's real scale is the game's") spawns the frozen test map and checks every star, planet, moon and belt against `tools/real-parity.js`'s output for it (`Content/assets/data/Maps/tests/Untitled_Galaxy_test.real.json`). Change either side and rerun it:

    node tools/real-parity.js <game>/Content/assets/data/Maps/tests/Untitled_Galaxy_test.demap <game>/Content/assets/data/Maps/tests/Untitled_Galaxy_test.real.json

`tools/shot.js` takes screenshots of a system in each scale mode, in a user-data folder of its own (your autosave is untouched): `npx electron tools/shot.js <map> <system> <out folder> [zoom ...] [--focus=VI] [--select=VI]`.

## Timeline (HOI4 "Mapped" style)

1. The **Base** state is the starting map.
2. Click **+ Keyframe**. Give it a date and an event caption, for example *"40 AF: Marcher Rebellion"*.
3. With that keyframe selected, paint ownership with **B** or **G**. Only the changes are stored on the keyframe, and later keyframes build on earlier ones.
4. Press **▶** (or tap Space) to play. With *smooth* on, borders cross-fade between keyframes. With *overlay* on, the date, caption and faction leaderboard are shown.
5. **● Record** plays the whole timeline into an **MP4** video at 720p, 1080p, 1440p, 4K or vertical. It uses your current camera framing, and you can set a title and watermark. The file is ready for Premiere or After Effects.

The calendar prefix and suffix ("Year ___ AF") and the base date and caption are set in the *Map* panel.

## Lumpiness and the EVE-like preset

**Generate → New procedural galaxy…** has a **Lumpiness** setting: how much the galaxy's outline breaks into lobes and bays. **EVE-like preset** sets an irregular, lobed galaxy with 64 sectors, as EVE's New Eden looks from above.

## Export to Hyperborea

**Export → Hyperborea level…** sends the map straight into the game's Hyperborea project.

- **Project**: the folder with the `.hbproject` file (Browse, or type the path). The app remembers it and finds `Derelict_Empires_Hyperborea` next to the Tools folder on its own.
- **Overwrite a level**: pick a level. Its `DE.GalaxyMap` is pointed at this map; the rest of the level (sky, camera, settings) stays. A level without a galaxy map gets a `Galaxy` entity with one.
- **New level**: a name, and the level to copy (sky, camera, settings). Existing names are refused.
- **Map file**: written to `Content/assets/data/Maps/<name>.demap`. When overwriting a level it defaults to the level's current map file; a note warns when the file exists, and names other levels that use it.
- **Units per pixel** (UE cm per map pixel) comes from the level. The dialog shows the resulting bounds and galaxy size in km.
- **System scale** (the level's `DE.SystemScale`) spreads each solar system out in the game: **orbits ×** puts planets, belts and orbit lines that many times further from their star, **moons ×** puts moons that many times further from their planet (a map's planet discs keep to their planet's size). **Body size** makes planets and moons (**planets ×**) and stars (**stars ×**) bigger in the game; a star stops short of its innermost orbit. The map itself is unchanged (the Cartographer's system view stays schematic). Changing orbits × changes units per pixel by as much, so systems keep their spacing. 1 and 1 is the original size; a level without a `SystemScale` gets none added.
- The dialog warns when the level's camera range (`Camera_MaxRange`) or far clip is short of the map's corners. Raise them in the level (or the editor) when you spread the map out.
- **Player faction**: the map faction you play. At Play the game tags you into it (like `Tag_FactionPawn_<Name>`), and every planet and moon with a colony owner becomes that faction's colony, with a starting spaceport. Each map faction that owns colonies gets a game faction of its name. It comes from the level (`PlayerFaction` on its `DE.GalaxyMap`); "none" leaves you as the game's own player faction. Owned structures and clouds aren't founded, since the game doesn't spawn them yet.
- Each founded colony is set up to suit its planet: as large a population as its own farmland can feed, farms on its best farmland, mines on its richest ore / gas / organics provinces, light industry and machine bays for the rest, and six months of stores. The colony named by the level's `CapitalColony` (e.g. `"Aeluna"`) also gets a Research Center.
- Exporting changes only the map file, units per pixel and player faction on the level's `DE.GalaxyMap`, and the level's `DE.SystemScale`; its other settings, such as `CapitalColony`, stay.

The editor reloads a level that changes on disk. The galaxy is built from the map when you press Play.

## Exports (for UE5)

- **UE5 galaxy data (JSON)** contains:
  - sectors, with Core/Oblivion, `isStatic`, theme and chunk ID
  - systems, with gUIds such as `SYSTEM-NAME-0001`, world position, grid cell and `owner_country_id`
  - stars and bodies; planets carry a `planetData` block that mirrors `Colony_Import_Batou.json` (`planet_Name`, `gUId`, `seed`, `type`, `scale`, `environmental_Conditions`, …)
  - lanes, factions, themes and timeline
- **Sector ID map (PNG)**: 1 px per chunk. `R + G×256 = sectorId + 1`, and `B = 255` marks Core sectors. You can sample it from `Galaxy_Grid` (a texture-driven PCG grid) to find each chunk's sector.
- **Core / Oblivion mask (PNG)**: white is Core, grey is Oblivion, black is void.
- **PNG** of the current view (2×), or of the whole galaxy at 4096².

## Files & safety

- Ctrl+S saves and Ctrl+Shift+S saves as. Undo / redo is Ctrl+Z / Ctrl+Y (40 steps).
- The app autosaves every 15 s after a change, whatever the map's size, to `autosave.demap` in its data folder (`%APPDATA%\Derelict Empires Cartographer`). It tells you if that fails. *File → Recover autosave* restores the last session, and the app reopens your last session on launch.
- To change the tool itself: the source is in `source/`. Run `npm install` and then `npm start`. `npm run build-win` repackages the .exe.
