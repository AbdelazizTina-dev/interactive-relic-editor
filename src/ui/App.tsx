import { Component, useEffect } from 'react'
import type { ReactNode } from 'react'
import { back, clearSlot, closeFile, equipHeld, focusRelic, fromHash, keepUnsaved, offerBuild, openSlot, redo, takeLink, toggleMid, turn, undo, unequip, unsaved, want } from './actions'
import { Goblet, Picture } from './art'
import { Key } from './bits'
import { Dialogs } from './Dialogs'
import { cancelDrag, listenForDrags } from './drag'
import { $ } from './flight'
import { Gate } from './Gate'
import { endGuide, Guide } from './Guide'
import { Loadout } from './Loadout'
import { compare, plural, slotsOf } from './loadouts'
import { People } from './People'
import { charOf, docOf, get, set, use } from './store'

export function App() {
  const screen = use((s) => s.screen)
  useEffect(() => {
    document.body.dataset.screen = screen
  }, [screen])
  const offer = use((s) => !!s.build && !!s.file && !s.dialog)
  useEffect(() => {
    if (offer) offerBuild()
  }, [offer])
  useEffect(() => {
    const stop = listenForDrags()
    const stopKeeping = keepUnsaved()
    const leave = (e: BeforeUnloadEvent) => unsaved() && e.preventDefault()
    addEventListener('hashchange', fromHash)
    addEventListener('beforeunload', leave)
    document.addEventListener('keydown', onKey)
    document.addEventListener('paste', onPaste)
    document.addEventListener('dragover', onFileOver)
    document.addEventListener('drop', onFileDrop)
    fromHash()
    return () => {
      stop()
      stopKeeping()
      removeEventListener('hashchange', fromHash)
      removeEventListener('beforeunload', leave)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('dragover', onFileOver)
      document.removeEventListener('drop', onFileDrop)
    }
  }, [])
  return (
    <>
      <Broke>
        {screen !== 'gate' && <Bar />}
        <main id="app">{screen === 'gate' ? <Gate /> : screen === 'characters' ? <People /> : <Loadout />}</main>
        {screen === 'loadout' && <Foot />}
        <Dialogs />
        <Guide />
        <Toast />
      </Broke>
      <div id="air" aria-hidden="true" />
    </>
  )
}

/** Shown instead of a blank page if something goes wrong. */
class Broke extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="broke" role="alert">
        <h1>Something went wrong</h1>
        <p>Your save file on disk has not been touched. Going one step back usually helps.</p>
        <div className="acts">
          <button
            className="go"
            onClick={() => {
              const s = get()
              if (s.file && docOf(s).past.length) undo()
              set({ relic: 0, slot: null, dialog: null, screen: s.file ? 'characters' : 'gate' })
              this.setState({ failed: false })
            }}
          >
            Undo the last step
          </button>
          <button onClick={() => location.reload()}>Start over</button>
        </div>
      </main>
    )
  }
}

function Bar() {
  const doc = use(docOf)
  const docs = use((s) => s.docs)
  const screen = use((s) => s.screen)
  const file = use((s) => s.file)
  const n = Object.values(docs).reduce((sum, d) => sum + (d.original === d.now ? 0 : compare(d.original, d.now).count), 0)
  return (
    <header id="bar">
      <span className="seal">
        <Goblet />
      </span>
      <h1 tabIndex={-1}>{screen === 'loadout' ? 'Relic Rites' : 'Choose a Nightfarer'}</h1>
      {file && (
        <button className="go" data-do="shot" title="Or drop or paste a picture anywhere" onClick={() => set({ dialog: { kind: 'shot', files: [] } })}>
          <Picture />
          Build from screenshot
        </button>
      )}
      <div className="tools">
        {screen === 'characters' && <button onClick={closeFile}>Close save</button>}
        <button data-do="undo" disabled={!doc.past.length} onClick={undo}>
          Undo
        </button>
        <button data-do="redo" disabled={!doc.future.length} onClick={redo}>
          Redo
        </button>
        <button className={n ? 'lit' : ''} onClick={() => set({ dialog: { kind: 'save' } })}>
          {n ? `Save ${plural(n, 'change')}` : 'Save'}
        </button>
      </div>
    </header>
  )
}

