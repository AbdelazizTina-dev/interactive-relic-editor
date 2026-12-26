# Nightreign relic editor

A website for reworking relics and loadouts in an Elden Ring Nightreign save, laid out like the game's own Relic Rites screen. Open a save, pick a loadout, pick a relic, change its effects, and download the edited save.

Everything runs in the browser. There is no server, and a save never leaves the player's computer. The published site even forbids the browser to send data anywhere (`connect-src 'none'` in [`public/_headers`](public/_headers)). Your edits, with the save they belong to, stay in the browser's own storage on your computer, so a closed tab or a crash does not cost your edits; "Throw away" on the first screen removes them.

**Builds can be shared as links.** The link itself holds the build (Nightfarer, vessel, and each relic's color, effects and curses) and nothing else of the save. It lies behind the `#`, a part of the address that browsers do not send to any server. The format is in [`src/core/share.ts`](src/core/share.ts): links already posted have to keep working, so extend it only under a new version number.

**Unofficial fan project.** Not affiliated with FromSoftware or Bandai Namco. No game artwork is included.

## Before you edit a save

- **You can be banned.** Playing online with an edited save can get your account restricted or banned, legal looking relics included. Nobody outside the game's makers knows exactly what is checked. The website warns about relics the game could not have made, but a relic without a warning is not a promise of safety. Use it at your own risk.
- **Keep the untouched backup** the website gives you. If anything looks wrong in the game, put it back.
- Close the game before you replace the save. On PC, Steam Cloud may offer the old one again: choose the local file.
- Where saves are:
  - PC: `%APPDATA%\Nightreign\<your Steam ID>\NR0000.sl2`, or `NR0000.co2` for Seamless Co-op. Both work, and one can be saved as the other. Saves of the Daybreak mod (`.db2`) are not supported.
  - PlayStation: the PS4 version's save only, decrypted first with a separate tool (`memory.dat`), and encrypted again afterwards.

## Run it

Needs Node 22 or newer.

```
npm install
npm run dev
```

`npm run build` writes the finished site to `dist/`. It is plain files that any static host can serve.

## Put it online

The site is ready for [Cloudflare Pages](https://developers.cloudflare.com/pages/), which is free at this size:

1. In the Cloudflare dashboard, create a Pages project and connect this repository.
2. Choose the framework preset **React (Vite)**. It fills in the build command `npm run build` and the output folder `dist`.
3. Deploy. Every push to `main` updates the site, and every pull request gets a preview address.

The Node version comes from `.nvmrc`. Security and caching headers come from `public/_headers`, a file Cloudflare Pages reads. Another host may ignore it, in which case set the same headers there.

## How it is put together

| Folder | What it holds |
|---|---|
| `src/core` | The save engine: reading and writing saves, game data, relic rules. Plain TypeScript, no browser or React. `types.ts` is the contract with the website. |
| `src/ui` | The website, in React. It imports from `src/core/index.ts` only. |
| `src/sample` | A made-up character for trying the site without a save. |
| `public/art` | Our own rendered relics, vessels and textures. |
| `tests` | Checks of the whole thing, among them a comparison with the original editor. See [`tests/README.md`](tests/README.md). |

`DESIGN.md` holds the design rules. Never commit a real save: it contains a Steam ID and leftover memory from the player's computer.

## When the game is patched

A patch can add relics and effects or change the save layout. The site refuses saves whose layout it does not know rather than guess. To catch up: update the game data from the original editor, move the pinned version in `.github/workflows/checks.yml` to match, and run all checks.

## Credits

The save format, relic rules and game data come from the [Nightreign Relic Editor](https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor) by alfizari, ip1259, Vanesro, thewerthon, msurkein, nacitar and other contributors, MIT licensed, Copyright (c) 2024 Ahmed. Its license is in [`licenses/`](licenses/nightreign-relic-editor.txt) and is served with the site in `licenses.txt`, next to the licenses of the font (EB Garamond) and the libraries.
