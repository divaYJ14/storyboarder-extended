// App-style title bar (Windows): the native caption is hidden, Electron draws only the
// window buttons (titleBarOverlay, snap layouts stay), and the renderer draws the menu row
// in HTML (src/js/window/app-titlebar.js). The menus themselves stay the real application
// menu: the renderer asks for the top-level labels and opens the native submenu as a popup,
// so every item, check state and accelerator keeps working unchanged.
// macOS/Linux keep their native bar (hiddenInset / normal frame).
const { ipcMain, Menu, BrowserWindow, globalShortcut } = require('electron')
// screen only after app ready (its getter throws earlier)
const cursor = () => require('electron').screen.getCursorScreenPoint()

// STORYBOARDER_NATIVE_TITLEBAR=1 brings back the classic Windows caption + menu bar (fallback/debug)
const enabled = process.platform === 'win32' && !process.env.STORYBOARDER_NATIVE_TITLEBAR
const HEIGHT = 32
const COLOR = '#1f1f1f'   // --bg-0
const SYMBOL = '#c4c4c4'  // --text-2

// BrowserWindow options for a window that gets the HTML title bar
const windowOptions = () => enabled
  ? { titleBarStyle: 'hidden', titleBarOverlay: { color: COLOR, symbolColor: SYMBOL, height: HEIGHT } }
  : (process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {})

// Side windows (Preferences, Welcome, Print, Shot Generator pop-outs): same slim bar on Windows,
// everywhere else whatever the window had before (fallback = its old frame options)
const dialogOptions = (fallback = {}) => enabled ? windowOptions() : fallback

// Fixed-size dialog (Print): no native window buttons at all. Electron 18 draws the overlay
// maximize button even with maximizable:false and it does nothing there, so the HTML bar
// draws its own close button instead (mountPlain({ closeButton: true })).
const fixedDialogOptions = (fallback = {}) => enabled ? { titleBarStyle: 'hidden' } : fallback

const cleanLabel = label => String(label || '').replace(/&(.)/g, '$1')

// The application menu is global and menu.js swaps it whenever a window gets focus. Each
// HTML bar keeps showing (and opening) the menu of its own window: remember the last menu
// built for each window kind, so an unfocused window never shows the other window's menu
// and a click into it cannot race the focus-triggered menu swap.
const TEMPLATE_KIND = { template: 'main', shotGeneratorMenu: 'shot-generator' }
const menusByKind = {}
const kindByContents = new Map()
const menuFor = sender => {
  const kind = sender && kindByContents.get(sender.id)
  return (kind && menusByKind[kind]) || Menu.getApplicationMenu()
}

const topItems = menu => {
  if (!menu) return []
  return menu.items
    .map((item, index) => ({ index, label: cleanLabel(item.label), visible: item.visible !== false, enabled: item.enabled !== false, hasSubmenu: !!item.submenu }))
    .filter(item => item.visible && item.label && item.hasSubmenu)
}

// tell all renderers that the application menu was rebuilt (window switch, language)
// template: the menu.js template name that was just set as application menu
const notifyChanged = template => {
  if (!enabled) return
  const kind = TEMPLATE_KIND[template]
  if (kind) menusByKind[kind] = Menu.getApplicationMenu()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('app-titlebar:changed')
  }
}

// ---- Open a top-level menu as native popup, with menu-bar style switching ----
// While a native popup runs its own message loop the page gets no mouse or key events, so the
// switching to the neighbour menu happens here in main:
// - mouse: the cursor position is polled while the popup is open; when it MOVES onto another
//   menu name (rects sent by the renderer), the popup is closed and the other one opened
// - Left/Right: registered as global shortcuts only while one of our popups is open. Only for
//   menus without nested submenus (Left/Right would otherwise lose their submenu meaning);
//   on Windows none of the top-level menus has one.
const ARROW_KEYS = { Left: -1, Right: 1 }
const HOVER_POLL_MS = 40

