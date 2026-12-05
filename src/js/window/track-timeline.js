// Timeline with tracks: ruler, playhead, V1 boards, CAM, DIA, A1.
// Plain DOM, no dependency on etch. Data comes from boardData (board.time/duration/dialogue/cameraMove/audio).
// Drag duration: right edge of a V1 clip -> onSetDuration(index, ms).
// Drag playhead (ruler / red line) -> onSeek(ms); drag V1 clips -> onMoveBoards(position);
// Click CAM clip -> menu -> onSetCameraMove(indices, type); double-click DIA -> onSetDialogue(index, text).
//
// Drawing layers (moving boards, shared/draw-layers.js): group track "Drawing" below V1, one lane per layer position.
// Tabs above the tracks: a kind of track (KINDS) moves to its own tab from a threshold of tracks (default 4);
// state per project in boardData.timelineTabs via getTabState/onSetTabState.
const CameraMove = require('../shared/camera-move')
const CameraMoveView = require('./camera-move-view')
const DrawLayers = require('../shared/draw-layers')
const Transitions = require('../shared/transitions')
const AudioPlan = require('../shared/audio-plan')

const ROW = { ruler: 24, v1: 60, cam: 22, dia: 22, a1: 44 }
const V1_IN_TAB = 30 // boards row inside a track tab (orientation only)
// Track height (Paket 3): one factor for CAM, DIA, the drawing lanes and A1, slider in the transport bar.
// Replaces the S/M/L buttons; an old S/M/L choice becomes the start value.
const BASE_H = { cam: 22, lane: 30 }
const TRACK_H = { min: 0.6, max: 2, legacy: { S: 0.7, M: 1, L: 1.45 } }
const SUMMARY_H = 22
// Kinds of tracks that can move to their own tab. Later: cameras, characters, FX.
const KINDS = { draw: { label: 'Drawing', short: 'DRW' } }
const DEFAULT_THRESHOLD = 4
const LANE_COLORS = ['#574b3e', '#4b5a45', '#5a4552', '#3f5560', '#5f5a3c', '#4a4a62', '#604640', '#3e5a55']
const EYE = '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M8 4C4.5 4 2 8 2 8s2.5 4 6 4 6-4 6-4-2.5-4-6-4zm0 6.5A2.5 2.5 0 1 1 8 5.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>'
const EYE_OFF = '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3 13L13 3" stroke="currentColor" stroke-width="1.2"/></svg>'
const MIN_DURATION = 100 // ms
const PAD_END = 80 // room for "+" at the end (px)
const DRAG_START = 5 // px, from here on a V1 click becomes a reorder
const MIN_PPM = 0.005, MAX_PPM = 0.5 // Zoom: Pixel pro ms

