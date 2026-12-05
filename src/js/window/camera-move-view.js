// Camera arrows in the main window: own layer over the board (SVG), selection in the board panel,
// connection of two boards in the thumbnail strip. Geometry: shared/camera-move.js
const CameraMove = require('../shared/camera-move')
const MoveInfo = require('../exporters/pdf/move-info')
const FigureMove = require('../shared/figure-move')
const log = require('../shared/storyboarder-electron-log')

const NS = 'http://www.w3.org/2000/svg'
const SHOW_KEY = 'sb.cameraMove.show'
const SNAP_KEY = 'sb.cameraMove.snap'
const SNAP_PX = 8 // snap range in screen pixels
const SNAP_LINES = [[1 / 3, 'Thirds'], [0.5, 'Center'], [2 / 3, 'Thirds']]

const ICONS = {
  'static': `<rect x="7" y="4" width="20" height="14" fill="none" stroke="#777"/>`,
  'zoom-in': `<rect x="2" y="2" width="30" height="18" fill="none" stroke="#777"/><rect x="12" y="7" width="12" height="7" fill="none" stroke="currentColor"/><path d="M3 3 L11 7 M31 3 L24 7 M31 19 L24 14 M3 19 L12 14" stroke="currentColor"/>`,
  'zoom-out': `<rect x="2" y="2" width="30" height="18" fill="none" stroke="#777"/><rect x="12" y="7" width="12" height="7" fill="none" stroke="currentColor"/><path d="M11 7 L3 3 M24 7 L31 3 M24 14 L31 19 M12 14 L3 19" stroke="currentColor"/>`,
  'push-in': `<rect x="7" y="5" width="20" height="12" fill="none" stroke="#777"/><path d="M1 1 L9 7 M33 1 L25 7 M33 21 L25 15 M1 21 L9 15" stroke="currentColor" stroke-width="3"/>`,
  'pull-out': `<rect x="7" y="5" width="20" height="12" fill="none" stroke="#777"/><path d="M9 7 L1 1 M25 7 L33 1 M25 15 L33 21 M9 15 L1 21" stroke="currentColor" stroke-width="3"/>`,
  'track-right': `<rect x="2" y="4" width="22" height="14" fill="none" stroke="#777"/><path d="M16 11 L32 11 M27 6 L32 11 L27 16" stroke="currentColor" stroke-width="3" fill="none"/>`,
  'track-left': `<rect x="10" y="4" width="22" height="14" fill="none" stroke="#777"/><path d="M18 11 L2 11 M7 6 L2 11 L7 16" stroke="currentColor" stroke-width="3" fill="none"/>`,
  'pan': `<rect x="1" y="5" width="16" height="11" fill="none" stroke="#777"/><rect x="17" y="5" width="16" height="11" fill="none" stroke="#777"/><path d="M16 3 L32 3 M3 18 L17 18" stroke="currentColor"/>`,
  'tilt': `<rect x="9" y="1" width="16" height="10" fill="none" stroke="#777"/><rect x="9" y="11" width="16" height="10" fill="none" stroke="#777"/><path d="M7 20 L7 2 M27 20 L27 2" stroke="currentColor"/>`,
  'arc-right': `<ellipse cx="17" cy="15" rx="13" ry="4" fill="none" stroke="#777"/><rect x="14" y="4" width="6" height="9" fill="none" stroke="#777"/><path d="M4 16 Q17 23 29 15" stroke="currentColor" stroke-width="3" fill="none"/><path d="M25 11 L32 14 L27 19 Z" fill="currentColor"/>`,
  'arc-left': `<ellipse cx="17" cy="15" rx="13" ry="4" fill="none" stroke="#777"/><rect x="14" y="4" width="6" height="9" fill="none" stroke="#777"/><path d="M30 16 Q17 23 5 15" stroke="currentColor" stroke-width="3" fill="none"/><path d="M9 11 L2 14 L7 19 Z" fill="currentColor"/>`,
  'dolly-zoom-out': `<rect x="7" y="5" width="20" height="12" fill="none" stroke="#777"/><rect x="13" y="8" width="8" height="6" fill="none" stroke="currentColor"/><path d="M7 5 L1 1 M27 5 L33 1 M27 17 L33 21 M7 17 L1 21" stroke="currentColor" stroke-width="3"/><path d="M17 1 L17 7 M17 21 L17 15" stroke="currentColor"/>`,
  'dolly-zoom-in': `<rect x="7" y="5" width="20" height="12" fill="none" stroke="#777"/><rect x="13" y="8" width="8" height="6" fill="none" stroke="currentColor"/><path d="M1 1 L7 5 M33 1 L27 5 M33 21 L27 17 M1 21 L7 17" stroke="currentColor" stroke-width="3"/><path d="M17 7 L17 1 M17 15 L17 21" stroke="currentColor"/>`,
  'pan-next': `<rect x="1" y="5" width="14" height="11" fill="#555"/><rect x="19" y="5" width="14" height="11" fill="#555"/><path d="M14 3 L32 3 M2 18 L19 18" stroke="currentColor"/>`
}
const icon = key => `<svg viewBox="0 0 34 22">${ICONS[key] || ''}</svg>`

