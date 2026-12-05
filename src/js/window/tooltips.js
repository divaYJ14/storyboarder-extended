// Explanation pop-ups ("tips") for the windows without React: main window, welcome, preferences.
// Same look and behaviour as the Shot Generator's components/Tip (CSS in css/tip.css):
// title, shortcut if there is one, one sentence. Shows after 600 ms of hovering, right away on the
// next element while one is (or was just) open, hides on click, wheel and when the window loses focus.
//
// Markup: <button data-tip="Undo" data-tip-text="Takes back the last change." data-tip-keys="Ctrl+Z" data-tip-place="bottom">
// data-tip-place: top | bottom (default) | left | right; at the window edge it flips.
// Use data-tip instead of title="" (no double hints). Texts are plain English text nodes, so the
// dom-translator (fork-ui table) translates them like the Shot Generator tips.
//
// Old upstream markup (data-tooltip-title/-description/-keys/-position) is converted on init, so
// nothing uses the old Tether tooltips any more.
// Fallback: a remaining native title="" (often set by code at runtime) is turned into a tip when the
// mouse comes over it: short labels become the tip title, sentences a tip with text only. So there is
// never a second, native hint, and the look is the same everywhere.

const DELAY = 600
const CHAIN = 400 // ms after hiding in which the next tip shows without delay

let enabled = null
let installed = false
let box = null
let hideNow = () => {}

const readEnabled = () => {
  if (enabled !== null) return enabled
  try {
    enabled = require('@electron/remote').require('./prefs').getPrefs('tips').enableTooltips !== false
  } catch (e) {
    enabled = true
  }
  return enabled
}

const isMac = process.platform === 'darwin'
// 'CmdOrCtrl+Shift+z' -> 'Ctrl+Shift+Z', '7|Option' -> '7 / Alt'
const formatKeys = keys => {
  if (!keys) return ''
  return String(keys).split('|').map(k => k.trim()).filter(Boolean).map(combo =>
    combo.split('+').map(p => {
      if (/^(CmdOrCtrl|CommandOrControl)$/i.test(p)) return isMac ? 'Cmd' : 'Ctrl'
      if (/^(Option|Alt)$/i.test(p)) return isMac ? 'Option' : 'Alt'
      if (p.length === 1) return p.toUpperCase()
      return p
    }).join('+')
  ).join(' / ')
}

const PLACES = { top: 'top', bottom: 'bottom', left: 'left', right: 'right' }
const placeOf = pos => {
  if (!pos) return null
  const first = String(pos).trim().split(/\s+/)[0]
  return PLACES[first] || null
}
const stripHtml = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

// Upstream data-tooltip-* -> data-tip-* (keeps the element's text, drops the old attributes)
const convert = el => {
  if (!el || !el.dataset) return
  const d = el.dataset
  if (d.tooltipTitle && !d.tip) {
    d.tip = d.tooltipTitle
    const text = stripHtml(d.tooltipDescription)
    if (text) d.tipText = text
    const keys = formatKeys(d.tooltipKeys)
    if (keys) d.tipKeys = keys
    const place = placeOf(d.tooltipPosition)
    if (place) d.tipPlace = place
  }
  for (const k of ['tooltip', 'tooltipTitle', 'tooltipDescription', 'tooltipKeys', 'tooltipPosition']) delete d[k]
  // the new tip replaces a native title on the same element
  if (d.tip && el.hasAttribute('title')) el.removeAttribute('title')
}

const isSentence = t => t.length > 40 || /[.:!?]\s|[.!?]$/.test(t)
// native title -> tip (on hover, also again when code set a new title meanwhile)
const adoptTitle = el => {
  const t = (el.getAttribute('title') || '').trim()
  el.removeAttribute('title')
  if (!t) return
  if (el.dataset.tip && !el.dataset.tipAuto) return // a written tip wins
  el.dataset.tipAuto = '1'
  if (isSentence(t)) { el.dataset.tip = ''; el.dataset.tipText = t } else { el.dataset.tip = t; delete el.dataset.tipText }
}

const render = el => {
  if (!box) {
    box = document.createElement('div')
    box.className = 'sg-tip'
  }
  box.textContent = ''
  box.className = 'sg-tip'
  box.style.left = '-9999px'
  box.style.top = '-9999px'
  const head = el.getAttribute('data-tip')
  const text = el.getAttribute('data-tip-text')
  if (head) {
    const title = document.createElement('div')
    title.className = 'sg-tip__title'
    const span = document.createElement('span')
    span.textContent = head
    title.appendChild(span)
    const keys = el.getAttribute('data-tip-keys')
    if (keys) {
      const kbd = document.createElement('kbd')
      kbd.className = 'sg-tip__keys'
      kbd.textContent = keys
      title.appendChild(kbd)
    }
    box.appendChild(title)
  }
  if (text) {
    const t = document.createElement('div')
    t.className = 'sg-tip__text' + (head ? '' : ' sg-tip__text--only')
    t.textContent = text
    box.appendChild(t)
  }
  document.body.appendChild(box)
  position(el)
}

