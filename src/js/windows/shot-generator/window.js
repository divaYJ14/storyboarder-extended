const { ipcRenderer, shell } = electron = require('electron')
const remote = require('@electron/remote')

// const https = require('https')
// https.globalAgent.options.rejectUnauthorized = false;
// const nodeFetch = require('node-fetch').default
// const WS = require('ws')

const path = require('path')
const shotExplorer = require('../shot-explorer/setup')
const { Suspense } = React = require('react')
const { Provider, connect } = require('react-redux')
const ReactDOM = require('react-dom')
const { ActionCreators } = require('redux-undo')
//console.clear() // clear the annoying dev tools warning
const log = require('../../shared/storyboarder-electron-log')
// Log unhandled errors (message, place, stack) and report them to the main process for the error pop-up
require('../../shared/catch-renderer-errors').catchRendererErrors('Shot Generator')
// message boxes from the main process in the app look (main/app-dialog.js)
require('../../window/dialog').listenForMainDialogs()

const observable = require("../../utils/observable").default
const {loadAsset, preloadAsset, cleanUpCache} = require("../../shot-generator/hooks/use-assets-manager")
const ModelLoader = require("./../../services/model-loader")
const {getFilePathForImages} = require("./../../shot-generator/helpers/get-filepath-for-images")

// Configure Super antiCORS fetch and WebSocket
/*
const agent = new https.Agent({
  rejectUnauthorized: false
})
window.fetch = (url, options = {}) => {
  return nodeFetch(url, {...options, agent})
}

window.WebSocket = class extends WS {
  constructor(link) {
    super(link, {rejectUnauthorized: false})
  }
}
*/

//
// configureStore:
const { createStore, applyMiddleware, compose } = require('redux')
const thunkMiddleware = require('redux-thunk').default
const undoable = require('redux-undo').default
const { reducer } = require('../../shared/reducers/shot-generator')
const loadBoardFromData = require('../../shared/actions/load-board-from-data')
let sendedAction = null

const { I18nextProvider } = require('react-i18next')
const i18n = require('../../services/i18next.config')
require('../../services/dom-translator').install(i18n)
const {SGMiddleware} = require('./../../services/server/sockets')

require("../../shared/helpers/monkeyPatchGrayscale")

const shotExplorerMiddleware = store => next => action => {
  if(!action) return
  if(sendedAction !== action) {
    let win = shotExplorer.getWindow()
    if (win && !win.isDestroyed() && !action.type.includes("UNDO")) {
      let json
      if(action.payload && action.payload.skeleton) {
        json = JSON.stringify(action)
      } else {
        json = action
      }
      win.webContents.send('shot-explorer:updateStore', json)
    }
  }
  return next(action)
  
}

// After "Save to Board" (MARK_SAVED) the board's recovery file is no longer needed
const recoveryMiddleware = store => next => action => {
  const result = next(action)
  if (action && action.type === 'MARK_SAVED') recovery.remove(store.getState().board.uid)
  return result
}

const middlewares = [ thunkMiddleware, shotExplorerMiddleware, SGMiddleware, recoveryMiddleware]

const actionSanitizer = action => (
  action.type === 'ATTACHMENTS_SUCCESS' && action.payload ?
  { ...action, payload: { ...action.payload, value: '<<DATA>>' } } : action
)
const stateSanitizer = state => state.attachments ? { ...state, attachments: '<<ATTACHMENTS>>' } : state
const reduxDevtoolsExtensionOptions = {
  actionSanitizer,
  stateSanitizer,
  trace: true,
}
const composeEnhancers = (
    window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ &&
    window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__(reduxDevtoolsExtensionOptions)
  ) || compose
const configureStore = function configureStore (preloadedState) {
  const store = createStore(
    reducer,
    preloadedState,
    composeEnhancers(
      applyMiddleware(...middlewares),
    ),
  
    )
    return store
}


