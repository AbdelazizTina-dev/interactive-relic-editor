import { useEffect, useMemo, useRef, useState } from 'react'
import { canCarryCurse, closestBuild, COLORS, EFFECTS, exactBuild, HEROES, isUniqueRelic, PICKABLE_EFFECTS, relicName, VESSELS } from '../core'
import type { Color, HeroIndex, Outcome, Slots, WantedBuild } from '../core'
import { combine, nothing, swapPages } from '../shot/parse'
import type { Line, Read, ShotRelic } from '../shot/parse'
import { exampleCuts, EXAMPLE } from './example'
import { showsExample, startGuide } from './Guide'
import { wearPlan } from './actions'
import { Broken } from './art'
import { Modal } from './bits'
import { nameOf } from './effects'
import { plural } from './loadouts'
import { use, useChar } from './store'

const byName = new Map(PICKABLE_EFFECTS.map((f) => [f.name.toLowerCase(), f]))
const NAMES = [...new Set(PICKABLE_EFFECTS.filter((f) => !f.curse).map((f) => f.name))].sort()
const CURSES = [...new Set(PICKABLE_EFFECTS.filter((f) => f.curse).map((f) => f.name))].sort()

/** One line that was read, beside the piece of the picture it came from. */
function Row({ read, cut, curse, label, onPick }: { read: Read; cut: string | undefined; curse: boolean; label: string; onPick: (id: number) => void }) {
  const [text, setText] = useState(read.id ? nameOf(read.id) : '')
  const typed = byName.get(text.trim().toLowerCase())
  const wrong = !!text.trim() && !typed && text !== (read.id ? nameOf(read.id) : '')
  return (
    <li className={`${curse ? 'curse' : ''}${!read.sure || wrong ? ' doubt' : ''}`}>
      {cut ? <img src={cut} alt="" /> : <span className="cut" />}
      <input
        list={curse ? 'all-curses' : 'all-effects'}
        value={text}
        aria-label={label}
        placeholder={read.sure ? (curse ? 'No curse' : 'Empty') : curse ? 'Which curse?' : 'Could not be read'}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value)
          const f = byName.get(e.target.value.trim().toLowerCase())
          if (f && f.curse === curse) onPick(f.id)
          else if (!e.target.value.trim()) onPick(0)
        }}
      />
      {(!read.sure || wrong) && (
        <button className="tell" title={wrong ? 'There is no effect with this name' : 'It is right'} aria-label={wrong ? 'There is no effect with this name' : `${label}: it is right`} disabled={wrong} onClick={() => onPick(read.id)}>
          <Broken />
          {wrong ? 'Unknown' : 'Check'}
        </button>
      )}
    </li>
  )
}

const asWanted = (relics: ShotRelic[]): WantedBuild => ({
  vessel: null,
  relics: [0, 1, 2, 3, 4, 5].map((slot) => {
    const r = relics.find((x) => x.slot === slot)
    const options = (x: Read) => (x.id ? [{ id: x.id, confidence: x.sure ? 1 : 0.6 }] : [])
    const lines = r?.effects.flatMap((e, i) => (e.id || !e.sure ? [{ options: options(e), curses: options(r.curses[i]!) }] : []))
    return r && lines?.some((l) => l.options.length) ? { color: r.color, deep: r.deep, lines } : null
  }),
})

function Offer({ plan, hero, title, children, go, onGo }: { plan: { vessel: number; slots: Slots; outcomes: Outcome[] } | null; hero: HeroIndex; title: string; children: React.ReactNode; go: string; onGo: () => void }) {
  const now = useChar().heroes[hero]!
  const full = plan?.outcomes.filter((x) => x.result === 'full').length ?? 0
  const lost = plan ? (now.loadouts[plan.vessel] ?? []).filter((h) => h && !plan.slots.includes(h)).length : 0
  return (
    <section>
      <h3>{title}</h3>
      <p>
        {plan && full ? (
          <>
            <b>
              {full} of {plan.outcomes.length}
            </b>{' '}
            effects, in {VESSELS.get(plan.vessel)?.name}
          </>
        ) : (
          'None of these effects can be equipped this way.'
        )}
      </p>
      {children}
      {lost > 0 && (
        <p className="fine">
          Replaces the {plural(lost, 'relic')} now in {VESSELS.get(plan!.vessel)?.name}. They stay in your collection.
        </p>
      )}
      <button className="go" disabled={!plan?.outcomes.some((x) => x.result !== 'missing')} onClick={onGo}>
        {go}
      </button>
    </section>
  )
}

