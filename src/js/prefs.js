const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const os = require("os")
const R = require('ramda')
const log = require('./shared/storyboarder-electron-log')

const pkg = require('../../package.json')
const util = require('./utils/index') // for Object.equals

let prefFile

const defaultPrefs = {
  version: pkg.version,
  // Storyboarder Extended: tutorials (js/tutorial). tutorials = { off, done, seen, pending }
  tutorialsEnabled: true,
  tutorials: {},
  enableDrawingSoundEffects: false,
  enableDrawingMelodySoundEffects: false,
  enableUISoundEffects: false,
  enableHighQualityAudio: false,
  enableTooltips: true,
  enableAspirationalMessages: true,
  defaultBoardTiming: 2000,
  pomodoroTimerMinutes: 25,
  importTargetLayer: "reference", // DEPRECATED was used for image import but never had UI
  enableCanvasPaintingOpacity: true, // DEPRECATED used by old SketchPane
  enableBrushCursor: true,
  enableStabilizer: true, // DEPRECATED used by old SketchPane
  enableAnalytics: true,
  enableAutoSave: true,
  enableForcePsdReloadOnFocus: true,
  absolutePathToImageEditor: undefined,
  enableDiagnostics: false, // added in 1.6.x, FPS meter
  
  lastUsedFps: 24,

  // Camera arrows on the board: 'medium' | 'large'
  cameraArrowSize: 'large',
  cameraArrowOverhang: 'third', // push/pull arrows: 'inside' | 'third' | 'half' of the arrow length outside the image

  // Board duration changed with a keyframed camera move: 'ask' | 'stretch' | 'end'
  cameraMoveRetime: 'ask',

  // Precomputed camera move (animatic preview), named by the 16:9 size: '800x450' | '1280x720' | '1920x1080'
  cameraMovePreviewQuality: '800x450',

  // Shot Generator: tooltips on the shot chips - 'text' | 'picture' | 'preview'
  shotGeneratorShotHints: 'picture',

  // Shot Generator: axis compass in the free view (bottom right)
  shotGeneratorCompass: false,

  // notifications
  allowNotificationsForLineMileage: true,
  enableNotifications: true,

  import: {
    offset: [0, 0],
    skipBlankBoards: true
  },

  enableBoardAudition: true,
  enableHighQualityDrawingEngine: true,

  straightLineDelayInMsecs: 650,

  // licensed
  enableWatermark: true,
  userWatermark: undefined

  // Print and PDF Export (optional)
  // printProjectState: { … }

  // Print Worksheet (optional)
  // NOTE this was the original key, before the feature was split into two windows (Print/PDF and Worksheet)
  // TODO could rename (and write prefs migration) to be less confusing, e.g. printWorksheetState
  // printingWindowState: { … }
}

// For slow computers, override the defaults here.
let cpus = os.cpus()
let cpu = cpus[0]
if(cpus.length <= 2 || cpu.speed <= 2000) {
  defaultPrefs.enableDrawingSoundEffects = false
  defaultPrefs.enableDrawingMelodySoundEffects = false
  defaultPrefs.enableUISoundEffects = false
  defaultPrefs.enableCanvasPaintingOpacity = false // DEPRECATED used by old SketchPane
  defaultPrefs.enableStabilizer = false // DEPRECATED used by old SketchPane
}

let prefs

const verify = data => {
  if (data.userWatermark) {
    if (fs.existsSync(path.join(app.getPath('userData'), 'watermark.png'))) {
      log.info('found watermark file')
    } else {
      log.info('could not find custom watermark file. reverting to default.')
      data.userWatermark = undefined
    }
  }
  return data
}

const load = () => {
  try {
    // load existing prefs
    // log.info("READING FROM DISK")
    prefs = verify(JSON.parse(fs.readFileSync(prefFile)))
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      // fresh profile: no pref.json yet, that is not an error
      log.info('No prefs yet (fresh profile). Loading defaults.')
    } else {
      log.error('Could not read prefs. Loading defaults.')
      log.error(e)
    }
    prefs = defaultPrefs
    try {
      savePrefs(prefs)
    } catch (e) {
      //log.info(e)
    }
  }
}