const Editor = require('../../shot-generator/components/Editor').default
const recovery = require('../../shot-generator/utils/recovery')

const presetsStorage = require('../../shared/store/presetsStorage')
const { initialState, setBoard } = require('../../shared/reducers/shot-generator')

const {initServer} = require('../../services/server')
const service = require('./service')

let showShotExplorerOnRead = false


window.addEventListener('load', () => {
  ipcRenderer.send('shot-generator:window:loaded')
})

// TODO better error handling for user
// window.onerror = (message, source, lineno, colno, error) => {
//   alert(`An error occurred\n\n${message}\n\nin ${source}:${lineno}`)
// }

const poses = require('../../shared/reducers/shot-generator-presets/poses.json')

const store = configureStore({
  ...initialState,
  presets: {
    ...initialState.presets,
    scenes: {
      ...initialState.presets.scenes,
      ...presetsStorage.loadScenePresets().scenes
    },
    characters: {
      ...initialState.presets.characters,
      ...presetsStorage.loadCharacterPresets().characters
    },
    poses: {
      ...initialState.presets.poses,
      ...poses,
      ...presetsStorage.loadPosePresets().poses
    },
    handPoses: {
      ...initialState.presets.handPoses,
      ...presetsStorage.loadHandPosePresets().handPoses
    },
    emotions: {
      ...initialState.presets.emotions,
      ...presetsStorage.loadEmotionsPresets().emotions
    }
  },
})

// Development only: expose the store for automated checks
if (process.env.NODE_ENV === 'development') {
  window.__sgStore = store
  window.__sgIsDirty = () => require('../../shared/reducers/shot-generator').getIsSceneDirty(store.getState())
}

const preloadData = async () => {
  const { storyboarderFilePath } = await service.getStoryboarderFileData()

/*   await loadAsset(ModelLoader.getFilepathForModel({
    model: 'adult-male-lod',
    type: 'character'
  }, { storyboarderFilePath })) */

  await loadAsset(ModelLoader.getFilepathForModel({
    model: 'adult-male',
    type: 'character'
  }, { storyboarderFilePath }))
  await loadAsset( path.join(window.__dirname, 'data', 'shot-generator', 'dummies', 'bone.glb'))
  await loadAsset( path.join(window.__dirname, 'data', 'shot-generator', 'xr', 'light.glb'))
  await loadAsset( path.join(window.__dirname, 'data', 'shot-generator', 'xr', 'hmd.glb'))
}

const loadBoard = async (board) => {
  // back up unsaved changes of the previous scene before it gets replaced
  recovery.flush(store.getState())
  loadBoardFromData(board, store.dispatch)
  window.dispatchEvent(new Event('sg:board-loaded'))
  
  if (!board.sg) {
    return false
  }
  if (!loadBoardFromData.hasSceneData(board.sg)) {
    // report instead of throwing, so opening the Shot Generator or an export doesn't stop here
    const summary = `Error: The Shot Generator part of board ${board.shot || board.uid} is damaged. An empty scene was loaded instead.`
    log.error(summary)
    ipcRenderer.send('storyboarder:report-error', { where: 'Shot Generator', summary })
    return false
  }

  const { storyboarderFilePath } = await service.getStoryboarderFileData()
  const {sceneObjects, world} = board.sg.data

  await Object.values(sceneObjects)
  // has a value for model
  .filter(o => o.model != null)
  // is not a box
  .filter(o => !(o.type === 'object' && o.model === 'box'))
  // what's the filepath?
  .map((object) => ModelLoader.getFilepathForModel(object, { storyboarderFilePath }))
  // request the file
  .map(preloadAsset)

  if (world && world.environment && world.environment.file) {
    await preloadAsset(
      ModelLoader.getFilepathForModel({
        model: world.environment.file,
        type: 'environment'
      }, { storyboarderFilePath })
    )
  }

  const paths = Object.values(sceneObjects)
  .filter(o => o.volumeImageAttachmentIds && o.volumeImageAttachmentIds.length > 0)
  .map((object) => getFilePathForImages(object, storyboarderFilePath))

  for(let i = 0; i < paths.length; i++) {
    if(!Array.isArray(paths[i])) {
      await preloadAsset(paths[i])
    } else {
      for(let j = 0; j < paths[i].length; j++) {
        await preloadAsset(paths[i][j])
      }
    }
  }
}

