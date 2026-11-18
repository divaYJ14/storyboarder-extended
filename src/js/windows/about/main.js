// Info-Fenster (About) von Storyboarder Extended:
// Name, Version, Namensnennung "basiert auf Storyboarder von Wonder Unit" mit Link.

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
    height: 400,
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

  // Links im Standardbrowser oeffnen, nie im Fenster selbst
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
