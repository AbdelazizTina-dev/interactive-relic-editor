# Checks

| Command | What it does |
|---|---|
| `npm test` | Unit tests of the engine, and rules for the repository: no saves, no Steam IDs, no stray pictures, current license notices. |
| `npm run test:save` | The engine against the original Python editor, and against broken files. |
| `npm run test:browser` | The built site in Chromium. Run `npm run build` first. |

## Against the original editor

`tests/reference/make_save.py` invents a PC or PS4 save with the section layout of a real one. `oracle.py` runs edits through the original's own code. The tests make the same edits with our engine and compare the decrypted sections byte for byte.

```
git clone https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor ../original
pip install -r tests/reference/requirements.txt
NIGHTREIGN_ORIGINAL=../original npm run test:save
```

Three things differ on purpose, because the original leaves them stale: how far the game looks through the inventory, the number of the next item, and the list of relics worn right now. With the first one stale, a new relic at the end of the inventory shows in a vessel but does nothing in the game.

Add `REAL_SAVE=/path/to/a/copy.sl2` to include a real save. It is only read, results show no contents, and CI refuses to run with it.

## What this does not prove

- That the game accepts an edited save. Only loading one in the game shows that.
- That edits are safe online. Nobody outside the game's makers knows what is checked.
- Anything about game versions newer than the pinned original editor.
- That real PS4 saves work: the PS4 save here is invented, following the original's code.

## Pictures of builds

`npm run measure:shots` draws made-up pictures of the game's Status, Relic Rites and All Presets screens (`tests/shots/draw.mjs`), reads them with the site's reader and compares with the right answer. It is a measurement, not a pass or fail test, and does not run in CI. The column to watch is **WRONG, NOT MARKED**: mistakes the player is not asked to look at.

Never commit pictures from the game or from other people. Real ones can be measured from a folder outside the repository, see the top of `tests/shots/measure.mjs`.
