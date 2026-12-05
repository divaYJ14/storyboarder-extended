// Start window (28.11.): actions on the left, storyboards in the middle, storybits on the right.
// Layout after planung/mockups/startfenster-vergleich/kombi-v2-a.html, styles in css/welcome.css.
// unhandled errors: log with stack + error dialog (like the main window)
require('../shared/catch-renderer-errors').catchRendererErrors('Welcome window')
// message boxes from the main process in the app look (main/app-dialog.js)
require('./dialog').listenForMainDialogs()
const {ipcRenderer, shell} = require('electron')
const remote = require('@electron/remote')
const fs = require('fs')
const path = require('path')
const moment = require('moment')
const menu = require('../menu')
const sfx = require('../wonderunit-sound')
const prefsModule = require('@electron/remote').require('./prefs')
const log = require('../shared/storyboarder-electron-log')
const pkg = require('../../../package.json')
const buildingBlocks = require('../shared/building-blocks')
const blockDialogs = require('./block-dialogs')

const $ = sel => document.querySelector(sel)
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fileUrl = p => 'file:///' + p.split(path.sep).map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:')
const fmtDuration = blockDialogs.fmtDuration
const fmtDate = t => {
  if (!t) return ''
  const m = moment(t)
  return moment().diff(m, 'days') < 7 ? m.fromNow() : m.format(moment().year() === m.year() ? 'D MMM' : 'D MMM YYYY')
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// icons: the sprite inline, so <use href="#icon-…"> works and --color1/--color2 apply
try {
  $('#icons').innerHTML = fs.readFileSync(path.join(__dirname, '..', '..', 'img', 'symbol-defs.svg'), 'utf8')
} catch (err) { log.warn('welcome: icons not loaded', err) }

//#region Localization
const i18n = require('../services/i18next.config')
require('../services/dom-translator').install(i18n)
remote.getCurrentWindow().on('focus', () => {
  menu.setWelcomeMenu(i18n)
})
i18n.on('loaded', (loaded) => {
  let lng = ipcRenderer.sendSync("getCurrentLanguage")
  i18n.changeLanguage(lng, () => {
    i18n.on("languageChanged", changeLanguage)
    updateHTMLText()
    updateRecentDocuments()
  })
  i18n.off('loaded')
})

// only texts that exist in the translations; the new labels stay English like the rest of the fork's UI
const updateHTMLText = () => {
  const t = (key, fallback) => { const v = i18n.t(key); return v && v !== key ? v : fallback }
  $('#tutorials-link').textContent = t("menu.fork.tutorials", 'Tutorials…')
}

const changeLanguage = (lng) => {
  if(remote.getCurrentWindow().isFocused()) {
    menu.setWelcomeMenu(i18n)
  }
  updateHTMLText()
  updateRecentDocuments()
  ipcRenderer.send("languageChanged", lng)
}

ipcRenderer.on("languageChanged", (event, lng) => {
  i18n.off("languageChanged", changeLanguage)
  i18n.changeLanguage(lng, () => {
    i18n.on("languageChanged", changeLanguage)
    updateHTMLText()
  })
})

ipcRenderer.on("languageModified", (event, lng) => {
  i18n.reloadResources(lng).then(() => {updateHTMLText(); menu.setWelcomeMenu(i18n) } )
})

ipcRenderer.on("languageAdded", (event, lng) => {
  i18n.loadLanguages(lng).then(() => { i18n.changeLanguage(lng); })
})

ipcRenderer.on("languageRemoved", (event, lng) => {
  i18n.changeLanguage(lng)
  menu.setWelcomeMenu(i18n)
})
//#endregion

const onFileDrop = e => {
  e.preventDefault()
  if (!e || !e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) {
    return
  }
  for (let file of e.dataTransfer.files) {
    if (path.extname(file.name) === ".storyboarder" || path.extname(file.name) === ".fountain") {
      ipcRenderer.send('openFile', file.path)
      break
    }
  }
}

//#region Hover preview: cycles through images like a GIF, counter "2/3", progress bar
let hoverStop = null
const startPreview = (el, { images, step = 700, onStep }) => {
  stopPreview()
  el.classList.add('is-hover')
  const img = el.querySelector('.img img, .th img')
  const of = el.querySelector('.of')
  const prog = el.querySelector('.prog')
  const n = images.length
  const segs = Math.min(n, 12) // more than 12 marks would be unreadable; the counter stays exact
  if (prog) prog.innerHTML = '<s></s>'.repeat(segs)
  const first = img ? img.getAttribute('src') : null
  let i = 0
  let timer = null
  const show = () => {
    if (img && images[i]) img.src = images[i]
    if (of) of.textContent = `${i + 1}/${n}`
    if (prog) {
      const cur = Math.min(segs - 1, Math.floor(i * segs / n))
      ;[...prog.children].forEach((s, k) => {
        s.className = k < cur ? 'done' : (k === cur ? 'cur' : '')
        s.style.setProperty('--dur', step + 'ms')
      })
      // restart the fill animation of the current mark
      const s = prog.children[cur]
      if (s) { s.classList.remove('cur'); void s.offsetWidth; s.classList.add('cur') }
    }
    if (onStep) onStep(i)
  }
  show()
  if (n > 1) {
    timer = setInterval(() => { i = (i + 1) % n; show() }, step)
  }
  hoverStop = () => {
    clearInterval(timer)
    el.classList.remove('is-hover')
    if (img && first) img.src = first
    if (onStep) onStep(-1)
  }
}
const stopPreview = () => { if (hoverStop) { const f = hoverStop; hoverStop = null; f() } }
//#endregion

//#region Storyboards (recent documents)
// summary of a .storyboarder file: boards, duration, posterframes, shots; fountain: first storyboard of its folder
const readStoryboard = filename => {
  if (!fs.existsSync(filename)) return { missing: true, boards: [], duration: 0, images: [] }
  let file = filename
  if (path.extname(filename) === '.fountain') {
    const dir = path.join(path.dirname(filename), 'storyboards')
    let found = null
    try {
      for (const sub of fs.readdirSync(dir)) {
        const sb = fs.readdirSync(path.join(dir, sub)).find(f => f.endsWith('.storyboarder'))
        if (sb) { found = path.join(dir, sub, sb); break }
      }
    } catch (err) {}
    if (!found) return { script: true, boards: [], duration: 0, images: [] }
    file = found
  }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    const imagesDir = path.join(path.dirname(file), 'images')
    const timing = Number(data.defaultBoardTiming || 2000)
    const boards = (data.boards || []).map(b => ({
      shot: b.shot || '',
      newShot: !!b.newShot,
      duration: b.duration != null ? Number(b.duration) : timing,
      // posterframe, else the thumbnail (projects never opened in this version have no posterframes)
      poster: [b.url.replace(/\.png$/, '-posterframe.jpg'), b.url.replace(/\.png$/, '-thumbnail.png')]
        .map(n => path.join(imagesDir, n)).find(p => fs.existsSync(p)) || '',
      // small picture for the mini timeline: thumbnail, else the posterframe
      thumb: [b.url.replace(/\.png$/, '-thumbnail.png'), b.url.replace(/\.png$/, '-posterframe.jpg')]
        .map(n => path.join(imagesDir, n)).find(p => fs.existsSync(p)) || ''
    }))
    const images = boards.map(b => b.poster).filter(Boolean).map(fileUrl)
    return { script: path.extname(filename) === '.fountain', boards, images, duration: boards.reduce((s, b) => s + b.duration, 0) }
  } catch (err) {
    return { script: path.extname(filename) === '.fountain', boards: [], duration: 0, images: [] }
  }
}