const tc = ms => {
  ms = Math.max(0, ms || 0)
  const m = Math.floor(ms / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const t = Math.floor((ms % 1000) / 100)
  const z = n => (n < 10 ? '0' : '') + n
  return `${z(m)}:${z(s)}.${t}`
}
const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// Step size for ruler labels, so that labels are >= 70px apart
const rulerStep = pxPerMs => {
  const steps = [100, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000, 120000, 300000]
  return steps.find(s => s * pxPerMs >= 70) || steps[steps.length - 1]
}

class TrackTimeline {
  // opts: see header comment
  constructor (opts) {
    this.opts = opts
    this.el = opts.el
    this.visible = true
    this.fit = true
    this.pxPerMs = 0.1
    this.drag = null // drag duration
    this.scrub = false // drag playhead
    this.scrubMs = null
    this.press = null // V1 click, becomes a reorder when moved
    this.reorder = null
    this.lastCurrent = -1
    this.tab = 'main' // open tab (view only, not saved)
    this.freshTab = null // tab created automatically, highlighted until opened
    this.startHere = null // { index, ms }: next drawing layer starts here (set by a scrub with the magnet off)
    this.ddrag = null // drag on a drawing clip (edge, fade, move)
    this.laneSel = new Set() // selected lane heads ('draw:0' …) for "New tab from selection"
    this.trackH = 1
    this.hiddenRows = new Set()
    this.collapsed = new Set()
    try {
      const th = Number(localStorage.getItem('sb.tt.trackH'))
      this.trackH = th >= TRACK_H.min && th <= TRACK_H.max ? th : (TRACK_H.legacy[localStorage.getItem('sb.tt.size')] || 1)
      this.hiddenRows = new Set(JSON.parse(localStorage.getItem('sb.tt.hidden') || '[]'))
      this.collapsed = new Set(JSON.parse(localStorage.getItem('sb.tt.collapsed') || '[]'))
    } catch (e) {}
    this.build()
    window.addEventListener('pointermove', e => this.onPointerMove(e))
    window.addEventListener('pointerup', e => this.onPointerUp(e))
    window.addEventListener('resize', () => { if (this.visible) { this.render(); this.fitSummary() } })
    // close menu/editor on a click outside (capture: before a new one opens)
    document.addEventListener('pointerdown', e => {
      if (this.menuEl && !this.menuEl.contains(e.target)) this.closeMenu()
      // the move pop-up stays while painting; a click in the timeline (or Esc) closes it
      if (this.popEl && !this.popEl.contains(e.target) && this.el.contains(e.target)) this.closePop()
    }, true)
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return
      if (this.menuEl) this.closeMenu()
      if (this.popEl) this.closePop()
      if (this.startHere) this.clearStartHere()
    })
    const tick = () => { this.movePlayhead(); this.autoScroll(); this.checkStartHere(); this.raf = requestAnimationFrame(tick) }
    this.raf = requestAnimationFrame(tick)
  }

  build () {
    this.el.classList.add('tt')
    this.el.innerHTML = `
      <div class="tt__grip" data-tip="Timeline height" data-tip-text="Drag to make the timeline taller or lower." data-tip-place="top"></div>
      <div class="tt__bar">
        <div class="tt__tabs"></div>
        <div class="tt__tools">
          <a href="#" data-tracklist data-tip="Tracks" data-tip-text="Shows or hides single tracks." data-tip-place="top">Tracks</a>
        </div>
      </div>
      <div class="tt__body">
        <div class="tt__heads"></div>
        <div class="tt__scroll"><div class="tt__content">
          <div class="tt__rows"></div>
          <div class="tt__drop" style="display:none"></div>
          <div class="tt__playhead"><div class="tt__playhead-flag"></div></div>
        </div></div>
      </div>`
    this.scrollEl = this.el.querySelector('.tt__scroll')
    this.contentEl = this.el.querySelector('.tt__content')
    this.headsEl = this.el.querySelector('.tt__heads')
    this.rowsEl = this.el.querySelector('.tt__rows')
    this.tabsEl = this.el.querySelector('.tt__tabs')
    this.rows = {}
    this.playheadEl = this.el.querySelector('.tt__playhead')
    this.dropEl = this.el.querySelector('.tt__drop')
    try {
      const h = Number(localStorage.getItem('sb.tt.h'))
      if (h >= 120) this.el.style.height = h + 'px'
    } catch (e) {}
    this.el.querySelector('.tt__grip').addEventListener('pointerdown', e => {
      e.preventDefault()
      this.hdrag = { y0: e.clientY, h0: this.el.getBoundingClientRect().height }
      document.body.classList.add('tt-hresizing')
    })
    this.el.querySelector('.tt__bar').addEventListener('pointerdown', e => this.onBarDown(e))
    this.el.querySelector('.tt__bar').addEventListener('contextmenu', e => this.onBarContext(e))
    this.headsEl.addEventListener('pointerdown', e => this.onHeadDown(e))
    this.headsEl.addEventListener('contextmenu', e => this.onHeadContext(e))
    this.contentEl.addEventListener('contextmenu', e => this.onContentContext(e))
    // vertical scrolling (Paket 3): the track area scrolls itself, the track heads follow. Before, .tt__body scrolled
    // and the track area (overflow-y hidden, only as tall as the window) cut off the lower tracks.
    this.scrollEl.addEventListener('scroll', () => {
      this.headsEl.style.transform = this.scrollEl.scrollTop ? `translateY(${-this.scrollEl.scrollTop}px)` : ''
      this.placeOpenButtons()
    })
    this.headsEl.addEventListener('wheel', e => { this.scrollEl.scrollTop += e.deltaY }, { passive: true })

    // Timecode, summary + zoom in the transport bar
    const tr = this.opts.transportEl
    this.timecodeEl = document.createElement('div')
    this.timecodeEl.id = 'tt-timecode'
    tr.appendChild(this.timecodeEl)
    // explain the space bar visibly
    this.keyHintEl = document.createElement('div')
    this.keyHintEl.id = 'tt-keyhint'
    this.keyHintEl.innerHTML = '<kbd>Space</kbd> play / pause'
    this.keyHintEl.title = 'Space bar starts and stops playback. Drag in the ruler to scrub; the magnet on the right decides whether the playhead snaps to the board start.'
    tr.appendChild(this.keyHintEl)
    this.summaryEl = document.createElement('div')
    this.summaryEl.id = 'tt-summary'
    tr.appendChild(this.summaryEl)
    this.zoomEl = document.createElement('div')
    this.zoomEl.id = 'tt-zoom'
    // Magnet on = playhead snaps to the board start, durations in 0.1 s; off = stays in place, durations in frames
    this.magnet = true
    try { this.magnet = localStorage.getItem('sb.tt.magnet') !== 'off' } catch (e) {}
    this.zoomEl.innerHTML = '<span class="tt-th" data-tip="Track height" data-tip-text="Height of the camera, dialogue, drawing and audio tracks. Double-click resets it." data-tip-place="top">' +
      '<svg viewBox="0 0 14 12" width="14" height="12"><path d="M2 2.5H12M2 5H12M2 7.5H12M2 10H12" stroke="currentColor" stroke-width="1"/></svg>' +
      `<input type="range" class="tt-th__r" data-th min="${TRACK_H.min * 100}" max="${TRACK_H.max * 100}" step="5" value="${Math.round(this.trackH * 100)}">` +
      '<svg viewBox="0 0 14 12" width="14" height="12"><rect x="2" y="1.5" width="10" height="3.5" rx="1" fill="currentColor"/><rect x="2" y="7" width="10" height="3.5" rx="1" fill="currentColor"/></svg></span>' +
      '<a href="#" data-m class="tt-magnet' + (this.magnet ? ' on' : '') + '" data-tip="Snap" data-tip-text="On: the playhead jumps to the board start, durations snap to 0.1 s (Shift: 1 s). Off: durations snap to single frames." data-tip-place="top">' +
      '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 2v6a5 5 0 0 0 10 0V2h-3v6a2 2 0 0 1-4 0V2z" fill="currentColor"/></svg></a>' +
      '<a href="#" data-z="out" data-tip="Zoom out" data-tip-text="Shows more time in the timeline." data-tip-place="top">−</a>' +
      '<a href="#" data-z="fit" class="on" data-tip="Fit" data-tip-text="Fits the whole scene into the timeline." data-tip-place="top">Fit</a>' +
      '<a href="#" data-z="in" data-tip="Zoom in" data-tip-text="Shows less time, bigger." data-tip-place="top">+</a>'
    tr.appendChild(this.zoomEl)
    this.thEl = this.zoomEl.querySelector('[data-th]')
    this.thFill()
    this.thEl.addEventListener('input', () => this.setTrackH(Number(this.thEl.value) / 100))
    this.thEl.addEventListener('dblclick', () => this.setTrackH(1)) // double-click = default height
    this.thEl.addEventListener('keydown', e => e.stopPropagation()) // arrow keys move the slider, not the board
    this.zoomEl.addEventListener('pointerdown', e => {
      if (e.target.closest('[data-m]')) {
        e.preventDefault()
        this.magnet = !this.magnet
        try { localStorage.setItem('sb.tt.magnet', this.magnet ? 'on' : 'off') } catch (err) {}
        this.zoomEl.querySelector('[data-m]').classList.toggle('on', this.magnet)
        if (this.magnet) this.free = null
        this.movePlayhead()
        return
      }
      if (e.target.closest('[data-th]')) return // the slider handles itself
      const a = e.target.closest('[data-z]')
      if (!a) return
      e.preventDefault()
      this.zoom(a.dataset.z)
    })

    this.contentEl.addEventListener('pointerdown', e => this.onPointerDown(e))
    this.contentEl.addEventListener('dblclick', e => this.onDoubleClick(e))

    // Narrow stage column: drop the summary, then the space hint, then stop centering the play buttons
    // (classes tt-eng1..3 on the transport bar). Decoupled via rAF, like setupKopfFit (ResizeObserver loop).
    let fitQueued = false
    const queueFit = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; this.fitTransport() }) }
    this.queueFit = queueFit
    if (window.ResizeObserver) new ResizeObserver(queueFit).observe(tr)
    queueFit()
  }

  // true = the transport bar has no overlaps at the current stage
  transportFits () {
    const tr = this.opts.transportEl
    const icons = tr.querySelector('#icons')
    if (!icons) return tr.scrollWidth <= tr.clientWidth
    const box = tr.getBoundingClientRect()
    const r = el => (el && el.offsetParent) ? el.getBoundingClientRect() : null
    const tc = r(this.timecodeEl), kh = r(this.keyHintEl), su = r(this.summaryEl), zo = r(this.zoomEl), ic = r(icons)
    if (tr.scrollWidth > tr.clientWidth + 1 || (zo && zo.right > box.right - 4)) return false
    if (!ic) return true
    const gap = 10
    if (getComputedStyle(icons).position === 'absolute') {
      const leftEnd = Math.max(tc ? tc.right : 0, kh ? kh.right : 0)
      const rightStart = Math.min(su ? su.left : Infinity, zo ? zo.left : Infinity)
      return leftEnd + gap <= ic.left && ic.right + gap <= rightStart
    }
    return true
  }

  fitTransport () {
    const tr = this.opts.transportEl
    if (!tr || !tr.offsetParent) return
    tr.classList.remove('tt-eng1', 'tt-eng2', 'tt-eng3')
    for (let i = 1; i <= 3 && !this.transportFits(); i++) tr.classList.add('tt-eng' + i)
  }

  setVisible (v) {
    this.visible = v
    this.el.style.display = v ? 'flex' : 'none'
    this.timecodeEl.style.display = v ? 'block' : 'none'
    this.summaryEl.style.display = v ? 'block' : 'none'
    this.keyHintEl.style.display = v ? 'block' : 'none'
    this.zoomEl.style.display = v ? 'flex' : 'none'
    if (v && this.queueFit) this.queueFit()
    if (!v) this.closeMenu()
    if (v) this.render()
  }

  // Layout preset Edit: taller boards and audio tracks (the image keeps its aspect ratio)
  setTall (tall) {
    ROW.v1 = tall ? 120 : 60
    ROW.a1 = tall ? 72 : 44
    this.sig = null
    if (this.visible) this.render()
  }

  // the board/scene/camera summary hides when the transport buttons (centred, absolute) would cover it, e.g. in narrow windows
  fitSummary () {
    const el = this.summaryEl, ic = el && el.parentNode && el.parentNode.querySelector('#icons')
    if (!ic || el.style.display === 'none') return
    el.style.visibility = ''
    if (el.getBoundingClientRect().left < ic.getBoundingClientRect().right + 8) el.style.visibility = 'hidden'
  }

  // heights of the scalable tracks for the current track height factor
  sizes () {
    const f = this.trackH
    return { cam: Math.round(BASE_H.cam * f), lane: Math.round(BASE_H.lane * f), a1: Math.round(ROW.a1 * f) }
  }

  setTrackH (f) {
    f = Math.max(TRACK_H.min, Math.min(TRACK_H.max, Math.round(f * 100) / 100))
    if (f === this.trackH) return
    this.trackH = f
    if (this.thEl && Number(this.thEl.value) !== Math.round(f * 100)) this.thEl.value = Math.round(f * 100)
    this.thFill()
    try { localStorage.setItem('sb.tt.trackH', String(f)) } catch (e) {}
    this.sig = null
    if (this.visible) this.render()
  }

  thFill () {
    if (!this.thEl) return
    const v = (Number(this.thEl.value) - TRACK_H.min * 100) / ((TRACK_H.max - TRACK_H.min) * 100)
    this.thEl.style.setProperty('--fill', Math.round(v * 100) + '%')
  }

  // Zoom around the middle of the visible time
  zoom (dir) {
    const centerMs = (this.scrollEl.scrollLeft + this.scrollEl.clientWidth / 2) / this.pxPerMs
    if (dir === 'fit') { this.fit = true } else {
      this.fit = false
      this.pxPerMs *= dir === 'in' ? 1.25 : 0.8
      this.pxPerMs = Math.min(MAX_PPM, Math.max(MIN_PPM, this.pxPerMs))
    }
    this.render()
    this.scrollEl.scrollLeft = this.fit ? 0 : Math.max(0, centerMs * this.pxPerMs - this.scrollEl.clientWidth / 2)
  }

  totalMs () {
    const scene = this.opts.getScene()
    if (!scene || !scene.boards.length) return 0
    const last = scene.boards[scene.boards.length - 1]
    return (last.time || 0) + this.durationOf(last)
  }
  durationOf (board) {
    const scene = this.opts.getScene()
    return board.duration != null ? Number(board.duration) : Number(scene.defaultBoardTiming || this.opts.defaultTiming())
  }

  // Number of distinct Shot Generator cameras: per board the active camera (sg.data.activeCamera, otherwise the first camera),
  // counted by camera ID. Boards without Shot Generator data don't count.
  cameraCount () {
    const ids = new Set()
    for (const b of this.opts.getScene().boards) {
      const objs = b.sg && b.sg.data && b.sg.data.sceneObjects
      if (!objs) continue
      const cams = Object.values(objs).filter(o => o && o.type === 'camera')
      if (!cams.length) continue
      const active = cams.find(c => c.id === b.sg.data.activeCamera) || cams[0]
      ids.add(active.id || active.displayName)
    }
    return ids.size
  }

  signature (scene) {
    return JSON.stringify([
      scene.aspectRatio, this.pxPerMs, this.scrollEl.clientWidth, this.opts.getSceneLabel(), this.opts.getSceneCount(), this.opts.getNextSceneLabel && this.opts.getNextSceneLabel(),
      scene.boards.map(b => [b.uid, b.time, b.duration, b.dialogue, b.cameraMove, b.transitionOut, b.transitionIn, b.audio && [b.audio.filename, b.audio.duration, b.audio.fadeIn, b.audio.fadeOut, b.audio.lead], b.audioOut, b.shot, this.opts.getThumbSrc(b), b.sg && b.sg.data && b.sg.data.activeCamera,
        b.drawLayers, this.isMoving(b), this.opts.getLayerSrc && DrawLayers.drawLayersOf(b).map(dl => this.opts.getLayerSrc(b, dl.layer))]),
      this.tab, this.tabState(), this.trackH, [...this.hiddenRows], [...this.collapsed], [...this.laneSel], this.startHere, this.freshTab,
      this.opts.getActiveDrawLayer && this.opts.getActiveDrawLayer(), ROW.v1, ROW.a1, this.opts.getCurrentIndex()
    ])
  }

  selectionSet () {
    const s = this.opts.getSelections ? this.opts.getSelections() : null
    return s || new Set()
  }

  markSelection () {
    const cur = this.opts.getCurrentIndex()
    const sels = this.selectionSet()
    this.rows.v1.querySelectorAll('.tt__clip--board').forEach(c => {
      const i = Number(c.dataset.index)
      c.classList.toggle('sel', i === cur)
      c.classList.toggle('msel', i !== cur && sels.has(i))
    })
  }

  // Only rebuild when the data changed; otherwise just update the selection (e.g. during playback)
  refresh () {
    if (!this.visible) return
    const scene = this.opts.getScene()
    if (!scene) return
    if (this.signature(scene) !== this.sig) this.render()
    else this.markSelection()
    this.ensureCurrentVisible()
  }

  // At a fixed zoom: keep the current board in the visible area
  ensureCurrentVisible () {
    const cur = this.opts.getCurrentIndex()
    if (cur === this.lastCurrent) return
    this.lastCurrent = cur
    if (this.fit || this.scrub || this.reorder) return
    const b = this.opts.getScene().boards[cur]
    if (!b) return
    const l = (b.time || 0) * this.pxPerMs
    const r = l + this.durationOf(b) * this.pxPerMs
    const sc = this.scrollEl
    if (l < sc.scrollLeft) sc.scrollLeft = Math.max(0, l - 20)
    else if (r > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = Math.min(r - sc.clientWidth + 40, l - 20)
  }

  // "Pan without cut" chain from board i: indices of the boards with pan-next, end = board where the chain ends
  chainFrom (i) {
    const boards = this.opts.getScene().boards
    const pans = []
    let end = i
    while (end < boards.length && boards[end].cameraMove && boards[end].cameraMove.type === 'pan-next') {
      pans.push(end)
      if (end === boards.length - 1) break
      end++
    }
    return { pans, end }
  }

  render () {
    if (!this.visible) return
    const scene = this.opts.getScene()
    if (!scene) return
    const total = Math.max(1, this.totalMs())
    const avail = this.scrollEl.clientWidth || 800
    // The next scene's marker sits after the end in the ruler and needs more room than the "+"
    const nextLabel = this.opts.getNextSceneLabel ? this.opts.getNextSceneLabel() : null
    const padEnd = nextLabel ? Math.max(PAD_END, 40 + Math.min(220, nextLabel.length * 6.5)) : PAD_END
    if (this.fit) this.pxPerMs = Math.max(MIN_PPM, Math.min(MAX_PPM, (avail - padEnd - 8) / total))
    const ppm = this.pxPerMs
    const width = Math.max(avail, Math.ceil(total * ppm) + padEnd + 8)
    this.contentEl.style.width = width + 'px'
    this.zoomEl.querySelector('[data-z="fit"]').classList.toggle('on', this.fit)
    const cur = this.opts.getCurrentIndex()
    this.lastCurrent = cur
    this.autoMove(scene)
    this.sig = this.signature(scene)
    this.renderTabs(scene)
    this.buildRows(scene)

    // Ruler: ticks + scene markers (marker of the current scene at the start; covers the ticks below it)
    const step = rulerStep(ppm)
    let ticks = ''
    for (let t = 0; t <= total; t += step) {
      ticks += `<div class="tt__tick" style="left:${Math.round(t * ppm)}px"><span>${tc(t)}</span></div>`
    }
    const label = this.opts.getSceneLabel()
    if (label) ticks += `<div class="tt__scene" title="${esc(label)}">${esc(label)}</div>`
    // Scene boundary at the end: next scene, a click switches there
    if (nextLabel) ticks += `<div class="tt__scene tt__scene--next" style="left:${Math.round(total * ppm) + 4}px" title="Go to ${esc(nextLabel)}">${esc(nextLabel)} ›</div>`
    // Transition diamonds at every edge (start, each cut, end): hollow = hard cut, filled = transition
    for (let k = 0; k <= scene.boards.length; k++) {
      const x = k < scene.boards.length ? (scene.boards[k].time || 0) * ppm : total * ppm
      const t = this.transitionAtEdge(scene.boards, k)
      const chain = k > 0 && k < scene.boards.length && Transitions.isChainCut(scene.boards, k - 1)
      const title = chain ? 'Camera chain without a cut – no transition here' : (t ? Transitions.listLabel(t) + ' – click to change' : 'Cut – click to set a transition')
      ticks += `<div class="tt__dmd${t ? ' on' : ''}${chain ? ' chain' : ''}${this.trEdge === k && this.menuEl ? ' sel' : ''}" data-edge="${k}" style="left:${Math.round(x)}px" title="${esc(title)}"></div>`
    }
    this.rows.ruler.innerHTML = ticks
    const mark = this.rows.ruler.querySelector('.tt__scene')
    if (mark) {
      const mw = mark.offsetWidth
      this.rows.ruler.querySelectorAll('.tt__tick').forEach(t => { if (parseInt(t.style.left, 10) < mw + 4) t.firstChild.style.visibility = 'hidden' })
    }

    // V1 Boards
    const sels = this.selectionSet()
    let v1 = ''
    scene.boards.forEach((b, i) => {
      const left = Math.round((b.time || 0) * ppm)
      const w = Math.max(4, Math.round(this.durationOf(b) * ppm) - 2)
      const src = this.opts.getThumbSrc(b)
      const thumbW = Math.min(w, Math.round((this.v1H - 2) * (scene.aspectRatio || 1.78)))
      v1 += `<div class="tt__clip tt__clip--board${i === cur ? ' sel' : (sels.has(i) ? ' msel' : '')}" data-index="${i}" style="left:${left}px;width:${w}px">` +
        (src ? `<img draggable="false" src="${esc(src)}" style="width:${thumbW}px">` : `<div class="tt__noimg" style="width:${thumbW}px"></div>`) +
        (w - thumbW > 34 && this.v1H >= 40 ? `<div class="tt__label"><b>${esc(b.shot)}</b><span>${(this.durationOf(b) / 1000).toFixed(1)}s</span></div>` : '') +
        (i > 0 ? `<div class="tt__handle tt__handle--start" data-handle="${i}" data-edge="start" title="Drag to move the cut: this board starts earlier or later, the board before gets shorter or longer"></div>` : '') +
        `<div class="tt__handle" data-handle="${i}" title="Drag to change duration (magnet on: 0.1 s steps, Shift 1 s)"></div></div>`
    })
    const endLeft = Math.round(total * ppm) + 4
    v1 += `<div class="tt__add" style="left:${endLeft}px" data-tip="New board" data-tip-text="Adds an empty board at the end of the scene." data-tip-place="top">+</div>`
    // Transition boxes, centered on the cut, as wide as the (clamped) duration
    Transitions.windows(scene.boards, b => this.durationOf(b)).forEach(win => {
      const edge = win.type === 'fadeIn' ? 0 : win.a + 1
      const info = Transitions.typeInfo(win.type)
      const l = Math.round(win.from * ppm), w = Math.max(6, Math.round((win.to - win.from) * ppm))
      const dark = win.type === 'fadeBlack' || win.type === 'fadeIn' || win.type === 'fadeOut'
      const label = win.type === 'wipe' ? 'Wipe ' + (win.dir || 'left') : info.label
      v1 += `<div class="tt__tx${dark ? ' dark' : ''}${win.type === 'fadeWhite' ? ' white' : ''}" data-edge="${edge}" style="left:${l}px;width:${w}px" title="${esc(label)} ${Transitions.fmtSeconds(win.to - win.from)}">${w > 40 ? `<span>${esc(label)}</span>` : ''}</div>`
    })
    this.rows.v1.innerHTML = v1

    // CAM: camera move per board, "pan without cut" as one clip across the whole chain (2 or more boards)
    let cam = ''
    const boards = scene.boards
    for (let i = 0; i < boards.length; i++) {
      const mv = boards[i].cameraMove
      if (!mv || !mv.type || mv.type === 'static') continue
      if (mv.type === 'pan-next') {
        const { end } = this.chainFrom(i)
        const text = end === i
          ? `Pan · no cut ${boards[i].shot}`
          : `Pan · no cut ${boards[i].shot} → ${boards[end].shot}`
        cam += this.clip('cam', boards[i].time, boards[end].time + this.durationOf(boards[end]), text, i, 'tt__clip--chain')
        i = end // the chain is consumed
        continue
      }
      const m = CameraMove.MOVES.find(m => m.key === mv.type)
      cam += this.clip('cam', boards[i].time, boards[i].time + this.durationOf(boards[i]), m ? m.label : mv.type, i)
    }
    if (this.rows.cam) this.rows.cam.innerHTML = cam

    // DIA
    let dia = ''
    boards.forEach((b, i) => {
      if (!b.dialogue || !b.dialogue.trim()) return
      dia += this.clip('dia', b.time, b.time + this.durationOf(b), b.dialogue.trim(), i)
    })
    if (this.rows.dia) this.rows.dia.innerHTML = dia

    // A1: sounds from the audio plan (fades, crossfades, J-cuts; Paket 3)
    if (this.rows.a1) {
      const plan = AudioPlan.plan(boards, b => this.durationOf(b))
      let a1 = plan.map(e => this.audioClip(e)).join('')
      // crossfade / J-cut boxes at the cuts (click = menu)
      for (let k = 1; k < boards.length; k++) {
        const cut = boards[k].time || 0
        const xf = AudioPlan.crossfadeAt(boards[k - 1])
        if (xf) a1 += this.audioCutBox(k, 'crossfade', cut - xf / 2, cut + xf / 2, xf)
        const lead = boards[k].audio && Number(boards[k].audio.lead) > 0 ? Math.min(Number(boards[k].audio.lead), cut) : 0
        if (lead && !xf) a1 += this.audioCutBox(k, 'jcut', cut - lead, cut, lead)
      }
      this.rows.a1.innerHTML = a1
      this.rows.a1.querySelectorAll('canvas[data-audio]').forEach(c => this.drawWave(c))
    }

    this.renderDraw(scene)
    if (this.promptTab) { const id = this.promptTab; this.promptTab = null; setTimeout(() => this.openMovePrompt(id), 0) }

    this.summaryEl.textContent = `${boards.length} ${boards.length === 1 ? 'board' : 'boards'} · ${this.opts.getSceneCount()} ${this.opts.getSceneCount() === 1 ? 'scene' : 'scenes'} · ${this.cameraCount()} ${this.cameraCount() === 1 ? 'camera' : 'cameras'}`
    this.fitSummary()
    this.updateReadout()
    this.movePlayhead()
  }

  clip (kind, from, to, text, index, extra) {
    const ppm = this.pxPerMs
    return `<div class="tt__clip tt__clip--${kind}${extra ? ' ' + extra : ''}" data-index="${index}" style="left:${Math.round(from * ppm)}px;width:${Math.max(4, Math.round((to - from) * ppm) - 2)}px" title="${esc(text)}"><span>${esc(text)}</span></div>`
  }

  // A1 clip of one audio plan entry: waveform over the whole file (cut off by the clip), fade curves, fade handles on hover
  audioClip (e) {
    const ppm = this.pxPerMs
    const left = Math.round(e.start * ppm)
    const w = Math.max(4, Math.round((e.end - e.start) * ppm))
    const waveW = Math.max(4, Math.round(e.length * ppm))
    const fiW = Math.round(e.fadeIn * ppm), foW = Math.round(e.fadeOut * ppm)
    const s = ms => (Math.round(ms / 100) / 10).toFixed(1) + ' s'
    const tip = `Sound ${s(e.end - e.start)}` + (e.fadeIn ? ` · fade in ${s(e.fadeIn)}` : '') + (e.fadeOut ? ` · fade out ${s(e.fadeOut)}` : '') +
      '. Drag the small corners at the top for a fade in / fade out.'
    return `<div class="tt__clip tt__clip--aud" data-index="${e.index}" style="left:${left}px;width:${w}px" title="${esc(tip)}">` +
      `<canvas width="${waveW}" height="${this.sizes().a1 - 4}" data-audio="${esc(e.filename)}"></canvas>` +
      (fiW > 0 ? `<svg class="tt__fadeov" style="left:0;width:${fiW}px" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 0H10L0 10z"/><path class="ln" d="M0 10L10 0"/></svg>` : '') +
      (foW > 0 ? `<svg class="tt__fadeov" style="right:0;width:${foW}px" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 0H10V10z"/><path class="ln" d="M0 0L10 10"/></svg>` : '') +
      `<div class="tt__fg tt__fg--aud" data-afade="in" style="left:${fiW}px" title="Drag for a fade in"></div>` +
      `<div class="tt__fg tt__fg--aud tt__fg--out" data-afade="out" style="right:${foW}px" title="Drag for a fade out"></div></div>`
  }

  audioCutBox (k, type, from, to, ms) {
    const ppm = this.pxPerMs
    const l = Math.round(from * ppm), w = Math.max(6, Math.round((to - from) * ppm))
    const label = AudioPlan.label(type, ms)
    return `<div class="tt__axf${type === 'jcut' ? ' tt__axf--j' : ''}" data-acut="${k}" data-atype="${type}" style="left:${l}px;width:${w}px" title="${esc(label)} – click to change">` +
      (w > 56 ? `<span>${esc(type === 'jcut' ? 'J-cut' : 'Crossfade')}</span>` : '') + '</div>'
  }

  onAudioDown (e) {
    const box = e.target.closest('[data-acut]')
    if (box) {
      e.preventDefault()
      e.stopPropagation()
      this.openAudioCutMenu(Number(box.dataset.acut), box.dataset.atype, box)
      return true
    }
    const fg = e.target.closest('[data-afade]')
    if (!fg) return false
    const clip = fg.parentNode
    const index = Number(clip.dataset.index)
    const boards = this.opts.getScene().boards
    const entry = AudioPlan.plan(boards, b => this.durationOf(b)).find(x => x.index === index)
    if (!entry) return false
    e.preventDefault()
    e.stopPropagation()
    this.adrag = { index, mode: fg.dataset.afade, x0: e.clientX, entry, clip, fi0: entry.fadeIn, fo0: entry.fadeOut, fi: entry.fadeIn, fo: entry.fadeOut, moved: false }
    document.body.classList.add('tt-resizing')
    return true
  }

  moveAudioDrag (e) {
    const g = this.adrag
    if (Math.abs(e.clientX - g.x0) > 2) g.moved = true
    if (!g.moved) return
    const fps = this.opts.getScene().fps || 24
    const snap = this.magnet ? (e.shiftKey ? 1000 : 100) : 1000 / fps
    const q = v => Math.round(Math.round(v / snap) * snap)
    const len = g.entry.end - g.entry.start
    const delta = (e.clientX - g.x0) / this.pxPerMs
    if (g.mode === 'in') g.fi = Math.max(0, Math.min(len - g.fo, q(g.fi0 + delta)))
    else g.fo = Math.max(0, Math.min(len - g.fi, q(g.fo0 - delta)))
    const tmp = document.createElement('div')
    tmp.innerHTML = this.audioClip({ ...g.entry, fadeIn: g.fi, fadeOut: g.fo })
    const n = tmp.firstChild
    n.querySelector(`[data-afade="${g.mode}"]`).classList.add('active')
    g.clip.replaceWith(n)
    g.clip = n
    this.drawWave(n.querySelector('canvas'))
    const l = this.dragTipEl || (this.dragTipEl = document.createElement('div'))
    l.className = 'tt__atip'
    l.textContent = (g.mode === 'in' ? 'Fade in ' : 'Fade out ') + ((g.mode === 'in' ? g.fi : g.fo) / 1000).toFixed(this.magnet ? 1 : 2) + ' s'
    n.appendChild(l)
  }

  finishAudioDrag () {
    const g = this.adrag
    this.adrag = null
    document.body.classList.remove('tt-resizing')
    if (!g.moved || (g.fi === g.fi0 && g.fo === g.fo0)) { this.sig = null; this.render(); return }
    const change = g.mode === 'in' ? { fadeIn: g.fi > 0 ? g.fi : null } : { fadeOut: g.fo > 0 ? g.fo : null }
    this.opts.onSetAudio && this.opts.onSetAudio(g.index, change, g.mode === 'in' ? 'Audio: fade in' : 'Audio: fade out')
  }

  openAudioCutMenu (k, type, anchorEl) {
    const boards = this.opts.getScene().boards
    const cur = type === 'jcut' ? Number(boards[k].audio && boards[k].audio.lead) || 0 : AudioPlan.crossfadeAt(boards[k - 1])
    const name = i => (boards[i] && boards[i].shot) || String(i + 1)
    const set = ms => this.opts.onSetAudioCut && this.opts.onSetAudioCut(k, type, ms)
    const items = [{ title: `${type === 'jcut' ? 'J-cut' : 'Crossfade'} ${name(k - 1)} → ${name(k)}` }]
    ;[[250, '¼ s'], [500, '½ s'], [1000, '1 s'], [2000, '2 s']].forEach(([ms, l]) => items.push({ label: (type === 'jcut' ? 'Sound starts ' + l + ' early' : 'Duration ' + l), on: cur === ms, action: () => set(ms) }))
    items.push('-', { label: 'Remove', action: () => set(null) })
    const r = anchorEl.getBoundingClientRect()
    this.openMenu(items, { x: r.left, y: r.top, above: true })
  }

  // Waveform: min/max of the corresponding samples per pixel column (column width = duration * zoom, so time-accurate)
  drawWave (canvas) {
    try {
      const buf = this.opts.getAudioBuffer(canvas.dataset.audio)
      if (!buf) return
      const data = buf.getChannelData(0)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim() || '#999'
      const w = canvas.width, h = canvas.height, amp = h / 2
      const per = data.length / w
      const stride = Math.max(1, Math.floor(per / 64))
      for (let x = 0; x < w; x++) {
        const a = Math.floor(x * per), b = Math.min(data.length, Math.floor((x + 1) * per))
        let min = 1, max = -1
        for (let j = a; j < b; j += stride) {
          const d = data[j]
          if (d < min) min = d
          if (d > max) max = d
        }
        if (max < min) continue
        ctx.fillRect(x, (1 - max) * amp, 1, Math.max(1, (max - min) * amp))
      }
    } catch (e) { /* audio not loaded yet */ }
  }

  displayMs () {
    if (this.scrubMs != null) return this.scrubMs
    const base = this.opts.getPlayheadMs()
    // Magnet off: keep the free position as long as the board stays the same (playback/board change clears it)
    if (this.free) {
      const b = this.opts.getScene().boards[this.free.index]
      if (b && base === (b.time || 0) && this.indexAtMs(this.free.ms) === this.free.index) return this.free.ms
      this.free = null
    }
    return base
  }

  updateReadout () {
    this.timecodeEl.innerHTML = `${tc(this.displayMs())} <span>/ ${tc(this.totalMs())}</span>`
  }

  movePlayhead () {
    if (!this.visible) return
    const x = Math.round(this.displayMs() * this.pxPerMs)
    if (x !== this.lastX) {
      this.lastX = x
      this.playheadEl.style.left = x + 'px'
    }
    this.updateReadout()
  }

  /* ---------- Helpers ---------- */
  contentX (e) { return e.clientX - this.contentEl.getBoundingClientRect().left }
  msAt (e) { return Math.max(0, this.contentX(e) / this.pxPerMs) }
  // Board covering the time ms (past the end: last board)
  indexAtMs (ms) {
    const boards = this.opts.getScene().boards
    let index = 0
    boards.forEach((b, i) => { if ((b.time || 0) <= ms) index = i })
    return index
  }

  // Process seeks one after another (board change is async), only the last target counts
  seekTo (ms) {
    this.seekTarget = ms
    if (this.seekBusy) return
    this.seekBusy = true
    ;(async () => {
      while (this.seekTarget != null) {
        const m = this.seekTarget
        this.seekTarget = null
        try { await this.opts.onSeek(m) } catch (err) { console.error(err) }
      }
      this.seekBusy = false
    })()
  }

  /* ---------- Pointer ---------- */
  onPointerDown (e) {
    if (e.button != null && e.button !== 0) return
    this.press = null // a new click replaces an unfinished one (no pointerup arrived)
    const handle = e.target.closest('.tt__handle')
    if (handle) {
      const index = Number(handle.dataset.handle)
      const boards = this.opts.getScene().boards
      const board = boards[index]
      this.drag = { index, startX: e.clientX, dur0: this.durationOf(board), clip: handle.parentNode, dur: this.durationOf(board), handle }
      if (handle.dataset.edge === 'start') {
        const prevClip = this.rows.v1.querySelector(`.tt__clip--board[data-index="${index - 1}"]`)
        Object.assign(this.drag, { edge: 'start', prevDur0: this.durationOf(boards[index - 1]), prevDur: this.durationOf(boards[index - 1]), prevClip, left0: parseFloat(handle.parentNode.style.left) || 0 })
      }
      // The handle stays highlighted during the whole drag
      handle.classList.add('active')
      document.body.classList.add('tt-resizing')
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (this.onAudioDown(e)) return
    if (this.onDrawDown(e)) return
    if (e.target.closest('.tt__scene--next')) {
      e.preventDefault()
      this.opts.onNextScene && this.opts.onNextScene()
      return
    }
    if (e.target.closest('.tt__add')) {
      e.preventDefault()
      this.opts.onAdd()
      return
    }
    // Transition: diamond on the ruler or box on V1
    const trEl = e.target.closest('.tt__dmd, .tt__tx')
    if (trEl) {
      e.preventDefault()
      e.stopPropagation()
      this.openTransitionMenu(Number(trEl.dataset.edge), trEl, e)
      return
    }
    // Playhead: ruler, flag or the red line (+-3 px) in the tracks
    const inRuler = !!e.target.closest('.tt__ruler')
    const nearHead = Math.abs(this.contentX(e) - (this.lastX || 0)) <= 3
    if (inRuler || nearHead) {
      e.preventDefault()
      this.closeMenu()
      this.scrub = true
      this.scrubMs = this.clampMs(this.msAt(e))
      this.seekTo(this.scrubMs)
      return
    }
    const rowEl = e.target.closest('.tt__row')
    const clip = e.target.closest('.tt__clip')
    if (rowEl === this.rows.cam) {
      e.preventDefault()
      const index = clip && clip.dataset.index != null ? Number(clip.dataset.index) : this.indexAtMs(this.msAt(e))
      this.openCamMenu(index, clip || null, e)
      return
    }
    if (clip && clip.dataset.index != null) {
      const index = Number(clip.dataset.index)
      const shift = !!e.shiftKey
      this.selectPromise = Promise.resolve(this.opts.onSelect(index, { shift }))
      if (clip.classList.contains('tt__clip--board')) {
        e.preventDefault()
        this.press = { index, x: e.clientX, y: e.clientY }
      }
    }
  }

  clampMs (ms) { return Math.min(Math.max(0, ms), Math.max(0, this.totalMs() - 1)) }

  onPointerMove (e) {
    if (this.hdrag) {
      const h = Math.round(Math.max(120, Math.min(window.innerHeight * 0.75, this.hdrag.h0 - (e.clientY - this.hdrag.y0))))
      this.el.style.height = h + 'px'
      return
    }
    if (this.ddrag) { this.moveDrawDrag(e); return }
    if (this.adrag) { this.moveAudioDrag(e); return }
    if (this.scrub) {
      this.scrubMs = this.clampMs(this.msAt(e))
      this.pointerX = e.clientX
      this.seekTo(this.scrubMs)
      return
    }
    if (this.press && !this.reorder && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > DRAG_START) {
      this.startReorder(this.press.index)
    }
    if (this.reorder) { this.moveReorder(e); return }
    if (!this.drag) return
    const d = this.drag
    // Magnet on: 100 ms, Shift 1 s; magnet off: single frames
    const fps = this.opts.getScene().fps || 24
    const snap = this.magnet ? (e.shiftKey ? 1000 : 100) : 1000 / fps
    const q = v => Math.round(Math.round(v / snap) * snap)
    const delta = (e.clientX - d.startX) / this.pxPerMs
    const setLabel = (clip, ms) => { const l = clip && clip.querySelector('.tt__label span'); if (l) l.textContent = (ms / 1000).toFixed(this.magnet ? 1 : 2) + 's' }
    if (d.edge === 'start') {
      // Roll edit: move the cut, the total length stays the same
      const sum = d.prevDur0 + d.dur0
      d.prevDur = Math.min(sum - MIN_DURATION, Math.max(MIN_DURATION, q(d.prevDur0 + delta)))
      d.dur = sum - d.prevDur
      const shift = (d.prevDur - d.prevDur0) * this.pxPerMs
      d.clip.style.left = Math.round(d.left0 + shift) + 'px'
      d.clip.style.width = Math.max(4, Math.round(d.dur * this.pxPerMs) - 2) + 'px'
      if (d.prevClip) d.prevClip.style.width = Math.max(4, Math.round(d.prevDur * this.pxPerMs) - 2) + 'px'
      setLabel(d.prevClip, d.prevDur)
    } else {
      d.dur = Math.max(MIN_DURATION, q(d.dur0 + delta))
      d.clip.style.width = Math.max(4, Math.round(d.dur * this.pxPerMs) - 2) + 'px'
    }
    setLabel(d.clip, d.dur)
  }

  onPointerUp (e) {
    if (this.hdrag) {
      this.hdrag = null
      document.body.classList.remove('tt-hresizing')
      try { localStorage.setItem('sb.tt.h', String(Math.round(this.el.getBoundingClientRect().height))) } catch (err) {}
      window.dispatchEvent(new Event('resize')) // sketch pane takes the new room
      return
    }
    if (this.ddrag) { this.finishDrawDrag(); return }
    if (this.adrag) { this.finishAudioDrag(); return }
    if (this.scrub) {
      this.scrub = false
      const ms = this.scrubMs
      this.scrubMs = null // Magnet on: the playhead snaps to the start of the selected board
      this.free = this.magnet ? null : { ms, index: this.indexAtMs(ms) }
      this.lastX = -1
      this.seekTo(ms)
      // Magnet off on a moving board: the playhead was set on purpose -> the next drawing layer starts here
      const index = this.indexAtMs(ms)
      const b = this.opts.getScene().boards[index]
      const within = b ? ms - (b.time || 0) : 0
      this.startHere = !this.magnet && b && this.isMoving(b) && within > 40 && within < this.durationOf(b) - 40
        ? { index, ms: Math.round(within) }
        : null
      this.sig = null
      this.render()
      return
    }
    if (this.reorder) { this.finishReorder(e); return }
    this.press = null
    if (!this.drag) return
    const d = this.drag
    this.drag = null
    d.handle.classList.remove('active')
    document.body.classList.remove('tt-resizing')
    if (d.edge === 'start') {
      if (d.prevDur !== d.prevDur0) this.opts.onSetDurations([[d.index - 1, d.prevDur], [d.index, d.dur]])
      else this.render()
    } else if (d.dur !== d.dur0) this.opts.onSetDuration(d.index, d.dur)
    else this.render()
  }

  /* ---------- V1 reordering ---------- */
  // Insert positions (0..n) and their x coordinate in content pixels
  slots () {
    const boards = this.opts.getScene().boards
    const xs = boards.map(b => (b.time || 0) * this.pxPerMs)
    xs.push(this.totalMs() * this.pxPerMs)
    return xs
  }

  startReorder (index) {
    const sels = this.selectionSet()
    const set = sels.has(index) && sels.size > 1 ? [...sels].sort((a, b) => a - b) : [index]
    this.reorder = { index, set, slot: null }
    this.rows.v1.querySelectorAll('.tt__clip--board').forEach(c => c.classList.toggle('dragging', set.includes(Number(c.dataset.index))))
    const boards = this.opts.getScene().boards
    const ghost = document.createElement('div')
    ghost.className = 'tt__ghost'
    ghost.textContent = set.length > 1 ? `${set.length} boards` : boards[set[0]].shot
    document.body.appendChild(ghost)
    this.reorder.ghost = ghost
    document.body.classList.add('tt-reordering')
  }

  moveReorder (e) {
    const r = this.reorder
    this.pointerX = e.clientX
    r.ghost.style.left = (e.clientX + 12) + 'px'
    r.ghost.style.top = (e.clientY + 12) + 'px'
    this.updateSlot()
  }

  updateSlot () {
    const r = this.reorder
    if (!r || this.pointerX == null) return
    const x = this.pointerX - this.contentEl.getBoundingClientRect().left
    const xs = this.slots()
    let best = 0
    xs.forEach((sx, i) => { if (Math.abs(sx - x) < Math.abs(xs[best] - x)) best = i })
    r.slot = best
    // Inserting within the own selection changes nothing: no marker
    const first = r.set[0], last = r.set[r.set.length - 1]
    const noop = best >= first && best <= last + 1
    r.noop = noop
    this.dropEl.style.display = noop ? 'none' : 'block'
    this.dropEl.style.left = Math.round(xs[best]) - 1 + 'px'
  }

  // Auto-scroll at the edge of the tracks
  autoScroll () {
    if (!this.reorder && !this.scrub) return
    if (this.pointerX == null) return
    const rect = this.scrollEl.getBoundingClientRect()
    let dx = 0
    if (this.pointerX < rect.left + 40) dx = -12
    else if (this.pointerX > rect.right - 40) dx = 12
    if (dx) {
      this.scrollEl.scrollLeft += dx
      if (this.reorder) this.updateSlot()
      if (this.scrub) { this.scrubMs = this.clampMs((this.pointerX - this.contentEl.getBoundingClientRect().left) / this.pxPerMs); this.seekTo(this.scrubMs) }
    }
  }

  async finishReorder (e) {
    const r = this.reorder
    this.reorder = null
    this.press = null
    r.ghost.remove()
    document.body.classList.remove('tt-reordering')
    this.dropEl.style.display = 'none'
    this.rows.v1.querySelectorAll('.dragging').forEach(c => c.classList.remove('dragging'))
    try { await this.selectPromise } catch (err) {}
    if (r.slot != null && !r.noop) await this.opts.onMoveBoards(r.slot)
    this.render()
  }

  /* ---------- CAM menu ---------- */
  openCamMenu (index, clipEl, e) {
    this.closeMenu()
    // Select the board (like a click on V1), the menu acts on the chain or the board
    this.opts.onSelect(index, {})
    const boards = this.opts.getScene().boards
    const { pans } = this.chainFrom(index)
    const mv = boards[index] && boards[index].cameraMove
    const active = mv && mv.type ? mv.type : 'static'
    const groups = []
    let last = null
    for (const m of CameraMove.MOVES) {
      if (m.group !== last) { groups.push([]); last = m.group }
      groups[groups.length - 1].push(m)
    }
    // "Pan to next board" needs a next board in the scene: greyed out on the last board
    const noNext = index >= boards.length - 1 && active !== 'pan-next'
    const item = (key, label, title) => {
      const dis = key === 'pan-next' && noNext
      return `<a href="#" data-move="${key}" class="${key === active ? 'on' : ''}${dis ? ' dis' : ''}" title="${esc(dis ? 'Not available: last board of the scene' : title)}">${CameraMoveView.iconHtml(key)}<span>${esc(label)}</span></a>`
    }
    const el = document.createElement('div')
    el.className = 'tt__menu'
    el.innerHTML = `<div class="tt__menu-title">Camera move · ${esc(boards[index].shot)}${pans.length > 1 ? ` → ${esc(boards[this.chainFrom(index).end].shot)}` : ''}</div>` +
      item('static', 'None', 'No camera move') +
      groups.map(g => '<div class="tt__menu-sep"></div>' + g.map(m => item(m.key, m.label, m.text)).join('')).join('')
    document.body.appendChild(el)
    this.menuEl = el
    // above the clip (or the pointer position), kept inside the window
    const anchor = clipEl ? clipEl.getBoundingClientRect() : { left: e.clientX, top: this.rows.cam.getBoundingClientRect().top }
    const w = el.offsetWidth, h = el.offsetHeight
    el.style.left = Math.max(4, Math.min(anchor.left, window.innerWidth - w - 4)) + 'px'
    el.style.top = Math.max(4, anchor.top - h - 4) + 'px'
    el.addEventListener('pointerdown', ev => {
      const a = ev.target.closest('[data-move]')
      if (!a || a.classList.contains('dis')) return
      ev.preventDefault()
      ev.stopPropagation()
      const type = a.dataset.move
      this.closeMenu()
      // Chain: the first entry gets the move, the other connections are dropped (except for "pan-next")
      const indices = pans.length ? pans : [index]
      this.opts.onSetCameraMove(indices, type)
    })
  }

  /* ---------- Transitions ---------- */
  // edge k: 0 = scene start (fade in of the first board), 1..n-1 = cut before board k, n = scene end
  transitionAtEdge (boards, k) {
    if (k === 0) return Transitions.inAt(boards)
    return Transitions.outAt(boards, k - 1)
  }

  openTransitionMenu (edge, anchorEl, e) {
    this.closeMenu()
    const boards = this.opts.getScene().boards
    const n = boards.length
    if (!n || edge < 0 || edge > n) return
    if (edge > 0 && edge < n && Transitions.isChainCut(boards, edge - 1)) return
    this.trEdge = edge
    const fps = this.opts.getScene().fps || 24
    const el = document.createElement('div')
    el.className = 'tt__menu tt__trmenu'
    document.body.appendChild(el)
    this.menuEl = el
    const ICONS = {
      cut: '<path d="M9 0V12" stroke="currentColor" stroke-width="1.6"/>',
      dissolve: '<path d="M1 1L17 11M1 11L17 1" stroke="currentColor" stroke-width="1.6"/>',
      fadeBlack: '<path d="M1 1L9 11L17 1" stroke="currentColor" stroke-width="1.6" fill="none"/><rect x="7" y="9" width="4" height="3" fill="#000"/>',
      fadeWhite: '<path d="M1 1L9 11L17 1" stroke="currentColor" stroke-width="1.6" fill="none"/><rect x="7" y="9" width="4" height="3" fill="#fff"/>',
      wipe: '<rect x="1" y="1" width="16" height="10" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="1" y="1" width="8" height="10" fill="currentColor"/>',
      smash: '<path d="M7 0V12M11 0V12" stroke="currentColor" stroke-width="1.6"/>',
      match: '<circle cx="5" cy="6" r="3.5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="13" cy="6" r="3.5" fill="none" stroke="currentColor" stroke-width="1.3"/>',
      fadeIn: '<path d="M1 11L17 1" stroke="currentColor" stroke-width="1.6" fill="none"/>',
      fadeOut: '<path d="M1 1L17 11" stroke="currentColor" stroke-width="1.6" fill="none"/>'
    }
    const name = i => (boards[i] && boards[i].shot) || String(i + 1)
    const title = edge === 0 ? `Scene start → ${esc(name(0))}` : edge === n ? `${esc(name(n - 1))} → scene end` : `${esc(name(edge - 1))} → ${esc(name(edge))}`
    const keys = edge === 0 ? [['cut', 'fadeIn']] : edge === n ? [['cut', 'fadeOut']] : [['cut', 'dissolve', 'fadeBlack', 'fadeWhite', 'wipe'], ['smash', 'match']]
    const draw = () => {
      const cur = this.transitionAtEdge(this.opts.getScene().boards, edge)
      const active = cur ? cur.type : 'cut'
      const item = key => `<a href="#" data-tr="${key}" class="${key === active ? 'on' : ''}"><svg viewBox="0 0 18 12" class="tt__tric">${ICONS[key]}</svg><span>${esc(Transitions.typeInfo(key).label)}</span></a>`
      let h = `<div class="tt__menu-title"><b>Transition</b> ${title}</div>` + keys[0].map(item).join('')
      if (keys[1]) h += '<div class="tt__menu-grp">Notation only</div>' + keys[1].map(item).join('')
      if (cur && cur.duration) {
        const s = cur.duration / 1000
        h += '<div class="tt__menu-sep"></div><div class="tt__trpar">' +
          `<div class="tt__trrow"><span class="k">Duration</span><input type="text" inputmode="decimal" spellcheck="false" value="${(Math.round(s * 100) / 100).toFixed(2).replace(/0$/, '')}" data-dur><span class="fr">s / ${Transitions.fmtFrames(cur.duration, fps)}</span></div>` +
          '<div class="tt__trrow"><span class="k"></span><span class="tt__seg">' +
          [[250, '¼'], [500, '½'], [1000, '1'], [2000, '2']].map(([ms, l]) => `<a href="#" data-q="${ms}" class="${cur.duration === ms ? 'on' : ''}">${l}</a>`).join('') + '</span></div>'
        if (cur.type === 'wipe') {
          h += '<div class="tt__trrow"><span class="k">Direction</span><span class="tt__seg">' +
            Transitions.DIRS.map(d => `<a href="#" data-dir="${d}" class="${cur.dir === d ? 'on' : ''}">${d[0].toUpperCase() + d.slice(1)}</a>`).join('') + '</span></div>'
        }
        h += '</div>'
      }
      el.innerHTML = h
      const inp = el.querySelector('[data-dur]')
      if (inp) {
        const apply = () => {
          // text field instead of type=number: Chromium shows the number with the system's
          // decimal comma (0,5); here it is always a point, a typed comma is accepted too
          const v = parseFloat(String(inp.value).replace(',', '.'))
          if (!(v > 0)) return
          set(Transitions.make(active, cur, { duration: Math.max(40, Math.round(v * 1000)) }))
        }
        inp.addEventListener('change', apply)
        inp.addEventListener('keydown', ev => {
          ev.stopPropagation()
          if (ev.key === 'Enter') { apply(); inp.blur() }
          if (ev.key === 'Escape') this.closeMenu()
          if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
            ev.preventDefault()
            const v = parseFloat(String(inp.value).replace(',', '.')) || 0
            inp.value = String(Math.max(0.04, Math.round((v + (ev.key === 'ArrowUp' ? 0.1 : -0.1)) * 100) / 100))
            apply()
          }
        })
      }
    }
    const set = value => {
      this.opts.onSetTransition && this.opts.onSetTransition(edge, value)
      draw()
    }
    draw()
    const anchor = anchorEl ? anchorEl.getBoundingClientRect() : { left: e.clientX, top: e.clientY, width: 0 }
    const w = el.offsetWidth, h = el.offsetHeight
    el.style.left = Math.max(4, Math.min(anchor.left + (anchor.width || 0) / 2 - 30, window.innerWidth - w - 4)) + 'px'
    el.style.top = Math.max(4, anchor.top - h - 4) + 'px'
    const dmd = this.rows.ruler.querySelector(`.tt__dmd[data-edge="${edge}"]`)
    if (dmd) dmd.classList.add('sel')
    el.addEventListener('pointerdown', ev => {
      if (ev.target.closest('input')) return
      const a = ev.target.closest('a')
      if (!a) return
      ev.preventDefault()
      ev.stopPropagation()
      const cur = this.transitionAtEdge(this.opts.getScene().boards, edge)
      if (a.dataset.tr) set(Transitions.make(a.dataset.tr, cur))
      else if (a.dataset.q && cur) set(Transitions.make(cur.type, cur, { duration: Number(a.dataset.q) }))
      else if (a.dataset.dir && cur) set(Transitions.make(cur.type, cur, { dir: a.dataset.dir }))
    })
  }

  /* ---------- Effects tab: drag a tile onto a cut (Paket 2, 29.11.2026) ---------- */
  // fx = { type: 'dissolve'|'fade'|'wipe'|'smash'|'match'|'cut', color?: 'black'|'white', dir? }
  // Returns the value that would be stored at this edge, undefined if the effect does not fit there.
  // Same data as the transition menu: fade becomes fadeIn/fadeOut at the scene ends (black only), else fadeBlack/fadeWhite.
  effectValue (edge, fx) {
    const scene = this.opts.getScene()
    const boards = scene && scene.boards
    const n = boards ? boards.length : 0
    if (!n || edge < 0 || edge > n || !fx) return undefined
    // audio transitions (Paket 3): only on a cut between two boards, with sound on the right side(s)
    if (fx.audio) {
      if (!AudioPlan.fitsCut(boards, edge, fx.audio)) return undefined
      if (fx.audio === 'jcut') {
        const cur = Number(boards[edge].audio.lead) || 0
        return { audio: 'jcut', duration: cur || Math.min(AudioPlan.LEAD_DEFAULT, boards[edge].time || 0) }
      }
      return { audio: 'crossfade', duration: AudioPlan.crossfadeAt(boards[edge - 1]) || AudioPlan.XF_DEFAULT }
    }
    const end = edge === 0 || edge === n
    if (!end && Transitions.isChainCut(boards, edge - 1)) return undefined
    let type = fx.type
    if (type === 'fade') type = edge === 0 ? 'fadeIn' : edge === n ? 'fadeOut' : (fx.color === 'white' ? 'fadeWhite' : 'fadeBlack')
    else if (end && type !== 'cut') return undefined
    const cur = this.transitionAtEdge(boards, edge)
    return Transitions.make(type, cur, fx.dir ? { dir: fx.dir } : {})
  }

  // nearest cut (ruler diamond) to the pointer while it is over the timeline; -1 if none fits
  dropEdgeAt (clientX, clientY, fx) {
    if (!this.rows || !this.rows.ruler || !this.scrollEl) return -1
    const r = this.scrollEl.getBoundingClientRect()
    if (clientX < r.left || clientX > r.right || clientY < r.top - 24 || clientY > r.bottom) return -1
    let best = -1, bestD = 48
    this.rows.ruler.querySelectorAll('.tt__dmd[data-edge]').forEach(d => {
      const edge = Number(d.dataset.edge)
      if (this.effectValue(edge, fx) === undefined) return
      const b = d.getBoundingClientRect()
      const dist = Math.abs(b.left + b.width / 2 - clientX)
      if (dist < bestD) { bestD = dist; best = edge }
    })
    return best
  }

  // Storybits tab (05.12.2026): insert position 0..n (between boards) under the pointer, -1 outside the timeline
  insertSlotAt (clientX, clientY) {
    if (!this.scrollEl || !this.contentEl) return -1
    const r = this.scrollEl.getBoundingClientRect()
    if (clientX < r.left || clientX > r.right || clientY < r.top - 24 || clientY > r.bottom) return -1
    const scene = this.opts.getScene()
    if (!scene || !scene.boards || !scene.boards.length) return 0
    const x = clientX - this.contentEl.getBoundingClientRect().left
    const xs = this.slots()
    let best = 0
    xs.forEach((sx, i) => { if (Math.abs(sx - x) < Math.abs(xs[best] - x)) best = i })
    return best
  }

  // accent bar with a label at an insert position (same look as the effect drop target), -1 hides it
  showInsertTarget (slot, label) {
    this.showDropTarget(-1)
    if (slot < 0) return
    const xs = this.slots()
    this.fxDropEl.style.display = 'block'
    this.fxDropEl.style.left = Math.round(xs[Math.min(slot, xs.length - 1)] || 0) + 'px'
    this.fxDropEl.querySelector('span').textContent = label || ''
  }

  // highlight the target cut while dragging (diamond ring + accent bar over the tracks), edge -1 hides it
  showDropTarget (edge, label) {
    if (!this.fxDropEl) {
      this.fxDropEl = document.createElement('div')
      this.fxDropEl.className = 'tt__fxdrop'
      this.fxDropEl.innerHTML = '<span></span>'
    }
    if (this.fxDropEl.parentNode !== this.contentEl) this.contentEl.appendChild(this.fxDropEl)
    this.rows.ruler && this.rows.ruler.querySelectorAll('.tt__dmd.fx-target').forEach(d => d.classList.remove('fx-target'))
    const dmd = edge >= 0 && this.rows.ruler ? this.rows.ruler.querySelector(`.tt__dmd[data-edge="${edge}"]`) : null
    if (!dmd) { this.fxDropEl.style.display = 'none'; return }
    dmd.classList.add('fx-target')
    this.fxDropEl.style.display = 'block'
    this.fxDropEl.style.left = dmd.style.left
    this.fxDropEl.querySelector('span').textContent = label || ''
  }

  closeMenu () {
    if (this.menuEl) {
      this.menuEl.remove(); this.menuEl = null
      if (this.rows && this.rows.ruler) this.rows.ruler.querySelectorAll('.tt__dmd.sel').forEach(d => d.classList.remove('sel'))
    }
    if (this.editorEl) { this.cancelEdit() }
  }

  /* ---------- Edit DIA ---------- */
  onDoubleClick (e) {
    const row = e.target.closest('.tt__row')
    if (row !== this.rows.dia) return
    const clip = e.target.closest('.tt__clip--dia')
    const index = clip ? Number(clip.dataset.index) : this.indexAtMs(this.msAt(e))
    this.editDialogue(index, clip)
  }

  editDialogue (index, clipEl) {
    this.closeMenu()
    const board = this.opts.getScene().boards[index]
    if (!board) return
    const rect = clipEl ? clipEl.getBoundingClientRect() : (() => {
      const c = this.contentEl.getBoundingClientRect(), r = this.rows.dia.getBoundingClientRect()
      return { left: c.left + (board.time || 0) * this.pxPerMs, bottom: r.bottom, top: r.top, width: this.durationOf(board) * this.pxPerMs }
    })()
    const ta = document.createElement('textarea')
    ta.className = 'tt__editor'
    ta.rows = 1
    ta.spellcheck = false
    ta.value = board.dialogue || ''
    ta.placeholder = 'CHARACTER: Dialogue'
    ta.title = 'Enter saves, Shift+Enter new line, Esc cancels'
    ta.style.left = Math.max(4, Math.min(rect.left, window.innerWidth - 300)) + 'px'
    ta.style.width = Math.max(rect.width, 280) + 'px'
    ta.style.bottom = (window.innerHeight - rect.bottom) + 'px'
    document.body.appendChild(ta)
    this.editorEl = ta
    this.editing = { index, original: board.dialogue || '' }
    if (this.opts.onTextInput) this.opts.onTextInput(true) // pause the app's keyboard shortcuts while typing
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(96, ta.scrollHeight) + 'px' }
    fit()
    ta.addEventListener('input', fit)
    ta.addEventListener('keydown', ev => {
      ev.stopPropagation() // don't trigger the app's keyboard shortcuts (arrows, space)
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); this.commitEdit() }
      else if (ev.key === 'Escape') { ev.preventDefault(); this.cancelEdit() }
    })
    ta.addEventListener('blur', () => this.commitEdit())
    ta.focus()
    ta.select()
  }

  commitEdit () {
    const ta = this.editorEl
    if (!ta) return
    const { index, original } = this.editing
    this.editorEl = null
    this.editing = null
    if (this.opts.onTextInput) this.opts.onTextInput(false)
    const text = ta.value.replace(/\s+$/, '')
    ta.remove()
    if (text !== original.replace(/\s+$/, '')) this.opts.onSetDialogue(index, text)
  }

  cancelEdit () {
    const ta = this.editorEl
    if (!ta) return
    this.editorEl = null
    this.editing = null
    if (this.opts.onTextInput) this.opts.onTextInput(false)
    ta.remove()
  }

  /* ---------- Track model: kinds, tabs (boardData.timelineTabs) ---------- */
  isMoving (b) { return !!(this.opts.isMovingBoard && this.opts.isMovingBoard(b)) }

  tabState () {
    const s = (this.opts.getTabState && this.opts.getTabState()) || {}
    return { tabs: s.tabs || [], movedBack: s.movedBack || [], never: s.never || [], threshold: s.threshold || {}, prompted: s.prompted || [], colors: s.colors || {} }
  }

  setTabState (patch, render = true) {
    if (!this.opts.onSetTabState) return
    this.opts.onSetTabState({ ...this.tabState(), ...patch })
    this.sig = null
    if (render) this.render()
  }

  kindTab (kind) { return this.tabState().tabs.find(t => t.kinds && t.kinds.includes(kind)) || null }
  threshold (kind) { return Number(this.tabState().threshold[kind]) || DEFAULT_THRESHOLD }

  // drawing: one lane per layer position (1st layer of every board = lane 1 …)
  laneCount (scene) { return scene.boards.reduce((n, b) => Math.max(n, DrawLayers.drawLayersOf(b).length), 0) }
  trackCount (kind, scene) { return kind === 'draw' ? this.laneCount(scene) : 0 }
  showDraw (scene) { return this.laneCount(scene) > 0 || scene.boards.some(b => this.isMoving(b)) }
  laneColor (k) { return this.tabState().colors['draw:' + k] || 'var(--tr-drw)' }
  laneItems (scene, k) {
    const items = []
    scene.boards.forEach((b, index) => { const dl = DrawLayers.drawLayersOf(b)[k]; if (dl) items.push({ index, name: dl.layer, dl }) })
    return items
  }
  laneHidden (scene, k) { const items = this.laneItems(scene, k); return items.length > 0 && items.every(i => i.dl.hidden) }

  // From the threshold on, a kind moves to its own tab (not when switched off or moved back by hand in this project)
  autoMove (scene) {
    if (!this.opts.onSetTabState) return
    for (const kind of Object.keys(KINDS)) {
      const st = this.tabState()
      if (st.never.includes(kind) || st.movedBack.includes(kind) || this.kindTab(kind)) continue
      if (this.trackCount(kind, scene) < this.threshold(kind)) continue
      const tab = this.moveKindToTab(kind, false)
      this.freshTab = tab.id
      if (!st.prompted.includes(kind)) {
        this.setTabState({ prompted: [...this.tabState().prompted, kind] }, false)
        this.promptTab = tab.id
      }
    }
  }

  moveKindToTab (kind, render = true) {
    const st = this.tabState()
    const tab = { id: 'kind-' + kind, title: KINDS[kind].label, kinds: [kind] }
    this.setTabState({ tabs: [...st.tabs.filter(t => t.id !== tab.id), tab], movedBack: st.movedBack.filter(k => k !== kind) }, render)
    return tab
  }

  moveKindBack (kind) {
    const st = this.tabState()
    const tab = this.kindTab(kind)
    if (tab && this.tab === tab.id) this.tab = 'main'
    if (tab && this.freshTab === tab.id) this.freshTab = null
    this.setTabState({ tabs: st.tabs.filter(t => t !== tab), movedBack: [...st.movedBack.filter(k => k !== kind), kind] })
  }

  newTabFromSelection (keys) {
    if (!keys.length) return
    const st = this.tabState()
    const nums = keys.map(k => 'D' + (Number(k.split(':')[1]) + 1))
    const tab = { id: 'sel-' + Date.now().toString(36), title: nums.length > 3 ? `Drawing (${nums.length})` : nums.join(', '), tracks: keys }
    this.tab = tab.id
    this.laneSel = new Set()
    this.setTabState({ tabs: [...st.tabs, tab] })
  }

  closeTab (id) {
    if (this.tab === id) this.tab = 'main'
    this.setTabState({ tabs: this.tabState().tabs.filter(t => t.id !== id) })
  }

  openTab (id) {
    this.tab = id
    if (this.freshTab === id) this.freshTab = null
    this.closePop()
    this.sig = null
    this.render()
  }

  saveView () {
    try {
      localStorage.setItem('sb.tt.hidden', JSON.stringify([...this.hiddenRows]))
      localStorage.setItem('sb.tt.collapsed', JSON.stringify([...this.collapsed]))
    } catch (e) {}
  }

  renderTabs (scene) {
    const st = this.tabState()
    if (this.tab !== 'main' && !st.tabs.find(t => t.id === this.tab)) this.tab = 'main'
    let h = `<a href="#" data-tab="main" class="${this.tab === 'main' ? 'on' : ''}">Timeline</a>`
    for (const t of st.tabs) {
      const n = t.kinds ? this.trackCount(t.kinds[0], scene) : t.tracks.length
      h += `<a href="#" data-tab="${esc(t.id)}" class="${this.tab === t.id ? 'on' : ''}${this.freshTab === t.id ? ' fresh' : ''}" title="Right-click for options">${esc(t.title)}<span>${n}</span></a>`
    }
    h += '<a href="#" data-tab-add data-tip="New tab" data-tip-text="Adds a timeline tab, for example for another version of the edit." data-tip-place="top">+</a>'
    this.tabsEl.innerHTML = h
  }

  // Rows of the open tab: heads + empty rows, this.rows[key] for the renderers
  buildRows (scene) {
    const st = this.tabState()
    const sz = this.sizes()
    const lanes = this.laneCount(scene)
    const specs = []
    const add = (key, cls, h, head, headCls = '') => specs.push({ key, cls, h, head, headCls })
    const laneHead = k => {
      const hidden = this.laneHidden(scene, k)
      return `<i class="tt__swatch" style="background:${this.laneColor(k)}"></i><b>D${k + 1}</b>` +
        `<a href="#" class="tt__eye${hidden ? ' off' : ''}" data-eye="${k}" title="Track output on/off (sketch pane, playback, export)">${hidden ? EYE_OFF : EYE}</a>`
    }
    add('ruler', 'tt__ruler', ROW.ruler, '', 'tt__head--ruler')
    const tab = st.tabs.find(t => t.id === this.tab)
    if (!tab) {
      this.v1H = ROW.v1
      add('v1', 'tt__v1', ROW.v1, '<b>V1</b><span>Boards</span>')
      if (this.showDraw(scene) && !this.hiddenRows.has('draw')) {
        const moved = !!this.kindTab('draw')
        const open = !moved && !this.collapsed.has('draw')
        add('draw-sum', 'tt__dsum', SUMMARY_H,
          `<a href="#" class="tt__fold" data-fold="draw" title="${moved ? 'In its own tab' : open ? 'Collapse' : 'Expand'}">${moved ? '' : open ? '▾' : '▸'}</a><b>DRW</b><span>${lanes || ''}</span>`, 'tt__head--group')
        if (open) for (let k = 0; k < lanes; k++) add('draw:' + k, 'tt__lane', sz.lane, laneHead(k), 'tt__head--lane')
      }
      if (!this.hiddenRows.has('cam')) add('cam', 'tt__cam', sz.cam, '<b>CAM</b><span>Camera</span>')
      if (!this.hiddenRows.has('dia')) add('dia', 'tt__dia', sz.cam, '<b>DIA</b><span>Dialogue</span>')
      if (!this.hiddenRows.has('a1')) add('a1', 'tt__a1', sz.a1, '<b>A1</b><span>Audio</span>')
    } else {
      this.v1H = V1_IN_TAB
      add('v1', 'tt__v1', V1_IN_TAB, '<b>V1</b><span>Boards</span>')
      const keys = tab.kinds
        ? Array.from({ length: lanes }, (_, k) => 'draw:' + k)
        : tab.tracks.filter(key => Number(key.split(':')[1]) < lanes)
      keys.forEach(key => add(key, 'tt__lane', sz.lane, laneHead(Number(key.split(':')[1])), 'tt__head--lane'))
    }
    this.headsEl.innerHTML = specs.map(s =>
      `<div class="tt__head ${s.headCls}${this.laneSel.has(s.key) ? ' sel' : ''}" data-row="${s.key}" style="height:${s.h}px">${s.head}</div>`).join('')
    this.rowsEl.innerHTML = specs.map(s => `<div class="tt__row ${s.cls}" data-row="${s.key}" style="height:${s.h}px"></div>`).join('')
    this.rows = {}
    this.rowsEl.querySelectorAll('.tt__row').forEach(r => { this.rows[r.dataset.row] = r })
    this.dropEl.style.height = this.v1H + 'px'
  }

  /* ---------- Drawing track ---------- */
  renderDraw (scene) {
    const ppm = this.pxPerMs
    const boards = scene.boards
    const active = this.opts.getActiveDrawLayer ? this.opts.getActiveDrawLayer() : null
    const sum = this.rows['draw-sum']
    if (sum) {
      let h = ''
      boards.forEach((b, i) => {
        const n = DrawLayers.drawLayersOf(b).length
        if (!n) return
        h += `<div class="tt__clip tt__clip--dsum" data-index="${i}" style="left:${Math.round((b.time || 0) * ppm)}px;width:${Math.max(4, Math.round(this.durationOf(b) * ppm) - 2)}px" title="${n} drawing ${n === 1 ? 'layer' : 'layers'}"><span>${n} ${n === 1 ? 'layer' : 'layers'}</span></div>`
      })
      if (this.kindTab('draw')) h += '<a href="#" class="tt__open" data-open-kind="draw" title="The drawing tracks are in their own tab">Open tab ↗</a>'
      sum.innerHTML = h
    }
    Object.keys(this.rows).filter(key => key.startsWith('draw:')).forEach(key => {
      const k = Number(key.slice(5))
      let h = ''
      boards.forEach((b, i) => {
        const dl = DrawLayers.drawLayersOf(b)[k]
        if (dl) h += this.drawClip(scene, b, i, dl, k, active)
      })
      this.rows[key].innerHTML = h
    })
    // "Start here": flag in the ruler, dashed preview where the next layer goes
    const sh = this.startHere
    const b = sh && boards[sh.index]
    if (b) {
      const x = Math.round(((b.time || 0) + sh.ms) * ppm)
      const endX = Math.round(((b.time || 0) + this.durationOf(b)) * ppm)
      this.rows.ruler.insertAdjacentHTML('beforeend',
        `<div class="tt__flag" style="left:${x}px" title="The next stroke on this board starts a new drawing layer here. Playback, another board or Esc removes the flag."><span>Start here</span><a href="#" data-flag-x title="Remove (Esc)">×</a></div>`)
      const laneKeys = Object.keys(this.rows).filter(key => key.startsWith('draw:'))
      const row = this.rows['draw:' + DrawLayers.drawLayersOf(b).length] || this.rows['draw-sum'] || this.rows[laneKeys[laneKeys.length - 1]]
      if (row) row.insertAdjacentHTML('beforeend', `<div class="tt__preview" style="left:${x}px;width:${Math.max(4, endX - x - 2)}px"></div>`)
    }
    this.placeOpenButtons()
  }

  drawClip (scene, b, i, dl, k, active) {
    const ppm = this.pxPerMs
    const d = this.durationOf(b)
    const { start, end } = DrawLayers.rangeOf(dl, d)
    const left = Math.round(((b.time || 0) + start) * ppm)
    const w = Math.max(6, Math.round((end - start) * ppm) - 2)
    const fiW = Math.round(Math.min(Number(dl.fadeIn) || 0, end - start) * ppm)
    const foW = Math.round(Math.min(Number(dl.fadeOut) || 0, end - start) * ppm)
    const h = this.sizes().lane - 4
    const thumbW = Math.round(h * (scene.aspectRatio || 1.78))
    const src = h >= 16 && w > thumbW + 24 && this.opts.getLayerSrc ? this.opts.getLayerSrc(b, dl.layer) : null
    const sel = active && active.uid === b.uid && active.layer === dl.layer
    const secs = ((end - start) / 1000).toFixed(this.magnet ? 1 : 2) + 's'
    return `<div class="tt__clip tt__clip--drw${sel ? ' sel' : ''}${dl.hidden ? ' off' : ''}" data-index="${i}" data-layer="${esc(dl.layer)}" data-lane="${k}" ` +
      `style="left:${left}px;width:${w}px;background:${this.laneColor(k)}" title="${esc(dl.name)} · ${secs}. Drag the edges for the time range, the top corners for a fade. Right-click for options.">` +
      (src ? `<img draggable="false" src="${esc(src)}" style="width:${thumbW}px">` : '') +
      `<span class="tt__dname">${esc(dl.name)}</span>` + (w > thumbW + 90 || (!src && w > 80) ? `<span class="tt__ddur">${secs}</span>` : '') +
      (fiW > 0 ? `<svg class="tt__fadeov" style="left:0;width:${fiW}px" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 0H10L0 10z"/><path class="ln" d="M0 10L10 0"/></svg>` : '') +
      (foW > 0 ? `<svg class="tt__fadeov" style="right:0;width:${foW}px" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 0H10V10z"/><path class="ln" d="M0 0L10 10"/></svg>` : '') +
      '<div class="tt__dh" data-dedge="start"></div><div class="tt__dh tt__dh--end" data-dedge="end"></div>' +
      `<div class="tt__fg" data-fade="in" style="left:${fiW}px" title="Drag for a fade in"></div><div class="tt__fg tt__fg--out" data-fade="out" style="right:${foW}px" title="Drag for a fade out"></div></div>`
  }

  onDrawDown (e) {
    if (e.target.closest('[data-flag-x]')) { e.preventDefault(); this.clearStartHere(); return true }
    const open = e.target.closest('[data-open-kind]')
    if (open) { e.preventDefault(); const t = this.kindTab(open.dataset.openKind); if (t) this.openTab(t.id); return true }
    const clip = e.target.closest('.tt__clip--drw')
    if (!clip) return false
    e.preventDefault()
    e.stopPropagation()
    const index = Number(clip.dataset.index)
    const layer = clip.dataset.layer
    const scene = this.opts.getScene()
    const b = scene.boards[index]
    const dl = DrawLayers.drawLayersOf(b).find(l => l.layer === layer)
    if (!dl) return true
    const d = this.durationOf(b)
    const r = DrawLayers.rangeOf(dl, d)
    const edge = e.target.closest('[data-dedge]')
    const fade = e.target.closest('[data-fade]')
    const mode = fade ? 'fade-' + fade.dataset.fade : edge ? edge.dataset.dedge : 'move'
    const fi = Number(dl.fadeIn) || 0, fo = Number(dl.fadeOut) || 0
    this.ddrag = { index, layer, lane: Number(clip.dataset.lane), mode, x0: e.clientX, d, dl, b, clip, moved: false,
      start0: r.start, end0: r.end, fi0: fi, fo0: fo, start: r.start, end: r.end, fi, fo }
    document.body.classList.add(mode === 'move' ? 'tt-moving' : 'tt-resizing')
    return true
  }

  moveDrawDrag (e) {
    const g = this.ddrag
    if (Math.abs(e.clientX - g.x0) > 2) g.moved = true
    if (!g.moved) return
    const fps = this.opts.getScene().fps || 24
    const snap = this.magnet ? (e.shiftKey ? 1000 : 100) : 1000 / fps
    const q = v => Math.round(Math.round(v / snap) * snap)
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
    const delta = (e.clientX - g.x0) / this.pxPerMs
    const MIN = 100
    if (g.mode === 'start') g.start = clamp(q(g.start0 + delta), 0, g.end0 - MIN)
    else if (g.mode === 'end') g.end = clamp(q(g.end0 + delta), g.start0 + MIN, g.d)
    else if (g.mode === 'move') { const len = g.end0 - g.start0; g.start = clamp(q(g.start0 + delta), 0, g.d - len); g.end = g.start + len }
    else if (g.mode === 'fade-in') g.fi = clamp(q(g.fi0 + delta), 0, g.end - g.start)
    else if (g.mode === 'fade-out') g.fo = clamp(q(g.fo0 - delta), 0, g.end - g.start)
    const tmp = document.createElement('div')
    tmp.innerHTML = this.drawClip(this.opts.getScene(), g.b, g.index, { ...g.dl, start: g.start, end: g.end, fadeIn: g.fi, fadeOut: g.fo }, g.lane,
      this.opts.getActiveDrawLayer ? this.opts.getActiveDrawLayer() : null)
    const n = tmp.firstChild
    g.clip.replaceWith(n)
    g.clip = n
  }

  finishDrawDrag () {
    const g = this.ddrag
    this.ddrag = null
    document.body.classList.remove('tt-moving', 'tt-resizing')
    if (!g.moved) { this.opts.onSelectDrawLayer && this.opts.onSelectDrawLayer(g.index, g.layer); return }
    const change = {}
    let label = 'Drawing layer: time range'
    if (g.mode.startsWith('fade')) {
      change.fadeIn = g.fi > 0 ? g.fi : null
      change.fadeOut = g.fo > 0 ? g.fo : null
      label = 'Drawing layer: fade'
    } else {
      change.start = g.start > 0 ? g.start : null
      change.end = g.end < g.d ? g.end : null
    }
    this.opts.onSetDrawLayer(g.index, g.layer, change, label)
  }

  toggleLaneOutput (k) {
    const scene = this.opts.getScene()
    const items = this.laneItems(scene, k)
    if (!items.length || !this.opts.onSetDrawLayers) return
    const hidden = this.laneHidden(scene, k)
    this.opts.onSetDrawLayers(items.map(i => ({ index: i.index, name: i.name, change: { hidden: hidden ? null : true } })),
      hidden ? `Drawing track D${k + 1} on` : `Drawing track D${k + 1} off`)
  }

  /* ---------- "Start here" flag ---------- */
  checkStartHere () {
    if (!this.startHere || this.seekBusy || this.scrub) return
    const playing = this.opts.isPlaying && this.opts.isPlaying()
    if (playing || this.opts.getCurrentIndex() !== this.startHere.index) this.clearStartHere()
  }

  clearStartHere () {
    this.startHere = null
    this.sig = null
    this.render()
  }

  // ms within board `index` where the next layer starts (clears the flag), or null
  takeStartHere (index) {
    if (!this.startHere || this.startHere.index !== index) return null
    const ms = this.startHere.ms
    this.startHere = null
    this.sig = null
    return ms
  }

  placeOpenButtons () {
    this.el.querySelectorAll('.tt__open').forEach(a => { a.style.left = (this.scrollEl.scrollLeft + 6) + 'px' })
  }

  /* ---------- Tab bar, heads, menus ---------- */
  onBarDown (e) {
    const tab = e.target.closest('[data-tab]')
    if (tab) { e.preventDefault(); if (e.button === 0) this.openTab(tab.dataset.tab); return }
    const add = e.target.closest('[data-tab-add]')
    if (add) { e.preventDefault(); this.openAddMenu(add); return }
    const list = e.target.closest('[data-tracklist]')
    if (list) { e.preventDefault(); this.openTrackList(list) }
  }

  onBarContext (e) {
    const el = e.target.closest('[data-tab]')
    if (!el || el.dataset.tab === 'main') return
    e.preventDefault()
    const tab = this.tabState().tabs.find(t => t.id === el.dataset.tab)
    if (!tab) return
    const r = el.getBoundingClientRect()
    const items = [{ title: tab.title }]
    if (tab.kinds) {
      tab.kinds.forEach(kind => items.push({ label: 'Move back to timeline', action: () => this.moveKindBack(kind) }))
      items.push('-', ...this.thresholdItems(tab.kinds[0]))
    } else items.push({ label: 'Close tab', action: () => this.closeTab(tab.id) })
    this.openMenu(items, { x: r.left, y: r.top, above: true })
  }

  openAddMenu (anchor) {
    const scene = this.opts.getScene()
    const items = [{ title: 'New tab' }]
    for (const kind of Object.keys(KINDS)) {
      if (this.kindTab(kind) || !this.trackCount(kind, scene)) continue
      items.push({ label: `${KINDS[kind].label} tracks`, action: () => this.openTab(this.moveKindToTab(kind).id) })
    }
    items.push({ label: 'New tab from selection', disabled: !this.laneSel.size, action: () => this.newTabFromSelection([...this.laneSel]) })
    const r = anchor.getBoundingClientRect()
    this.openMenu(items, { x: r.left, y: r.top, above: true })
  }

  openTrackList (anchor) {
    const scene = this.opts.getScene()
    const rows = [['cam', 'CAM  Camera'], ['dia', 'DIA  Dialogue'], ['a1', 'A1  Audio']]
    if (this.showDraw(scene)) rows.splice(0, 0, ['draw', 'DRW  Drawing'])
    const items = [{ title: 'Tracks (shown in the timeline)' }]
    rows.forEach(([key, label]) => items.push({ label, eye: true, on: !this.hiddenRows.has(key), action: () => {
      if (this.hiddenRows.has(key)) this.hiddenRows.delete(key); else this.hiddenRows.add(key)
      this.saveView(); this.sig = null; this.render()
    } }))
    const lanes = this.laneCount(scene)
    if (lanes) {
      items.push('-', { title: 'Drawing tracks (output)' })
      for (let k = 0; k < lanes; k++) items.push({ label: `D${k + 1}`, eye: true, on: !this.laneHidden(scene, k), color: this.laneColor(k), action: () => this.toggleLaneOutput(k) })
    }
    const r = anchor.getBoundingClientRect()
    this.openMenu(items, { x: r.left, y: r.top, above: true })
  }

  onHeadDown (e) {
    const fold = e.target.closest('[data-fold]')
    if (fold) {
      e.preventDefault()
      const kind = fold.dataset.fold
      if (this.kindTab(kind)) return
      if (this.collapsed.has(kind)) this.collapsed.delete(kind); else this.collapsed.add(kind)
      this.saveView(); this.sig = null; this.render()
      return
    }
    const eye = e.target.closest('[data-eye]')
    if (eye) { e.preventDefault(); this.toggleLaneOutput(Number(eye.dataset.eye)); return }
    const head = e.target.closest('.tt__head--lane')
    if (head && e.button === 0) {
      const key = head.dataset.row
      if (e.ctrlKey || e.metaKey || e.shiftKey) { if (this.laneSel.has(key)) this.laneSel.delete(key); else this.laneSel.add(key) }
      else this.laneSel = this.laneSel.size === 1 && this.laneSel.has(key) ? new Set() : new Set([key])
      this.sig = null
      this.render()
    }
  }

  thresholdItems (kind) {
    const st = this.tabState()
    const th = this.threshold(kind)
    const items = [{ title: 'Own tab from' }]
    for (const n of [2, 3, 4, 6, 8]) {
      items.push({ label: `${n} tracks`, check: true, on: n === th && !st.never.includes(kind), action: () => {
        // a new threshold counts as a new decision: moving out automatically is allowed again
        this.setTabState({ threshold: { ...st.threshold, [kind]: n }, never: st.never.filter(k => k !== kind), movedBack: st.movedBack.filter(k => k !== kind) })
      } })
    }
    items.push({ label: 'Never move to tab', check: true, on: st.never.includes(kind), action: () => {
      const never = st.never.includes(kind) ? st.never.filter(k => k !== kind) : [...st.never, kind]
      this.setTabState({ never })
    } })
    return items
  }

  onHeadContext (e) {
    const head = e.target.closest('.tt__head')
    if (!head) return
    const key = head.dataset.row
    if (key !== 'draw-sum' && !key.startsWith('draw:')) return
    e.preventDefault()
    const lane = key.startsWith('draw:') ? key : null
    const moved = this.kindTab('draw')
    const items = [{ title: lane ? `Drawing · D${Number(lane.slice(5)) + 1}` : 'Drawing' }]
    if (moved && this.tab === 'main') items.push({ label: 'Open tab', action: () => this.openTab(moved.id) })
    items.push(moved
      ? { label: 'Move back to timeline', action: () => this.moveKindBack('draw') }
      : { label: 'Move to own tab', action: () => this.openTab(this.moveKindToTab('draw').id) })
    if (lane) {
      const keys = this.laneSel.has(lane) ? [...this.laneSel] : [lane]
      items.push({ label: keys.length > 1 ? `New tab from selection (${keys.length})` : 'New tab from selection', action: () => this.newTabFromSelection(keys) })
    }
    items.push('-', ...this.thresholdItems('draw'))
    if (lane) {
      const st = this.tabState()
      items.push('-', { title: 'Track color' }, { swatches: LANE_COLORS, on: st.colors[lane], action: c => this.setTabState({ colors: { ...st.colors, [lane]: c } }) })
    }
    this.openMenu(items, { x: e.clientX, y: e.clientY, above: true })
  }

  onContentContext (e) {
    const trEl = e.target.closest('.tt__dmd, .tt__tx')
    if (trEl) {
      e.preventDefault()
      this.openTransitionMenu(Number(trEl.dataset.edge), null, e)
      return
    }
    const boardClip = e.target.closest('.tt__clip--board')
    if (boardClip && this.opts.onBoardContext) {
      e.preventDefault()
      const items = this.opts.onBoardContext(Number(boardClip.dataset.index))
      if (items && items.length) this.openMenu(items, { x: e.clientX, y: e.clientY, above: true })
      return
    }
    const row = e.target.closest('.tt__row')
    if (!row || !(row.dataset.row === 'draw-sum' || row.dataset.row.startsWith('draw:'))) return
    e.preventDefault()
    const scene = this.opts.getScene()
    const clip = e.target.closest('.tt__clip--drw')
    const ms = this.msAt(e)
    const index = clip ? Number(clip.dataset.index) : this.indexAtMs(ms)
    const b = scene.boards[index]
    if (!b) return
    const items = []
    if (clip) {
      const layer = clip.dataset.layer
      const dl = DrawLayers.drawLayersOf(b).find(l => l.layer === layer)
      items.push({ title: `${dl ? dl.name : layer} · ${b.shot}` },
        { label: 'Paint on this layer', action: () => this.opts.onSelectDrawLayer(index, layer) },
        { label: 'Delete layer', action: () => this.opts.onDeleteDrawLayer(index, layer) }, '-')
    } else items.push({ title: `Board ${b.shot}` })
    if (this.isMoving(b)) {
      const within = Math.max(0, Math.round(ms - (b.time || 0)))
      items.push({ label: '+ New layer here', action: () => this.opts.onAddDrawLayer(index, within < 40 ? null : within) })
    } else items.push({ label: 'Drawing layers need a camera move', disabled: true, action: () => {} })
    this.openMenu(items, { x: e.clientX, y: e.clientY, above: true })
  }

  // items: { label, action, on, check, eye, color, disabled } | { title } | { swatches, on, action } | '-'
  openMenu (items, pos) {
    this.closeMenu()
    const acts = []
    const el = document.createElement('div')
    el.className = 'tt__menu'
    el.innerHTML = items.map(it => {
      if (it === '-') return '<div class="tt__menu-sep"></div>'
      if (it.title) return `<div class="tt__menu-title">${esc(it.title)}</div>`
      if (it.swatches) {
        return '<div class="tt__swatches">' + it.swatches.map(c => {
          acts.push(() => it.action(c))
          return `<a href="#" data-act="${acts.length - 1}" class="${c === it.on ? 'on' : ''}" style="background:${c}"></a>`
        }).join('') + '</div>'
      }
      acts.push(it.action)
      return `<a href="#" data-act="${acts.length - 1}" class="${it.on && !it.check && !it.eye ? 'on' : ''}${it.disabled ? ' dis' : ''}">` +
        (it.eye ? `<i class="tt__meye${it.on ? '' : ' off'}">${it.on ? EYE : EYE_OFF}</i>` : '') +
        (it.color ? `<i class="tt__swatch" style="background:${it.color}"></i>` : '') +
        `<span>${esc(it.label)}</span>` + (it.check ? `<i class="tt__check">${it.on ? '✓' : ''}</i>` : '') + '</a>'
    }).join('')
    document.body.appendChild(el)
    this.menuEl = el
    const w = el.offsetWidth, h = el.offsetHeight
    el.style.left = Math.max(4, Math.min(pos.x, window.innerWidth - w - 4)) + 'px'
    el.style.top = Math.max(4, Math.min(pos.above ? pos.y - h - 4 : pos.y, window.innerHeight - h - 4)) + 'px'
    el.addEventListener('pointerdown', ev => {
      const a = ev.target.closest('[data-act]')
      if (!a) return
      ev.preventDefault()
      ev.stopPropagation()
      if (a.classList.contains('dis')) return
      this.closeMenu()
      acts[Number(a.dataset.act)]()
    })
  }

  // First automatic move of a kind in this project: say what happened, offer the alternatives
  openMovePrompt (id) {
    const tab = this.tabState().tabs.find(t => t.id === id)
    const tabEl = this.tabsEl.querySelector(`[data-tab="${id}"]`)
    if (!tab || !tabEl || !tab.kinds) return
    const kind = tab.kinds[0]
    this.closePop()
    const el = document.createElement('div')
    el.className = 'tt__pop'
    el.innerHTML = `<p>${esc(KINDS[kind].label)} has ${this.trackCount(kind, this.opts.getScene())} tracks and moved to its own tab.</p>` +
      '<div><a href="#" data-p="open" class="pri">Open</a><a href="#" data-p="keep">Keep here</a><a href="#" data-p="th">Change threshold</a></div>'
    document.body.appendChild(el)
    this.popEl = el
    const r = tabEl.getBoundingClientRect()
    el.style.left = Math.max(4, Math.min(r.left, window.innerWidth - el.offsetWidth - 4)) + 'px'
    el.style.top = Math.max(4, r.top - el.offsetHeight - 6) + 'px'
    el.addEventListener('pointerdown', ev => {
      const a = ev.target.closest('[data-p]')
      if (!a) return
      ev.preventDefault()
      ev.stopPropagation()
      const p = a.dataset.p
      const rr = el.getBoundingClientRect()
      this.closePop()
      if (p === 'open') this.openTab(id)
      else if (p === 'keep') this.moveKindBack(kind)
      else this.openMenu(this.thresholdItems(kind), { x: rr.left, y: rr.bottom, above: true })
    })
  }

  closePop () { if (this.popEl) { this.popEl.remove(); this.popEl = null } }

  destroy () { cancelAnimationFrame(this.raf) }
}

module.exports = TrackTimeline
