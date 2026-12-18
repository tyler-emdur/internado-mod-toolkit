"""Text tables (*_Lang_DB.<LANG>) and SXDT data files: dialogs, items, places...

Every id in the game is the CRC32 of its name: dialog ids (S01CAROLINA01), text
keys (ITEM_ADDED_MAP1), and so on. Line keys are reused between quests, so a
dialog's text must be looked up in its own quest's table first.
"""
import struct, zlib

SPEAKERS = ['Alfonso', 'Camilo', 'Carolina', 'Fermin', 'Ivan', 'Jacinta', 'Mateo', 'Paula', 'Victoria',
            'Julia', 'Marcos', 'Maria', 'Roque', 'Cayetano', 'CayetanoGhost', 'Hector', 'TorchM', 'TorchF',
            'LightM', 'LightF', 'Light2M', 'Light2F', 'SantaClaus', 'Shadow', 'PhoneC4Q2', 'Justa']
SPECIAL = {-1: '(player)', -2: '(choice)', -4: '(narrator)'}

def key(name): return zlib.crc32(name.encode('latin-1'))

def text_table(b):
    cnt = struct.unpack_from('<I', b, 0)[0]; blob = 4 + cnt * 8; out = {}
    for i in range(cnt):
        h, off = struct.unpack_from('<II', b, 4 + i * 8)
        out[h] = b[blob + off:b.find(b'\0', blob + off)].decode('latin-1')
    return out

def quest_text(rom, quest, lang='UK'):
    T = {}
    for n in (f'Lang_DB.{lang}', f'Generic_Lang_DB.{lang}', f'{quest}_Lang_DB.{lang}'):
        if n in rom.names: T.update(text_table(rom.read(n)))
    return T

def dialog_records(b):
    """52-byte records after a 24-byte 'SXDT' header.
    w2 speaker (index into SPEAKERS, or SPECIAL), w4 portrait side, w5 text key,
    w6/w7 choice answer keys, w9/w10 next-record offsets (0 = end)."""
    assert b[:4] == b'SXDT'
    for i in range((len(b) - 0x18) // 0x34):
        w = struct.unpack_from('<13I', b, 0x18 + i * 0x34)
        if w[12] != 1: return
        yield i, w

def speaker(v):
    v = struct.unpack('<i', struct.pack('<I', v))[0]
    return SPEAKERS[v] if 0 <= v < len(SPEAKERS) else SPECIAL.get(v, f'#{v}')

def dialog_text(rom, quest, lang='UK'):
    T = quest_text(rom, quest, lang); out = []
    for i, w in dialog_records(rom.read(f'{quest}_DIALOG.bin')):
        t = T.get(w[5], f'<{w[5]:08x}>').replace('\n', ' ')
        if w[6] or w[7]:
            out.append(f'[{i:3}] {speaker(w[2])}: {t}  CHOICE: {T.get(w[6], "?")} | {T.get(w[7], "?")}')
        else:
            out.append(f'[{i:3}] {speaker(w[2])}: {t}')
    return out
