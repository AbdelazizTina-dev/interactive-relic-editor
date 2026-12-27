"""Build made-up Nightreign saves whose structure copies a real one.

    python make_save.py OUT --original DIR [--platform pc|ps] [--relics 780] [--seed 1] ...

Everything in the output is invented: names, Steam ID, relics and loadouts.
Section sizes and offsets are those the original editor expects, and the area after
the character data holds random bytes, because real saves carry leftover memory there.
"""
from __future__ import annotations

import argparse
import hashlib
import random
import struct
import sys
from pathlib import Path

EMPTY = 0xFFFFFFFF
RELIC_PAD = bytes.fromhex("ffffffffffffffff000000ff0000000000000000ffffffffffffffff")
LOADOUT_MAGIC = bytes.fromhex("C2000300002C000003000A000400460064000000")
STATE_SLOTS, KEEP, ENTRY_SLOTS = 5120, 84, 3065
PLAYED = 5  # hero number of the one being played
CHUNK = 0x100000  # character data without its 4 byte size prefix
PC_SIZES = [0x100030] * 10 + [0x60030, 0x240040, 0x400030, 0x200040]
FAKE_STEAM_ID = 76561190000000001


def load_original(original: Path):
    sys.path.insert(0, str(original / "src"))
    from relic_checker import RelicChecker
    from source_data_handler import SourceDataHandler

    return SourceDataHandler("en_US"), RelicChecker()


class Roller:
    """Rolls relics the game could have made, judged by the original's own checker."""

    def __init__(self, rng, data, checker):
        self.rng, self.data, self.checker = rng, data, checker
        safe = [i for i in data.get_safe_relic_ids() if i in data.relics]
        self.normal = [i for i in safe if not data.is_deep_relic(i)]
        self.deep = [i for i in safe if data.is_deep_relic(i)]

    def roll(self, deep: bool, color: int | None = None):
        ids = self.deep if deep else self.normal
        while True:
            rid = self.rng.choice(ids)
            if color is not None and self.data.relics[rid].color_id != color:
                continue
            slots = self.data.relics[rid].effect_slots
            effects = [self._pick(p, strict=True) for p in slots[:3]]
            curses = [self._pick(p, strict=True) for p in slots[3:]]
            order = sorted(range(3), key=lambda i: (
                self.data.effects[effects[i]].sort_id if effects[i] != EMPTY else float("inf"), effects[i]))
            full = [effects[i] for i in order] + [curses[i] for i in order]
            if self.checker.check_invalidity(rid, full) == 0:
                return rid, [int(x) for x in full]

    def _pick(self, pool: int, strict: bool):
        options = self.data.get_pool_effects_strict(pool) if pool != -1 else []
        return self.rng.choice(options) if options else EMPTY


def relic_state(handle, rid, effects):
    item = 0x80000000 | rid
    return (struct.pack("<IIII", handle, item, item, EMPTY) + struct.pack("<3I", *effects[:3])
            + RELIC_PAD + struct.pack("<3I", *effects[3:]) + struct.pack("<IQ", EMPTY, 0))


