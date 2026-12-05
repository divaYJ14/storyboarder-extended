// Export page in the main window: Deliver list on the left, live preview in the middle, presets/contents on the right.
// PDF runs through the bundled service src/build/export-page.js (npm run build:export-page), the other exports
// through the existing functions of the main window (opts.actions).
const path = require('path')
const { shell } = require('electron')
const remote = require('@electron/remote')
const log = require('../shared/storyboarder-electron-log')

const cameraMoveSheet = require('../shared/camera-move-sheet')
const { boardDuration } = require('../models/board')
const Transitions = require('../shared/transitions')

// Camera moves in the storyboard PDF: [key, label]; mini pictures in CSS (.ex__mv--b1 ...)
const MOVE_STYLES = [['b1', 'Whole row'], ['b2', 'Large + small'], ['b3', 'With end frame'], ['start', 'Start only']]
const moveStyleLabel = k => (MOVE_STYLES.find(m => m[0] === k) || [k, k])[1]

const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const ITEMS = [
  { key: 'pdf', kind: 'storyboard', title: 'Storyboard PDF', text: 'Review, print, send to the team' },
  { key: 'shooting', kind: 'shooting', title: 'Shooting board', text: 'Lens, size, move and notes per shot', isNew: true },
  { key: 'shotlist', kind: 'shotlist', title: 'Shot list', text: 'CSV or PDF table for the set', isNew: true },
  { sep: true },
  { key: 'video', title: 'Animatic video', text: 'MP4 with timing, captions, audio', action: 'video' },
  { key: 'images', title: 'Images', text: 'One PNG per board', action: 'images' },
  { key: 'fcp', title: 'Premiere / Final Cut', text: 'XML timeline for the editor', action: 'fcp' },
  { key: 'gif', title: 'Animated GIF', text: 'Quick preview for chat', action: 'gif' }
]

// grid = [columns, rows]; 'custom' takes rows/cols from the state
const TEMPLATES = [
  { key: 'review', title: 'Review', sub: '3 × 2', grid: [3, 2] },
  { key: 'notes', title: 'Notes', sub: '2 per row', grid: [2, 2] },
  { key: 'shooting', title: 'Shooting', sub: '1 per row', grid: [1, 3] },
  { key: 'custom', title: 'Custom', sub: 'rows × cols', grid: null }
]

// [state name, label, extra]
const UNDER = [
  ['shotNumber', 'Shot number and time'],
  ['cameraMove', 'Camera move text', 'bold name'],
  ['arrows', 'Arrows', 'arrowMode'],
  ['dialogue', 'Dialogue'],
  ['action', 'Action'],
  ['notes', 'Notes'],
  ['cameraData', 'Camera data', 'lens · size · angle']
]

// Animatic video and GIF settings. Video sizes are a 16:9 box; the project aspect ratio is fitted into it
// (portrait: box turned). 'default' = as before (900 px high, project frame rate / GIF 888 px, 12 fps).
const VIDEO_SIZES = [['default', 'Standard', null], ['720', '720p', [1280, 720]], ['1080', '1080p', [1920, 1080]], ['1440', '1440p', [2560, 1440]], ['2160', '4K', [3840, 2160]]]
const VIDEO_FPS = [['default', 'Project'], ['24', '24'], ['25', '25'], ['30', '30'], ['60', '60']]
const GIF_WIDTHS = [['480', '480'], ['640', '640'], ['888', '888'], ['1280', '1280'], ['1920', '1920']]
const GIF_FPS = [['8', '8'], ['12', '12'], ['15', '15'], ['24', '24']]

