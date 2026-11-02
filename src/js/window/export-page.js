// Export-Seite im Hauptfenster (UI-KONZEPT.md, Station D): links Deliver-Liste, Mitte Live-Vorschau, rechts Vorlagen/Inhalte.
// PDF laeuft ueber den gebuendelten Dienst src/build/export-page.js (npm run build:export-page), die uebrigen Exporte
// ueber die vorhandenen Funktionen des Hauptfensters (opts.actions).
const path = require('path')
const { shell } = require('electron')
const remote = require('@electron/remote')

const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const ITEMS = [
  { key: 'pdf', title: 'Storyboard PDF', text: 'Review, print, send to the team' },
  { key: 'shooting', title: 'Shooting board', text: 'Lens, size, move and notes per shot', soon: true },
  { key: 'shotlist', title: 'Shot list', text: 'CSV or PDF table for the set', soon: true },
  { sep: true },
  { key: 'video', title: 'Animatic video', text: 'MP4 with timing, captions, audio', action: 'video' },
  { key: 'images', title: 'Images', text: 'One PNG per board', action: 'images' },
  { key: 'fcp', title: 'Premiere / Final Cut', text: 'XML timeline for the editor', action: 'fcp' },
  { key: 'gif', title: 'Animated GIF', text: 'Quick preview for chat', action: 'gif' }
]

// gridDim = [Spalten, Zeilen]
const TEMPLATES = [
  { key: 'review', title: 'Review', sub: '3 × 2', grid: [3, 2] },
  { key: 'notes', title: 'Notes', sub: '2 per row', grid: [2, 3] },
  { key: 'shooting', title: 'Shooting', sub: '1 per row', grid: [1, 3] }
]

const UNDER = [
  ['shotNumber', 'Shot number and time'],
  ['cameraMove', 'Camera move text'],
  ['dialogue', 'Dialogue'],
  ['action', 'Action'],
  ['notes', 'Notes']
]

