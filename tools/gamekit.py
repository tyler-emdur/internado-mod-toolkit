"""Read and rewrite the game: scripts, dialogs, files.

    python tools/gamekit.py files    game.nds [substring]
    python tools/gamekit.py extract  game.nds C1_Q1.luab out.luab
    python tools/gamekit.py scripts  game.nds outdir/            # every script, decompiled to .lua
    python tools/gamekit.py dialogs  game.nds outdir/ [UK]       # every conversation, as text
    python tools/gamekit.py api      game.nds                    # the engine's script functions
    python tools/gamekit.py id       S01CAROLINA01               # the CRC32 key of a name
    python tools/gamekit.py put      game.nds out.nds C1_Q1.luab=my_c1q1.lua [more NAME=FILE ...]

`put` takes plain Lua source for a script: the engine compiles source at load
time, so no Lua compiler is needed. Standard library only; Python 3.10+.
Nothing here contains game data: it all reads from the ROM you supply.
"""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import luab, decompile, sxdt
from ndsrom import Rom

def main(argv):
    if len(argv) < 2: print(__doc__); return 1
    cmd, args = argv[1], argv[2:]
    if cmd == 'id':
        for n in args: print(f'{n}  0x{sxdt.key(n):08X}')
        return 0
    rom = Rom.open(args[0])
    if cmd == 'files':
        for n in rom.list():
            if len(args) < 2 or args[1].lower() in n.lower(): print(f'{len(rom.read(n)):9d}  {n}')
    elif cmd == 'extract':
        open(args[2], 'wb').write(rom.read(args[1]))
    elif cmd == 'scripts':
        os.makedirs(args[1], exist_ok=True)
        for n in rom.list():
            if n.endswith('.luab'):
                b = rom.read(n)
                text = '\n'.join(decompile.decompile(luab.load(b), n)) if b[:4] == b'\x1bLua' else b.decode('latin-1')
                open(os.path.join(args[1], n[:-5] + '.lua'), 'w').write(text + '\n')
    elif cmd == 'dialogs':
        os.makedirs(args[1], exist_ok=True)
        lang = args[2] if len(args) > 2 else 'UK'
        for n in rom.list():
            if n.endswith('_DIALOG.bin'):
                q = n[:-len('_DIALOG.bin')]
                open(os.path.join(args[1], q + '.txt'), 'w').write('\n'.join(sxdt.dialog_text(rom, q, lang)) + '\n')
    elif cmd == 'api':
        a9 = rom.arm9(); seen = []
        for m in re.finditer(rb"error in function '([A-Za-z_0-9]+)'", a9):
            if m.group(1) not in seen: seen.append(m.group(1))
        print('\n'.join(s.decode() for s in seen))
    elif cmd == 'put':
        out, pairs = args[1], args[2:]
        for p in pairs:
            name, path = p.split('=', 1)
            data = open(path, 'rb').read()
            rom.replace(name, data)
            print(f'{name}: {len(data)} bytes from {path}')
        rom.save(out)
    else:
        print(__doc__); return 1
    return 0

if __name__ == '__main__':
    sys.exit(main(sys.argv))
