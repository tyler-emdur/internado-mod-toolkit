# How the game works

A map of *El Internado: Laguna Negra* (DS, 2009): engine, scripts, world, data
files, and how to change each. Everything here was read out of the retail ROM
with the tools in `tools/`, and every claim is marked:

- **verified**: changed in a ROM, booted, and watched it happen
- **read**: seen in the code or data, but not yet tested in the emulator

No game data is reproduced here beyond identifiers and a few short labels.
Run `tools/gamekit.py` on your own ROM to see the rest.

---

## 1. The architecture in one page

```
arm9.bin (engine, "ELI")          FileSystemRootFolder/ (data)
  Lua 5.1 VM + compiler   <---    C1_Q1.luab ... C4_Q5.luab   quest scripts
  tolua++ bindings: ELI.*  <---   ELETR.luab, C1_Q1_ELETR.luab room scripts
  room renderer (3D + 2D)  <---   ELETR_D.cob, C1_Q1_ELETR_D.cob room layouts
  dialog / menu / phone UI <---   C1_Q1_DIALOG.bin, *_Lang_DB.UK, ITEM.bin ...
```

- The engine is the ARM9 program. It ships compressed with Nintendo's backward
  LZ; `Rom.arm9()` unpacks it. It exposes **91 functions** to Lua through
  tolua++ (§4).
- **All game logic is Lua 5.1.** There are 275 compiled scripts (`.luab`):
  - 20 quest scripts
  - 195 quest×room scripts
  - 55 generic room scripts
  - 5 leftovers: `utils` (the random "I can't do that" reply for using an
    item on the wrong thing), the developers' `dump`/`test` table dumpers,
    and empty scripts for two rooms that were cut entirely (`EBRDC`, `EPTHC`).
- **The engine also accepts Lua *source*.** A plain-text `.lua` file stored
  under a `.luab` name loads and runs (**verified**: `C1_Q1.luab` replaced by
  source made a new game start as Julia). The compiler is in the engine: dialog
  choices run Lua source strings at runtime (§8.2). You never need `luac`.
- **Every identifier is the CRC32 of its name.** This covers dialog ids
  (`S01CAROLINA01`), text keys (`ITEM_ADDED_MAP1`) and table keys
  (**verified** against all text tables). `gamekit.py id NAME` prints one.

## 2. How a playthrough runs

The story is **4 chapters × 5 quests**. The engine holds the current
`(chapter, quest)`, the set of reached events, the inventory, and the current
room.

1. **Quest start.** `ELI.SetChapterQuest(c, q)`, `QuestUp()` or `ChapterUp()`
   loads `C{c}_Q{q}.luab`. That script builds the global table `C{c}_Q{q}`:
   - Its event ids `EVT_*` are small integers `0, 1, 2, …` in declaration
     order. `EVT_INIT` is always 0.
   - Its `OnInit` picks the controlled character, the follower, the spawn
     point and day or night. It usually reaches `EVT_INIT`.
2. **Entering a room.** Loads the room's generic script (`ELETR.luab`, hook
   `PreInit`, mostly door wiring). Then it loads the quest's script for that
   room (`C1_Q1_ELETR.luab`, hook `OnInit`). `OnInit` spawns NPCs and shows or
   hides objects according to the quest's events. The room geometry and
   hotspots come from `ELETR_D.cob` (day) or `_N.cob` (night). The quest
   overlay `C1_Q1_ELETR_D.cob` adds quest-only triggers and spawn points.
3. **Playing.** Touching or walking into a hotspot calls
   `ROOM.<hotspot>.OnInteract()`. Arriving in a zone calls `OnEnter`. Using an
   inventory item calls `OnItemUsed`. Handlers test events
   (`IsEventReached`), set them (`ReachEvent`), start dialogs, give items and
   move people.
4. **Progress.** When a quest's goal is met, a handler calls `ELI.QuestUp()`,
   or `ChapterUp()` at chapter ends. `C4_Q5` has neither: it ends the game
   with `CutScene14`.

Events are how the scripts track progress. "Has the player done X" is always
`IsEventReached(Cn_Qn.EVT_X)`.

### Engine-called hooks (read; the timing of the last four is inferred from their names)

