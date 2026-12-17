# El Internado: Laguna Negra — DS Mod Toolkit

Reverse-engineering notes and tooling for the Nintendo DS game *El Internado: Laguna Negra*
(Virgin Play, 2009 — released in English as *The Boarding School: Black Lagoon*).
Internal cartridge title `BOARDING SCH`, game code `BOAP`.

**Live toolkit → [internado.tyleremdur.com](https://internado.tyleremdur.com)**

Drop in your own ROM, edit any line of dialogue in any of the seven languages, and download
a patched cartridge image. It runs entirely in the browser: no upload, no server, no analytics.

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

Patches are applied **in place**: each file keeps the exact byte range it already occupies,
so the header, file allocation table and every other file are left untouched.

## Status

Working: text extraction and patching, in all seven languages, web and CLI.

Not yet: graphics, 3D, audio, the compiled Lua, and the `.cob` scene files.
See [docs/FORMATS.md](docs/FORMATS.md) for what is known about each.

## Licence

MIT — see [LICENSE](LICENSE). Not affiliated with Virgin Play, Antena 3 or Nintendo.
