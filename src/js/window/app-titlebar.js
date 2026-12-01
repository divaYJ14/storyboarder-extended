// HTML title bar row for Windows (see src/js/main/app-titlebar.js).
// Menu names left, window title dim after them, empty drag area, native window buttons
// (titleBarOverlay) on the right. Clicking a name opens the real application submenu
// as a native popup right below it. Alt alone opens the first menu, Alt+first letter
// opens that menu (native popups handle arrows/Enter/Esc).
// Double-click on the empty bar maximizes/restores (native behaviour of the drag region).
const { ipcRenderer } = require('electron')

let bar = null
let menuEl = null
let titleEl = null
let openIndex = null
let closedAt = 0
let closedIndex = null

const isEnabled = kind => {
  try { return ipcRenderer.sendSync('app-titlebar:enabled', kind) === true } catch (e) { return false }
}

const markOpen = index => {
  openIndex = index
  for (const b of menuEl.children) b.classList.toggle('is-open', Number(b.dataset.index) === index)
}

// main opens the popup below the button and switches to a neighbour (hover, Left/Right)
// on its own, so it gets the positions of all names
const openMenu = (index, button) => {
  markOpen(index)
  const rects = [...menuEl.children].map(b => {
    const r = b.getBoundingClientRect()
    return { index: Number(b.dataset.index), enabled: !b.disabled, x: r.left, y: r.top, w: r.width, h: r.height }
  })
  ipcRenderer.send('app-titlebar:popup', { index, rects })
}

const render = () => {
  if (!menuEl) return
  let items = []
  try { items = ipcRenderer.sendSync('app-titlebar:items') || [] } catch (e) {}
  menuEl.innerHTML = ''
  for (const item of items) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'app-titlebar__item'
    b.textContent = item.label
    b.dataset.index = item.index
    b.tabIndex = -1
    if (!item.enabled) b.disabled = true
    if (openIndex === item.index) b.classList.add('is-open')
    b.addEventListener('mousedown', event => {
      if (event.button !== 0) return
      event.preventDefault()
      // a click on the name of the menu that just closed only closes it (popup ate the click)
      if (closedIndex === item.index && Date.now() - closedAt < 250) return
      openMenu(item.index, b)
    })
    menuEl.appendChild(b)
  }
}

const refreshTitle = () => {
  if (!titleEl) return
  let title = ''
  try { title = ipcRenderer.sendSync('app-titlebar:title') || document.title || '' } catch (e) {}
  titleEl.textContent = title
}

const installAltKeys = () => {
  let altArmed = false
  window.addEventListener('keydown', event => {
    if (event.key === 'Alt') { altArmed = !event.ctrlKey && !event.shiftKey && !event.metaKey; return }
    const wasArmed = altArmed
    altArmed = false
    if (!wasArmed || !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return
    if (!/^[a-z]$/i.test(event.key)) return
    const letter = event.key.toLowerCase()
    const button = [...menuEl.children].find(b => !b.disabled && b.textContent.trim().charAt(0).toLowerCase() === letter)
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    openMenu(Number(button.dataset.index), button)
  }, true)
  window.addEventListener('keyup', event => {
    if (event.key !== 'Alt') return
    const wasArmed = altArmed
    altArmed = false
    if (!wasArmed) return
    const button = [...menuEl.children].find(b => !b.disabled)
    if (button) {
      event.preventDefault()
      openMenu(Number(button.dataset.index), button)
    }
  }, true)
  // Alt as a mouse modifier (Alt+drag) never opens a menu
  window.addEventListener('mousedown', () => { altArmed = false }, true)
  window.addEventListener('pointerdown', () => { altArmed = false }, true)
  window.addEventListener('wheel', () => { altArmed = false }, { capture: true, passive: true })
  window.addEventListener('blur', () => { altArmed = false })
}

// kind: 'main' | 'shot-generator' (only used as a CSS hook)
const mount = ({ kind } = {}) => {
  if (bar || !isEnabled(kind)) return null
  document.body.classList.add('has-app-titlebar')
  if (kind) document.body.classList.add('has-app-titlebar--' + kind)

  bar = document.createElement('div')
  bar.id = 'app-titlebar'
  bar.className = 'app-titlebar'
  menuEl = document.createElement('div')
  menuEl.className = 'app-titlebar__menu'
  titleEl = document.createElement('div')
  titleEl.className = 'app-titlebar__title'
  bar.appendChild(menuEl)
  bar.appendChild(titleEl)
  document.body.insertBefore(bar, document.body.firstChild)

  ipcRenderer.on('app-titlebar:changed', () => { render(); refreshTitle() })
  ipcRenderer.on('app-titlebar:opened', (event, index) => markOpen(index))
  ipcRenderer.on('app-titlebar:closed', (event, index) => {
    closedIndex = index
    closedAt = Date.now()
    if (openIndex === index) openIndex = null
    for (const b of menuEl.children) b.classList.remove('is-open')
  })
  window.addEventListener('focus', () => { render(); refreshTitle() })
  installAltKeys()

  render()
  refreshTitle()
  window.__appTitlebar = { render, refreshTitle, el: bar }
  return bar
}

// Slim bar without menu for side windows (Preferences, Welcome, Print, Shot Generator pop-outs):
// only the title and the drag area, window buttons come from titleBarOverlay.
// doc: the document to put it in (a pop-out from window.open shares this JS context);
// title: fixed text, otherwise the title of this window. Stateless, so one context can
// mount it into several documents.
const mountPlain = ({ kind, doc = document, title, closeButton = false } = {}) => {
  if (!isEnabled() || doc.getElementById('app-titlebar')) return null
  const body = doc.body
  body.classList.add('has-app-titlebar', 'has-app-titlebar--plain')
  if (kind) body.classList.add('has-app-titlebar--' + kind)
  const el = doc.createElement('div')
  el.id = 'app-titlebar'
  el.className = 'app-titlebar app-titlebar--plain'
  const t = doc.createElement('div')
  t.className = 'app-titlebar__title'
  el.appendChild(t)
  if (closeButton) {
    // window without native buttons (fixedDialogOptions): own close button at the right edge
    el.classList.add('app-titlebar--own-close')
    const c = doc.createElement('button')
    c.className = 'app-titlebar__close'
    c.title = 'Close'
    c.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M0.5 0.5L9.5 9.5M9.5 0.5L0.5 9.5" stroke="currentColor" stroke-width="1"/></svg>'
    c.addEventListener('click', () => (doc.defaultView || window).close())
    el.appendChild(c)
  }
  body.insertBefore(el, body.firstChild)
  const refresh = () => {
    let text = title
    if (!text && doc === document) { try { text = ipcRenderer.sendSync('app-titlebar:title') } catch (e) {} }
    t.textContent = text || doc.title || ''
  }
  refresh()
  if (doc === document) window.addEventListener('focus', refresh)
  return el
}

module.exports = { mount, mountPlain, refreshTitle }