| Hook | Called when |
|---|---|
| `Cn_Qn.OnInit` / `OnTerm` | quest starts / ends |
| `ROOM.PreInit` | room loads (generic room script) |
| `ROOM.OnInit` | room loads (quest×room script, after PreInit) |
| `ROOM.PostRestore` | after loading a save |
| `ROOM.<obj>.OnInteract` | player taps or walks into hotspot `<obj>` |
| `ROOM.<zone>.OnEnter` | player enters a zone |
| `ROOM.<obj>.OnItemUsed` | an inventory item is used on `<obj>` |
| `OnFearBarFull` | caught during a chase (run-away mode) |
| `OnTimeOut` | a quest timer ran out |
| `OnMenuClosed` | a menu or minigame screen closed |

## 3. Quests

| Quest | You play | Follower | Starts in | Time | Minigames | Cutscenes | Special modes |
|---|---|---|---|---|---|---|---|
| C1_Q1 | Marcos | Paula | ELETR | day | BreakPicture, BreakTheGlass | — | — |
| C1_Q2 | Carolina | — | IBYRH | night | — | — | — |
| C1_Q3 | Ivan | — | ICRFA | night | WoodColumn | 02b, 03 | — |
| C1_Q4 | Marcos | — | IBYRH | day | SortTheMarble | 04, 05 | hide, chase |
| C1_Q5 | Victoria | — | IGART | night | BrokenPicture | 06, SumUpC2 | chase |
| C2_Q1 | Carolina | Marcos | IBYRH | day | ScratchTheMessage | — | SMS |
| C2_Q2 | Marcos | Carolina | IBYRH | day | OpenChest | 07 | hide |
| C2_Q3 | Victoria | — | IBYRH | day | IPTracking | — | hide, timer, SMS |
| C2_Q4 | Carolina | — | IGLRH | night | MirrorMessage | 08 | chase |
| C2_Q5 | Julia | — | ICRGA | day | — | 09, 09b, SumUpC3 | chase, power cut |
| C3_Q1 | Marcos | — | ELETR | day | ZodiacSymbols | — | chase |
| C3_Q2 | Marcos | Carolina | ILBRY | day | — | — | hide, timer, computer |
| C3_Q3 | Marcos | — | ICRGA | day | — | 10 | chase, computer |
| C3_Q4 | Ivan | — | IBYRH | day | LetterAndLighter | 11 | computer |
| C3_Q5 | Julia | — | IGLRH | day | PictureTheGhost, SpiritBoard | 12 | — |
| C4_Q1 | Marcos | — | IBYRH | day | — | 13 | chase, computer |
| C4_Q2 | Victoria | — | IGLRH | day | NumberInAWord | — | SMS |
| C4_Q3 | Marcos | — | IBYRH | day | PhoneNumber | — | hide, computer |
| C4_Q4 | Julia | — | IBYRH | day | GiveTheAntidote | — | hide |
| C4_Q5 | Ivan | Marcos | ILBRY | day | — | 14 (ending) | timer |

There are 17 minigame names. The story launches 16 of them. The 17th,
`Hacking`, appears only in the debug room's menu.

## 4. The engine API (`ELI.*`)

All 91 bound functions, grouped. Signatures come from how the scripts call
them. `gamekit.py api` lists the names from your ROM.

**Events and progress**: `ReachEvent(evt)`, `ResetEvent(evt)`,
`IsEventReached(evt) -> bool`, `SetChapterQuest(chapter, quest)` (jump
anywhere; the debug room uses it), `QuestUp()`, `ChapterUp()`, `GetChapter()`,
`GetQuest()`.

**Who and where**:
- `SetControlledCharacter(char)` (**verified**: Paula and Julia work)
- `SetFollowedCharacter(char | Nobody)` (**verified**)
- `SetPlayerSpawn(room, point)` (**verified**). Takes effect on the next room
  load.
- `TeleportPlayerTo(point)` within the current room.
- `SpawnCharacter(char, point)` (**verified**), `UnSpawnCharacter(char)`.
- `GotoPosition(char, point)`, `GotoPositionPlayable(char, point[, bool])`.
- `FollowPath(char, path, Once|Loop|Patrol[, bool])`,
  `FollowPathPlayable(char, path, mode[, bool])`.
- `StopAutomaticMove(char)`, `WaitEndOfMove(char)`, `StepBack()`.
- `AttachTo(trigger, char)` (a trigger moves with an NPC), `Detach(trigger)`.

