/* Relics, vessels and textures are our own 3D renders and generated noise (public/art). Crests, slot
   lights and small icons are drawn here. No game artwork is used. */
import { memo } from 'react'
import { iconOf } from '../core'
import type { Relic } from '../core'
import { crests } from './crests'
import { sizeOf } from './effects'
import icons from './relic-art.json'

const PX = 320
const U = PX / 120
type Ctx = CanvasRenderingContext2D
type Rgb = [number, number, number]
const rng = (seed: number) => () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647
const HUE: Rgb[] = [[255, 38, 34], [52, 150, 255], [255, 186, 40], [40, 214, 160], [205, 218, 245]] // prettier-ignore
const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${r},${g},${b},${a})`
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => Math.round(v + (b[i]! - v) * t)) as Rgb

export const file = (name: string) => `${import.meta.env.BASE_URL}art/${name}.webp`

const drawn: Record<string, string> = {}
function sprite(key: string, draw: (g: Ctx) => void) {
  if (drawn[key]) return drawn[key]
  const c = document.createElement('canvas')
  c.width = c.height = PX
  const g = c.getContext('2d')!
  g.scale(U, U)
  g.lineCap = g.lineJoin = 'round'
  draw(g)
  return (drawn[key] = c.toDataURL('image/webp', 0.92))
}
function glow(g: Ctx, x: number, y: number, r: number, col: Rgb, a: number) {
  const f = g.createRadialGradient(x, y, 0, x, y, r)
  f.addColorStop(0, rgba(col, a))
  f.addColorStop(0.45, rgba(col, a * 0.35))
  f.addColorStop(1, rgba(col, 0))
  g.fillStyle = f
  g.fillRect(x - r, y - r, r * 2, r * 2)
}

/* ---------- relics ---------- */
const HUES = ['red', 'blue', 'yellow', 'green']
const pictures = icons as Record<string, string>
/** The picture for a relic: by the game's icon number where we have drawn one, else by size and color. */
export function relicPicture(r: Relic): string {
  const n = sizeOf(r)
  if (!n) return file(r.deep ? 'empty-deep' : 'empty')
  const icon = iconOf(r.itemId)
  const own = pictures[`${icon}-${r.color}`] ?? pictures[icon] ?? (icon ? pictures.default : undefined)
  if (own) return `${import.meta.env.BASE_URL}art/${own}`
  const shape = ['', r.itemId % 4 ? 'seed' : 'cluster', 'egg', r.itemId % 2 ? 'swirl' : 'shard'][n]
  return file(`${shape}-${HUES[r.color]}${r.deep ? '-deep' : ''}`)
}
export const Gem = memo(({ r }: { r: Relic }) => <img className="gem" src={relicPicture(r)} alt="" draggable={false} decoding="async" />)
/** The violet frame marks relics with two or three effects, as in the game. */
export const frame = (r: Relic) => (sizeOf(r) > 1 ? 'violet' : 'teal')

/** A picture with a relic in it: copying a build from a screenshot. */
export const Picture = () => (
  <svg className="picture" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4" />
    <path d="m12 7 4.2 5-4.2 5-4.2-5zM7.8 12h8.4" />
  </svg>
)

/** Two links of a chain: a build as a link. */
export const Chain = () => (
  <svg className="picture" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.6 1.6M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.6-1.6" />
  </svg>
)

/* ---------- slots and vessels ---------- */
/** The light a slot gives off: a low, ragged fire in the slot's color. Color 4 takes any relic. */
const poolPicture = (c: number) =>
  sprite('pool' + c, (g) => {
    const rand = rng(41 + c)
    const col = HUE[c]!
    const fire = (n: number, spread: number, tall: number, a: number) => {
      for (let i = 0; i < n; i++) {
        const t = rand() * 6.283, d = Math.sqrt(rand()), x = 60 + Math.cos(t) * spread * d, y = 101 + Math.sin(t) * 8.5 * d // prettier-ignore
        const h = (1.5 + rand() * rand() * tall) * (1.2 - d * 0.75)
        const hot = rand()
        g.strokeStyle = rgba(hot > 0.86 ? mix(col, [255, 255, 255], 0.55) : mix(col, [0, 0, 0], rand() * 0.55), a * (0.35 + rand() * 0.65))
        g.lineWidth = 0.25 + rand() * 0.75
        g.beginPath()
        g.moveTo(x, y)
        g.quadraticCurveTo(x + (rand() - 0.5) * 5, y - h * 0.5, x + (rand() - 0.5) * 9, y - h)
        g.stroke()
      }
    }
    const flat = (y: number, k: number, r: number, color: Rgb, a: number) => {
      g.save()
      g.translate(60, y)
      g.scale(1, k)
      glow(g, 0, 0, r, color, a)
      g.restore()
    }
    flat(102, 0.2, 58, [0, 0, 0], 0.9)
    g.globalCompositeOperation = 'lighter'
    flat(101, 0.24, 56, col, 0.85)
    flat(96, 0.5, 50, col, 0.2)
    fire(560, 47, 20, 0.6)
    fire(200, 42, 34, 0.3)
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rgba(mix(col, [255, 255, 255], 0.4), 0.25 + rand() * 0.55)
      g.beginPath()
      g.arc(18 + rand() * 84, 92 - rand() * rand() * 44, 0.25 + rand() * 0.55, 0, 7)
      g.fill()
    }
  })
export const Pool = memo(({ c }: { c: number }) => <img className="pool" alt="" draggable={false} src={poolPicture(c)} />)
export const VesselArt = memo(({ name }: { name: string }) => (
  <img className="vessel" src={file(/Goblet/.test(name) ? 'goblet' : /Chalice/.test(name) ? 'chalice' : /Grail/.test(name) ? 'grail' : 'urn')} alt="" draggable={false} />
))

/* ---------- crests and icons ---------- */
const crestPicture = (h: string) =>
  sprite('crest' + h, (g) => {
    const rand = rng(97 + h.length * 31)
    g.scale(2.5, 2.5)
    g.fillStyle = g.strokeStyle = '#fff'
    crests[h]!(g)
    g.setTransform(U, 0, 0, U, 0, 0)
    g.globalCompositeOperation = 'source-atop'
    const f = g.createLinearGradient(20, 0, 96, 120)
    f.addColorStop(0, '#eaf1ff')
    f.addColorStop(0.5, '#bccdf5')
    f.addColorStop(1, '#8ea6e0')
    g.fillStyle = f
    g.fillRect(0, 0, 120, 120)
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rand() < 0.55 ? `rgba(70,92,160,${rand() * 0.3})` : `rgba(255,255,255,${rand() * 0.4})`
      g.beginPath()
      g.ellipse(rand() * 120, rand() * 120, 0.5 + rand() * 4, 0.4 + rand() * 1.6, rand() * 3, 0, 7)
      g.fill()
    }
    g.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(0,0,0,${0.3 + rand() * 0.6})`
      g.beginPath()
      g.arc(rand() * 120, rand() * 120, 0.2 + rand() * 0.8, 0, 7)
      g.fill()
    }
  })
