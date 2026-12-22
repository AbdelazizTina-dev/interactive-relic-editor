/**
 * Draws made-up pictures of the game's three screens that list a whole build, with the right answer for each.
 * Places and sizes are measured on real screens (a 2000 pixel wide picture is the unit). No game artwork is used.
 */
export const SCREENS = {
  ritual: { x: 152, icon: 118, y: 458, step: 62.5, block: 204, wrap: 560 },
  preset: { x: 1000, icon: 966, y: 199, step: 62.5, block: 254, wrap: 520, art: [835, 185, 106, 120] },
  status: { x: 907, icon: 862, y: 361, step: 58.5, block: 214.5, wrap: 640, art: [721, 344, 124, 141], labels: true },
}

/** A small seeded random number generator, so that every run draws the same pictures. */
export function dice(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, pick: (list) => list[(next() * list.length) | 0], chance: (p) => next() < p }
}

const SHAPES = ['briar', 'bud', 'coil', 'twin']
const TINTS = ['red', 'blue', 'yellow', 'green']

/** Six relics with random effects. Slots 0 to 2 are normal, 3 to 5 deep. */
export function build(d, core) {
  const all = [...core.EFFECTS.values()].filter((f) => f.known && f.pools)
  const normal = all.filter((f) => !f.curse && f.pools & 0b00011)
  const deep = all.filter((f) => !f.curse && f.pools & 0b11100)
  const curses = all.filter((f) => f.curse)
  const hero = d.pick(core.HEROES)
  return [0, 1, 2, 3, 4, 5].map((slot) => {
    const isDeep = slot > 2
    const count = d.pick([1, 2, 3, 3, 3, 3])
    const effects = []
    while (effects.length < count) {
      const f = d.pick(isDeep ? deep : normal)
      if (!effects.some((e) => e.name === f.name || (f.group >= 0 && e.group === f.group))) effects.push(f)
    }
    const color = (d.next() * 4) | 0
    return {
      slot,
      color,
      art: `${d.pick(SHAPES)}-${TINTS[color]}${isDeep ? '-deep' : ''}`,
      effects: effects.map((f) => f.name),
      curses: effects.map((f) => (isDeep && core.canCarryCurse(f.id) && d.chance(f.needsCurse ? 1 : 0.35) ? d.pick(curses).name : '')),
      // Effects that belong to another Nightfarer are dimmed.
      dim: effects.map((f) => /^\[/.test(f.name) && !f.name.startsWith(`[${hero}]`)),
    }
  })
}

const text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** One page of a screen, 2000 by 1125 units, as HTML. `page` 0 shows slots 1 to 3, page 1 slots 4 to 6. */
export function screen(kind, relics, page, { d, scene = 0, base = '' }) {
  const s = SCREENS[kind]
  const out = []
  const put = (x, y, html, style = '') => out.push(`<div style="left:${x}px;top:${y}px;${style}">${html}</div>`)
  const head = kind === 'ritual' ? 'Relic Rites' : kind === 'preset' ? 'All Presets' : page ? 'Depths Relics' : 'Relics'
  put(kind === 'status' ? 697 : kind === 'preset' ? 66 : 146, kind === 'status' ? 258 : kind === 'preset' ? 118 : 48, head, 'font-size:28px')
  if (kind === 'ritual') {
    put(966, 175, 'All Relics', 'font-size:24px')
    put(1540, 175, 'Order Found', 'font-size:24px')
    put(118, 260, `Slot ${page * 3 + 1}`, 'font-size:24px')
    relics.forEach((r, i) => put(118 + i * 106.5, 298, `<img src="${base}${r.art}.webp" width=96 height=96>`))
    for (let i = 0; i < 40; i++) put(966 + (i % 8) * 114.6, 220 + ((i / 8) | 0) * 110.3, `<img src="${base}${d.pick(SHAPES)}-${d.pick(TINTS)}.webp" width=96 height=96>`)
    put(1695, 764, '873 / 873', 'font-size:28px')
  }
  if (kind === 'preset')
    for (let i = 0; i < 5; i++) {
      put(541, 196 + i * 156, `2025/09/${10 + i}&nbsp; 1${i}:2${i}:0${i}`, 'font-size:24px')
      relics.forEach((r, k) => put(162 + k * 104, 232 + i * 156, `<img src="${base}${r.art}.webp" width=93 height=93>`))
    }
  put(90, 1043, ':Select &nbsp; :Back &nbsp; :Remove &nbsp; :Detailed view &nbsp; :Change vessel', 'font-size:24px')
  relics.slice(page * 3, page * 3 + 3).forEach((r, b) => {
    const top = s.y + b * s.block
    if (s.art) put(s.art[0], s.art[1] + b * s.block, `<img src="${base}${r.art}.webp" width=${s.art[2]} height=${s.art[3]} style="object-fit:cover;outline:1px solid #8a6aa0">`)
    if (s.labels) put(864, top - 50, `Slot ${r.slot + 1}`, 'font-size:24px')
    for (let i = 0; i < 3; i++) {
      const y = top + i * s.step
      const name = r.effects[i]
      const dim = r.dim?.[i] ? 'opacity:.55;' : ''
      put(s.icon, y - 15, '', `width:26px;height:26px;border:2px solid #b8a77a;background:${d.pick(['#4c4630', '#5a1f1f', '#1d4a55'])};${dim}`)
      if (!name) {
        put(s.x, y - 12, '-', 'font-size:20px')
        continue
      }
      const curse = r.curses[i]
      // Seen on real screens: a curse stands under its effect, or beside it where there is room.
      const beside = curse && kind === 'status' && r.beside?.[i]
      put(s.x, y - 13, `<p style="max-width:${s.wrap}px">${text(name)}${beside ? `<span class=c> | ${text(curse)}</span>` : ''}</p>${curse && !beside ? `<p class=c>&nbsp;| ${text(curse)}</p>` : ''}`, dim)
    }
  })
  const sky = ['#141833,#0d1026 55%,#3a4468', '#2b2f52,#10132c 45%,#3b3f63', '#3a4433,#5b5a3c 50%,#23281e'][scene]
  const marks = Array.from({ length: scene ? 90 : 12 }, () => {
    const light = scene === 2 ? 90 + d.next() * 90 : 60 + d.next() * 60
    return `<i style="left:${d.next() * 2000}px;top:${d.next() * 1125}px;width:${10 + d.next() * 240}px;height:${4 + d.next() * 90}px;transform:rotate(${d.next() * 180}deg);background:rgba(${light},${light * 0.95},${light * 0.8},${0.08 + d.next() * 0.3})"></i>`
  }).join('')
  return `<section style="background:linear-gradient(${sky})">${marks}${out.join('')}</section>`
}

export const STYLE = `*{margin:0;box-sizing:border-box}body{background:#000}
section{position:relative;width:2000px;height:1125px;overflow:hidden;color:#e6e3da;font:21px/23px 'EB Garamond';text-shadow:0 1px 3px #000}
section>div{position:absolute;white-space:nowrap}section p{width:max-content;white-space:normal}section i{position:absolute;border-radius:40%}
.c{color:#8fb4dc}`