// Inspector tiles: one tile per move family, the direction (left/right, in/out) sits below as a segment.
// [tile key = default type, label, types of the family with direction label]
const FAMILIES = [
  ['static', 'Static', [['static']]],
  ['push-in', 'Push in', [['push-in']]],
  ['pull-out', 'Pull out', [['pull-out']]],
  ['pan', 'Pan', [['pan']]],
  ['tilt', 'Tilt', [['tilt']]],
  ['track-right', 'Track', [['track-left', 'Left'], ['track-right', 'Right']]],
  ['zoom-in', 'Zoom', [['zoom-in', 'In'], ['zoom-out', 'Out']]],
  ['arc-right', 'Arc', [['arc-left', 'Left'], ['arc-right', 'Right']]],
  ['dolly-zoom-out', 'Dolly zoom', [['dolly-zoom-in', 'Push in'], ['dolly-zoom-out', 'Pull out']]],
  ['pan-next', 'Pan into next', [['pan-next']]]
]
const familyOf = type => FAMILIES.find(f => f[2].some(t => t[0] === type))

const readShow = () => { try { return localStorage.getItem(SHOW_KEY) !== '0' } catch (e) { return true } }
const readSnap = () => { try { return localStorage.getItem(SNAP_KEY) !== '0' } catch (e) { return true } }
const writeSnap = v => { try { localStorage.setItem(SNAP_KEY, v ? '1' : '0') } catch (e) {} }
const writeShow = v => { try { localStorage.setItem(SHOW_KEY, v ? '1' : '0') } catch (e) {} }

