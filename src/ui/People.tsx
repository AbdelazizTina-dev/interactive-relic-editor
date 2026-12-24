import { useEffect, useState } from 'react'
import { HEROES, MAX_MURKS, MAX_SIGS, VESSELS } from '../core'
import { go, pickCharacter, setMoney } from './actions'
import { Broken, Crest, Pool } from './art'
import { Nest } from './bits'
import { isBad } from './effects'
import { plural, relicOf, slotsOf } from './loadouts'
import { get, set, use, useChar } from './store'

function Money({ label, value, max, onSet }: { label: string; value: number; max: number; onSet: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const n = Math.min(max, Math.round(Number(text.replace(/[\s,.]/g, ''))))
    if (text.trim() && n >= 0) onSet(n)
    setText(String(text.trim() && n >= 0 ? n : value))
  }
  return (
    <label className="money">
      {label}
      <input inputMode="numeric" value={text} size={Math.max(4, text.length)} onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  )
}

export function People() {
  const c = useChar()
  const file = use((s) => s.file)!
  const char = use((s) => s.char)
  useEffect(() => {
    const files = get().waiting
    if (files.length) set({ waiting: [], dialog: { kind: 'shot', files } })
  }, [])
  return (
    <section className="people">
      <div className="head">
        {file.characters.length > 1 ? (
          <div className="names" role="group" aria-label="Characters in this save">
            {file.characters.map((x) => (
              <button key={x.slot} data-testid="character-choice" aria-pressed={x.slot === char} onClick={() => pickCharacter(x.slot)}>
                {x.name}
              </button>
            ))}
          </div>
        ) : (
          <b data-testid="character-choice">{c.name}</b>
        )}
        <Money label="Murk" value={c.murks} max={MAX_MURKS} onSet={(murks) => setMoney({ murks })} />
        <Money label="Sovereign Sigils" value={c.sigs} max={MAX_SIGS} onSet={(sigs) => setMoney({ sigs })} />
        <span>{plural(c.relics.length, 'relic')}</span>
        {!file.save && <span className="sample">Sample data</span>}
      </div>
      <ul>
        {HEROES.map((name, i) => {
          const h = c.heroes[i]!
          const v = VESSELS.get(h.vessel)
          const l = slotsOf(h).map((id) => relicOf(c, id))
          const bad = l.filter((r) => r && isBad(c, r)).length
          const dot = (s: number) =>
            l[s] ? (
              <Nest key={s} r={l[s]} />
            ) : (
              <span key={s} className="nest">
                <Pool c={v?.slots[s] ?? 4} />
              </span>
            )
          return (
            <li key={name}>
              <button data-hero={i} onClick={() => go('loadout', { hero: i })}>
                <span className="crestbox">
                  <Crest hero={name} />
                </span>
                <span className="who">
                  <b>{name}</b>
                  <span>{v?.name ?? 'No vessel'}</span>
                  {bad > 0 && (
                    <span className="flag">
                      <Broken />
                      <i>{plural(bad, 'illegal relic')}</i>
                    </span>
                  )}
                </span>
                <span className="six">
                  <span>{[0, 1, 2].map(dot)}</span>
                  <span className="d">{[3, 4, 5].map(dot)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
