/* The build the guide shows, as if it had just been read. Drawn by us: no picture of the game is used. */
import { PICKABLE_EFFECTS } from '../core'
import type { Color } from '../core'
import { nothing } from '../shot/parse'
import type { Line, Read, ShotRelic } from '../shot/parse'

const line = (name: string, sure = true): Read => ({ id: PICKABLE_EFFECTS.find((f) => f.name === name)?.id ?? 0, sure, text: name, line: { text: name, x: 0, y: 0, h: 20 } })
const relic = (slot: number, color: Color, ...lines: Read[]): ShotRelic => ({
  slot, color, deep: false, unique: 0, at: null, guessed: false, curses: [nothing(), nothing(), nothing()],
  effects: [lines[0] ?? nothing(), lines[1] ?? nothing(), lines[2] ?? nothing()],
}) // prettier-ignore

export const EXAMPLE: ShotRelic[] = [
  relic(0, 0, line('Vigor +3'), line('Improved Initial Standard Attack', false), line('Strength +2')),
  relic(1, 3, line('Dexterity +1'), line('Ultimate Art Auto Charge +2')),
  relic(2, 2, line('Improved Sleep Resistance +1')),
]

/** The strips of the picture the lines were read from. The unsure one is smeared. */
export function exampleCuts(): Map<Line, string> {
  const cuts = new Map<Line, string>()
  for (const e of EXAMPLE.flatMap((r) => r.effects)) {
    if (!e.line) continue
    const c = document.createElement('canvas')
    c.width = 880
    c.height = 56
    const g = c.getContext('2d')!
    const night = g.createLinearGradient(0, 0, 880, 56)
    night.addColorStop(0, '#1d1c36')
    night.addColorStop(0.6, '#2b2b50')
    night.addColorStop(1, '#17161f')
    g.fillStyle = night
    g.fillRect(0, 0, 880, 56)
    g.font = '500 30px "EB Garamond", serif'
    for (const [dx, a] of e.sure ? [[0, 1]] : [[-3, 0.35], [0, 0.4], [3, 0.35], [6, 0.2]]) { // prettier-ignore
      g.fillStyle = `rgba(226,226,240,${a})`
      g.fillText(e.text, 24 + dx!, 38)
    }
    cuts.set(e.line, c.toDataURL('image/png'))
  }
  return cuts
}
