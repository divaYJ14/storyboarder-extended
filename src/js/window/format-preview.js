// Format preview on the stage: button row at the top left, mask over the board.
// Preview only: the board and the project file stay unchanged. The visible area can be moved
// (drag in the light area, double-click = center); the offset is remembered per board and format in localStorage.
const NS = 'http://www.w3.org/2000/svg'
const OFFSETS_KEY = 'sb.formatPreview.offsets'

const FORMATS = [['2.39', 2.39], ['1.85', 1.85], ['16:9', 16 / 9], ['4:3', 4 / 3], ['1:1', 1], ['9:16', 9 / 16]]

const readOffsets = () => { try { return JSON.parse(localStorage.getItem(OFFSETS_KEY)) || {} } catch (e) { return {} } }
const writeOffsets = o => { try { localStorage.setItem(OFFSETS_KEY, JSON.stringify(o)) } catch (e) {} }

class FormatPreview {
  // opts: { paneEl, headEl? (button row in the stage header), getFrame: () => {x,y,w,h}|null (board in pane coordinates), getBoardUid: () => string, getCanvas: () => Element }
  constructor (opts) {
    this.opts = opts
    this.format = null // format key or null (no mask)
    this.drag = null
    this.key = ''

    // Header dropdown "16:9 ▾" (Variante A, 30.11.): replaces the six format buttons. The menu keeps the
    // a[data-fmt] entries, so scripts can still click a format directly.
    const bar = document.createElement('div')
    bar.className = 'format-preview format-preview--dd'
    bar.innerHTML = '<span class="format-preview__lbl">Preview</span>' +
      '<button type="button" class="format-dd" data-tip="Format preview" data-tip-text="Masks the board to another format. The board itself stays unchanged.">' +
      '<svg class="format-dd__ico" viewBox="0 0 14 14" aria-hidden="true"><rect x="1.5" y="3" width="11" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>' +
      '<span class="format-dd__val"></span><span class="format-dd__caret">▾</span></button>' +
      '<div class="format-dd__menu" style="display:none"><div class="format-dd__h">Preview format</div>' +
      FORMATS.map(([k]) => `<a href="#" data-fmt="${k}" title="Preview the board in ${k}"><span class="format-dd__chk"></span><span class="format-dd__k">${k}</span><span class="format-dd__hint"></span></a>`).join('') +
      '<div class="format-dd__foot">Mask only · drag the light area to move it</div></div>'
    bar.addEventListener('pointerdown', e => e.stopPropagation())
    bar.addEventListener('mousedown', e => e.stopPropagation())
    bar.addEventListener('click', e => {
      if (e.target.closest('.format-dd')) { e.preventDefault(); this.toggleMenu(); return }
      const a = e.target.closest('a[data-fmt]')
      if (!a) return
      e.preventDefault()
      this.choose(a.dataset.fmt)
      this.closeMenu()
    })
    ;(opts.headEl || opts.paneEl).appendChild(bar)
    this.bar = bar
    this.ddBtn = bar.querySelector('.format-dd')
    this.ddMenu = bar.querySelector('.format-dd__menu')
    document.addEventListener('pointerdown', e => {
      if (this.isMenuOpen() && !bar.contains(e.target)) this.closeMenu()
    }, true)
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.isMenuOpen()) { this.closeMenu(); e.stopPropagation() }
    }, true)
    window.addEventListener('resize', () => this.closeMenu())

    const svg = document.createElementNS(NS, 'svg')
    svg.classList.add('format-mask')
    opts.paneEl.appendChild(svg)
    svg.addEventListener('pointerdown', e => this.onPointerDown(e))
    svg.addEventListener('dblclick', e => { if (e.target.classList && e.target.classList.contains('format-mask__grab')) this.setOffset(0) })
    // The mouse wheel over the area should still zoom the stage (the listener sits on the drawing surface)
    svg.addEventListener('wheel', e => {
      const c = opts.getCanvas && opts.getCanvas()
      if (c) c.dispatchEvent(new WheelEvent('wheel', e))
    }, { passive: true })
    this.svg = svg
    window.addEventListener('pointermove', e => this.onPointerMove(e))
    window.addEventListener('pointerup', () => this.onPointerUp())

    const tick = () => {
      const f = opts.getFrame()
      const key = [f ? [f.x, f.y, f.w, f.h].map(Math.round).join(',') : '', this.format, opts.getBoardUid(), this.offset()].join('|')
      if (key !== this.key) { this.key = key; this.render() }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  /* ---------- Dropdown ---------- */
  isMenuOpen () { return this.ddMenu.style.display !== 'none' }

  openMenu () {
    // fixed position below the button: the header row clips overflowing children
    const r = this.ddBtn.getBoundingClientRect()
    this.ddMenu.style.display = ''
    const w = this.ddMenu.offsetWidth
    this.ddMenu.style.left = Math.round(Math.max(4, Math.min(r.left, window.innerWidth - w - 4))) + 'px'
    this.ddMenu.style.top = Math.round(r.bottom + 4) + 'px'
    this.ddBtn.classList.add('open')
  }

  closeMenu () {
    if (!this.ddMenu) return
    this.ddMenu.style.display = 'none'
    this.ddBtn.classList.remove('open')
  }

  toggleMenu () { this.isMenuOpen() ? this.closeMenu() : this.openMenu() }

  /* ---------- Zustand ---------- */
  ratio () { const f = FORMATS.find(x => x[0] === this.format); return f ? f[1] : null }

  // Project format = the button closest to the board's aspect ratio (within 3 %)
  projectFormat (f) {
    if (!f) return null
    const a = f.w / f.h
    const hit = FORMATS.find(([, r]) => Math.abs(r / a - 1) < 0.03)
    return hit ? hit[0] : null
  }

  choose (fmt) {
    const f = this.opts.getFrame()
    if (fmt === this.projectFormat(f) || fmt === this.format) this.format = null
    else this.format = fmt
    this.key = ''
    this.render()
  }

  offsetKey () { return this.opts.getBoardUid() + '|' + this.format }
  offset () { return this.format ? (readOffsets()[this.offsetKey()] || 0) : 0 }

  setOffset (o) {
    const all = readOffsets()
    const v = Math.max(-1, Math.min(1, o))
    if (v === 0) delete all[this.offsetKey()]
    else all[this.offsetKey()] = +v.toFixed(4)
    writeOffsets(all)
    this.key = ''
    this.render()
  }

  // Visible area in pane coordinates (or null); axis = direction in which it can be moved
  windowRect (f) {
    const r = this.ratio()
    if (!f || !r || f.w < 10) return null
    const a = f.w / f.h
    if (Math.abs(r / a - 1) < 0.005) return null
    const o = this.offset()
    if (r > a) { // wider than the board: top/bottom darkened, the area moves vertically
      const h = f.w / r, free = f.h - h
      return { x: f.x, y: f.y + free / 2 * (1 + o), w: f.w, h, axis: 'y', free }
    }
    const w = f.h * r, free = f.w - w
    return { x: f.x + free / 2 * (1 + o), y: f.y, w, h: f.h, axis: 'x', free }
  }

  /* ---------- Dragging ---------- */
  onPointerDown (e) {
    if (e.button !== 0 || !e.target.classList || !e.target.classList.contains('format-mask__grab')) return
    const f = this.opts.getFrame(), win = this.windowRect(f)
    if (!win) return
    e.preventDefault()
    e.stopPropagation()
    this.drag = { x: e.clientX, y: e.clientY, o: this.offset(), axis: win.axis, free: win.free }
    this.svg.classList.add('dragging')
  }

  onPointerMove (e) {
    const d = this.drag
    if (!d) return
    const delta = d.axis === 'x' ? e.clientX - d.x : e.clientY - d.y
    if (d.free > 1) this.setOffset(d.o + delta / (d.free / 2))
  }

  onPointerUp () {
    if (!this.drag) return
    this.drag = null
    this.svg.classList.remove('dragging')
  }

  /* ---------- Drawing ---------- */
  render () {
    const f = this.opts.getFrame()
    const proj = this.projectFormat(f)
    this.bar.querySelectorAll('[data-fmt]').forEach(a => {
      a.classList.toggle('on', a.dataset.fmt === this.format)
      a.classList.toggle('proj', a.dataset.fmt === proj)
      a.classList.toggle('cur', a.dataset.fmt === (this.format || proj))
      const hint = a.querySelector('.format-dd__hint')
      if (hint) hint.textContent = a.dataset.fmt === proj ? 'project' : ''
    })
    // the button shows the format you are looking at: preview, else the project's own
    const val = this.bar.querySelector('.format-dd__val')
    if (val) val.textContent = this.format || proj || 'Format'
    if (this.ddBtn) this.ddBtn.classList.toggle('on', !!this.format)
    const win = this.windowRect(f)
    if (!win) { this.svg.innerHTML = ''; return }
    const r = n => Math.round(n * 10) / 10
    const labelY = win.y - f.y > 16 ? win.y - 5 : win.y + 14
    this.svg.innerHTML =
      `<path d="M${r(f.x)} ${r(f.y)} H${r(f.x + f.w)} V${r(f.y + f.h)} H${r(f.x)} Z M${r(win.x)} ${r(win.y)} V${r(win.y + win.h)} H${r(win.x + win.w)} V${r(win.y)} Z" fill="#1a1a1a" fill-opacity=".72" fill-rule="evenodd"/>` +
      `<rect x="${r(win.x)}" y="${r(win.y)}" width="${r(win.w)}" height="${r(win.h)}" fill="none" stroke="#fff" stroke-width="1"/>` +
      `<text x="${r(win.x + 6)}" y="${r(labelY)}" class="format-mask__label">${this.format} preview</text>` +
      `<rect class="format-mask__grab" x="${r(win.x)}" y="${r(win.y)}" width="${r(win.w)}" height="${r(win.h)}"/>`
  }
}

FormatPreview.FORMATS = FORMATS

module.exports = FormatPreview
