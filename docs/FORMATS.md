# File formats

Notes from reverse engineering *El Internado: Laguna Negra* (Nintendo DS, 2009).

Cartridge header: internal title `BOARDING SCH`, game code `BOAP`, maker code `VP`
(Virgin Play). 64 MiB image, 3,154 files, all in a single flat directory
`FileSystemRootFolder/`. The engine is by Artefacts Studio.

No checksum or anti-tamper protection was found. Patched images boot unmodified
on melonDS.

---

## `*_Lang_DB.<LANG>` — string tables (solved)

175 files: 25 tables × 7 languages.

```
u32                    entry count
count × {
    u32 hash           key the Lua scripts use to request this line
    u32 offset         byte offset into the blob, relative to its start
}
blob                   null-terminated strings, Latin-1
zero padding           up to a size shared by all seven languages
```

The blob starts immediately after the offset table, at `4 + count * 8`.

Two properties make editing easy:

- **Offsets are explicit**, so a replacement string may be any length — the whole
  table is simply repacked and the offsets recomputed.
- **Every language is padded to a common size**, chosen to fit the longest
  translation. That leaves real headroom: `Lang_DB` is 21,344 bytes with 19,189
  used, so 2,155 bytes are free. Tables average around 10% slack.

The hash is a key, not a checksum — the scripts look lines up by it, so it must be
carried through unchanged. The first entry of every table is the language's own
name (`ENGLISH`, `SPANISH`, …).

Language codes: `UK` English · `SP` Spanish · `FR` French · `GE` German ·
`IT` Italian · `NL` Dutch · `RE` Portuguese.

### Tables

`Lang_DB` is global (menus, item names, notebook). `C<n>_Q<n>_Lang_DB` is chapter *n*,
quest *n* — four chapters of five quests. Plus `Computer_Lang_DB`, `Credits_Lang_DB`,
`Generic_Lang_DB`, and `C0_Q0_Lang_DB`.

### C0_Q0 is a developer debug menu

Chapter 0 quest 0 is not part of the game. Its 40 strings are a test harness:

- A selector for all 17 minigames — *Alfonso's Password*, *Broken Picture*,
  *Open the Chest*, *Wood Column*, *Scrath the Message* (their typo), *Sort the
  Marbles*, *IP Tracking*, *Mirror Message*, *Zodiac Symbols*, *Letter and Lighter*,
  *Picture the Ghost*, *Spirit Board*, *Hacking*, *Number in a Word*,
  *Phone Number*, *Give the Antidote*
- `Do you want a mulitpass?` → `Normal lock` / `Unlock all`
- `Day or Night?` → `Day` / `Night`

Whether the Lua that drives it is still reachable in the retail build is unconfirmed.

---

## `*.luab` — quest scripts (readable, not yet editable)

275 files of **Lua 5.1 bytecode**. Header `1B 4C 75 61 51`, little-endian,
4-byte int / size_t / Instruction, 8-byte `lua_Number`.

The compiler left original source paths in: `@C1_Q1\ELETR.lua`.

Entry points are `OnInit`, `OnInteract`, `OnEnter`. The engine API, by call count
across all 275 scripts:

| Calls | Function | |
|------:|----------|---|
| 567 | `StartDialog` | open a conversation by id |
| 513 | `IsEventReached` | test a quest flag |
| 290 | `SetInteractionEnable` | turn a hotspot on/off |
| 273 | `ReachEvent` | set a quest flag |
| 127 | `SpawnCharacter` | place an NPC |
| 117 | `SetVisible` | |
| 93 | `SetPlayerSpawn` | |
| 76 | `TraverseCurrentPortal` | move between rooms |
| 76 | `StartInteraction` | |
| 66 | `AddHelper` | |
| 64 | `SetFollowedCharacter` | |
| 60 | `FollowPath` | |
| 54 | `WaitEndOfMove` | |
| 54 | `HasItem` | |
| 52 | `SetControlledCharacter` | |
| 48 | `RemoveHelper` | |
| 44 | `ScenaricFade` | |
| 38 | `AddItemWithMessage` | |

To edit: decompile with [unluac](https://sourceforge.net/projects/unluac/) (needs a
JRE), then recompile with a `luac` 5.1 built for the same word sizes — 32-bit
`int`/`size_t`/`Instruction` and 8-byte doubles. Untested so far.

---

## Graphics

