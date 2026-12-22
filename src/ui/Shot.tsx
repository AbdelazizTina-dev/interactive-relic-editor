import { useEffect, useMemo, useRef, useState } from 'react'
import { canCarryCurse, COLORS, EFFECTS, HEROES, PICKABLE_EFFECTS, relicName, VESSELS } from '../core'
import { combine, nothing } from '../shot/parse'
import type { Line, Read, ShotRelic } from '../shot/parse'
import { fromOwned, inFull, newUniques } from '../shot/plan'
import type { Plan } from '../shot/plan'
import { messageOf, wearPlan } from './actions'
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
        placeholder={curse ? 'No curse' : 'Empty'}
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

function Offer({ plan, title, children, go, onGo }: { plan: Plan; title: string; children: React.ReactNode; go: string; onGo: () => void }) {
  const full = plan.have.filter((x) => x.score === 1).length
  return (
    <section>
      <h3>{title}</h3>
      <p>
        <b>
          {full} of {plan.have.length}
        </b>{' '}
        effects, in {VESSELS.get(plan.vessel)?.name}
      </p>
      {children}
      <button className="go" disabled={!plan.slots.some(Boolean)} onClick={onGo}>
        {go}
      </button>
    </section>
  )
}

/** Copies a build from pictures of the game. */
export function ShotDialog({ files }: { files: File[] }) {
  const c = useChar()
  const now = use((s) => s.hero)
  const [hero, setHero] = useState<number | null>(null)
  const [relics, setRelics] = useState<ShotRelic[]>([])
  const [cuts, setCuts] = useState<ReadonlyMap<Line, string>>(new Map())
  const [busy, setBusy] = useState(0)
  const [problem, setProblem] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const gone = useRef(false)

  const take = async (list: File[]) => {
    const pictures = list.filter((f) => f.type.startsWith('image/'))
    if (!pictures.length) return setProblem(list.length ? 'That is not a picture.' : '')
    setProblem('')
    setBusy((n) => n + pictures.length)
    try {
      const { readPicture } = await import('../shot/read')
      for (const f of pictures) {
        try {
          const { relics: found, cut } = await readPicture(f)
          if (gone.current) return
          if (!found.length) setProblem('No relic effects were found in a picture. It has to be in English and show the effects as text, not only the relics.')
          setRelics((was) => combine([was, found]))
          setCuts((was) => new Map([...was, ...cut]))
        } finally {
          setBusy((n) => n - 1)
        }
      }
    } catch (e) {
      setBusy(0)
      setProblem(`The picture could not be read. ${messageOf(e)}`)
    }
  }
  useEffect(() => {
    gone.current = false
    if (files.length) void take(files)
    const paste = (e: ClipboardEvent) => {
      const list = [...(e.clipboardData?.files ?? [])]
      if (!list.length) return
      e.preventDefault()
      void take(list)
    }
    document.addEventListener('paste', paste)
    return () => {
      gone.current = true
      document.removeEventListener('paste', paste)
    }
  }, [])

  const tagged = useMemo(() => {
    const n = HEROES.map((h) => relics.flatMap((r) => r.effects).filter((e) => nameOf(e.id).startsWith(`[${h}]`)).length)
    return n[now] || !Math.max(...n) ? now : n.indexOf(Math.max(...n))
  }, [relics, now])
  const who = hero ?? tagged
  const some = relics.some((r) => r.effects.some((e) => e.id))
  const mine = useMemo(() => (some && !busy ? fromOwned(c, who, relics) : null), [c, who, relics, some, busy])
  const full = useMemo(() => (some && !busy ? inFull(c, who, relics) : null), [c, who, relics, some, busy])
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
  const missing = mine?.have.filter((x) => x.score < 1) ?? []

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
        {!relics.length && <span>{busy ? 'The first one takes a few seconds longer.' : 'One of slots 1 to 3 and one of slots 4 to 6 make a whole build.'}</span>}
      </div>
      {!relics.length && !busy && (
        <p className="fine">
          Works with the game’s screens that list the effects of three relics as text, such as Status, in English. A frame from a video is fine. The pictures stay on your computer.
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
          </p>
          <ol className="seen">
            {relics.map((r) => (
              <li key={r.slot} data-testid="shot-relic">
                <h3>
                  Slot {r.slot + 1}
                  <span className="dim">
                    {r.unique ? relicName({ itemId: r.unique }) : [r.deep && 'Deep', r.color !== null && COLORS[r.color].toLowerCase()].filter(Boolean).join(', ')}
                  </span>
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
          {mine && full && (
            <>
              <label className="who-for">
                Build it for
                <select value={who} onChange={(e) => setHero(+e.target.value)}>
                  {HEROES.map((h, i) => (
                    <option key={h} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <div className="offers">
                <Offer plan={mine} title="From what you have" go="Use my relics" onGo={() => wearPlan(who, mine)}>
                  <p className="fine">Changes no relic and adds none. You can equip the same ones in the game without this editor.</p>
                  {missing.length > 0 && (
                    <details>
                      <summary>{plural(missing.length, 'effect')} missing or weaker</summary>
                      <ul>
                        {missing.map((x, i) => (
                          <li key={i}>
                            {nameOf(x.id)}
                            {x.score > 0 && <span className="dim"> (weaker)</span>}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {mine.extra.length > 0 && <p className="problem">Comes with {plural(mine.extra.length, 'curse')} the picture does not have.</p>}
                </Offer>
                <Offer plan={full} title="In full, with the editor" go={full.made.length ? `Add ${plural(full.made.length, 'relic')} and build` : 'Build it'} onGo={() => wearPlan(who, full)}>
                  <p className="fine">{full.made.length ? 'Uses your own relics where they are the same and adds the others. Added relics carry a ban risk online.' : 'You own every one of these relics.'}</p>
                  {newUniques(full).length > 0 && <p className="problem">{newUniques(full).map(relicName).join(', ')} can only be earned once in the game, and you do not have {newUniques(full).length > 1 ? 'them' : 'it'}.</p>}
                  {full.refused.length > 0 && <p className="problem">None of your vessels takes the relic of slot {full.refused.map((s) => s + 1).join(' and ')}.</p>}
                </Offer>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  )
}
