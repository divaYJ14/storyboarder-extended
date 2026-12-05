// Preferences window (design system v1): categories on the left, search at the top, every setting with a one-sentence explanation.
// Changes apply immediately: prefs.set(..., sync) + 'prefs:change' (primitive top-level values) to main.js,
// which passes them on to the main window and the Shot Generator.
require('electron-redux/preload')
// unhandled errors: log with stack + error dialog (like the main window)
require('./js/shared/catch-renderer-errors').catchRendererErrors('Preferences')
// message boxes from the main process in the app look (main/app-dialog.js)
require('./js/window/dialog').listenForMainDialogs()
const dialogs = require('./js/window/dialog')
const { ipcRenderer, shell } = require('electron')
const remote = require('@electron/remote')
const path = require('path')
const fs = require('fs-extra')

const util = require('./js/utils')
const prefsModule = require('@electron/remote').require('./prefs')

const configureStore = require('./js/shared/store/configureStore')
const store = configureStore()

//#region Language (language of menus/notifications, as before via i18n + language.config)
const { settings: languageSettings } = require('./js/services/language.config')
const i18n = require('./js/services/i18next.config')
require('./js/services/dom-translator').install(i18n)
require('./js/window/tooltips').init()
const onI18nChanged = lng => ipcRenderer.send('languageChanged', lng)
i18n.on('loaded', () => {
  languageSettings._loadFile()
  i18n.changeLanguage(languageSettings.getSettingByKey('selectedLanguage'), () => {
    i18n.on('languageChanged', onI18nChanged)
  })
  i18n.off('loaded')
})
const refreshLanguages = () => { languageSettings._loadFile(); renderBody() }
ipcRenderer.on('languageChanged', (event, lng) => {
  i18n.off('languageChanged', onI18nChanged)
  i18n.changeLanguage(lng, () => { i18n.on('languageChanged', onI18nChanged); renderBody() })
})
ipcRenderer.on('languageModified', (event, lng) => { languageSettings._loadFile(); i18n.reloadResources(lng).then(renderBody) })
ipcRenderer.on('languageAdded', (event, lng) => { refreshLanguages(); i18n.loadLanguages(lng).then(() => i18n.changeLanguage(lng)) })
ipcRenderer.on('languageRemoved', (event, lng) => { refreshLanguages(); i18n.changeLanguage(lng) })
//#endregion

const CATEGORIES = ['General', 'Drawing', 'Timeline', 'Camera arrows', 'Shot Generator', 'Export', 'Tutorials', 'Windows & monitors', 'Shortcuts']

const TUTORIAL_CHAPTERS = require('./js/tutorial/chapters')
ipcRenderer.on('tutorials:changed', () => renderBody())
const setTutorialPref = (keyPath, value) => {
  prefsModule.set(keyPath, value, true)
  ipcRenderer.send('tutorials:changed')
  renderBody()
}

const isLicensed = () => !!store.getState().license.iss
const getPrefs = () => {
  const p = prefsModule.getPrefs('prefs window')
  // new defaults only reach pref.json files on a version migration: treat "missing" as default
  if (p.tutorialsEnabled === undefined) p.tutorialsEnabled = true
  return p
}

// Change: save (to disk immediately) and notify all windows
const setPref = (key, value) => {
  prefsModule.set(key, value, true)
  ipcRenderer.send('prefs:change', { [key]: value })
  renderBody()
}

const SHOT_HINT_OPTIONS = [
  { value: 'text', label: 'Text only' },
  { value: 'picture', label: 'Text + picture' },
  { value: 'panel', label: 'Preview in panel' }
]

const RETIME_OPTIONS = [
  { value: 'ask', label: 'Ask' },
  { value: 'stretch', label: 'Stretch move' },
  { value: 'end', label: 'Change end only' }
]
const PREVIEW_QUALITY_OPTIONS = [
  { value: '800x450', label: '800 × 450' },
  { value: '1280x720', label: '1280 × 720' },
  { value: '1920x1080', label: '1920 × 1080' }
]
const ARROW_OVERHANG_OPTIONS = [
  { value: 'inside', label: 'In image' },
  { value: 'third', label: '1/3 out' },
  { value: 'half', label: '1/2 out' }
]
const ARROW_SIZE_OPTIONS = [
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' }
]

