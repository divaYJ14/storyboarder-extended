const remoteMain = require('@electron/remote/main')
remoteMain.initialize()
const {app, ipcMain, BrowserWindow, dialog, powerSaveBlocker} = electron = require('electron')

const fs = require('fs-extra')
const path = require('path')
const isDev = require('electron-is-dev')
const trash = require('trash')
const chokidar = require('chokidar')
const os = require('os')
const log = require('./shared/storyboarder-electron-log')
const fileSystem = require('fs')
const EventEmitter = require('events')

const prefModule = require('./prefs')
const firstRun = require('./main/first-run')
// Storyboarder Extended uses its own user data folder (from productName),
// so an installed original is not overwritten.
// Before init, remember whether own settings already exist (otherwise init creates defaults).
const isFirstRun = firstRun.isFirstRun()
prefModule.init(path.join(app.getPath('userData'), 'pref.json'))

const untitledProject = require('./shared/untitled-project')
const tempCleanup = require('./shared/temp-cleanup')

// A file passed on the command line (double click in Explorer, "Open with", dev start with a path).
// Skips the executable, the app folder ('.') and Chromium/Electron switches.
const PROJECT_EXTENSIONS = ['.storyboarder', '.fountain', '.fdx']
const fileArgFrom = (argv = [], cwd = process.cwd()) => {
  for (let arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    if (!PROJECT_EXTENSIONS.includes(path.extname(arg).toLowerCase())) continue
    return path.resolve(cwd, arg)
  }
  return null
}

// Only one instance per user data folder: a second start (e.g. double click on a
// .storyboarder file while the app is running) hands its file to the first instance.
if (!app.requestSingleInstanceLock()) {
  app.exit(0)
}
app.on('second-instance', (event, argv, workingDirectory) => {
  const filePath = fileArgFrom(argv, workingDirectory)
  log.info('second-instance', filePath || '(no file)')
  if (filePath && fs.existsSync(filePath)) {
    if (app.isReady()) {
      openFile(filePath)
    } else {
      toBeOpenedPath = filePath
    }
    return
  }
  const win = (mainWindow && !mainWindow.isDestroyed()) ? mainWindow : welcomeWindow
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
})

const pkgInfo = require('../../package.json')
// Log header: program, version, system
log.info('==========')
log.info(`${pkgInfo.productName} ${pkgInfo.version} | Electron ${process.versions.electron} | Chrome ${process.versions.chrome} | Node ${process.versions.node}`)
log.info(`OS: ${os.type()} ${os.release()} ${os.arch()} (${process.platform}) | Log: ${log.transports.file.getFile().path}`)

// Log unhandled errors and crashes and point them out with a small dialog
// (open log folder / report bug), see main/error-popup.js
const { showErrorPopup } = require('./main/error-popup')
// message boxes in the app look (falls back to native when no window can show it)
const appDialog = require('./main/app-dialog')
const updater = require('./main/updater')
const firstLine = value => String(value && value.stack ? value.stack : value).split('\n')[0]
process.on('uncaughtException', err => {
  log.error('uncaughtException (main):', err && err.stack ? err.stack : err)
  showErrorPopup({ where: 'main process', summary: firstLine(err) })
})
process.on('unhandledRejection', reason => {
  log.error('unhandledRejection (main):', reason && reason.stack ? reason.stack : reason)
})
// GPU process crashes (after a few, WebGL is off until the app restarts)
app.on('child-process-gone', (event, details) => {
  if (details && details.type === 'GPU') {
    let webgl = ''
    try { webgl = app.getGPUFeatureStatus().webgl } catch (err) {}
    log.error('gpu-process-gone:', details.reason, details.exitCode, 'webgl now:', webgl)
  }
})

// Errors in all windows (renderer): uncaught exceptions end up in the log
app.on('web-contents-created', (event, contents) => {
  contents.on('console-message', (e, level, message, line, sourceId) => {
    if (level === 3 && /^Uncaught/.test(message)) {
      log.error('renderer:', message, sourceId ? `${sourceId}:${line}` : '')
      // only report real error objects, not e.g. rejected promises with events
      if (/^Uncaught (\(in promise\) )?\w*Error\b/.test(message)) {
        showErrorPopup({ where: windowNameFor(contents), summary: message.replace(/^Uncaught (\(in promise\) )?/, '') })
      }
    }
  })
  contents.on('render-process-gone', (e, details) => {
    log.error('render-process-gone:', details && details.reason, details && details.exitCode, contents.getURL())
    if (details && details.reason !== 'clean-exit') {
      showErrorPopup({ where: windowNameFor(contents), summary: `The window stopped unexpectedly (${details.reason}).` })
    }
  })
})
// Window name from the loaded page, for the dialog
const windowNameFor = contents => {
  let url = ''
  try { url = contents.getURL() } catch (err) {}
  if (/main-window\.html/.test(url)) return 'main window'
  if (/shot-generator\.html/.test(url)) return 'Shot Generator'
  if (/preferences\.html/.test(url)) return 'Preferences'
  const m = url.match(/([\w-]+)\.html/)
  return m ? m[1] : 'window'
}
// Shot Generator (electron-log catchErrors) reports its errors here
ipcMain.on('storyboarder:report-error', (event, { where, summary } = {}) => {
  showErrorPopup({ where: where || windowNameFor(event.sender), summary })
})


const configureStore = require('./shared/store/configureStore')
const defaultKeyMap = require('./shared/helpers/defaultKeyMap')

const analytics = require('./analytics') // Stub: sends nothing

const fountain = require('./vendor/fountain')
const fountainDataParser = require('./fountain-data-parser')
const fountainSceneIdUtil = require('./fountain-scene-id-util')

const importerFinalDraft = require('./importers/final-draft')
const xml2js = require('xml2js')

// Phone import server (port 1888): off for the alpha, see shared/features.js
const features = require('./shared/features')

const preferencesUI = require('./windows/preferences')()
const shotGeneratorWindow = require('./windows/shot-generator/main')
const printProject = require('./windows/print-project/main')
const printWorksheet = require('./windows/print-worksheet/main')

const pkg = require('../../package.json')
const util = require('./utils/index')
const {settings:languageSettings} = require('./services/language.config')
const LanguagePreferencesWindow = require('./windows/language-preferences/main')
//https://github.com/luiseduardobrito/sample-chat-electron

//
//
// Menu
// 
const createMenu = require('./main/menu')
const appTitlebar = require('./main/app-titlebar')
const menuBus = new EventEmitter()

const store = configureStore()


if (isDev) {
  const { default: installExtension, REACT_DEVELOPER_TOOLS, REDUX_DEVTOOLS } = require('electron-devtools-installer')

  app.whenReady().then(() => {
    installExtension([REACT_DEVELOPER_TOOLS, REDUX_DEVTOOLS])
      .then((name) => console.log(`[Extensions] ADD ${name}`))
      .catch((err) => console.log('[Extensions] ERR: ', err))
  })
}


let welcomeWindow
let newWindow

let mainWindow
let sketchWindow
let keyCommandWindow

let loadingStatusWindow
// loading window per project window (key: webContents id of the project window)
const loadingWindows = new Map()
const closeLoadingWindowFor = id => {
  const w = loadingWindows.get(id)
  loadingWindows.delete(id)
  if (w && !w.isDestroyed()) w.destroy()
}
// After a few GPU process crashes Chromium turns WebGL off for the whole app until it restarts.
// Then the drawing area cannot work; only a restart helps.
let gpuRestartOpen = false
const offerGpuRestart = reason => {
  if (gpuRestartOpen) return
  gpuRestartOpen = true
  const parent = welcomeWindow && !welcomeWindow.isDestroyed() ? welcomeWindow : null
  appDialog.showMessageBox(parent, {
    type: 'error',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
    title: 'Graphics problem',
    message: reason === 'lost'
      ? 'The graphics driver stopped responding, so the project was closed. Your saved work is safe.'
      : 'The project could not be opened because WebGL is not available right now.',
    detail: 'This usually happens after the graphics driver crashed. Restarting Storyboarder Extended normally fixes it.'
  }).then(({ response }) => {
    gpuRestartOpen = false
    if (response === 0) {
      app.relaunch()
      app.quit()
    }
  })
}

let welcomeInprogress
let stsWindow

let scriptWatcher

let powerSaveId = 0

let previousScript

let prefs = prefModule.getPrefs('main')

// state
let currentFile
let currentFileLastModified
let currentPath
let currentScriptDataObject // used to store data until 'createNew' ipc fires back

let toBeOpenedPath

let isLoadingProject

let appServer

// attempt to support older GPUs
app.commandLine.appendSwitch('ignore-gpu-blacklist')
// fix issue where iframe content could not be modified in welcome window
app.commandLine.appendSwitch('disable-site-isolation-trials')

// this only works on mac.
app.on('open-file', (event, path) => {
  event.preventDefault()
  if (app.isReady()) {
    openFile(path)
  } else {
    toBeOpenedPath = path
  }
})

const syncLanguages = (dir, isLanguageFile, array) => {
  let files = fileSystem.readdirSync(dir)
  for(let i = 0; i < files.length; i++) {
    let fileName = files[i]
    let { name, ext } = path.parse(fileName)
    
    if(isLanguageFile(name, ext)) { 
      let data = fs.readFileSync(path.join(dir, fileName))
      let json = JSON.parse(data)
      let language = {}
      language.fileName = name
      language.displayName = json.Name
      array.push(language)
    }
  }
}