**World objects**:
- `SetVisible(obj, bool)` (`obj` may also be a character).
- `SetInteractionEnable(obj, bool)`: turns a hotspot, door or trigger on or off.
- `TraverseCurrentPortal()`: actually walk through the door being touched.
- `PlayAnim(obj, anim[, loop])`, `WaitAnimEnd(obj)`, `PauseAnim`,
  `UnpauseAnim`, `SetAnimFrame`, `PlayAllAnims`.
- `NoLock(bool)`: debug switch that ignores locks.
- `ElectricFailure(bool)`: the power-cut lighting.

**Interaction and talk**:
- `StartDialog(id)`.
- `StartInteraction(camera)` / `StopInteraction([n])`: close-up views of an
  object, such as `IC_Door`.
- `AddHelper(id)`, `RemoveHelper(id)`, `ClearAllHelpers()`: the hint list.
- `ShowMessage(textkey)`.
- `ScenaricFade(ms, textkey)`: a black fade with a caption such as "the day
  after".

**Items**:
- `AddItem(item)`, `AddItemWithMessage(item, n, textkey)`.
- `RemoveItem(item)`, `HasItem(item) -> bool`.
- `HideItem(item)`, `UnhideItem(item)`, `UnhideItemWithMessage(item, textkey)`.
- `ClearItem`, `HideAllItems`.

**Set pieces**:
- `LaunchMiniGame(name)` then `MiniGameSucceeded() -> bool`.
- `LaunchCutScene(name)`.
- `LaunchComputer(id)`: the in-game PC, laid out by `COMPUTER.bin`.
- `ReceiveSms(sms)`, `ShowSms(sms)`, `HasReadSms(sms)`, `ShowPhone()`.
- `StartTimer(ms)`, `StopTimer()`, `IsTimerStarted()`, `GetTimer()`.
- Chase: `StartRunAwayMode(path)`, `StopRunAwayMode()`, `ResetRunAwayMode()`,
  `IsRunAwayMode()`. Being caught calls `OnFearBarFull`.
- Stealth: `StartHideMode()`, `StopHideMode()`, `ResetHideMode()`,
  `IsHideMode()`, `AddHideModeEnnemy(char, speed, range)`.
- `PlayCaveAlarmSound`, `StopCaveAlarmSound`, `PlayFireAlarmSound`,
  `StopFireAlarmSound`.

**Never called by any script (read)**: `SaveGame`, `PlayMusic`, `GetTimer`,
`PauseAnim`, `UnpauseAnim`, `SetAnimFrame`, `PlayAllAnims`, `ClearItem`,
`HideAllItems`, `UnhideItem`, `SetActionFlag`. The in-game computer's
functions are reached through the `PC` table from computer dialog strings:
`PowerOff`, `EnterDirectory`, `ExitDirectory`, `LaunchDialog`,
`LaunchChatApp`, `Chat`, `LaunchMailApp`, `OpenTextFile` and
`OpenImageFile`. Their argument shapes are still unknown.

## 5. Globals

**Characters (26)**: Alfonso, Camilo, Carolina, Fermin, Ivan, Jacinta, Mateo,
Paula, Victoria, Julia, Marcos, Maria, Roque, Cayetano, CayetanoGhost, Hector,
TorchM, TorchF, LightM, LightF, Light2M, Light2F, SantaClaus, Shadow,
PhoneC4Q2, Justa.
- `Nobody` is the "no follower" value. `Narrator` and `Invalid` also exist.
- The story makes 5 of them playable: Marcos, Carolina, Ivan, Victoria and
  Julia. Paula works as a player too (**verified**).
- Going by their names, `Torch*` and `Light*` are male/female player variants
  carrying a torch or lamp, and `Shadow` is a chase pursuer. `SantaClaus` is a
  costumed figure who patrols in C2_Q5.
- The dialog files number speakers in this list's order, starting at
  Alfonso = 0.

