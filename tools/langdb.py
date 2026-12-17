#!/usr/bin/env python3
"""
Text tooling for El Internado: Laguna Negra (Nintendo DS, BOAP).

Reads and patches the game's *_Lang_DB.* string tables directly inside a .nds
image. Patches are written in place -- each file keeps the exact byte range it
already occupies -- so the header, FAT, FNT and every other file are untouched.

Pure standard library. No dependencies.

    python langdb.py list  game.nds
    python langdb.py dump  game.nds Lang_DB.UK out.csv
    python langdb.py patch game.nds Lang_DB.UK out.csv modded.nds
"""

from __future__ import annotations

import argparse
import csv
import struct
import sys
from pathlib import Path

ENCODING = "latin-1"
LANGUAGES = {
    "UK": "English", "SP": "Spanish", "FR": "French", "GE": "German",
    "IT": "Italian", "NL": "Dutch", "RE": "Portuguese",
}


# --------------------------------------------------------------- ROM container

class Rom:
    """A Nintendo DS cartridge image: header, file allocation table, filenames."""

    def __init__(self, data: bytearray):
        if len(data) < 0x200:
            raise ValueError("too small to be a DS ROM")
        self.data = data
        self.fnt_off, self.fnt_size, self.fat_off, self.fat_size = struct.unpack_from(
            "<IIII", data, 0x40
        )
        if self.fat_size % 8:
            raise ValueError("FAT size is not a multiple of 8")
        if self.fat_off + self.fat_size > len(data):
            raise ValueError("FAT runs past end of file")

        self.fat = [
            struct.unpack_from("<II", data, self.fat_off + i * 8)
            for i in range(self.fat_size // 8)
        ]
        self.files: dict[str, int] = {}
        self._walk(0, "", set())

    @property
    def title(self) -> str:
        return self.data[:12].decode(ENCODING).rstrip("\0")

    @property
    def game_code(self) -> str:
        return self.data[0x0C:0x10].decode(ENCODING)

    def _walk(self, dir_id: int, prefix: str, seen: set[int]) -> None:
        idx = dir_id & 0x0FFF
        if idx in seen:
            return
        seen.add(idx)
        base = self.fnt_off + idx * 8
        if base + 8 > len(self.data):
            return
        sub_off, first_id = struct.unpack_from("<IH", self.data, base)
        p = self.fnt_off + sub_off
        file_id = first_id

        while p < len(self.data):
            t = self.data[p]
            p += 1
            if t == 0:
                return
            length = t & 0x7F
            if p + length > len(self.data):
                return
            name = self.data[p:p + length].decode(ENCODING)
            p += length
            if t < 0x80:
                self.files[prefix + name] = file_id
                file_id += 1
            else:
                if p + 2 > len(self.data):
                    return
                (sub,) = struct.unpack_from("<H", self.data, p)
                p += 2
                self._walk(sub, prefix + name + "/", seen)

    def resolve(self, name: str) -> str:
        """Accept either a full path or a bare filename."""
        if name in self.files:
            return name
        matches = [p for p in self.files if p.rsplit("/", 1)[-1] == name]
        if len(matches) == 1:
            return matches[0]
        if not matches:
            raise KeyError(f"no file named {name!r} in this ROM")
        raise KeyError(f"{name!r} is ambiguous: {', '.join(matches)}")

    def read(self, path: str) -> bytes:
        start, end = self.fat[self.files[self.resolve(path)]]
        return bytes(self.data[start:end])

    def capacity(self, path: str) -> int:
        start, end = self.fat[self.files[self.resolve(path)]]
        return end - start

    def patch(self, path: str, payload: bytes) -> None:
        start, end = self.fat[self.files[self.resolve(path)]]
        if len(payload) > end - start:
            raise ValueError(
                f"{path}: needs {len(payload)} bytes, slot holds {end - start}"
            )
        self.data[start:start + len(payload)] = payload
        self.data[start + len(payload):end] = b"\0" * (end - start - len(payload))


# ------------------------------------------------------------- string tables

def parse_langdb(data: bytes) -> list[tuple[int, str]]:
    (count,) = struct.unpack_from("<I", data, 0)
    blob = 4 + count * 8
    if count == 0 or blob > len(data):
        raise ValueError("not a recognisable language table")
    out = []
    for i in range(count):
        h, off = struct.unpack_from("<II", data, 4 + i * 8)
        p = blob + off
        end = data.index(b"\0", p)
        out.append((h, data[p:end].decode(ENCODING)))
    return out


def build_langdb(entries: list[tuple[int, str]], total_size: int | None = None) -> bytes:
    blob, offsets = bytearray(), []
    for _, text in entries:
        offsets.append(len(blob))
        blob += text.encode(ENCODING) + b"\0"

    out = bytearray(struct.pack("<I", len(entries)))
    for (h, _), off in zip(entries, offsets):
        out += struct.pack("<II", h, off)
    out += blob

    if total_size is not None:
        if len(out) > total_size:
            raise ValueError(f"{len(out) - total_size} byte(s) too long for this file")
        out += b"\0" * (total_size - len(out))
    return bytes(out)


# -------------------------------------------------------------- the commands

def cmd_list(args) -> int:
    rom = Rom(bytearray(Path(args.rom).read_bytes()))
    print(f"{rom.title} ({rom.game_code}) - {len(rom.files)} files\n")
    tables: dict[str, dict[str, str]] = {}
    for path in rom.files:
        head, _, ext = path.rpartition(".")
        if "Lang_DB" not in head or ext not in LANGUAGES:
            continue
        tables.setdefault(head.rsplit("/", 1)[-1], {})[ext] = path

    print(f"{'table':<26} {'size':>7} {'used':>7} {'free':>7}  languages")
    for name in sorted(tables):
        langs = tables[name]
        ref = langs.get("UK") or next(iter(langs.values()))
        data = rom.read(ref)
        used = len(build_langdb(parse_langdb(data)))
        cap = rom.capacity(ref)
        print(f"{name:<26} {cap:>7} {used:>7} {cap - used:>7}  {' '.join(sorted(langs))}")
    return 0


def cmd_dump(args) -> int:
    rom = Rom(bytearray(Path(args.rom).read_bytes()))
    entries = parse_langdb(rom.read(args.file))
    with open(args.csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["hash", "text"])
        for h, text in entries:
            w.writerow([f"0x{h:08X}", text])
    print(f"wrote {len(entries)} lines to {args.csv}")
    return 0


def cmd_patch(args) -> int:
    rom = Rom(bytearray(Path(args.rom).read_bytes()))
    path = rom.resolve(args.file)
    original = parse_langdb(rom.read(path))

    with open(args.csv, newline="", encoding="utf-8") as fh:
        rows = {int(r["hash"], 16): r["text"] for r in csv.DictReader(fh)}

    entries, changed = [], 0
    for h, text in original:
        new = rows.get(h, text)
        if new != text:
            changed += 1
        entries.append((h, new))

    if not changed:
        print("nothing changed", file=sys.stderr)
        return 1

    try:
        payload = build_langdb(entries, rom.capacity(path))
    except UnicodeEncodeError as exc:
        print(f"error: {exc.object[exc.start:exc.end]!r} is not Latin-1", file=sys.stderr)
        return 1

    rom.patch(path, payload)
    Path(args.out).write_bytes(rom.data)
    print(f"patched {changed} line(s) in {path} -> {args.out}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("list", help="show every text table and its free space")
    p.add_argument("rom")
    p.set_defaults(func=cmd_list)

    p = sub.add_parser("dump", help="export one table to CSV")
    p.add_argument("rom"); p.add_argument("file"); p.add_argument("csv")
    p.set_defaults(func=cmd_dump)

    p = sub.add_parser("patch", help="apply a CSV back into the ROM")
    p.add_argument("rom"); p.add_argument("file"); p.add_argument("csv"); p.add_argument("out")
    p.set_defaults(func=cmd_patch)

    args = ap.parse_args()
    try:
        return args.func(args)
    except (ValueError, KeyError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