app.on('ready', async () => {
  // leftovers of earlier PDF exports/prints in %TEMP% (only own, older folders; see shared/temp-cleanup)
  try { tempCleanup.cleanupStale() } catch (err) { log.warn('temp cleanup', err) }

  // First run: take over the settings of an existing Storyboarder (original)?
  // never let the optional import stop the start (e.g. app.getPath('appData') throws without AppData\Roaming)
  try {
    if (isFirstRun && firstRun.offerImport()) {
      prefModule.init(path.join(app.getPath('userData'), 'pref.json'))
      prefs = prefModule.getPrefs('main')
    }
  } catch (err) {
    log.warn('first-run: settings import skipped', err)
  }

  const exporterFfmpeg = require('./exporters/ffmpeg')
  let ffmpegVersion = await exporterFfmpeg.checkVersion()
  log.info('ffmpeg version', ffmpegVersion)
  
  // Initial set up of language-settings file
  let settings = {builtInLanguages:[], customLanguages:[]}
  let dir = path.join(__dirname, "locales")
  syncLanguages(dir, (name, ext) => ext === ".json", settings.builtInLanguages)
  dir = path.join(app.getPath('userData'), "locales")
  syncLanguages(dir, (name, ext) => ext === ".json" && name !== "language-settings", settings.customLanguages)
  if(Object.keys(languageSettings.getSettings()).length === 0) {
    let appLocale = app.getLocale()
    if(!settings.builtInLanguages.some((item) => item.fileName === app.getLocale())) {
      appLocale = 'en-US'
    }
    settings.selectedLanguage = appLocale
    settings.defaultLanguage = appLocale
  } else {
    let selectedLanguage = languageSettings.getSettingByKey("selectedLanguage")
    if(!settings.builtInLanguages.some((item) => item.fileName === selectedLanguage) &&
    !settings.customLanguages.some((item) => item.fileName === selectedLanguage)) {
    settings.selectedLanguage = languageSettings.getSettingByKey("defaultLanguage")
}
  }



  languageSettings.setSettings(settings)
  //TODO(): Check if files of custom languages exist



  // load key map
  const keymapPath = path.join(app.getPath('userData'), 'keymap.json')
  let payload = {}
  let shouldOverwrite = false

  if (fs.existsSync(keymapPath)) {
    log.info('Reading', keymapPath)
    try {
      payload = JSON.parse(fs.readFileSync(keymapPath, { encoding: 'utf8' }))

      // detect and migrate Storyboarder 1.5.x keymap
      if (
        payload["menu:tools:pencil"] === "2" &&
        payload["menu:tools:pen"] === "3" &&
        payload["menu:tools:brush"] === "4" &&
        payload["menu:tools:note-pen"] === "5" &&
        payload["menu:tools:eraser"] === "6"
      ) {
        log.info('Detected a Storyboarder 1.5.x keymap. Forcing update to menu:tools:*.')
        // force defaults override
        delete payload["menu:tools:pencil"]
        delete payload["menu:tools:pen"]
        delete payload["menu:tools:brush"]
        delete payload["menu:tools:note-pen"]
        delete payload["menu:tools:eraser"]
        shouldOverwrite = true
      }

      // re-map 1.7.1's Shift to Space
      if (payload["drawing:pan-mode"] === "Shift") {
        log.info('[keymap] re-mapping drawing:pan-mode to space')
        payload["drawing:pan-mode"] = "Space"
        shouldOverwrite = true
      }

    } catch (err) {
      // show error, but don't overwrite the keymap file
      log.error(err)
      appDialog.showMessageBox(null, {
        type: 'error',
        message: 'Could not read the keyboard shortcuts.',
        detail: `${keymapPath} could not be read. Using the default shortcuts instead.`,
        details: String(err && err.stack || err)
      })
    }
  } else {
    // create new keymap.json
    shouldOverwrite = true
  }


  // merge with defaults
  store.dispatch({
    type: 'SET_KEYMAP',
    payload
  })

  // what changed?
  let a = payload
  let b = store.getState().entities.keymap
  let keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (let key of keys) {
    if (a[key] !== b[key]) {
      log.info(key, 'changed from', a[key], 'to', b[key])
      shouldOverwrite = true
    }
  }

  if (shouldOverwrite) {
    log.info('Writing', keymapPath)
    fs.writeFileSync(keymapPath, JSON.stringify(store.getState().entities.keymap, null, 2) + '\n')
  }



  if (os.platform() === 'darwin') {
    if (!isDev && !app.isInApplicationsFolder()) {
      const { response } = await dialog.showMessageBox({
        type: 'question',
        title: 'Move to Applications folder?',
        message: `Would you like to move ${app.getName()} to the Applications folder?`,
        buttons: ['Move to Applications', 'Do Not Move'],
        defaultId: 1
      })

      const yes = (response === 0)

      if (yes) {
        try {
          let didMove = app.moveToApplicationsFolder()
          if (!didMove) {
            dialog.showMessageBox(null, {
              type: 'error',
              message: 'Could not move to Applications folder'
            })
          }
        } catch (err) {
          dialog.showMessageBox(null, {
            type: 'error',
            message: err.message
          })
        }
      }
    }
  }

  if (features.MOBILE_SERVER) {
    const MobileServer = require('./express-app/app')
    appServer = new MobileServer()
    appServer.on('pointerEvent', (e)=> {
      log.info('pointerEvent')
    })
    appServer.on('image', (e) => {
      mainWindow.webContents.send('newBoard', 1)
      mainWindow.webContents.send('importImage', e.fileData)
    })
    appServer.on('worksheet', (e) => {
      mainWindow.webContents.send('importWorksheets', [e.fileData])
    })
    appServer.on('error', err => {
      if (err.code === 'EADDRINUSE' || err.errno === 'EADDRINUSE') {
        // dialog.showMessageBox(null, {
        //   type: 'error',
        //   message: 'Could not start the mobile web app server. The port was already in use. Is Storyboarder already open?'
        // })
      } else {
        appDialog.showMessageBox(null, {
          type: 'error',
          message: 'Could not start the mobile server.',
          details: String(err && err.stack || err)
        })
      }
    })
  }




  // setup the menu
  appTitlebar.install()
  createMenu({
    store,
    send: (event, ...rest) => {
      // Shot Generator menu entries (Undo/Redo, Duplicate, View …) never had a listener on menuBus,
      // so their accelerators (Ctrl+Z …) did nothing. Hand them to the SG ipcMain handlers,
      // or straight to the focused window when only its renderer listens.
      if (event.startsWith('shot-generator:')) {
        if (ipcMain.listenerCount(event)) return ipcMain.emit(event, {}, ...rest)
        const win = BrowserWindow.getFocusedWindow()
        return win && win.webContents.send(event, ...rest)
      }
      menuBus.emit(event, event, ...rest)
    }
  })



  // open the welcome window when the app loads up first
  openWelcomeWindow()

  // Storyboarder Extended: quiet update check a few seconds after start (installed app only),
  // and the "first start after an update" hook (main/updater.js)
  updater.init({ prefModule })

  // was a file passed on the command line?
  // Upstream only did this in dev mode, so a double click on a .storyboarder file
  // in the installed app only showed the welcome window (Windows passes the path as argument).
  {
    const filePath = fileArgFrom(process.argv)

    if (filePath) {
      if (fs.existsSync(filePath)) {

        // wait 300 msecs for windows to load
        setTimeout(() => openFile(filePath), 300)

        // prevent welcomeWindow from popping up
        welcomeWindow.hide()
        welcomeWindow.removeAllListeners('ready-to-show')
        return

      } else {
        log.error('Could not load', filePath)
        dialog.showErrorBox(
          'Could not load requested file',
          `Error loading ${filePath}`
        )
      }
    }
  }

  // this only works on mac.
  if (toBeOpenedPath) {
    openFile(toBeOpenedPath)
    return
  }

})