**Items (54)**: Map1, Notepad, LeftPaper, MontoyaPhoneNumber, AlfonsoRing,
AlfonsoRoomKey, Sketchbook, SketchbookPages, PantryKey, Rope, Super8FilmRed,
Super8FilmBlue, Super8FilmGreen, CayetanoPhone, YearBook1972, MissingPages,
OrphansPictures, ClassroomsKeys, TeacherBedroomKeys, HeadMasterOfficeKey,
HeadMasterRoomKey, BigSteelKey, SantaClausButton, OrphansNames,
ChristinaDiary, TeacherRoomKey, ChatPassword, IreneLetter, PsyPhoneNumber,
MemoryCard, LawyerPDA, MateoLighter, PaperSheet, OrphansLetter,
OrphansLetter1, IvanLighter, SwitchA–E, Door6, Door7, Door10, CaveDoorKey,
SpiritBoard, ChristinaLetter, SamuelDraws, Antidote, Gun, BagProofs, SIMCard,
**DebugRoom**. The `Switch*` and `Door*` items are unlock flags; the debug
room hands them all out.

**SMS**: SMS5, ANSWERBOX, CAROLMOTHER, PSYWARNING, IRENE.
**Path modes**: `Once`, `Loop`, `Patrol`.

## 6. The world: 56 rooms

Room codes: `E` = grounds, `C` = caves, `I` = school interior. A trailing `G`
or `F` means ground or first floor (`ICRGA`, `ICRFA`). An `H` suffix marks the
main characters' rooms (`IBYRH` is the hero's dorm). Each room has day and
night versions of its layout (`_D.cob` / `_N.cob`), 3D model
(`Z_<room>_D.nsbmd`/`.nsbtx`), top-screen picture (`BG_<room>_D`) and
bottom-screen layers (`LB_`, `LS_`).

The doors were read from each room's portals (`PZ_<dest>_<point>`). Names come
from `PLACES.bin`.