const posterHtml = (doc, info, big) => {
  const img = info.images[0]
  const meta = info.script && !info.boards.length
      ? '<span>Script, no boards yet</span>'
      : `<span>${plural(info.boards.length, 'board')}</span><span>${fmtDuration(info.duration)}</span>`
  let track = ''
  if (big && info.boards.length) {
    const total = info.duration || 1
    track = '<div class="track">' + info.boards.map((b, k) =>
      `<i class="${b.newShot || k === 0 ? 'sc' : ''}" style="flex:${Math.max(b.duration, 1)} 1 0${b.thumb ? `;background-image:url('${esc(fileUrl(b.thumb).replace(/'/g, '%27'))}')` : ''}" data-k="${k}" title="${esc(b.shot)}"><b>${esc(b.shot)}</b></i>`).join('') +
      '<span class="ph"></span></div>'
  }
  return `<div class="p${big ? ' big' : ''}" tabindex="0" data-filename="${esc(doc.filename)}" title="${esc(doc.filename)}">` +
    `<div class="img${img ? '' : ' empty'}">${img ? `<img src="${esc(img)}" draggable="false">` : `<svg><use href="#${info.script ? 'icon-scriptfile' : 'icon-boardfile'}"/></svg>`}` +
    `<span class="of"></span><div class="prog"></div>${big ? '<span class="badge-tc"></span>' : ''}</div>` +
    track +
    `<div class="n1"><b>${esc(doc.title || path.basename(doc.filename))}</b></div>` +
    `<div class="f">${meta}<span class="dt">${esc(fmtDate(doc.time))}</span></div></div>`
}