class CameraMoveView {
  // opts: { paneEl, panelAnchorEl, sketchPane, getBoard, getNextBoard, getImageSrc, canEdit, beforeChange, afterChange, onShowChange, onTextChange }
  constructor (opts) {
    this.opts = opts
    this.show = readShow()
    this.snap = readSnap()
    this.altDown = false
    this.snapInfo = null
    this.moreOpen = false
    this.frameKey = ''
    this.drag = null

    this.svg = document.createElementNS(NS, 'svg')
    this.svg.classList.add('camera-move-layer')
    opts.paneEl.appendChild(this.svg)
    this.svg.addEventListener('pointerdown', this.onPointerDown.bind(this))
    window.addEventListener('pointermove', this.onPointerMove.bind(this))
    window.addEventListener('pointerup', this.onPointerUp.bind(this))
    // Alt = drag freely without snapping (can be toggled during the drag too)
    const alt = e => { if (e.key === 'Alt' && this.altDown !== (e.type === 'keydown')) { this.altDown = e.type === 'keydown'; if (this.drag) this.updateSnap() } }
    window.addEventListener('keydown', alt)
    window.addEventListener('keyup', alt)

    this.buildPanel()

    const tick = () => {
      // the frame follows zoom/pan/size of the drawing canvas
      const f = this.frame()
      const key = f ? [f.x, f.y, f.w, f.h].map(Math.round).join(',') : ''
      if (key !== this.frameKey) { this.frameKey = key; this.renderLayer() }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  aspect () { return this.opts.getAspectRatio ? this.opts.getAspectRatio() : 16 / 9 }

  /* ---------- Movement of keyframed characters/objects (section in the board panel) ---------- */
  buildFigurePanel () {
    const el = document.createElement('div')
    el.className = 'figure-move-panel'
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-fig-color]')
      if (!a) return
      e.preventDefault()
      const order = FigureMove.COLOR_ORDER
      this.setFigure(a.dataset.figColor, { color: order[(order.indexOf(a.dataset.color) + 1) % order.length] })
    })
    el.addEventListener('change', e => {
      const t = e.target
      if (t.dataset.figOn) this.setFigure(t.dataset.figOn, { on: t.checked })
      if (t.dataset.figHeight) this.setFigure(t.dataset.figHeight, { height: t.value })
    })
    this.opts.panelAnchorEl.appendChild(el)
    this.figPanel = el
  }

  setFigure (id, patch) {
    const board = this.board()
    if (!board || !this.opts.canEdit()) return
    const e = FigureMove.analyze(board).find(x => x.id === id)
    if (!e) return
    this.opts.beforeChange()
    board.figureMoves = { ...(board.figureMoves || {}), [id]: { ...e.settings, ...patch } }
    this.opts.afterChange()
  }

  renderFigures () {
    const el = this.figPanel
    if (!el) return
    let list = []
    try { list = FigureMove.analyze(this.board()) } catch (e) { list = [] }
    el.style.display = list.length ? '' : 'none'
    if (!list.length) { el.innerHTML = ''; return }
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    const dis = this.opts.canEdit() ? '' : ' disabled'
    el.innerHTML = `<div class="figure-move-panel__head"><span class="bm-k">Movement</span><span class="sp"></span><span class="figure-move-panel__hint" title="Arrows and text are derived from the keyframes of characters and objects (Shot Generator). The Arrows switch on the stage hides all arrows.">Auto from keyframes</span></div>` +
      list.map(e => {
        const s = e.settings
        const turnOnly = e.kind === 'turn' || e.kind === 'none'
        const opts = FigureMove.HEIGHTS.filter(h => !turnOnly || h === 'text')
          .map(h => `<option value="${h}"${(turnOnly ? 'text' : s.height) === h ? ' selected' : ''}>${FigureMove.HEIGHT_LABELS[h]}</option>`).join('')
        const c = FigureMove.COLORS[s.color]
        return `<div class="figure-move-panel__row${s.on ? '' : ' off'}">
          <label title="Show arrow and text for this ${e.type}"><input type="checkbox" data-fig-on="${esc(e.id)}"${s.on ? ' checked' : ''}${dis}><span>${esc(e.name)}</span></label>
          <span class="figure-move-panel__kind">${esc(FigureMove.kindLabel(e))}</span>
          <select data-fig-height="${esc(e.id)}" title="${turnOnly ? 'No change of place: text only' : 'Height of the arrow'}"${turnOnly ? ' disabled' : dis}>${opts}</select>
          <a href="#" class="figure-move-panel__color" data-fig-color="${esc(e.id)}" data-color="${s.color}" style="background:${c.fill}" title="Arrow color (click to change)"></a>
        </div>`
      }).join('')
  }

  arrowSize () { return this.opts.getArrowSize ? this.opts.getArrowSize() : 'large' }
  // global default of the arrow overhang (prefs), the board's own value wins
  overhangDefault () { return this.opts.getArrowOverhang ? this.opts.getArrowOverhang() : CameraMove.DEFAULT_OVERHANG }

  setSnap (v) {
    this.snap = !!v
    writeSnap(this.snap)
    if (this.opts.onSnapChange) this.opts.onSnapChange(this.snap)
  }

  board () { return this.opts.getBoard() }
  move () { const b = this.board(); return b && b.cameraMove }

  // board rectangle in coordinates of the pane element
  frame () {
    const sp = this.opts.sketchPane.sketchPane
    if (!sp || !sp.sketchPaneContainer || !sp.app) return null
    const c = sp.sketchPaneContainer
    const view = sp.app.view
    const s = view.clientWidth / (sp.app.renderer.width || 1)
    const a = c.toGlobal({ x: 0, y: 0 }), b = c.toGlobal({ x: sp.width, y: sp.height })
    const vr = view.getBoundingClientRect(), pr = this.opts.paneEl.getBoundingClientRect()
    const ox = vr.left - pr.left, oy = vr.top - pr.top
    return { x: ox + a.x * s, y: oy + a.y * s, w: (b.x - a.x) * s, h: (b.y - a.y) * s }
  }

  /* ---------- Layer over the board ---------- */
  renderLayer () {
    const svg = this.svg
    const mv = this.move()
    const f = this.frame()
    if (!this.show || !f || f.w < 10) { svg.innerHTML = ''; return }
    // movement arrows of keyframed characters/objects, under the camera arrows
    let figHtml = ''
    try { figHtml = FigureMove.toSVG(FigureMove.layout(this.board(), this.aspect()), f) } catch (e) { log.warn('Movement arrows: could not lay out', e) }
    if (!mv) { svg.innerHTML = figHtml; return }
    const { prims, handles, secondRect } = CameraMove.layout(mv, f, { size: this.arrowSize(), overhang: CameraMove.overhangOf(mv, this.overhangDefault()) })
    let html = ''
    // arrows reaching beyond the image (overhang): a margin around the board, like the cell in the PDF
    const ovTypes = [mv.type, ...(Array.isArray(mv.extra) ? mv.extra.map(x => x && x.type) : [])]
    const over = ovTypes.some(t => CameraMove.HAS_OVERHANG.includes(t)) ? CameraMove.primsOverflow(prims, f) : 0
    if (over > 0.5) {
      const m = over + 8 * f.w / 360
      const r = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`
      html += `<path class="camera-move-layer__margin" fill-rule="evenodd" d="${r(f.x - m, f.y - m, f.w + 2 * m, f.h + 2 * m)} ${r(f.x, f.y, f.w, f.h)}"/>`
    }
    if (mv.type === 'pan-next' && secondRect) {
      // next board as a second frame
      const next = this.opts.getNextBoard()
      const src = next && this.opts.getImageSrc(next)
      if (src) html += `<image href="${src}" x="${secondRect.x}" y="${secondRect.y}" width="${secondRect.w}" height="${secondRect.h}" preserveAspectRatio="none" opacity="0.92"/>`
      html += `<rect x="${secondRect.x}" y="${secondRect.y}" width="${secondRect.w}" height="${secondRect.h}" fill="none" stroke="#000" stroke-width="2"/>`
      if (next) html += `<text x="${secondRect.x + 6}" y="${secondRect.y + secondRect.h + 18}" class="camera-move-layer__label">→ ${next.shot}</text>`
    }
    html += figHtml + this.snapHtml(f) + CameraMove.toSVG(prims)
    // handles only when editable; the fill stays empty so you can keep drawing inside the target frame
    if (this.opts.canEdit()) {
      for (const h of handles) {
        if (h.kind === 'corner') html += `<circle cx="${h.x}" cy="${h.y}" r="8" class="camera-move-layer__corner" data-drag="corner"/>`
        else html += `<rect x="${h.x}" y="${h.y}" width="${h.w}" height="${h.h}" class="camera-move-layer__handle" data-drag="${h.kind}"/>`
      }
    }
    svg.innerHTML = html
  }

  onPointerDown (e) {
    const kind = e.target.getAttribute && e.target.getAttribute('data-drag')
    if (!kind) return
    e.preventDefault()
    e.stopPropagation()
    const mv = this.move()
    this.opts.beforeChange()
    this.altDown = !!e.altKey
    this.drag = { kind, x: e.clientX, y: e.clientY, f: this.frame(), t: { ...CameraMove.defaults(mv.type).target, ...mv.target }, s: CameraMove.secondOffset(mv) }
  }

  onPointerMove (e) {
    const d = this.drag
    if (!d) return
    const mv = this.move()
    if (!mv) return
    const dx = (e.clientX - d.x) / d.f.w, dy = (e.clientY - d.y) / d.f.h
    const { clamp } = CameraMove
    this.altDown = !!e.altKey
    d.dx = dx; d.dy = dy
    if (d.kind === 'target' || d.kind === 'corner') { this.updateSnap(); return }
    if (d.kind === 'second') {
      mv.second = mv.type === 'tilt'
        ? { dx: 0, dy: clamp(d.s.dy + dy, -1, 1) }
        : { dx: clamp(d.s.dx + dx, -1.1, 1.1), dy: 0 }
    }
    this.renderLayer()
  }

  // Snapping of the target frame (edges/center to thirds lines and image center); Alt or the switch turned off = free
  updateSnap () {
    const d = this.drag, mv = this.move()
    this.snapInfo = null
    if (!d || !mv || (d.kind !== 'target' && d.kind !== 'corner')) return
    const { clamp } = CameraMove
    const f = d.f // the target frame has the board's aspect ratio: height fraction = width fraction w
    let cx, cy, w
    if (d.kind === 'target') { cx = d.t.cx + d.dx; cy = d.t.cy + d.dy; w = d.t.w } else { cx = d.t.cx; cy = d.t.cy; w = d.t.w + d.dx * 2 }
    const snapping = this.snap && !this.altDown
    if (snapping) {
      const tolX = SNAP_PX / f.w, tolY = SNAP_PX / f.h
      // Candidates { val, apply(line) }: the nearest line within snapping range wins
      const pick = (cands, tol) => {
        let best = null
        for (const c of cands) for (const [line, name] of SNAP_LINES) { const dist = Math.abs(c.val - line); if (dist <= tol && (!best || dist < best.dist)) best = { dist, line, name, c } }
        return best
      }
      if (d.kind === 'target') {
        const h = w
        const bx = pick([{ val: cx, apply: l => { cx = l } }, { val: cx - w / 2, apply: l => { cx = l + w / 2 } }, { val: cx + w / 2, apply: l => { cx = l - w / 2 } }], tolX)
        const by = pick([{ val: cy, apply: l => { cy = l } }, { val: cy - h / 2, apply: l => { cy = l + h / 2 } }, { val: cy + h / 2, apply: l => { cy = l - h / 2 } }], tolY)
        this.snapInfo = {}
        if (bx) { bx.c.apply(bx.line); this.snapInfo.x = { line: bx.line, name: bx.name } }
        if (by) { by.c.apply(by.line); this.snapInfo.y = { line: by.line, name: by.name } }
      } else {
        // Resize: the four edges snap (center stays fixed), the width follows
        const bxs = pick([{ val: cx - w / 2, apply: l => { w = (cx - l) * 2 } }, { val: cx + w / 2, apply: l => { w = (l - cx) * 2 } }], tolX)
        const bys = pick([{ val: cy - w / 2, apply: l => { w = (cy - l) * 2 } }, { val: cy + w / 2, apply: l => { w = (l - cy) * 2 } }], tolY)
        const best = bxs && bys ? (bxs.dist <= bys.dist ? ['x', bxs] : ['y', bys]) : bxs ? ['x', bxs] : bys ? ['y', bys] : null
        if (best) { best[1].c.apply(best[1].line); this.snapInfo = { [best[0]]: { line: best[1].line, name: best[1].name } } }
      }
    }
    mv.target = { ...d.t, cx: clamp(cx, 0.1, 0.9), cy: clamp(cy, 0.1, 0.9), w: clamp(w, 0.12, 0.9) }
    this.snapRaster = snapping
    this.renderLayer()
  }

  // Thirds grid while grabbing (white line with a dark underline), active line in the accent color with a label
  snapHtml (f) {
    if (!this.drag || !this.snapRaster || (this.drag.kind !== 'target' && this.drag.kind !== 'corner')) return ''
    const X = u => f.x + f.w * u, Y = u => f.y + f.h * u
    const ln = (x1, y1, x2, y2, st, sw, op) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${st}" stroke-width="${sw}" stroke-opacity="${op}"/>`
    let g = ''
    for (const u of [1 / 3, 2 / 3]) g += ln(X(u), f.y, X(u), f.y + f.h, '#000', 2.5, 0.35) + ln(f.x, Y(u), f.x + f.w, Y(u), '#000', 2.5, 0.35)
    for (const u of [1 / 3, 2 / 3]) g += ln(X(u), f.y, X(u), f.y + f.h, '#fff', 1, 0.7) + ln(f.x, Y(u), f.x + f.w, Y(u), '#fff', 1, 0.7)
    const si = this.snapInfo || {}
    const tag = (x, y, text) => `<rect x="${x}" y="${y}" width="${text.length * 6 + 10}" height="15" rx="3" fill="#7c6aef"/><text x="${x + 5}" y="${y + 11}" font-size="10" fill="#fff" font-family="sans-serif">${text}</text>`
    const mv = this.move(), t = Object.assign({ cx: 0.6, cy: 0.42, w: 0.42 }, mv && mv.target)
    const bottom = Y(t.cy + t.w / 2)
    if (si.x) g += ln(X(si.x.line), f.y, X(si.x.line), f.y + f.h, '#7c6aef', 2, 1) + tag(X(si.x.line) + 6, bottom + 4, si.x.name)
    if (si.y) g += ln(f.x, Y(si.y.line), f.x + f.w, Y(si.y.line), '#7c6aef', 2, 1) + tag(f.x + 6, Y(si.y.line) + 4, si.y.name)
    return `<g class="camera-move-layer__snap" pointer-events="none">${g}</g>`
  }

  onPointerUp () {
    if (!this.drag) return
    this.drag = null
    this.snapInfo = null
    this.snapRaster = false
    this.renderLayer()
    this.opts.afterChange()
  }

  /* ---------- Panel on the right (board metadata) ---------- */
  buildPanel () {
    const el = document.createElement('div')
    el.className = 'camera-move-panel'
    const tip = key => key === 'static' ? 'Static – no camera move' : ((CameraMove.MOVES.find(m => m.key === key) || {}).text || '')
    const tile = ([key, label, types]) => `<a href="#" class="cm-tile" data-tile="${key}" data-tip="${label}" data-tip-text="${types.length > 1 ? 'Pick the direction below.' : tip(key)}">${icon(key)}<span>${label}</span></a>`
    const dirs = FAMILIES.filter(f => f[2].length > 1).map(([key, , types]) =>
      `<span class="cm-seg" data-dir-of="${key}">${types.map(([t, l]) => `<a href="#" class="chip" data-move="${t}" data-tip="${l}" data-tip-text="${tip(t)}">${l}</a>`).join('')}</span>`).join('')
    el.innerHTML = `
      <div class="cm-tiles">${FAMILIES.map(tile).join('')}</div>
      <div class="cm-dir"><span class="bm-k">Direction</span>${dirs}</div>
      <div class="camera-move-panel__suggest" style="display:none">Suggested: <b data-sug-name></b><a href="#" class="bm-mini" data-use data-tip="Use suggestion" data-tip-text="Takes the camera move the Shot Generator suggests.">Use</a></div>
      <div class="camera-move-panel__opts">
        <span class="bm-k">Arrow</span>
        <span class="camera-move-panel__colors">
          ${Object.keys(CameraMove.COLORS).map(k => `<a href="#" data-color="${k}" style="background:${CameraMove.COLORS[k].fill}" title="${k}"></a>`).join('')}
        </span>
        <span class="sp"></span>
        <span class="camera-move-panel__tgt"><span class="bm-k">Target frame</span><a href="#" class="bm-sw" data-target-toggle data-tip="Target frame" data-tip-text="Shows or hides the marked target area. The arrows stay."><span></span></a></span>
      </div>
      <div class="camera-move-panel__opts camera-move-panel__ov">
        <span class="bm-k" data-tip="Overhang" data-tip-text="How far the push/pull arrows reach out of the image. The default comes from the preferences.">Overhang</span>
        <span class="camera-move-panel__chips">
          <a href="#" class="chip" data-ov="default" data-tip="Default" data-tip-text="Uses the overhang set in the preferences."></a>
          ${CameraMove.OVERHANG_LABELS.map(([k, l]) => `<a href="#" class="chip" data-ov="${k}">${l}</a>`).join('')}
        </span>
      </div>
      <div class="camera-move-panel__textrow">
        <textarea class="camera-move-panel__text" rows="2" spellcheck="false" data-tip="Move text" data-tip-text="Text under the board and in the PDF. Leave empty for the automatic text." data-tip-place="top"></textarea>
        <a href="#" class="camera-move-panel__auto" data-auto data-tip="Auto text" data-tip-text="Goes back to the automatic text.">↺ Auto</a>
      </div>`
    // custom caption text: optionally sits in its own section (inspector "Caption")
    this.textRow = el.querySelector('.camera-move-panel__textrow')
    this.textEl = this.textRow.querySelector('textarea')
    this.autoEl = this.textRow.querySelector('[data-auto]')
    const onClick = e => {
      const a = e.target.closest('a')
      if (!a) return
      e.preventDefault()
      if (!this.opts.canEdit()) return
      if (a.dataset.tile) {
        if (a.classList.contains('unavailable')) return
        // same family: keep the chosen direction
        const mv = this.move()
        if (familyOf(mv ? mv.type : 'static') !== familyOf(a.dataset.tile)) this.setType(a.dataset.tile)
        return
      }
      if (a.dataset.auto != null) { this.setText(''); return }
      if (a.dataset.use != null) { this.useSuggestion(); return }
      if (a.dataset.targetToggle != null) { this.toggleTarget(); return }
      if (a.dataset.ov) { this.setOverhang(a.dataset.ov); return }
      if (a.dataset.move) this.setType(a.dataset.move)
      if (a.dataset.color) this.setColor(a.dataset.color)
    }
    el.addEventListener('click', onClick)
    if (this.opts.captionAnchorEl) {
      this.opts.captionAnchorEl.appendChild(this.textRow)
      this.textRow.addEventListener('click', onClick)
    }
    // "Auto" button sits in the header of the caption field (inspector, Text block)
    if (this.opts.captionHeadEl) {
      this.opts.captionHeadEl.appendChild(this.autoEl)
      this.autoEl.addEventListener('click', onClick)
    }
    // custom text: one undo step per edit (first input until leaving the field)
    const ta = this.textEl
    ta.addEventListener('input', () => {
      const board = this.board()
      if (!board || !board.cameraMove || !this.opts.canEdit()) return
      if (!this.typing) { this.opts.beforeChange(); this.typing = true }
      board.cameraMove.text = ta.value
      if (!ta.value.trim()) delete board.cameraMove.text
      this.autoEl.style.visibility = board.cameraMove.text ? '' : 'hidden'
      this.renderLayer()
      if (this.opts.onTextChange) this.opts.onTextChange()
    })
    ta.addEventListener('blur', () => {
      if (!this.typing) return
      this.typing = false
      this.opts.afterChange()
    })
    this.opts.panelAnchorEl.appendChild(el)
    this.panel = el
    this.buildFigurePanel()
  }

  // Toggle the arrow layer (the only switch: "Arrows" segment on the stage); only touches the layer
  setShow (v) {
    this.show = !!v
    writeShow(this.show)
    this.renderLayer()
    if (this.opts.onShowChange) this.opts.onShowChange(this.show)
  }

  setType (type) {
    const board = this.board()
    if (!board) return
    this.opts.beforeChange()
    CameraMoveView.applyType(board, type)
    this.opts.afterChange()
    this.fitIfNeeded()
    if (this.opts.onMoveSet) {
      const m = CameraMove.MOVES.find(m => m.key === type)
      this.opts.onMoveSet(type === 'static' ? 'Camera move removed' : `Camera move: ${m ? m.label : type}`)
    }
  }

  // Suggestion from the camera keyframes of the Shot Generator (same derivation as the PDF: direction,
  // end frame, pan/tilt angle, orbit, combos), only if the board doesn't have its own move yet.
  // Fallback: shotMeta.move (older scenes without keyframes).
  suggestedArrow () {
    const board = this.board()
    if (!board || board.cameraMove || !board.sg || !board.sg.data) return null
    let a = null
    try { a = MoveInfo.suggestedArrow(board, this.opts.getAspectRatio ? this.opts.getAspectRatio() : 16 / 9) } catch (e) { a = null; log.warn(`Camera arrows: could not derive the arrow from the keyframes (board ${board && board.uid})`, e) }
    if (a && CameraMove.MOVES.some(x => x.key === a.type)) return a
    const m = board.sg.data.shotMeta && board.sg.data.shotMeta.move
    return m && m !== 'static' && m !== 'pan-next' && CameraMove.MOVES.some(x => x.key === m) ? { type: m } : null
  }

  suggestedMove () { const a = this.suggestedArrow(); return a ? a.type : null }

  useSuggestion () {
    const board = this.board()
    const a = this.suggestedArrow()
    if (!board || !a) return
    this.opts.beforeChange()
    board.cameraMove = { ...CameraMove.defaults(a.type), ...a }
    this.opts.afterChange()
    this.fitIfNeeded()
    if (this.opts.onMoveSet) this.opts.onMoveSet(`Camera move: ${CameraMoveView.moveLabel(a.type)}`)
  }

  setText (text) {
    const board = this.board()
    if (!board || !board.cameraMove) return
    this.opts.beforeChange()
    if (text) board.cameraMove.text = text
    else delete board.cameraMove.text
    this.opts.afterChange()
  }

  toggleTarget () {
    const board = this.board()
    if (!board || !board.cameraMove) return
    this.opts.beforeChange()
    if (board.cameraMove.hideTarget) delete board.cameraMove.hideTarget
    else board.cameraMove.hideTarget = true
    this.opts.afterChange()
  }

  // per board overhang ('default' = follow the preferences)
  setOverhang (key) {
    const board = this.board()
    if (!board || !board.cameraMove) return
    this.opts.beforeChange()
    if (key === 'default' || CameraMove.OVERHANG[key] == null) delete board.cameraMove.overhang
    else board.cameraMove.overhang = key
    this.opts.afterChange()
    this.fitIfNeeded()
  }

  setColor (color) {
    const board = this.board()
    if (!board || !board.cameraMove) return
    this.opts.beforeChange()
    board.cameraMove.color = color
    this.opts.afterChange()
  }

  // Arrows extend beyond the image edge: shrink the drawing canvas accordingly on selection,
  // for pan/tilt also shift it so start and end frames are centered together
  fitIfNeeded () {
    const mv = this.move()
    const sp = this.opts.sketchPane
    if (!mv || !this.show) return
    const two = CameraMove.TWO_FRAMES.includes(mv.type)
    const d = two ? CameraMove.secondOffset(mv) : { dx: 0, dy: 0 }
    const span = 1 + Math.max(Math.abs(d.dx), Math.abs(d.dy))
    // push/pull: the overhang (arrows and light margin outside the image) does not change the size, it reaches
    // into the free space around the board and may be cut off at the stage edge (Yannic 23.11.)
    const zoom = two ? Math.max(0.35, 0.92 / span) : 0.8
    // zoomCenter also resets the position, otherwise the shift would accumulate
    if (two || sp.sketchPane.zoom > zoom) sp.zoomCenter(Math.min(sp.sketchPane.zoom, zoom))
    if (two) {
      const c = sp.sketchPane.sketchPaneContainer
      c.position.x -= sp.sketchPane.width * c.scale.x * d.dx / 2
      c.position.y -= sp.sketchPane.height * c.scale.y * d.dy / 2
    }
  }

  // Called on every board change/redraw of the metadata
  render () {
    const mv = this.move()
    const type = mv ? mv.type : 'static'
    const editable = this.opts.canEdit()
    this.panel.classList.toggle('disabled', !editable)
    this.panel.querySelectorAll('[data-move]').forEach(a => a.classList.toggle('on', a.dataset.move === type))
    const sug = this.suggestedMove()
    this.panel.querySelectorAll('[data-move]').forEach(a => a.classList.toggle('suggested', a.dataset.move === sug))
    const fam = familyOf(type)
    const sugFam = sug ? familyOf(sug) : null
    // "Pan into next" needs a next board in the same scene; greyed out on the last board (unless already set)
    const noNext = !this.opts.getNextBoard() && type !== 'pan-next'
    this.panel.querySelectorAll('[data-tile]').forEach(a => {
      a.classList.toggle('on', !!fam && fam[0] === a.dataset.tile)
      a.classList.toggle('suggested', !!sugFam && sugFam[0] === a.dataset.tile)
      if (a.dataset.tile === 'pan-next') {
        if (!a.dataset.tipAvail) a.dataset.tipAvail = a.dataset.tipText || ''
        a.classList.toggle('unavailable', noNext)
        a.dataset.tipText = noNext ? 'Not available: this is the last board of the scene.' : a.dataset.tipAvail
      }
    })
    // direction segment only for families with two directions
    const dirFam = fam && fam[2].length > 1 ? fam[0] : null
    this.panel.querySelector('.cm-dir').style.display = dirFam ? '' : 'none'
    this.panel.querySelectorAll('[data-dir-of]').forEach(s => { s.style.display = s.dataset.dirOf === dirFam ? '' : 'none' })
    this.panel.querySelector('.camera-move-panel__suggest').style.display = sug ? '' : 'none'
    if (sug) this.panel.querySelector('[data-sug-name]').textContent = CameraMoveView.moveLabel(sug)
    if (this.opts.valueEl) {
      this.opts.valueEl.textContent = mv ? CameraMoveView.moveLabel(type) : 'Static'
      this.opts.valueEl.classList.toggle('dim', !mv)
    }
    this.panel.querySelectorAll('[data-color]').forEach(a => a.classList.toggle('active', !!mv && a.dataset.color === (mv.color || 'white')))
    this.panel.querySelector('.camera-move-panel__colors').style.display = mv ? '' : 'none'
    this.panel.querySelector('.camera-move-panel__opts').style.display = mv ? '' : 'none'
    const hasTarget = !!mv && !CameraMove.TWO_FRAMES.includes(mv.type) && !['track-left', 'track-right', 'arc-left', 'arc-right'].includes(mv.type)
    // overhang only for push/pull; "Default (…)" names the current global value
    const ovRow = this.panel.querySelector('.camera-move-panel__ov')
    ovRow.style.display = mv && [mv.type, ...(Array.isArray(mv.extra) ? mv.extra.map(x => x && x.type) : [])].some(t => CameraMove.HAS_OVERHANG.includes(t)) ? '' : 'none'
    const defLabel = (CameraMove.OVERHANG_LABELS.find(o => o[0] === CameraMove.overhangKey(null, this.overhangDefault())) || [])[1] || ''
    ovRow.querySelector('[data-ov="default"]').textContent = `Default (${defLabel})`
    ovRow.querySelectorAll('[data-ov]').forEach(a => a.classList.toggle('on', a.dataset.ov === ((mv && mv.overhang) || 'default')))
    const tt = this.panel.querySelector('[data-target-toggle]')
    tt.parentNode.style.display = hasTarget ? '' : 'none'
    tt.setAttribute('aria-checked', String(!(mv && mv.hideTarget)))
    tt.classList.toggle('on', !(mv && mv.hideTarget))
    const ta = this.textEl
    this.textRow.style.display = mv ? '' : 'none'
    ta.placeholder = CameraMove.autoText(mv)
    ta.disabled = !editable
    if (document.activeElement !== ta) ta.value = (mv && mv.text) || ''
    this.autoEl.style.visibility = mv && mv.text ? '' : 'hidden'
    this.renderFigures()
    this.renderLayer()
    if (this.opts.onRender) this.opts.onRender()
  }
}

