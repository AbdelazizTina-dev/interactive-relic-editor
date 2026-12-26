import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { closestBuild, exactBuild, HEROES, isUniqueRelic, relicName, VESSELS } from '../core'
import type { HeroIndex, Outcome, Slots, WantedBuild } from '../core'
import { wearPlan } from './actions'
import { nameOf } from './effects'
import { plural } from './loadouts'
import { useChar } from './store'

function Offer({ plan, hero, title, children, go, onGo }: { plan: { vessel: number; slots: Slots; outcomes: Outcome[] } | null; hero: HeroIndex; title: string; children: ReactNode; go: string; onGo: () => void }) {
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

/** The two ways to put a build on: from the player's own relics, or exactly as it is. `linked` for one that came complete, by link. */
export function Offers({ build, hero, linked = false }: { build: WantedBuild; hero: HeroIndex; linked?: boolean }) {
  const c = useChar()
  const mine = useMemo(() => closestBuild(c, build, hero), [c, hero, build])
  const full = useMemo(() => exactBuild(c, build, hero), [c, hero, build])
  const missing = mine?.outcomes.filter((x) => x.result !== 'full') ?? []
  const earned = full?.made.filter((r) => isUniqueRelic(r)) ?? []
  const bare = linked ? [] : (full?.places.flatMap((p) => p.needsCurse) ?? [])
  const unread = full?.places.reduce((n, p) => n + p.unread, 0) ?? 0
  const recolored = linked ? (full?.places.filter((p) => p.recolored).length ?? 0) : 0
  return (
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
            <summary>
              {plural(mine.extraCurses.length, 'curse')} the {linked ? 'build' : 'picture'} does not have
            </summary>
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
        {full?.otherVessel && (
          <p className="fine">
            {HEROES[hero]} does not have {VESSELS.get(full.otherVessel)?.name} in your save, so it goes in {VESSELS.get(full.vessel)?.name}.
          </p>
        )}
        {recolored > 0 && <p className="fine">{plural(recolored, 'relic')} will have another color than in the build. The effects are the same.</p>}
        {unread > 0 && <p className="problem">{plural(unread, 'line')} could not be read and will be left out.</p>}
        {bare.length > 0 && <p className="problem">{bare.map(nameOf).join(', ')} always comes with a curse. Choose the curse above, or the relic will not be legal.</p>}
        {earned.length > 0 && <p className="problem">{earned.map((r) => relicName(r)).join(', ')} can only be earned once in the game, and you do not have {earned.length > 1 ? 'them' : 'it'}.</p>}
        {!!full?.unplaced.length && <p className="problem">None of your vessels takes the relic of slot {full.unplaced.map((s) => s + 1).join(' and ')}.</p>}
      </Offer>
    </div>
  )
}
