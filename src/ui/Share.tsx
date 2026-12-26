/* A build as a link: making one, and showing what is in one. */
import { useMemo, useRef, useState } from 'react'
import { HEROES, packBuild, unpackBuild, VESSELS, wantedFrom } from '../core'
import type { SharedBuild, Slots } from '../core'
import { linksTravel, linkTo, pickCharacter } from './actions'
import { Broken, Crest, frame, Gem } from './art'
import { EffectLines, Modal } from './bits'
import { issuesOf } from './effects'
import { plural, relicOf } from './loadouts'
import { Offers } from './Offers'
import { use, useChar } from './store'

/** Everything a link holds. It needs no save, so it can be shown to anyone. */
export function BuildSheet({ build }: { build: SharedBuild }) {
  // Normal relics beside the deep ones, as the vessel has them.
  const rows = [[0, 1, 2], [3, 4, 5]].map((row) => row.filter((slot) => build.relics[slot])).filter((row) => row.length) // prettier-ignore
  const bad = build.relics.filter((r) => r && issuesOf(r).length).length
  return (
    <section className="sheet" aria-label="The build">
      <h2>
        <Crest hero={HEROES[build.hero]!} />
        <span>
          {HEROES[build.hero]} <small>{VESSELS.get(build.vessel)?.name}</small>
        </span>
      </h2>
      <div className="groups">
        {rows.map((row) => (
          <ol key={row[0]}>
            {row.map((slot) => {
              const r = build.relics[slot]!
              const why = issuesOf(r)[0]?.text
              return (
                <li key={slot} data-testid="shared-relic">
                  <div className={`tile ${frame(r)}`}>
                    <span className="nest">
                      <Gem r={r} />
                    </span>
                    {why && (
                      <span title={why} role="img" aria-label={`Illegal: ${why}`}>
                        <Broken />
                      </span>
                    )}
                  </div>
                  <ul>
                    <EffectLines r={r} />
                  </ul>
                </li>
              )
            })}
          </ol>
        ))}
      </div>
      {bad > 0 && (
        <p className="problem">
          {plural(bad, 'relic')} in this build could not exist in the game, which makes {bad > 1 ? 'them' : 'it'} easier to notice online.
        </p>
      )}
    </section>
  )
}

export function ShareDialog({ hero, vessel, slots }: { hero: number; vessel: number; slots: Slots }) {
  const c = useChar()
  const { code, leftOut } = useMemo(() => packBuild(hero, vessel, slots.map((h) => relicOf(c, h))), [c, hero, vessel, slots])
  // Shown from the link itself, so this is exactly what others will see.
  const build = useMemo(() => unpackBuild(code), [code])
  const [state, setState] = useState<'' | 'copied' | 'failed'>('')
  const field = useRef<HTMLInputElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(linkTo(code))
      setState('copied')
    } catch {
      field.current!.select()
      setState(document.execCommand('copy') ? 'copied' : 'failed')
    }
  }
  if (!build)
    return (
      <Modal title="There is nothing to share yet">
        <p>None of these relics has effects that this editor knows.</p>
      </Modal>
    )
  return (
    <Modal title="Share this build" className="shot sharing">
      <p>Whoever opens this link sees the build and can put it in their own save.</p>
      <div className="linkline">
        <input ref={field} readOnly value={linkTo(code)} aria-label="Link to this build" data-testid="share-link" onFocus={(e) => e.target.select()} />
        <button className="go" data-testid="copy-link" onClick={() => void copy()}>
          {state === 'copied' ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <p className="unseen" role="status">
        {state === 'copied' && 'The link is copied.'}
      </p>
      {state === 'failed' && (
        <p className="problem" role="alert">
          Your browser did not allow copying. The link is selected, so press Ctrl+C.
        </p>
      )}
      {!linksTravel() && <p className="problem">This editor runs from a file on your computer, so its links only open on this computer. On the website they work for everyone.</p>}
      {leftOut.length > 0 && <p className="problem">Slot {leftOut.map((s) => s + 1).join(' and ')} is left out: no effects, or some that this editor does not know.</p>}
      <BuildSheet build={build} />
      <p className="fine">The link holds only what you see here: no name, no Steam ID and nothing else from your save. If you change the build later, make a new link. To use a link someone sent you, open it, or paste it anywhere on this page.</p>
    </Modal>
  )
}

/** A build that came by link, ready to put on. */
export function BuildDialog({ build }: { build: SharedBuild }) {
  const characters = use((s) => s.file!.characters)
  const char = use((s) => s.char)
  const wanted = useMemo(() => wantedFrom(build), [build])
  return (
    <Modal title="A build shared with you" className="shot sharing">
      <BuildSheet build={build} />
      {characters.length > 1 && (
        <fieldset className="who-for">
          <legend>Which character is it for?</legend>
          {characters.map((x) => (
            <label key={x.slot}>
              <input type="radio" name="which" checked={x.slot === char} onChange={() => pickCharacter(x.slot)} />
              {x.name}
            </label>
          ))}
        </fieldset>
      )}
      <Offers build={wanted} hero={build.hero} linked />
    </Modal>
  )
}
