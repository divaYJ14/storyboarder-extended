// Sidebar at the bottom: Board › Shot › Export
// Board = main window page, Shot = brings the Shot Generator window to the front, Export = separate page in the main window
const ICON = id => `<svg class="nav-bar__icon"><use xlink:href="./img/symbol-defs.svg#${id}"></use></svg>`

class NavBar {
  // opts: { el, onShot, onPage(page), onRename() }
  constructor (opts) {
    this.opts = opts
    this.el = opts.el
    this.page = 'board'
    this.el.classList.add('nav-bar')
    this.el.innerHTML = `
      <div class="nav-bar__file"><span class="nav-bar__name"></span> <span class="nav-bar__saved"></span></div>
      <div class="nav-bar__stations">
        <a href="#" class="nav-bar__station" data-station="board" data-tip="Board" data-tip-text="Drawing and timing of the boards." data-tip-place="top">${ICON('icon-brush')}<span>Board</span></a>
        <span class="nav-bar__sep">›</span>
        <a href="#" class="nav-bar__station" data-station="shot" data-tip="Shot" data-tip-text="Opens the Shot Generator for the current board." data-tip-place="top">${ICON('icon-camera')}<span>Shot</span></a>
        <span class="nav-bar__sep">›</span>
        <a href="#" class="nav-bar__station" data-station="export" data-tip="Export" data-tip-text="PDF, video, images and other exports." data-tip-place="top">${ICON('icon-print')}<span>Export</span></a>
      </div>
      <div class="nav-bar__meta"></div>`
    this.el.querySelector('.nav-bar__name').addEventListener('click', e => {
      if (!this.el.querySelector('.nav-bar__name').classList.contains('renamable')) return
      e.preventDefault()
      this.opts.onRename && this.opts.onRename()
    })
    this.el.addEventListener('pointerdown', e => {
      const a = e.target.closest && e.target.closest('[data-station]')
      if (!a) return
      e.preventDefault()
      this.go(a.dataset.station)
    })
    this.setPage('board')
  }
  go (station) {
    if (station === 'shot') return this.opts.onShot()
    this.opts.onPage(station)
  }
  setPage (page) {
    this.page = page
    this.el.querySelectorAll('[data-station]').forEach(a =>
      a.classList.toggle('active', a.dataset.station === page))
  }
  // opts: { untitled: project has no name yet, renamable: click names/moves the project, title: tooltip }
  setFile (name, opts = {}) {
    const n = this.el.querySelector('.nav-bar__name')
    n.textContent = name || ''
    n.classList.toggle('untitled', !!opts.untitled)
    n.classList.toggle('renamable', !!opts.renamable)
    n.title = opts.title || ''
  }
  setSaved (saved) {
    const s = this.el.querySelector('.nav-bar__saved')
    s.textContent = '· ' + (saved ? 'saved' : 'unsaved')
    s.classList.toggle('unsaved', !saved)
  }
  setMeta (text) { this.el.querySelector('.nav-bar__meta').textContent = text }
}

// Aspect ratio as named formats (tolerance 1 %), otherwise "1.66:1"
NavBar.formatAspect = ratio => {
  const r = Number(ratio)
  if (!r || !isFinite(r)) return ''
  const named = [[2.39, '2.39'], [2, '2:1'], [1.85, '1.85'], [16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 3, '4:3'], [5 / 4, '5:4']]
  const hit = named.find(([v]) => Math.abs(r - v) / v < 0.01)
  if (hit) return hit[1]
  return (r >= 1 ? Math.round(r * 100) / 100 + ':1' : '1:' + Math.round(100 / r) / 100)
}

module.exports = NavBar