// storyboards whose file is gone: one quiet line each with "Remove", below the grid (Kleinkram 28.11.)
const missingHtml = docs => !docs.length ? '' :
  '<div class="missing"><div class="missing__head">Not found</div>' + docs.map(d =>
    `<div class="missing__row" title="${esc(d.filename)}"><b>${esc(d.title || path.basename(d.filename))}</b>` +
    `<span>${esc(d.filename)}</span><button type="button" data-remove="${esc(d.filename)}">Remove</button></div>`).join('') + '</div>'

let updateRecentDocuments = () => {
  const all = (prefsModule.getPrefs('welcome')['recentDocuments'] || []).filter(d => d && d.filename)
  const host = $('#storyboards')
  const allInfos = all.map(d => readStoryboard(d.filename))
  // the large picture is the newest storyboard that still exists
  const recentDocuments = all.filter((d, k) => !allInfos[k].missing)
  const infos = allInfos.filter(i => !i.missing)
  const missing = all.filter((d, k) => allInfos[k].missing)
  $('#sb-count').textContent = recentDocuments.length || ''
  host.innerHTML = (recentDocuments.length
    ? '<div class="posters">' + recentDocuments.map((d, k) => posterHtml(d, infos[k], k === 0)).join('') + '</div>'
    : `<p class="hint empty" style="margin:0 24px">No storyboards yet. Start with <b>New storyboard</b> or open an existing one.</p>`) +
    missingHtml(missing)
  host.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation()
      sfx.down()
      ipcRenderer.send('recent:remove', btn.dataset.remove)
    })
  })
  host.querySelectorAll('.p').forEach((el, k) => {
    const info = infos[k]
    el.addEventListener('click', () => ipcRenderer.send('openFile', el.dataset.filename))
    el.addEventListener('keydown', e => { if (e.key === 'Enter') ipcRenderer.send('openFile', el.dataset.filename) })
    el.addEventListener('pointerdown', () => sfx.down())
    el.addEventListener('mouseenter', () => {
      sfx.rollover()
      if (!info.images.length) return
      const big = el.classList.contains('big')
      // hero: every board, playhead and timecode follow; grid: up to 12 boards spread over the storyboard
      let images = info.images
      if (!big && images.length > 12) images = Array.from({ length: 12 }, (_, j) => info.images[Math.floor(j * info.images.length / 12)])
      const ticks = big ? [...el.querySelectorAll('.track i')] : []
      const ph = big ? el.querySelector('.track .ph') : null
      const tc = big ? el.querySelector('.badge-tc') : null
      const withImg = info.boards.map((b, j) => j).filter(j => info.boards[j].poster)
      startPreview(el, {
        images,
        step: big ? 650 : 700,
        onStep: i => {
          if (!big) return
          ticks.forEach(t => t.classList.remove('on'))
          if (i < 0) return
          const j = withImg[i]
          if (ticks[j]) {
            ticks[j].classList.add('on')
            ph.style.left = ticks[j].offsetLeft + 'px'
          }
          const start = info.boards.slice(0, j).reduce((s, b) => s + b.duration, 0)
          tc.textContent = `${fmtDuration(start)} / ${fmtDuration(info.duration)}`
        }
      })
    })
    el.addEventListener('mouseleave', stopPreview)
  })
  host.scrollTop = 0
}
//#endregion

//#region Storybits
const userDataPath = remote.app.getPath('userData')
const COLLAPSED = 4
const expanded = new Set()
let blocks = []

