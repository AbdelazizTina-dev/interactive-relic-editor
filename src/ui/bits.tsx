/* Small pieces shared by several screens. */
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { relicName } from '../core'
import type { Relic } from '../core'
import { set, useChar } from './store'
import { Badge, Broken, frame, Gem } from './art'
import { faults, isBad, kindOf, nameOf } from './effects'

export const FxBadge = ({ id }: { id: number }) => <Badge kind={id ? kindOf(id) : ''} />

export function Flag({ r }: { r: Relic }) {
  const c = useChar()
  return isBad(c, r) ? (
    <span className="flag" title={faults(c, r)[0]!.text}>
      <Broken />
      <i>Illegal</i>
    </span>
  ) : r.effects.some(Boolean) ? null : (
    <span className="hint">No effects yet</span>
  )
}

/** A relic's picture, followed as it moves between places. */
export const Nest = ({ r, as = 'r' }: { r: Relic; as?: string }) => (
  <span className="nest" data-f={`${as}${r.handle}`}>
    <Gem r={r} />
  </span>
)

export const EffectLines = ({ r, span }: { r: Relic; span?: boolean }) =>
  r.effects.map((id, i) => {
    // Inside a button only inline elements are allowed.
    const Line = span ? 'span' : 'li'
    return id ? (
      <Line key={i} className="line">
        <FxBadge id={id} />
        <span>
          {nameOf(id)}
          {r.curses[i] ? <em>{nameOf(r.curses[i])}</em> : null}
        </span>
      </Line>
    ) : null
  })

/** As in the game, the relic under the pointer is described at the bottom left. */
export const Detail = ({ r }: { r: Relic | undefined }) =>
  r ? (
    <div className="detail" id="detail">
      <div className={`tile big ${frame(r)}`}>
        <span className="nest">
          <Gem r={r} />
        </span>
      </div>
      <div className="words">
        <h3>
          {relicName(r)}
          <Flag r={r} />
        </h3>
        <ul>
          <EffectLines r={r} />
        </ul>
      </div>
    </div>
  ) : (
    <div className="detail" id="detail">
      <div className="words">
        <h3>No relic</h3>
        <p>Select a slot to fill it.</p>
      </div>
    </div>
  )

export const Key = ({ children }: { children: ReactNode }) => <i className="key">{children}</i>

export function Modal({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  const close = () => set({ dialog: null })
  return (
    <dialog ref={ref} className={className} aria-label={title} onCancel={(e) => (e.preventDefault(), close())} onClick={(e) => e.target === ref.current && close()}>
      <div className="head">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  )
}

/** A button that opens the file picker. The chosen file's text goes to `onText`. */
export function OpenText({ accept, label, onText }: { accept: string; label: string; onText: (text: string, name: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <button onClick={() => ref.current!.click()}>{label}</button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        aria-label={label}
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onText(await f.text(), f.name)
        }}
      />
    </>
  )
}
