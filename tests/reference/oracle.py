"""Run edits through the original Python editor and write what it produces.

    python oracle.py --original DIR SAVE OPS.json OUT_DIR

OPS.json is {"character": 0, "ops": [...]}. OUT_DIR receives the repacked save (save.bin),
the decrypted sections (USERDATA_n) and result.json with the parsed state before and after
and, for each edit, "ok" or the error the original raised.
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
import tempfile
from pathlib import Path

FIXED_TIMESTAMP = 133500000000000000


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("save", type=Path)
    ap.add_argument("ops", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--original", type=Path, required=True)
    a = ap.parse_args(argv)
    sys.path.insert(0, str(a.original / "src"))
    logging.disable(logging.CRITICAL)

    import globals as g
    import packer
    import vessel_handler
    from inventory_handler import InventoryHandler
    from relic_checker import RelicChecker
    from vessel_handler import LoadoutHandler

    vessel_handler.get_now_timestamp = lambda: FIXED_TIMESTAMP
    job = json.loads(a.ops.read_text())
    a.out.mkdir(parents=True, exist_ok=True)
    unpacked = Path(tempfile.mkdtemp(prefix="nightreign-"))
    packer.unpack(a.save, unpacked)
    path = unpacked / f"USERDATA_{job.get('character', 0)}"
    g.data = bytearray(path.read_bytes())
    inv, loadouts, checker = InventoryHandler(), LoadoutHandler(), RelicChecker()

    def reparse():
        inv.parse()
        loadouts.parse()

    def snapshot():
        inv.set_illegal_relics()
        return {
            "name": InventoryHandler.get_player_name_from_data(g.data),
            "murks": inv.murks, "sigs": inv.sigs,
            "relics": [{
                "handle": h, "id": e.state.real_item_id, "effects": e.state.effects_and_curses,
                "favorite": e.is_favorite, "isNew": e.is_new, "acquisition": e.acquisition_id,
                "illegal": h in inv.illegal_gas, "strictInvalid": h in inv.strict_invalid_gas,
                "equippedBy": e.equipped_hero_types,
            } for h, e in inv.relics.items()],
            "heroes": [{
                "hero": h, "currentPreset": l.cur_preset_idx, "currentVessel": l.cur_vessel_id,
                "vessels": [{"id": v["vessel_id"], "relics": v["relics"]} for v in l.vessels],
            } for h, l in sorted(loadouts.heroes.items())],
            "presets": [{"index": p["index"], "hero": p["hero_type"], "name": p["name"],
                         "vessel": p["vessel_id"], "relics": p["relics"], "counter": p["counter"],
                         } for p in loadouts.all_presets],
        }

    def run(op):
        kind = op["op"]
        if kind == "modify":
            inv.modify_relic(op["handle"], op.get("id"), *op["effects"])
            reparse()
        elif kind == "sort":
            return checker.sort_effects(op["effects"])
        elif kind == "check":
            return int(checker.check_invalidity(op["id"], op["effects"]))
        elif kind == "add":
            _, handle = inv.add_relic_to_inventory("deep" if op["deep"] else "normal")
            reparse()
            return handle
        elif kind == "remove":
            inv.remove_relic_from_inventory(op["handle"])
            reparse()
        elif kind == "favorite":
            return inv.toggle_favorite_mark(op["handle"])
        elif kind == "equip":
            loadouts.replace_vessel_relic(op["hero"], op["vessel"], op["slot"], op["handle"])
        elif kind == "equipPreset":
            loadouts.equip_preset(op["hero"], op["preset"])
            reparse()
        elif kind == "addPreset":
            loadouts.push_preset(op["hero"], op["vessel"], op["relics"], op["name"])
            reparse()
        elif kind == "removePreset":
            loadouts.remove_preset(op["preset"])
            reparse()
        elif kind == "renamePreset":
            loadouts.rename_preset(op["preset"], op["name"])
        elif kind == "removePresetNamed":
            loadouts.remove_preset(next(p["index"] for p in loadouts.all_presets
                                        if p["name"] == op["name"] and p["hero_type"] == op["hero"]))
            reparse()
        elif kind == "presetRelicNamed":
            index = next(p["index"] for p in loadouts.all_presets
                         if p["name"] == op["name"] and p["hero_type"] == op["hero"])
            loadouts.replace_preset_relic(op["hero"], op["slot"], op["handle"], preset_index=index)
            reparse()
        elif kind == "renamePresetNamed":
            index = next(p["index"] for p in loadouts.all_presets if p["name"] == op["from"])
            loadouts.rename_preset(index, op["name"])
        elif kind == "presetRelic":
            loadouts.replace_preset_relic(op["hero"], op["slot"], op["handle"], preset_index=op["preset"])
            reparse()
        elif kind == "murks":
            inv.murks = op["value"]
        elif kind == "sigs":
            inv.sigs = op["value"]
        else:
            raise SystemExit(f"unknown op {kind}")
        return None

    reparse()
    result = {"before": snapshot(), "ops": []}
    for op in job["ops"]:
        # The original writes its data back only after a success, so undo partial edits.
        kept = bytes(g.data)
        try:
            result["ops"].append({"ok": True, "value": run(op)})
        except Exception as e:  # the error is the result being compared
            result["ops"].append({"ok": False, "error": f"{type(e).__name__}: {e}"})
            g.data = bytearray(kept)
            reparse()
    result["after"] = snapshot()
    path.write_bytes(g.data)
    packer.repack(unpacked, a.out / "save.bin")
    packer.unpack(a.out / "save.bin", a.out / "sections")
    (a.out / "result.json").write_text(json.dumps(result, default=int))


if __name__ == "__main__":
    main()
