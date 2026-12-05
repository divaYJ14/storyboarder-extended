// Tutorial runtime (vanilla, no webpack): loaded by main-window.html and shot-generator.html via
//   require('./js/tutorial').init({ window: 'main' | 'shot-generator' })
// welcome.html loads it with { window: 'welcome' } for the chapter list only (no chapter runs there;
// a started chapter waits as tutorials.pending until its window opens).
// Content lives in ./chapters.js (the only file to edit for new steps).
//
// Two stages:
//   overview – window darkened, one area left bright (spotlight); clicks into the dark do nothing,
//              only Esc or × end the tour. Starts by itself the first time its window opens.
//   detail   – purple frame around the area, nothing darkened, the app stays usable.
//
// Prefs (main process, @electron/remote):
//   tutorialsEnabled   master switch (default true)
//   tutorials.off.<id> chapter switched off      tutorials.done.<id> finished
//   tutorials.seen.<id> auto-start happened once  tutorials.pending   chapter to start when the SG opens
const { ipcRenderer } = require('electron')
const remote = require('@electron/remote')
const prefsModule = remote.require('./prefs')
const CHAPTERS = require('./chapters')

const OFF_HINT = 'Turn off: Help › Tutorials… or Preferences › Tutorials'

let WIN = 'main'
let active = null // { chapter, index, root, hole, bubble, timer }
let listEl = null
let listNote = null // welcome window: hint after "Start" (chapter waits for its window)

//#region prefs
const readPrefs = () => {
  const p = prefsModule.getPrefs('tutorial') || {}
  const t = p.tutorials || {}
  return { enabled: p.tutorialsEnabled !== false, off: t.off || {}, done: t.done || {}, seen: t.seen || {}, pending: t.pending || null }
}
const setPref = (keyPath, value) => {
  prefsModule.set(keyPath, value, true)
  ipcRenderer.send('tutorials:changed')
}
const statusOf = (ch, s = readPrefs()) =>
  s.done[ch.id] ? 'Done' : s.off[ch.id] ? 'Off' : s.seen[ch.id] ? 'Started' : 'Not started'
//#endregion

//#region helpers
const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
const button = (cls, text, onClick) => {
  const b = el('button', cls, text)
  b.type = 'button'
  b.addEventListener('click', e => { e.stopPropagation(); onClick(e) })
  return b
}
const targetsOf = step => (Array.isArray(step.target) ? step.target : [step.target]).filter(Boolean)

// rectangle of an element, cut to the scroll areas around it (a row half scrolled out counts only with its visible part)
const visibleRect = n => {
  const b = n.getBoundingClientRect()
  let r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
  for (let p = n.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p)
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
    const c = p.getBoundingClientRect()
    r = { left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) }
  }
  return r.right - r.left >= 1 && r.bottom - r.top >= 1 ? r : null
}
// union of the visible rectangles of all targets of a step (null if none is on screen)
const rectOf = step => {
  let r = null
  targetsOf(step).forEach(sel => {
    let nodes = []
    try { nodes = document.querySelectorAll(sel) } catch (err) { console.warn('[tutorial] bad selector', sel) }
    nodes.forEach(n => {
      const b = visibleRect(n)
      if (!b) return
      r = r
        ? { left: Math.min(r.left, b.left), top: Math.min(r.top, b.top), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) }
        : { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
    })
  })
  if (!r) return null
  // clamp to the window
  const vw = window.innerWidth, vh = window.innerHeight
  r = { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(vw, r.right), bottom: Math.min(vh, r.bottom) }
  if (r.right - r.left < 1 || r.bottom - r.top < 1) return null
  return r
}
//#endregion