CameraMoveView.moveLabel = type => (CameraMove.MOVES.find(m => m.key === type) || {}).label || type
CameraMoveView.defaultsFor = type => CameraMove.defaults(type)

// Set a board's move ('static' = none). Used by the board panel and the timeline.
CameraMoveView.applyType = (board, type) => {
  if (type === 'static') delete board.cameraMove
  else {
    const prev = board.cameraMove
    // custom text is kept when the type changes (↺ Auto resets it)
    board.cameraMove = { ...CameraMove.defaults(type), ...(prev ? { color: prev.color, target: prev.target } : {}), ...(prev && prev.hideTarget ? { hideTarget: true } : {}), ...(prev && prev.text ? { text: prev.text } : {}), ...(prev && prev.overhang ? { overhang: prev.overhang } : {}), type }
    if (prev && prev.second && type === 'pan' && prev.type === 'pan') board.cameraMove.second = prev.second
  }
}

// Icon of a move (SVG) for menus
CameraMoveView.iconHtml = key => icon(key)

// Connection button between two thumbnails (HTML for renderThumbnailDrawer)
CameraMoveView.linkHtml = (board, index, isLast) => {
  if (isLast) return ''
  const on = !!(board.cameraMove && board.cameraMove.type === 'pan-next')
  const title = on ? 'Pan into next: the camera pans into the next board without a cut (click to cut)' : 'Cut. Click for Pan into next: the camera pans into the next board'
  return `<div class="camera-move-link${on ? ' on' : ''}" data-link="${index}" title="${title}"><svg viewBox="0 0 22 12"><path d="M2 6 L16 6" stroke-width="2.4"${on ? '' : ' stroke-dasharray="3 3"'}/><path d="M14 2 L20 6 L14 10" class="head"/></svg></div>`
}

// Thumbnail badge showing which camera move a board has
CameraMoveView.badgeHtml = board => {
  const mv = board.cameraMove
  if (!mv || !mv.type || mv.type === 'pan-next') return ''
  const m = CameraMove.MOVES.find(m => m.key === mv.type)
  return m ? `<div class="camera-move-badge" title="${m.text}">${m.label}</div>` : ''
}

module.exports = CameraMoveView
