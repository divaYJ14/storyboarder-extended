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

const openMenu = (index, button) => {
  const r = button.getBoundingClientRect()
  openIndex = index
  for (const b of menuEl.children) b.classList.toggle('is-open', b === button)
  ipcRenderer.send('app-titlebar:popup', { index, x: r.left, y: r.bottom })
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

module.exports = { mount, refreshTitle }
