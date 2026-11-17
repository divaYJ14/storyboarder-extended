// Timeline mit Spuren (UI-KONZEPT.md, Station C): Lineal, Playhead, V1 Boards, CAM, DIA, A1.
// Reines DOM, keine Abhaengigkeit von etch. Daten kommen aus boardData (board.time/duration/dialogue/cameraMove/audio).
// Dauer ziehen: rechter Rand eines V1-Clips -> onSetDuration(index, ms).
// Playhead ziehen (Lineal / roter Strich) -> onSeek(ms); V1-Clips ziehen -> onMoveBoards(position);
// CAM-Clip anklicken -> Menue -> onSetCameraMove(indices, type); DIA doppelklicken -> onSetDialogue(index, text).
const CameraMove = require('../shared/camera-move')
const CameraMoveView = require('./camera-move-view')

const ROW = { ruler: 24, v1: 60, cam: 22, dia: 22, a1: 44 }
const MIN_DURATION = 100 // ms
const PAD_END = 80 // Platz fuer "+" am Ende (px)
const DRAG_START = 5 // px, ab hier wird ein V1-Klick zum Umsortieren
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

// Schrittweite fuer Lineal-Beschriftung, so dass Beschriftungen >= 70px auseinander liegen
const rulerStep = pxPerMs => {
  const steps = [100, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000, 120000, 300000]
  return steps.find(s => s * pxPerMs >= 70) || steps[steps.length - 1]
}

