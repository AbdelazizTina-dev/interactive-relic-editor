import { useEffect, useMemo, useState } from 'react'
import { HEROES } from '../core'
import type { Relic } from '../core'
import { clearSlot, openSlot, place } from './actions'
import { Badge, Broken } from './art'
import { CATEGORIES, find, judge } from './effects'
import type { Row } from './effects'
import { $ } from './flight'
import { set, use } from './store'

/** Long effects share a template, so the words that differ are the ones made bold. */
const TEMPLATES = [/^(Changes .+? to )(.+)( at start of expedition)$/, /^()(.+)( in possession at start of expedition)$/, /^(Dormant Power Helps Discover )(.+)()$/]
function Name({ text }: { text: string }) {
  for (const t of TEMPLATES) {
    const m = t.exec(text)
    if (m) return [m[1], <b key="b">{m[2]}</b>, m[3]]
  }
  return text
}

/** Every effect for one slot: the ones the game could roll first, the rest after a warning. */
export function Library({ r, slot }: { r: Relic; slot: number }) {
  const hero = use((s) => s.hero)
  const q = use((s) => s.q)
  const cat = use((s) => s.cat)
  const rawCursor = use((s) => s.cursor)
  const judged = useMemo(() => judge(r, slot, hero), [r, slot, hero])
  const { good, bad } = useMemo(() => find(judged, slot, q, cat), [judged, slot, q, cat])
  const list = [...good, ...bad]
  const cursor = Math.min(q ? Math.max(rawCursor, 0) : rawCursor, list.length - 1)
  const curse = slot > 2
  /** The effect whose broken rule is spelled out. */
  const [told, setTold] = useState('')

  useEffect(() => {
    const el = $('#fxlist')
    if (el) el.scrollTop = 0
  }, [q, cat])

  const pick = (x: Row, i: number, id = x.pick.id) => place(id, x.target, $(`#fx${i} .fxn`)?.getBoundingClientRect())
  const row = (x: Row, i: number) => {
    const why = x.pick.why
    return (
      <li
        key={x.f.base}
        id={`fx${i}`}
        className={`fx${why ? ' bad' : ''}`}
        role="option"
        data-testid="effect-option"
        data-fx={x.pick.id}
        aria-selected={i === cursor}
        onClick={() => pick(x, i)}
      >
        <Badge kind={x.f.cat} />
        <span className="fxn">
          <Name text={x.f.base} />
          {x.pick.n > 0 && <span className="unseen"> +{x.pick.n}</span>}
          {why ? <small className={told === x.f.base ? undefined : 'unseen'}>{why.text}</small> : x.useful ? null : <small className="dim">Does nothing for {HEROES[hero]}</small>}
        </span>
        {(x.f.tiers.length > 1 || x.marks[0]!.n > 0) && (
          <span className="tiers" aria-hidden="true">
            {x.marks.map((t) => (
              <span
                key={t.id}
                data-fx={t.id}
                className={`${t.why ? 'bad' : ''}${t.id === x.pick.id ? ' on' : ''}`}
                title={t.why?.text}
                onClick={(e) => (e.stopPropagation(), pick(x, i, t.id))}
              >
                +{t.n}
              </span>
            ))}
          </span>
        )}
        {why && (
          <span className="tell" aria-hidden="true" title={told === x.f.base ? undefined : 'Why does this break the rules?'} onClick={(e) => (e.stopPropagation(), setTold(told === x.f.base ? '' : x.f.base))}>
            <Broken />
          </span>
        )}
      </li>
    )
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const to = Math.max(0, Math.min(list.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)))
      set({ cursor: to })
      $(`#fx${to}`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && list[cursor]) {
      e.preventDefault()
      pick(list[cursor], cursor)
    } else if (e.key === 'Delete' && !q) clearSlot(slot)
  }
  return (
    <>
      <div className="top">
        <button className="backto" aria-label="Back to all relics" onClick={() => openSlot(null)}>
          <i />
        </button>
        <h2>{curse ? `Choose a curse for effect ${slot - 2}` : r.effects[slot] ? `Replace effect ${slot + 1}` : `Choose effect ${slot + 1}`}</h2>
        <input
          id="q"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder={curse ? 'Search curses' : 'Search, like “stamina” or “vigor +3”'}
          value={q}
          onChange={(e) => set({ q: e.target.value, cursor: 0 })}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded="true"
          aria-controls="fxlist"
          aria-activedescendant={cursor >= 0 ? `fx${cursor}` : undefined}
          aria-label="Search effects"
        />
      </div>
      {!curse && (
        <div className="cats scroll">
          {['All', ...CATEGORIES.map((x) => x[0])].map((x) => (
            <button key={x} aria-pressed={cat === x} onClick={() => set({ cat: x, cursor: -1 })}>
              {x}
            </button>
          ))}
        </div>
      )}
      <ul id="fxlist" role="listbox" aria-label="Effects">
        {good.map(row)}
        {bad.length > 0 && (
          <li className="divide" role="presentation">
            <Broken />
            <span>
              {bad.length} {bad.length > 1 ? 'break' : 'breaks'} the game’s rules here. You can still use {bad.length > 1 ? 'them' : 'it'}.
            </span>
          </li>
        )}
        {bad.map((x, i) => row(x, i + good.length))}
        {!list.length && (
          <li className="none" role="presentation">
            Nothing matches “{q}”
            {cat !== 'All' && !curse ? (
              <>
                {' '}
                in {cat}.{' '}
                <button className="link" onClick={() => set({ cat: 'All' })}>
                  Search all effects
                </button>
              </>
            ) : (
              '. Try a shorter word.'
            )}
          </li>
        )}
      </ul>
    </>
  )
}
