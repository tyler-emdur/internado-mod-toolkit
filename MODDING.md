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
| Game logic: who you play, where you start, quests, NPCs, items, doors (275 Lua scripts) | Working from the CLI: decompile, write plain Lua, put back | `tools/gamekit.py`, [docs/ENGINE.md](docs/ENGINE.md) |
| Dialog structure (who says what, choices) | Decoded, read-only | `tools/sxdt.py` |
| Room layouts (`.cob`) | Names known, layout not decoded | [docs/ENGINE.md §6](docs/ENGINE.md) |
| 2D art, 3D models, audio, fonts | Standard Nitro formats, no editor yet | `docs/FORMATS.md` |

Start with [docs/ENGINE.md](docs/ENGINE.md). It covers how the game runs, all 91
engine functions, every quest, room, character and item, the hidden debug room,
and recipes.

### Changing the game's logic

```bash
python tools/gamekit.py scripts game.nds scripts/   # every script as readable Lua
# write your version of one, e.g. my_c1q1.lua (plain Lua source)
python tools/gamekit.py put game.nds modded.nds C1_Q1.luab=my_c1q1.lua
```

The engine compiles Lua source itself, so no `luac` is needed. Replace whole
files, and keep each quest's `EVT_` list in the same order.

Text patches are written **inside each file's existing slot**. Script
replacements can grow, so a file that no longer fits is moved to the end of the
ROM and its table entry updated. Both kinds have been booted and checked.

## Code map

| File | What it does |
|---|---|
| `js/nds.js` | Reads the DS ROM container: header, file table (FAT), file names (FNT); patches a file in place |
| `js/langdb.js` | Parses and rebuilds the game's string tables |
| `js/app.js` | The editor page |
| `js/play.js` | The player page: emulator setup, intro skip, fullscreen |
| `tools/gamekit.py` | CLI: decompile scripts, dump dialogs, list the engine API, put files back |
| `tools/ndsrom.py`, `luab.py`, `decompile.py`, `sxdt.py`, `blz.py` | ROM files, Lua bytecode, decompiler, data tables, ARM9 unpacking |
| `js/keys.js` | Keyboard → DS buttons (WASD, E, Q…). Change bindings in `BINDINGS` |
| `js/stylus.js` | Mouse → DS touchscreen |
| `js/romstore.js` | Keeps the ROM and the latest patched build in IndexedDB |
| `tools/langdb.py` | Same text pipeline as a dependency-free CLI: `list`, `dump` to CSV, `patch` from CSV |
| `docs/FORMATS.md` | Reverse-engineering notes for every format in the ROM |

## Player switches

- `/play?intro` — show the full boot sequence and the language choice.
- `/play?patched` — play the last build sent from the editor.
- `/play?core=melonds` — try another emulator core (melonDS needs your own BIOS files).

## Ground rules

No game data goes in this repository: no ROM, no extracted art, audio or
scripts. `.gitignore` blocks the common formats. Patches are distributed as
edit lists that apply to a ROM each player supplies themselves.
