import { useEffect, useMemo, useRef, useState } from 'react'
import { COLORS, HEROES, parseLoadouts, relicName, SaveError, UNIQUE_RELICS, VESSELS } from '../core'
import type { Color, Relic, Slots, UniqueRelic } from '../core'
import { addUnique, deleteRelics, importLoadouts, markWritten, newRelic, putBack, saveFile } from './actions'
import { Broken, Gem } from './art'
import { EffectLines, Flag, Modal } from './bits'
import { isBad, issuesOf, nameOf } from './effects'
import { compare, plural, relicOf, usesOf } from './loadouts'
import { gameName, kindOf, KINDS } from './names'
import type { Kind } from './names'
import { ShotDialog } from './Shot'
import { BuildDialog, ShareDialog } from './Share'
import { set, use, useChar } from './store'

export function Dialogs() {
  const d = use((s) => s.dialog)
  if (!d) return null
  if (d.kind === 'save') return <SaveDialog />
  if (d.kind === 'new') return <NewDialog />
  if (d.kind === 'delete') return <DeleteDialog handles={d.handles} />
  if (d.kind === 'shot') return <ShotDialog files={d.files} />
  if (d.kind === 'share') return <ShareDialog hero={d.hero} vessel={d.vessel} slots={d.slots} />
  if (d.kind === 'build') return <BuildDialog build={d.build} />
  return <LoadoutsDialog text={d.text} />
}

const words = (r: Relic) => r.effects.map((id, i) => (id ? nameOf(id) + (r.curses[i] ? ` (${nameOf(r.curses[i]!)})` : '') : '')).filter(Boolean)

/** The two versions of the game keep separate progress, so a file for the other one can cost what is there. */
const Replaces = ({ name, kind }: { name: string; kind: Kind }) => (
  <p className="problem" role="note" data-testid="replaces">
    If the game’s folder already holds an <code>{name}</code>, this one replaces all your progress in {kind === 'co2' ? 'Seamless Co-op' : 'the game without Seamless Co-op'}. Copy that file somewhere safe first.
  </p>
)