export const Crest = memo(({ hero }: { hero: string }) => <img className="crest" alt="" draggable={false} src={crestPicture(hero)} />)

const KINDS: Record<string, string> = {
  Nightfarer: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21q1-8 8-8t8 8z', 'Starting items': 'M8 4h8l-2 4q6 4 5 10-1 3-7 3t-7-3q-1-6 5-10z', Weapons: 'M20 3l-1 5-9 9 2 2-2 2-3-3-3 3-1-1 3-3-3-3 2-2 2 2 9-9z',
  Attributes: 'M12 3l2.5 6 6.5.5-5 4 1.5 6.5-5.5-3.5L6.5 20 8 13.5l-5-4L9.5 9z', Spells: 'M12 2q1 7 8 10-7 3-8 10-1-7-8-10 7-3 8-10z', Defense: 'M12 3l8 3q0 11-8 15-8-4-8-15z', Attack: 'M4 4l5 1 11 11-3 3L6 8 5 9zM20 4l-1 5-4 4-3-3 4-4zM8 14l3 3-4 4-3-3z',
  Exploration: 'M12 2a7 7 0 0 1 7 7q0 5-7 13Q5 14 5 9a7 7 0 0 1 7-7zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', Curses: 'M12 3q8 0 8 8 0 4-3 6v4H7v-4q-3-2-3-6 0-8 8-8zM8.5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'
}
/** The small square beside an effect, one drawing per kind. */
export const Badge = memo(({ kind }: { kind: string }) => (
  <span className={`badge${kind === 'Curses' ? ' cursed' : ''}`}>
    {kind && (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d={KINDS[kind]} />
      </svg>
    )}
  </span>
))
export const Goblet = () => (
  <svg className="goblet" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 3h18v3h-2q0 7-5 8v3l5 3v2H5v-2l5-3v-3Q5 13 5 6H3z" />
  </svg>
)
/** The broken diamond that marks an illegal relic. */
export const Broken = () => (
  <svg className="mark" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 1l4 4-3 4 3 3-4 7-9-9zM13 3.5L19 10l-6.5 6.5L15.5 12l-3-3z" />
  </svg>
)
export const Star = () => (
  <svg className="star" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M10 1l2 7 7 2-7 2-2 7-2-7-7-2 7-2z" />
  </svg>
)

/** Fetches the pictures of these relics when the browser has time, so that nothing pops in while scrolling. */
export function preloadArt(relics: Relic[]) {
  const all = [...new Set(relics.map(relicPicture))]
  const next = () => {
    for (const src of all.splice(0, 6)) new Image().src = src
    if (all.length) setTimeout(next, 120)
  }
  setTimeout(next, 600)
}
