// About window of Storyboarder Extended:
// name, version, attribution "based on Storyboarder by Wonder Unit" with a link.

const remoteMain = require('@electron/remote/main')
const { BrowserWindow, shell } = require('electron')

let win

const show = () => {
  if (win) {
    win.show()
    win.focus()
    return
  }

  win = new BrowserWindow({
    width: 480,
    height: 440,
    show: false,
    center: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#2b2b33',
    title: 'About Storyboarder Extended',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  win.setMenu(null)
  remoteMain.enable(win.webContents)

  // Open links in the default browser, never in the window itself
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    shell.openExternal(url)
  })

  win.once('closed', () => {
    win = null
  })
  win.loadURL(`file://${__dirname}/../../../about.html`)
  win.once('ready-to-show', () => {
    win.show()
    win.focus()
  })
}

const getWindow = () => win

module.exports = { show, getWindow }