const savePrefs = (newPref) => {
  // log.info('SAVEPREFS')
  if (!newPref) return
  if (Object.equals(newPref,prefs)) {
    // log.info("IM THE SAME!!!!")
  } else {
    prefs = newPref
    // log.info("SAVING TO DISK")
    fs.writeFileSync(prefFile, JSON.stringify(newPref, null, 2))
  }
}

const set = (keyPath, value, sync) => {
  // log.info('SETTING')
  const keys = keyPath.split(/\./)
  let obj = prefs
  while (keys.length > 1) {
    const key = keys.shift()
    if (!Object.prototype.hasOwnProperty.call(obj, key)) {
      obj[key] = {}
    }
    obj = obj[key]
  }
  let keyProp = keys.shift()
  let prevValue = obj[keyProp]
  if (Object.equals(prevValue,value)) {
    //log.info("IM THE SAME!!!!")
  } else {
    obj[keyProp] = value
    //log.info("SAVING TO DISK")
    //log.info(prefs)
    if (sync) {
      fs.writeFileSync(prefFile, JSON.stringify(prefs, null, 2))
    } else {
      fs.writeFile(prefFile, JSON.stringify(prefs, null, 2), (err) => {
        // log.info("SAVED ASYNC")
      })
    }
  }
}

const getPrefs = (from) => {
  // log.info("GETTING PREFS!!!", from)
  return util.stringifyClone(prefs) // TODO why do we have to clone this?
}

const migrate = (_currentPrefs, _defaultPrefs) => {
  log.info(`Migrating preferences from ${_currentPrefs.version} to v${_defaultPrefs.version}`)

  // Set properties only if they don't exist
  // via https://github.com/ramda/ramda/wiki/Cookbook#set-properties-only-if-they-dont-exist
  let mergedPrefs = Object.assign(
    R.merge(_defaultPrefs, _currentPrefs),
    { version: _defaultPrefs.version }
  )

  return mergedPrefs
}

const compareVersions = (v1, v2) => {
  for (let i = 0; i < v1.length; i++) {
    if (v1[i] < v2[i]) {
      return -1
    } else if (v1[i] > v2[i]) {
      return +1
    }
  }

  return 0
}

// `major.minor.patch` → [major, minor, patch]; null when missing or not a version string
// (Storyboarder Extended: a pref.json without "version" crashed the main process here)
const parseVersion = v => {
  if (typeof v !== 'string' || !v.trim()) return null
  const parts = v.trim().split('.').map(n => parseInt(n, 10))
  if (parts.some(n => !Number.isFinite(n))) return null
  while (parts.length < 3) parts.push(0)
  return parts
}

// naive check, format is simply `major.minor.patch`.
// A missing or unreadable `from` counts as an old/unknown version → migrate (fills in the defaults).
const versionCanBeMigrated = (from, to) => {
  // Storyboarder Extended: pre-releases (3.0.0-alpha.1 → alpha.2 → 3.0.0) need semver order;
  // the split below reads "3.0.0-alpha.2" as [3,0,0,2] and 3.0.0 as not newer than that
  try {
    const semver = require('semver')
    if (semver.valid(to) && semver.valid(from)) return semver.lt(from, to)
  } catch (err) {}
  let v2 = parseVersion(to)
  if (!v2) return false
  let v1 = parseVersion(from)
  if (!v1) return true
  return compareVersions(v1, v2) === -1
}

const init = _prefFile => {
  prefFile = _prefFile
  log.info('Loading preferences from', prefFile)

  load()
  if (versionCanBeMigrated(prefs.version, defaultPrefs.version)) {
    let newPrefs = migrate(prefs, defaultPrefs)
    savePrefs(newPrefs)
  }
}

const revokeLicense = () => {
  set('enableWatermark', defaultPrefs.enableWatermark, true)
  set('userWatermark', defaultPrefs.userWatermark, true)
}

module.exports = {
  savePrefs,
  getPrefs,
  set,

  init,
  versionCanBeMigrated,

  revokeLicense
}