const imageEditorName = p => p ? util.truncateMiddle(path.basename(p)) : '(default)'

// type: toggle | seg | seconds | range | button | file | language | custom
const SETTINGS = [
  // General
  { cat: 'General', type: 'language', name: 'Language', hint: 'Language of menus and messages. Add your own in the language editor.', words: 'translation locale' },
  { cat: 'General', type: 'toggle', key: 'enableTooltips', name: 'Show tooltips', hint: 'Short explanations when you hover over tools and buttons.', restart: true },
  { cat: 'General', type: 'toggle', key: 'enableNotifications', name: 'Show messages', hint: 'Brief messages at the bottom right, for example after deleting or reordering boards.', words: 'notifications toasts' },
  { cat: 'General', type: 'toggle', key: 'allowNotificationsForLineMileage', name: 'Comments on line mileage', hint: 'An occasional message when you reach a drawing milestone.', needs: 'enableNotifications', words: 'notifications' },
  { cat: 'General', type: 'toggle', key: 'enableAutoSave', name: 'Save automatically', hint: 'When off, use File > Save. Changes to image data are always saved automatically.', words: 'autosave' },
  { cat: 'General', type: 'toggle', key: 'enableDiagnostics', name: 'Show diagnostics', hint: 'Displays the frame rate over time. Useful for troubleshooting.', words: 'fps performance' },
  { cat: 'General', type: 'toggle', key: 'enableUISoundEffects', name: 'Interface sounds', hint: 'Short sounds when you click and arrange. Can slow down older computers.', words: 'sound audio' },
  { cat: 'General', type: 'toggle', key: 'enableHighQualityAudio', name: 'High quality audio', hint: 'Full-quality sound playback. Turn off if audio stutters.', words: 'sound' },

  // Drawing
  { cat: 'Drawing', type: 'toggle', key: 'enableHighQualityDrawingEngine', name: 'High quality drawing engine', hint: 'Advanced brushes. Turn off for the faster Efficiency Mode if drawing feels slow.', words: 'performance brush', restart: true },
  { cat: 'Drawing', type: 'range', key: 'straightLineDelayInMsecs', name: 'Straight line delay', hint: 'Pause this long while drawing to snap to a straight line. Hold Shift for a straight line, Alt/Option to snap angles.', words: 'ruler' },
  { cat: 'Drawing', type: 'toggle', key: 'enableDrawingSoundEffects', name: 'Drawing sounds', hint: 'Plays a sound while you draw. Can slow down older computers.', words: 'sound audio' },
  { cat: 'Drawing', type: 'toggle', key: 'enableDrawingMelodySoundEffects', name: 'Drawing melodies', hint: 'Plays notes while you draw.', words: 'sound audio music' },
  { cat: 'Drawing', type: 'file', key: 'absolutePathToImageEditor', name: 'External PSD editor', hint: 'Application that opens PSD files. Default is your system’s PSD application. Cancel the file prompt to reset.', words: 'photoshop psd' },
  { cat: 'Drawing', type: 'toggle', key: 'enableForcePsdReloadOnFocus', name: 'Reload watched PSD on focus', hint: 'Enable when working from a network drive. Disable for better performance when switching apps.', words: 'photoshop psd' },

  // Timeline
  { cat: 'Timeline', type: 'seconds', key: 'defaultBoardTiming', name: 'Default board duration', hint: 'New boards start with this length.', words: 'timing seconds' },
  { cat: 'Timeline', type: 'seg', key: 'cameraMoveRetime', name: 'Camera move on duration change', hint: 'When a board with a keyframed camera move gets a new duration: ask, stretch the move to the new length, or keep the keys and only change the end.', options: RETIME_OPTIONS, fallback: 'ask', words: 'keyframes retime stretch timing' },

  // Camera arrows
  { cat: 'Camera arrows', type: 'seg', key: 'cameraArrowSize', name: 'Arrow size', hint: 'Size of the camera move arrows drawn on the board. Medium is about three quarters of Large.', options: ARROW_SIZE_OPTIONS, fallback: 'large', words: 'camera move push pull pan zoom' },
  { cat: 'Camera arrows', type: 'seg', key: 'cameraArrowOverhang', name: 'Arrow overhang', hint: 'How far push and pull arrows reach out of the image, as part of the arrow length. Each board can override it. Zoom arrows always stay inside.', options: ARROW_OVERHANG_OPTIONS, fallback: 'third', words: 'camera move push pull arrow outside edge margin style' },

  // Shot Generator
  { cat: 'Shot Generator', type: 'seg', key: 'shotGeneratorShotHints', name: 'Shot hints', hint: 'How hints on shot chips appear: text only, text with a picture, or a live preview in the panel.', options: SHOT_HINT_OPTIONS, fallback: 'picture', words: 'tooltips chips' },
  { cat: 'Shot Generator', type: 'toggle', key: 'shotGeneratorCompass', name: 'Show compass', hint: 'Small axis compass at the bottom right of the free view: X side, Y depth, Z height.', words: 'axes orientation gizmo' },
  { cat: 'Shot Generator', type: 'seg', key: 'cameraMovePreviewQuality', name: 'Camera move preview quality', hint: 'Size of the precomputed camera move that plays in the animatic, used from the next Save to Board. The values are for 16:9; other aspect ratios keep about the same pixel count (portrait 450 × 800, scope about 928 × 388). Frame rate stays 24 fps, 12 fps from 10 s. Long moves at the larger sizes are reduced to fit the memory limit. Exports render the move again at their own size.', options: PREVIEW_QUALITY_OPTIONS, fallback: '800x450', words: 'keyframes animatic resolution precompute render' },

  // Export
  { cat: 'Export', type: 'toggle', key: 'enableWatermark', name: 'Watermark on exports', hint: 'Adds the watermark to exported images and video.', when: () => isLicensed() },
  { cat: 'Export', type: 'watermark', key: 'userWatermark', name: 'Custom watermark image', hint: 'PNG, 500 × 232 px. Cancel the file prompt to use the default.', when: () => isLicensed() },

  // Tutorials (content: js/tutorial/chapters.js; progress in prefs.tutorials = { off, done, seen })
  { cat: 'Tutorials', type: 'toggle', key: 'tutorialsEnabled', name: 'Show tutorials', hint: 'Overview tours start by themselves the first time a window opens. Detail chapters start from Help › Tutorials….', words: 'help tour guide onboarding' },
  ...TUTORIAL_CHAPTERS.map(ch => ({
    cat: 'Tutorials',
    type: 'tutorial',
    chapter: ch,
    name: ch.name,
    needs: 'tutorialsEnabled',
    words: 'tutorial tour help',
    get hint () {
      const t = getPrefs().tutorials || {}
      const status = (t.done || {})[ch.id] ? 'Done' : (t.off || {})[ch.id] ? 'Off' : (t.seen || {})[ch.id] ? 'Started' : 'Not started'
      return ch.description + ' ' + (ch.stage === 'detail' ? 'Detail' : 'Overview tour') + ' · ' + (ch.window === 'shot-generator' ? 'Shot Generator' : 'Main window') + ' · ' + status + '.'
    }
  })),
  { cat: 'Tutorials', type: 'button', name: 'Reset tutorials', hint: 'Marks every chapter as not started, so the overview tours start again. The switches stay as they are.', label: 'Reset', run: () => {
    prefsModule.set('tutorials.done', {}, true)
    prefsModule.set('tutorials.seen', {}, true)
    ipcRenderer.send('tutorials:changed')
    renderBody()
  }, words: 'tutorial tour restart' },

  // Shortcuts
  { cat: 'Shortcuts', type: 'button', name: 'Key commands', hint: 'Shows every shortcut in one overview.', label: 'Show key commands', run: () => ipcRenderer.send('prefs:show-key-commands'), words: 'keyboard keys' },
  { cat: 'Shortcuts', type: 'button', name: 'Keymap file', hint: 'To change which keys run which command, edit the keymap JSON in a code editor.', label: 'Reveal keymap file', run: () => shell.showItemInFolder(path.join(remote.app.getPath('userData'), 'keymap.json')), words: 'keyboard keys' }
]