const ExportPage = {
  inited: false,
  visible: false,
  state: {
    item: 'pdf', template: 'review', paper: 'a4', orientation: 'landscape',
    shotNumber: true, cameraMove: true, dialogue: true, action: false, notes: false,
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
      this.project = await this.service.loadProject(this.opts.getContext())
    } catch (err) {
      console.error(err)
      this.el.innerHTML = `<div class="ex__loading">The export page could not load its PDF module (${esc(err.message)}).<br>Run <code>npm run build:export-page</code> once.</div>`
      return
    }
    this.state.filename = this.service.defaultFilename(this.project)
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

  tpl () { return TEMPLATES.find(t => t.key === this.state.template) },

  config () {
    const s = this.state
    return this.service.buildConfig({
      paper: s.paper, orientation: s.orientation, gridDim: this.tpl().grid,
      dialogue: s.dialogue, action: s.action, notes: s.notes, shotNumber: s.shotNumber, cameraMove: s.cameraMove
    })
  },

  build () {
    const s = this.state
    const left = ITEMS.map(it => it.sep ? '<div class="ex__sep"></div>' :
      `<a href="#" class="ex__item${it.key === s.item ? ' active' : ''}${it.soon ? ' soon' : ''}" data-item="${it.key}">
        <span class="ex__item-title">${esc(it.title)}${it.soon ? '<em>COMING SOON</em>' : ''}</span><small>${esc(it.text)}</small></a>`).join('')
    const tpls = TEMPLATES.map(t => {
      const cells = Array.from({ length: t.grid[0] * t.grid[1] }, () => '<i></i>').join('')
      return `<a href="#" class="ex__tpl${t.key === s.template ? ' active' : ''}" data-tpl="${t.key}">
        <div class="ex__tpl-grid" style="grid-template-columns:repeat(${t.grid[0]},1fr)">${cells}</div>
        <span>${t.title}</span><small>${t.sub}</small></a>`
    }).join('')
    const unders = UNDER.map(([k, label]) =>
      `<label class="ex__check"><input type="checkbox" data-under="${k}"${s[k] ? ' checked' : ''}><span class="ex__box"></span>${label}</label>`).join('')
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
          <a href="#" class="ex__primary">Export PDF</a>
        </div>
      </div>
      <div class="ex__right">
        <div class="ex__h">Template</div>
        <div class="ex__tpls">${tpls}</div>
        <div class="ex__h">Page</div>
        <div class="ex__seg" data-seg="paper"><span>Paper</span><a href="#" data-v="a4" class="${s.paper === 'a4' ? 'on' : ''}">A4</a><a href="#" data-v="letter" class="${s.paper === 'letter' ? 'on' : ''}">Letter</a></div>
        <div class="ex__seg" data-seg="orientation"><span>Orientation</span><a href="#" data-v="landscape" class="${s.orientation === 'landscape' ? 'on' : ''}">Landscape</a><a href="#" data-v="portrait" class="${s.orientation === 'portrait' ? 'on' : ''}">Portrait</a></div>
        <div class="ex__h">Under each board</div>
        ${unders}
      </div>`
    this.stage = this.el.querySelector('.ex__stage')
    this.updateFolder()
    this.showItem()
  },

  updateFolder () {
    const f = this.el.querySelector('.ex__folder')
    if (!f) return
    const dir = this.service.exportsDir(this.project)
    f.textContent = dir
    f.title = dir
  },

  // Mitte/rechts je nach gewaehltem Eintrag
  showItem () {
    const it = ITEMS.find(i => i.key === this.state.item)
    const isPdf = it.key === 'pdf'
    this.el.querySelector('.ex__right').style.visibility = isPdf ? 'visible' : 'hidden'
    this.el.querySelector('.ex__pager').style.display = isPdf ? 'flex' : 'none'
    this.el.querySelector('.ex__foot').style.display = isPdf ? 'flex' : 'none'
    this.el.querySelectorAll('.ex__item').forEach(a => a.classList.toggle('active', a.dataset.item === it.key))
    if (isPdf) {
      this.refreshPreview()
    } else {
      this.el.querySelector('.ex__info').textContent = it.title
      this.stage.innerHTML = it.soon
        ? `<div class="ex__note"><b>${esc(it.title)}</b><p>${esc(it.text)}.</p><p>Coming soon: this export is planned and will be built from the Shot Generator data.</p></div>`
        : `<div class="ex__note"><b>${esc(it.title)}</b><p>${esc(it.text)}.</p><a href="#" class="ex__primary ex__run">Export…</a></div>`
    }
  },

  bind () {
    this.el.addEventListener('click', e => {
      const a = e.target.closest('a')
      if (a) e.preventDefault()
      if (!a) return
      if (a.dataset.item) {
        const it = ITEMS.find(i => i.key === a.dataset.item)
        if (it.soon) return
        this.state.item = it.key
        this.showItem()
      } else if (a.dataset.tpl) {
        this.state.template = a.dataset.tpl
        this.state.page = 0
        this.el.querySelectorAll('.ex__tpl').forEach(x => x.classList.toggle('active', x === a))
        this.refreshPreview()
      } else if (a.parentNode.dataset && a.parentNode.dataset.seg) {
        this.state[a.parentNode.dataset.seg] = a.dataset.v
        a.parentNode.querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a))
        this.refreshPreview()
      } else if (a.dataset.page) {
        const n = this.pages || 1
        this.state.page = (this.state.page + Number(a.dataset.page) + n) % n
        this.refreshPreview()
      } else if (a.classList.contains('ex__run')) {
        const it = ITEMS.find(i => i.key === this.state.item)
        this.opts.actions[it.action]()
      } else if (a.classList.contains('ex__change')) {
        const file = remote.dialog.showSaveDialogSync({
          defaultPath: path.join(this.service.exportsDir(this.project), this.state.filename),
          filters: [{ name: 'PDF', extensions: ['pdf'] }]
        })
        if (file) {
          this.customDir = path.dirname(file)
          this.state.filename = path.basename(file)
          this.el.querySelector('.ex__filename').value = this.state.filename
          this.el.querySelector('.ex__folder').textContent = this.customDir
        }
      } else if (a.classList.contains('ex__primary') && !a.classList.contains('ex__run')) {
        this.exportPdf()
      }
    })
    this.el.addEventListener('change', e => {
      const t = e.target
      if (t.dataset && t.dataset.under) {
        this.state[t.dataset.under] = t.checked
        this.refreshPreview()
      } else if (t.classList.contains('ex__open')) {
        this.state.openWhenDone = t.checked
      } else if (t.classList.contains('ex__filename')) {
        this.state.filename = t.value
      }
    })
    window.addEventListener('resize', () => { if (this.visible && this.state.item === 'pdf') this.refreshPreview() })
  },

  // Vorschau neu zeichnen (zusammengefasst und nacheinander)
  refreshPreview () {
    if (!this.visible || !this.service || this.state.item !== 'pdf') return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.drawPreview(), 120)
  },

  async drawPreview () {
    if (this.busy) { this.again = true; return }
    this.busy = true
    try {
      const cfg = this.config()
      this.pages = this.service.pageCount(this.project, cfg.gridDim)
      this.state.page = Math.min(this.state.page, this.pages - 1)
      const r = this.stage.getBoundingClientRect()
      const canvas = await this.service.renderPage(this.project, cfg, this.state.page, Math.max(200, r.width - 48), Math.max(150, r.height - 32))
      this.stage.innerHTML = ''
      this.stage.appendChild(canvas)
      const s = this.state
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

  async exportPdf () {
    const btn = this.el.querySelector('.ex__primary')
    btn.textContent = 'Exporting…'
    try {
      const dir = this.customDir || this.service.exportsDir(this.project)
      let name = this.state.filename.trim() || 'storyboard.pdf'
      if (!/\.pdf$/i.test(name)) name += '.pdf'
      const file = path.join(dir, name)
      const cfg = this.config()
      await this.service.writePdf(this.project, cfg, file, [0, this.pages - 1])
      btn.textContent = 'Exported'
      if (this.state.openWhenDone) shell.openPath(file)
      else shell.showItemInFolder(file)
      this.state.filename = this.service.defaultFilename(this.project)
      this.el.querySelector('.ex__filename').value = this.state.filename
    } catch (err) {
      console.error(err)
      btn.textContent = 'Export failed'
      this.lastError = err
    }
    setTimeout(() => { const b = this.el.querySelector('.ex__primary'); if (b) b.textContent = 'Export PDF' }, 2500)
  }
}

module.exports = ExportPage