def build_character(rng, data, roller, name, relic_count, preset_count, broken_relics):
    states = [struct.pack("<II", 0, EMPTY)] * STATE_SLOTS
    entries: list[tuple[int, int, int, int, int]] = []
    next_id, index, acquired = 0x800055, KEEP, 100
    relics: list[tuple[int, int]] = []

    def take():
        nonlocal next_id, index, acquired
        next_id, index, acquired = next_id + 1, index + 1, acquired + rng.randint(1, 3)
        return next_id - 1, index - 1, acquired

    def add_relic(deep, color=None, effects=None):
        instance, slot, acq = take()
        handle = 0xC0000000 | instance
        rid, rolled = roller.roll(deep, color)
        states[slot] = relic_state(handle, rid, effects or rolled)
        entries.append((handle, 1, acq, rng.random() < 0.2, rng.random() < 0.3))
        relics.append((handle, rid))
        return handle

    for goods in [9600, 9601, 9602, 9650, 9651, 9603, 9604, 9606, 9900, 9910, 1001]:
        entries.append((0xB0000000 | goods, 1, take_acq := acquired + 1, 0, 0))
        acquired = take_acq
    for i in range(relic_count):
        add_relic(deep=rng.random() < 0.4)
    for effects in broken_relics:
        add_relic(deep=False, effects=effects)
    for kind, size, count in ((0x80000000, 88, 12), (0x90000000, 16, 5)):
        for _ in range(count):
            instance, slot, acq = take()
            states[slot] = struct.pack("<II", kind | instance, rng.randint(1000, 90000)) + rng.randbytes(size - 8)
            entries.append((kind | instance, 1, acq, 0, 0))

    # Holes in the relic area, as left by sold relics.
    for slot in rng.sample(range(KEEP + 5, KEEP + relic_count - 5), min(4, max(0, relic_count - 12))):
        handle = struct.unpack_from("<I", states[slot])[0]
        states[slot] = struct.pack("<II", 0, EMPTY)
        entries = [e for e in entries if e[0] != handle]
        relics = [r for r in relics if r[0] != handle]

    out = bytearray(struct.pack("<I", 0x00100010) + b"\x34\x01\0\0" + rng.randbytes(12))
    out += b"".join(states)
    out += rng.randbytes(0x94 - 64) + struct.pack("<I", 1234) + rng.randbytes(60)  # sigs sit 64 before the name
    name_at = len(out)
    block = bytearray(0x5B8)
    block[:32] = name.encode("utf-16-le").ljust(32, b"\0")
    struct.pack_into("<I", block, 52, 56789)  # murks
    struct.pack_into("<I", block, 38, PLAYED - 1)
    out += block + struct.pack("<I", len(entries))
    rng.shuffle(entries)
    rows = [struct.pack("<IIIBB", *e) for e in entries]
    out += b"".join(rows) + bytes(14 * (ENTRY_SLOTS - len(rows)))
    # The game looks no further than the last entry named here (counted from 384), and gives new items the next number.
    after = bytearray(rng.randbytes(538))
    after[:102] = bytes(102)
    struct.pack_into("<II", after, 102, 384 + len(entries) - 1, max(e[2] for e in entries) + 1)
    out += after
    # rng bytes could contain the marker by accident; they never do for the seeds in use
    out += LOADOUT_MAGIC

    by_color: dict[tuple[bool, int], list[int]] = {}
    for handle, rid in relics:
        by_color.setdefault((data.is_deep_relic(rid), data.relics[rid].color_id), []).append(handle)

    def fill(vessel):
        slots, used = [], set()
        for i, color in enumerate(data.vessels[vessel].relic_slots):
            colors = range(4) if color == 4 else [color]
            options = [h for c in colors for h in by_color.get((i >= 3, c), []) if h not in used]
            pick = rng.choice(options) if options and rng.random() < 0.7 else 0
            used.add(pick)
            slots.append(pick)
        return slots

    shared = [v for v in data.vessels if data.vessels[v].hero_type == 11]
    current: dict[int, tuple[int, list[int]]] = {}
    for hero in range(1, 11):
        own = [v for v in data.vessels if data.vessels[v].hero_type == hero]
        current[hero] = (own[0], [])
        out += struct.pack("<BBHI", hero, 0xFF, 0, own[0])
        for v in shared:
            out += struct.pack("<I6I", v, *fill(v))
    for v in sorted(v for v in data.vessels if data.vessels[v].hero_type != 11):
        slots = fill(v)
        out += struct.pack("<I6I", int(v), *slots)
        if int(v) == current[PLAYED][0]:
            # The relics worn right now are also listed before the item count: entry, relic ID, handle.
            count_at = name_at + 0x5B8
            places = {e[0]: 384 + i for i, e in enumerate(entries)}
            ids = dict(relics)
            struct.pack_into("<6I", out, count_at - 308, *(places.get(h, EMPTY) for h in slots))
            struct.pack_into("<6I", out, count_at - 152, *(ids.get(h, EMPTY) for h in slots))
            struct.pack_into("<6I", out, count_at - 24, *slots)
    out += bytes(4)
    made, seen = [], set()
    while len(made) < preset_count:
        hero = rng.randint(1, 10)
        vessel = int(rng.choice([v for v in data.vessels if data.vessels[v].hero_type in (hero, 11)]))
        slots = fill(vessel)
        key = (vessel, tuple(slots))
        if any(slots) and key not in seen:
            seen.add(key)
            made.append((hero, vessel, slots))
    for i, (hero, vessel, slots) in enumerate(made):
        out += struct.pack("<BHB", 1, hero, preset_count - 1 - i)
        out += f"Preset {i + 1}".encode("utf-16-le").ljust(36, b"\0") + bytes(4)
        out += struct.pack("<I6IQ", vessel, *slots, 133000000000000000 + i)
    out += bytes(80 * (100 - preset_count))
    end = 4 + CHUNK
    used = len(out)
    out += bytes(max(0, 0x9B000 - used))
    out += rng.randbytes(end - len(out))
    assert len(out) == end, "character data too long"
    assert name_at < end
    return bytes(out)


