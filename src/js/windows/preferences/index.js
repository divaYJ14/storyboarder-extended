const remoteMain = require('@electron/remote/main')
const { BrowserWindow } = require('electron')

module.exports = () => {
  let win

  const show = () => {
    if (win) {
      win.focus()
      return
    }

    win = new BrowserWindow({
      width: 820,
      height: 560,
      minWidth: 620,
      minHeight: 360,
      show: false,
      center: true,
      title: 'Preferences',
      autoHideMenuBar: true,
      ...require('../../main/app-titlebar').dialogOptions(),
      backgroundColor: '#2a2a2a',
      webPreferences: {
        devTools: true,
        nodeIntegration: true,
        contextIsolation: false
      }
    })
    remoteMain.enable(win.webContents)

    win.once('closed', () => {
      win = null
    })
    win.loadURL(`file://${__dirname}/../../../preferences.html`)
    win.once('ready-to-show', () => {
      // wait for the DOM to render
      setTimeout(() => {
        win.show()
      }, 125)
    })
  }

  return {
    getWindow: () => win,
    show
  }
}
