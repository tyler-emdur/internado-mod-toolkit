# Modding guide

Everything you need to change the game, and where it lives.

## The loop

1. Open the site once and drop your `.nds` file. It's stored in your browser;
   you never pick it again on that device.
2. **Mod toolkit** (`/`) — pick a text table, search, edit any line in any of the
   seven languages. A live meter shows how much room each table has left.
3. **Play patched ROM** — the build goes straight into the player. Your change
   shows up in-game, usually within seconds of pressing Start.
4. **Save patch…** exports your edits as a small JSON file you can share or
   commit. Friends load it with **Load patch…** on their own ROM.

Edits are kept in your browser between visits. Nothing is ever uploaded.

## What's moddable today

| Area | Status | Where |
|---|---|---|
| All dialogue, menus, UI text (25 tables × 7 languages) | Working, in the browser and CLI | `js/langdb.js`, `tools/langdb.py` |
| Quest scripts (Lua 5.1 bytecode, `.luab`, 275 files) | Located and documented, no editor yet | `docs/FORMATS.md` |
| 2D art (NCGR/NCLR/NCER/NSCR) | Located, no editor yet | `docs/FORMATS.md` |
| 3D models, audio, fonts | Located, no editor yet | `docs/FORMATS.md` |

The rule every patch follows: a file is rewritten **inside its existing slot** in
the ROM, so the header, file table and every other file stay byte-identical.
That's what makes patches small, safe and shareable. A change that doesn't fit
its slot is refused rather than shuffling the ROM around.

## Code map

| File | What it does |
|---|---|
| `js/nds.js` | Reads the DS ROM container: header, file table (FAT), file names (FNT); patches a file in place |
| `js/langdb.js` | Parses and rebuilds the game's string tables |
| `js/app.js` | The editor page |
| `js/play.js` | The player page: emulator setup, intro skip, fullscreen |
| `js/chaos.js` | The sandbox layer: build-up, items, physics, HUD. All art drawn in code |
| `js/keys.js` | Keyboard → DS buttons (WASD, E, Q…). Change bindings in `BINDINGS` |
| `js/stylus.js` | Mouse → DS touchscreen |
| `js/romstore.js` | Keeps the ROM and the latest patched build in IndexedDB |
| `tools/langdb.py` | Same text pipeline as a dependency-free CLI: `list`, `dump` to CSV, `patch` from CSV |
| `docs/FORMATS.md` | Reverse-engineering notes for every format in the ROM |

## Player switches

- `/play?intro` — show the full boot sequence and the language choice.
- `/play?patched` — play the last build sent from the editor.
- `/play?core=melonds` — try another emulator core (melonDS needs your own BIOS files).
- `/play?chaos=on` — skip the build-up and open the sandbox straight away.
- `/play?chaos=off` — the plain game, no sandbox ever.

## The sandbox

The player looks like the plain game for about 2½ minutes. Then the picture starts
glitching, and it breaks open into an open-world sandbox drawn over the page:
fireworks, dump trucks, blocks, explosions, a glide camera, zero gravity and a
Mayhem button. A wanted level climbs as you wreck things, and the world sets off
random events on its own. The game underneath keeps running and stays playable.
Press `` ` `` to unlock it early, and again to hide or show it.

To add an item, add an entry to `ITEMS` in `js/chaos.js`, a case in `use()` and an
icon in `drawIcon()`. Draw everything in code: no art from other games.

## Ground rules

No game data goes in this repository: no ROM, no extracted art, audio or
scripts. `.gitignore` blocks the common formats. Patches are distributed as
edit lists that apply to a ROM each player supplies themselves.
