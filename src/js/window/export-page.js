// Export-Seite im Hauptfenster (UI-KONZEPT.md, Station D): links Deliver-Liste, Mitte Live-Vorschau, rechts Vorlagen/Inhalte.
// PDF laeuft ueber den gebuendelten Dienst src/build/export-page.js (npm run build:export-page), die uebrigen Exporte
// ueber die vorhandenen Funktionen des Hauptfensters (opts.actions).
const path = require('path')
const { shell } = require('electron')
const remote = require('@electron/remote')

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

// grid = [Spalten, Zeilen]; 'custom' nimmt rows/cols aus dem Zustand
const TEMPLATES = [
  { key: 'review', title: 'Review', sub: '3 × 2', grid: [3, 2] },
  { key: 'notes', title: 'Notes', sub: '2 per row', grid: [2, 2] },
  { key: 'shooting', title: 'Shooting', sub: '1 per row', grid: [1, 3] },
  { key: 'custom', title: 'Custom', sub: 'rows × cols', grid: null }
]

// [Zustandsname, Beschriftung, Zusatz]
const UNDER = [
  ['shotNumber', 'Shot number and time'],
  ['cameraMove', 'Camera move text', 'bold name'],
  ['arrows', 'Arrows', 'arrowMode'],
  ['dialogue', 'Dialogue'],
  ['action', 'Action'],
  ['notes', 'Notes'],
  ['cameraData', 'Camera data', 'lens · size · angle']
]

const ExportPage = {
  inited: false,
  visible: false,
  state: {
    item: 'pdf', template: 'review', rows: 2, cols: 4, paper: 'a4', orientation: 'landscape', scenes: 'headings',
    shotNumber: true, cameraMove: true, arrows: true, arrowMode: 'image', dialogue: true, action: false, notes: false, cameraData: false,
    header: true, title: '', stamp: 'DRAFT', pageNumbers: true, format: 'pdf',
    page: 0, openWhenDone: true
  },

  // opts: { el, getContext(), prepare(): Promise (z. B. Bild speichern), actions: { video, images, fcp, gif }, onClose() }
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
    window.removeEventListener('keydown', this.keyHandler, true)
  },

  currentItem () { return ITEMS.find(i => i.key === this.state.item) },
  isCsv () { return this.state.item === 'shotlist' && this.state.format === 'csv' },
  ext () { return this.isCsv() ? '.csv' : '.pdf' },
  dir () { return this.customDir || this.service.exportsDir(this.project) },

  // Dateiname neu vorschlagen (zaehlt _v2, _v3 ... hoch)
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

  rightHtml () {
    const s = this.state
    const it = this.currentItem()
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
      <div class="ex__h">Under each board</div>${unders}${headFoot}`
  },

  renderRight () {
    const r = this.el.querySelector('.ex__right')
    r.innerHTML = this.rightHtml()
    r.style.visibility = this.currentItem().kind ? 'visible' : 'hidden'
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

  // Mitte/rechts je nach gewaehltem Eintrag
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
      this.stage.innerHTML = `<div class="ex__note"><b>${esc(it.title)}</b><p>${esc(it.text)}.</p><a href="#" class="ex__primary ex__run">Export…</a></div>`
    }
  },

  bind () {
    this.el.addEventListener('click', e => {
      const a = e.target.closest('a')
      if (a) e.preventDefault()
      if (!a) return
      if (a.dataset.item) {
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
        this.refreshPreview()
      } else if (a.dataset.page) {
        const n = this.pages || 1
        this.state.page = (this.state.page + Number(a.dataset.page) + n) % n
        this.refreshPreview()
      } else if (a.classList.contains('ex__run')) {
        this.opts.actions[this.currentItem().action]()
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

  // Vorschau neu zeichnen (zusammengefasst und nacheinander)
  refreshPreview () {
    if (!this.visible || !this.service || !this.currentItem().kind) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.drawPreview(), 120)
  },

  async drawPreview () {
    if (this.busy) { this.again = true; return }
    this.busy = true
    const pager = this.el.querySelector('.ex__pager')
    try {
      const s = this.state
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
      this.stage.innerHTML = ''
      this.stage.appendChild(canvas)
      this.el.querySelector('.ex__info').textContent = `Preview · ${s.paper === 'a4' ? 'A4' : 'Letter'} ${s.orientation} · ${s.page + 1} of ${this.pages}`
      this.el.querySelector('.ex__page').textContent = `Page ${s.page + 1} of ${this.pages}`
    } catch (err) {
      console.error(err)
      this.stage.innerHTML = `<div class="ex__note"><b>Preview failed</b><p>${esc(err.message)}</p></div>`
    } finally {
      this.busy = false
      if (this.again) { this.again = false; this.drawPreview() }
    }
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
      this.resetFilename() // naechste Version
      this.updateFolder()
    } catch (err) {
      console.error(err)
      btn.textContent = 'Export failed'
      this.lastError = err
    }
    setTimeout(() => { const b = this.el.querySelector('.ex__primary'); if (b) b.textContent = this.isCsv() ? 'Export CSV' : 'Export PDF' }, 2500)
  },

  // Druckt das PDF (Shot list als CSV: das PDF der Tabelle)
  async print () {
    try {
      this.lastPrint = await this.service.printPdf(this.project, this.currentItem().kind, this.config())
    } catch (err) {
      console.error(err)
      this.lastError = err
    }
  }
}

module.exports = ExportPage
