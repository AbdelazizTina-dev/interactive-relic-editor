import { memo, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { COLORS, exportRelics, parseRelics, relicName } from '../core'
import type { Character, Color, Relic } from '../core'
import { addRelics, askDelete, download, equip, focusRelic, newRelic, say } from './actions'
import { Broken, frame, Goblet, Star } from './art'
import { EffectLines, Flag, Nest, OpenText } from './bits'
import { isBad, nameOf, sizeOf } from './effects'
import { $, finePointer } from './flight'
import { plural, refusal, slotsOf, usesOf, vesselOf } from './loadouts'
import { get, set, use, useChar } from './store'
import type { Filter, Sort } from './store'

const PAGE = 120
/** About where the game refuses to start an expedition because the relic storage is full. */
const FULL = 1950
let trayTop = 0

const press = (r: Relic) => {
  const s = get()
  if (s.picked) {
    const picked = new Set(s.picked)
    if (!picked.delete(r.handle)) picked.add(r.handle)
    set({ picked })
  } else if (s.want !== null) equip(r.handle, s.want)
  else {
    focusRelic(s.relic === r.handle ? 0 : r.handle)
    $(`[data-relic="${r.handle}"]`)?.focus({ preventScroll: true })
  }
}
const Cell = memo(({ r, bad, on, used, ticked }: { r: Relic; bad: boolean; on: boolean; used: boolean; ticked: boolean | null }) => (
  <li>
    <button
      className={`tile ${frame(r)}${ticked ? ' ticked' : ''}`}
      data-testid="relic-cell"
      data-relic={r.handle}
      aria-pressed={ticked ?? on}
      aria-label={`${relicName(r)}: ${r.effects.filter(Boolean).map(nameOf).join('; ')}${bad ? ' (illegal)' : ''}`}
      onClick={() => press(r)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && hover(r, e.currentTarget)}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && hover(r, e.currentTarget)}
      onPointerLeave={() => hover(null)}
      onBlur={() => hover(null)}
    >
      <Nest r={r} />
      {bad && <Broken />}
      {used && <Goblet />}
      {r.favorite && <Star />}
    </button>
  </li>
))

let showTip: (t: { r: Relic; at: DOMRect } | null) => void = () => {}
/** The relic under the pointer is described bottom left, or beside the pointer when that space is in use. */
function hover(r: Relic | null, el?: HTMLElement) {
  if (r && document.body.classList.contains('dragging')) return
  const s = get()
  const busy = s.relic || s.mid === 'detail' || s.mid === 'presets'
  if (r && !busy) set({ look: r.handle })
  showTip(r && busy && r.handle !== s.relic ? { r, at: el!.getBoundingClientRect() } : null)
}
function Tip() {
  const [tip, setTip] = useState<{ r: Relic; at: DOMRect } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    showTip = setTip
    return () => void (showTip = () => {})
  }, [])
  useLayoutEffect(() => {
    const t = ref.current
    if (!t || !tip) return
    const { at } = tip
    t.style.left = `${Math.max(8, Math.min(innerWidth - t.offsetWidth - 12, at.left))}px`
    t.style.top = `${at.bottom + t.offsetHeight + 16 > innerHeight ? at.top - t.offsetHeight - 8 : at.bottom + 8}px`
  }, [tip])
  if (!tip || !finePointer()) return null
  return (
    <div id="tip" className="on" role="tooltip" ref={ref}>
      <h3>
        {relicName(tip.r)}
        <Flag r={tip.r} />
      </h3>
      <ul>
        <EffectLines r={tip.r} />
      </ul>
    </div>
  )
}

const ORDER: Record<Sort, ((a: Relic, b: Relic) => number) | null> = {
  found: null,
  effects: (a, b) => sizeOf(b) - sizeOf(a),
  color: (a, b) => a.color - b.color || sizeOf(b) - sizeOf(a),
}
const passes = (c: Character, r: Relic, f: Filter) =>
  f === 'all' || (f === 'deep' ? r.deep : f === 'illegal' ? isBad(c, r) : f === 'favorite' ? r.favorite : r.color === +f)