let openKeyCommandWindow = () => {
  if (keyCommandWindow) {
    keyCommandWindow.focus()
    return
  }

  keyCommandWindow = new BrowserWindow({
    width: 1158,
    height: 925,
    maximizable: false,
    center: true,
    show: false,
    resizable: false,
    frame: false,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  remoteMain.enable(keyCommandWindow.webContents)
  keyCommandWindow.loadURL(`file://${__dirname}/../keycommand-window.html`)
  keyCommandWindow.once('ready-to-show', () => {
    setTimeout(() => keyCommandWindow.show(), 250) // wait for DOM
  })
  keyCommandWindow.on('close', () => {
    keyCommandWindow = null
  })
  // frameless window closes when clicking away instead of staying open in the background
  keyCommandWindow.on('blur', () => {
    setTimeout(() => {
      if (keyCommandWindow && !keyCommandWindow.isDestroyed() && !keyCommandWindow.isFocused()) keyCommandWindow.close()
    }, 150)
  })
}

// set while the app is quitting (menu Quit / Ctrl+Q); an untitled project's close prompt cancels the quit,
// "Save As…" there picks it up again once the project is saved (see will-prevent-unload)
let appQuitting = false
app.on('before-quit', () => { appQuitting = true })
// PDF temp folders of this session; prints still open in SumatraPDF are skipped
app.on('will-quit', () => { try { tempCleanup.cleanupOnQuit() } catch (err) {} })
ipcMain.on('temp-cleanup:busy', (event, dir, isBusy) => tempCleanup.setBusy(dir, isBusy))

app.on('activate', ()=> {
  if (!mainWindow && !welcomeWindow) openWelcomeWindow()
})

let openNewWindow = () => {
  // reset state
  currentFile = undefined
  currentFileLastModified = undefined
  currentPath = undefined
  currentScriptDataObject = undefined

  if (!newWindow) {
    // TODO this code is never called currently, as the window is created w/ welcome
    newWindow = new BrowserWindow({
      width: 600,
      height: 580,
      show: false,
      center: true,
      parent: welcomeWindow,
      resizable: false,
      frame: false,
      modal: true,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false
      }
    })
    remoteMain.enable(newWindow.webContents)
    newWindow.loadURL(`file://${__dirname}/../new.html`)
    newWindow.once('ready-to-show', () => {
      newWindow.show()
    })
  } else {
    // ensure we clear the tabs
    newWindow.reload()
    setTimeout(() => {
      newWindow.show()
    }, 200)
  }
}

let openWelcomeWindow = () => {
  // start window (28.11.): storyboards + storybits, resizable
  welcomeWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    center: true,
    show: false,
    resizable: true,
    ...appTitlebar.dialogOptions({ frame: false }),
    backgroundColor: '#1f1f1f',
    webPreferences: {
      webSecurity: false,
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  remoteMain.enable(welcomeWindow.webContents)
  welcomeWindow.loadURL(`file://${__dirname}/../welcome.html`)

  newWindow = new BrowserWindow({
    width: 640,
    height: 580,
    show: false,
    parent: welcomeWindow,
    resizable: false,
    frame: false,
    modal: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  remoteMain.enable(newWindow.webContents)
  newWindow.loadURL(`file://${__dirname}/../new.html`)

  // drop projects that no longer exist (upstream spliced the list it was iterating, which skipped
  // the entry after each removed one, so some missing projects stayed; Kleinkram 28.11.)
  if (prefs.recentDocuments) {
    const existing = prefs.recentDocuments.filter(recentDocument => {
      try {
        fs.accessSync(recentDocument.filename, fs.R_OK)
        return true
      } catch (e) {
        return false
      }
    })
    prefs.recentDocuments = existing
    prefModule.set('recentDocuments', existing)
  }

  welcomeWindow.once('ready-to-show', () => {
    setTimeout(() => {
      welcomeWindow.show()
      analytics.screenView('welcome')
    }, 300)

  })

  welcomeWindow.once('close', () => {
    welcomeWindow = null
    if (!welcomeInprogress) {
      analytics.event('Application', 'quit')
      app.quit()
    } else {
      welcomeInprogress = false
    }
  })
}

// a script that has no storyboards yet is imported without questions (Yannic 28.11.):
// a copy goes to <userData>/untitled/<stamp>/<Script>.<ext>, the project lives next to that copy,
// the original script stays untouched
const isNewScript = filepath =>
  ['.fountain', '.fdx'].includes(path.extname(filepath).toLowerCase()) &&
  !untitledProject.isUntitled(filepath, app.getPath('userData')) &&
  !fs.existsSync(path.join(path.dirname(filepath), 'storyboards', 'storyboard.settings'))

const copyScriptToUntitled = filepath => {
  const dir = path.dirname(untitledProject.newUntitledPath(app.getPath('userData')))
  fs.mkdirpSync(dir)
  const copy = path.join(dir, path.basename(filepath))
  fs.copyFileSync(filepath, copy)
  log.info('imported script as untitled project', filepath, '->', copy)
  return copy
}

// recent list / welcome window: a script project is called like its script file
const scriptMetadata = metadata => ({ ...(metadata || {}), title: path.basename(currentFile, path.extname(currentFile)) })

// a project is open: ask it to close first and only go on once it really closed. Its close prompt
// may say Cancel; then nothing may have changed yet – current file, script watcher, recent list,
// imported script copy (Kleinkram 28.11.; loadStoryboarderWindow does the same for itself)
const deferUntilProjectClosed = next => {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  const state = projectWindowStates.get(mainWindow.webContents.id)
  if (!state) return false
  isLoadingProject = true
  state.pendingLoad = next
  mainWindow.close()
  return true
}

let openFile = filepath => {
  if (deferUntilProjectClosed(() => openFile(filepath))) return
  if (isNewScript(filepath)) {
    try {
      filepath = copyScriptToUntitled(filepath)
    } catch (err) {
      log.error(err)
      appDialog.showMessageBox(null, { type: 'error', message: 'Could not import the script.', detail: err.message })
      return
    }
  }
  let filename = path.basename(filepath)
  let extname = path.extname(filepath)

  if (extname === '.storyboarder') {
    /// LOAD STORYBOARDER FILE
    addToRecentDocs(filepath, {
      boards: 2,
      time: 3000,
    })
    loadStoryboarderWindow(filepath)

  } else if (extname === '.fdx') {
    fs.readFile(filepath, 'utf-8', (err, data) => {
      if (err) {
        appDialog.showMessageBox(null, {
          type: 'error',
          message: 'Could not open Final Draft file.',
          detail: err.message
        })
        return
      }
      let parser = new xml2js.Parser()
      parser.parseString(data, (err, fdxObj) => {
        if (err) {
          appDialog.showMessageBox(null, {
            type: 'error',
            message: 'Could not parse Final Draft XML.',
            detail: err.message
          })
          return
        }

        currentFile = filepath
        currentPath = path.join(path.dirname(currentFile), 'storyboards')

        try {
          let [scriptData, locations, characters, metadata] = processFdxData(fdxObj)

          findOrCreateProjectFolder([
            scriptData,
            locations,
            characters,
            metadata
          ])
        } catch (error) {
          log.error(error)
          appDialog.showMessageBox(null, {
            type: 'error',
            message: 'Could not parse Final Draft data.',
            detail: error.message
          })
        }
      })
    })

  } else if (extname == '.fountain') {
    currentFile = filepath
    currentPath = path.join(path.dirname(currentFile), 'storyboards')

    fs.readFile(filepath, 'utf-8', (err, data) => {
      if (err) {
        appDialog.showMessageBox(null, {
          type: 'error',
          message: 'Could not read Fountain script.',
          detail: err.message
        })
        return
      }
      try {
        data = ensureFountainSceneIds(filepath, data)
        findOrCreateProjectFolder(
          processFountainData(data, true, false)
        )
      } catch (error) {
        log.error(error)
        appDialog.showMessageBox(null, {
          type: 'error',
          message: 'Could not parse Fountain script.',
          detail: error.message
        })
      }
    })
  }
}

const findOrCreateProjectFolder = (scriptDataObject) => {
  // check for storyboard.settings file
  if (fs.existsSync(path.join(currentPath, 'storyboard.settings'))) {
    // project already exists
    let boardSettings = JSON.parse(fs.readFileSync(path.join(currentPath, 'storyboard.settings')))
    if (!boardSettings.lastScene) {
      boardSettings.lastScene = 0
    }

    switch (path.extname(currentFile)) {
      case '.fdx':
        // log.info('got existing .fdx project data')
        setWatchedScript()
        addToRecentDocs(currentFile, scriptMetadata(scriptDataObject[3]))
        loadStoryboarderWindow(currentFile, scriptDataObject[0], scriptDataObject[1], scriptDataObject[2], boardSettings, currentPath)
        break
      case '.fountain':
        // log.info('got existing .fountain project data')
        setWatchedScript()
        addToRecentDocs(currentFile, scriptMetadata(scriptDataObject[3]))
        loadStoryboarderWindow(currentFile, scriptDataObject[0], scriptDataObject[1], scriptDataObject[2], boardSettings, currentPath)
        break
    }

  } else {
    // create
    currentScriptDataObject = scriptDataObject
    // imported script (see openFile): no aspect ratio question, last used one
    if (untitledProject.isUntitled(currentFile, app.getPath('userData'))) {
      createAndLoadProject(prefModule.getPrefs().lastAspectRatio || 16 / 9)
      return
    }
    newWindow.webContents.send('setTab', 1)
    newWindow.show()
    // wait for 'createNew' via ipc, which triggers createAndLoadProject
  }
}

let openDialogue = () => {
  dialog.showOpenDialog({
    title: "Open Script or Storyboarder",
    filters:[
      {
        name: 'Screenplay or Storyboarder',
        extensions: [
          'storyboarder',
          'fountain',
          'fdx'
        ]
      },
    ]}
  ).then(({ filePaths }) => {
    if (filePaths.length) {
      openFile(filePaths[0])
    }
  })
  .catch(err => log.error(err))
}

// File > Import Script… – only scripts in the filter, opens the script as a project with scenes
let importScriptDialogue = () => {
  dialog.showOpenDialog({
    title: 'Import Script',
    buttonLabel: 'Import',
    filters: [
      { name: 'Screenplay (Fountain, Final Draft)', extensions: ['fountain', 'fdx'] }
    ]
  }).then(({ filePaths }) => {
    if (filePaths.length) openFile(filePaths[0])
  }).catch(err => log.error(err))
}

let importImagesDialogue = (shouldReplace = false) => {
  dialog.showOpenDialog(
    {
      title: shouldReplace ? "Replace Reference Layer Image" : "Import Boards",
      filters:[
        {name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'psd']},
      ],
      properties: [
        "openFile",
        ...(
          os.platform() === 'darwin'
            // macOS can select a folder
            ? ["openDirectory"]
            // ... Windows and Linux can’t
            : []
        ),
        ...(
          shouldReplace
            // "replace" only allows a single image
            ? []
            // "import new" allows multiple images
            : ["multiSelections"]
        )
      ]
    }
  ).then(({ filePaths }) => {
    if (filePaths.length) {
      filePaths = filePaths.sort()
      let filepathsRecursive = []
      let handleDirectory = (dirPath) => {
        let innerFilenames = fs.readdirSync(dirPath)
        for(let innerFilename of innerFilenames) {
          var innerFilePath = path.join(dirPath, innerFilename)
          let stats = fs.statSync(innerFilePath)
          if(stats.isFile()) {
            filepathsRecursive.push(innerFilePath)
          } else if(stats.isDirectory()) {
            handleDirectory(innerFilePath)
          }
        }
      }
      for(let filepath of filePaths) {
        let stats = fs.statSync(filepath)
        if(stats.isFile()) {
          filepathsRecursive.push(filepath)
        } else if(stats.isDirectory()) {
          handleDirectory(filepath)
        }
      }

      if (shouldReplace) {
        mainWindow.webContents.send('importImageAndReplace', filepathsRecursive)
      } else {
        mainWindow.webContents.send('insertNewBoardsWithFiles', filepathsRecursive)
      }
    }
  }).catch(err => {
    log.error(err)
  })
}

const processFdxData = fdxObj => {
  try {
    ensureFdxSceneIds(fdxObj)
  } catch (err) {
    throw new Error('Could not add scene ids to Final Draft data.\n' + error.message)
    return
  }

  let scriptData = importerFinalDraft.importFdxData(fdxObj)

  let locations = importerFinalDraft.getScriptLocations(scriptData)
  let characters = importerFinalDraft.getScriptCharacters(scriptData)

  let metadata = {
    type: 'script',

    // TODO is this metadata needed?
    //
    // sceneBoardsCount: 0,
    // sceneCount: 0,
    // totalMovieTime: 0,

    title: path.basename(currentFile, path.extname(currentFile))
  }

  return [scriptData, locations, characters, metadata]
}

let processFountainData = (data, create, update) => {
  let scriptData = fountain.parse(data, true)
  let locations = fountainDataParser.getLocations(scriptData.tokens)
  let characters = fountainDataParser.getCharacters(scriptData.tokens)
  scriptData = fountainDataParser.parse(scriptData.tokens)
  let metadata = {type: 'script', sceneBoardsCount: 0, sceneCount: 0, totalMovieTime: 0}

  let boardsDirectoryFolders = fs.existsSync(currentPath)
    ? fs.readdirSync(currentPath).filter(file => fs.statSync(path.join(currentPath, file)).isDirectory())
    : []

  // fallback title in case one is not provided
  metadata.title = path.basename(currentFile, path.extname(currentFile))

  for (var node of scriptData) {
    switch (node.type) {
      case 'title':
        if (node.text) { metadata.title = node.text.replace(/<(?:.|\n)*?>/gm, '') }
        break
      case 'scene':
        metadata.sceneCount++
        let id
        if (node.scene_id) {
          id = node.scene_id.split('-')
          if (id.length>1) {
            id = id[1]
          } else {
            id = id[0]
          }
        } else {
          id = 'G' + metadata.sceneCount
        }
        for (var directory in boardsDirectoryFolders) {
          if (directory.includes(id)) {
            metadata.sceneBoardsCount++
            // load board file and get stats and shit
            break
          }
        }
        break
    }
  }

  let scenesWithSceneNumbers = scriptData.reduce(
    (coll, node) =>
      (node.type === 'scene' && node.scene_number)
        ? coll + 1
        : coll
  , 0)
  if (scenesWithSceneNumbers === 0) throw new Error('Could not find any numbered scenes in this Fountain script.')

  switch (scriptData[scriptData.length-1].type) {
    case 'section':
      metadata.totalMovieTime = scriptData[scriptData.length-1].time + scriptData[scriptData.length-1].duration
      break
    case 'scene':
      let lastNode = scriptData[scriptData.length-1]['script'][scriptData[scriptData.length-1]['script'].length-1]
      metadata.totalMovieTime = lastNode.time + lastNode.duration
      break
  }

  // unused
  // if (update) {
  //   mainWindow.webContents.send('updateScript', 1)//, diffScene)
  // }

  return [scriptData, locations, characters, metadata]
}

const onScriptFileChange = (eventType, filepath, stats) => {
  if (eventType === 'change') {

    // check last modified to determine if we should reload
    let lastModified = fs.statSync(currentFile).mtimeMs
    if (currentFileLastModified && (lastModified === currentFileLastModified)) {
      // file hasn't changed. cancel.
      return
    }
    currentFileLastModified = lastModified

    // load
    let data = fs.readFileSync(filepath, 'utf-8')

    if (path.extname(filepath) === '.fountain') {
      try {
        // write scene ids for any new scenes
        data = ensureFountainSceneIds(filepath, data)
        let [scriptData, locations, characters, metadata] = processFountainData(data, false, false)
        mainWindow.webContents.send('reloadScript', [scriptData, locations, characters])
      } catch (error) {
        appDialog.showMessageBox(null, {
          type: 'error',
          message: 'Could not reload script.',
          detail: error.message
        })
      }

    } else if (path.extname(filepath) === '.fdx') {
      let parser = new xml2js.Parser()
      parser.parseString(data, (err, fdxObj) => {
        if (err) {
          appDialog.showMessageBox(null, {
            type: 'error',
            message: 'Could not parse Final Draft XML.',
            detail: err.message
          })
          return
        }

        try {
          ensureFdxSceneIds(fdxObj)
          let [scriptData, locations, characters, metadata] = processFdxData(fdxObj)
          mainWindow.webContents.send('reloadScript', [scriptData, locations, characters])
        } catch (error) {
          appDialog.showMessageBox(null, {
            type: 'error',
            message: 'Could not reload script.',
            detail: error.message
          })
        }
      })
    }
  }
}

const setWatchedScript = () => {
  if (scriptWatcher) { scriptWatcher.close() }

  scriptWatcher = chokidar.watch(currentFile, {
    disableGlobbing: true // treat file strings as literal file names
  })
  scriptWatcher.on('all', onScriptFileChange)
}

const ensureFdxSceneIds = fdxObj => {
  let added = importerFinalDraft.insertSceneIds(fdxObj)

  if (added.length) {
    let builder = new xml2js.Builder({
      xmldec: {
        version: '1.0',
        encoding: 'UTF-8',
        standalone: false
      }
    })
    let xml = builder.buildObject(fdxObj)
    fs.writeFileSync(currentFile, xml)

    appDialog.showMessageBox(null, {
      type: 'info',
      message: 'We added scene IDs to the Final Draft script',
      detail: "Scene IDs are what we use to make sure we put the storyboards in the right place. " +
              "If you have your script open in an editor, you should reload it. " +
              "Also, you can change your script around as much as you want, "+
              "but please don't change the scene IDs.",
      buttons: ['OK']
    })
  }
}

const ensureFountainSceneIds = (filePath, data) => {
  let sceneIdScript = fountainSceneIdUtil.insertSceneIds(data)

  if (sceneIdScript[1]) {
    appDialog.showMessageBox(null, {
      type: 'info',
      message: 'We added scene IDs to your fountain script.',
      detail: "Scene IDs are what we use to make sure we put the storyboards in the right place. If you have your script open in an editor, you should reload it. Also, you can change your script around as much as you want, but please don't change the scene IDs.",
      buttons: ['OK']
    })

    fs.writeFileSync(filePath, sceneIdScript[0])
    data = sceneIdScript[0]
  }

  return data
}


// unused
// let getSceneDifference = (scriptA, scriptB) => {
//   let i = 0
//   for (var node of scriptB) {
//     if(!scriptA[i]) {
//       return i
//     }
//     if (JSON.stringify(node) !== JSON.stringify(scriptA[i])) {
//       return i
//     }
//     i++
//   }
//   return false
// }


////////////////////////////////////////////////////////////
// new functions
////////////////////////////////////////////////////////////

// New storyboard without asking for a name: it starts in <userData>/untitled/<stamp>/,
// saves there right away and moves to a place of the user's choice when it gets named
// (click on the name at the bottom left, or File › Save As…).
const createUntitledScene = aspectRatio => {
  // Cancel in the open project's close prompt: no new folder, no recent entry, script state stays
  if (deferUntilProjectClosed(() => createUntitledScene(aspectRatio))) return
  aspectRatio = Number(aspectRatio) || 16 / 9
  prefModule.set('lastAspectRatio', aspectRatio, true) // sync: two async writes of pref.json in a row can corrupt it

  // reset script state, so the new window is a plain storyboard
  currentFile = undefined
  currentFileLastModified = undefined
  currentPath = undefined
  currentScriptDataObject = undefined

  const storyboarderFilePath = untitledProject.newUntitledPath(app.getPath('userData'))
  const folder = path.dirname(storyboarderFilePath)
  fs.mkdirpSync(path.join(folder, 'images'))

  let newBoardObject = {
    version: pkg.version,
    aspectRatio: aspectRatio,
    fps: prefModule.getPrefs().lastUsedFps || 24,
    defaultBoardTiming: prefs.defaultBoardTiming,
    boards: []
  }
  fs.writeFileSync(storyboarderFilePath, JSON.stringify(newBoardObject))
  log.info('created untitled project', storyboarderFilePath)

  addToRecentDocs(storyboarderFilePath, { title: untitledProject.untitledLabel(storyboarderFilePath) })
  loadStoryboarderWindow(storyboarderFilePath)

  analytics.event('Application', 'new', newBoardObject.aspectRatio)
}

// File › New Storyboard (Ctrl+N): no dialog at all, last used aspect ratio
const newStoryboardNow = () => {
  if (newWindow && !newWindow.isDestroyed()) newWindow.hide()
  createUntitledScene(prefModule.getPrefs().lastAspectRatio || 16 / 9)
}

// upstream flow with a save dialog (kept, no longer called)
const createAndLoadScene = async aspectRatio => {
  // if directory exists, showSaveDialog will prompt to confirm overwrite
  let { canceled, filePath } = await dialog.showSaveDialog({
    title: "New Storyboard",
    buttonLabel: "Create",
    defaultPath: app.getPath('documents'),
    options: {
      properties: [
        // show overwrite confirmation on linux (UNTESTED)
        // is `true` the default? not sure …
        "showOverwriteConfirmation"
      ]
    }
  })

  if (canceled) return

  // if the filePath exists ...
  if (fs.existsSync(filePath)) {
    // ... and is a folder ...
    if (fs.lstatSync(filePath).isDirectory()) {
      // ... try to trash it ...
      log.info('\ttrash existing folder', filePath)
      await trash(filePath)
    } else {
      dialog.showMessageBox(null, {
        message: "Could not overwrite file " + path.basename(filePath) + ". Only folders can be overwritten."
      })
      return
    }
  }

  fs.mkdirSync(filePath)

  let boardName = path.basename(filePath)
  let storyboarderFilePath = path.join(filePath, boardName + '.storyboarder')

  let newBoardObject = {
    version: pkg.version,
    aspectRatio: aspectRatio,
    fps: prefModule.getPrefs().lastUsedFps || 24,
    defaultBoardTiming: prefs.defaultBoardTiming,
    boards: []
  }

  fs.writeFileSync(storyboarderFilePath, JSON.stringify(newBoardObject))
  fs.mkdirSync(path.join(filePath, 'images'))

  addToRecentDocs(storyboarderFilePath, newBoardObject)
  loadStoryboarderWindow(storyboarderFilePath)

  analytics.event('Application', 'new', newBoardObject.aspectRatio)
}

const createAndLoadProject = aspectRatio => {
  fs.ensureDirSync(currentPath)

  let boardSettings = {
    lastScene: 0,
    aspectRatio
  }
  fs.writeFileSync(path.join(currentPath, 'storyboard.settings'), JSON.stringify(boardSettings))

  setWatchedScript()
  addToRecentDocs(currentFile, scriptMetadata(currentScriptDataObject[3]))
  loadStoryboarderWindow(currentFile, currentScriptDataObject[0], currentScriptDataObject[1], currentScriptDataObject[2], boardSettings, currentPath)
}

let loadStoryboarderWindow = (filename, scriptData, locations, characters, boardSettings, currentPath) => {
  isLoadingProject = true

  // a project is open: close it first and only go on once it is really closed –
  // its close prompt (untitled / unsaved) may say Cancel, then it stays the only window (Yannic 28.11.)
  if (mainWindow && !mainWindow.isDestroyed()) {
    const oldState = projectWindowStates.get(mainWindow.webContents.id)
    if (oldState) {
      oldState.pendingLoad = () => loadStoryboarderWindow(filename, scriptData, locations, characters, boardSettings, currentPath)
      mainWindow.close()
      return
    }
    mainWindow.close()
  }

  if (welcomeWindow) {
    welcomeWindow.hide()
  }
  if (newWindow) {
    newWindow.hide()
  }

  const { width, height } = electron.screen.getPrimaryDisplay().workAreaSize
  mainWindow = new BrowserWindow({
    acceptFirstMouse: true,
    backgroundColor: '#333333',

    width: Math.min(width, 2480),
    height: Math.min(height, 1350),

    title: `${!scriptData && untitledProject.isUntitled(filename, app.getPath('userData')) ? 'Untitled' : path.basename(filename)} – Storyboarder Extended`,

    minWidth: 1024,
    minHeight: 640,
    show: false,
    resizable: true,
    ...appTitlebar.windowOptions(),
    webPreferences: {
      webgl: true,
      experimentalFeatures: true,
      experimentalCanvasFeatures: true,
      devTools: true,
      plugins: true,
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  remoteMain.enable(mainWindow.webContents)

  let projectName = path.basename(filename, path.extname(filename))
  loadingStatusWindow = new BrowserWindow({
    width: 450,
    height: 150,
    backgroundColor: '#333333',
    show: false,
    frame: false,
    resizable: isDev ? true : false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  remoteMain.enable(loadingStatusWindow.webContents)
  // one loading window per main window: 'log' and 'workspaceReady' find it via the sender,
  // and it is destroyed (not just hidden) when the workspace is ready or the window goes away
  const loadingWin = loadingStatusWindow
  const mainWcId = mainWindow.webContents.id
  loadingWindows.set(mainWcId, loadingWin)
  loadingWin.loadURL(`file://${__dirname}/../loading-status.html?name=${encodeURIComponent(projectName)}`)
  loadingWin.once('ready-to-show', () => {
    if (!loadingWin.isDestroyed() && loadingWindows.get(mainWcId) === loadingWin) loadingWin.show()
  })


  // http://stackoverflow.com/a/39305399
  // https://developer.mozilla.org/en-US/docs/Web/API/GlobalEventHandlers/onerror
  const onErrorInWindow = (event, message, source, lineno, colno, error) => {
    if (isDev) {
      if (mainWindow) {
        mainWindow.show()
        mainWindow.webContents.openDevTools()
      }
    }
    // log (message, place, stack) and error dialog: shared/catch-renderer-errors.js in the window itself
    analytics.exception(message, source, lineno)
  }

  ipcMain.on('errorInWindow', onErrorInWindow)
  mainWindow.loadURL(`file://${__dirname}/../main-window.html`)
  mainWindow.once('ready-to-show', () => {
    mainWindow.webContents.send('load', [filename, scriptData, locations, characters, boardSettings, currentPath])
    isLoadingProject = false
    analytics.screenView('main')
  })

  // TODO could move this to main-window code?
  if (isDev) {
    mainWindow.webContents.on('devtools-focused', event => { mainWindow.webContents.send('devtools-focused') })
    mainWindow.webContents.on('devtools-closed', event => { mainWindow.webContents.send('devtools-closed') })
  }

  // via https://github.com/electron/electron/blob/master/docs/api/web-contents.md#event-will-prevent-unload
  //     https://github.com/electron/electron/pull/9331
  //
  // if beforeunload is telling us to prevent unload ...
  const win = mainWindow
  const winId = win.webContents.id
  // per-window project state (untitled project, close prompt, move)
  const state = {
    file: filename,
    // imported scripts live in the untitled folder too and count as untitled (03.12.)
    untitled: untitledProject.isUntitled(filename, app.getPath('userData')),
    hasContent: true,
    discard: false,
    retire: null, // { dir, from, untitled } after the project was moved away
    quitAfterSave: false, // the close prompt came from quitting the app: quit once "Save As…" closed the window
    pendingLoad: null // another project waits until this window has closed (see top of loadStoryboarderWindow)
  }
  projectWindowStates.set(winId, state)

  win.once('closed', () => {
    projectWindowStates.delete(winId)
    log.info('project window closed', JSON.stringify({ quitAfterSave: state.quitAfterSave, retire: !!state.retire, isLoadingProject }))
    // saved via the close prompt while quitting: carry on quitting (not when the move reopens the project)
    if (state.quitAfterSave && state.retire && !isLoadingProject) setImmediate(() => app.quit())
    if (state.pendingLoad) {
      const load = state.pendingLoad
      state.pendingLoad = null
      setImmediate(load)
    }
    if (state.retire) {
      retireProjectFolder(state.retire)
    } else if (state.untitled && (state.discard || !state.hasContent)) {
      discardUntitledProject(state.file, { toTrash: state.hasContent })
    }
  })

  // Cancel in a close prompt: the project that wanted to open does not
  const cancelPendingLoad = () => {
    if (!state.pendingLoad) return
    state.pendingLoad = null
    isLoadingProject = false
  }

  mainWindow.webContents.on('will-prevent-unload', event => {
    // second round after "Discard" / "Close without saving": let it go (and a quit with it)
    if (state.allowUnload) {
      event.preventDefault() // allow unload
      return
    }
    // a prompt means the quit (if any) stops here; only "Save As…" / leaving resumes it
    const quitting = appQuitting
    appQuitting = false
    // the prompt is async (app look, see main/app-dialog.js): not calling preventDefault keeps
    // the window open for now; the answer closes it again (or quits) with allowUnload set
    if (state.prompting) {
      // asked again while the prompt is open (X clicked again, quit): same prompt, remember a quit
      state.promptQuitting = state.promptQuitting || quitting
      if (!win.isDestroyed()) win.focus()
      return
    }
    state.prompting = true
    state.promptQuitting = quitting
    const leaveNow = () => {
      state.allowUnload = true
      if (state.promptQuitting) {
        app.quit()
      } else if (!win.isDestroyed()) {
        win.close()
      }
    }
    const done = () => { state.prompting = false }

    // untitled project with content: Save As… / Discard / Cancel
    if (state.untitled && !state.retire) {
      appDialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Save As…', 'Discard', 'Cancel'],
        defaultId: 0,
        cancelId: 2,
        title: 'Save this storyboard?',
        message: 'This storyboard has no name yet.',
        detail: 'Save it under a name and place of your choice, or discard it (it goes to the recycle bin).'
      }).then(({ response }) => {
        done()
        if (win.isDestroyed()) return
        if (response === 1) {
          state.discard = true
          leaveNow()
        } else if (response === 0) {
          state.quitAfterSave = state.promptQuitting
          // a waiting project (pendingLoad) opens once the saved window has closed
          win.webContents.send('saveAs', { thenClose: true })
        } else {
          cancelPendingLoad()
        }
      })
      return
    }

    appDialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Close without saving', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Close without saving?',
      message: 'This project has unsaved changes. Close it anyway?'
    }).then(({ response }) => {
      done()
      if (win.isDestroyed()) return
      if (response === 0) {
        leaveNow()
      } else {
        cancelPendingLoad()
      }
    })
  })

  mainWindow.once('closed', event => {
    closeLoadingWindowFor(mainWcId)
    // WebGL was lost in this window: offer a restart (only a new GPU process brings WebGL back)
    if (state.webglLost && !appQuitting) setImmediate(() => offerGpuRestart('lost'))
    // on app exit the welcome window can already be destroyed
    if (welcomeWindow && !welcomeWindow.isDestroyed()) {
      ipcMain.removeListener('errorInWindow', onErrorInWindow)
      welcomeWindow.webContents.send('updateRecentDocuments')
      // when old workspace is closed,
      //   show the welcome window
      // EXCEPT if we're currently loading a new workspace
      //        (to take old's place)
      if (!isLoadingProject) {
        welcomeWindow.show()
        analytics.screenView('welcome')
      }

      if (appServer) appServer.setCanImport(false)

      // stop watching any fountain files
      if (scriptWatcher) { scriptWatcher.close() }

      analytics.event('Application', 'close')
    }
  })
}


let addToRecentDocs = (filename, metadata) => {
  let prefs = prefModule.getPrefs('add to recent')

  let recentDocuments
  if (!prefs.recentDocuments) {
    recentDocuments = []
  } else {
    recentDocuments = prefs.recentDocuments
  }

  let currPos = 0

  for (var document of recentDocuments) {
    if (path.resolve(document.filename) == path.resolve(filename)) { // "/" and "\" spellings are the same file
      recentDocuments.splice(currPos, 1)
      break
    }
    currPos++
  }

  let recentDocument = metadata

  if (!recentDocument.title && untitledProject.isUntitled(filename, app.getPath('userData'))) {
    recentDocument.title = untitledProject.untitledLabel(filename)
  }

  if (!recentDocument.title) {
    recentDocument.title = path.parse(filename).name // split(path.sep) kept the whole path for "/" spellings
  }

  recentDocument.filename = filename
  recentDocument.time = Date.now()
  recentDocuments.unshift(recentDocument)
  // save
  prefModule.set('recentDocuments', recentDocuments)
}

const removeFromRecentDocs = filename => {
  let recentDocuments = (prefModule.getPrefs('remove from recent').recentDocuments || [])
    .filter(d => path.resolve(d.filename) !== path.resolve(filename))
  prefModule.set('recentDocuments', recentDocuments, true)
}

////////////////////////////////////////////////////////////
// projects without a name (untitled) and moving projects
////////////////////////////////////////////////////////////

// webContents.id → { file, untitled, hasContent, discard, retire }
const projectWindowStates = new Map()

// delete an untitled project folder (only ever inside <userData>/untitled/)
const discardUntitledProject = async (file, { toTrash = true } = {}) => {
  const userData = app.getPath('userData')
  const dir = path.dirname(file)
  if (!untitledProject.isUntitled(file, userData) || !untitledProject.isInside(dir, untitledProject.untitledRoot(userData)) || path.resolve(dir) === path.resolve(untitledProject.untitledRoot(userData))) {
    log.warn('refusing to discard', dir)
    return
  }
  removeFromRecentDocs(file)
  if (welcomeWindow && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send('updateRecentDocuments')
  try {
    if (toTrash) {
      await trash(dir)
    } else {
      fs.removeSync(dir)
    }
    log.info('discarded untitled project', dir, toTrash ? '(trash)' : '(empty, removed)')
  } catch (err) {
    log.error('could not discard untitled project', dir, err)
  }
}

// old folder of a project that was moved (renamed): untitled → delete, named → recycle bin
const retireProjectFolder = async ({ dir, untitled }) => {
  try {
    if (!fs.existsSync(dir)) return
    if (untitled) {
      const root = untitledProject.untitledRoot(app.getPath('userData'))
      if (untitledProject.isInside(dir, root) && path.resolve(dir) !== path.resolve(root)) fs.removeSync(dir)
    } else {
      await trash(dir)
    }
    log.info('retired old project folder', dir)
  } catch (err) {
    log.error('could not retire old project folder', dir, err)
  }
}

// the main window tells us whether the untitled project has anything worth keeping
ipcMain.on('project:state', (event, { hasContent } = {}) => {
  const state = projectWindowStates.get(event.sender.id)
  if (state) state.hasContent = !!hasContent
  event.returnValue = true
})

// move a project (with all its files) to a new folder, which also names it:
//   <to>/<basename(to)>.storyboarder
// the window then opens the new file; when the old window closes, the old folder goes away
// "Save As…" from the close prompt, then Cancel in the save dialog: no quit, no waiting project
ipcMain.on('project:saveAsCanceled', event => {
  const state = projectWindowStates.get(event.sender.id)
  if (!state) return
  state.quitAfterSave = false
  if (state.pendingLoad) {
    state.pendingLoad = null
    isLoadingProject = false
  }
})

ipcMain.on('project:move', (event, { from, to } = {}) => {
  const reply = r => { event.returnValue = r }
  try {
    const userData = app.getPath('userData')
    const srcDir = path.dirname(path.resolve(from))
    const dstDir = path.resolve(to)
    const name = path.basename(dstDir)

    if (!fs.existsSync(from)) return reply({ error: 'The project file was not found.' })
    if (!untitledProject.isValidProjectFolder(dstDir)) return reply({ error: 'Please enter a name without a file extension.' })
    if (untitledProject.isInside(dstDir, srcDir) || untitledProject.isInside(srcDir, dstDir)) return reply({ error: 'The new place must not be inside the current project folder (or the other way round).' })
    if (untitledProject.isInside(dstDir, untitledProject.untitledRoot(userData))) return reply({ error: 'Please choose a place outside the app’s own folder.' })
    if (fs.existsSync(dstDir) && (!fs.lstatSync(dstDir).isDirectory() || fs.readdirSync(dstDir).length)) {
      return reply({ error: `“${name}” already exists there and is not an empty folder. Please choose another name.` })
    }

    const untitled = untitledProject.isUntitled(from, userData)
    fs.copySync(srcDir, dstDir)
    const copiedFile = path.join(dstDir, path.basename(from))
    // a script project keeps its script type: <to>/<name>.fountain|.fdx (storyboards/ stays next to it)
    const newFile = path.join(dstDir, name + path.extname(from))
    if (path.resolve(copiedFile) !== path.resolve(newFile)) fs.moveSync(copiedFile, newFile, { overwrite: false })

    // the old window must not save into the old place any more
    const state = projectWindowStates.get(event.sender.id)
    if (state) {
      state.retire = { dir: srcDir, untitled }
      state.untitled = false
    }

    removeFromRecentDocs(from)
    addToRecentDocs(newFile, {})
    log.info('moved project', srcDir, '→', dstDir)
    reply({ ok: true, file: newFile })
  } catch (err) {
    log.error('project:move failed', err)
    reply({ error: err.message })
  }
})

////////////////////////////////////////////////////////////
// ipc passthrough
////////////////////////////////////////////////////////////

//////////////////
// Main Window
//////////////////

menuBus.on('newBoard', (e, arg)=> {
  mainWindow.webContents.send('newBoard', arg)
})

menuBus.on('deleteBoards', (e, arg)=> {
  mainWindow.webContents.send('deleteBoards', arg)
})

menuBus.on('saveBuildingBlock', () => {
  if (mainWindow) mainWindow.webContents.send('saveBuildingBlock')
})
menuBus.on('insertBuildingBlock', () => {
  if (mainWindow) mainWindow.webContents.send('insertBuildingBlock')
})
menuBus.on('duplicateBoard', (e, arg)=> {
  mainWindow.webContents.send('duplicateBoard')
})

menuBus.on('reorderBoardsLeft', (e, arg)=> {
  mainWindow.webContents.send('reorderBoardsLeft')
})

menuBus.on('reorderBoardsRight', (e, arg)=> {
  mainWindow.webContents.send('reorderBoardsRight')
})

menuBus.on('togglePlayback', (e, arg)=> {
  mainWindow.webContents.send('togglePlayback')
})

menuBus.on('openInEditor', (e, arg)=> {
  mainWindow.webContents.send('openInEditor')
})

menuBus.on('goPreviousBoard', (e, arg)=> {
  mainWindow.webContents.send('goPreviousBoard')
})

menuBus.on('goNextBoard', (e, arg)=> {
  mainWindow.webContents.send('goNextBoard')
})

menuBus.on('previousScene', (e, arg)=> {
  mainWindow.webContents.send('previousScene')
})

menuBus.on('nextScene', (e, arg)=> {
  mainWindow.webContents.send('nextScene')
})

menuBus.on('copy', (e, arg)=> {
  mainWindow.webContents.send('copy')
})

menuBus.on('paste', (e, arg)=> {
  mainWindow.webContents.send('paste')
})

menuBus.on('paste-replace', () => {
  mainWindow.webContents.send('paste-replace')
})

/// TOOLS

menuBus.on('undo', (e, arg)=> {
  mainWindow.webContents.send('undo')
})


menuBus.on('redo', (e, arg)=> {
  mainWindow.webContents.send('redo')
})

menuBus.on('setTool', (e, arg) =>
  mainWindow.webContents.send('setTool', arg))

menuBus.on('useColor', (e, arg)=> {
  mainWindow.webContents.send('useColor', arg)
})

menuBus.on('clear', (e, arg) => {
  mainWindow.webContents.send('clear', arg)
})

menuBus.on('brushSize', (e, arg)=> {
  mainWindow.webContents.send('brushSize', arg)
})

menuBus.on('flipBoard', (e, arg)=> {
  mainWindow.webContents.send('flipBoard', arg)
})

/// VIEW

menuBus.on('cycleViewMode', (e, arg)=> {
  mainWindow.webContents.send('cycleViewMode', arg)
})

menuBus.on('toggleCaptions', (e, arg)=> {
  mainWindow.webContents.send('toggleCaptions', arg)
})

menuBus.on('toggleTimeline', () =>
  mainWindow.webContents.send('toggleTimeline'))

//////////////////
// Welcome Window
//////////////////


ipcMain.on('openFile', (e, arg)=> {
  openFile(arg)
})

// start window: "Remove" next to a storyboard that was not found
ipcMain.on('recent:remove', (e, filename) => {
  if (!filename) return
  removeFromRecentDocs(filename)
  if (welcomeWindow && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send('updateRecentDocuments')
})



// openDialogue (ipc and menu)
ipcMain.on('openDialogue', () => openDialogue())
menuBus.on('openDialogue', () => openDialogue())
menuBus.on('importScriptDialogue', () => importScriptDialogue())
ipcMain.on('importScriptDialogue', () => importScriptDialogue())

// importImagesDialogue (ipc and menu)
ipcMain.on('importImagesDialogue', (e, arg) => {
  importImagesDialogue(arg)
  mainWindow.webContents.send('importNotification', arg)
})
menuBus.on('importImagesDialogue', (e, arg) => {
  importImagesDialogue(arg)
  mainWindow.webContents.send('importNotification', arg)
})



ipcMain.on('createNew', (e, aspectRatio) => {
  newWindow.hide()

  let isProject = currentFile && (path.extname(currentFile) === '.fdx' || path.extname(currentFile) === '.fountain')
  if (isProject) {
    createAndLoadProject(aspectRatio)
  } else {
    createUntitledScene(aspectRatio)
  }
})

ipcMain.on('newStoryboard', () => newStoryboardNow())

// start window (28.11.): preferences, storybits
ipcMain.on('openPreferences', () => preferencesUI.show())
ipcMain.on('buildingBlocksChanged', () => {
  if (welcomeWindow && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send('buildingBlocksChanged')
})
// "Insert" in the start window: into the open storyboard, otherwise into a new untitled one
let pendingBlockId = null
ipcMain.on('blocks:insert', (event, id) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('insertBuildingBlock', id)
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  } else {
    pendingBlockId = id
    newStoryboardNow()
  }
})
menuBus.on('newStoryboard', () => newStoryboardNow())

ipcMain.on('openNewWindow', (e, arg)=> {
  openNewWindow()
})

ipcMain.on('preventSleep', ()=> {
  powerSaveId = powerSaveBlocker.start('prevent-display-sleep')
})

ipcMain.on('resumeSleep', ()=> {
  powerSaveBlocker.stop(powerSaveId)
})

/// menu pass through

ipcMain.on('goBeginning', (event, arg)=> {
  mainWindow.webContents.send('goBeginning')
})

ipcMain.on('goPreviousScene', (event, arg)=> {
  mainWindow.webContents.send('goPreviousScene')
})

ipcMain.on('goPrevious', (event, arg)=> {
  mainWindow.webContents.send('goPrevious')
})

ipcMain.on('goNext', (event, arg)=> {
  mainWindow.webContents.send('goNext')
})

ipcMain.on('goNextScene', (event, arg)=> {
  mainWindow.webContents.send('goNextScene')
})

menuBus.on('toggleSpeaking', (event, arg)=> {
  mainWindow.webContents.send('toggleSpeaking')
})

menuBus.on('stopAllSounds', event =>
  mainWindow.webContents.send('stopAllSounds'))

menuBus.on('addAudioFile', event =>
  mainWindow.webContents.send('addAudioFile'))

ipcMain.on('playsfx', (event, arg)=> {
  if (welcomeWindow) {
    welcomeWindow.webContents.send('playsfx', arg)
  }
})

ipcMain.on('test', (event, arg)=> {
  log.info('test', arg)
})

ipcMain.on('textInputMode', (event, arg)=> {
  mainWindow.webContents.send('textInputMode', arg)
})

menuBus.on('preferences', (event, arg) => {
  preferencesUI.show()
  analytics.screenView('preferences')
})

// Storyboarder Extended: tutorials (js/tutorial). Help › Tutorials… opens the chapter list in the
// focused window (main window or Shot Generator); without one of them: the welcome window,
// then Preferences › Tutorials. The welcome window's "Tutorials…" link comes in via ipc.
const tutorialWindows = () => [mainWindow, shotGeneratorWindow.getWindow()].filter(w => w && !w.isDestroyed())
menuBus.on('tutorials:open', () => {
  const wins = tutorialWindows()
  const focused = BrowserWindow.getFocusedWindow()
  const win = wins.find(w => w === focused) ||
    (mainWindow && !mainWindow.isDestroyed() && mainWindow) ||
    (welcomeWindow && !welcomeWindow.isDestroyed() && welcomeWindow.isVisible() && welcomeWindow)
  if (win) {
    win.focus()
    win.webContents.send('tutorials:open')
  } else {
    preferencesUI.show()
  }
})
ipcMain.on('tutorials:open', () => menuBus.emit('tutorials:open'))
// start a chapter in its own window (from the chapter list of the other window or from the preferences)
ipcMain.on('tutorials:start', (event, { id, window: kind }) => {
  const hasMain = mainWindow && !mainWindow.isDestroyed()
  if (!hasMain) {
    // no storyboard open (welcome window): the chapter starts as soon as its window opens
    prefModule.set('tutorials.pending', id, true)
    return
  }
  if (kind === 'shot-generator') {
    const sg = shotGeneratorWindow.getWindow()
    if (sg && !sg.isDestroyed() && sg.isVisible()) {
      sg.focus()
      sg.webContents.send('tutorials:start', id)
    } else {
      // the Shot Generator picks the chapter up as soon as it is open and laid out
      prefModule.set('tutorials.pending', id, true)
      ipcMain.emit('shot-generator:open', {})
    }
  } else if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus()
    mainWindow.webContents.send('tutorials:start', id)
  }
})
// switches/progress changed somewhere: every window re-reads (chapter lists, preferences page)
ipcMain.on('tutorials:changed', event => {
  BrowserWindow.getAllWindows().forEach(w => {
    if (!w.isDestroyed() && w.webContents !== event.sender) w.webContents.send('tutorials:changed')
  })
})

menuBus.on('toggleGuide', (event, arg) => {
  mainWindow.webContents.send('toggleGuide', arg)
})

menuBus.on('toggleOnionSkin', event =>
  mainWindow.webContents.send('toggleOnionSkin'))

menuBus.on('toggleNewShot', (event, arg) => {
  mainWindow.webContents.send('toggleNewShot', arg)
})

menuBus.on('showTip', (event, arg) => {
  mainWindow.webContents.send('showTip', arg)
})

menuBus.on('exportAnimatedGif', (event, arg) => {
  mainWindow.webContents.send('exportAnimatedGif', arg)
})

menuBus.on('exportVideo', (event, arg) => {
  mainWindow.webContents.send('exportVideo', arg)
})

menuBus.on('exportFcp', (event, arg) => {
  mainWindow.webContents.send('exportFcp', arg)
})

menuBus.on('exportImages', (event, arg) => {
  mainWindow.webContents.send('exportImages', arg)
})

menuBus.on('exportZIP', (event, arg) => {
  mainWindow.webContents.send('exportZIP', arg)
})

menuBus.on('exportCleanup', (event, arg) => {
  mainWindow.webContents.send('exportCleanup', arg)
})

menuBus.on('save', (event, arg) => {
  mainWindow.webContents.send('save', arg)
})

menuBus.on('saveAs', (event, arg) => {
  mainWindow.webContents.send('saveAs', arg)
})

ipcMain.on('prefs:change', (event, arg) => {
  mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('prefs:change', arg)
})

// Preferences > Shortcuts: open the key mapping
ipcMain.on('prefs:show-key-commands', () => openKeyCommandWindow())

menuBus.on('showKeyCommands', (event, arg) => {
  openKeyCommandWindow()
  analytics.screenView('key commands')
})

ipcMain.on('analyticsScreen', (event, screenName) => {
  analytics.screenView(screenName)
})

ipcMain.on('analyticsEvent', (event, category, action, label, value) => {
  analytics.event(category, action, label, value)
})

ipcMain.on('analyticsTiming', (event, category, name, ms) => {
  analytics.timing(category, name, ms)
})

ipcMain.on('log', (event, opt) => {
  const w = loadingWindows.get(event.sender.id)
  w && !w.isDestroyed() && w.webContents.send('log', opt)
})

// the project window could not finish loading (e.g. WebGL unavailable): close it and its
// loading window, back to the welcome window, then say what happened
ipcMain.on('project:load-failed', (event, { message, webgl } = {}) => {
  log.error('project load failed:', message, webgl ? '(WebGL unavailable)' : '')
  closeLoadingWindowFor(event.sender.id)
  // openFile already put the file on the recent list: a project that cannot be opened must not stay there
  const failedState = projectWindowStates.get(event.sender.id)
  if (!webgl && failedState && failedState.file) removeFromRecentDocs(failedState.file)
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win && !win.isDestroyed()) {
    win.destroy() // no beforeunload: nothing of a half-loaded project gets saved
  }
  if (webgl) {
    setImmediate(() => offerGpuRestart('unavailable'))
  } else {
    const parent = welcomeWindow && !welcomeWindow.isDestroyed() ? welcomeWindow : null
    setImmediate(() => appDialog.showMessageBox(parent, { type: 'error', title: 'Could not open project', message: 'The project could not be opened.', detail: String(message || '') }))
  }
})

ipcMain.on('project:webgl-lost', event => {
  log.error('WebGL context lost in', windowNameFor(event.sender))
  const state = projectWindowStates.get(event.sender.id)
  if (state) state.webglLost = true
})

ipcMain.on('workspaceReady', event => {
  if (appServer) appServer.setCanImport(true)

  closeLoadingWindowFor(event.sender.id)

  // the window that is ready (not whatever `mainWindow` points to by now)
  const readyWin = BrowserWindow.fromWebContents(event.sender)
  if (readyWin && readyWin !== mainWindow) {
    if (!readyWin.isDestroyed()) readyWin.show()
    return
  }
  if (!mainWindow || mainWindow.isDestroyed()) return
  
  if (os.platform() == 'win32') {
    setTimeout(()=> {mainWindow.show()}, 1000)
  } else {
    mainWindow.show()
  }

  if (pendingBlockId) {
    const id = pendingBlockId
    pendingBlockId = null
    setTimeout(() => { mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('insertBuildingBlock', id, { replaceEmpty: true }) }, 600)
  }

  // only after the workspace is ready will it start getting future focus events
  mainWindow.on('focus', () => {
    mainWindow.webContents.send('focus')

    // if we're on a script-based project ...
    let isProject = currentFile && (path.extname(currentFile) === '.fdx' || path.extname(currentFile) === '.fountain')
    if (isProject) {
      // force an onScriptFileChange call
      onScriptFileChange('change', currentFile)
    }
  })
})

const notifyAllsWindows = (event, ...args) => {
  let allWindows = BrowserWindow.getAllWindows()
  for(let i = 0; i < allWindows.length; i ++) {
    if(! allWindows[i]) continue
    allWindows[i].send(event, ...args)
  }
}

ipcMain.on('languageChanged', (event, lng) => {
  languageSettings._loadFile()
  notifyAllsWindows("languageChanged", lng)
})

ipcMain.on('languageModified', (event, lng) => {
  notifyAllsWindows("languageModified", lng)
})

ipcMain.on('languageAdded', (event, lng) => {
  languageSettings._loadFile()
  notifyAllsWindows("languageAdded", lng)
})

ipcMain.on('languageRemoved', (event, lng) => {
  languageSettings._loadFile()
  notifyAllsWindows("languageRemoved", lng)
})

ipcMain.on('getCurrentLanguage', (event) => {
  event.returnValue = languageSettings.getSettingByKey("selectedLanguage")
})

ipcMain.on('openLanguagePreferences', (event) => {
  let win = LanguagePreferencesWindow.getWindow()
  if (win) {
    LanguagePreferencesWindow.reveal()
  } else {
    LanguagePreferencesWindow.createWindow(() => {LanguagePreferencesWindow.reveal()})
  }
})



// PDF Export
menuBus.on('exportPDF', () => {
  if (!mainWindow) return

  printProject.show({ parent: mainWindow })
  analytics.event('Board', 'show print window')
})
ipcMain.handle('exportPDF:getData', async () => {
  if (!mainWindow) return

  return await new Promise(resolve => {
    ipcMain.once('exportPDF:getProjectData-response', (event, projectData) => {
      resolve({
        currentFilePath: currentFile,
        projectData
      })
    })
    mainWindow.webContents.send('exportPDF:getProjectData-request')
  })
})

// Worksheet Export
menuBus.on('printWorksheet', () => {
  if (!mainWindow) return

  printWorksheet.show({ parent: mainWindow })

  analytics.event('Board', 'show print worksheet window')
})
ipcMain.handle('printWorksheet:getData', async () => {
  if (!mainWindow) return

  return await new Promise(resolve => {
    ipcMain.once('printWorksheet:getProjectData-response', (event, projectData) => {
      resolve({
        currentFilePath: currentFile,
        projectData
      })
    })
    mainWindow.webContents.send('printWorksheet:getProjectData-request')
  })
})

// Worksheet Import
menuBus.on('importWorksheets', async (event, arg) => {
  try {
    let { filePaths } = await dialog.showOpenDialog({
      title: 'Import Worksheet',
      filters:[
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg'] },
      ],
      properties: [
        'openFile',
      ]
    })

    if (filePaths.length) {
      mainWindow.webContents.send('importWorksheets', filePaths)
      mainWindow.webContents.send('importNotification', arg)
    }

  } catch (err) {
    log.error(err)
  }
})

ipcMain.on('exportPrintableWorksheetPdf', (event, sourcePath) =>
  mainWindow.webContents.send('exportPrintableWorksheetPdf', sourcePath)
)

menuBus.on('toggleAudition', (event) => {
  mainWindow.webContents.send('toggleAudition')
})

menuBus.on('revealShotGenerator',
  event => mainWindow.webContents.send('revealShotGenerator'))

menuBus.on('zoomReset',
  event => mainWindow.webContents.send('zoomReset'))
menuBus.on('stageZoom',
  (event, value) => mainWindow.webContents.send('stageZoom', value))
menuBus.on('scale-ui-by',
  (event, value) => mainWindow.webContents.send('scale-ui-by', value))
menuBus.on('scale-ui-reset',
  (event, value) => mainWindow.webContents.send('scale-ui-reset', value))

ipcMain.on('saveShot',
  (event, data) => mainWindow.webContents.send('saveShot', data))
ipcMain.on('insertShot',
  (event, data) => mainWindow.webContents.send('insertShot', data))
// precomputed camera move re-rendered in the Shot Generator (sheet was outdated)
ipcMain.on('saveCameraMove',
  (event, data) => mainWindow.webContents.send('saveCameraMove', data))
// main window retimed the keys of a board (or only changed its end) -> Shot Generator follows, renders a new sheet
ipcMain.on('shot-generator:camera-move-changed', (event, data) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) win.webContents.send('shot-generator:camera-move-changed', data)
})
// export at a higher size than the stored camera move sheets: the Shot Generator renders the moves
// (opened first if needed), the result goes back to the main window
ipcMain.on('export:render-moves', (event, data) => {
  let win = shotGeneratorWindow.getWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('shot-generator:render-moves', data)
  } else {
    shotGeneratorWindow.show(win => {
      win.webContents.send('shot-generator:reload')
      win.webContents.send('shot-generator:render-moves', data)
    })
  }
})
ipcMain.on('shot-generator:render-moves:done',
  (event, data) => mainWindow.webContents.send('export:render-moves:done', data))
