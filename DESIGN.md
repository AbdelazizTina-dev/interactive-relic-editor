# Design rules

Subject: the game's own Relic Rites screen, kept as close as possible (Aziz, round 2), plus the one thing it lacks: editing a relic's effects in place.
Main reference: Aziz's own screenshot of that screen. Positions, sizes and colours below were measured on it. Not taken: any game artwork, icon, logo or font file. Relics and vessels are our own 3D models, rendered in Blender; textures are generated noise (both in prototype-tools/render). Crests, slot lights and icons are drawn in art.js.

## Priority when rules collide
1. Ease of use  2. Legibility  3. Game mood  4. Animation

## Colour
| Token | Value | Use |
|---|---|---|
| ground | #2a2c36 top, #333a4f middle, #4f5371 foot | whole page, with a blue panel light on the left |
| --ink / --mute | #f4f5fa / #b9c0d6 | names and effects / secondary text |
| --moon | #c8d8ff | focus, links, primary action |
| --line, --rule | #8494c4 | rules, always fading out at the ends |
| --key | #33497f, 2px near-white border | key caps, chosen tier |
| tile violet / teal | baked in art/tile-*.webp | relic frames: 2 to 3 effects / 0 to 1 effect |
| --ember | #ffa36b | illegal only, always with the broken diamond and words |
| --curse | #cdb9f7 | curses |
| --c0 to --c3 | #ff3b34 #4a9cff #f2b233 #2ed39c | relics and slot light only |

## Type
One family everywhere: EB Garamond 500 (600 for the changing words in similar effects). Same sample line at the same capital height: 1% wider than the game's, lowercase height .63 of a capital against .61. Titles 31u, headings 24u, effects 20.5u, with floors of 24, 19 and 16 px. No second family, no tracked capitals.

## Space and shape
Unit --u: one pixel of the game at 1920 x 1080, scaled to the window. Header icon 76u at 46,27. Left column 985u, right column 760u (the game has them the other way round; Aziz asked for more room on the left). Slots 92u, 10u apart. Relic grid 6 across, 92u tiles, 14u row gap. Detail panel 243u at the foot, picture 129 x 147u, effects 60u apart. Key caps 32u. No boxes: rows, search and buttons are a lit line at the foot that fades out sideways. Only relic frames and key caps have four sides, and a frame's edge is bright only at its lower right.

## Layout
Left: Nightfarer crests, slot number, six slots, vessel. Bottom left: the relic under the pointer, as in the game. Right: all relics. Foot: key hints, which are also buttons.
Selecting a relic opens it in the empty space under the slots: three rows, each an effect beside its curse. Selecting a row swaps the relic list for the effect list. The vessel list uses the same empty space. A loadout opens in the detailed view, and V hides it. There the six slots themselves become rows, top to bottom: number, picture, one line per effect, its curse in a second column. Names and frames stay out of it, since the picture already says which relic it is. The relic grid dims until the pointer is over it. Selecting a line opens that effect, and closing it leads back. Below 900px the relic list moves underneath and the effect list is a bottom sheet.

Different from the game on purpose: all ten crests visible, vessel name shown, search and colour filters always visible, more relic rows, undo and review, equipped relics marked by a goblet.

Open: whether curses stay as paired slots that lock on normal relics, and whether an effect that needs a curse opens the curse list (as built) or adds one.

## Motion
| What | Time | Curve |
|---|---|---|
| Relic flying between screens or slots | 420 ms | cubic-bezier(.2,.9,.25,1) |
| Effect landing in a slot | 260 ms | same |
| Slot flash and relic bloom | 500 ms | ease-out |
| Hover, colour | 120 ms | linear |
Motion never blocks input: flying copies ignore the pointer and a new action cancels them. With reduced motion everything jumps to its end state.

## Interaction rules
- "Build from screenshot" is the one filled button in the header, on every screen with a save open (Aziz asked for it to stand out). A picture dropped or pasted anywhere does the same, and waits if no save is open yet.
- The first-visit guide covers only that feature: four steps, Skip and Esc at every one, never twice in one browser. It shows an example and never changes the save. "Show me an example" brings it back.
- Everything that can be dragged can also be done with a click and with the keyboard.
- Dropping anywhere on the relic lands in the nearest slot. No precise aim needed.
- Illegal effect combinations are allowed. The warning says which slots and why, and follows the relic to every screen.
- Wrong colour or depth for a vessel slot is refused, as in the original editor.
- "Share build" beside the vessel, and "Share" on a preset, make a link. The build lies in the part after #, which browsers never send anywhere, and holds nothing else of the save. A link shows the build before a save is open, then offers the same two ways to put it on as a screenshot. Pasted anywhere, it works beside an open save.
- A visitor who came by link does not get the first-visit guide on that visit.
- Every change can be undone.

## Against the "blocky, toy-like" look (Aziz, round 3)
- No flat fills. Panels carry mist, cracked sheen (art/sheen), etched light (art/etch) and grain.
- No evenly bright outlines, and no solid discs or trapezoids of colour.
- Relics need detail finer than a pixel at tile size, dark bodies, thin white highlights and light from inside.
- Rebuild the art: relics.py for each shape at 640, then grade.py, then bake.py, into prototype/art.
