// Start and end image of the camera move next to the board on the stage (Paket 2, 29.11.2026).
//
// Source: the same frames as the PDF (exporters/pdf/move-info.js: start/middle/end from the sheet the
// Shot Generator renders). Boards without a camera move (no sheet) show nothing.
// Placement: left and right of the board frame (the tool dock is avoided); if there is no room at the
// sides, small below the board; if there is no room at all, hidden.
const path = require('path')
const { moveInfo } = require('../exporters/pdf/move-info')

const GAP = 14
const MIN_W = 70

class MoveEnds {
  constructor ({ paneEl, dockEl, frame, getBoard, getAspect, getImagesPath }) {
    this.opts = { paneEl, dockEl, frame, getBoard, getAspect, getImagesPath }
    this.el = document.createElement('div')
    this.el.className = 'move-ends'
    this.el.innerHTML = ['start', 'end'].map(k =>
      `<div class="move-ends__cell" data-k="${k}"><div class="move-ends__cap"><b></b><span></span></div><canvas></canvas></div>`).join('')
    paneEl.appendChild(this.el)
    this.cells = [...this.el.querySelectorAll('.move-ends__cell')]
    this.images = new Map()
    this.key = null
    this.info = null
    this.layoutKey = null
    this.enabled = true
    const tick = () => {
      try { this.update() } catch (e) { /* stage not ready yet */ }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  setEnabled (v) { this.enabled = !!v; this.layoutKey = null }

  // board/sheet changed -> recompute the frames (moveInfo is pure, but not free)
  infoOf (board) {
    const s = board && (board.cameraMoveSheet || (board.cameraMove && board.cameraMove.url ? board.cameraMove : null))
    const camKeys = board && board.sg && board.sg.data && board.sg.data.activeCamera
    const key = board ? `${board.uid}|${s ? s.url + ':' + (s.rev || 0) + ':' + s.frames : '-'}|${camKeys || ''}|${board.duration || ''}` : '-'
    if (key !== this.key) {
      this.key = key
      this.layoutKey = null
      let info = null
      try { info = board ? moveInfo(board, this.opts.getAspect()) : null } catch (e) { info = null }
      this.info = info && info.frames && info.frameFiles ? info : null
    }
    return this.info
  }

  image (file, rev) {
    const full = path.join(this.opts.getImagesPath(), file)
    const k = full + '?' + (rev || 0)
    let img = this.images.get(k)
    if (!img) {
      if (this.images.size > 12) this.images.clear()
      img = new Image()
      img.onload = img.onerror = () => { this.layoutKey = null }
      img.src = 'file:///' + full.replace(/\\/g, '/').replace(/^\/+/, '') + '?' + (rev || 0)
      this.images.set(k, img)
    }
    return img
  }

  hide () {
    if (this.el.style.display !== 'none') this.el.style.display = 'none'
  }

  update () {
    const board = this.opts.getBoard()
    const info = this.enabled ? this.infoOf(board) : null
    const f = info ? this.opts.frame() : null
    const pane = this.opts.paneEl
    if (!info || !f || f.w < 40 || pane.offsetParent === null) { this.hide(); this.layoutKey = null; return }
    const pw = pane.clientWidth, ph = pane.clientHeight
    // area the dock covers, in pane coordinates
    let dockRight = 0
    const dock = this.opts.dockEl
    if (dock && dock.offsetParent !== null) {
      const dr = dock.getBoundingClientRect(), pr = pane.getBoundingClientRect()
      dockRight = Math.max(0, dr.right - pr.left)
    }
    const layoutKey = [Math.round(f.x), Math.round(f.y), Math.round(f.w), Math.round(f.h), pw, ph, Math.round(dockRight), this.key].join(',')
    if (layoutKey === this.layoutKey) return
    const aspect = f.w / f.h
    const leftRoom = f.x - dockRight - 2 * GAP
    const rightRoom = pw - (f.x + f.w) - 2 * GAP
    const capH = 18
    let w, pos
    const side = Math.min(leftRoom, rightRoom, f.w * 0.42, 260)
    if (side >= MIN_W) {
      w = side
      const h = w / aspect
      const top = Math.max(4, f.y + f.h / 2 - (h + capH) / 2)
      pos = [
        { left: f.x - GAP - w, top },
        { left: f.x + f.w + GAP, top }
      ]
    } else {
      const below = ph - (f.y + f.h) - GAP - capH - 4
      w = Math.min(f.w * 0.3, below * aspect, 200)
      if (!(w >= MIN_W)) { this.hide(); this.layoutKey = layoutKey; return }
      const top = f.y + f.h + GAP
      pos = [
        { left: f.x, top },
        { left: f.x + f.w - w, top }
      ]
    }
    const h = Math.round(w / aspect)
    w = Math.round(w)
    let allLoaded = true
    const sheetRev = info.sheet && info.sheet.rev
    ;[0, 2].forEach((fi, n) => {
      const cell = this.cells[n]
      cell.style.left = Math.round(pos[n].left) + 'px'
      cell.style.top = Math.round(pos[n].top) + 'px'
      cell.style.width = w + 'px'
      const cap = info.captions[fi] || ''
      const time = cap.replace(/\s*(START|END)\s*/, '').trim()
      cell.querySelector('b').textContent = n === 0 ? 'Start' : 'End'
      cell.querySelector('span').textContent = time
      const cv = cell.querySelector('canvas')
      const dpr = window.devicePixelRatio || 1
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
      cv.style.width = w + 'px'; cv.style.height = h + 'px'
      const ctx = cv.getContext('2d')
      ctx.fillStyle = '#1b1b1b'
      ctx.fillRect(0, 0, cv.width, cv.height)
      const img = this.image(info.frameFiles[fi], sheetRev)
      if (img.complete && img.naturalWidth) {
        const [sx, sy, sw, sh] = info.frames[fi]
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height)
      } else if (!img.complete) {
        allLoaded = false // a broken file counts as complete and stays dark
      }
    })
    this.el.style.display = 'block'
    // redraw once the images are there
    this.layoutKey = allLoaded ? layoutKey : null
  }
}

module.exports = MoveEnds