Standard Nintendo DS formats. [Tinke](https://github.com/pleonex/tinke) and
[NitroPaint](https://github.com/Garhoogin/NitroPaint) both read them.

| Count | Extension | What |
|------:|-----------|------|
| 535 | `.NCGR` | character/tile graphics |
| 532 | `.NCLR` | palettes |
| 378 | `.NCER` | cell (sprite) definitions |
| 378 | `.NANR` | cell animations |
| 144 | `.NSCR` | background tilemaps |
| 5 | `.NFTR` | fonts |

Backgrounds are named by purpose (`bg_antidote_top`, `bg_BrokenPicture_low`), so
minigame art is easy to locate.

## 3D

| Count | Extension | What |
|------:|-----------|------|
| 288 | `.nsbmd` | models |
| 103 | `.nsbtx` | textures |
| 26 | `.nsbca` | skeletal animation |
| 1 | `.nsbtp` | texture pattern animation |

Room models are prefixed `Z_` (`Z_ILBRY` library, `Z_ITCHR` teachers' room), each
with `_D` day and `_N` night variants — matching the debug menu's Day/Night toggle.

## Audio

`sound_data.sdat`, 6.4 MB — a standard Nitro SDAT bank. Readable with
[VGMTrans](https://github.com/vgmtrans/vgmtrans) or Nitro Studio 2. One `.sadl`
and six `.isd` files sit alongside it.

---

## Unsolved

**`*.cob`** — 256 files, one per room per time-of-day (`C1_Q1_ELETR_D.cob`).
Begins with 4-byte hashes paired with 4-byte values, then string data
(`Start…`). Same hashing scheme as the language tables. Probably scene or object
definitions — hotspots, collision, placements. Not decoded.

**`*_DIALOG.bin`** — 48 files, one per quest. Almost certainly the conversation
trees that `StartDialog` walks, referencing language-table hashes. Not decoded.

---

# Running it in a browser

`/play` embeds [EmulatorJS](https://emulatorjs.org) and feeds it a ROM the visitor
supplies. Notes from getting it working, since several of these cost real time:

**The core.** `EJS_core = 'nds'` picks melonDS, which is the most accurate — but
EmulatorJS's build wants genuine `bios7.bin` / `bios9.bin` / `firmware.bin` dumps
and renders a **white screen** without them. Those cannot be shipped. `desmume`
boots the same ROM from a high-level BIOS, so that is the default here.

**The file extension matters.** EmulatorJS names the file it writes into the
core's virtual filesystem after `EJS_gameName`. Strip the `.nds` and the core
cannot identify the format — another silent white screen. Keep the extension.

**`EJS_startOnLoaded` is not enough.** Browsers will not start audio, and with it
the core's main loop, until a real user gesture. Set automatically, the emulator
reports `started: true`, `paused: false`, logs no errors, and renders nothing.
Setting it to `false` and letting EmulatorJS draw its own Start button fixes it.

**The canvas aspect ratio is load-bearing.** DS stacked output is 256×384 (2:3).
Forcing any other ratio letterboxes the image *and* skews the touch mapping,
because coordinates are computed against the canvas box rather than the visible
picture.

**Absolute vs relative stylus.** `desmume_pointer_type` defaults to `mouse`,
which moves the stylus by *relative* deltas — you have to drag it around like a
trackball. Setting it to `touch` produces no input at all on desktop, because the
core then waits on `RETRO_DEVICE_POINTER` events that a mouse never generates.

The fix is in `js/stylus.js`: tell EmulatorJS the device has a touchscreen (it
checks `navigator.maxTouchPoints` *before* binding handlers), then translate real
mouse events into real `TouchEvent`s at the same coordinates. Taps then land
exactly where you click. Confirmed working — clicking a specific flag on the
language screen selects that flag and no other.

## What actually blocked input (solved)

The game was never ignoring input. Automated test presses lasted about 1 ms, and
the core reads input once per emulated frame (16.7 ms), so they fell between two
reads. EmulatorJS forwarded them correctly every time. `js/keys.js` now owns the
keyboard and holds every press for at least 70 ms, so even a very fast tap lands.

## Known unresolved (superseded below)

The language-select screen **highlights** the flag you tap but will not commit
the choice and move on. Confirmed on the `desmume` core: tapping, holding for
1.5s, double-tapping and pressing A all highlight correctly and none advance.
The core is otherwise healthy — it writes a 634-byte `.dsv` save, so the game is
running and persisting state, not hung.

Untested and worth trying next: the `melonds` core with real BIOS files supplied
by the user, which would also settle whether this is a DeSmuME compatibility
quirk or something about the game's input handling.

### Status after the keyboard rework

The language screen, menus, intro and movement all work from the keyboard (A
confirms the highlighted flag). The remaining stylus issue: one tap per session
registers, later taps do not, with or without the touch spoof, with pointer lock
off, and with the canvas pinned to its frame. Not yet explained. If a puzzle turns
out to need the touchscreen, this is the thing to fix.