def slots_block(rng, names, size, steam_id):
    body = bytearray(rng.randbytes(size))
    body[:16] = struct.pack("<II", size, 0) + struct.pack("<Q", steam_id)
    at = 0x1995
    body[at - 61:at - 51] = bytes(int(i < len(names)) for i in range(10))
    body[at:at + 7] = b"'\0\0FACE"
    return bytes(body)


def pack_pc(bodies, rng):
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    key = bytes.fromhex("18f6326605bd178a5524523ac0a0c609")
    names_at = 64 + 32 * len(PC_SIZES)
    data_at = 0x370
    header = bytearray(data_at)
    header[:64] = (b"BND4" + struct.pack("<IIIQ", 0, 0x10000, len(PC_SIZES), 0x40) + b"00000001"
                   + struct.pack("<QQQ", 0x20, data_at, 0x2001) + bytes(8))
    out, offset = bytearray(), data_at
    for i, size in enumerate(PC_SIZES):
        name_at = names_at + 26 * i
        header[name_at:name_at + 26] = f"USER_DATA{i:03d}".encode("utf-16-le") + bytes(2)
        struct.pack_into("<IiiiiiQ", header, 64 + 32 * i, 0x40, -1, size, 0, offset, name_at, 0)
        payload = bodies[i]
        payload += hashlib.md5(payload[4:]).digest() + b"\x0c" * 12
        assert len(payload) == size - 16, (i, len(payload), size)
        iv = rng.randbytes(16)
        enc = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
        out += iv + enc.update(payload) + enc.finalize()
        offset += size
    return bytes(header) + bytes(out)


def pack_ps(bodies, rng):
    header = b"\x4b\x01\x34\x1b" + rng.randbytes(0x7C)
    regulation = slots_block(rng, bodies["names"], 0x12A00A0 - 0x80 - 10 * CHUNK, 0)
    return header + b"".join(b[4:] for b in bodies["slots"]) + regulation


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--original", type=Path, required=True)
    ap.add_argument("--platform", choices=["pc", "ps"], default="pc")
    ap.add_argument("--relics", type=int, default=780)
    ap.add_argument("--presets", type=int, default=5)
    ap.add_argument("--names", default="Tarnished,Second")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args(argv)
    rng = random.Random(a.seed)
    data, checker = load_original(a.original)
    roller = Roller(rng, data, checker)
    names = a.names.split(",")
    # One relic with a duplicated effect, so every save has something illegal to warn about.
    broken = [[7000000, 7000000, EMPTY, EMPTY, EMPTY, EMPTY]]
    slots = [build_character(rng, data, roller, n, a.relics if i == 0 else 40, a.presets if i == 0 else 0, broken)
             for i, n in enumerate(names)]
    slots += [struct.pack("<I", CHUNK + 16) + bytes(CHUNK)] * (10 - len(slots))
    if a.platform == "pc":
        bodies = slots + [slots_block(rng, names, PC_SIZES[10] - 44, FAKE_STEAM_ID)]
        bodies += [struct.pack("<I", s - 32) + rng.randbytes(s - 48) for s in PC_SIZES[11:]]
        a.out.write_bytes(pack_pc(bodies, rng))
    else:
        a.out.write_bytes(pack_ps({"slots": slots, "names": names}, rng))


if __name__ == "__main__":
    main()
