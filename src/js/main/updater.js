// Storyboarder Extended: updates from GitHub Releases (electron-updater, repo divaYJ14/storyboarder-extended).
//
// Flow: a few seconds after start the installed app checks quietly. If there is a newer version,
// the "Update available" window (update.html) shows the release notes with
// "Download and install" / "Later". Nothing is downloaded or installed without that click.
// After the download the same window asks "Restart now to install?"; "Later" installs on the next quit.
// Errors (offline, no release yet, 404) are only logged, never shown, except a short note
// after a manual "Check for Updates…".
//
// Signature: electron-updater checks the installer signature on Windows only when app-update.yml
// has a publisherName. That is written only for signed builds (win.verifyUpdateCodeSignature is off
// in package.json), so unsigned updates install. The download is still checked against the
// sha512 from latest.yml.
//
// Developer test (never active in the installed app): with
//   SBX_UPDATER_TEST_CONFIG=<path to an app-update.yml>
// a dev start (`electron .`) checks against that config, as if packaged.
const { app, BrowserWindow, shell, ipcMain } = require('electron')
const path = require('path')
const isDev = require('electron-is-dev')
const log = require('../shared/storyboarder-electron-log')
const appDialog = require('./app-dialog')

const REPO_URL = 'https://github.com/divaYJ14/storyboarder-extended'
const START_DELAY_MS = 8000

const testConfig = isDev ? process.env.SBX_UPDATER_TEST_CONFIG : null
const isSupported = process.platform === 'win32'

let updater = null
let state = 'idle'        // idle | checking | available | downloading | downloaded
let info = null           // UpdateInfo of the found version
let percent = 0
let manualCheck = false
let restartRequested = false
let win = null

const send = (channel, payload) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

const releaseUrl = () => {
  const tag = info && (info.tag || (info.version && `v${info.version}`))
  return tag ? `${REPO_URL}/releases/tag/${encodeURIComponent(tag)}` : `${REPO_URL}/releases`
}

// releaseNotes: HTML string from the release text, or (fullChangelog) a list
const notesHtml = () => {
  const notes = info && info.releaseNotes
  if (!notes) return ''
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) return notes.map(n => (n && n.note) || '').join('<hr>')
  return ''
}

const viewState = () => ({
  state,
  percent,
  currentVersion: app.getVersion(),
  version: info ? info.version : null,
  releaseName: info ? (info.releaseName || `Version ${info.version}`) : null,
  releaseDate: info ? info.releaseDate : null,
  notesHtml: notesHtml(),
  releaseUrl: releaseUrl()
})

const setState = next => {
  state = next
  send('update:state', viewState())
}

const getUpdater = () => {
  if (updater) return updater
  updater = require('electron-updater').autoUpdater
  updater.logger = log
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false   // set to true only after "Download and install"
  updater.allowPrerelease = true          // first releases are pre-releases (3.0.0-alpha.N)
  updater.fullChangelog = false
  if (testConfig) {
    updater.forceDevUpdateConfig = true
    updater.updateConfigPath = testConfig
    log.info('[updater] dev test config', testConfig)
  }

  updater.on('update-available', found => {
    info = found
    log.info(`[updater] update available: ${found.version}`)
    setState('available')
    showWindow()
  })
  updater.on('update-not-available', () => {
    log.info('[updater] no update')
    state = 'idle'
    if (manualCheck) {
      appDialog.showMessageBox(null, {
        type: 'info',
        title: 'Check for Updates',
        message: 'You have the latest version.',
        detail: `Storyboarder Extended ${app.getVersion()}`,
        buttons: ['OK']
      }).catch(err => log.warn('[updater]', err))
    }
  })
  updater.on('download-progress', p => {
    percent = Math.round(p.percent || 0)
    send('update:state', viewState())
  })
  updater.on('update-downloaded', () => {
    log.info('[updater] update downloaded')
    percent = 100
    setState('downloaded')
    if (!win) askRestart()
  })
  // check errors are also handled where checkForUpdates is awaited; here only log
  updater.on('error', err => {
    log.warn('[updater] error:', err && err.message ? err.message.split('\n')[0] : err)
  })
  return updater
}

const askRestart = () => {
  appDialog.showMessageBox(null, {
    type: 'question',
    title: 'Update ready',
    message: `Version ${info ? info.version : ''} is ready. Restart now to install?`,
    detail: 'Otherwise it will be installed when you quit.',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  }).then(({ response }) => {
    if (response === 0) restartToInstall()
  }).catch(err => log.warn('[updater]', err))
}

