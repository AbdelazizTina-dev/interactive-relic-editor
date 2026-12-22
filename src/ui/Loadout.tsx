import { COLORS, HEROES, relicName, VESSELS } from '../core'
import { focusRelic, go, toggleMid, turn, switchVessel, want } from './actions'
import { Broken, Crest, frame, Goblet, Pool, VesselArt } from './art'
import { Detail, EffectLines, Flag, Key, Nest } from './bits'
import { isBad } from './effects'
import { Focus } from './Focus'
import { Library } from './Library'
import { colorWord, relicOf, slotsOf } from './loadouts'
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
  const v = VESSELS.get(h.vessel)!
  const l = slotsOf(h)
  const r = relicOf(c, relic)
  const shown = r ?? relicOf(c, looked) ?? relicOf(c, l.find(Boolean) ?? 0)
  const at = r ? l.indexOf(r.handle) : (wanted ?? (shown ? l.indexOf(shown.handle) : 0))
  return (
    <div className="stage" id="stage">
      <div className="band">
        <button className="key" aria-label="Previous Nightfarer" onClick={() => turn(-1)}>
          Q
        </button>
        <div className="crests" role="group" aria-label="Switch Nightfarer">
          {HEROES.map((name, i) => (
            <button key={name} data-hero={i} aria-label={name} aria-current={i === hero || undefined} onClick={() => go('loadout', { hero: i })}>
              <Crest hero={name} />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <button className="key" aria-label="Next Nightfarer" onClick={() => turn(1)}>
          E
        </button>
      </div>
      <h2 className="slotname">{at < 0 ? 'Not equipped' : `Slot ${at + 1}`}</h2>
      <ul className="slots">
        {l.map((id, s) => {
          const x = relicOf(c, id)
          const color = v.slots[s]!
          const on = x && x === shown && wanted === null
          return (
            <li key={s} className={`tile slot${x ? ' ' + frame(x) : ''}${wanted === s ? ' want' : ''}${on ? ' on' : ''}`} data-eq={s} onPointerEnter={() => id && set({ look: id })}>
              <button
                className="main"
                data-testid="loadout-slot"
                aria-label={`Slot ${s + 1}: ${x ? `${relicName(x)}, edit` : `empty, takes ${colorWord(color)}${s > 2 ? ', deep' : ''}`}`}
                onFocus={() => id && set({ look: id })}
                onClick={() => (id ? focusRelic(relic === id ? 0 : id) : want(s))}
              >
                <Pool c={color} />
                {x && <Nest key={id} r={x} />}
                {x && isBad(x) && <Broken />}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="under">
        <button aria-expanded={mid === 'vessels'} onClick={() => toggleMid('vessels')}>
          <Key>↓</Key>
          <Goblet />
          <span>{v.name}</span>
        </button>
      </div>
      {r ? (
        <Focus r={r} at={at} />
      ) : (
        <>
          <div className="middle">{mid === 'vessels' ? <Vessels /> : mid === 'detail' ? <Overview /> : mid === 'presets' ? <Presets /> : null}</div>
          {mid !== 'detail' && mid !== 'presets' && <Detail r={shown} />}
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

/** Detailed view: what all six relics do, side by side. */
function Overview() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const h = c.heroes[hero]!
  const v = VESSELS.get(h.vessel)!
  return (
    <ul className="overview">
      {slotsOf(h).map((id, s) => {
        const x = relicOf(c, id)
        const color = v.slots[s]!
        return (
          <li key={s}>
            <button onClick={() => (x ? focusRelic(id) : want(s))}>
              {x ? (
                <>
                  <b>{relicName(x)}</b>
                  <Flag r={x} />
                  <span className="lines">
                    <EffectLines r={x} span />
                  </span>
                </>
              ) : (
                <>
                  <b className="dim">Empty slot</b>
                  <span className="hint">Takes {color === 4 ? 'any color' : `a ${COLORS[color].toLowerCase()} relic`}. Select to fill it.</span>
                </>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