// size estimate, calibrated 05.12.2026 with real exports (video-demo scene 1: 7 boards, 18.5 s, fade in,
// dissolve, 2 boards with audio): mp4 1600x900 1.14 MB, 720p 1.20 MB, 1080p 2.13 MB,
// GIF 888 px (25 frames) 2.96 MB, GIF 480 px 1.12 MB.
// Bytes grow slower than the pixel count (smaller pictures are denser): constants are per pixel at
// the reference size, other sizes scale with (px / ref) ^ 0.8.
const SIZE_EXP = 0.8
const scaledPx = (px, ref) => ref * Math.pow(px / ref, SIZE_EXP)
// Every GIF frame is a full picture (256 colors, LZW): ~0.27 byte per pixel at 888 px for 3D/drawn boards.
const GIF_REF_PX = 888 * 499
const GIF_BYTES_PER_PX = 0.27
const MP4_REF_PX = 1600 * 900
// MP4 (x264 stillimage): every cut starts a new keyframe, so each still board costs about one
// compressed picture; the frames that repeat it are almost free (~0.09 byte per pixel per board).
const MP4_BOARD_BYTES_PER_PX = 0.09
// blend frames of transitions (fades / dissolves) change every frame
const MP4_BLEND_BYTES_PER_PX = 0.0025
const MP4_MOVE_BYTES_PER_PX = 0.012
// chosen size: crf 18 instead of 23
const MP4_CRF18_FACTOR = 1.45
// AAC as ffmpeg writes it by default (~44 kbit/s), only when a board has sound
const MP4_AUDIO_BYTES_PER_S = 5.5e3