// load via Storyboarder request
ipcRenderer.on('shot-generator:reload', async (event) => {
  const { storyboarderFilePath, boardData } = await service.getStoryboarderFileData()
  const { board } = await service.getStoryboarderState()
  let aspectRatio = parseFloat(boardData.aspectRatio)

  store.dispatch({
    type: 'SET_META_STORYBOARDER_FILE_PATH',
    payload: storyboarderFilePath
  })
  store.dispatch({
    type: 'SET_ASPECT_RATIO',
    payload: aspectRatio
  })

  shotExplorer.createWindow(() => {
    shotExplorer.getWindow().webContents.send('shot-generator:open:shot-explorer')
    if(showShotExplorerOnRead){
      shotExplorer.reveal()
      shotExplorer.getWindow().webContents.send('shot-explorer:show')
    }
  }, aspectRatio)

  await loadBoard(board)

  initServer({ store, service })

  await preloadData()
})
// board duration changed in the main window -> shot length of the keyframe timeline
ipcRenderer.on('shot-generator:board-duration', (event, { uid, duration }) => {
  store.dispatch({ type: 'SET_BOARD_DURATION', payload: { uid, duration } })
})
ipcRenderer.on('update', (event, { board }) => {111
  store.dispatch(setBoard(board))
})

// load via server request (e.g.: triggered by VR)
ipcRenderer.on('loadBoardByUid', async (event, uid) => {
  cleanUpCache()
  await preloadData()

  let board = await service.getBoard(uid)
  await loadBoard(board)
})

// Export with a higher size or frame rate than the stored camera move sheets (export settings, 22.11.2026):
// load each board, render its move frame by frame into JPEG files, then load the original board again.
// The stored sheets and scenes stay untouched. Refuses with unsaved changes (loading would replace them).
const { getMoveRenderer } = require('../../shot-generator/utils/moveExport')
const { getIsSceneDirty } = require('../../shared/reducers/shot-generator')
const waitMs = ms => new Promise(resolve => setTimeout(resolve, ms))
const isSceneLoading = state =>
  Object.values(state.attachments || {}).some(a => a.status === 'Loading' || a.status === 'NotAsked')
const waitForScene = async (uid, timeoutMs = 60000) => {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const state = store.getState()
    if (getMoveRenderer() && state.board && state.board.uid && (!uid || state.board.uid === uid) && !isSceneLoading(state)) {
      // models are loaded; give the scene a moment to build them
      await waitMs(1000)
      return true
    }
    await waitMs(250)
  }
  return false
}
let renderingMoves = false
ipcRenderer.on('shot-generator:render-moves', async (event, { requestId, uids, width, height, fps, dir }) => {
  const reply = data => ipcRenderer.send('shot-generator:render-moves:done', { requestId, ...data })
  if (renderingMoves) return reply({ error: 'busy' })
  renderingMoves = true
  const results = {}
  let originalUid = null
  try {
    if (!await waitForScene(null)) return reply({ error: 'Shot Generator did not finish loading' })
    let state = store.getState()
    if (getIsSceneDirty(state)) return reply({ error: 'unsaved' })
    originalUid = state.board.uid
    for (const uid of uids) {
      if (store.getState().board.uid !== uid) {
        const board = await service.getBoard(uid)
        if (!board) continue
        await loadBoard(board)
        if (!await waitForScene(uid)) continue
      }
      try {
        const r = getMoveRenderer()({ width, height, fps, dir, prefix: uid })
        if (r) results[uid] = r
      } catch (err) {
        log.error('Could not render the camera move for the export', err)
      }
    }
    reply({ results })
  } catch (err) {
    log.error(err)
    reply({ error: err.message, results })
  } finally {
    try {
      if (originalUid && store.getState().board && store.getState().board.uid !== originalUid) {
        const board = await service.getBoard(originalUid)
        if (board) await loadBoard(board)
      }
    } catch (err) {
      log.error(err)
    }
    renderingMoves = false
  }
})

