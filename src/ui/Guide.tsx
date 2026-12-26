/* A short guide to copying a build from a screenshot. It comes up once, on the first opened save, and again only when asked for. */
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { EXAMPLE } from './example'
import { Gem, Picture } from './art'
import { nameOf } from './effects'
import { get, set, use } from './store'

const KEY = 'relic-editor.guide'
/** For browsers that store nothing: at least not twice on one page. */
let done = false
const seen = () => {
  try {
    return done || localStorage.getItem(KEY) !== null
  } catch {
    return done
  }
}
const remember = () => {
  done = true
  try {
    localStorage.setItem(KEY, 'done')
  } catch {
    // Then it comes up again next time.
  }
}

/** Leaves the guide, and the screenshot window with it unless `stay`. */
export const endGuide = (stay = false) => {
  remember()
  set({ guide: null, ...(stay ? null : { dialog: null }) })
}
export const startGuide = (step: number) => set({ guide: step, dialog: step ? { kind: 'shot', files: [] } : null })

/** The example is what the third and fourth step show, already read. */
export const showsExample = (guide: number | null) => guide !== null && guide > 1

const STEPS: { at: string; title: string; text: string; go: string; picture?: ReactNode }[] = [
  { at: '[data-do=shot]', title: 'Seen a build you like?', text: 'Take a screenshot of it. The editor reads the relics and puts the same loadout together in your save.', go: 'Show me how' },
  {
    at: '.shot .drop', title: 'Drop in the picture', go: 'Next',
    text: 'From the game, a video or a guide. The effects have to be readable as English text, like here. For a build on two pages, add both pictures.',
    picture: (
      <div className="snap" aria-hidden="true">
        {EXAMPLE.map((r) => (
          <div key={r.slot}>
            <Gem r={{ handle: r.slot, itemId: 0, color: r.color!, deep: false, favorite: false, effects: [r.effects[0].id, r.effects[1].id, r.effects[2].id], curses: [0, 0, 0] }} />
            <span>
              {r.effects.map((e, i) => (
                <i key={i}>{e.id ? nameOf(e.id) : ''}</i>
              ))}
            </span>
          </div>
        ))}
      </div>
    ),
  },
  { at: '.shot .doubt', title: 'Check the orange lines', text: 'This is an example that was just read. A line the editor is unsure about turns orange. Compare it with the strip of the picture above it, then press Check or type the right name.', go: 'Next' },
  { at: '.shot .who-for, .shot .offers', title: 'Choose who it is for', text: 'Then use the closest relics you already have, or let the editor add the exact ones. Undo takes either back.', go: 'Use my own picture' },
] // prettier-ignore

const GAP = 14
export function Guide() {
  const step = use((s) => s.guide)
  const dialog = use((s) => s.dialog)
  const ready = use((s) => s.screen !== 'gate' && !s.relic && !s.waiting.length && !s.linked)
  useEffect(() => {
    // Whoever found the way alone needs no guide.
    if (dialog?.kind === 'shot' && get().guide === null) remember()
    if (step !== null || dialog || !ready || seen()) return
    const soon = setTimeout(() => startGuide(0), 700)
    return () => clearTimeout(soon)
  }, [step, dialog, ready])
  return step === null ? null : <Step key={step} n={step} />
}

function Step({ n }: { n: number }) {
  const { at, title, text, go, picture } = STEPS[n]!
  const box = useRef<HTMLDialogElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const words = useRef<HTMLDivElement>(null)
  const last = n === STEPS.length - 1
  const next = () => (last ? endGuide(true) : startGuide(n + 1))

  useEffect(() => {
    const d = box.current!
    // A window of its own above any other, so everything else rests and Tab stays inside.
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  /** Follows what it points at, which may still be moving, loading or scrolling. */
  useLayoutEffect(() => {
    let frame = 0
    let scrolled = false
    const place = () => {
      frame = requestAnimationFrame(place)
      const targets = [...document.querySelectorAll(at)].slice(0, at.includes(',') ? 2 : 1)
      if (!targets.length) return
      if (!scrolled) targets[0]!.scrollIntoView({ block: last ? 'start' : 'nearest' })
      scrolled = true
      const all = targets.map((t) => t.getBoundingClientRect())
      const left = Math.max(4, Math.min(...all.map((r) => r.left)) - 8)
      const top = Math.max(4, Math.min(...all.map((r) => r.top)) - 8)
      const right = Math.min(innerWidth - 4, Math.max(...all.map((r) => r.right)) + 8)
      const bottom = Math.min(innerHeight - 4, Math.max(...all.map((r) => r.bottom)) + 8)
      Object.assign(ring.current!.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` })
      const { offsetWidth: w, offsetHeight: h } = words.current!
      const beside = (x: number) => Math.max(16, Math.min(x, innerWidth - w - 16))
      const [x, y] =
        bottom + GAP + h < innerHeight ? [beside(left), bottom + GAP]
        : top - GAP - h > 0 ? [beside(left), top - GAP - h]
        : right + GAP + w < innerWidth ? [right + GAP, Math.max(16, Math.min(top, innerHeight - h - 16))]
        : left - GAP - w > 0 ? [left - GAP - w, Math.max(16, Math.min(top, innerHeight - h - 16))]
        : [beside(right - w), innerHeight - h - 12] // prettier-ignore
      Object.assign(words.current!.style, { left: `${x}px`, top: `${y}px` })
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [at, last])

  return (
    <dialog ref={box} className="guide" aria-labelledby="guide-title" aria-describedby="guide-text" onCancel={(e) => (e.preventDefault(), endGuide())} onClose={() => box.current?.open || endGuide()}>
      <div ref={ring} className="ring" onClick={() => !n && next()} />
      <div ref={words} className="bubble">
        <p className="count">
          {n + 1} of {STEPS.length}
        </p>
        <h2 id="guide-title">{title}</h2>
        {picture}
        <p id="guide-text">{text}</p>
        <div className="acts">
          <button className="go" autoFocus onClick={next}>
            {!n && <Picture />}
            {go}
          </button>
          <button onClick={() => endGuide()}>{last ? 'Done' : 'Skip'}</button>
        </div>
      </div>
    </dialog>
  )
}