const EMPTY = {
  Export: 'Export options are set on the Export page.',
  'Windows & monitors': 'No settings yet. Windows open where you last left them.'
}

let current = CATEGORIES[0]
let query = ''

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

// Highlight matches in the text
const marked = (text, q) => {
  const frag = document.createDocumentFragment()
  const i = q ? text.toLowerCase().indexOf(q) : -1
  if (i < 0) { frag.appendChild(document.createTextNode(text)); return frag }
  frag.appendChild(document.createTextNode(text.slice(0, i)))
  frag.appendChild(el('mark', null, text.slice(i, i + q.length)))
  frag.appendChild(document.createTextNode(text.slice(i + q.length)))
  return frag
}

const matches = (s, q) => (s.name + ' ' + s.hint + ' ' + (s.words || '') + ' ' + s.cat).toLowerCase().includes(q)

const control = (s, prefs) => {
  const wrap = el('div', 'pf-row__ctl')
  const value = s.key ? prefs[s.key] : undefined
  if (s.type === 'toggle') {
    const t = el('button', 'pf-toggle' + (value ? ' on' : ''))
    t.type = 'button'
    t.setAttribute('role', 'switch')
    t.setAttribute('aria-checked', String(!!value))
    t.dataset.key = s.key
    t.addEventListener('click', () => setPref(s.key, !prefs[s.key]))
    wrap.appendChild(t)
  } else if (s.type === 'seg') {
    const seg = el('div', 'pf-seg')
    const cur = value || s.fallback
    s.options.forEach(o => {
      const b = el('button', cur === o.value ? 'on' : '', o.label)
      b.type = 'button'
      b.dataset.value = o.value
      b.addEventListener('click', () => setPref(s.key, o.value))
      seg.appendChild(b)
    })
    wrap.appendChild(seg)
  } else if (s.type === 'seconds') {
    const f = el('input', 'pf-field')
    f.type = 'number'; f.min = '0.1'; f.step = '0.1'
    f.value = (Number(value || 2000) / 1000).toFixed(1)
    f.dataset.key = s.key
    f.addEventListener('change', () => {
      const sec = parseFloat(f.value)
      setPref(s.key, sec > 0 ? Math.round(sec * 1000) : 2000)
    })
    wrap.appendChild(f)
    wrap.appendChild(el('span', 'pf-val', 's'))
  } else if (s.type === 'range') {
    const r = el('input', 'pf-range')
    r.type = 'range'; r.min = '0'; r.max = '1500'; r.step = '10'
    r.value = Number(value) >= 10 ? value : 0
    r.dataset.key = s.key
    const out = el('span', 'pf-val', Number(r.value) >= 10 ? r.value + ' ms' : 'off')
    r.addEventListener('input', () => {
      const v = Number(r.value) >= 10 ? parseInt(r.value, 10) : 0
      out.textContent = v ? v + ' ms' : 'off'
      prefsModule.set(s.key, v, true)
    })
    r.addEventListener('change', () => setPref(s.key, Number(r.value) >= 10 ? parseInt(r.value, 10) : 0))
    wrap.appendChild(r)
    wrap.appendChild(out)
  } else if (s.type === 'file') {
    const b = el('button', 'pf-btn', imageEditorName(value))
    b.type = 'button'
    b.addEventListener('click', () => {
      remote.dialog.showOpenDialog({ title: 'Select Image Editor Application' }).then(({ filePaths }) => {
        setPref(s.key, filePaths.length ? filePaths[0] : undefined)
      }).catch(err => console.error(err))
    })
    wrap.appendChild(b)
  } else if (s.type === 'watermark') {
    const has = value && fs.existsSync(path.join(remote.app.getPath('userData'), 'watermark.png'))
    const b = el('button', 'pf-btn', has ? value : '(default)')
    b.type = 'button'
    b.addEventListener('click', () => {
      remote.dialog.showOpenDialog({
        title: 'Import Watermark Image File',
        properties: ['openFile'],
        filters: [{ name: 'Watermark Image (PNG)', extensions: ['png'] }]
      }).then(({ filePaths }) => {
        if (filePaths.length) {
          try {
            fs.copySync(filePaths[0], path.join(remote.app.getPath('userData'), 'watermark.png'))
            setPref(s.key, path.basename(filePaths[0]))
          } catch (err) { console.error(err); dialogs.error('Could not copy the watermark image.', err) }
        } else {
          setPref(s.key, undefined)
        }
      }).catch(err => console.error(err))
    })
    wrap.appendChild(b)
  } else if (s.type === 'tutorial') {
    // one chapter: Start (in its own window) + switch
    const off = !!((prefs.tutorials || {}).off || {})[s.chapter.id]
    const b = el('button', 'pf-btn', 'Start')
    b.type = 'button'
    b.addEventListener('click', () => ipcRenderer.send('tutorials:start', { id: s.chapter.id, window: s.chapter.window }))
    wrap.appendChild(b)
    const t = el('button', 'pf-toggle' + (off ? '' : ' on'))
    t.type = 'button'
    t.setAttribute('role', 'switch')
    t.setAttribute('aria-checked', String(!off))
    t.dataset.key = 'tutorials.off.' + s.chapter.id
    t.addEventListener('click', () => setTutorialPref('tutorials.off.' + s.chapter.id, !off))
    wrap.appendChild(t)
  } else if (s.type === 'button') {
    const b = el('button', 'pf-btn', s.label)
    b.type = 'button'
    b.addEventListener('click', s.run)
    wrap.appendChild(b)
  } else if (s.type === 'language') {
    const languages = languageSettings.getSettingByKey('builtInLanguages').concat(languageSettings.getSettingByKey('customLanguages'))
    const sel = el('select', 'pf-select')
    const selected = languageSettings.getSettingByKey('selectedLanguage')
    languages.forEach(l => {
      const o = el('option', null, l.displayName)
      o.value = l.fileName
      if (l.fileName === selected) o.selected = true
      sel.appendChild(o)
    })
    sel.addEventListener('change', () => {
      languageSettings.setSettingByKey('selectedLanguage', sel.value)
      i18n.changeLanguage(sel.value)
    })
    wrap.appendChild(sel)
    const b = el('button', 'pf-btn', 'Editor…')
    b.type = 'button'
    b.dataset.tip = 'Language editor'
    b.dataset.tipText = 'Opens the editor to change or add translations.'
    b.addEventListener('click', () => ipcRenderer.send('openLanguagePreferences'))
    wrap.appendChild(b)
  }
  return wrap
}