function SaveDialog() {
  const file = use((s) => s.file)!
  const docs = use((s) => s.docs)
  const char = use((s) => s.char)
  const safe = use((s) => s.safe)
  const own = kindOf(file.name)
  const [kind, setKind] = useState(own)
  /** Meant for the other version of the game than the one it came from. */
  const swapped = kind !== own
  const name = gameName(file.name, kind)
  const ownName = gameName(file.name)
  const [state, setState] = useState<'' | 'busy' | 'asking' | 'saved' | 'cancelled' | 'started'>('')
  const [made, setMade] = useState<Uint8Array | null>(null)
  const [problem, setProblem] = useState('')
  const [steam, setSteam] = useState(file.save?.steamId ?? '')
  const all = useMemo(() => Object.values(docs).map((d) => ({ d, x: compare(d.original, d.now) })), [docs])
  const dirty = all.filter((a) => a.x.count)
  /** Relics in the opened file that the game does not find. Saving mends them, so it is allowed without a change. */
  const lost = file.save?.characters.reduce((n, c) => n + c.unseen, 0) ?? 0
  const total = dirty.reduce((n, a) => n + a.x.count, 0)
  const still = !total ? '' : safe ? 'Your changes are also kept in this browser, so closing or reloading the page does not lose them.' : 'Do not close or reload this page: your changes are only here.'
  const unfinished = Object.values(docs).flatMap((d) => d.now.relics.filter((r) => !r.effects.some(Boolean) && !d.original.relics.includes(r)))
  const illegal = dirty.reduce((n, a) => n + [...a.x.added, ...a.x.changed.map((c) => c.now)].filter((r) => isBad(a.d.now, r)).length, 0)
  const steamId = file.save?.steamId
  const resign = !!steamId && steam !== steamId
  const badSteam = resign && !/^7656\d{13}$/.test(steam)
  useEffect(() => {
    if (!resign || state === 'saved') return
    const ask = (e: Event) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [resign, state])
  const backupName = ownName.replace(/(\.[^.]*)?$/, `-original-${new Date().toISOString().slice(0, 10)}$1`)
  const [copy, setCopy] = useState('')
  const reason = (e: unknown) => (e instanceof SaveError ? e.message : `The file could not be written (${e instanceof Error ? e.message : String(e)}). Try another folder, such as Documents.`)
  const backup = async () => {
    setCopy('')
    try {
      const how = file.bytes && (await saveFile(backupName, file.bytes))
      setCopy(how === 'saved' ? 'The original is saved too.' : how === 'started' ? 'The original should be in your downloads folder.' : 'The original was not saved.')
    } catch (e) {
      setCopy(reason(e))
    }
  }
  const turn = useRef(0)
  /** A save window can answer late, after another one was opened or even another save. Only what still holds is shown. */
  const handOver = async (out: Uint8Array, plain = false) => {
    const mine = ++turn.current
    const before = state
    setProblem('')
    setState('asking')
    try {
      const how = await saveFile(name, out, plain)
      if (how === 'saved') markWritten(file, docs)
      if (how === 'saved' || mine === turn.current) setState(how === 'cancelled' && before === 'saved' ? 'saved' : how)
    } catch (e) {
      if (mine !== turn.current) return
      setProblem(reason(e))
      setState(before === 'saved' ? 'saved' : '')
    }
  }
  const write = async () => {
    setProblem('')
    setState('busy')
    await new Promise((r) => setTimeout(r, 30))
    try {
      const out = await file.save!.write(
        dirty.map((a) => a.d.now),
        resign ? { steamId: steam } : {},
      )
      setMade(out)
      await handOver(out)
    } catch (e) {
      setProblem(reason(e))
      setState('')
    }
  }
  return (
    <Modal title={state === 'asking' ? 'Choose where to save it' : state === 'saved' ? 'Saved' : state === 'started' ? 'Did the file arrive?' : state === 'cancelled' ? 'Not saved yet' : total ? `Save ${plural(total, 'change')}` : swapped ? 'Save a copy' : lost ? 'Repair this save' : 'Nothing changed yet'} className="saving">
      {state === 'asking' ? (
        <div className="steps" role="status">
          <p>
            Save <code>{name}</code> to your Desktop or Documents in the window your browser opened. Browsers may not write into the game’s own folder, so you copy it there afterwards.
          </p>
          <p className="fine">No window? It can hide behind the browser: look with Alt+Tab. If it is gone, download the file instead. {still}</p>
          <div className="acts">
            <button data-testid="save-plain" onClick={() => void handOver(made!, true)}>
              Download instead
            </button>
          </div>
        </div>
      ) : state === 'saved' || state === 'started' || state === 'cancelled' ? (
        <div className="steps" role="status">
          {state === 'saved' && (
            <p>
              Close the game, then copy <code>{name}</code> into the game’s save folder, {swapped ? 'beside the one you opened' : 'in place of the old one'}.
            </p>
          )}
          {state === 'cancelled' && (
            <>
              <p>No file was written. Your changes are still here.</p>
              <p className="fine">Did no window open? Then download the file instead.</p>
            </>
          )}
          {state === 'started' && (
            <>
              <p>
                Look for <code>{name}</code> in your downloads folder. If your browser added a number to the name, remove it. Close the game, then {swapped ? 'put it beside the one you opened' : 'put it in place of the old one'}.
              </p>
              <p className="fine">No file? Your browser is blocking downloads from this page. Allow automatic downloads in the site settings beside the address, then try again. {still}</p>
            </>
          )}
          {(state === 'saved' || state === 'started') && swapped && <Replaces name={name} kind={kind!} />}
          <div className="acts">
            {state === 'started' && (
              <button className="go" data-testid="arrived" onClick={() => (markWritten(file, docs), set({ dialog: null }))}>
                It arrived
              </button>
            )}
            <button className={state === 'cancelled' ? 'go' : ''} data-testid="save-again" onClick={() => void handOver(made!)}>
              {state === 'cancelled' ? 'Save edited file' : 'Save it again'}
            </button>
            {state === 'cancelled' && (
              <button data-testid="save-plain" onClick={() => void handOver(made!, true)}>
                Download instead
              </button>
            )}
            <button data-testid="download-backup" onClick={() => void backup()}>
              Save the original too
            </button>
          </div>
          {problem && (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
          {copy && <p>{copy}</p>}
          <p className="fine">
            The original is your save exactly as you opened it, under the name <code>{backupName}</code>. To go back to it, rename it to <code>{ownName}</code>.
          </p>
        </div>
      ) : (
        <>
          {file.save ? (
            <div className="deed">
              <div className="risk" role="note">
                <Broken />
                <p>
                  <b>Playing online with an edited save can get your account banned.</b> The safest way is to play offline.
                  {illegal > 0 && ` ${plural(illegal, 'relic')} you changed could not exist in the game, which makes it easier to notice.`}
                </p>
              </div>
              {own && (
                <div className="kinds" role="radiogroup" aria-label="Save it for">
                  <span>Save it for</span>
                  {(Object.keys(KINDS) as Kind[]).map((k) => (
                    <label key={k}>
                      <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                      {KINDS[k]} (.{k})
                    </label>
                  ))}
                </div>
              )}
              {lost > 0 && (
                <p data-testid="lost">
                  {plural(lost, 'relic')} in this save {lost === 1 ? 'was' : 'were'} added in a way the game does not notice, so {lost === 1 ? 'it does' : 'they do'} nothing when equipped. Saving repairs that.
                </p>
              )}
              {swapped && <Replaces name={name} kind={kind!} />}
              {unfinished.length > 0 && <p className="problem">{plural(unfinished.length, 'relic')} without any effect. Give each at least one effect, or delete it, before saving.</p>}
              <div className="acts">
                <button className="go" data-testid="download-save" disabled={(!total && !resign && !swapped && !lost) || state === 'busy' || badSteam || unfinished.length > 0} onClick={() => void write()}>
                  {state === 'busy' ? 'Writing and checking…' : swapped ? `Save as ${name}` : 'Save edited file'}
                </button>
                <button data-testid="download-backup" onClick={() => void backup()}>
                  Save the original
                </button>
              </div>
              <p className="fine">Save it to your Desktop or Documents, then copy it into the game’s folder with the game closed. Keep a copy of the original as well, so you can always go back.</p>
              {copy && <p>{copy}</p>}
              {problem && (
                <p className="problem" role="alert">
                  {problem}
                </p>
              )}
              {steamId && (
                <details>
                  <summary>Move this save to another Steam account</summary>
                  <label>
                    Steam ID
                    <input value={steam} inputMode="numeric" maxLength={17} onChange={(e) => setSteam(e.target.value.trim())} />
                  </label>
                  <p className="fine">{badSteam ? 'A Steam ID has 17 digits and starts with 7656.' : 'It is also the name of the folder the save lies in. Leave it as it is if you only want to edit relics.'}</p>
                </details>
              )}
            </div>
          ) : (
            <p>This is the sample save, so there is no file to write. Open your own save to keep your changes.</p>
          )}
          {dirty.map(({ d, x }) => (
            <div key={d.now.slot} className="diff">
              {file.characters.length > 1 && <h3>{d.now.name}</h3>}
              {x.money && (
                <p>
                  {d.original.murks !== d.now.murks && `Murk ${d.original.murks.toLocaleString('en')} to ${d.now.murks.toLocaleString('en')}. `}
                  {d.original.sigs !== d.now.sigs && `Sovereign Sigils ${d.original.sigs.toLocaleString('en')} to ${d.now.sigs.toLocaleString('en')}.`}
                </p>
              )}
              {x.heroes.length > 0 && <p>Loadouts or presets changed for {x.heroes.map((h) => HEROES[h]).join(', ')}.</p>}
              <ul>
                {[...x.changed.map((c) => ({ ...c, is: 'changed' })), ...x.added.map((now) => ({ was: null, now, is: 'New' })), ...x.removed.map((was) => ({ was, now: was, is: 'Deleted' }))].slice(0, 200).map(({ was, now, is }) => {
                  const a = was ? words(was) : []
                  const b = is === 'Deleted' ? [] : words(now)
                  return (
                    <li key={now.handle}>
                      <span className="nest">
                        <Gem r={now} />
                      </span>
                      <div>
                        <b>{relicName(now)}</b>
                        {is !== 'Deleted' && <Flag r={now} />}
                        {b.map((t) => (
                          <p key={t} className={a.includes(t) ? '' : 'add'}>
                            {t}
                          </p>
                        ))}
                        {a
                          .filter((t) => !b.includes(t))
                          .map((t) => (
                            <p key={t} className="gone">
                              <s>{t}</s>
                            </p>
                          ))}
                      </div>
                      {was && d.now.slot === char ? <button onClick={() => putBack(was)}>Put back</button> : <span className="hint">{is === 'changed' ? '' : is}</span>}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </>
      )}
    </Modal>
  )
}

const asRelic = (u: UniqueRelic): Relic => ({ ...u, handle: 0, favorite: false })
function NewDialog() {
  const c = useChar()
  const [deep, setDeep] = useState(false)
  const [q, setQ] = useState('')
  const owned = useMemo(() => new Set(c.relics.map((r) => r.itemId)), [c.relics])
  const found = UNIQUE_RELICS.filter((u) => !q || [u.name, ...u.effects.filter(Boolean).map(nameOf)].join('\n').toLowerCase().includes(q.toLowerCase()))
  return (
    <Modal title="New relic" className="making">
      <div className="depth" role="group" aria-label="Kind">
        <button aria-pressed={!deep} onClick={() => setDeep(false)}>
          Normal
        </button>
        <button aria-pressed={deep} onClick={() => setDeep(true)}>
          Deep, with curses
        </button>
      </div>
      <div className="four">
        {([0, 1, 2, 3] as Color[]).map((k) => (
          <button key={k} onClick={() => newRelic(k, deep)}>
            <Gem r={{ handle: 0, itemId: 0, color: k, deep, effects: [7000000, 7000000, 0], curses: [0, 0, 0], favorite: false }} />
            {COLORS[k]}
          </button>
        ))}
      </div>
      {UNIQUE_RELICS.length > 0 && (
        <details>
          <summary>Unique relics from bosses and shops</summary>
          <p className="fine">The game gives out one of each. Having one you have not earned, or a second copy, is easy to notice online.</p>
          <input type="search" value={q} placeholder="Find by name or effect" aria-label="Find a unique relic" onChange={(e) => setQ(e.target.value)} />
          <ul>
            {found.map((u) => (
              <li key={u.itemId}>
                <span className="nest">
                  <Gem r={asRelic(u)} />
                </span>
                <div>
                  <b>{u.name}</b>
                  <ul>
                    <EffectLines r={asRelic(u)} />
                  </ul>
                </div>
                {owned.has(u.itemId) ? <span className="hint">Owned</span> : <button onClick={() => addUnique(u)}>Add</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Modal>
  )
}

function DeleteDialog({ handles }: { handles: number[] }) {
  const c = useChar()
  const u = usesOf(c)
  const inUse = handles.filter((h) => u.has(h))
  const gone = new Set(handles)
  const lost = c.heroes.flatMap((h) => h.presets.filter((p) => p.slots.every((id) => !id || gone.has(id))).map((p) => p.name))
  return (
    <Modal title={`Delete ${plural(handles.length, 'relic')}?`}>
      <p>{handles.length === 1 ? 'It is in use:' : `${inUse.length} of them are in use:`}</p>
      <ul className="plain">
        {inUse.slice(0, 8).map((h) => {
          const x = u.get(h)!
          return (
            <li key={h}>
              {relicName(relicOf(c, h)!)}: {[...x.heroes.map((i) => HEROES[i]), ...x.presets.map((p) => `preset “${p}”`)].join(', ')}
            </li>
          )
        })}
        {inUse.length > 8 && <li>and {inUse.length - 8} more</li>}
      </ul>
      <p>
        Deleting leaves those slots empty.{lost.length > 0 && ` ${lost.map((n) => `“${n}”`).join(', ')} would have no relics left and goes too.`} You can undo it until you close the save.
      </p>
      <div className="acts">
        <button className="go" onClick={() => deleteRelics(handles)}>
          Delete
        </button>
        <button onClick={() => set({ dialog: null })}>Keep</button>
      </div>
    </Modal>
  )
}

function LoadoutsDialog({ text }: { text: string }) {
  const c = useChar()
  const data = useMemo(() => {
    try {
      return { file: parseLoadouts(text), error: '' }
    } catch (e) {
      return { file: null, error: e instanceof Error ? e.message : 'That file could not be read.' }
    }
  }, [text])
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  if (!data.file)
    return (
      <Modal title="This file cannot be imported">
        <p>{data.error}</p>
      </Modal>
    )
  const f = data.file
  const vessels = (Object.entries(f.loadouts) as unknown as [string, Slots][]).filter(([, l]) => l.some(Boolean)).map(([v, l]) => ({ id: +v, l }))
  const usable = (v: number) => c.vessels.includes(v) && !!c.heroes[f.hero]!.loadouts[v]
  const bad = f.relics.filter((r) => issuesOf(r).length).length
  const box = (key: string, label: string, vessel: number) => (
    <label key={key}>
      <input
        type="checkbox"
        checked={usable(vessel) && !off.has(key)}
        disabled={!usable(vessel)}
        onChange={() => {
          const n = new Set(off)
          if (!n.delete(key)) n.add(key)
          setOff(n)
        }}
      />
      {label}
      {!usable(vessel) && <span className="hint"> (vessel not unlocked)</span>}
    </label>
  )
  const on = (key: string, vessel: number) => usable(vessel) && !off.has(key)
  return (
    <Modal title={`Import loadouts for ${HEROES[f.hero]}`}>
      {bad > 0 && (
        <p className="problem">
          {plural(bad, 'relic')} in this file {bad === 1 ? 'is' : 'are'} illegal.
        </p>
      )}
      <fieldset>
        <legend>Vessels, replacing what they hold now</legend>
        {vessels.map((v) => box(`v${v.id}`, VESSELS.get(v.id)?.name ?? `Vessel ${v.id}`, v.id))}
        {!vessels.length && <p className="dim">None</p>}
      </fieldset>
      <fieldset>
        <legend>Presets, added to yours</legend>
        {f.presets.map((p) => box(`p${p.key}`, p.name, p.vessel))}
        {!f.presets.length && <p className="dim">None</p>}
      </fieldset>
      <p className="fine">Relics you do not own yet are added to your collection.</p>
      <div className="acts">
        <button
          className="go"
          onClick={() =>
            importLoadouts(
              f.hero,
              f.relics,
              vessels.filter((v) => on(`v${v.id}`, v.id)).map((v) => [v.id, v.l]),
              f.presets.filter((p) => on(`p${p.key}`, p.vessel)),
            )
          }
        >
          Import
        </button>
      </div>
    </Modal>
  )
}
