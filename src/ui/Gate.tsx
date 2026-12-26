import { useEffect, useState } from 'react'
import type { Color, Relic } from '../core'
import { BAD_LINK, forgetLink, openFile, openKept, openSample } from './actions'
import { Gem, Picture, VesselArt } from './art'
import { allKept, forget } from './keep'
import type { Kept } from './keep'
import { plural } from './loadouts'
import { BuildSheet } from './Share'
import { set, use } from './store'

const float = (handle: number, color: Color, n: number): Relic => ({
  handle, itemId: 0, color, deep: false, favorite: false, curses: [0, 0, 0],
  effects: [0, 1, 2].map((i) => (i < n ? 7000000 : 0)) as Relic['effects'],
}) // prettier-ignore
const FLOATS = [float(90, 0, 3), float(91, 2, 2), float(92, 1, 1)]

export function Gate() {
  const [message, setMessage] = useState('')
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const waiting = use((s) => s.waiting)
  const build = use((s) => s.build)
  const badLink = use((s) => s.badLink)
  const [kept, setKept] = useState<Kept[]>([])
  useEffect(() => {
    let here = true
    void allKept().then((list) => here && setKept(list))
    return () => void (here = false)
  }, [])
  const run = async (act: () => Promise<string>) => {
    if (busy) return
    setBusy(true)
    setMessage('')
    // Lets the page show that it is working before the file keeps it busy.
    await new Promise((r) => setTimeout(r, 30))
    const problem = await act()
    if (problem) {
      setMessage(problem)
      setBusy(false)
    }
  }
  const open = (f: File | undefined) => (f ? run(() => openFile(f)) : undefined)
  return (
    <section
      className={`gate${build ? ' linked' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node) || setOver(false)}
      onDrop={(e) => {
        setOver(false)
        const f = e.dataTransfer.files[0]
        // Pictures are taken by the page as a whole.
        if (!f || f.type.startsWith('image/')) return
        e.preventDefault()
        void open(f)
      }}
    >
      {build && <h1 tabIndex={-1}>Someone shared this build with you</h1>}
      {build ? (
        <BuildSheet build={build} />
      ) : (
        <div className="altar" aria-hidden="true">
          <VesselArt name="Wylder's Chalice" />
          {FLOATS.map((r, i) => (
            <span key={i} className={`float f${i}`}>
              <Gem r={r} />
            </span>
          ))}
        </div>
      )}
      <div className="intro">
        {!build && <h1 tabIndex={-1}>Nightreign relic editor</h1>}
        {build ? (
          <>
            <p>Open your save to put it on. You can use the closest relics you own, or have the editor add these.</p>
            <p>
              <button className="link" onClick={forgetLink}>
                Leave the build and just open the editor
              </button>
            </p>
          </>
        ) : (
          <p>Open your save, pick a Nightfarer, and rework one relic or the whole loadout.</p>
        )}
        {badLink && (
          <p className="problem" role="alert">
            {BAD_LINK}
          </p>
        )}
        {(!build || waiting.length > 0) && (
          <p className="promise" role="status">
            <Picture />
            {waiting.length ? (
              <span>
                {plural(waiting.length, 'screenshot')} ready. Open your save to build from {waiting.length > 1 ? 'them' : 'it'}.{' '}
                <button className="link" onClick={() => set({ waiting: [] })}>
                  Remove
                </button>
              </span>
            ) : (
              <span>Seen a build you like? Copy it from a screenshot.</span>
            )}
          </p>
        )}
        {kept.length > 0 && (
          <div className="kept">
            <h2>Continue where you left off</h2>
            <ul>
              {kept.map((k) => (
                <li key={k.id}>
                  <button className="go" data-testid="continue" disabled={busy} onClick={() => void run(() => openKept(k))}>
                    Continue
                  </button>
                  <span>
                    {k.now.map((c) => c.name).join(', ')}, {plural(k.changes, 'change')}
                    <small>
                      {k.written ? 'Saved to a file' : 'Not saved to a file yet'}, <code>{k.name}</code>, {new Date(k.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' })}
                    </small>
                  </span>
                  <button className="link" onClick={() => confirm(`Throw away ${plural(k.changes, 'change')} to ${k.now.map((c) => c.name).join(', ')}?`) && void forget(k.id).then(() => allKept().then(setKept))}>
                    Throw away
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className={`drop${over ? ' over' : ''}`} aria-busy={busy}>
          <input
            type="file"
            data-testid="save-input"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0]
              void open(f)
              e.target.value = ''
            }}
          />
          <b>{busy ? 'Opening your save…' : 'Drop your save file here'}</b>
          <span>
            or click to choose <code>NR0000.sl2</code>, or <code>NR0000.co2</code> for Seamless Co-op
          </span>
        </label>
        <p id="gatemsg" role="alert">
          {message}
        </p>
        <details className="where">
          <summary>Where is my save?</summary>
          <p>
            On Windows, press Win and R together, paste <code>%APPDATA%\Nightreign</code> and open the folder with the long number. The file is <code>NR0000.sl2</code>, or{' '}
            <code>NR0000.co2</code> with Seamless Co-op. On PlayStation 4, decrypt the save first and choose <code>memory.dat</code>.
          </p>
        </details>
        <button className="go" onClick={() => void openSample()}>
          Try it with a sample save
        </button>
        <p className="fine">Your save is read in this browser and never leaves your computer. Playing online with an edited save can get your account banned.</p>
      </div>
      <footer>
        Unofficial fan project, not affiliated with FromSoftware or Bandai Namco. Built on the MIT licensed{' '}
        <a href="https://github.com/alfizari/Elden-Ring-Nightreign-Save-Editor">Nightreign Relic Editor</a> by alfizari and contributors, Copyright (c) 2024 Ahmed.{' '}
        <a href={`${import.meta.env.BASE_URL}licenses.txt`}>Licenses</a>
      </footer>
    </section>
  )
}