| Code | Name | Area | Doors to | Quests that script it |
|---|---|---|---|---|
| `CCHLR` | Children's Cave | Caves | CCRDA | C3_Q1 |
| `CCPSR` | Room with bodies | Caves | CCRDB | C1_Q5, C2_Q1 |
| `CCRDA` | Corridor | Caves | CCHLR, CCRDB, ILBRY | C1_Q5, C2_Q1, C2_Q5, C3_Q1, C4_Q1, C4_Q4 |
| `CCRDB` | Corridor | Caves | CCPSR, CCRDA, CCRDC, CIRNR, CVWGR, CWLLA | C1_Q4, C1_Q5, C2_Q1, C2_Q5, C3_Q1, C4_Q1 |
| `CCRDC` | Corridor | Caves | CCRDB, CLABR, ECAVG | C2_Q1, C2_Q5, C4_Q1, C4_Q4 |
| `CIRNR` | Irene's Room | Caves | CCRDB | C4_Q1 |
| `CLABR` | Laboratory | Caves | CCRDC | C4_Q1, C4_Q4 |
| `CVWGR` | Viewing Room | Caves | CCRDB | C1_Q4, C3_Q1 |
| `CWLLA` | Access well | Caves | CCRDB, EWELL | C1_Q4, C1_Q5 |
| `ECAVG` | Gate to the caves | Grounds | CCRDC, EPTHA | C1_Q2, C2_Q5, C3_Q1 |
| `ECHPL` | Chapel | Grounds | EPTHA | C2_Q4 |
| `EEGVT` | Engraving Tree | Grounds | EWELL | C1_Q2, C2_Q1, C3_Q5 |
| `ELETR` | School Entrance | Grounds | EPTHA, ESTBL, IDBUG, IMHLG | C1_Q1, C1_Q2, C1_Q3, C1_Q4, C2_Q1, C2_Q4, C3_Q1, C3_Q4, C3_Q5, C4_Q2, C4_Q5 |
| `EPTHA` | Path | Grounds | ECAVG, ECHPL, ELETR, EWELL | C2_Q4 |
| `EPTHB` | Path | Grounds | ESTBL, EWELL | C1_Q2, C1_Q3 |
| `ESTBL` | Stables | Grounds | ELETR, EPTHB | C1_Q3, C1_Q4, C2_Q1 |
| `EWELL` | Well | Grounds | CWLLA, EEGVT, EPTHA, EPTHB | C1_Q2, C1_Q4 |
| `IALFR` | Alfonso's Room | School | ICRFA, IGART | C1_Q1, C1_Q2, C1_Q3, C1_Q5 |
| `IBTHB` | Boys' Bathroom | School | ICRGA | — never used |
| `IBTHG` | Girls' Bathroom | School | ICRFA | C2_Q4, C3_Q4 |
| `IBYRA` | Boys' Room | School | ICRFA | — never used |
| `IBYRB` | Boys' Room | School | ICRFA | — never used |
| `IBYRH` | Boys' Room | School | ICRFA | C1_Q1, C1_Q2, C1_Q4, C1_Q5, C2_Q1, C2_Q2, C2_Q3, C2_Q4, C2_Q5, C3_Q1, C3_Q2, C3_Q3, C3_Q4, C3_Q5, C4_Q1, C4_Q2, C4_Q3, C4_Q4, C4_Q5 |
| `ICHRA` | Children's Room | School | ICRFA | — never used |
| `ICHRH` | Children's Room | School | ICRFA | C1_Q1, C1_Q2, C4_Q1, C4_Q5 |
| `ICLSA` | Classroom | School | ICRGA, IMHLG | C3_Q3 |
| `ICLSB` | Classroom | School | ICRGA | — never used |
| `ICLSC` | Classroom | School | ICRGA | — never used |
| `ICRFA` | Corridors | School | IALFR, IBTHG, IBYRA, IBYRB, IBYRH, ICHRA, ICHRH, IGLRA, IGLRB, IGLRH, IMHLF, IMTO0, IMTO1, ISTRF, ITBRA, ITBRB, ITBRC | C1_Q1, C1_Q2, C1_Q3, C1_Q4, C1_Q5, C2_Q1, C2_Q2, C2_Q3, C2_Q4, C2_Q5, C3_Q1, C3_Q2, C3_Q3, C3_Q4, C3_Q5, C4_Q2, C4_Q3, C4_Q4, C4_Q5 |
| `ICRFB` | Corridors | School | IFRMR, IMHLF, ISVCR | C1_Q1, C2_Q1 |
| `ICRFC` | Corridors | School | IHDMR, IMADR, IMHLF | C1_Q1, C2_Q1, C2_Q3, C4_Q4, C4_Q5 |
| `ICRGA` | Corridors | School | IBTHB, ICLSA, ICLSB, ICLSC, IDNGR, IKTCH, IMHLG, ISTRG | C1_Q4, C2_Q2, C2_Q5, C3_Q2, C3_Q3, C3_Q4, C4_Q3 |
| `ICRGB` | Corridors | School | IHDMO, IMHLG, ITCHR | C3_Q2, C3_Q3 |
| `IDBUG` | (developer debug room) | School | IMHLG | — never used |
| `IDNGR` | Dining Room | School | ICRGA | C2_Q4, C4_Q1 |
| `IFRMR` | Fermin's Room | School | ICRFB | — never used |
| `IGART` | Attic | School | IALFR, IMTO0, IMTO1 | C1_Q3, C1_Q5, C2_Q2, C2_Q3, C3_Q4, C3_Q5, C4_Q2 |
| `IGLRA` | Girls' Room | School | ICRFA | — never used |
| `IGLRB` | Girls' Room | School | ICRFA | — never used |
| `IGLRH` | Girls' Room | School | ICRFA | C2_Q2, C2_Q3, C2_Q4, C2_Q5, C3_Q1, C3_Q2, C3_Q3, C3_Q5, C4_Q2, C4_Q4 |
| `IHDMO` | Headmaster's Office | School | ICRGB, IMHLG | C1_Q1, C2_Q2, C3_Q2, C4_Q5 |
| `IHDMR` | Headmaster's Room | School | ICRFC | C2_Q3, C4_Q4, C4_Q5 |
| `IKTCH` | Kitchen | School | ICRGA | C1_Q4, C2_Q2, C2_Q4, C2_Q5, C3_Q4, C4_Q2, C4_Q3, C4_Q4, C4_Q5 |
| `ILBRY` | Library | School | CCRDA, IMHLF, IMHLG | C1_Q1, C1_Q5, C2_Q1, C2_Q2, C2_Q5, C3_Q1, C3_Q2, C3_Q5, C4_Q1, C4_Q3, C4_Q4, C4_Q5 |
| `IMADR` | Maid's Room | School | ICRFC | C2_Q2 |
| `IMHLF` | Main Hall | School | ICRFA, ICRFB, ICRFC, ILBRY | C3_Q1 |
| `IMHLG` | Main Hall | School | ELETR, ICLSA, ICRGA, ICRGB, IHDMO, ILBRY | C1_Q1, C2_Q2, C2_Q3, C2_Q5, C3_Q1, C3_Q2, C3_Q3, C4_Q1, C4_Q2, C4_Q3, C4_Q4, C4_Q5 |
| `IMTO0` | Alfonso's Room | School | ICRFA, IGART | C2_Q3, C2_Q5 |
| `IMTO1` | Alfonso's Room | School | ICRFA, IGART | C2_Q2, C2_Q3, C3_Q4, C4_Q2 |
| `ISTRF` | Stairs | School | ICRFA | C1_Q4, C2_Q5, C3_Q4 |
| `ISTRG` | Stairs | School | ICRGA | C2_Q5, C3_Q2, C3_Q4, C4_Q3 |
| `ISVCR` | Service Room | School | ICRFB | — never used |
| `ITBRA` | Teachers' Bedroom | School | ICRFA | — never used |
| `ITBRB` | Teachers' Bedroom | School | ICRFA | C2_Q1, C4_Q3 |
| `ITBRC` | Teachers' Bedroom | School | ICRFA | — never used |
| `ITCHR` | Staff Room | School | ICRGB | C3_Q3 |

