# El Internado: Laguna Negra — DS Mod Toolkit

Reverse-engineering notes and tooling for the Nintendo DS game *El Internado: Laguna Negra*
(Virgin Play, 2009 — released in English as *The Boarding School: Black Lagoon*).
Internal cartridge title `BOARDING SCH`, game code `BOAP`.

**Live toolkit → [internado.tyleremdur.com](https://internado.tyleremdur.com)**

Drop in your own ROM, edit any line of dialogue in any of the seven languages, and download
a patched cartridge image. It runs entirely in the browser: no upload, no server, no analytics.

There is also an in-browser player at [`/play`](https://internado.tyleremdur.com/play), so you
can run a patched build without leaving the page. Want to change the game? Start with [MODDING.md](MODDING.md).

Controls: **WASD** to move, **E** to interact, **Q** to go back,
**Enter** for the menu. Press **?** in the player for the full list.

> This repository contains **no game data**. No ROM, no extracted assets, no copyrighted
> material of any kind — only original tooling and documentation. You must supply your own copy.

## What's in the game

| Count | Kind | Format |
|------:|------|--------|
| 175 | Text tables | `*_Lang_DB.{UK,SP,FR,GE,IT,NL,RE}` — custom, [documented](docs/FORMATS.md) |
| 275 | Quest scripts | Lua 5.1 bytecode, original source paths intact |
| 535 | Tile graphics | NCGR (+ 532 NCLR palettes, 144 NSCR tilemaps) |
| 378 | Sprite sets | NCER + NANR |
| 288 | 3D models | NSBMD (+ 103 NSBTX textures, 26 NSBCA animations) |
| 48 | Dialogue trees | `*_DIALOG.bin` |
| 1 | Audio bank | `sound_data.sdat`, 6.4 MB |

Full notes, including the leftover developer debug menu, are in
**[docs/FORMATS.md](docs/FORMATS.md)**.

## Command-line tool

`tools/langdb.py` does the same job as the website, without a browser.

No dependencies — Python 3.10+ standard library only.

```bash
# List every text table in a ROM, with its free space
python tools/langdb.py list game.nds

# Dump one table to CSV
python tools/langdb.py dump game.nds Lang_DB.UK out.csv

# Edit out.csv, then write a patched ROM
python tools/langdb.py patch game.nds Lang_DB.UK out.csv modded.nds
```

`tools/gamekit.py` covers the game's logic and data: decompile every script, dump
every conversation, list the engine API, and put replacement files back.

```bash
python tools/gamekit.py scripts game.nds scripts/
python tools/gamekit.py put game.nds modded.nds C1_Q1.luab=my_c1q1.lua
```

Text patches are applied **in place**: each file keeps the exact byte range it already occupies,
so the header, file allocation table and every other file are left untouched.

## Status

Working: text extraction and patching, in all seven languages, web and CLI.
Verified by booting patched images on melonDS.

Working: the in-browser player, fully keyboard-driven (WASD / E), from the language
screen through the menus and intro into free movement.

Known issue: the mouse-as-stylus registers its first tap per session and then stops.
The keyboard covers everything tested so far; see docs/FORMATS.md.

Working: reading and rewriting the game's logic. All 275 Lua scripts decompile,
and the engine runs plain Lua source put back in their place, verified in the
emulator. See [docs/ENGINE.md](docs/ENGINE.md) for the full map of the game.

Not yet: graphics, 3D, audio, the `.cob` room layouts, and netplay.
See [docs/FORMATS.md](docs/FORMATS.md) for what is known about each.

## Licence

MIT — see [LICENSE](LICENSE). Not affiliated with Virgin Play, Antena 3 or Nintendo.