//#region tour
const start = (id, { auto = false } = {}) => {
  const chapter = CHAPTERS.find(c => c.id === id)
  if (!chapter || !chapter.steps || !chapter.steps.length) return false
  if (chapter.window !== WIN) {
    // chapter belongs to the other window: main.js forwards (opens the Shot Generator if needed)
    ipcRenderer.send('tutorials:start', { id, window: chapter.window })
    if (WIN === 'welcome' && listEl) {
      // no storyboard open yet: keep the list, say when the chapter will start
      listNote = '“' + chapter.name + '” starts when you open a storyboard' +
        (chapter.window === 'shot-generator' ? ' and the Shot Generator.' : '.')
      renderList()
    } else {
      closeList()
    }
    return true
  }
  stop()
  closeList()
  if (!readPrefs().seen[id]) setPref('tutorials.seen.' + id, true)
  const overview = chapter.stage !== 'detail'
  const root = el('div', 'tut tut--' + (overview ? 'overview' : 'detail'))
  root.dataset.chapter = id
  const hole = el('div', overview ? 'tut__hole' : 'tut__frame')
  root.appendChild(hole)
  if (overview) {
    // catches every click into the dark; does not end the tour
    const block = el('div', 'tut__block')
    block.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
    block.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation() }, { passive: false })
    root.insertBefore(block, hole)
  }
  const bubble = el('div', 'tut-bubble')
  bubble.addEventListener('mousedown', e => e.stopPropagation())
  root.appendChild(bubble)
  document.body.appendChild(root)
  active = { chapter, index: 0, root, hole, bubble, overview, auto, timer: setInterval(place, 250) }
  window.addEventListener('resize', place)
  window.addEventListener('keydown', onKey, true)
  render()
  return true
}

const stop = () => {
  if (!active) return
  clearInterval(active.timer)
  window.removeEventListener('resize', place)
  window.removeEventListener('keydown', onKey, true)
  active.root.remove()
  active = null
}

const go = delta => {
  if (!active) return
  const n = active.index + delta
  if (n < 0) return
  if (n >= active.chapter.steps.length) { finish(); return }
  active.index = n
  render()
}
const finish = () => { if (active) setPref('tutorials.done.' + active.chapter.id, true); stop() }
const dontShowAgain = () => { if (active) setPref('tutorials.off.' + active.chapter.id, true); stop() }

const onKey = e => {
  if (!active) return
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); return }
  if (!active.overview) return
  // overview: the app behind is not usable, so its shortcuts must not fire either
  if (e.key === 'ArrowRight' || e.key === 'Enter') go(1)
  else if (e.key === 'ArrowLeft') go(-1)
  e.preventDefault()
  e.stopPropagation()
}

const render = () => {
  const { chapter, index, bubble } = active
  const step = chapter.steps[index]
  const total = chapter.steps.length
  const last = index === total - 1
  bubble.innerHTML = ''
  bubble.dataset.step = String(index + 1)

  const head = el('div', 'tut-bubble__head')
  head.appendChild(el('span', 'tut-bubble__chapter', chapter.name))
  head.appendChild(el('span', 'tut-bubble__count', (index + 1) + ' / ' + total))
  const x = button('tut-bubble__x', '×', stop)
  x.title = 'End tour (Esc)'
  head.appendChild(x)
  bubble.appendChild(head)

  const bar = el('div', 'tut-bubble__bar')
  for (let i = 0; i < total; i++) bar.appendChild(el('i', i <= index ? 'on' : ''))
  bubble.appendChild(bar)

  bubble.appendChild(el('div', 'tut-bubble__title', step.title || ''))
  bubble.appendChild(el('div', 'tut-bubble__text', step.text || ''))

  const foot = el('div', 'tut-bubble__foot')
  foot.appendChild(button('tut-link', "Don't show again", dontShowAgain))
  const sp = el('span', 'tut-sp')
  foot.appendChild(sp)
  if (!last) foot.appendChild(button('tut-btn tut-btn--ghost', 'Skip', finish))
  if (index > 0) foot.appendChild(button('tut-btn', 'Back', () => go(-1)))
  const next = button('tut-btn tut-btn--primary', last ? 'Done' : 'Next', () => go(1))
  foot.appendChild(next)
  bubble.appendChild(foot)
  bubble.appendChild(el('div', 'tut-bubble__off', OFF_HINT))

  place()
  next.focus({ preventScroll: true })
}