const blockHtml = b => {
  const k = buildingBlocks.kindOf(b.kind)
  const posters = buildingBlocks.posterframes(userDataPath, b)
  const src = b.source && b.source.title
  return `<div class="b" tabindex="0" data-id="${esc(b.id)}" data-search="${esc((b.name + ' ' + (src || '') + ' ' + k.label).toLowerCase())}">` +
    `<div class="th">${posters[0] ? `<img src="${esc(fileUrl(posters[0]))}" draggable="false">` : ''}<span class="of"></span><div class="prog"></div>` +
    `<span class="kind k-${k.id}"></span>` +
    `<button type="button" class="ins" title="Insert into the open storyboard (or a new one)"><svg class="ico"><use href="#icon-add"/></svg>Insert</button></div>` +
    `<div class="t"><b title="${esc(b.name)}">${esc(b.name)}</b><em>${fmtDuration(b.duration)}</em></div>` +
    `<div class="m">${plural(b.boards.length, 'board')}${src ? ' · from ' + esc(src) : ''}</div></div>`
}

const renderBlocks = () => {
  const host = $('#blocks')
  const q = $('#bb-filter').value.trim().toLowerCase()
  $('#bb-count').textContent = blocks.length || ''
  if (!blocks.length) {
    host.innerHTML = `<p class="hint empty">Select boards in the timeline and choose <b>Save as Storybit…</b> to keep a moment for later.</p>`
    return
  }
  const groups = buildingBlocks.KINDS
    .map(k => ({ k, items: blocks.filter(b => buildingBlocks.kindOf(b.kind).id === k.id) }))
    .filter(g => g.items.length)
  host.innerHTML = groups.map(({ k, items }) =>
    `<section data-kind="${k.id}"><div class="grp"><svg class="ico k-${k.id}"><use href="#${k.icon}"/></svg><b>${esc(k.label)}</b><span>${items.length}</span></div>` +
    `<div class="blocks">${items.map(blockHtml).join('')}</div>` +
    `<button type="button" class="more" hidden></button></section>`).join('') +
    `<p class="hint">Right-click a storybit to rename or delete it.</p>`
  applyFilter(q)
  host.querySelectorAll('.b').forEach(el => {
    const id = el.dataset.id
    const block = blocks.find(b => b.id === id)
    el.querySelector('.ins').addEventListener('click', e => { e.stopPropagation(); insertBlock(id) })
    el.addEventListener('dblclick', () => insertBlock(id))
    el.addEventListener('keydown', e => { if (e.key === 'Enter') insertBlock(id) })
    el.addEventListener('mouseenter', () => {
      const images = buildingBlocks.posterframes(userDataPath, block).map(fileUrl)
      if (images.length) startPreview(el, { images, step: 700 })
      else el.classList.add('is-hover')
    })
    el.addEventListener('mouseleave', () => { stopPreview(); el.classList.remove('is-hover') })
    el.addEventListener('contextmenu', e => { e.preventDefault(); blockMenu(e.clientX, e.clientY, block) })
  })
  host.querySelectorAll('section').forEach(sec => {
    sec.querySelector('.more').addEventListener('click', () => {
      const kind = sec.dataset.kind
      if (expanded.has(kind)) expanded.delete(kind); else expanded.add(kind)
      applyFilter($('#bb-filter').value.trim().toLowerCase())
    })
  })
}

// filter by name / origin / kind; per kind only the first 4 unless "Show all" (a filter shows every hit)
const applyFilter = q => {
  $('#blocks').querySelectorAll('section').forEach(sec => {
    const items = [...sec.querySelectorAll('.b')]
    const hits = items.filter(el => !q || el.dataset.search.includes(q))
    const open = q || expanded.has(sec.dataset.kind)
    items.forEach(el => { el.hidden = !hits.includes(el) || (!open && hits.indexOf(el) >= COLLAPSED) })
    sec.hidden = !hits.length
    const more = sec.querySelector('.more')
    more.hidden = !!q || hits.length <= COLLAPSED
    more.textContent = expanded.has(sec.dataset.kind) ? 'Show fewer' : `Show all ${hits.length}`
  })
}

const loadBlocks = () => {
  try { blocks = buildingBlocks.listOrdered(userDataPath) } catch (err) { log.error(err); blocks = [] }
  renderBlocks()
}

const insertBlock = id => {
  sfx.positive()
  ipcRenderer.send('blocks:insert', id)
}