/** Copies a build from pictures of the game. */
export function ShotDialog({ files }: { files: File[] }) {
  const c = useChar()
  const [hero, setHero] = useState<HeroIndex | null>(null)
  const [relics, setRelics] = useState<ShotRelic[]>([])
  const [cuts, setCuts] = useState<ReadonlyMap<Line, string>>(new Map())
  const [busy, setBusy] = useState(0)
  const [problem, setProblem] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const gone = useRef(false)
  const example = use((s) => showsExample(s.guide))
  useEffect(() => {
    if (!example) return
    setRelics(EXAMPLE)
    setCuts(exampleCuts())
    setHero(0)
    return () => {
      setRelics([])
      setCuts(new Map())
      setHero(null)
    }
  }, [example])

  const take = async (list: File[]) => {
    const pictures = list.filter((f) => f.type.startsWith('image/'))
    if (!pictures.length) return setProblem(list.length ? 'That is not a picture.' : '')
    setProblem('')
    setBusy((n) => n + pictures.length)
    try {
      const { readPicture } = await import('../shot/read')
      for (const f of pictures) {
        try {
          const { relics: found, small, cut } = await readPicture(f)
          if (gone.current) return
          if (!found.length) setProblem('No relic effects were found in a picture. It has to be in English and show the effects as text, not only the relics.')
          if (small) setProblem('The text in this picture is very small, so lines may be missing or wrong. A larger picture, such as a full screen frame in 720p or better, gives a much better result.')
          setRelics((was) => combine([was, found]))
          setCuts((was) => new Map([...was, ...cut]))
        } finally {
          setBusy((n) => n - 1)
        }
      }
    } catch (e) {
      setBusy(0)
      console.error(e)
      // The name of an unforeseen error is worth more to whoever has to fix it than a guess.
      setProblem(e instanceof Error && e.name === 'PictureError' ? e.message : `The picture could not be read (${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}).`)
    }
  }
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])

  // Also those pasted or dropped while this is open.
  const taken = useRef<File[] | null>(null)
  useEffect(() => {
    if (!files.length || taken.current === files) return
    taken.current = files
    void take(files)
  }, [files])

  const some = relics.some((r) => r.effects.some((e) => e.id))
  const ready = hero !== null && some && !busy
  const mine = useMemo(() => (ready ? closestBuild(c, asWanted(relics), hero) : null), [c, hero, relics, ready])
  const full = useMemo(() => (ready ? exactBuild(c, asWanted(relics), hero) : null), [c, hero, relics, ready])
  const tagged = HEROES.filter((h) => relics.some((r) => r.effects.some((e) => nameOf(e.id).startsWith(`[${h}]`))))
  const unseen = relics.filter((r) => r.effects.every((e) => !e.id)).map((r) => r.slot + 1)
  const doubts = relics.flatMap((r) => [...r.effects, ...r.curses]).filter((x) => !x.sure).length

  const pick = (slot: number, i: number, curse: boolean, id: number) =>
    setRelics((was) =>
      was.map((r) => {
        if (r.slot !== slot) return r
        const list = [...(curse ? r.curses : r.effects)] as ShotRelic['effects']
        list[i] = { ...list[i]!, id, sure: true }
        const next = curse ? { ...r, curses: list } : { ...r, effects: list, unique: 0 }
        if (!curse && !id) next.curses = next.curses.map((x, k) => (k === i ? nothing() : x)) as ShotRelic['curses']
        return next
      }),
    )
  const missing = mine?.outcomes.filter((x) => x.result !== 'full') ?? []
  const earned = full?.made.filter((r) => isUniqueRelic(r)) ?? []
  const bare = full?.places.flatMap((p) => p.needsCurse) ?? []
  const unread = full?.places.reduce((n, p) => n + p.unread, 0) ?? 0

  return (
    <Modal title="Copy a build from a screenshot" className="shot">
      <datalist id="all-effects">
        {NAMES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="all-curses">
        {CURSES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div
        className={`drop${relics.length ? ' small' : ''}`}
        aria-busy={busy > 0}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void take([...e.dataTransfer.files])
        }}
      >
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          data-testid="shot-input"
          aria-label="Choose screenshots"
          onChange={(e) => {
            void take([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <b>{busy ? `Reading ${plural(busy, 'picture')}…` : relics.length ? 'Add another picture' : 'Drop, paste or choose screenshots'}</b>
        {!relics.length && <span>{busy ? 'The first one takes a few seconds longer.' : 'Two pages, one picture of both, any order: it sorts them out.'}</span>}
      </div>
      {!relics.length && !busy && (
        <p className="fine">
          Works with the game’s screens that list the effects of three relics as text, such as Status, in English. A frame from a video is fine. The pictures stay on your computer.{' '}
          <button className="link" onClick={() => startGuide(1)}>
            Show me an example
          </button>
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {relics.length > 0 && (
        <>
          <p className="told" role="status">
            {doubts ? `${plural(doubts, 'line')} could be wrong. Compare ${doubts > 1 ? 'them' : 'it'} with the picture before you build.` : 'Everything was read clearly. A quick look at the pictures still pays off.'}
            {unseen.length > 0 && ` Nothing was read for slot ${unseen.join(' and ')}. Fill it in if it is not empty.`}
          </p>
          {relics.some((r) => r.guessed) && (
            <p className="problem">
              The picture does not say which slots it shows.{' '}
              <button className="link" onClick={() => setRelics(swapPages)}>
                {new Set(relics.map((r) => r.deep)).size > 1 ? 'Swap slots 1 to 3 with 4 to 6' : relics[0]!.deep ? 'These are slots 1 to 3' : 'These are slots 4 to 6'}
              </button>
            </p>
          )}
          <ol className="seen">
            {relics.map((r) => (
              <li key={r.slot} data-testid="shot-relic">
                <h3>
                  Slot {r.slot + 1}
                  {r.unique ? (
                    <span className="dim">{relicName({ itemId: r.unique })}</span>
                  ) : (
                    <select value={r.color ?? ''} aria-label={`Slot ${r.slot + 1}, color`} onChange={(e) => setRelics((was) => was.map((x) => (x.slot === r.slot ? { ...x, color: e.target.value === '' ? null : (+e.target.value as Color) } : x)))}>
                      <option value="">Any color</option>
                      {COLORS.map((n, i) => (
                        <option key={n} value={i}>
                          {n}
                        </option>
                      ))}
                    </select>
                  )}
                </h3>
                <ul>
                  {r.effects.flatMap((e, i) => {
                    const cu = r.curses[i]!
                    const k = `${r.slot}-${i}-${e.line?.x ?? ''}`
                    return [
                      <Row key={k} read={e} cut={e.line ? cuts.get(e.line) : undefined} curse={false} label={`Slot ${r.slot + 1}, effect ${i + 1}`} onPick={(id) => pick(r.slot, i, false, id)} />,
                      ...(r.deep && e.id && (cu.id || (EFFECTS.get(e.id)?.needsCurse && canCarryCurse(e.id)))
                        ? [<Row key={k + 'c'} read={cu.id ? cu : { ...cu, sure: false }} cut={cu.line ? cuts.get(cu.line) : undefined} curse label={`Slot ${r.slot + 1}, curse ${i + 1}`} onPick={(id) => pick(r.slot, i, true, id)} />]
                        : []),
                    ]
                  })}
                </ul>
              </li>
            ))}
          </ol>
          <fieldset className="who-for">
            <legend>Who is this build for?</legend>
            {HEROES.map((h, i) => (
              <label key={h}>
                <input type="radio" name="who-for" checked={hero === i} onChange={() => setHero(i as HeroIndex)} />
                {h}
              </label>
            ))}
          </fieldset>
          {tagged.length > 0 && <p className="fine">It has effects that only work for {tagged.join(' and ')}.</p>}
          {ready && (
            <div className="offers">
              <Offer hero={hero} plan={mine} title="From what you have" go="Use my relics" onGo={() => mine && wearPlan(hero, mine)}>
                <p className="fine">Changes no relic and adds none. You can equip the same ones in the game without this editor.</p>
                {missing.length > 0 && (
                  <details>
                    <summary>{plural(missing.length, 'effect')} missing or weaker</summary>
                    <ul>
                      {missing.map((x, i) => (
                        <li key={i}>
                          {nameOf(x.id)}
                          {x.result === 'weaker' && x.got && <span className="dim"> (you have {nameOf(x.got)})</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {!!mine?.extraCurses.length && (
                  <details>
                    <summary>{plural(mine.extraCurses.length, 'curse')} the picture does not have</summary>
                    <ul>
                      {mine.extraCurses.map((x, i) => (
                        <li key={i}>
                          {nameOf(x.id)} <span className="dim">(slot {x.slot + 1})</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </Offer>
              <Offer hero={hero} plan={full} title="In full, with the editor" go={full?.made.length ? `Add ${plural(full.made.length, 'relic')} and build` : 'Build it'} onGo={() => full && wearPlan(hero, full)}>
                <p className="fine">{full?.made.length ? 'Uses your own relics where they are the same and adds the others. Added relics carry a ban risk online.' : full ? 'You own every one of these relics.' : ''}</p>
                {unread > 0 && <p className="problem">{plural(unread, 'line')} could not be read and will be left out.</p>}
                {bare.length > 0 && <p className="problem">{bare.map(nameOf).join(', ')} always comes with a curse. Choose the curse above, or the relic will not be legal.</p>}
                {earned.length > 0 && <p className="problem">{earned.map((r) => relicName(r)).join(', ')} can only be earned once in the game, and you do not have {earned.length > 1 ? 'them' : 'it'}.</p>}
                {!!full?.unplaced.length && <p className="problem">None of your vessels takes the relic of slot {full.unplaced.map((s) => s + 1).join(' and ')}.</p>}
              </Offer>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
