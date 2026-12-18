import struct, sys
def blz_decompress(data):
    """Nintendo 'backward LZ' (used for arm9.bin / overlays)."""
    enc_end_off, extra = struct.unpack_from('<II', data, len(data) - 8)
    hdr_len = enc_end_off >> 24
    enc_len = enc_end_off & 0xffffff
    out_len = len(data) + extra
    buf = bytearray(data) + bytearray(extra)
    src = len(data) - hdr_len
    dst = out_len
    stop = len(data) - enc_len
    while src > stop:
        src -= 1; flags = buf[src]
        for _ in range(8):
            if src <= stop: break
            if flags & 0x80:
                src -= 2
                v = buf[src] | (buf[src + 1] << 8)
                n = (v >> 12) + 3; disp = (v & 0xfff) + 3
                for _ in range(n):
                    dst -= 1; buf[dst] = buf[dst + disp]
            else:
                src -= 1; dst -= 1; buf[dst] = buf[src]
            flags = (flags << 1) & 0xff
    return bytes(buf)