Two more rooms, `EBRDC` and `EPTHC`, have empty scripts and no layout or
model: they were cut. **Thirteen rooms are built but no quest ever scripts them**: extra dorm rooms,
two classrooms, Fermin's room, the service room and others. Their doors are
switched off per quest (`SetInteractionEnable("PZ_IBYRA_A1", false)`).
Switching them back on (or `NoLock(true)`) opens real, furnished rooms. **Verified** for `IBYRA`: you can spawn there, and its door works. See [EXPERIMENTS.md](EXPERIMENTS.md).

### Names inside a room (`.cob`)

| Prefix | Meaning |
|---|---|
| `PZ_<ROOM>_<pt>` | portal (door) to `<ROOM>`, arriving at point `<pt>` |
| `A1`, `A2`, … | arrival points (what `SetPlayerSpawn(room, "A1")` targets) |
| `Start_<char>` | quest start positions |
| `TR_*` | triggers: walk-into or talk-to spots, usually anchored to an NPC |
| `IO_*` | interactive objects (tap to examine or use) |
| `IZ_*` | interaction zones |
| `ND_*` | navigation nodes for scripted movement |
| `Path_*`, `PATH_*` | NPC paths |
| `AO_*` | animated objects |
| `IC_*` | close-up cameras used by `StartInteraction` |
| `COL_*` | collision mesh |
| `Z_*` | the room's 3D model |

The binary layout of `.cob` (positions, sizes) is **not decoded yet**. Until
it is, new hotspots can't be placed; only existing ones can be reused.

## 7. The debug room (`IDBUG`)

The retail game still contains a complete developer room. It has a 3D model,
day and night layouts, a script and dialog, and its door sits in the very
first area (`ELETR`, portal `PZ_IDBUG_A1`). `ELETR.PreInit` only enables that
door if the player holds the item `DebugRoom`, which nothing in the game ever
gives.

Inside, `OnInit` spawns helpers on three triggers:
- **Carolina** offers "Unlock all": `NoLock(true)` plus every `Switch`/`Door`
  item. Its prompt is "Do you want a mulitpass?".
- **Cayetano** toggles day and night.
- **Paula** plays any of the 16 cutscenes.

There are also 20 wall switches `IO_C1Q1 … IO_C4Q5`, which call
`SetChapterQuest(c, q)`. Another 17 switches, `IO_MG1 … IO_MG17`, each ask
"Do you want to play Minigame …?" and launch it. The debug dialogs list 16
minigames, including the unused `Hacking`.

**Verified**: patching `ELETR`'s check to `true` opens the door, and a spawn of
`("IDBUG", "A1")` loads the room. The switches need the touch screen.

## 8. Data files

### 8.1 Text tables: `*_Lang_DB.<LANG>`

`u32 count`, then `count × {u32 key, u32 offset}`, then Latin-1 strings. There
are 7 languages (UK, SP, FR, GE, IT, NL, RE) × 25 tables: one per quest, plus
`Lang_DB`, `Generic_Lang_DB`, `C0_Q0` (debug) and `Computer`. **Line keys
repeat across quests**, so look a line up in its own quest's table first.