ipcMain.on('storyboarder:get-boards',
  event => mainWindow.webContents.send('storyboarder:get-boards'))
ipcMain.on('shot-generator:get-boards', (event, data) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.send('shot-generator:get-boards', data)
  }
})
ipcMain.on('storyboarder:get-board',
  (event, uid) => mainWindow.webContents.send('storyboarder:get-board', uid))
ipcMain.on('shot-generator:get-board', (event, board) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.send('shot-generator:get-board', board)
  }
})
ipcMain.on('storyboarder:get-storyboarder-file-data',
  (event, uid) => mainWindow.webContents.send('storyboarder:get-storyboarder-file-data'))
ipcMain.on('shot-generator:get-storyboarder-file-data', (event, data) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.send('shot-generator:get-storyboarder-file-data', data)
  }
})
ipcMain.on('storyboarder:get-state',
  (event, uid) => mainWindow.webContents.send('storyboarder:get-state'))
ipcMain.on('shot-generator:get-state', (event, data) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.send('shot-generator:get-state', data)
  }
})
ipcMain.on('shot-generator:open', () => {
  // TODO analytics?
  // analytics.screenView('shot-generator')
  shotGeneratorWindow.show(win => {
    win.webContents.send('shot-generator:reload')
  })
})
// keyframe timeline: shot length dragged in the Shot Generator -> board duration in the main window
ipcMain.on('shot-generator:set-duration',
  (event, data) => mainWindow.webContents.send('storyboarder:set-duration', data))