// Same placement rules as components/Tip
const position = el => {
  const r = el.getBoundingClientRect()
  const w = box.offsetWidth, h = box.offsetHeight
  const W = window.innerWidth, H = window.innerHeight
  let place = el.getAttribute('data-tip-place') || 'bottom'
  let left, top
  if (place === 'right') {
    left = r.right + 10
    top = r.top + r.height / 2 - 16
    if (left + w > W - 4) { place = 'left'; left = r.left - 10 - w }
  } else if (place === 'left') {
    left = r.left - 10 - w
    top = r.top + r.height / 2 - 16
    if (left < 4) { place = 'right'; left = r.right + 10 }
  } else {
    left = r.left + r.width / 2 - w / 2
    top = place === 'top' ? r.top - 8 - h : r.bottom + 8
    if (place !== 'top' && top + h > H - 4) { place = 'top'; top = r.top - 8 - h }
    else if (place === 'top' && top < 4) { place = 'bottom'; top = r.bottom + 8 }
  }
  const cl = Math.max(4, Math.min(W - w - 4, left))
  top = Math.max(4, Math.min(H - h - 4, top))
  if (place === 'top' || place === 'bottom') {
    const ax = Math.max(8, Math.min(w - 18, r.left + r.width / 2 - cl - 5))
    box.style.setProperty('--ax', ax + 'px')
  } else {
    box.style.removeProperty('--ax')
  }
  box.className = 'sg-tip sg-tip--' + place
  box.style.left = cl + 'px'
  box.style.top = top + 'px'
}

const install = () => {
  if (installed) return
  installed = true
  let timer = null
  let current = null // element under the mouse with data-tip
  let shown = false
  let hiddenAt = 0
  let blocked = null // element clicked: no tip again until the mouse leaves it

  const remove = () => { if (box && box.parentNode) box.parentNode.removeChild(box) }
  const hide = () => {
    clearTimeout(timer)
    if (shown) hiddenAt = Date.now()
    shown = false
    remove()
  }
  hideNow = () => { hide(); current = null }
  const findTip = target => {
    if (!target || !target.closest) return null
    // every native title on the way up becomes a tip (else the browser shows an ancestor's title as a
    // second hint); SVG <title> children are not attributes and stay. The nearest tip is shown.
    for (let a = target.closest('[title]'); a; a = a.parentElement && a.parentElement.closest('[title]')) adoptTitle(a)
    const el = target.closest('[data-tip]')
    if (!el || el.dataset.tipIgnore || !(el.getAttribute('data-tip') || el.getAttribute('data-tip-text'))) return null
    return el
  }
  const show = el => {
    if (!el.isConnected || el.dataset.tipIgnore) return
    shown = true
    render(el)
  }
  const onOver = e => {
    // late-added upstream markup
    const old = e.target && e.target.closest ? e.target.closest('[data-tooltip-title]') : null
    if (old) convert(old)
    const el = findTip(e.target)
    if (el === current) return
    if (current && el !== current) blocked = null
    current = el
    clearTimeout(timer)
    if (!el || el === blocked) { if (shown) hide(); return }
    if (shown || Date.now() - hiddenAt < CHAIN) {
      show(el)
    } else {
      timer = setTimeout(() => { if (current === el && el.isConnected) show(el) }, DELAY)
    }
  }
  const onDown = e => {
    blocked = findTip(e.target)
    clearTimeout(timer)
    shown = false
    hiddenAt = 0
    remove()
  }
  const onLeaveWindow = e => { if (!e.relatedTarget) { current = null; hide() } }
  document.addEventListener('mouseover', onOver, true)
  document.addEventListener('mousedown', onDown, true)
  document.addEventListener('mouseout', onLeaveWindow, true)
  window.addEventListener('blur', hide)
  window.addEventListener('wheel', hide, true)
  window.addEventListener('keydown', hide, true)
}

const convertAll = () => {
  for (const el of document.querySelectorAll('[data-tooltip], [data-tooltip-title]')) convert(el)
  for (const el of document.querySelectorAll('[data-tip][title]')) {
    if (el.dataset.tipAuto) adoptTitle(el)
    else el.removeAttribute('title')
  }
}

const init = () => {
  convertAll()
  if (!readEnabled()) {
    // preference off: no tips, and no native titles either
    document.addEventListener('mouseover', e => { const t = e.target && e.target.closest ? e.target.closest('[title]') : null; if (t) t.removeAttribute('title') }, true)
    return false
  }
  install()
  return true
}

// kept for the old call sites
const update = () => { convertAll() }
const setupTooltipForElement = el => { convert(el); return null }
const housekeeping = () => {}
const getPrefs = () => { enabled = null; readEnabled() }
const closeAll = () => hideNow()
const setIgnore = (el, value) => {
  if (!el) return
  if (value) el.dataset.tipIgnore = '1'
  else delete el.dataset.tipIgnore
  if (value) hideNow()
}

module.exports = {
  init,
  update,
  setupTooltipForElement,
  housekeeping,
  getPrefs,
  setIgnore,
  closeAll,
  formatKeys
}
