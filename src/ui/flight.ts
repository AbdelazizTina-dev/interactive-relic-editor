/* Things travel from where they were to where they are. Elements marked data-f="key" are followed
   across renders: a flying copy covers the way while the real one waits, hidden, at its place. */
export const calm = matchMedia('(prefers-reduced-motion: reduce)')
const EASE = 'cubic-bezier(.2,.9,.25,1)'

export const $ = <T extends HTMLElement = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T>(s)
export const $$ = (s: string, el: ParentNode = document) => [...el.querySelectorAll<HTMLElement>(s)]
export const wide = () => innerWidth >= 900
export const finePointer = () => matchMedia('(pointer: fine)').matches
export const air = () => $('#air')!

const flying = new Map<string, HTMLElement>()
let startAt: Record<string, DOMRect> = {}
/** Makes the next flight of this key begin somewhere else, such as where a drag ended. */
export const startFrom = (key: string, from: DOMRect | undefined) => {
  if (from?.width) startAt[key] = from
}

export function rects() {
  const m = new Map<string, DOMRect>()
  for (const el of $$('[data-f]')) {
    const b = (flying.get(el.dataset.f!) ?? el).getBoundingClientRect()
    if (b.width && b.bottom > 0 && b.top < innerHeight) m.set(el.dataset.f!, b)
  }
  for (const k in startAt) m.set(k, startAt[k]!)
  startAt = {}
  return m
}

export function fly(was: Map<string, DOMRect>) {
  for (const c of flying.values()) c.getAnimations().forEach((a) => a.cancel())
  if (calm.matches) return
  const grid = $('.tray-grid')?.getBoundingClientRect()
  const plans: { el: HTMLElement; key: string; a: DOMRect; b: DOMRect }[] = []
  for (const el of $$('[data-f]')) {
    const key = el.dataset.f!
    const a = was.get(key)
    if (!a) continue
    const b = el.getBoundingClientRect()
    if (!b.width || b.top > innerHeight || b.bottom < 0) continue
    if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) + Math.abs(a.width - b.width) < 6) continue
    if (grid && el.closest('.tray-grid') && (b.top > grid.bottom || b.bottom < grid.top)) continue
    plans.push({ el, key, a, b })
  }
  for (const { el, key, a, b } of plans) {
    const c = el.firstElementChild!.cloneNode(true) as HTMLElement
    Object.assign(c.style, { position: 'fixed', left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px`, transformOrigin: '0 0' })
    air().append(c)
    flying.set(key, c)
    el.style.visibility = 'hidden'
    const an = c.animate(
      [{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width},${a.height / b.height})` }, { transform: 'none' }],
      { duration: 420, easing: EASE },
    )
    an.onfinish = an.oncancel = () => {
      if (flying.get(key) !== c && flying.has(key)) return c.remove()
      flying.delete(key)
      c.remove()
      el.style.visibility = ''
    }
  }
}

/** Plays a CSS animation class once, also when it is already on. */
export function flash(el: Element | null | undefined, name: string) {
  if (!el) return
  el.classList.remove(name)
  void (el as HTMLElement).offsetWidth
  el.classList.add(name)
  el.addEventListener('animationend', () => el.classList.remove(name), { once: true })
}

/** An effect's name glides from the list into its slot. */
export function land(text: string, from: DOMRect | undefined, slot: number) {
  const el = $(`[data-slot="${slot}"]`)
  if (!el) return
  flash(el, 'landed')
  flash($('.bignest'), 'bloom')
  if (calm.matches || !from) return
  const b = el.getBoundingClientRect()
  const c = document.createElement('div')
  c.className = 'ghost'
  c.textContent = text
  Object.assign(c.style, { left: `${from.left}px`, top: `${from.top}px`, maxWidth: `${from.width}px` })
  air().append(c)
  c.animate(
    [{ transform: 'none', opacity: 1 }, { transform: `translate(${b.left + 34 - from.left}px,${b.top + 4 - from.top}px)`, opacity: 0.2 }],
    { duration: 260, easing: EASE },
  ).onfinish = () => c.remove()
}

export function shake(el: Element | null) {
  if (!calm.matches) el?.animate([{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], 160)
}
export const scrollTo = (s: string) => $(s)?.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' })