// position spotlight/frame and bubble; runs on every step, on resize and every 250 ms (layout changes)
const place = () => {
  if (!active) return
  const { hole, bubble, chapter, index, overview } = active
  const step = chapter.steps[index]
  const vw = window.innerWidth, vh = window.innerHeight
  const r = rectOf(step)
  const pad = overview ? 4 : 3
  if (r) {
    const L = Math.max(0, r.left - pad), T = Math.max(0, r.top - pad)
    const R = Math.min(vw, r.right + pad), B = Math.min(vh, r.bottom + pad)
    Object.assign(hole.style, { display: '', left: L + 'px', top: T + 'px', width: (R - L) + 'px', height: (B - T) + 'px' })
  } else {
    // target not on screen: darken everything (overview) or no frame (detail); bubble in the middle
    if (overview) Object.assign(hole.style, { display: '', left: '50%', top: '50%', width: '0px', height: '0px' })
    else hole.style.display = 'none'
  }

  const bw = bubble.offsetWidth, bh = bubble.offsetHeight
  const gap = 14, m = 8
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
  let side = null
  if (r) {
    const room = {
      right: vw - r.right - pad - gap - m >= bw,
      left: r.left - pad - gap - m >= bw,
      bottom: vh - r.bottom - pad - gap - m >= bh,
      top: r.top - pad - gap - m >= bh
    }
    side = step.place && room[step.place] ? step.place : ['right', 'left', 'bottom', 'top'].find(s => room[s]) || 'inside'
  }
  let left, top
  if (side === 'right' || side === 'left') {
    left = side === 'right' ? r.right + pad + gap : r.left - pad - gap - bw
    top = clamp((r.top + r.bottom) / 2 - Math.min(bh / 2, 40), m, vh - bh - m)
    const ay = clamp((r.top + r.bottom) / 2 - top, 12, bh - 12)
    bubble.style.setProperty('--ay', (ay - 5) + 'px')
  } else if (side === 'bottom' || side === 'top') {
    top = side === 'bottom' ? r.bottom + pad + gap : r.top - pad - gap - bh
    left = clamp((r.left + r.right) / 2 - bw / 2, m, vw - bw - m)
    const ax = clamp((r.left + r.right) / 2 - left, 14, bw - 14)
    bubble.style.setProperty('--ax', (ax - 5) + 'px')
  } else if (side === 'inside') {
    // area fills (nearly) the window: bubble inside it, top right corner
    left = clamp(r.right - bw - 24, m, vw - bw - m)
    top = clamp(r.top + 24, m, vh - bh - m)
  } else {
    left = (vw - bw) / 2
    top = (vh - bh) / 2
  }
  bubble.className = 'tut-bubble' + (side && side !== 'inside' ? ' tut-bubble--' + side : '')
  bubble.style.left = Math.round(left) + 'px'
  bubble.style.top = Math.round(top) + 'px'
}
//#endregion