function Foot() {
  const slot = use((s) => s.slot)
  const relic = use((s) => s.relic)
  const mid = use((s) => s.mid)
  const wanted = use((s) => s.want)
  const at = use((s) => (s.relic ? slotsOf(charOf(s).heroes[s.hero]!).indexOf(s.relic) : -1))
  const hint = (key: string, text: string, act?: () => void) =>
    act ? (
      <button key={key} onClick={act}>
        <Key>{key}</Key>
        <b>{text}</b>
      </button>
    ) : (
      <span key={key}>
        <Key>{key}</Key>
        <b>{text}</b>
      </span>
    )
  return (
    <footer id="foot">
      {slot !== null ? (
        <>
          {hint('Esc', 'All relics', () => openSlot(null))}
          {hint('↑↓', 'Choose')}
          {hint('Enter', 'Place')}
          {hint('Del', 'Clear slot', () => clearSlot(slot))}
        </>
      ) : relic ? (
        <>
          {hint('Esc', 'Close', () => focusRelic(0))}
          {at >= 0 ? [hint('S', 'Swap relic', () => want(at)), hint('X', 'Unequip', () => unequip(at))] : hint('F', 'Equip', equipHeld)}
          {hint('P', 'Presets', () => toggleMid('presets'))}
        </>
      ) : (
        <>
          {wanted !== null ? hint('Esc', 'Cancel', back) : hint('Esc', mid && mid !== 'detail' ? 'Close' : 'Nightfarers', back)}
          {hint('/', 'Search', () => $('#tq')?.focus())}
          {hint('↓', 'Change vessel', () => toggleMid('vessels'))}
          {hint('P', 'Presets', () => toggleMid('presets'))}
          {hint('V', mid === 'detail' ? 'Hide details' : 'Detailed view', () => toggleMid('detail'))}
        </>
      )}
    </footer>
  )
}

function Toast() {
  const t = use((s) => s.toast)
  return (
    <div id="toast" role="status" className={t ? 'on' : ''}>
      {t && (
        <>
          <span>{t.text}</span>
          {t.undo && <button onClick={undo}>Undo</button>}
        </>
      )}
    </div>
  )
}

/** A picture pasted or dropped anywhere is taken as a build to copy. Without a save it waits for one. */
function takePictures(list: FileList | undefined): boolean {
  const files = [...(list ?? [])].filter((f) => f.type.startsWith('image/'))
  const s = get()
  // The guide gives way to a real picture. Any other window keeps its own business.
  if (!files.length || (s.dialog && s.dialog.kind !== 'shot')) return false
  if (!s.file) set({ waiting: [...s.waiting, ...files] })
  else {
    if (s.guide !== null) endGuide(true)
    set({ dialog: { kind: 'shot', files } })
  }
  return true
}
/** A build link pasted anywhere opens here, beside the save that is already open. */
function takePastedLink(text: string): boolean {
  const { dialog } = get()
  if (dialog && dialog.kind !== 'share' && dialog.kind !== 'build') return false
  if (!takeLink(text)) return false
  if (get().build) set({ dialog: null })
  return true
}
const onPaste = (e: ClipboardEvent) => (takePictures(e.clipboardData?.files) || takePastedLink(e.clipboardData?.getData('text') ?? '')) && e.preventDefault()
const onFileOver = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault()
/** Left alone, the browser would leave the page and show the file. */
function onFileDrop(e: DragEvent) {
  if (!e.dataTransfer?.files.length || e.defaultPrevented) return
  e.preventDefault()
  takePictures(e.dataTransfer.files)
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement
  const input = t instanceof HTMLInputElement ? t : null
  const s = get()
  if (!s.file || s.guide !== null) return
  if ((e.ctrlKey || e.metaKey) && !input?.value && !s.dialog && /^[zy]$/i.test(e.key)) {
    e.preventDefault()
    return e.key.toLowerCase() === 'y' || e.shiftKey ? redo() : undo()
  }
  if (s.dialog || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
  if (e.key === 'Escape') {
    if (cancelDrag()) return
    if (input?.type === 'search' && input.value) {
      e.preventDefault()
      return set(input.id === 'q' ? { q: '', cursor: -1 } : { tq: '' })
    }
    return back()
  }
  if (s.screen !== 'loadout' || input || t instanceof HTMLSelectElement) return
  const at = s.relic ? slotsOf(charOf(s).heroes[s.hero]!).indexOf(s.relic) : -1
  const acts: Record<string, (() => void) | false> = {
    '/': () => ($('#q') ?? $('#tq'))?.focus(),
    ArrowDown: () => toggleMid('vessels'),
    q: () => turn(-1),
    e: () => turn(1),
    p: () => toggleMid('presets'),
    v: !s.relic && (() => toggleMid('detail')),
    s: at >= 0 && (() => want(at)),
    x: at >= 0 && (() => unequip(at)),
    f: !!s.relic && at < 0 && equipHeld,
  }
  const act = acts[e.key.length === 1 ? e.key.toLowerCase() : e.key]
  if (!act) return
  e.preventDefault()
  act()
}