let ctxEl = null
const closeMenu = () => { if (ctxEl) { ctxEl.remove(); ctxEl = null } }
const blockMenu = (x, y, block) => {
  closeMenu()
  ctxEl = document.createElement('div')
  ctxEl.className = 'ctx'
  ctxEl.innerHTML = `<button type="button" data-a="insert">Insert</button><hr><button type="button" data-a="rename">Rename…</button><button type="button" data-a="delete" class="danger">Delete…</button>`
  document.body.appendChild(ctxEl)
  const r = ctxEl.getBoundingClientRect()
  ctxEl.style.left = Math.min(x, window.innerWidth - r.width - 4) + 'px'
  ctxEl.style.top = Math.min(y, window.innerHeight - r.height - 4) + 'px'
  ctxEl.addEventListener('click', async e => {
    const a = e.target.dataset.a
    if (!a) return
    closeMenu()
    if (a === 'insert') insertBlock(block.id)
    if (a === 'rename') {
      const name = await blockDialogs.renameDialog({ name: block.name })
      if (name) { buildingBlocks.rename(userDataPath, block.id, name); loadBlocks() }
    }
    if (a === 'delete') {
      const ok = await blockDialogs.confirmDialog({
        title: 'Delete Storybit',
        message: `Delete “${block.name}” (${plural(block.boards.length, 'board')}) from the library? Storyboards that already use it keep their boards. This cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true
      })
      if (ok) { buildingBlocks.remove(userDataPath, block.id); sfx.negative(); loadBlocks() }
    }
  })
}
window.addEventListener('pointerdown', e => { if (ctxEl && !ctxEl.contains(e.target)) closeMenu() })
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu() })
window.addEventListener('blur', closeMenu)

$('#bb-filter').addEventListener('input', e => applyFilter(e.target.value.trim().toLowerCase()))
ipcRenderer.on('buildingBlocksChanged', loadBlocks)
//#endregion

updateRecentDocuments()
loadBlocks()

$('#close-button').onclick = () => {
  remote.getCurrentWindow().close()
}

// attribution links open in the default browser
document.querySelectorAll('a[data-external]').forEach(element => {
  element.onclick = e => {
    e.preventDefault()
    shell.openExternal(e.currentTarget.href)
  }
  element.addEventListener('mouseover', () => { sfx.rollover() })
})

const once = (el, fn) => () => {
  el.style.pointerEvents = 'none'
  setTimeout(() => { el.style.pointerEvents = '' }, 1000)
  fn()
}
const actions = {
  '#new-storyboard': ['positive', () => ipcRenderer.send('newStoryboard')],
  '#open-storyboard': ['down', () => ipcRenderer.send('openDialogue')],
  '#from-script': ['down', () => ipcRenderer.send('importScriptDialogue')],
  '#new-aspect': ['down', () => ipcRenderer.send('openNewWindow')],
  '#preferences-link': ['down', () => ipcRenderer.send('openPreferences')],
  '#about-link': ['down', () => ipcRenderer.send('about:open')],
  // same chapter list as Help › Tutorials… (main.js forwards it to this window when no storyboard is open)
  '#tutorials-link': ['down', () => ipcRenderer.send('tutorials:open')]
}
for (const [sel, [sound, fn]] of Object.entries(actions)) {
  const el = $(sel)
  el.addEventListener('click', e => { e.preventDefault(); once(el, fn)() })
  el.addEventListener('mouseover', () => sfx.rollover())
  el.addEventListener('pointerdown', () => sfx[sound]())
}

document.querySelector("[data-js='version-number']").textContent = `Version ${pkg.version}`

ipcRenderer.on('playsfx', (event, args)=>{
  switch (args) {
    case 'negative':
      sfx.negative()
      break
    case 'rollover':
      sfx.rollover()
      break
    case 'down':
      sfx.down()
      break
    case 'error':
      sfx.error()
      break
  }
})

sfx.init()

ipcRenderer.on('updateRecentDocuments', (event, args)=>{
  updateRecentDocuments()
})

window.ondragover = () => { return false }
window.ondragleave = () => { return false }
window.ondragend = () => { return false }
window.ondrop = onFileDrop

window.__welcome = { loadBlocks, updateRecentDocuments, startPreview, stopPreview }
