"""Readable pseudo-Lua from Lua 5.1 bytecode.

Built for this game's scripts: straight-line engine calls and if-chains on event
flags. Anything it cannot nest cleanly comes out as an explicit goto and label,
so the output is always faithful, just not always pretty. It is for reading:
to change a script, write plain Lua source instead (the engine accepts it).
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import luab
from luab import dec, OPS

def K(k):
    if isinstance(k, bytes):
        s = k.decode('latin-1')
        return '"' + s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n') + '"'
    if isinstance(k, float): return str(int(k)) if k == int(k) else repr(k)
    if k is None: return 'nil'
    return 'true' if k else 'false'

ARITH = {'ADD': '+', 'SUB': '-', 'MUL': '*', 'DIV': '/', 'MOD': '%', 'POW': '^'}

def ident(k):
    return isinstance(k, bytes) and k.replace(b'_', b'a').isalnum() and not k[:1].isdigit()


def regs(f, pc, top_hint=None):
    """(reads, writes) register sets of one instruction (RK constants excluded)."""
    op, a, b, c, bx, sbx = dec(f.code[pc]); n = OPS[op]
    rk = lambda x: [] if x >= 256 else [x]
    if n == 'MOVE': return [b], [a]
    if n in ('LOADK', 'LOADBOOL', 'GETUPVAL', 'GETGLOBAL', 'NEWTABLE', 'CLOSURE', 'VARARG'): return [], [a]
    if n == 'LOADNIL': return [], list(range(a, b + 1))
    if n == 'GETTABLE': return [b] + rk(c), [a]
    if n in ('SETGLOBAL', 'SETUPVAL'): return [a], []
    if n == 'SETTABLE': return [a] + rk(b) + rk(c), []
    if n == 'SELF': return [b] + rk(c), [a, a + 1]
    if n in ARITH: return rk(b) + rk(c), [a]
    if n in ('UNM', 'NOT', 'LEN'): return [b], [a]
    if n == 'CONCAT': return list(range(b, c + 1)), [a]
    if n in ('EQ', 'LT', 'LE'): return rk(b) + rk(c), []
    if n == 'TEST': return [a], []
    if n == 'TESTSET': return [b], [a]
    if n in ('CALL', 'TAILCALL'):
        last = a + b - 1 if b else a + 32
        return list(range(a, last + 1)), (list(range(a, a + c - 1)) if c else [a])
    if n == 'RETURN': return (list(range(a, a + b - 1)) if b else list(range(a, a + 32))), []
    if n in ('FORLOOP', 'FORPREP'): return [a, a + 1, a + 2], [a, a + 3]
    if n == 'TFORLOOP': return [a, a + 1, a + 2], list(range(a + 3, a + 3 + c))
    if n == 'SETLIST': return list(range(a, a + (b or 32) + 1)), []
    return [], []

def single_use(f, pc, reg, targets):
    """True if `reg`, written at pc, is read exactly once and before any jump target."""
    reads = 0; crossed = False; skip = 0
    for q in range(pc + 1, len(f.code)):
        if skip:                      # upvalue-capture pseudo-ops after CLOSURE
            skip -= 1
            op, a2, b2, c2, bx2, _ = dec(f.code[q])
            if OPS[op] == 'MOVE' and b2 == reg: return False   # captured: escapes
            continue
        if OPS[dec(f.code[q])[0]] == 'CLOSURE':
            skip = f.p[dec(f.code[q])[4]].nups
        if q in targets: crossed = True
        r, w = regs(f, q)
        if reg in r:
            reads += 1
            if reads > 1 or crossed: return False
        if reg in w: break
        if OPS[dec(f.code[q])[0]] in ('JMP',) and reads == 0: crossed = True
    return reads <= 1

def lift(f, names):
    """Bytecode -> list of (pc, kind, payload) where kind in stmt|cond|goto|label."""
    code = f.code
    targets = set()
    for pc, ins in enumerate(code):
        op, a, b, c, bx, sbx = dec(ins); n = OPS[op]
        if n in ('JMP', 'FORLOOP', 'FORPREP'): targets.add(pc + 1 + sbx)
        if n in ('LOADBOOL',) and c: targets.add(pc + 2)
        if n == 'TFORLOOP': targets.add(pc + 2)
    R = {}
    def r(i): return R.get(i, f'r{i}')
    def rk(x): return K(f.k[x - 256]) if x >= 256 else r(x)
    def idx(t, key):
        if key >= 256 and ident(f.k[key - 256]): return f'{t}.{f.k[key-256].decode()}'
        return f'{t}[{rk(key)}]'
    out = []
    top = None
    pc = 0
    while pc < len(code):
        if pc in targets:
            out.append((pc, 'label', pc)); R.clear()
        op, a, b, c, bx, sbx = dec(code[pc]); n = OPS[op]
        if n == 'MOVE': R[a] = r(b)
        elif n == 'LOADK': R[a] = K(f.k[bx])
        elif n == 'LOADBOOL':
            R[a] = 'true' if b else 'false'
            if c: out.append((pc, 'stmt', f'r{a} = {R[a]}')); out.append((pc, 'goto', pc + 2))
        elif n == 'LOADNIL':
            for i in range(a, b + 1): R[i] = 'nil'
        elif n == 'GETUPVAL': R[a] = f.upvals[b].decode() if b < len(f.upvals) and f.upvals[b] else f'up{b}'
        elif n == 'GETGLOBAL': R[a] = f.k[bx].decode('latin-1')
        elif n == 'GETTABLE': R[a] = idx(r(b), c)
        elif n == 'SETGLOBAL': out.append((pc, 'stmt', f'{f.k[bx].decode()} = {r(a)}'))
        elif n == 'SETUPVAL': out.append((pc, 'stmt', f'up{b} = {r(a)}'))
        elif n == 'SETTABLE':
            v = rk(c)
            if v.startswith('function'):
                v = v
            out.append((pc, 'stmt', f'{idx(r(a), b)} = {v}'))
        elif n == 'NEWTABLE': R[a] = '{}'
        elif n == 'SELF':
            R[a + 1] = r(b); R[a] = idx(r(b), c) + '@self'
        elif n in ARITH: R[a] = f'({rk(b)} {ARITH[n]} {rk(c)})'
        elif n == 'UNM': R[a] = f'-{r(b)}'
        elif n == 'NOT': R[a] = f'not {r(b)}'
        elif n == 'LEN': R[a] = f'#{r(b)}'
        elif n == 'CONCAT': R[a] = ' .. '.join(r(i) for i in range(b, c + 1))
        elif n == 'JMP': out.append((pc, 'goto', pc + 1 + sbx))
        elif n in ('EQ', 'LT', 'LE'):
            sym = {'EQ': ('==', '~='), 'LT': ('<', '>='), 'LE': ('<=', '>')}[n]
            # next JMP is taken when (B op C) == A
            cond = f'{rk(b)} {sym[0] if a else sym[1]} {rk(c)}'
            out.append((pc, 'cond', cond)); 
        elif n == 'TEST':
            out.append((pc, 'cond', r(a) if c else f'not {r(a)}'))
        elif n == 'TESTSET':
            out.append((pc, 'cond', r(b) if c else f'not {r(b)}'))
            out.append((pc, 'stmt', f'r{a} = {r(b)}'))
        elif n in ('CALL', 'TAILCALL'):
            fn = r(a)
            nargs = (b - 1) if b else ((top or a + 1) - a - 1)
            args = [r(a + 1 + i) for i in range(max(0, nargs))]
            if fn.endswith('@self'):
                fn = fn[:-5]; obj = args.pop(0) if args else ''
                head, _, meth = fn.rpartition('.')
                fn = f'{head}:{meth}' if head else fn
            call = f'{fn}({", ".join(args)})'
            if n == 'TAILCALL': out.append((pc, 'stmt', f'return {call}'))
            elif c == 1: out.append((pc, 'stmt', call))
            elif c == 0: R[a] = call; top = a + 1
            else:
                if c == 2: R[a] = call
                else:
                    out.append((pc, 'stmt', ', '.join(f'r{a+i}' for i in range(c - 1)) + f' = {call}'))
                    for i in range(c - 1): R.pop(a + i, None)
        elif n == 'RETURN':
            if b == 1: out.append((pc, 'ret', ''))
            else:
                cnt = (b - 1) if b else ((top or a + 1) - a)
                out.append((pc, 'ret', ', '.join(r(a + i) for i in range(cnt))))
        elif n == 'CLOSURE':
            p = f.p[bx]
            R[a] = f'function#{bx}'
            pc += p.nups      # skip MOVE/GETUPVAL pseudo-ops
        elif n == 'FORPREP': out.append((pc, 'stmt', f'for r{a+3} = {r(a)}, {r(a+1)}, {r(a+2)} do  -- ends at {pc+1+sbx}')); out.append((pc, 'goto', pc + 1 + sbx))
        elif n == 'FORLOOP': out.append((pc, 'stmt', f'end-for -> {pc+1+sbx}'))
        elif n == 'TFORLOOP': out.append((pc, 'stmt', f'r{a+3}.. = {r(a)}({r(a+1)}, {r(a+2)})  -- generic for')); out.append((pc, 'cond', f'r{a+3} == nil'))
        elif n == 'SETLIST': out.append((pc, 'stmt', f'setlist r{a}[..] = r{a+1}..'))
        elif n == 'VARARG': R[a] = '...'
        elif n == 'CLOSE': pass
        else: out.append((pc, 'stmt', f'-- {n} {a} {b} {c}'))
        if n in ('MOVE', 'LOADK', 'GETUPVAL', 'GETGLOBAL', 'GETTABLE', 'NEWTABLE', 'NOT', 'LEN', 'UNM', 'CONCAT', 'VARARG') or n in ARITH \
                or (n == 'CALL' and c == 2):
            if a in R and R[a] != f'r{a}' and not single_use(f, pc, a, targets):
                out.append((pc, 'stmt', f'r{a} = {R[a]}')); R[a] = f'r{a}'
        pc += 1
    if len(code) in targets: out.append((len(code), 'label', len(code)))
    return out

def structure(items, ind, rets=frozenset(), top=True):
    """Turn `cond; goto L ... label L` into if-blocks where it nests cleanly."""
    lines = []
    i = 0
    pos = {it[2]: k for k, it in enumerate(items) if it[1] == 'label'}
    while i < len(items):
        pc, kind, val = items[i]
        if kind == 'cond' and i + 1 < len(items) and items[i + 1][1] == 'goto':
            tgt = items[i + 1][2]
            # The JMP runs (skipping the body) when cond holds; the body runs when it doesn't.
            end = pos.get(tgt)
            if end is not None and end > i + 1:
                negs = [val]
                j = i + 2
                while (j + 1 < end and items[j][1] == 'cond' and items[j + 1][1] == 'goto'
                       and items[j + 1][2] == tgt):
                    negs.append(items[j][2]); j += 2
                body = items[j:end]
                flip = lambda v: v[4:] if v.startswith('not ') else f'not ({v})'
                neg = ' and '.join(flip(v) if len(negs) == 1 else f'({flip(v)})' for v in negs)
                # if/else: body ends with goto past an else block
                if (body and body[-1][1] == 'goto' and body[-1][2] in pos and pos[body[-1][2]] > end
                        and not (len(body) > 1 and body[-2][1] == 'cond')):
                    end2 = pos[body[-1][2]]
                    lines.append(f'{ind}if {neg} then')
                    lines += structure(body[:-1], ind + '  ', rets, False)
                    lines.append(f'{ind}else')
                    lines += structure(items[end + 1:end2], ind + '  ', rets, False)
                    lines.append(f'{ind}end')
                    i = end2 + 1
                    continue
                lines.append(f'{ind}if {neg} then')
                lines += structure(body, ind + '  ', rets, False)
                lines.append(f'{ind}end')
                i = end + 1
                continue
            jump = 'return' if tgt in rets else f'goto L{tgt}'
            lines.append(f'{ind}if {val} then {jump} end'); i += 2; continue
        if kind == 'stmt': lines.append(ind + val)
        elif kind == 'goto':
            if val in rets:
                # a jump to the final return: only worth writing if it actually skips something
                rest = [it for it in items[i + 1:] if it[1] not in ('label', 'ret')]
                if rest or not top: lines.append(f'{ind}return')
            else: lines.append(f'{ind}goto L{val}')
        elif kind == 'label':
            lines.append(f'{ind}::L{val}::')
        elif kind == 'ret':
            if val or i != len(items) - 1: lines.append(f'{ind}return {val}'.rstrip())
        elif kind == 'cond': lines.append(f'{ind}-- test {val}')
        i += 1
    return lines

def name_protos(f, prefix):
    """Find `X.Name = function#i` to give each proto a readable name."""
    names = {}
    for pc, kind, val in lift(f, {}):
        if kind == 'stmt' and ' = function#' in val:
            lhs, _, rhs = val.partition(' = function#')
            names[int(rhs)] = lhs
    return names

def decompile(f, name='chunk', ind=''):
    out = []
    names = name_protos(f, name)
    rets = frozenset(pc for pc, ins in enumerate(f.code) if OPS[dec(ins)[0]] == 'RETURN' and dec(ins)[2] == 1)
    body = structure(lift(f, names), ind + '  ', rets)
    import re as _re
    used = set(_re.findall(r'goto (L\d+)', '\n'.join(body)))
    body = [l for l in body if not (l.strip().startswith('::') and l.strip()[2:-2] not in used)]
    params = ', '.join([f'a{i}' for i in range(f.nparams)] + (['...'] if f.vararg & 2 else []))
    out.append(f'{ind}function {name}({params})')
    out += body
    out.append(f'{ind}end')
    for i, p in enumerate(f.p):
        out.append('')
        out += decompile(p, names.get(i, f'{name}#{i}'), ind)
    return out

