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

Add `REAL_SAVE=/path/to/a/copy.sl2` to include a real save. It is only read, results show no contents, and CI refuses to run with it.

## What this does not prove

- That the game accepts an edited save. Only loading one in the game shows that.
- That edits are safe online. Nobody outside the game's makers knows what is checked.
- Anything about game versions newer than the pinned original editor.
- That real PS4 saves work: the PS4 save here is invented, following the original's code.