// Normal quit first, so open projects can be saved (or the quit cancelled).
// The installer only starts in will-quit, i.e. when the quit really happens.
const restartToInstall = () => {
  restartRequested = true
  if (win && !win.isDestroyed()) win.close()
  app.quit()
}

const download = () => {
  if (state !== 'available') return
  const u = getUpdater()
  u.autoInstallOnAppQuit = true
  percent = 0
  setState('downloading')
  u.downloadUpdate().catch(err => {
    log.warn('[updater] download failed:', err && err.message ? err.message.split('\n')[0] : err)
    u.autoInstallOnAppQuit = false
    state = 'available'
    send('update:state', Object.assign(viewState(), { error: 'Download failed. Please try again later.' }))
  })
}

const check = async ({ manual = false } = {}) => {
  if (!isSupported) return
  if (state === 'available' || state === 'downloading' || state === 'downloaded') {
    if (manual) showWindow()
    return
  }
  if (state === 'checking') return
  const u = getUpdater()
  // electron-updater 4.x only checks isPackaged in isUpdaterActive(), not in checkForUpdates()
  if (!app.isPackaged && !testConfig) {
    log.info('[updater] not active (developer start)')
    if (manual) {
      appDialog.showMessageBox(null, {
        type: 'info',
        title: 'Check for Updates',
        message: 'Updates are only checked in the installed app.',
        buttons: ['OK']
      }).catch(err => log.warn('[updater]', err))
    }
    return
  }
  manualCheck = manual
  state = 'checking'
  try {
    await u.checkForUpdates()
  } catch (err) {
    log.warn('[updater] check failed:', err && err.message ? err.message.split('\n')[0] : err)
    if (manual) {
      appDialog.showMessageBox(null, {
        type: 'info',
        title: 'Check for Updates',
        message: 'Could not check for updates right now.',
        detail: 'Please try again later.',
        buttons: ['OK']
      }).catch(e => log.warn('[updater]', e))
    }
  } finally {
    if (state === 'checking') state = 'idle'
  }
}

const showWindow = () => {
  if (win && !win.isDestroyed()) {
    win.show()
    win.focus()
    return
  }
  win = new BrowserWindow({
    width: 560,
    height: 560,
    minWidth: 420,
    minHeight: 360,
    show: false,
    center: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#2b2b33',
    title: 'Update available',
    autoHideMenuBar: true,
    webPreferences: {
      // the release text comes from the web: no Node, isolated, sandboxed
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, '../windows/update/preload.js')
    }
  })
  win.setMenu(null)
  const openExternal = url => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    openExternal(url)
  })
  win.once('closed', () => {
    win = null
    // closed while downloading: ask again when the download is done
  })
  win.loadURL(`file://${path.join(__dirname, '../../update.html')}`)
  win.once('ready-to-show', () => {
    win.show()
    win.focus()
  })
}

ipcMain.handle('update:get-state', event => {
  if (!win || event.sender !== win.webContents) return null
  return viewState()
})
ipcMain.on('update:action', (event, action) => {
  if (!win || event.sender !== win.webContents) return
  if (action === 'download') download()
  else if (action === 'restart') restartToInstall()
  else if (action === 'release-page') shell.openExternal(releaseUrl())
  else if (action === 'later') win.close()
})

app.on('will-quit', () => {
  if (restartRequested && state === 'downloaded' && updater) {
    log.info('[updater] quitting to install')
    updater.quitAndInstall(true, true)
  }
})

// "What's new" hook: remembers the version of the last start in pref.json (lastRunVersion).
// On the first start after a version change onVersionChanged runs once. A "What's new"
// tour for the new version gets hooked in there later; for now it only logs.
const onVersionChanged = (previous, current) => {
  log.info(`[updater] first start after update: ${previous} -> ${current}`)
}

const noteVersionRun = prefModule => {
  try {
    const previous = prefModule.getPrefs('updater').lastRunVersion
    const current = app.getVersion()
    if (previous === current) return
    prefModule.set('lastRunVersion', current, true)
    if (previous) onVersionChanged(previous, current)
  } catch (err) {
    log.warn('[updater] lastRunVersion', err)
  }
}

// called once from main.js when the app is ready
const init = ({ prefModule } = {}) => {
  if (prefModule) noteVersionRun(prefModule)
  if (!isSupported) return
  if (isDev && !testConfig) return
  setTimeout(() => { check().catch(err => log.warn('[updater]', err)) }, START_DELAY_MS)
}

module.exports = { init, check, showWindow }
