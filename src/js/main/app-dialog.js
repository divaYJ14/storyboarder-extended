// Storyboarder Extended: message boxes from the main process in the app look.
//   showMessageBox(win | null, options) -> Promise<{ response, checkboxChecked }>
// Same options and result as Electron's dialog.showMessageBox, plus `details`
// (technical text in a fold). The box is drawn by window/dialog.js inside the target
// window. That window has to have said "app-dialog:ready" (listenForMainDialogs);
// if there is none, it isn't visible, or it doesn't confirm within ACK_MS,
// the native box is shown instead, so a question never gets lost.
const { dialog, BrowserWindow, ipcMain } = require('electron')
const log = require('../shared/storyboarder-electron-log')

const ACK_MS = 2000

const readyIds = new Set()   // webContents ids with a listener
const pending = new Map()    // request id -> { wc, options, resolve, timer, acked }
let nextId = 1

const cancelResult = options => {
  const buttons = options.buttons || ['OK']
  let cancelId = options.cancelId
  if (typeof cancelId !== 'number') {
    const i = buttons.findIndex(b => /^(cancel|no|close)$/i.test(b))
    cancelId = i >= 0 ? i : buttons.length - 1
  }
  return { response: cancelId, checkboxChecked: !!options.checkboxChecked }
}

// native box; `details` goes into the detail text
const showNative = (win, options) => {
  const opts = Object.assign({}, options)
  if (opts.details) {
    opts.detail = [opts.detail, String(opts.details).split('\n').slice(0, 12).join('\n')].filter(Boolean).join('\n\n')
  }
  delete opts.details
  const usable = win && !win.isDestroyed()
  return usable ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)
}

// pending requests of a window that goes away count as cancelled
const dropWebContents = (wc, why) => {
  readyIds.delete(wc.id)
  for (const [id, p] of pending) {
    if (p.wc === wc) {
      pending.delete(id)
      clearTimeout(p.timer)
      log.info(`[app-dialog] request ${id} dropped (${why})`)
      p.resolve(cancelResult(p.options))
    }
  }
}

ipcMain.on('app-dialog:ready', event => {
  const wc = event.sender
  if (readyIds.has(wc.id)) return
  readyIds.add(wc.id)
  const forget = why => () => dropWebContents(wc, why)
  wc.once('destroyed', forget('window closed'))
  // only a real reload/navigation counts: 'did-start-loading' also fires for href="#"
  // (in-page), which silently sent every later question to the native box
  const onNavigation = (event, url, isInPlace, isMainFrame) => {
    if (!isMainFrame || isInPlace) return
    wc.removeListener('did-start-navigation', onNavigation)
    dropWebContents(wc, 'reload')
  }
  wc.on('did-start-navigation', onNavigation)
  wc.once('render-process-gone', forget('renderer gone'))
})

ipcMain.on('app-dialog:shown', (event, { id }) => {
  const p = pending.get(id)
  if (!p) return
  p.acked = true
  clearTimeout(p.timer)
})

ipcMain.on('app-dialog:result', (event, { id, response, checkboxChecked }) => {
  const p = pending.get(id)
  if (!p) return
  pending.delete(id)
  clearTimeout(p.timer)
  p.resolve({ response, checkboxChecked: !!checkboxChecked })
})

ipcMain.on('app-dialog:failed', (event, { id, message }) => {
  const p = pending.get(id)
  if (!p) return
  pending.delete(id)
  clearTimeout(p.timer)
  log.warn(`[app-dialog] renderer could not show request ${id}: ${message}`)
  showNative(p.win, p.options).then(p.resolve, () => p.resolve(cancelResult(p.options)))
})

const isUsable = win => win && !win.isDestroyed() && win.isVisible() &&
  !win.webContents.isDestroyed() && readyIds.has(win.webContents.id) &&
  !win.webContents.isLoading()

// window for the box: the given one, else the focused one, else any visible app window
const pickWindow = win => {
  if (win) return isUsable(win) ? win : null
  const focused = BrowserWindow.getFocusedWindow()
  if (isUsable(focused)) return focused
  return BrowserWindow.getAllWindows().find(isUsable) || null
}

const showMessageBox = (win, options) => {
  if (options === undefined && win && !(win instanceof BrowserWindow)) {
    options = win
    win = null
  }
  options = options || {}
  const target = pickWindow(win)
  if (!target) return showNative(win, options)

  if (target.isMinimized()) target.restore()
  target.focus()

  return new Promise(resolve => {
    const id = nextId++
    const wc = target.webContents
    const p = { win: target, wc, options, resolve, acked: false }
    // no "shown" in time: the window is stuck, use the native box
    p.timer = setTimeout(() => {
      if (!pending.has(id) || p.acked) return
      pending.delete(id)
      log.warn(`[app-dialog] no answer from window for request ${id}, native box instead`)
      try { wc.send('app-dialog:cancel', { id }) } catch (err) {}
      showNative(target, options).then(resolve, () => resolve(cancelResult(options)))
    }, ACK_MS)
    pending.set(id, p)
    const { details, ...rest } = options
    wc.send('app-dialog:show', { id, options: Object.assign(rest, details ? { details: String(details) } : {}) })
  })
}

module.exports = { showMessageBox, showNative }
