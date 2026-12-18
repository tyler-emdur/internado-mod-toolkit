# Experiments log

Each entry is one change made inside the ROM, booted in the browser player
(New Game, first quest), and watched. Rule for every mod: change the game
itself, using only mechanics it already has. Nothing is drawn on top.

How to repeat one: decompile the script (`tools/gamekit.py scripts`), make the
change, put it back (`tools/gamekit.py put`), then load the result on the
player page.

| # | Change | Result | Seamless? |
|---|---|---|---|
| 1 | No change (baseline) | Marcos on the drive, Paula following. Walking up the path starts Carolina's welcome. | — |
| 2 | `C1_Q1_ELETR.OnInit`: spawn `SantaClaus` where `Carolina` stands | **Works, but looks wrong.** Santa is drawn as a black silhouette inside his own lit circle, which is the night-chase lighting. The welcome still shows Carolina's portrait and name. | No |
| 3 | Same spot, spawn `Hector` instead | **Works.** Hector stands at Carolina's spot, looking like any NPC. The conversation is still Carolina's. | Yes, as staging |
| 4 | `C1_Q1.OnInit`: spawn `("IBYRA", "A1")`, a dorm no quest uses | **Works.** The game starts in a fully furnished bedroom with Paula following. The door leads to the first-floor corridor. | Yes |
| 5 | `C1_Q1.OnInit`: play Paula, at night (earlier session) | **Works.** The name tag reads Paula and the drive is dark. | Yes |
| 6 | `C1_Q1.luab` replaced by plain Lua source: play Julia (earlier session) | **Works.** The engine compiles source itself. | Yes |
| 7 | `ELETR.PreInit`: skip the `DebugRoom` item check, spawn in `IDBUG` (earlier session) | **Works.** The developer room loads and you can walk in it. Its switches need the touch screen. | — (dev tool) |

## What these tell us

- **A spawned character is only a model.** Who talks in a conversation comes
  from the dialog file's speaker field, not from who is standing there. To
  have Hector actually *say* Carolina's welcome, the dialog record's speaker
  index has to change too: it's word 2 of the record, where Hector is 15.
- **Some characters carry their own lighting.** `SantaClaus` (and probably
  `Shadow`, `Torch*` and `Light*`) are built for night chases. They look
  broken in daylight, so use them only at night.
- **Unused rooms are fully alive.** Their layouts, doors and models all work.
  They're only cut off by `SetInteractionEnable(portal, false)` calls in the
  quest scripts. They're the natural place to put new content without
  touching the story's own rooms.
- **Testing loop.** The fastest way to try one change is to swap a constant in
  the bytecode (a name like `"Carolina"`) instead of rewriting the script. A
  full source rewrite is for larger changes.

## Next to test

- Change a dialog record's speaker, so the person standing there is the one
  talking.
- `AddHideModeEnnemy` / `StartRunAwayMode` in a daytime quest. Can a chase or
  stealth section run in a room that never had one?
- `SetChapterQuest` called from an object's `OnInteract`, as a door into a
  later quest.
- Hold `NoLock(true)` from the first quest, and walk every unused room.
