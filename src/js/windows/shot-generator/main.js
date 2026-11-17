const { BrowserWindow, ipcMain, app, dialog } = electron = require('electron')
const isDev = require('electron-is-dev')
const SettingsService = require("./SettingsService")
const path = require('path')
const url = require('url')
process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = true

const settingsService = new SettingsService(path.join(app.getPath("userData"), "storyboarder-settings.json"))
let windowSize = settingsService.getSettingByKey("shotGeneratorSize") 
windowSize = windowSize ? windowSize : { x:undefined, y:undefined, width: 1505, height: 1080 }
let win
let memento = {
  x: windowSize.x,
  y: windowSize.y,
  width: windowSize.width,
  height: windowSize.height,
}

// Fensterlage: zuletzt genutzte Position wiederherstellen; beim ersten Start oder wenn der Monitor
// nicht mehr da ist, mittig auf dem Monitor des Hauptfensters (Rundgang Teil 2, Punkt 5)
const placeBounds = saved => {
  const { screen } = electron
  const width = saved.width || 1505
  const height = saved.height || 1080
  const hasPos = typeof saved.x === 'number' && typeof saved.y === 'number'
  if (hasPos) {
    const r = { x: saved.x, y: saved.y, width, height }
    const visible = screen.getAllDisplays().some(d => {
      const a = d.workArea
      const ix = Math.min(r.x + r.width, a.x + a.width) - Math.max(r.x, a.x)
      const iy = Math.min(r.y + r.height, a.y + a.height) - Math.max(r.y, a.y)
      return ix >= 200 && iy >= 100
    })
    if (visible) return r
  }
  const main = BrowserWindow.getFocusedWindow() ||
    BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && /main-window\.html/.test(w.webContents.getURL()))
  const display = main ? screen.getDisplayMatching(main.getBounds()) : screen.getPrimaryDisplay()
  const a = display.workArea
  const w = Math.min(width, a.width), h = Math.min(height, a.height)
  return { x: Math.round(a.x + (a.width - w) / 2), y: Math.round(a.y + (a.height - h) / 2), width: w, height: h }
}

const reveal = onComplete => {
  win.show()
  win.focus()
  onComplete(win)
}

const show = async (onComplete) => {
  if (win) {
    reveal(onComplete)
    return
  }

  let { x, y, width, height } = placeBounds(memento)
  win = new BrowserWindow({
    minWidth:  isDev ? undefined : 1024 - 30,
    minHeight: isDev ? undefined :  768 - 30,

    x,
    y,
    width,
    height,

    show: false,
    frame: true,

    backgroundColor: '#333333',
    titleBarStyle: 'hiddenInset',

    acceptFirstMouse: true,
    simpleFullscreen: true,
    webPreferences: {
      nodeIntegration: true,
      plugins: true,
      webSecurity: false,
      allowRunningInsecureContent: true,
      experimentalFeatures: true,
      backgroundThrottling: true,
      contextIsolation: false
    }
  })
  require('@electron/remote/main').enable(win.webContents)
  // Seitenansicht in eigenem Fenster (window.open im Renderer, gleicher JS-Kontext): ohne Menueleiste
  win.webContents.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#111114' }
  }))

  // via https://github.com/electron/electron/blob/master/docs/api/web-contents.md#event-will-prevent-unload
  //     https://github.com/electron/electron/pull/9331
  //
  // if beforeunload is telling us to prevent unload ...
  win.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync({
      type: 'question',
      buttons: ['Close', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Unsaved changes',
      message: 'Your scene is not saved to the board.',
      detail: 'Close anyway? The changes are kept and you can restore them the next time you open this board.'
    })

    const leave = (choice === 0)

    if (leave) {
      // ignore the default behavior of preventing unload
      // ... which means we'll actually ... _allow_ unload :)
      event.preventDefault()
    }
  })

  win.on('resize', () => { 
    memento = win.getBounds()
  })
  win.on('move', () => memento = win.getBounds())

  win.once('closed', () => {
    settingsService.setSettingByKey("shotGeneratorSize", memento)
    win = null
  })
  win.loadURL(url.format({
    pathname: path.join(__dirname, '..', '..', '..', 'shot-generator.html'),
    protocol: 'file:',
    slashes: true
  }))

  // use this to wait until the window has completely loaded
  // ipcMain.on('shot-generator:window:loaded', () => { })

  // use this to show sooner
  win.once('ready-to-show', () => {
    reveal(onComplete)
  })
}
ipcMain.on('shot-generator:menu:view:fps-meter', (event, value) => {
  win && win.webContents.send('shot-generator:menu:view:fps-meter', value)
})

ipcMain.on('shot-generator:menu:view:scale-ui-by', (event, value) => {
  win && win.webContents.send('shot-generator:menu:view:scale-ui-by', value)
})
ipcMain.on('shot-generator:menu:view:scale-ui-reset', (event, value) => {
  win && win.webContents.send('shot-generator:menu:view:scale-ui-reset', value)
})

ipcMain.on('shot-generator:object:duplicate', () => {
  win.webContents.send('shot-generator:object:duplicate')
})

ipcMain.on('shot-generator:object:group', () => {
  win.webContents.send('shot-generator:object:group')
})

ipcMain.on('shot-generator:view:cycleShadingMode', () => {
  win.webContents.send('shot-generator:view:cycleShadingMode')
})

ipcMain.on('shot-generator:object:drops', () => {
  win.webContents.send('shot-generator:object:drop')
})

ipcMain.on('shot-generator:edit:undo', () => {
  win.webContents.send('shot-generator:edit:undo')
})
ipcMain.on('shot-generator:edit:redo', () => {
  win.webContents.send('shot-generator:edit:redo')
})

ipcMain.on('shot-generator:open:shot-explorer', () => {
  win.webContents.send('shot-generator:open:shot-explorer')
})

ipcMain.on('shot-generator:show:shot-explorer', () => {
  win.webContents.send('shot-generator:show:shot-explorer')
})

ipcMain.on('shot-generator:export-gltf', () =>
  win.webContents.send('shot-generator:export-gltf'))

module.exports = {
  show,
  getWindow: () => win
}