const openPopup = (sender, index, rects) => {
  if (!sender || sender.isDestroyed()) return
  const menu = menuFor(sender)
  const item = menu && menu.items[index]
  const win = BrowserWindow.fromWebContents(sender)
  const rect = rects.find(r => r.index === index)
  if (!item || !item.submenu || !win || !rect) {
    sender.send('app-titlebar:closed', index)
    return
  }
  const zoom = sender.getZoomFactor() || 1
  const state = { pending: null, keys: [], timer: null }

  const switchTo = next => {
    if (state.pending != null || next === index) return
    state.pending = next
    item.submenu.closePopup(win)
  }
  const order = rects.filter(r => r.enabled)
  const step = dir => () => {
    const at = order.findIndex(r => r.index === index)
    if (at < 0 || order.length < 2) return
    switchTo(order[(at + dir + order.length) % order.length].index)
  }
  const releaseKeys = () => {
    for (const key of state.keys) { try { globalShortcut.unregister(key) } catch (e) {} }
    state.keys = []
  }
  // global shortcuts are system-wide: as soon as the window loses focus, give Left/Right back
  win.once('blur', releaseKeys)
  const stop = () => {
    clearInterval(state.timer)
    releaseKeys()
    if (!win.isDestroyed()) win.removeListener('blur', releaseKeys)
  }

  // hover: only react to a real movement, so a key switch is not undone by a resting cursor
  let last = cursor()
  state.timer = setInterval(() => {
    if (win.isDestroyed()) return stop()
    const p = cursor()
    if (p.x === last.x && p.y === last.y) return
    last = p
    const origin = win.getContentBounds()
    const x = (p.x - origin.x) / zoom
    const y = (p.y - origin.y) / zoom
    const hit = rects.find(r => r.enabled && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
    if (hit) switchTo(hit.index)
  }, HOVER_POLL_MS)

  if (win.isFocused() && !item.submenu.items.some(i => i.submenu && i.visible !== false)) {
    for (const [key, dir] of Object.entries(ARROW_KEYS)) {
      try { if (globalShortcut.register(key, step(dir))) state.keys.push(key) } catch (e) {}
    }
  }

  sender.send('app-titlebar:opened', index)
  item.submenu.popup({
    window: win,
    x: Math.round(rect.x * zoom),
    y: Math.round((rect.y + rect.h) * zoom),
    callback: () => {
      stop()
      if (sender.isDestroyed()) return
      if (state.pending != null && !win.isDestroyed()) {
        const next = state.pending
        // let the closing popup's loop unwind before the next one starts
        setTimeout(() => openPopup(sender, next, rects), 0)
        return
      }
      sender.send('app-titlebar:closed', index)
    }
  })
}

let installed = false
const install = () => {
  if (installed) return
  installed = true

  ipcMain.on('app-titlebar:enabled', (event, kind) => {
    if (enabled && kind) {
      const id = event.sender.id
      kindByContents.set(id, kind)
      event.sender.once('destroyed', () => kindByContents.delete(id))
    }
    event.returnValue = enabled
  })
  ipcMain.on('app-titlebar:items', event => { event.returnValue = topItems(menuFor(event.sender)) })

  ipcMain.on('app-titlebar:popup', (event, { index, rects }) => openPopup(event.sender, index, rects || []))

  ipcMain.on('app-titlebar:title', event => {
    const win = BrowserWindow.fromWebContents(event.sender)
    event.returnValue = win ? win.getTitle() : ''
  })
}

// Language change: the global menu is rebuilt only for the window kind that is active right now,
// the cached menus of the other kinds would keep the old language until their window gets focus.
// menu.js rebuilds them through these two helpers before it renders the active one.
const cachedTemplates = () => Object.keys(TEMPLATE_KIND).filter(template => menusByKind[TEMPLATE_KIND[template]])
const rememberMenu = (template, menu) => {
  const kind = TEMPLATE_KIND[template]
  if (enabled && kind && menu) menusByKind[kind] = menu
}

module.exports = { enabled, HEIGHT, windowOptions, dialogOptions, fixedDialogOptions, install, notifyChanged, cachedTemplates, rememberMenu }