### 8.2 `SXDT` data files

Every `.bin` data file shares one container: the magic `SXDT`, a 24-byte
header, then 52-byte records of 13 `u32`s, then a string table.
- `C{c}_Q{q}_DIALOG.bin`: all conversations of a quest.
- `DIALOG.bin`, `Generic_DIALOG.bin`, `C0_Q0_DIALOG.bin` (debug),
  `Computer_DIALOG.bin`.
- `CHARACTER.bin`: display name and 3D model variants `CHR_EX_<NAME>_A/B/C`.
- `ITEM.bin`: name, description and inventory sprite.
- `PLACES.bin`: room names. `SMS.bin`: messages. `COMPUTER.bin`: each quest's
  in-game desktop (`C3_Q2`, …).
- `CutSceneNN.bin`, `SumUpC2/C3.bin`: cutscenes as sequences of still images
  (`BG_cut-sceneNN_*`) with text.

Dialog record fields (**read**, consistent across all 23 files):

| word | meaning |
|---|---|
| 2 | speaker: index into §5's list (0 = Alfonso … 10 = Marcos); negative values (−1, −2, −4) are special speakers, still unidentified |
| 4 | portrait side, 1 or 2 (probably left/right) |
| 5 | text key; on the first record of a conversation, the dialog id (CRC32 of `S01CAROLINA01`) |
| 6, 7 | choice: the two answer text keys |
| 9, 10 | next record offset; choice records fill both, probably one per answer; 0 = end |

A choice answer can carry **a Lua source string that the engine runs**. Some
examples:
- `ELI.LaunchMiniGame("Hacking")`
- `IDBUG.OnUnlock()`
- `PC.Chat("COMP_CHAT_LINE03")`
- `ELI.ReachEvent(C3_Q3.EVT_ENDCHAT)`

The string table also explains the PC functions in §4.

### 8.3 Everything else

| Files | What | Status |
|---|---|---|
| `.NCGR/.NCLR/.NSCR/.NCER/.NANR` | 2D tiles, palettes, screens, sprites | standard Nitro formats, readable with Tinke/NitroPaint |
| `.nsbmd/.nsbtx/.nsbca/.nsbtp` | 3D models, textures, animations | standard Nitro formats |
| `sound_data.sdat` | all music and sound effects | standard SDAT |
| `.NFTR` | fonts | standard |
| `.cob` | room layout: collision, hotspots, portals, points | names readable, layout not decoded |

## 9. Recipes

Write the replacement as plain Lua, then:
`python tools/gamekit.py put game.nds out.nds C1_Q1.luab=my.lua`.

```lua
-- Start the story as anyone, anywhere (inside a quest's OnInit)
ELI.SetControlledCharacter(Julia)      -- verified
ELI.SetFollowedCharacter(Nobody)
ELI.SetNight()                         -- verified
ELI.SetPlayerSpawn("IGART", "A1")      -- any room code + point from §6

-- Jump to any quest
ELI.SetChapterQuest(3, 2)

-- Open every lock, give every unlock item
ELI.NoLock(true)

-- Put the debug room's door back
ELI.AddItem(DebugRoom)                 -- then ELETR's door enables itself

-- People where they never are
ELI.SpawnCharacter(Hector, "TR_Carolina01")         -- verified (only the model: the dialog speaker stays)
ELI.FollowPath(Hector, "Path_Alfonso_Enter", Loop)   -- paths are per room
```

Rules learned the hard way:
- **Keep the event list identical** when you rewrite a quest script. Event ids
  are positions in that list, and the other scripts compare against them. Saves
  most likely store them too.
- **Rewrite whole files.** There's no "include": a replaced `.luab` replaces
  every handler in it. Decompile the original (`gamekit.py scripts`), edit,
  and put the result back.
- Point and trigger names are per room and per quest (`.cob` overlays). Only
  use names that exist in that room.
- Night versions of rooms are lit only by the player's light. Changes you
  make there are hard to see.

## 10. Not yet known

- The `.cob` binary layout: needed to add new hotspots, doors or paths.
- The save format, and whether `SaveGame` can be called mid-quest.
- The argument shapes of the unused PC functions.
- The cutscene record layout beyond its image and text references.
- Music: `PlayMusic` exists but is never called. Track ids would come from
  `sound_data.sdat`.
