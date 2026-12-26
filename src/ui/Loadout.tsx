import { EFFECTS, HEROES, relicName, VESSELS } from '../core'
import type { Relic } from '../core'
import { editLine, focusRelic, go, toggleMid, turn, switchVessel, want } from './actions'
import { Broken, Chain, Crest, frame, Goblet, Pool, VesselArt } from './art'
import { Detail, FxBadge, Key, Nest } from './bits'
import { faults, isBad, nameOf, wordsOf, worksFor } from './effects'
import { Focus } from './Focus'
import { Library } from './Library'
import { colorWord, relicOf, slotsOf, vesselOf } from './loadouts'
import { Presets } from './Presets'
import { set, use, useChar } from './store'
import { Tray } from './Tray'

export function Loadout() {
  const hero = use((s) => s.hero)
  const relic = use((s) => s.relic)
  const slot = use((s) => s.slot)
  const c = useChar()
  const r = relicOf(c, relic)
  const library = slot !== null && r
  return (
    <section className="loadout">
      <Stage key={hero} />
      <aside className={`side ${library ? 'library' : 'tray'}`} id="side" key={library ? 'library' : 'tray'}>
        {library ? <Library r={r} slot={slot} /> : <Tray />}
      </aside>
    </section>
  )
}

function Stage() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const relic = use((s) => s.relic)
  const looked = use((s) => s.look)
  const wanted = use((s) => s.want)
  const mid = use((s) => s.mid)
  const h = c.heroes[hero]!
  const l = slotsOf(h)
  const r = relicOf(c, relic)
  const shown = r ?? relicOf(c, looked) ?? relicOf(c, l.find(Boolean) ?? 0)
  const at = r ? l.indexOf(r.handle) : (wanted ?? (shown ? l.indexOf(shown.handle) : 0))
  const rows = !r && mid === 'detail'
  return (
    <div className="stage" id="stage">
      <div className="band">
        <button className="key" aria-label="Previous Nightfarer" onClick={() => turn(-1)}>
          Q
        </button>
        <div className="crests" role="group" aria-label="Switch Nightfarer">
          {HEROES.map((name, i) => (
            <button key={name} data-hero={i} aria-label={name} aria-current={i === hero || undefined} onClick={() => go('loadout', { hero: i, mid })}>
              <Crest hero={name} />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <button className="key" aria-label="Next Nightfarer" onClick={() => turn(1)}>
          E
        </button>
      </div>
      {rows ? (
        <div className="over">
          <VesselButton />
          <ShareButton />
        </div>
      ) : (
        <>
          <h2 className="slotname">{at < 0 ? 'Not equipped' : `Slot ${at + 1}`}</h2>
          <ul className="slots">
            {l.map((id, s) => {
              const x = relicOf(c, id)
              const on = x && x === shown && wanted === null
              return (
                <li key={s} className={`tile slot${x ? ' ' + frame(x) : ''}${wanted === s ? ' want' : ''}${on ? ' on' : ''}`} data-eq={s} onPointerEnter={() => id && set({ look: id })}>
                  <SlotButton s={s} x={x} />
                </li>
              )
            })}
          </ul>
          <div className="under">
            <VesselButton />
            <ShareButton />
          </div>
        </>
      )}
      {r ? (
        <Focus r={r} at={at} />
      ) : (
        <>
          <div className={`middle${rows ? ' all' : ''}`}>{mid === 'vessels' ? <Vessels /> : rows ? <Rows /> : mid === 'presets' ? <Presets /> : null}</div>
          {!rows && mid !== 'presets' && <Detail r={shown} />}
        </>
      )}
    </div>
  )
}

function Vessels() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const now = c.heroes[hero]!
  return (
    <div className="vessels" role="group" aria-label="Vessels">
      {[...VESSELS.values()]
        .filter((x) => now.loadouts[x.id] && (x.hero === hero || x.hero === null))
        .map((x) => {
          const owned = c.vessels.includes(x.id) || x.id === now.vessel
          return (
            <button key={x.id} aria-pressed={x.id === now.vessel} disabled={!owned} onClick={() => switchVessel(x.id)}>
              <b>
                {x.name}
                {!owned && <small> (not unlocked)</small>}
              </b>
              <span>
                <VesselArt name={x.name} />
                {x.slots.map((color, i) => {
                  const r = relicOf(c, slotsOf(now, x.id)[i]!)
                  return (
                    <i key={i} className={i === 3 ? 'gap' : ''}>
                      <Pool c={color} />
                      {r && <u />}
                    </i>
                  )
                })}
              </span>
            </button>
          )
        })}
    </div>
  )
}

/** One place of the vessel. Without a relic it shows the light of the color it takes. */
function SlotButton({ s, x }: { s: number; x: Relic | undefined }) {
  const c = useChar()
  const hero = use((st) => st.hero)
  const relic = use((st) => st.relic)
  const color = vesselOf(c.heroes[hero]!).slots[s]!
  const id = x?.handle ?? 0
  return (
    <button
      className="main"
      data-testid="loadout-slot"
      aria-label={`Slot ${s + 1}: ${x ? `${relicName(x)}, edit` : `empty, takes ${colorWord(color)}${s > 2 ? ', deep' : ''}`}`}
      title={x && [relicName(x), ...x.effects.flatMap((e, i) => (e ? [nameOf(e) + (x.curses[i] ? ` (${nameOf(x.curses[i])})` : '')] : []))].join('\n')}
      onFocus={() => id && set({ look: id })}
      onClick={() => (id ? focusRelic(relic === id ? 0 : id) : want(s))}
    >
      <Pool c={color} />
      {x && <Nest key={id} r={x} />}
      {x && isBad(c, x) && <Broken />}
    </button>
  )
}

function VesselButton() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const mid = use((s) => s.mid)
  return (
    <button aria-expanded={mid === 'vessels'} onClick={() => toggleMid('vessels')}>
      <Key>↓</Key>
      <Goblet />
      <span>{vesselOf(c.heroes[hero]!).name}</span>
    </button>
  )
}