// Ctrl+Z / Ctrl+Shift+Z arrive as menu accelerators, also while a text field has the focus:
// there they are the field's own text undo, everywhere else (viewport, timeline, panels) scene undo
const isTextField = el => !!el && (el.isContentEditable ||
  el.tagName === 'TEXTAREA' ||
  (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(el.type || '')))
const sceneUndo = () => {
  // a group left open (drag interrupted) would make this step swallow the next ones
  store.dispatch({ type: 'UNDO_GROUP_END' })
  store.dispatch( ActionCreators.undo() )
}
const sceneRedo = () => {
  store.dispatch({ type: 'UNDO_GROUP_END' })
  store.dispatch( ActionCreators.redo() )
}
ipcRenderer.on('shot-generator:edit:undo', () => {
  if (isTextField(document.activeElement)) return document.execCommand('undo')
  sceneUndo()
})

ipcRenderer.on('shot-generator:edit:redo', () => {
  if (isTextField(document.activeElement)) return document.execCommand('redo')
  sceneRedo()
})

// Shot length undo/redo (shot end in the keyframe timeline): bring state.board and the main window along
let lastShotDuration = null
store.subscribe(() => {
  const state = store.getState()
  const sd = state.undoable.present.shotDuration
  if (sd === lastShotDuration) return
  lastShotDuration = sd
  if (!sd || !state.board || state.board.uid !== sd.uid) return
  if (Math.abs((state.board.duration || 0) - sd.ms) < 0.5) return
  store.dispatch({ type: 'SET_BOARD_DURATION', payload: { uid: sd.uid, duration: sd.ms } })
  ipcRenderer.send('shot-generator:set-duration', { uid: sd.uid, duration: sd.ms })
})

// Ctrl+Y = redo as well (Windows habit); in text fields the browser handles it
window.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
  if (event.code !== 'KeyY') return
  if (isTextField(document.activeElement)) return
  event.preventDefault()
  event.stopPropagation()
  sceneRedo()
}, true)

// Safety net for undo groups: a gesture that never sends its end (pointer released outside, Alt+Tab,
// lost pointer lock) left the group open, and every later edit merged into that one undo step.
// After each pointerup (all handlers have run) and on blur an open group is closed.
const undoGroups = require('../../shared/reducers/shot-generator/batchGroupBy')
const closeOpenUndoGroup = () => { if (undoGroups._group) store.dispatch({ type: 'UNDO_GROUP_END' }) }
window.addEventListener('pointerup', () => setTimeout(closeOpenUndoGroup, 0))
window.addEventListener('blur', closeOpenUndoGroup)
window.__undoGroupOpen = () => undoGroups._group

// Alt combined with another key, click or wheel (e.g. Alt+Arrow in the timeline) never reaches
// Electron, so it treats the Alt release as "Alt alone" and focuses the hidden menu bar;
// the next Space then opens the File menu. Swallow the Alt release in that case.
let altCombo = false
window.addEventListener('keydown', e => {
  if (e.key === 'Alt') { if (!e.repeat) altCombo = false }
  else if (e.altKey) altCombo = true
}, true)
window.addEventListener('pointerdown', e => { if (e.altKey) altCombo = true }, true)
window.addEventListener('wheel', e => { if (e.altKey) altCombo = true }, true)
window.addEventListener('keyup', e => {
  if (e.key === 'Alt' && altCombo && window.__altMenuFix !== false) { e.preventDefault(); altCombo = false }
}, true)