//#region chapter list (Help › Tutorials…)
const closeList = () => {
  if (!listEl) return
  listEl.remove()
  listEl = null
  listNote = null
  window.removeEventListener('keydown', onListKey, true)
}
const onListKey = e => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeList() }
}
const openList = () => {
  stop()
  closeList()
  listEl = el('div', 'tut-list-wrap')
  listEl.addEventListener('mousedown', e => { if (e.target === listEl) closeList() })
  const panel = el('div', 'tut-list')
  listEl.appendChild(panel)
  document.body.appendChild(listEl)
  window.addEventListener('keydown', onListKey, true)
  renderList()
}
const renderList = () => {
  if (!listEl) return
  const panel = listEl.firstChild
  const s = readPrefs()
  panel.innerHTML = ''

  const head = el('div', 'tut-list__head')
  head.appendChild(el('span', 'tut-list__title', 'Tutorials'))
  head.appendChild(el('span', 'tut-sp'))
  head.appendChild(button('tut-bubble__x', '×', closeList))
  panel.appendChild(head)

  const master = el('div', 'tut-list__master')
  const ml = el('div')
  ml.appendChild(el('div', 'tut-list__name', 'Show tutorials'))
  ml.appendChild(el('div', 'tut-list__desc', 'Overview tours start by themselves the first time a window opens.'))
  master.appendChild(ml)
  master.appendChild(toggle(s.enabled, () => setPref('tutorialsEnabled', !s.enabled)))
  panel.appendChild(master)

  const groups = [['overview', 'Overview tours'], ['detail', 'Details']]
  groups.forEach(([stage, label]) => {
    const list = CHAPTERS.filter(c => (c.stage === 'detail' ? 'detail' : 'overview') === stage)
    if (!list.length) return
    panel.appendChild(el('div', 'tut-list__group', label))
    list.forEach(ch => {
      const st = statusOf(ch, s)
      const row = el('div', 'tut-list__row' + (s.enabled ? '' : ' dim'))
      row.dataset.chapter = ch.id
      const info = el('div', 'tut-list__info')
      const nm = el('div', 'tut-list__name', ch.name)
      const where = ch.window === 'shot-generator' ? 'Shot Generator' : 'Main window'
      if (where !== ch.name) nm.appendChild(el('span', 'tut-list__where', where))
      info.appendChild(nm)
      info.appendChild(el('div', 'tut-list__desc', ch.description + ' ' + ch.steps.length + (ch.steps.length === 1 ? ' step.' : ' steps.')))
      row.appendChild(info)
      row.appendChild(el('span', 'tut-list__status tut-st--' + st.toLowerCase().replace(' ', '-'), st === 'Done' ? '✓ Done' : st))
      row.appendChild(button('tut-btn', st === 'Done' ? 'Again' : 'Start', () => start(ch.id)))
      const t = toggle(!s.off[ch.id], () => setPref('tutorials.off.' + ch.id, !s.off[ch.id]))
      t.title = 'Show this chapter'
      row.appendChild(t)
      panel.appendChild(row)
    })
  })

  if (listNote) panel.appendChild(el('div', 'tut-list__note', listNote))

  const foot = el('div', 'tut-list__foot')
  foot.appendChild(button('tut-btn tut-btn--ghost', 'Reset progress', resetProgress))
  foot.appendChild(el('span', 'tut-list__hint', 'Also in Preferences › Tutorials'))
  foot.appendChild(el('span', 'tut-sp'))
  foot.appendChild(button('tut-btn tut-btn--primary', 'Done', closeList))
  panel.appendChild(foot)
}
const toggle = (on, onClick) => {
  const t = button('tut-toggle' + (on ? ' on' : ''), null, () => { onClick(); renderList() })
  t.setAttribute('role', 'switch')
  t.setAttribute('aria-checked', String(!!on))
  return t
}
// done/seen cleared, switches stay
const resetProgress = () => {
  prefsModule.set('tutorials.done', {}, true)
  prefsModule.set('tutorials.seen', {}, true)
  ipcRenderer.send('tutorials:changed')
  renderList()
}
//#endregion

//#region auto start
// Overview chapters of this window start once, when the window is visible and the first target is laid out.
let autoTimer = null
const windowReady = step => document.visibilityState === 'visible' && !!rectOf(step)
// returns false while the window is not ready yet (keep waiting), true when decided
const checkAuto = () => {
  if (active || listEl) return true
  // readiness: the first step of this window's first chapter is laid out
  const probe = CHAPTERS.find(c => c.window === WIN && c.stage !== 'detail') || CHAPTERS.find(c => c.window === WIN)
  if (!probe) return true // window without chapters (welcome window)
  if (!windowReady(probe.steps[0])) return false
  const s = readPrefs()
  // a chapter of this window requested from another window (e.g. SG tour started from the main window)
  const pending = s.pending && CHAPTERS.find(c => c.id === s.pending && c.window === WIN)
  if (pending) {
    setPref('tutorials.pending', null)
    start(pending.id)
    return true
  }
  if (!s.enabled) return true
  const ch = CHAPTERS.find(c => c.window === WIN && c.stage !== 'detail' && !s.off[c.id] && !s.done[c.id] && !s.seen[c.id])
  if (ch) start(ch.id, { auto: true })
  return true
}
const scheduleAuto = () => {
  clearInterval(autoTimer)
  let tries = 0
  // wait until the window is shown and laid out; give up after ~2 minutes (until the next open/reload)
  autoTimer = setInterval(() => {
    if (checkAuto() || ++tries > 240) clearInterval(autoTimer)
  }, 500)
}
//#endregion

const init = ({ window: w } = {}) => {
  WIN = w || 'main'
  ipcRenderer.on('tutorials:open', openList)
  ipcRenderer.on('tutorials:start', (event, id) => start(id))
  ipcRenderer.on('tutorials:changed', () => renderList())
  // Shot Generator window is reused (hidden/shown): look again each time it opens
  ipcRenderer.on('shot-generator:reload', scheduleAuto)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !active) scheduleAuto() })
  scheduleAuto()
  // dev/test hook
  window.__tutorial = { start, stop, openList, closeList, go, state: readPrefs, get active () { return active && { id: active.chapter.id, index: active.index } } }
}

module.exports = { init, start, stop, openList, CHAPTERS }
