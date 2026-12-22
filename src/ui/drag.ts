/* Drag and drop with pointer events: a mouse picks up at once, a finger after a short hold so that lists
   still scroll. Dragging only paints the page directly; nothing re-renders until the drop. */
import { equip, equipped, hero, place, unequip } from './actions'
import { isCurse, nameOf, objection } from './effects'
import { $, $$, air, calm, startFrom } from './flight'

import { refusal, relicOf } from './loadouts'
import { relicPicture } from './art'
import { charOf, get } from './store'

interface Hold {
  src: HTMLElement
  x: number
  y: number
  touch: boolean
  relic: number
  fx: number
  timer?: ReturnType<typeof setTimeout>
}
interface Drag extends Hold {
  ghost: HTMLElement
  over: HTMLElement | null
  px: number
  tilt: number
}
let hold: Hold | null = null
let drag: Drag | null = null
let dragged = false
export const dragging = () => !!drag
const relicNow = (handle: number) => relicOf(charOf(get()), handle)

function start(x: number, y: number) {
  const h = hold!
  hold = null
  const relic = h.relic ? relicNow(h.relic) : relicNow(get().relic)
  if (!relic) return
  const ghost = document.createElement('div')
  if (h.fx) {
    ghost.className = 'ghost lift'
    ghost.textContent = nameOf(h.fx)
  } else {
    ghost.className = 'ghostgem'
    const img = document.createElement('img')
    img.className = 'gem'
    img.src = relicPicture(relic)
    ghost.append(img)
  }
  air().append(ghost)
  drag = { ...h, ghost, over: null, px: x, tilt: 0 }
  document.body.classList.add('dragging')
  ;(h.src.closest('.fx') ?? h.src).classList.add('taken')
  if (h.fx)
    for (const s of $$('.sockets [data-slot]')) {
      const i = +s.dataset.slot!
      if (isCurse(h.fx) === i > 2) s.classList.add(objection(relic, i, h.fx) ? 'wouldbreak' : 'wouldfit')
    }
  else for (const s of $$('[data-eq]')) s.classList.add(refusal(hero().vessel, +s.dataset.eq!, relic) ? 'wontfit' : 'wouldfit')
  moveTo(x, y)
}

function moveTo(x: number, y: number) {
  const d = drag!
  d.tilt = d.tilt * 0.8 + Math.max(-9, Math.min(9, (x - d.px) * 0.6)) * 0.2
  d.px = x
  d.ghost.style.transform = `translate(${x}px,${y}px) translate(${d.fx ? '-24px,-50%' : '-50%,-50%'}) rotate(${calm.matches ? 0 : d.tilt}deg)`
  let over: HTMLElement | null = null
  if (d.fx) {
    // Anywhere on the relic will do: the nearest slot of the right kind takes it.
    const box = $('.focusbox')?.getBoundingClientRect()
    if (box && x > box.left && x < box.right && y > box.top && y < box.bottom) {
      const all = $$('.sockets [data-slot]')
      const own = all.filter((s) => isCurse(d.fx) === +s.dataset.slot! > 2)
      let best = Infinity
      for (const s of own.length ? own : all) {
        const b = s.getBoundingClientRect()
        const far = Math.abs((b.top + b.bottom) / 2 - y)
        if (far < best) [best, over] = [far, s]
      }
    }
  } else {
    const at = document.elementFromPoint(x, y)
    over = at?.closest<HTMLElement>('[data-eq]') ?? at?.closest<HTMLElement>('#side') ?? null
  }
  if (over === d.over) return
  d.over?.classList.remove('over')
  over?.classList.add('over')
  d.over = over
}

const MARKS = ['taken', 'wouldbreak', 'wouldfit', 'wontfit', 'over']
function stop(drop: boolean) {
  const d = drag
  drag = null
  if (!d) return
  document.body.classList.remove('dragging')
  $$(MARKS.map((m) => '.' + m).join()).forEach((s) => s.classList.remove(...MARKS))
  const at = d.ghost.getBoundingClientRect()
  d.ghost.remove()
  if (!drop || !d.over) return
  if (d.fx) return place(d.fx, +d.over.dataset.slot!, at)
  if (d.over.id === 'side') {
    const from = equipped().indexOf(d.relic)
    if (from < 0) return
    startFrom(`r${d.relic}`, at)
    unequip(from)
  } else {
    startFrom(`r${d.relic}`, at)
    equip(d.relic, +d.over.dataset.eq!)
  }
}

/** Ends a drag without dropping. True if there was one. */
export function cancelDrag() {
  if (!drag) return false
  stop(false)
  return true
}

export function listenForDrags() {
  const all = new AbortController()
  const on = { signal: all.signal }
  const letGo = () => {
    clearTimeout(hold?.timer)
    hold = null
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      dragged = false
      if (e.button || drag || !e.isPrimary || get().dialog || get().picked) return
      const src = (e.target as Element).closest<HTMLElement>('[data-fx],[data-relic],[data-eq] .main')
      if (!src) return
      const eq = src.closest<HTMLElement>('[data-eq]')
      const relic = eq ? equipped()[+eq.dataset.eq!]! : +(src.dataset.relic ?? 0)
      const fx = +(src.dataset.fx ?? 0)
      if (!relic && !fx) return
      const h: Hold = (hold = { src, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', relic, fx })
      if (h.touch) h.timer = setTimeout(() => hold === h && start(h.x, h.y), 220)
    },
    on,
  )
  document.addEventListener(
    'pointermove',
    (e) => {
      if (drag) return moveTo(e.clientX, e.clientY)
      if (!hold || Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 6) return
      if (hold.touch) letGo()
      else start(e.clientX, e.clientY)
    },
    on,
  )
  document.addEventListener(
    'pointerup',
    () => {
      letGo()
      if (!drag) return
      dragged = true
      stop(true)
      setTimeout(() => (dragged = false))
    },
    on,
  )
  document.addEventListener('pointercancel', () => (letGo(), stop(false)), on)
  // The click that ends a drag is not a click.
  document.addEventListener('click', (e) => dragged && ((dragged = false), e.preventDefault(), e.stopPropagation()), { ...on, capture: true })
  document.addEventListener('touchmove', (e) => drag && e.preventDefault(), { ...on, passive: false })
  document.addEventListener('contextmenu', (e) => drag && e.preventDefault(), on)
  document.addEventListener('dragstart', (e) => e.preventDefault(), on)
  // Keeps the cursor in the search box while effects are clicked.
  document.addEventListener('mousedown', (e) => (e.target as Element).closest('.fx') && e.preventDefault(), on)
  return () => all.abort()
}
