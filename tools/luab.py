"""Lua 5.1 bytecode (32-bit int/size_t, 8-byte doubles): parse, write, disassemble."""
import struct

OPS = ("MOVE LOADK LOADBOOL LOADNIL GETUPVAL GETGLOBAL GETTABLE SETGLOBAL SETUPVAL SETTABLE "
       "NEWTABLE SELF ADD SUB MUL DIV MOD POW UNM NOT LEN CONCAT JMP EQ LT LE TEST TESTSET "
       "CALL TAILCALL RETURN FORLOOP FORPREP TFORLOOP SETLIST CLOSE CLOSURE VARARG").split()
OP = {n: i for i, n in enumerate(OPS)}


class Fn:
    pass

class R:
    def __init__(s, b): s.b, s.p = b, 0
    def take(s, n): v = s.b[s.p:s.p+n]; s.p += n; return v
    def u8(s): return s.take(1)[0]
    def i32(s): return struct.unpack('<i', s.take(4))[0]
    def str(s):
        n = struct.unpack('<I', s.take(4))[0]
        return None if n == 0 else s.take(n)[:-1]

def load(b):
    r = R(b)
    hdr = r.take(12)
    assert hdr[:5] == b'\x1bLuaQ' and hdr[6:12] == bytes([1,4,4,4,8,0]), hdr
    f = fn_read(r)
    assert r.p == len(b), (r.p, len(b))
    f.header = hdr
    return f

def fn_read(r):
    f = Fn()
    f.source = r.str()
    f.line, f.lastline = r.i32(), r.i32()
    f.nups, f.nparams, f.vararg, f.maxstack = r.u8(), r.u8(), r.u8(), r.u8()
    f.code = [struct.unpack('<I', r.take(4))[0] for _ in range(r.i32())]
    f.k = []
    for _ in range(r.i32()):
        t = r.u8()
        if t == 0: f.k.append(None)
        elif t == 1: f.k.append(bool(r.u8()))
        elif t == 3: f.k.append(struct.unpack('<d', r.take(8))[0])
        elif t == 4: f.k.append(r.str())
        else: raise ValueError(t)
    f.p = [fn_read(r) for _ in range(r.i32())]
    f.lineinfo = [r.i32() for _ in range(r.i32())]
    f.locvars = [(r.str(), r.i32(), r.i32()) for _ in range(r.i32())]
    f.upvals = [r.str() for _ in range(r.i32())]
    return f

def wstr(s):
    if s is None: return struct.pack('<I', 0)
    return struct.pack('<I', len(s) + 1) + s + b'\0'

def dump(f):
    return f.header + fn_write(f)

def fn_write(f):
    o = [wstr(f.source), struct.pack('<ii', f.line, f.lastline), bytes([f.nups, f.nparams, f.vararg, f.maxstack])]
    o.append(struct.pack('<i', len(f.code)) + b''.join(struct.pack('<I', i) for i in f.code))
    o.append(struct.pack('<i', len(f.k)))
    for k in f.k:
        if k is None: o.append(b'\0')
        elif isinstance(k, bool): o.append(bytes([1, int(k)]))
        elif isinstance(k, float): o.append(b'\3' + struct.pack('<d', k))
        else: o.append(b'\4' + wstr(k))
    o.append(struct.pack('<i', len(f.p)))
    o += [fn_write(p) for p in f.p]
    o.append(struct.pack('<i', len(f.lineinfo)) + b''.join(struct.pack('<i', x) for x in f.lineinfo))
    o.append(struct.pack('<i', len(f.locvars)))
    for n, a, b in f.locvars: o.append(wstr(n) + struct.pack('<ii', a, b))
    o.append(struct.pack('<i', len(f.upvals)) + b''.join(wstr(u) for u in f.upvals))
    return b''.join(o)

def dec(i):
    op = i & 0x3f; a = (i >> 6) & 0xff; c = (i >> 14) & 0x1ff; b = (i >> 23) & 0x1ff; bx = i >> 14
    return op, a, b, c, bx, bx - 131071

def enc(op, a=0, b=0, c=0, bx=None, sbx=None):
    if sbx is not None: bx = sbx + 131071
    if bx is not None: return op | (a << 6) | (bx << 14)
    return op | (a << 6) | (c << 14) | (b << 23)

def kstr(k):
    if isinstance(k, bytes): return '"' + k.decode('latin-1') + '"'
    if isinstance(k, float): return str(int(k)) if k == int(k) else repr(k)
    return repr(k)

def dis(f, name='main', ind=''):
    out = [f'{ind}function {name} (params={f.nparams}, ups={f.nups}, line {f.line})']
    rk = lambda x: kstr(f.k[x-256]) if x >= 256 else f'r{x}'
    for pc, ins in enumerate(f.code):
        op, a, b, c, bx, sbx = dec(ins); n = OPS[op]
        if n in ('LOADK', 'GETGLOBAL', 'SETGLOBAL'): s = f'r{a} {kstr(f.k[bx])}'
        elif n in ('JMP', 'FORLOOP', 'FORPREP'): s = f'-> {pc+1+sbx}'
        elif n == 'CLOSURE': s = f'r{a} = proto[{bx}]'
        elif n in ('GETTABLE', 'SELF'): s = f'r{a} r{b} [{rk(c)}]'
        elif n in ('SETTABLE', 'ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'POW', 'EQ', 'LT', 'LE'): s = f'{a} {rk(b)} {rk(c)}'
        else: s = f'{a} {b} {c}'
        out.append(f'{ind}  [{pc:3}] {n:9} {s}')
    for i, p in enumerate(f.p):
        out += dis(p, f'{name}.proto[{i}]', ind + '  ')
    return out