class TrackTimeline {
  // opts: siehe Kopfkommentar
  constructor (opts) {
    this.opts = opts
    this.el = opts.el
    this.visible = true
    this.fit = true
    this.pxPerMs = 0.1
    this.drag = null // Dauer ziehen
    this.scrub = false // Playhead ziehen
    this.scrubMs = null
    this.press = null // V1-Klick, wird bei Bewegung zum Umsortieren
    this.reorder = null
    this.lastCurrent = -1
    this.build()
    window.addEventListener('pointermove', e => this.onPointerMove(e))
    window.addEventListener('pointerup', e => this.onPointerUp(e))
    window.addEventListener('resize', () => { if (this.visible) this.render() })
    // Menue/Editor schliessen bei Klick daneben (Capture: vor dem Oeffnen eines neuen)
    document.addEventListener('pointerdown', e => {
      if (this.menuEl && !this.menuEl.contains(e.target)) this.closeMenu()
    }, true)
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && this.menuEl) this.closeMenu() })
    const tick = () => { this.movePlayhead(); this.autoScroll(); this.raf = requestAnimationFrame(tick) }
    this.raf = requestAnimationFrame(tick)
  }

  build () {
    this.el.classList.add('tt')
    this.el.innerHTML = `
      <div class="tt__heads">
        <div class="tt__head tt__head--ruler"></div>
        <div class="tt__head" style="height:${ROW.v1}px"><b>V1</b><span>Boards</span></div>
        <div class="tt__head" style="height:${ROW.cam}px"><b>CAM</b><span>Camera</span></div>
        <div class="tt__head" style="height:${ROW.dia}px"><b>DIA</b><span>Dialogue</span></div>
        <div class="tt__head" style="height:${ROW.a1}px"><b>A1</b><span>Audio</span></div>
      </div>
      <div class="tt__scroll"><div class="tt__content">
        <div class="tt__row tt__ruler" style="height:${ROW.ruler}px"></div>
        <div class="tt__row tt__v1" style="height:${ROW.v1}px"></div>
        <div class="tt__row tt__cam" style="height:${ROW.cam}px"></div>
        <div class="tt__row tt__dia" style="height:${ROW.dia}px"></div>
        <div class="tt__row tt__a1" style="height:${ROW.a1}px"></div>
        <div class="tt__drop" style="display:none"></div>
        <div class="tt__playhead"><div class="tt__playhead-flag"></div></div>
      </div></div>`
    this.scrollEl = this.el.querySelector('.tt__scroll')
    this.contentEl = this.el.querySelector('.tt__content')
    this.rows = {
      ruler: this.el.querySelector('.tt__ruler'),
      v1: this.el.querySelector('.tt__v1'),
      cam: this.el.querySelector('.tt__cam'),
      dia: this.el.querySelector('.tt__dia'),
      a1: this.el.querySelector('.tt__a1')
    }
    this.playheadEl = this.el.querySelector('.tt__playhead')
    this.dropEl = this.el.querySelector('.tt__drop')

    // Timecode, Zusammenfassung + Zoom in der Transportleiste
    const tr = this.opts.transportEl
    this.timecodeEl = document.createElement('div')
    this.timecodeEl.id = 'tt-timecode'
    tr.appendChild(this.timecodeEl)
    // Rundgang 11: Leertaste sichtbar erklaeren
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
    // Rundgang 12: Magnet an = Playhead rastet auf den Board-Anfang, Dauer in 0,1 s; aus = bleibt stehen, Dauer in Frames
    this.magnet = true
    try { this.magnet = localStorage.getItem('sb.tt.magnet') !== 'off' } catch (e) {}
    this.zoomEl.innerHTML = '<a href="#" data-m class="tt-magnet' + (this.magnet ? ' on' : '') + '" title="Snap (magnet). On: the playhead jumps to the start of the board, durations snap to 0.1 s (Shift: 1 s). Off: the playhead stays where you let go, durations snap to single frames.">' +
      '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 2v6a5 5 0 0 0 10 0V2h-3v6a2 2 0 0 1-4 0V2z" fill="currentColor"/></svg></a>' +
      '<a href="#" data-z="out">−</a><a href="#" data-z="fit" class="on">Fit</a><a href="#" data-z="in">+</a>'
    tr.appendChild(this.zoomEl)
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
      const a = e.target.closest('[data-z]')
      if (!a) return
      e.preventDefault()
      this.zoom(a.dataset.z)
    })

    this.contentEl.addEventListener('pointerdown', e => this.onPointerDown(e))
    this.contentEl.addEventListener('dblclick', e => this.onDoubleClick(e))
  }

  setVisible (v) {
    this.visible = v
    this.el.style.display = v ? 'flex' : 'none'
    this.timecodeEl.style.display = v ? 'block' : 'none'
    this.summaryEl.style.display = v ? 'block' : 'none'
    this.keyHintEl.style.display = v ? 'block' : 'none'
    this.zoomEl.style.display = v ? 'flex' : 'none'
    if (!v) this.closeMenu()
    if (v) this.render()
  }

  // Layout-Vorlage Edit: hoehere Boards- und Audiospur (Bild bleibt im Seitenverhaeltnis)
  setTall (tall) {
    ROW.v1 = tall ? 120 : 60
    ROW.a1 = tall ? 72 : 44
    const heads = this.el.querySelectorAll('.tt__heads .tt__head')
    heads[1].style.height = this.rows.v1.style.height = ROW.v1 + 'px'
    heads[4].style.height = this.rows.a1.style.height = ROW.a1 + 'px'
    this.dropEl.style.height = ROW.v1 + 'px'
    this.sig = null
    if (this.visible) this.render()
  }

  // Zoom um die Mitte der sichtbaren Zeit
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

  // Zahl verschiedener Shot-Generator-Kameras: je Board die aktive Kamera (sg.data.activeCamera, sonst die erste Kamera),
  // gezaehlt nach Kamera-ID. Boards ohne Shot-Generator-Daten zaehlen nicht.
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
      scene.boards.map(b => [b.uid, b.time, b.duration, b.dialogue, b.cameraMove, b.audio && [b.audio.filename, b.audio.duration], b.shot, this.opts.getThumbSrc(b), b.sg && b.sg.data && b.sg.data.activeCamera])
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

  // Nur neu aufbauen, wenn sich Daten geaendert haben; sonst nur Auswahl nachziehen (z. B. beim Abspielen)
  refresh () {
    if (!this.visible) return
    const scene = this.opts.getScene()
    if (!scene) return
    if (this.signature(scene) !== this.sig) this.render()
    else this.markSelection()
    this.ensureCurrentVisible()
  }

  // Bei festem Zoom: aktuelles Board im sichtbaren Bereich halten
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

  // Kette „Pan ohne Schnitt“ ab Board i: Indizes der Boards mit pan-next, end = Board, in dem die Kette endet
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
    // Marke der naechsten Szene steht hinter dem Ende im Lineal und braucht mehr Platz als das „+“
    const nextLabel = this.opts.getNextSceneLabel ? this.opts.getNextSceneLabel() : null
    const padEnd = nextLabel ? Math.max(PAD_END, 40 + Math.min(220, nextLabel.length * 6.5)) : PAD_END
    if (this.fit) this.pxPerMs = Math.max(MIN_PPM, Math.min(MAX_PPM, (avail - padEnd - 8) / total))
    const ppm = this.pxPerMs
    const width = Math.max(avail, Math.ceil(total * ppm) + padEnd + 8)
    this.contentEl.style.width = width + 'px'
    this.zoomEl.querySelector('[data-z="fit"]').classList.toggle('on', this.fit)
    const cur = this.opts.getCurrentIndex()
    this.lastCurrent = cur
    this.sig = this.signature(scene)

    // Lineal: Ticks + Szenen-Marker (Marker der aktuellen Szene am Anfang; verdeckt die Ticks darunter)
    const step = rulerStep(ppm)
    let ticks = ''
    for (let t = 0; t <= total; t += step) {
      ticks += `<div class="tt__tick" style="left:${Math.round(t * ppm)}px"><span>${tc(t)}</span></div>`
    }
    const label = this.opts.getSceneLabel()
    if (label) ticks += `<div class="tt__scene" title="${esc(label)}">${esc(label)}</div>`
    // Szenengrenze am Ende: naechste Szene, Klick wechselt dorthin
    if (nextLabel) ticks += `<div class="tt__scene tt__scene--next" style="left:${Math.round(total * ppm) + 4}px" title="Go to ${esc(nextLabel)}">${esc(nextLabel)} ›</div>`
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
      const thumbW = Math.min(w, Math.round((ROW.v1 - 2) * (scene.aspectRatio || 1.78)))
      v1 += `<div class="tt__clip tt__clip--board${i === cur ? ' sel' : (sels.has(i) ? ' msel' : '')}" data-index="${i}" style="left:${left}px;width:${w}px">` +
        (src ? `<img draggable="false" src="${esc(src)}" style="width:${thumbW}px">` : `<div class="tt__noimg" style="width:${thumbW}px"></div>`) +
        (w - thumbW > 34 ? `<div class="tt__label"><b>${esc(b.shot)}</b><span>${(this.durationOf(b) / 1000).toFixed(1)}s</span></div>` : '') +
        (i > 0 ? `<div class="tt__handle tt__handle--start" data-handle="${i}" data-edge="start" title="Drag to move the cut: this board starts earlier or later, the board before gets shorter or longer"></div>` : '') +
        `<div class="tt__handle" data-handle="${i}" title="Drag to change duration (magnet on: 0.1 s steps, Shift 1 s)"></div></div>`
    })
    const endLeft = Math.round(total * ppm) + 4
    v1 += `<div class="tt__add" style="left:${endLeft}px" title="New board">+</div>`
    this.rows.v1.innerHTML = v1

    // CAM: Kamerabewegung je Board, „Pan ohne Schnitt“ als ein Clip ueber die ganze Kette (2 oder mehr Boards)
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
        i = end // Kette ist verbraucht
        continue
      }
      const m = CameraMove.MOVES.find(m => m.key === mv.type)
      cam += this.clip('cam', boards[i].time, boards[i].time + this.durationOf(boards[i]), m ? m.label : mv.type, i)
    }
    this.rows.cam.innerHTML = cam

    // DIA
    let dia = ''
    boards.forEach((b, i) => {
      if (!b.dialogue || !b.dialogue.trim()) return
      dia += this.clip('dia', b.time, b.time + this.durationOf(b), b.dialogue.trim(), i)
    })
    this.rows.dia.innerHTML = dia

    // A1
    let a1 = ''
    boards.forEach((b, i) => {
      if (!b.audio || !b.audio.filename) return
      const left = Math.round((b.time || 0) * ppm)
      const w = Math.max(4, Math.round((b.audio.duration || this.durationOf(b)) * ppm))
      a1 += `<div class="tt__clip tt__clip--aud" data-index="${i}" style="left:${left}px;width:${w}px"><canvas width="${w}" height="${ROW.a1 - 4}" data-audio="${esc(b.audio.filename)}"></canvas></div>`
    })
    this.rows.a1.innerHTML = a1
    this.rows.a1.querySelectorAll('canvas[data-audio]').forEach(c => this.drawWave(c))

    this.summaryEl.textContent = `${boards.length} ${boards.length === 1 ? 'board' : 'boards'} · ${this.opts.getSceneCount()} ${this.opts.getSceneCount() === 1 ? 'scene' : 'scenes'} · ${this.cameraCount()} ${this.cameraCount() === 1 ? 'camera' : 'cameras'}`
    this.updateReadout()
    this.movePlayhead()
  }

  clip (kind, from, to, text, index, extra) {
    const ppm = this.pxPerMs
    return `<div class="tt__clip tt__clip--${kind}${extra ? ' ' + extra : ''}" data-index="${index}" style="left:${Math.round(from * ppm)}px;width:${Math.max(4, Math.round((to - from) * ppm) - 2)}px" title="${esc(text)}"><span>${esc(text)}</span></div>`
  }

  // Wellenform: je Pixelspalte Minimum/Maximum der zugehoerigen Samples (Spaltenbreite = Dauer * Zoom, also zeitrichtig)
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
    } catch (e) { /* Audio noch nicht geladen */ }
  }

  displayMs () {
    if (this.scrubMs != null) return this.scrubMs
    const base = this.opts.getPlayheadMs()
    // Magnet aus: freie Position halten, solange das Board stillsteht (Abspielen/Boardwechsel loescht sie)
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

  /* ---------- Hilfen ---------- */
  contentX (e) { return e.clientX - this.contentEl.getBoundingClientRect().left }
  msAt (e) { return Math.max(0, this.contentX(e) / this.pxPerMs) }
  // Board, das die Zeit ms ueberdeckt (hinter dem Ende: letztes Board)
  indexAtMs (ms) {
    const boards = this.opts.getScene().boards
    let index = 0
    boards.forEach((b, i) => { if ((b.time || 0) <= ms) index = i })
    return index
  }

  // Seeks nacheinander abarbeiten (Boardwechsel ist asynchron), nur das letzte Ziel zaehlt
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

  /* ---------- Zeiger ---------- */
  onPointerDown (e) {
    if (e.button != null && e.button !== 0) return
    this.press = null // ein neuer Klick ersetzt einen unvollendeten (kein pointerup angekommen)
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
      // Rundgang 14: Griff bleibt waehrend des ganzen Ziehens hervorgehoben
      handle.classList.add('active')
      document.body.classList.add('tt-resizing')
      e.preventDefault()
      e.stopPropagation()
      return
    }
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
    // Playhead: Lineal, Fahne oder der rote Strich (+-3 px) in den Spuren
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
    // Magnet an: 100 ms, Shift 1 s; Magnet aus: einzelne Frames
    const fps = this.opts.getScene().fps || 24
    const snap = this.magnet ? (e.shiftKey ? 1000 : 100) : 1000 / fps
    const q = v => Math.round(Math.round(v / snap) * snap)
    const delta = (e.clientX - d.startX) / this.pxPerMs
    const setLabel = (clip, ms) => { const l = clip && clip.querySelector('.tt__label span'); if (l) l.textContent = (ms / 1000).toFixed(this.magnet ? 1 : 2) + 's' }
    if (d.edge === 'start') {
      // Rollschnitt: Schnitt verschieben, Gesamtlaenge bleibt gleich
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
    if (this.scrub) {
      this.scrub = false
      const ms = this.scrubMs
      this.scrubMs = null // Magnet an: Playhead rastet auf den Anfang des gewaehlten Boards ein
      this.free = this.magnet ? null : { ms, index: this.indexAtMs(ms) }
      this.lastX = -1
      this.seekTo(ms)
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

  /* ---------- V1 umsortieren ---------- */
  // Einfuegepositionen (0..n) und ihre x-Koordinate in Content-Pixeln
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
    // Einfuegen innerhalb der eigenen Auswahl aendert nichts: keine Marke
    const first = r.set[0], last = r.set[r.set.length - 1]
    const noop = best >= first && best <= last + 1
    r.noop = noop
    this.dropEl.style.display = noop ? 'none' : 'block'
    this.dropEl.style.left = Math.round(xs[best]) - 1 + 'px'
  }

  // Am Rand der Spuren automatisch scrollen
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

  /* ---------- CAM-Menue ---------- */
  openCamMenu (index, clipEl, e) {
    this.closeMenu()
    // Board waehlen (wie ein Klick auf V1), Menue wirkt auf die Kette bzw. das Board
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
    const item = (key, label, title) => `<a href="#" data-move="${key}" class="${key === active ? 'on' : ''}" title="${esc(title)}">${CameraMoveView.iconHtml(key)}<span>${esc(label)}</span></a>`
    const el = document.createElement('div')
    el.className = 'tt__menu'
    el.innerHTML = `<div class="tt__menu-title">Camera move · ${esc(boards[index].shot)}${pans.length > 1 ? ` → ${esc(boards[this.chainFrom(index).end].shot)}` : ''}</div>` +
      item('static', 'None', 'No camera move') +
      groups.map(g => '<div class="tt__menu-sep"></div>' + g.map(m => item(m.key, m.label, m.text)).join('')).join('')
    document.body.appendChild(el)
    this.menuEl = el
    // ueber dem Clip (bzw. der Zeigerposition), im Fenster halten
    const anchor = clipEl ? clipEl.getBoundingClientRect() : { left: e.clientX, top: this.rows.cam.getBoundingClientRect().top }
    const w = el.offsetWidth, h = el.offsetHeight
    el.style.left = Math.max(4, Math.min(anchor.left, window.innerWidth - w - 4)) + 'px'
    el.style.top = Math.max(4, anchor.top - h - 4) + 'px'
    el.addEventListener('pointerdown', ev => {
      const a = ev.target.closest('[data-move]')
      if (!a) return
      ev.preventDefault()
      ev.stopPropagation()
      const type = a.dataset.move
      this.closeMenu()
      // Kette: der erste Eintrag bekommt die Bewegung, die uebrigen Verbindungen entfallen (ausser bei „pan-next“)
      const indices = pans.length ? pans : [index]
      this.opts.onSetCameraMove(indices, type)
    })
  }

  closeMenu () {
    if (this.menuEl) { this.menuEl.remove(); this.menuEl = null }
    if (this.editorEl) { this.cancelEdit() }
  }

  /* ---------- DIA bearbeiten ---------- */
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
    if (this.opts.onTextInput) this.opts.onTextInput(true) // Tastenkuerzel der App pausieren, solange getippt wird
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(96, ta.scrollHeight) + 'px' }
    fit()
    ta.addEventListener('input', fit)
    ta.addEventListener('keydown', ev => {
      ev.stopPropagation() // Tastenkuerzel der App (Pfeile, Leertaste) nicht ausloesen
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

  destroy () { cancelAnimationFrame(this.raf) }
}

module.exports = TrackTimeline
