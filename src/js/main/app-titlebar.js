// App-style title bar (Windows): the native caption is hidden, Electron draws only the
// window buttons (titleBarOverlay, snap layouts stay), and the renderer draws the menu row
// in HTML (src/js/window/app-titlebar.js). The menus themselves stay the real application
// menu: the renderer asks for the top-level labels and opens the native submenu as a popup,
// so every item, check state and accelerator keeps working unchanged.
// macOS/Linux keep their native bar (hiddenInset / normal frame).
const { ipcMain, Menu, BrowserWindow } = require('electron')

// STORYBOARDER_NATIVE_TITLEBAR=1 brings back the classic Windows caption + menu bar (fallback/debug)
const enabled = process.platform === 'win32' && !process.env.STORYBOARDER_NATIVE_TITLEBAR
const HEIGHT = 32
const COLOR = '#1f1f1f'   // --bg-0
const SYMBOL = '#c4c4c4'  // --text-2

// BrowserWindow options for a window that gets the HTML title bar
const windowOptions = () => enabled
  ? { titleBarStyle: 'hidden', titleBarOverlay: { color: COLOR, symbolColor: SYMBOL, height: HEIGHT } }
  : (process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {})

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

  ipcMain.on('app-titlebar:popup', (event, { index, x, y }) => {
    const menu = menuFor(event.sender)
    const item = menu && menu.items[index]
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!item || !item.submenu || !win) {
      event.sender.send('app-titlebar:closed', index)
      return
    }
    item.submenu.popup({
      window: win,
      x: Math.round(x),
      y: Math.round(y),
      callback: () => {
        if (!event.sender.isDestroyed()) event.sender.send('app-titlebar:closed', index)
      }
    })
  })

  ipcMain.on('app-titlebar:title', event => {
    const win = BrowserWindow.fromWebContents(event.sender)
    event.returnValue = win ? win.getTitle() : ''
  })
}

module.exports = { enabled, HEIGHT, windowOptions, install, notifyChanged }
