import { useState } from 'react'
import { exportLoadouts, HEROES, MAX_PRESET_NAME, VESSELS } from '../core'
import { deletePreset, download, renamePreset, savePreset, say, updatePreset, equipPreset } from './actions'
import { Broken, frame, Gem, Pool } from './art'
import { OpenText } from './bits'
import { isBad } from './effects'
import { relicOf, slotsOf } from './loadouts'
import { charOf, get, set, use, useChar } from './store'

/** This Nightfarer's saved loadouts, as the game keeps them. */
export function Presets() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const h = c.heroes[hero]!
  const now = slotsOf(h)
  const [name, setName] = useState('')
  const [problem, setProblem] = useState('')
  const [renaming, setRenaming] = useState<number | null>(null)
  return (
    <div className="presets">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const p = savePreset(name)
          setProblem(p)
          if (!p) setName('')
        }}
      >
        <input value={name} maxLength={MAX_PRESET_NAME} placeholder="Name this loadout" aria-label="Preset name" onChange={(e) => (setName(e.target.value), setProblem(''))} />
        <button>Save as preset</button>
      </form>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <ul>
        {h.presets.map((p) => {
          const v = VESSELS.get(p.vessel)
          const on = p.vessel === h.vessel && p.slots.every((x, i) => x === now[i])
          const relics = p.slots.map((id) => relicOf(c, id))
          return (
            <li key={p.key} aria-current={on || undefined}>
              <div className="which">
                {renaming === p.key ? (
                  <input
                    autoFocus
                    defaultValue={p.name}
                    maxLength={MAX_PRESET_NAME}
                    aria-label="New name"
                    onBlur={(e) => (renamePreset(p.key, e.target.value), setRenaming(null))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') (e.stopPropagation(), setRenaming(null))
                    }}
                  />
                ) : (
                  <b>{p.name || 'Unnamed'}</b>
                )}
                <span>
                  {v?.name ?? 'Unknown vessel'}
                  {relics.some((r) => r && isBad(c, r)) && <Broken />}
                </span>
              </div>
              <span className="mini" aria-hidden="true">
                {relics.map((r, i) => (
                  <span key={i} className={`tile ${r ? frame(r) : ''}`}>
                    {r ? <Gem r={r} /> : <Pool c={v?.slots[i] ?? 4} />}
                  </span>
                ))}
              </span>
              <div className="acts">
                {on ? <span className="dim">In use</span> : <button onClick={() => equipPreset(p.key)}>Equip</button>}
                {!on && (
                  <button title="Store the loadout above in this preset" onClick={() => updatePreset(p.key)}>
                    Overwrite
                  </button>
                )}
                <button onClick={() => set({ dialog: { kind: 'share', hero, vessel: p.vessel, slots: p.slots } })}>Share</button>
                <button onClick={() => setRenaming(p.key)}>Rename</button>
                <button onClick={() => deletePreset(p.key)}>Delete</button>
              </div>
            </li>
          )
        })}
      </ul>
      {!h.presets.length && <p className="dim">No presets for {HEROES[hero]} yet. Save the loadout above to switch back to it later.</p>}
      <div className="acts share">
        <span className="dim">All of {HEROES[hero]}’s vessels and presets as a file:</span>
        <button onClick={() => download(`${HEROES[hero]!.toLowerCase()}-loadouts.json`, exportLoadouts(charOf(get()), hero), 'application/json')}>Export</button>
        <OpenText accept=".json,application/json" label="Import" onText={(text, file) => (text ? set({ dialog: { kind: 'loadouts', text, name: file } }) : say('That file is empty.'))} />
      </div>
    </div>
  )
}