const rowFor = (s, prefs, q) => {
  const row = el('div', 'pf-row' + (q ? ' hit' : ''))
  row.dataset.name = s.name
  if (s.key) row.dataset.key = s.key
  if (s.needs && !prefs[s.needs]) row.classList.add('off')
  const label = el('div')
  const name = el('span', 'pf-row__label')
  name.appendChild(marked(s.name, q))
  label.appendChild(name)
  let hint = s.hint
  const h = el('span', 'pf-row__hint')
  h.appendChild(marked(hint, q))
  label.appendChild(h)
  row.appendChild(label)
  row.appendChild(control(s, prefs))
  return row
}

const renderCats = () => {
  const nav = document.getElementById('pf-cats')
  nav.innerHTML = ''
  CATEGORIES.forEach(c => {
    const d = el('div', 'pf-cat' + (!query && c === current ? ' on' : ''), c)
    d.dataset.cat = c
    if (query) {
      const n = SETTINGS.filter(s => s.cat === c && matches(s, query)).length
      if (!n) d.classList.add('dim')
    }
    d.addEventListener('click', () => {
      document.getElementById('pf-search').value = ''
      query = ''
      current = c
      render()
    })
    nav.appendChild(d)
  })
}

const renderBody = () => {
  const prefs = getPrefs()
  const body = document.getElementById('pf-body')
  const scroll = body.scrollTop
  body.innerHTML = ''
  const visible = s => !s.when || s.when(prefs)
  if (query) {
    let any = false
    CATEGORIES.forEach(c => {
      const list = SETTINGS.filter(s => s.cat === c && visible(s) && matches(s, query))
      if (!list.length) return
      any = true
      body.appendChild(el('div', 'pf-group', c))
      list.forEach(s => body.appendChild(rowFor(s, prefs, query)))
    })
    if (!any) body.appendChild(el('div', 'pf-empty', 'No settings match “' + query + '”.'))
  } else {
    const list = SETTINGS.filter(s => s.cat === current && visible(s))
    if (!list.length) body.appendChild(el('div', 'pf-empty', EMPTY[current] || 'No settings yet.'))
    list.forEach(s => body.appendChild(rowFor(s, prefs, '')))
  }
  body.scrollTop = scroll
}

const render = () => { renderCats(); renderBody() }

document.getElementById('pf-search').addEventListener('input', event => {
  query = event.target.value.trim().toLowerCase()
  render()
})

window.ondragover = () => false
window.ondragleave = () => false
window.ondragend = () => false
window.ondrop = () => false

render()