function ShareButton() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const h = c.heroes[hero]!
  const slots = slotsOf(h)
  return (
    <button data-do="share" disabled={!slots.some(Boolean)} title="Make a link that shows this build" onClick={() => set({ dialog: { kind: 'share', hero, vessel: vesselOf(h).id, slots } })}>
      <Chain />
      Share build
    </button>
  )
}

/** Detailed view: the six slots become rows, each relic beside what it does. Every line opens at its own place. */
function Rows() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const wanted = use((s) => s.want)
  const h = c.heroes[hero]!
  const v = vesselOf(h)
  return (
    <ul className="rows">
      {slotsOf(h).map((id, s) => {
        const x = relicOf(c, id)
        return (
          <li key={s} className={`row${x?.curses.some(Boolean) ? ' cursed' : ''}`} data-eq={s}>
            <i>{s + 1}</i>
            <div className={`tile slot${x ? ' ' + frame(x) : ''}${wanted === s ? ' want' : ''}`}>
              <SlotButton s={s} x={x} />
            </div>
            <div className="does">
              {x?.effects.some(Boolean) ? (
                x.effects.map((e, i) => e > 0 && <Line key={i} r={x} i={i} hero={hero} />)
              ) : (
                <button className="line" onClick={() => (x ? editLine(id, 0) : want(s))}>
                  <span className="dim">{x ? 'No effects yet' : `Empty, takes ${colorWord(v.slots[s]!)}${s > 2 ? ', deep' : ''}`}</span>
                </button>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function Line({ r, i, hero }: { r: Relic; i: number; hero: number }) {
  const id = r.effects[i]!
  const curse = r.curses[i]!
  const { text, tier } = wordsOf(id, hero)
  const idle = !worksFor(id, hero)
  const c = useChar()
  const wrong = isBad(c, r) ? faults(c, r).find((f) => f.kind !== 'unknown' && f.slots.includes(i)) : undefined
  return (
    <div className="pair">
      <button className={`line${idle ? ' idle' : ''}${wrong ? ' bad' : ''}`} aria-label={`${nameOf(id)}${wrong ? ', illegal' : ''}, change`} title={wrong ? wrong.text : idle ? `Does nothing for ${HEROES[hero]}` : undefined} onClick={() => editLine(r.handle, i)}>
        {wrong ? <Broken /> : <FxBadge id={id} />}
        <span>
          {text}
          {tier && <b> {tier}</b>}
        </span>
      </button>
      {curse ? (
        <button className="line curse" aria-label={`${nameOf(curse)}, change`} onClick={() => editLine(r.handle, i + 3)}>
          {nameOf(curse)}
        </button>
      ) : r.deep && EFFECTS.get(id)?.needsCurse ? (
        <button className="line needs" onClick={() => editLine(r.handle, i + 3)}>
          Needs a curse
        </button>
      ) : null}
    </div>
  )
}
