// Timeline mit Spuren (UI-KONZEPT.md, Station C): Lineal, Playhead, V1 Boards, CAM, DIA, A1.
// Reines DOM, keine Abhaengigkeit von etch. Daten kommen aus boardData (board.time/duration/dialogue/cameraMove/audio).
// Dauer ziehen: rechter Rand eines V1-Clips -> onSetDuration(index, ms).
const CameraMove = require('../shared/camera-move')

const ROW = { ruler: 24, v1: 60, cam: 22, dia: 22, a1: 44 }
const MIN_DURATION = 100 // ms
const PAD_END = 80 // Platz fuer "+" am Ende (px)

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
  // opts: { el, getScene(): boardData, getCurrentIndex(), getThumbSrc(board), getSceneLabel(),
  //         getPlayheadMs(), getAudioBuffer(filename), onSelect(index), onSeek(ms), onSetDuration(index, ms), onAdd(),
  //         transportEl (#playback), defaultTiming() }
  constructor (opts) {
    this.opts = opts
    this.el = opts.el
    this.visible = true
    this.fit = true
    this.pxPerMs = 0.1
    this.drag = null
    this.build()
    window.addEventListener('pointermove', e => this.onPointerMove(e))
    window.addEventListener('pointerup', e => this.onPointerUp(e))
    window.addEventListener('resize', () => { if (this.visible) this.render() })
    const tick = () => { this.movePlayhead(); this.raf = requestAnimationFrame(tick) }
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

    // Timecode + Zoom in der Transportleiste
    const tr = this.opts.transportEl
    this.timecodeEl = document.createElement('div')
    this.timecodeEl.id = 'tt-timecode'
    tr.appendChild(this.timecodeEl)
    this.zoomEl = document.createElement('div')
    this.zoomEl.id = 'tt-zoom'
    this.zoomEl.innerHTML = '<a href="#" data-z="out">−</a><a href="#" data-z="fit" class="on">Fit</a><a href="#" data-z="in">+</a>'
    tr.appendChild(this.zoomEl)
    this.zoomEl.addEventListener('pointerdown', e => {
      const a = e.target.closest('[data-z]')
      if (!a) return
      e.preventDefault()
      this.zoom(a.dataset.z)
    })

    this.contentEl.addEventListener('pointerdown', e => this.onPointerDown(e))
  }

  setVisible (v) {
    this.visible = v
    this.el.style.display = v ? 'flex' : 'none'
    this.timecodeEl.style.display = v ? 'block' : 'none'
    this.zoomEl.style.display = v ? 'flex' : 'none'
    if (v) this.render()
  }

  zoom (dir) {
    if (dir === 'fit') { this.fit = true } else {
      this.fit = false
      this.pxPerMs *= dir === 'in' ? 1.25 : 0.8
      this.pxPerMs = Math.min(2, Math.max(0.005, this.pxPerMs))
    }
    this.render()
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

  // Nur neu aufbauen, wenn sich Daten geaendert haben; sonst nur Auswahl nachziehen (z. B. beim Abspielen)
  refresh () {
    if (!this.visible) return
    const scene = this.opts.getScene()
    if (!scene) return
    const sig = JSON.stringify([
      scene.aspectRatio, this.pxPerMs, this.scrollEl.clientWidth,
      scene.boards.map(b => [b.uid, b.time, b.duration, b.dialogue, b.cameraMove, b.audio && b.audio.filename, b.shot, this.opts.getThumbSrc(b)])
    ])
    if (sig !== this.sig) return this.render()
    const cur = this.opts.getCurrentIndex()
    this.rows.v1.querySelectorAll('.tt__clip--board').forEach(c => c.classList.toggle('sel', Number(c.dataset.index) === cur))
  }

  render () {
    if (!this.visible) return
    const scene = this.opts.getScene()
    if (!scene) return
    const total = Math.max(1, this.totalMs())
    const avail = this.scrollEl.clientWidth || 800
    if (this.fit) this.pxPerMs = Math.max(0.005, (avail - PAD_END - 8) / total)
    const ppm = this.pxPerMs
    const width = Math.max(avail, Math.ceil(total * ppm) + PAD_END + 8)
    this.contentEl.style.width = width + 'px'
    this.zoomEl.querySelector('[data-z="fit"]').classList.toggle('on', this.fit)
    const cur = this.opts.getCurrentIndex()
    this.sig = JSON.stringify([
      scene.aspectRatio, this.pxPerMs, this.scrollEl.clientWidth,
      scene.boards.map(b => [b.uid, b.time, b.duration, b.dialogue, b.cameraMove, b.audio && b.audio.filename, b.shot, this.opts.getThumbSrc(b)])
    ])

    // Lineal: Ticks + Szenen-Marker
    const step = rulerStep(ppm)
    let ticks = ''
    for (let t = 0; t <= total; t += step) {
      ticks += `<div class="tt__tick" style="left:${Math.round(t * ppm)}px"><span>${tc(t)}</span></div>`
    }
    const label = this.opts.getSceneLabel()
    if (label) ticks += `<div class="tt__scene" style="left:0">${esc(label)}</div>`
    this.rows.ruler.innerHTML = ticks

    // V1 Boards
    let v1 = ''
    scene.boards.forEach((b, i) => {
      const left = Math.round((b.time || 0) * ppm)
      const w = Math.max(4, Math.round(this.durationOf(b) * ppm) - 2)
      const src = this.opts.getThumbSrc(b)
      const thumbW = Math.min(w, Math.round((ROW.v1 - 2) * (scene.aspectRatio || 1.78)))
      v1 += `<div class="tt__clip tt__clip--board${i === cur ? ' sel' : ''}" data-index="${i}" style="left:${left}px;width:${w}px">` +
        (src ? `<img draggable="false" src="${esc(src)}" style="width:${thumbW}px">` : `<div class="tt__noimg" style="width:${thumbW}px"></div>`) +
        (w - thumbW > 34 ? `<div class="tt__label"><b>${esc(b.shot)}</b><span>${(this.durationOf(b) / 1000).toFixed(1)}s</span></div>` : '') +
        `<div class="tt__handle" data-handle="${i}" title="Drag to change duration"></div></div>`
    })
    const endLeft = Math.round(total * ppm) + 4
    v1 += `<div class="tt__add" style="left:${endLeft}px" title="New board">+</div>`
    this.rows.v1.innerHTML = v1

    // CAM: Kamerabewegung je Board, "Pan ohne Schnitt" als ein Clip ueber zwei Boards
    let cam = ''
    const boards = scene.boards
    for (let i = 0; i < boards.length; i++) {
      const mv = boards[i].cameraMove
      if (!mv || !mv.type || mv.type === 'static') continue
      let end = i
      let text
      if (mv.type === 'pan-next') {
        while (end < boards.length - 1 && boards[end].cameraMove && boards[end].cameraMove.type === 'pan-next') end++
        text = `Pan · no cut ${boards[i].shot} → ${boards[end].shot}`
        const last = i
        i = end // Kette ist verbraucht
        cam += this.clip('cam', boards[last].time, boards[end].time + this.durationOf(boards[end]), text, last)
        continue
      }
      const m = CameraMove.MOVES.find(m => m.key === mv.type)
      text = m ? m.label : mv.type
      cam += this.clip('cam', boards[i].time, boards[i].time + this.durationOf(boards[i]), text, i)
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

    this.updateReadout()
    this.movePlayhead()
  }

  clip (kind, from, to, text, index) {
    const ppm = this.pxPerMs
    return `<div class="tt__clip tt__clip--${kind}" data-index="${index}" style="left:${Math.round(from * ppm)}px;width:${Math.max(4, Math.round((to - from) * ppm) - 2)}px" title="${esc(text)}"><span>${esc(text)}</span></div>`
  }

  drawWave (canvas) {
    try {
      const buf = this.opts.getAudioBuffer(canvas.dataset.audio)
      if (!buf) return
      const data = buf.getChannelData(0)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#7f8f7f'
      const w = canvas.width, h = canvas.height, amp = h / 2
      const step = Math.max(1, Math.ceil(data.length / w))
      for (let x = 0; x < w; x++) {
        let min = 1, max = -1
        for (let j = 0; j < step; j += 8) {
          const d = data[x * step + j]
          if (d < min) min = d
          if (d > max) max = d
        }
        ctx.fillRect(x, (1 + min) * amp, 1, Math.max(1, (max - min) * amp))
      }
    } catch (e) { /* Audio noch nicht geladen */ }
  }

  updateReadout () {
    const total = this.totalMs()
    const t = this.opts.getPlayheadMs()
    this.timecodeEl.innerHTML = `${tc(t)} <span>/ ${tc(total)}</span>`
  }

  movePlayhead () {
    if (!this.visible) return
    const t = this.opts.getPlayheadMs()
    const x = Math.round(t * this.pxPerMs)
    if (x !== this.lastX) {
      this.lastX = x
      this.playheadEl.style.left = x + 'px'
      this.updateReadout()
    }
  }

  onPointerDown (e) {
    const handle = e.target.closest('.tt__handle')
    if (handle) {
      const index = Number(handle.dataset.handle)
      const board = this.opts.getScene().boards[index]
      this.drag = { index, startX: e.clientX, dur0: this.durationOf(board), clip: handle.parentNode, dur: this.durationOf(board) }
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.target.closest('.tt__add')) {
      e.preventDefault()
      this.opts.onAdd()
      return
    }
    const clip = e.target.closest('.tt__clip')
    if (clip && clip.dataset.index != null) {
      this.opts.onSelect(Number(clip.dataset.index))
      return
    }
    if (e.target.closest('.tt__ruler')) {
      const x = e.clientX - this.contentEl.getBoundingClientRect().left
      this.opts.onSeek(Math.max(0, x / this.pxPerMs))
    }
  }

  onPointerMove (e) {
    if (!this.drag) return
    const d = this.drag
    // auf 100 ms einrasten, 1 s-Stufen mit Shift
    const raw = d.dur0 + (e.clientX - d.startX) / this.pxPerMs
    const snap = e.shiftKey ? 1000 : 100
    d.dur = Math.max(MIN_DURATION, Math.round(raw / snap) * snap)
    d.clip.style.width = Math.max(4, Math.round(d.dur * this.pxPerMs) - 2) + 'px'
  }

  onPointerUp (e) {
    if (!this.drag) return
    const d = this.drag
    this.drag = null
    if (d.dur !== d.dur0) this.opts.onSetDuration(d.index, d.dur)
    else this.render()
  }

  destroy () { cancelAnimationFrame(this.raf) }
}

module.exports = TrackTimeline
