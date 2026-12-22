# Nightreign relic editor

A website for reworking relics and loadouts in an Elden Ring Nightreign save, laid out like the game's own Relic Rites screen. Everything runs in the browser. There is no server, and a save never leaves the player's computer.

**Unofficial fan project.** Not affiliated with FromSoftware or Bandai Namco. No game artwork is included.

## Run it

Needs Node 22 or newer.

```
npm install
npm run dev
```

`npm run build` writes the finished site to `dist/`, which any static host can serve.

## How it is put together

| Folder | What it holds |
|---|---|
| `src/core` | The save engine: reading and writing saves, game data, relic rules. Plain TypeScript, no browser or React. `types.ts` is the contract with the website. |
| `src/ui` | The website, in React. It imports from `src/core/index.ts` only. |
| `src/sample` | A made-up character for trying the site without a save. |
| `public/art` | Our own rendered relics, vessels and textures. |

`DESIGN.md` holds the design rules. Never commit a real save.

## Credits

The save format, relic rules and game data come from the [Nightreign Relic Editor](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor) by alfizari and contributors, MIT licensed, Copyright (c) 2024 Ahmed. Its license is in [`licenses/`](licenses/nightreign-relic-editor.txt).