// X/Y/Z axis lock, arrow/PageUp/PageDown nudge, End = drop to floor for the selection
require('../../shot-generator/utils/axisKeys').installAxisKeys(store)

ipcRenderer.on('shot-generator:show:shot-explorer', () => {
  // Ctrl+J / menu: the Shot Explorer is now a panel in the Shot Generator
  window.dispatchEvent(new Event('sg:toggle-shot-explorer'))
})

// old explorer window (no longer used, kept in case of a rollback)
ipcRenderer.on('shot-generator:show:shot-explorer-window', () => {
  // window missing (e.g. crashed): create it again and show it after loading
  if (!shotExplorer.getWindow()) {
    showShotExplorerOnRead = true
    shotExplorer.createWindow(() => {
      shotExplorer.getWindow().webContents.send('shot-generator:open:shot-explorer')
      shotExplorer.reveal()
      shotExplorer.getWindow().webContents.send('shot-explorer:show')
    }, store.getState().aspectRatio)
    return
  }
  if(!shotExplorer.isLoaded()) {
    showShotExplorerOnRead = true
    return
  }
  shotExplorer.reveal()
  shotExplorer.getWindow().webContents.send('shot-explorer:show')
})

remote.getCurrentWindow().on("close", () => {
  let shotExplorerWindow = shotExplorer.getWindow()
  if(shotExplorerWindow)
    shotExplorerWindow.destroy()
})

ipcRenderer.on('shot-generator:get-storyboarder-file-data', (event, data) => {
  let win = shotExplorer.getWindow()
  if (win) {
    win.send('shot-generator:get-storyboarder-file-data', data)
  }
})


ipcRenderer.on('shot-generator:get-board', (event, board) => {
  let win = shotExplorer.getWindow()
  if (win) {
    win.send('shot-generator:get-board', board)
  }
})

ipcRenderer.on('shot-generator:get-state', (event, data) => {
  let win = shotExplorer.getWindow()
  if (win) {
    win.send('shot-generator:get-state', data)
  }
})

ipcRenderer.on('shot-generator:updateStore', (event, action) => {
  sendedAction = action
  store.dispatch(action)
})

ipcRenderer.on('shot-explorer:show', (event) => {
  let win = shotExplorer.getWindow()
  if (win) {
    win.send('shot-explorer:show')
  }
})

//#region Localization 
i18n.on('loaded', (loaded) => {
  let lng = ipcRenderer.sendSync("getCurrentLanguage")
  i18n.changeLanguage(lng, () => {
    i18n.on("languageChanged", changeLanguage)
  })
  i18n.off('loaded')
})

const updateLanguageInStore = (lng) => {
  store.dispatch({
    type: "SET_CURRENT_LANGUAGE",
    payload: lng
  })
}
const changeLanguage = (lng) => {
  updateLanguageInStore(lng)
  ipcRenderer.send("languageChanged", lng)
}


ipcRenderer.on("languageChanged", (event, lng) => {
  i18n.off("languageChanged", changeLanguage)
  i18n.changeLanguage(lng, () => {
    i18n.on("languageChanged", changeLanguage)
  })
  shotExplorer.getWindow().webContents.send('shot-explorer:change-language', lng)
})

ipcRenderer.on("languageModified", (event, lng) => {
  i18n.reloadResources(lng).then(() => i18n.changeLanguage(lng))
  shotExplorer.getWindow().webContents.send('shot-explorer:language-modified', lng)
})
//#endregion


window.$r = { store }

// disabled for now so we can reload the window easily during development
// ipcRenderer.once('ready', () => {})

log.info('ready!')

ReactDOM.render(
    <Provider store={ store }>
      <I18nextProvider i18n={ i18n }>
        <Suspense fallback="loading">
          <Editor store={store}/>
        </Suspense>
      </I18nextProvider>
    </Provider>,
  document.getElementById('main')
)