const even = n => Math.max(2, 2 * Math.round(n / 2))
const fitBox = ([bw, bh], ar) => {
  const box = ar < 1 ? [bh, bw] : [bw, bh]
  const w = Math.min(box[0], box[1] * ar)
  return [even(w), even(w / ar)]
}
const mb = bytes => bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : bytes >= 1e7 ? Math.round(bytes / 1e6) + ' MB' : (bytes / 1e6).toFixed(1) + ' MB'
const fmtTime = ms => { const t = Math.round(ms / 1000); return t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min` : `${t} s` }

const ExportPage = {
  inited: false,
  visible: false,
  state: {
    item: 'pdf', template: 'review', rows: 2, cols: 4, paper: 'a4', orientation: 'landscape', scenes: 'headings',
    shotNumber: true, cameraMove: true, arrows: true, arrowMode: 'image', dialogue: true, action: false, notes: false, cameraData: false,
    header: true, title: '', stamp: 'DRAFT', pageNumbers: true, format: 'pdf',
    page: 0, openWhenDone: true, moveStyle: 'b3',
    videoSize: 'default', videoFps: 'default', gifWidth: '888', gifFps: '12'
  },

  // opts: { el, getContext(), prepare(): Promise (e.g. save image), actions: { video, images, fcp, gif }, onClose(),
  //   onBoardChanged(scene, board): save a changed board field (pdfMoveStyle) in the project }
  init (opts) {
    this.opts = opts
    this.el = opts.el
    this.inited = true
    this.bind()
  },

  async show () {
    if (!this.inited || this.visible) return
    this.visible = true
    this.el.style.display = 'flex'
    this.el.innerHTML = '<div class="ex__loading">Loading…</div>'
    try {
      await this.opts.prepare()
      this.service = require('../../build/export-page')
      const ctx = this.opts.getContext()
      this.project = await this.service.loadProject(ctx)
      this.fileLabel = path.basename(ctx.scriptFilePath || ctx.boardFilename || '')
    } catch (err) {
      console.error(err)
      log.error('Export page: could not load the project / PDF module', err)
      this.el.innerHTML = `<div class="ex__loading">The export page could not load its PDF module (${esc(err.message)}).<br>Run <code>npm run build:export-page</code> once.</div>`
      return
    }
    this.customDir = null
    this.resetFilename()
    this.build()
    this.keyHandler = e => {
      if (e.key === 'Escape' && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) {
        e.stopPropagation()
        this.opts.onClose()
      }
    }
    window.addEventListener('keydown', this.keyHandler, true)
    this.refreshPreview()
  },

  hide () {
    if (!this.inited || !this.visible) return
    this.visible = false
    this.el.style.display = 'none'
    this.el.innerHTML = ''
    this.menu = null
    window.removeEventListener('keydown', this.keyHandler, true)
  },

  currentItem () { return ITEMS.find(i => i.key === this.state.item) },
  isCsv () { return this.state.item === 'shotlist' && this.state.format === 'csv' },
  ext () { return this.isCsv() ? '.csv' : '.pdf' },
  dir () { return this.customDir || this.service.exportsDir(this.project) },

  // suggest a new file name (counts up _v2, _v3 ...)
  resetFilename () {
    const it = this.currentItem()
    if (it && it.kind) this.state.filename = this.service.defaultFilename(this.project, it.kind, this.ext(), this.dir())
  },

  grid () {
    const s = this.state
    if (s.template === 'custom') return [Math.max(1, Math.min(8, Number(s.cols) || 1)), Math.max(1, Math.min(8, Number(s.rows) || 1))]
    return TEMPLATES.find(t => t.key === s.template).grid
  },

  config () {
    const s = this.state
    return this.service.buildConfig(Object.assign({}, s, { gridDim: this.grid(), fileLabel: this.fileLabel }))
  },

  check (key, label, extra) {
    const s = this.state
    let tail = ''
    if (extra === 'arrowMode') {
      tail = `<span class="ex__seg ex__seg--inline" data-seg="arrowMode"><a href="#" data-v="image" class="${s.arrowMode === 'image' ? 'on' : ''}">In image</a><a href="#" data-v="outside" class="${s.arrowMode === 'outside' ? 'on' : ''}">Outside</a></span>`
    } else if (extra) {
      tail = `<span class="ex__hint">${esc(extra)}</span>`
    }
    return `<label class="ex__check"><input type="checkbox" data-opt="${key}"${s[key] ? ' checked' : ''}><span class="ex__box"></span>${label}${tail}</label>`
  },

  seg (name, label, values) {
    const s = this.state
    return `<div class="ex__seg" data-seg="${name}"><span>${label}</span>${values.map(([v, l]) => `<a href="#" data-v="${v}" class="${s[name] === v ? 'on' : ''}">${l}</a>`).join('')}</div>`
  },

  field (name, label, placeholder) {
    return `<div class="ex__seg"><span>${label}</span><input class="ex__field" type="text" data-text="${name}" spellcheck="false" placeholder="${esc(placeholder)}" value="${esc(this.state[name])}"></div>`
  },

  // ---- animatic video / GIF ----
  isMedia () { const k = this.currentItem().key; return k === 'video' || k === 'gif' },
  scene () { return this.opts.getContext().boardData },
  aspect () { const sc = this.scene(); return (sc && Number(sc.aspectRatio)) || 16 / 9 },

  // { size: [w, h], fps, opts (for the main window action), moves, renders, durationMs, sizeBytes }
  media () {
    const s = this.state
    const sc = this.scene()
    const ar = this.aspect()
    const boards = (sc && sc.boards) || []
    const isGif = this.currentItem().key === 'gif'
    let size, fps, opts
    if (isGif) {
      const w = Number(s.gifWidth)
      size = [w, Math.floor(w / ar)]
      fps = Number(s.gifFps)
      opts = (s.gifWidth === '888' && s.gifFps === '12') ? {} : { width: w, fps }
    } else {
      const preset = VIDEO_SIZES.find(v => v[0] === s.videoSize)
      size = preset[2] ? fitBox(preset[2], ar) : [even(900 * ar), 900]
      fps = s.videoFps === 'default' ? Number(sc.fps) || 24 : Number(s.videoFps)
      opts = {}
      if (preset[2]) opts.size = size
      if (s.videoFps !== 'default') opts.fps = fps
    }
    const moves = boards.filter(cameraMoveSheet.hasCameraMove)
    // same rule as main-window#movesNeedingRender; only when a size is chosen explicitly
    const renders = (isGif ? !!opts.width : !!opts.size)
      ? moves.filter(b => size[0] > b.cameraMoveSheet.width * 1.15 || fps > b.cameraMoveSheet.fps + 0.5)
      : []
    let durationMs = 0
    let moveMs = 0
    for (const b of boards) {
      const d = boardDuration(sc, b)
      durationMs += d
      if (cameraMoveSheet.hasCameraMove(b)) moveMs += d
    }
    // rough size estimate (constants above, calibrated with real exports)
    const px = size[0] * size[1]
    let blendMs = 0
    try {
      for (const w of Transitions.windows(boards, b => boardDuration(sc, b))) blendMs += w.to - w.from
    } catch (e) { blendMs = 0 }
    const blendFrames = Math.round(blendMs / 1000 * fps)
    const moveFrames = Math.round(moveMs / 1000 * fps)
    const stills = boards.length - moves.length
    let sizeBytes
    if (isGif) {
      sizeBytes = (stills + moveFrames + blendFrames) * scaledPx(px, GIF_REF_PX) * GIF_BYTES_PER_PX
    } else {
      const video = (stills * MP4_BOARD_BYTES_PER_PX + blendFrames * MP4_BLEND_BYTES_PER_PX + moveFrames * MP4_MOVE_BYTES_PER_PX) * scaledPx(px, MP4_REF_PX)
      const audio = boards.some(b => b.audio && b.audio.filename) ? (durationMs / 1000) * MP4_AUDIO_BYTES_PER_S : 0
      sizeBytes = video * (opts.size ? MP4_CRF18_FACTOR : 1) + audio + 20e3
    }
    return { size, fps, opts, moves, renders, durationMs, sizeBytes, isGif }
  },

  mediaRightHtml () {
    if (this.currentItem().key === 'gif') {
      return `<div class="ex__h">Size</div>${this.seg('gifWidth', 'Width in pixels', GIF_WIDTHS)}
        <div class="ex__h">Camera moves</div>${this.seg('gifFps', 'Frame rate', GIF_FPS)}
        <p class="ex__hint-p">Still boards are one GIF frame each, the frame rate only applies to camera moves. 888 px and 12 fps is the previous export. GIFs always use 256 colors.</p>`
    }
    return `<div class="ex__h">Resolution</div>${this.seg('videoSize', 'Size', VIDEO_SIZES.map(v => [v[0], v[1]]))}
      <div class="ex__h">Frame rate</div>${this.seg('videoFps', 'Frames per second', VIDEO_FPS)}
      <p class="ex__hint-p">Standard is the previous export: 900 px high at the project frame rate. The sizes are named for 16:9 and fitted to the project aspect ratio.</p>`
  },

  mediaNoteHtml () {
    const it = this.currentItem()
    const m = this.media()
    const lines = [
      `<div class="ex__kv"><span>Output</span><b>${m.size[0]} × ${m.size[1]} · ${m.fps} fps</b></div>`,
      `<div class="ex__kv"><span>Length</span><b>${fmtTime(m.durationMs)}</b></div>`,
      `<div class="ex__kv"><span>File size</span><b>≈ ${mb(m.sizeBytes)}</b><small>${m.isGif ? "rough, depends a lot on the images" : "rough estimate"}</small></div>`
    ]
    if (m.moves.length) {
      const n = m.moves.length
      lines.push(m.renders.length
        ? `<p class="ex__hint-p ex__hint-p--accent">${m.renders.length} of ${n} camera move${n > 1 ? 's' : ''} will be rendered again at this size in the Shot Generator. Only for this export, the stored preview in the board stays as it is.</p>`
        : `<p class="ex__hint-p">${n} camera move${n > 1 ? 's use' : ' uses'} the stored preview.</p>`)
    }
    return `<div class="ex__note ex__note--media"><b>${esc(it.title)}</b><p>${esc(it.text)}.</p>${lines.join('')}<a href="#" class="ex__primary ex__run">Export…</a></div>`
  },

  rightHtml () {
    const s = this.state
    const it = this.currentItem()
    if (this.isMedia()) return this.mediaRightHtml()
    if (!it.kind) return ''
    const page = this.seg('paper', 'Paper', [['a4', 'A4'], ['letter', 'Letter']]) + this.seg('orientation', 'Orientation', [['landscape', 'Landscape'], ['portrait', 'Portrait']])
    const headFoot = `<div class="ex__h">Header and footer</div>
      ${this.check('header', 'Header and footer')}
      ${this.field('title', 'Title', this.project.title || this.project.scenes[0].title)}
      ${this.field('stamp', 'Stamp', 'DRAFT')}
      ${this.check('pageNumbers', 'Page numbers')}`
    if (it.key === 'shooting') return `<div class="ex__h">Page</div>${page}${headFoot}`
    if (it.key === 'shotlist') {
      const fmt = this.seg('format', 'Format', [['pdf', 'PDF'], ['csv', 'CSV']])
      return `<div class="ex__h">Format</div>${fmt}` + (this.isCsv() ? '<p class="ex__hint-p">UTF-8 with BOM, comma separated, one row per board. Opens in Excel and Numbers.</p>' : `<div class="ex__h">Page</div>${page}${headFoot}`)
    }
    const tpls = TEMPLATES.map(t => {
      const g = t.grid || [Math.min(8, s.cols), Math.min(8, s.rows)]
      const cells = Array.from({ length: g[0] * g[1] }, () => '<i></i>').join('')
      return `<a href="#" class="ex__tpl${t.key === s.template ? ' active' : ''}" data-tpl="${t.key}">
        <div class="ex__tpl-grid" style="grid-template-columns:repeat(${g[0]},1fr)">${cells}</div>
        <span>${t.title}</span><small>${t.sub}</small></a>`
    }).join('')
    const custom = s.template === 'custom'
      ? `<div class="ex__seg"><span>Rows</span><input class="ex__field ex__num" type="number" min="1" max="8" data-num="rows" value="${s.rows}"><span class="ex__x">Columns</span><input class="ex__field ex__num" type="number" min="1" max="8" data-num="cols" value="${s.cols}"></div>` : ''
    const unders = UNDER.map(([k, label, extra]) => this.check(k, label, extra)).join('')
    return `<div class="ex__h">Template</div><div class="ex__tpls">${tpls}</div>${custom}
      <div class="ex__h">Page</div>${page}
      ${this.seg('scenes', 'Scenes', [['headings', 'Headings'], ['page', 'New page'], ['off', 'Off']])}
      <div class="ex__h">Under each board</div>${unders}${this.movesHtml()}${headFoot}`
  },

  // Camera moves: default for all boards; a click on a move in the preview changes just that board
  movesHtml () {
    const s = this.state
    const cards = MOVE_STYLES.map(([k, l]) => `<a href="#" class="ex__mv${k === s.moveStyle ? ' active' : ''}" data-mv="${k}"><div class="ex__mv-pic ex__mv--${k}"><i></i><i></i><i></i></div><span>${l}</span></a>`).join('')
    const n = this.service.movesWithoutPreview(this.project)
    const missing = n ? `<p class="ex__hint-p ex__hint-p--accent">${n} camera move${n > 1 ? 's have' : ' has'} no preview yet – open ${n > 1 ? 'them' : 'it'} once in the Shot Generator. Until then only the start image is shown.</p>` : ''
    return `<div class="ex__h">Camera moves</div><div class="ex__mvs">${cards}</div>
      <p class="ex__hint-p">Default for all boards. Click a camera move in the preview to change just that board.</p>${missing}`
  },

  renderRight () {
    const r = this.el.querySelector('.ex__right')
    r.innerHTML = this.rightHtml()
    r.style.visibility = (this.currentItem().kind || this.isMedia()) ? 'visible' : 'hidden'
  },

  build () {
    const s = this.state
    const left = ITEMS.map(it => it.sep ? '<div class="ex__sep"></div>' :
      `<a href="#" class="ex__item${it.key === s.item ? ' active' : ''}" data-item="${it.key}">
        <span class="ex__item-title">${esc(it.title)}${it.isNew ? '<em class="ex__new">NEW</em>' : ''}</span><small>${esc(it.text)}</small></a>`).join('')
    this.el.innerHTML = `
      <div class="ex__left"><div class="ex__cap">DELIVER</div>${left}</div>
      <div class="ex__mid">
        <div class="ex__mid-head"><span class="ex__info"></span></div>
        <div class="ex__stage"></div>
        <div class="ex__pager"><a href="#" data-page="-1">‹</a><span class="ex__page"></span><a href="#" data-page="1">›</a></div>
        <div class="ex__foot">
          <input class="ex__filename" type="text" spellcheck="false" value="${esc(s.filename)}">
          <span class="ex__folder"></span>
          <a href="#" class="ex__change">Change…</a>
          <span class="ex__grow"></span>
          <label class="ex__check"><input type="checkbox" class="ex__open"${s.openWhenDone ? ' checked' : ''}><span class="ex__box"></span>Open when done</label>
          <a href="#" class="ex__print">Print…</a>
          <a href="#" class="ex__primary">Export PDF</a>
        </div>
      </div>
      <div class="ex__right"></div>`
    this.stage = this.el.querySelector('.ex__stage')
    this.showItem()
  },

  updateFolder () {
    const f = this.el.querySelector('.ex__folder')
    if (!f) return
    f.textContent = this.dir()
    f.title = this.dir()
    this.el.querySelector('.ex__filename').value = this.state.filename || ''
    this.el.querySelector('.ex__primary').textContent = this.isCsv() ? 'Export CSV' : 'Export PDF'
  },

  // middle/right depending on the selected entry
  showItem () {
    const it = this.currentItem()
    const isDoc = !!it.kind
    this.renderRight()
    this.el.querySelector('.ex__foot').style.display = isDoc ? 'flex' : 'none'
    this.el.querySelectorAll('.ex__item').forEach(a => a.classList.toggle('active', a.dataset.item === it.key))
    if (isDoc) {
      this.resetFilename()
      this.updateFolder()
      this.refreshPreview()
    } else {
      this.el.querySelector('.ex__pager').style.display = 'none'
      this.el.querySelector('.ex__info').textContent = it.title
      this.stage.innerHTML = this.isMedia()
        ? this.mediaNoteHtml()
        : `<div class="ex__note"><b>${esc(it.title)}</b><p>${esc(it.text)}.</p><a href="#" class="ex__primary ex__run">Export…</a></div>`
    }
  },

  bind () {
    this.el.addEventListener('click', e => {
      const a = e.target.closest('a')
      if (a) e.preventDefault()
      if (!a) return
      if (a.dataset.mv) {
        this.state.moveStyle = a.dataset.mv
        this.el.querySelectorAll('.ex__mv').forEach(x => x.classList.toggle('active', x === a))
        this.refreshPreview()
      } else if (a.dataset.boardMv) {
        this.setBoardStyle(this.menuUid, a.dataset.boardMv)
      } else if (a.dataset.item) {
        this.state.item = a.dataset.item
        this.state.page = 0
        this.showItem()
      } else if (a.dataset.tpl) {
        this.state.template = a.dataset.tpl
        this.state.page = 0
        this.renderRight()
        this.refreshPreview()
      } else if (a.parentNode.dataset && a.parentNode.dataset.seg) {
        const name = a.parentNode.dataset.seg
        this.state[name] = a.dataset.v
        a.parentNode.querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a))
        if (name === 'format') { this.renderRight(); this.resetFilename(); this.updateFolder() }
        if (this.isMedia()) { this.stage.innerHTML = this.mediaNoteHtml(); return }
        this.refreshPreview()
      } else if (a.dataset.page) {
        const n = this.pages || 1
        this.state.page = (this.state.page + Number(a.dataset.page) + n) % n
        this.refreshPreview()
      } else if (a.classList.contains('ex__run')) {
        const it = this.currentItem()
        const media = this.isMedia() ? this.media().opts : undefined
        this.lastRun = { action: it.action, opts: media }
        this.opts.actions[it.action](media)
      } else if (a.classList.contains('ex__change')) {
        const file = remote.dialog.showSaveDialogSync({
          defaultPath: path.join(this.dir(), this.state.filename),
          filters: [{ name: this.isCsv() ? 'CSV' : 'PDF', extensions: [this.ext().slice(1)] }]
        })
        if (file) {
          this.customDir = path.dirname(file)
          this.state.filename = path.basename(file)
          this.updateFolder()
        }
      } else if (a.classList.contains('ex__print')) {
        this.print()
      } else if (a.classList.contains('ex__primary') && !a.classList.contains('ex__run')) {
        this.exportFile()
      }
    })
    // board in the preview: menu for the display of its camera move
    this.el.addEventListener('mousedown', e => {
      if (this.menu && !this.menu.contains(e.target)) this.closeMenu()
      const hot = e.target.closest && e.target.closest('.ex__hot')
      if (hot && e.button === 0) { e.preventDefault(); this.openMenu(hot, e) }
    })
    this.el.addEventListener('change', e => {
      const t = e.target
      if (t.dataset && t.dataset.opt) {
        this.state[t.dataset.opt] = t.checked
        this.refreshPreview()
      } else if (t.classList.contains('ex__open')) {
        this.state.openWhenDone = t.checked
      } else if (t.classList.contains('ex__filename')) {
        this.state.filename = t.value
      }
    })
    this.el.addEventListener('input', e => {
      const t = e.target
      if (t.dataset && t.dataset.text) {
        this.state[t.dataset.text] = t.value
        this.refreshPreview()
      } else if (t.dataset && t.dataset.num) {
        this.state[t.dataset.num] = Math.max(1, Math.min(8, Number(t.value) || 1))
        this.state.page = 0
        const grid = this.el.querySelector('[data-tpl="custom"] .ex__tpl-grid')
        if (grid) {
          const g = this.grid()
          grid.style.gridTemplateColumns = `repeat(${g[0]},1fr)`
          grid.innerHTML = '<i></i>'.repeat(g[0] * g[1])
        }
        this.refreshPreview()
      }
    })
    window.addEventListener('resize', () => { if (this.visible && this.currentItem().kind) this.refreshPreview() })
  },

  // redraw the preview (batched and one after another)
  refreshPreview () {
    if (!this.visible || !this.service || !this.currentItem().kind) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.drawPreview(), 120)
  },

  async drawPreview () {
    if (this.busy) { this.again = true; return }
    this.busy = true
    const pager = this.el.querySelector('.ex__pager')
    const s = this.state // outside try: the catch block below needs it for its message
    try {
      const kind = this.currentItem().kind
      if (this.isCsv()) {
        const { head, rows } = this.service.csvPreview(this.project)
        pager.style.display = 'none'
        this.stage.innerHTML = `<div class="ex__csv"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
        this.el.querySelector('.ex__info').textContent = `Preview · CSV · ${rows.length} rows`
        return
      }
      pager.style.display = 'flex'
      const cfg = this.config()
      this.pages = this.service.pageCount(this.project, kind, cfg)
      s.page = Math.min(s.page, this.pages - 1)
      const r = this.stage.getBoundingClientRect()
      const canvas = await this.service.renderPage(this.project, kind, cfg, s.page, Math.max(200, r.width - 48), Math.max(150, r.height - 32))
      // switched to video/GIF/images while rendering: do not draw over that entry
      if (!this.currentItem().kind) { pager.style.display = 'none'; return }
      this.closeMenu()
      this.stage.innerHTML = ''
      const wrap = document.createElement('div')
      wrap.className = 'ex__canvas'
      wrap.appendChild(canvas)
      // camera moves: clickable areas over the boards (PDF points -> CSS pixels)
      if (kind === 'storyboard') {
        const k = parseFloat(canvas.style.width) / cfg.paperSize[0]
        for (const t of this.service.tileRects(this.project, cfg, s.page)) {
          if (!t.move) continue
          const d = document.createElement('div')
          d.className = 'ex__hot'
          d.dataset.uid = t.uid
          d.title = `Camera move: ${moveStyleLabel(t.style)}${t.hasSheet ? '' : ' (no preview yet)'} – click to change`
          Object.assign(d.style, { left: t.x * k + 'px', top: t.y * k + 'px', width: t.w * k + 'px', height: t.h * k + 'px' })
          wrap.appendChild(d)
        }
      }
      this.stage.appendChild(wrap)
      this.el.querySelector('.ex__info').textContent = `Preview · ${s.paper === 'a4' ? 'A4' : 'Letter'} ${s.orientation} · ${s.page + 1} of ${this.pages}`
      this.el.querySelector('.ex__page').textContent = `Page ${s.page + 1} of ${this.pages}`
    } catch (err) {
      console.error(err)
      log.error(`Export page: preview of page ${s.page + 1} failed`, err)
      this.stage.innerHTML = `<div class="ex__note"><b>Preview failed</b><p>${esc(err.message)}</p></div>`
    } finally {
      this.busy = false
      if (this.again) { this.again = false; this.drawPreview() }
    }
  },

  findBoard (uid) {
    for (const scene of this.project.scenes) {
      const board = (scene.data.boards || []).find(b => b.uid === uid)
      if (board) return { scene, board }
    }
    return null
  },

  openMenu (hot, e) {
    this.closeMenu()
    const found = this.findBoard(hot.dataset.uid)
    if (!found) return
    const cur = found.board.pdfMoveStyle
    this.menuUid = hot.dataset.uid
    const m = document.createElement('div')
    m.className = 'ex__menu'
    m.innerHTML = `<div class="ex__menu-cap">Show this camera move as</div>` +
      [['default', `Default (${moveStyleLabel(this.state.moveStyle)})`]].concat(MOVE_STYLES).map(([k, l]) =>
        `<a href="#" data-board-mv="${k}" class="${(cur || 'default') === k ? 'on' : ''}">${k === 'default' ? '' : `<span class="ex__mv-pic ex__mv--${k}"><i></i><i></i><i></i></span>`}${esc(l)}</a>`).join('')
    this.el.appendChild(m)
    const box = this.el.getBoundingClientRect()
    const x = Math.min(e.clientX - box.left, box.width - 220)
    const y = Math.min(e.clientY - box.top, box.height - 200)
    Object.assign(m.style, { left: x + 'px', top: y + 'px' })
    this.menu = m
  },

  closeMenu () {
    if (this.menu) this.menu.remove()
    this.menu = null
  },

  // per board choice: stored in the project (board.pdfMoveStyle), 'default' removes it
  setBoardStyle (uid, style) {
    this.closeMenu()
    const found = this.findBoard(uid)
    if (!found) return
    if (style === 'default') delete found.board.pdfMoveStyle
    else found.board.pdfMoveStyle = style
    if (this.opts.onBoardChanged) this.opts.onBoardChanged(found.scene, found.board)
    this.refreshPreview()
  },

  async exportFile () {
    const btn = this.el.querySelector('.ex__primary')
    btn.textContent = 'Exporting…'
    try {
      const ext = this.ext()
      let name = this.state.filename.trim() || `storyboard${ext}`
      if (!name.toLowerCase().endsWith(ext)) name += ext
      const file = path.join(this.dir(), name)
      if (this.isCsv()) {
        this.service.writeCsv(this.project, file)
      } else {
        const cfg = this.config()
        const kind = this.currentItem().kind
        const n = this.service.pageCount(this.project, kind, cfg)
        await this.service.writePdf(this.project, kind, cfg, file, [0, n - 1])
      }
      btn.textContent = 'Exported'
      this.lastFile = file
      if (this.state.openWhenDone) shell.openPath(file)
      else shell.showItemInFolder(file)
      this.resetFilename() // next version
      this.updateFolder()
    } catch (err) {
      console.error(err)
      log.error('Export page: export failed', err)
      btn.textContent = 'Export failed'
      this.lastError = err
    }
    setTimeout(() => { const b = this.el.querySelector('.ex__primary'); if (b) b.textContent = this.isCsv() ? 'Export CSV' : 'Export PDF' }, 2500)
  },

  // Prints the PDF (shot list as CSV: the PDF of the table)
  async print () {
    try {
      this.lastPrint = await this.service.printPdf(this.project, this.currentItem().kind, this.config())
    } catch (err) {
      console.error(err)
      log.error('Export page: printing failed', err)
      this.lastError = err
    }
  }
}

module.exports = ExportPage
