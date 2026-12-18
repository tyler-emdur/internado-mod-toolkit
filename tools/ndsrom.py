"""Read and rewrite files inside a Nintendo DS ROM.

A file that still fits its old slot is written in place; a larger one is moved
to the end of the ROM and its FAT entry updated. The header CRC is refreshed.
"""
import struct

def u32(b, o): return struct.unpack_from('<I', b, o)[0]
def u16(b, o): return struct.unpack_from('<H', b, o)[0]

class Rom:
    def __init__(self, data):
        self.data = bytearray(data)
        self.paths = {}            # full path -> file id
        fnt = u32(self.data, 0x40)
        def walk(dirid, prefix):
            ent = fnt + (dirid & 0xfff) * 8
            p, fid = fnt + u32(self.data, ent), u16(self.data, ent + 4)
            while True:
                t = self.data[p]; p += 1
                if t == 0: return
                n = t & 0x7f; name = self.data[p:p + n].decode('latin-1'); p += n
                if t < 0x80: self.paths[prefix + name] = fid; fid += 1
                else: sub = u16(self.data, p); p += 2; walk(sub, prefix + name + '/')
        walk(0xf000, '')
        self.names = {k.rsplit('/', 1)[-1]: v for k, v in self.paths.items()}

    @classmethod
    def open(cls, path):
        with open(path, 'rb') as f: return cls(f.read())

    def _slot(self, name):
        fid = self.names[name] if name in self.names else self.paths[name]
        ent = u32(self.data, 0x48) + fid * 8
        return ent, u32(self.data, ent), u32(self.data, ent + 4)

    def read(self, name):
        _, s, e = self._slot(name); return bytes(self.data[s:e])

    def list(self):
        return sorted(self.names)

    def replace(self, name, new):
        ent, s, e = self._slot(name)
        if len(new) <= e - s:
            self.data[s:s + len(new)] = new
            self.data[s + len(new):e] = b'\xff' * (e - s - len(new))
            struct.pack_into('<I', self.data, ent + 4, s + len(new))
        else:
            fat, n = u32(self.data, 0x48), u32(self.data, 0x4c) // 8
            used = max(u32(self.data, fat + i * 8 + 4) for i in range(n))
            s = (used + 0x1ff) & ~0x1ff
            if s + len(new) > len(self.data): self.data.extend(b'\xff' * (s + len(new) - len(self.data)))
            self.data[s:s + len(new)] = new
            struct.pack_into('<II', self.data, ent, s, s + len(new))
            struct.pack_into('<I', self.data, 0x80, max(u32(self.data, 0x80), s + len(new)))
        struct.pack_into('<H', self.data, 0x15e, crc16(self.data[:0x15e]))

    def arm9(self):
        """The main program, decompressed (it ships backward-LZ compressed)."""
        from blz import blz_decompress
        off, size = u32(self.data, 0x20), u32(self.data, 0x2c)
        a9 = bytes(self.data[off:off + size])
        i = a9.find(bytes.fromhex('2106c0dedec00621'))
        comp_end = u32(a9, i - 0x1c + 0x14) if i > 0 else 0
        if not comp_end: return a9
        cut = comp_end - u32(self.data, 0x28)
        return blz_decompress(a9[:cut]) + a9[cut:]

    def save(self, path):
        with open(path, 'wb') as f: f.write(self.data)

def crc16(b):
    crc = 0xffff
    for x in b:
        crc ^= x
        for _ in range(8): crc = (crc >> 1) ^ 0xa001 if crc & 1 else crc >> 1
    return crc