export function Tray() {
  const c = useChar()
  const hero = use((s) => s.hero)
  const wanted = use((s) => s.want)
  const relic = use((s) => s.relic)
  const tq = use((s) => s.tq)
  const filter = use((s) => s.filter)
  const sort = use((s) => s.sort)
  const picked = use((s) => s.picked)
  const query = useDeferredValue(tq)
  const h = c.heroes[hero]!
  const l = slotsOf(h)

  const pool = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const list = c.relics.filter((r) => {
      if (l.includes(r.handle)) return false
      if (wanted !== null ? refusal(h.vessel, wanted, r) : !passes(c, r, filter)) return false
      if (!words.length) return true
      const text = [relicName(r), ...r.effects.filter(Boolean).map(nameOf), ...r.curses.filter(Boolean).map(nameOf)].join('\n').toLowerCase()
      return words.every((w) => text.includes(w))
    })
    const by = ORDER[sort]
    return by ? list.sort(by) : list
  }, [c, l, wanted, h.vessel, filter, query, sort])
  const used = usesOf(c)

  // The grid grows as it is scrolled, and starts again whenever the list behind it is another one.
  const about = `${wanted}|${filter}|${query}|${sort}`
  const [grown, setGrown] = useState({ about, n: Math.max(PAGE, Math.ceil(trayTop / 40) * 8) })
  const shown = grown.about === about ? grown.n : PAGE
  const grid = useRef<HTMLUListElement>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) grid.current!.scrollTop = trayTop
    else grid.current!.scrollTop = trayTop = 0
    first.current = false
  }, [about])

  const color = wanted === null ? 0 : vesselOf(h).slots[wanted]!
  const chip = (f: Filter, label: string, body: React.ReactNode) => (
    <button key={f} aria-pressed={filter === f} aria-label={label} title={label} onClick={() => set({ filter: filter === f ? 'all' : f })}>
      {body}
    </button>
  )
  const chosen = picked && c.relics.filter((r) => picked.has(r.handle))
  const save = (list: Relic[]) => download('nightreign-relics.csv', exportRelics(list), 'text/csv;charset=utf-8')
  return (
    <div id="tray">
      <div className="top">
        <h2>{wanted === null ? 'All Relics' : `Relic for slot ${wanted + 1}`}</h2>
        <input id="tq" type="search" autoComplete="off" placeholder="Find by effect" value={tq} onChange={(e) => set({ tq: e.target.value })} aria-label="Find a relic by effect" />
        {wanted === null ? (
          <>
            <div className="hues" role="group" aria-label="Filter">
              {([0, 1, 2, 3] as Color[]).map((k) => chip(String(k) as Filter, COLORS[k], <i style={{ '--k': `var(--c${k})` }} />))}
              {chip('deep', 'Deep relics', 'Deep')}
              {chip('illegal', 'Illegal relics', <Broken />)}
              {chip('favorite', 'Favorites', <Star />)}
            </div>
            <label className="sort">
              <span aria-hidden="true">↓</span>
              <select value={sort} aria-label="Sort" onChange={(e) => set({ sort: e.target.value as Sort })}>
                <option value="found">Order Found</option>
                <option value="effects">Most Effects</option>
                <option value="color">Color</option>
              </select>
            </label>
          </>
        ) : (
          <div className="hues">
            {(color === 4 ? ([0, 1, 2, 3] as Color[]) : [color]).map((k) => (
              <button key={k} className="new" onClick={() => newRelic(k, wanted > 2, wanted)}>
                <i style={{ '--k': `var(--c${k})` }} />
                {color === 4 ? 'New' : `New ${COLORS[k].toLowerCase()} relic`}
              </button>
            ))}
            <button onClick={() => set({ want: null })}>Cancel</button>
          </div>
        )}
      </div>
      <ul
        className="tray-grid"
        ref={grid}
        onScroll={(e) => {
          const g = e.currentTarget
          trayTop = g.scrollTop
          if (shown < pool.length && g.scrollTop + g.clientHeight > g.scrollHeight - 400) setGrown({ about, n: shown + PAGE })
        }}
      >
        {pool.slice(0, shown).map((r) => (
          <Cell key={r.handle} r={r} bad={isBad(c, r)} on={relic === r.handle} used={used.has(r.handle)} ticked={picked && picked.has(r.handle)} />
        ))}
        {!pool.length && <li className="none">{query || filter !== 'all' ? 'No relics match that.' : 'No relics fit here.'}</li>}
      </ul>
      <div className="count">
        {chosen ? (
          <div className="bulk" role="group" aria-label="Selected relics">
            <button onClick={() => set({ picked: new Set(chosen.length === pool.length ? [] : pool.map((r) => r.handle)) })}>{chosen.length === pool.length ? 'Select none' : 'Select all'}</button>
            <button disabled={!chosen.length} onClick={() => save(chosen)}>
              Export {chosen.length || ''}
            </button>
            <button disabled={!chosen.length} onClick={() => askDelete(chosen.map((r) => r.handle))}>
              Delete {chosen.length || ''}
            </button>
            <button onClick={() => set({ picked: null })}>Done</button>
          </div>
        ) : wanted === null ? (
          <div className="bulk" role="group" aria-label="Relic collection">
            <button onClick={() => set({ dialog: { kind: 'new', slot: null } })}>New relic</button>
            <button onClick={() => set({ picked: new Set() })}>Select</button>
            <OpenText
              accept=".csv,text/csv"
              label="Import"
              onText={(t) => {
                try {
                  addRelics(parseRelics(t))
                } catch (e) {
                  say(e instanceof Error ? e.message : 'That file could not be read.')
                }
              }}
            />
            <button onClick={() => save(c.relics)}>Export all</button>
          </div>
        ) : null}
        {c.relics.length >= FULL - 50 && (
          <span className="problem" role="note">
            {c.relics.length >= FULL ? 'Too many relics: the game will not start an expedition until you delete some.' : `The game stops at about ${FULL.toLocaleString('en')} relics.`}
          </span>
        )}
        <span className="n" title={plural(c.relics.length, 'relic')}>
          <span>{pool.length}</span> / {c.relics.length}
        </span>
      </div>
      <Tip />
    </div>
  )
}