// board duration changed in the main window -> shot length in the Shot Generator
ipcMain.on('shot-generator:board-duration', (event, data) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) win.webContents.send('shot-generator:board-duration', data)
})
ipcMain.on('shot-generator:update', (event, { board }) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.webContents.send('update', { board })
  }
})
// main window went to another board -> an open (visible) Shot Generator follows
ipcMain.on('shot-generator:follow-board', (event, uid) => {
  let win = shotGeneratorWindow.getWindow()
  if (win && !win.isDestroyed() && win.isVisible()) {
    win.webContents.send('shot-generator:follow-board', uid)
  }
})
ipcMain.on('shot-generator:loadBoardByUid', (event, uid) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.webContents.send('loadBoardByUid', uid)
  }
})
ipcMain.on('shot-generator:requestSaveShot', (event, uid) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.webContents.send('requestSaveShot', uid)
  }
})
ipcMain.on('shot-generator:requestInsertShot', (event, uid) => {
  let win = shotGeneratorWindow.getWindow()
  if (win) {
    win.webContents.send('requestInsertShot', uid)
  }
})

// Apply settings from the preferences window in the Shot Generator too (e.g. shot hints)
ipcMain.on('prefs:change', (event, changed) => {
  let win = shotGeneratorWindow.getWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('shot-generator:prefs-change', changed)
  }
})




// About window
const aboutWindow = require('./windows/about/main')
ipcMain.on('about:open', () => aboutWindow.show())
menuBus.on('about:open', () => aboutWindow.show())

// Updates (Help > Check for Updates…)
menuBus.on('updater:check', () => updater.check({ manual: true }))


