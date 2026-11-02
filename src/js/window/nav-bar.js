// Seitenleiste unten: Board › Shot › Export (UI-KONZEPT.md, Station A)
// Board = Hauptfenster-Seite, Shot = holt das Shot-Generator-Fenster nach vorn, Export = eigene Seite im Hauptfenster
const ICON = id => `<svg class="nav-bar__icon"><use xlink:href="./img/symbol-defs.svg#${id}"></use></svg>`

class NavBar {
  // opts: { el, onShot, onPage(page) }
  constructor (opts) {
    this.opts = opts
    this.el = opts.el
    this.page = 'board'
    this.el.classList.add('nav-bar')
    this.el.innerHTML = `
      <div class="nav-bar__file"><span class="nav-bar__name"></span> <span class="nav-bar__saved"></span></div>
      <div class="nav-bar__stations">
        <a href="#" class="nav-bar__station" data-station="board">${ICON('icon-brush')}<span>Board</span></a>
        <span class="nav-bar__sep">›</span>
        <a href="#" class="nav-bar__station" data-station="shot">${ICON('icon-camera')}<span>Shot</span></a>
        <span class="nav-bar__sep">›</span>
        <a href="#" class="nav-bar__station" data-station="export">${ICON('icon-print')}<span>Export</span></a>
      </div>
      <div class="nav-bar__meta"></div>`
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
  setFile (name) { this.el.querySelector('.nav-bar__name').textContent = name || '' }
  setSaved (saved) {
    const s = this.el.querySelector('.nav-bar__saved')
    s.textContent = '· ' + (saved ? 'saved' : 'unsaved')
    s.classList.toggle('unsaved', !saved)
  }
  setMeta (text) { this.el.querySelector('.nav-bar__meta').textContent = text }
}

module.exports = NavBar
