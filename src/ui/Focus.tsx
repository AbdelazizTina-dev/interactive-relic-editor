import { canCarryCurse, COLORS, EFFECTS, HEROES, isUniqueRelic, relicName, settle } from '../core'
import type { Color, Relic } from '../core'
import { askDelete, clearSlot, duplicate, equipHeld, focusRelic, openSlot, repair, setColor, toggleFavorite, unequip, want } from './actions'
import { Badge, Broken, frame, Star } from './art'
import { EffectLines, FxBadge, Nest } from './bits'
import { faults, isBad, issuesOf, isUnsure, nameOf, worksFor } from './effects'
import { usesOf } from './loadouts'
import { use, useChar } from './store'


function Socket({ i, text, id, note, bad }: { i: number; text: string; id: number; note?: string | undefined; bad: boolean }) {
  const active = use((s) => s.slot === i)
  return (
    <div className={`socket${i > 2 ? ' curse' : ''}${id ? ' full' : ''}${active ? ' active' : ''}${bad ? ' bad' : ''}`} data-slot={i}>
      <button
        className="sel"
        data-testid="effect-slot"
        aria-pressed={active}
        aria-label={`${i > 2 ? 'Curse' : 'Effect'} ${(i % 3) + 1}: ${text}`}
        onClick={() => openSlot(active ? null : i)}
        onKeyDown={(e) => e.key === 'Delete' && clearSlot(i)}
      >
        <FxBadge id={id} />
        <span>
          {text}
          {note && <small>{note}</small>}
        </span>
      </button>
      {id > 0 && (
        <button className="x" aria-label={`Remove ${text}`} onClick={() => clearSlot(i)}>
          ×
        </button>
      )}
    </div>
  )
}
const Locked = ({ why }: { why: string }) => (
  <div className="socket curse locked">
    <Badge kind="" />
    <span>{why}</span>
  </div>
)

/** The relic in focus: six slots, as three effects each beside its curse. */
export function Focus({ r, at }: { r: Relic; at: number }) {
  const c = useChar()
  const hero = use((s) => s.hero)
  const bad = faults(c, r)
  const hot = new Set(bad.flatMap((b) => (b.kind === 'unknown' ? [] : b.slots)))
  const u = usesOf(c).get(r.handle)
  const others = [...(u?.heroes ?? []).filter((h) => h !== hero).map((h) => HEROES[h]!), ...(u?.presets ?? []).map((p) => `preset “${p}”`)]
  const empty = bad[0]?.kind === 'empty'
  const fixed = bad.some((b) => b.kind === 'id') ? settle(r) : r
  const fixable = fixed.itemId !== r.itemId && !issuesOf(fixed).length

  /** Only deep relics take curses, so other relics show no place for them. */
  const alone = !r.deep && !r.curses.some(Boolean)

  const pair = (i: number) => {
    const id = r.effects[i]!
    const cu = r.curses[i]!
    return (
      <li key={i} className={alone ? 'alone' : undefined}>
        <Socket i={i} id={id} text={id ? nameOf(id) : 'Choose an effect'} note={id && !worksFor(id, hero) ? `Does nothing for ${HEROES[hero]}` : undefined} bad={hot.has(i)} />
        {cu ? (
          <Socket i={i + 3} id={cu} text={nameOf(cu)} bad={hot.has(i + 3)} />
        ) : alone ? null : !id ? (
          <Locked why="Waits for its effect" />
        ) : EFFECTS.get(id)?.needsCurse ? (
          <Socket i={i + 3} id={0} text="Needs a curse" bad={hot.has(i + 3)} />
        ) : canCarryCurse(id) ? (
          <Socket i={i + 3} id={0} text="Curse, optional" bad={hot.has(i + 3)} />
        ) : (
          <Locked why="No curse for this effect" />
        )}
      </li>
    )
  }
  return (
    <section className={`focusbox c${r.color}${r.deep ? ' isdeep' : ''}`} aria-label={relicName(r)}>
      <div className={`tile big bignest ${frame(r)}`}>
        <Nest key={r.handle} r={r} as="b" />
      </div>
      <div className="body">
        <div className="title">
          <h2>{relicName(r)}</h2>
          <button className="fav" aria-pressed={r.favorite} aria-label="Favorite" title="Favorite" onClick={toggleFavorite}>
            <Star />
          </button>
          {!isUniqueRelic(r) && !r.foreign && (
            <div className="hues" role="group" aria-label="Relic color">
              {([0, 1, 2, 3] as Color[]).map((k) => (
                <button key={k} aria-pressed={r.color === k} aria-label={COLORS[k]} title={`Make it ${COLORS[k].toLowerCase()}`} onClick={() => setColor(k)}>
                  <i style={{ '--k': `var(--c${k})` }} />
                </button>
              ))}
            </div>
          )}
          <button className="shut" onClick={() => focusRelic(0)}>
            Close
          </button>
        </div>
        {empty ? (
          <p className="verdict ok">Nothing in it yet. Choose at least one effect.</p>
        ) : isUnsure(c, r) ? (
          <p className="verdict ok" role="note">
            {bad[0]!.text}
          </p>
        ) : isBad(c, r) ? (
          <div className="verdict bad" role="alert" data-testid="illegal-warning">
            <Broken />
            <div>
              <b>{bad.every((b) => b.kind === 'curse') ? 'Not finished: a curse is missing' : 'The game could not have made this relic'}</b>
              {bad.map((b, i) => (
                <p key={i}>{b.text}</p>
              ))}
              <p className="dim">
                {fixable ? (
                  <>
                    
                    <button className="link" onClick={repair}>
                      Repair it
                    </button>
                  </>
                ) : (
                  'You can keep it, but the game may flag it.'
                )}
              </p>
            </div>
          </div>
        ) : (
          <p className="verdict ok">{isUniqueRelic(r) ? 'A unique relic. Its effects are fixed, so any change makes it illegal.' : 'The game could roll this relic.'}</p>
        )}
        {others.length > 0 && <p className="also">Also used by {others.join(', ')}. Changes apply there too.</p>}
      </div>
      <div className="pairs">
        <ul className="sockets">{r.foreign ? <EffectLines r={r} /> : [0, 1, 2].map(pair)}</ul>
        <div className="acts">
          {at >= 0 ? (
            <>
              <button onClick={() => want(at)}>Swap relic</button>
              <button onClick={() => unequip(at)}>Unequip</button>
            </>
          ) : (
            !r.foreign && <button onClick={equipHeld}>Equip</button>
          )}
          {!r.foreign && <button onClick={duplicate}>Duplicate</button>}
          <button onClick={() => askDelete([r.handle])}>Delete</button>
        </div>
      </div>
    </section>
  )
}
