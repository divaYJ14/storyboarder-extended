// Ebenen-Schalter oben rechts auf der Buehne: Arrows / Guides | v / Captions (jeweils unabhaengig an/aus).
// "Guides" ist ein Split-Button: links Guides gesammelt an/aus, rechts (v) das Menue mit Thirds, Center, Grid,
// Perspective, Onion skin und Snap target frame (Feedback B3, 2026-11-04).
const KEYS = [['arrows', 'Arrows'], ['guides', 'Guides'], ['captions', 'Captions']]

// [key, Beschriftung, Hinweis rechts, disabled-Grund]
const ITEMS = [
  ['thirds', 'Thirds'],
  ['center', 'Center'],
  ['grid', 'Grid'],
  ['perspective', 'Perspective (3D)', '', 'Not available yet'],
  '-',
  ['onion', 'Onion skin'],
  '-',
  ['snap', 'Snap target frame', 'Alt = off']
]

const CARET = '<svg width="8" height="8" viewBox="0 0 8 8"><path d="M1 2.5 L4 5.5 L7 2.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'

class StageLayers {
  // opts: { paneEl, headEl? (Knopfleiste in die Buehnen-Kopfzeile statt in die Pane), getState: () => ({ arrows, guides, captions, thirds, center, grid, perspective, onion, snap }),
  //         onToggle: key => void (arrows | guides | captions), onItem: key => void (Menueeintrag) }
  constructor (opts) {
    this.opts = opts
    const el = document.createElement('div')
    el.className = 'stage-layers'
    el.innerHTML = KEYS.map(([k, label]) => {
      if (k === 'guides') {
        return `<span class="stage-layers__split"><a href="#" data-layer="guides" title="Show or hide guides">Guides</a>` +
          `<a href="#" data-menu title="Choose guides">${CARET}</a></span>`
      }
      return `<a href="#" data-layer="${k}" title="Show or hide ${label.toLowerCase()}">${label}</a>`
    }).join('')
    // Pointer-Ereignisse dem Zeichenbrett nicht weiterreichen
    el.addEventListener('pointerdown', e => e.stopPropagation())
    el.addEventListener('mousedown', e => e.stopPropagation())
    el.addEventListener('click', e => {
      const a = e.target.closest('a')
      if (!a) return
      e.preventDefault()
      if (a.dataset.menu != null) { this.toggleMenu(); return }
      opts.onToggle(a.dataset.layer)
    })
    ;(opts.headEl || opts.paneEl).appendChild(el)
    this.el = el

    const menu = document.createElement('div')
    menu.className = 'stage-menu'
    menu.style.display = 'none'
    menu.innerHTML = '<div class="stage-menu__h">Guides</div>' + ITEMS.map(it => {
      if (it === '-') return '<div class="stage-menu__sep"></div>'
      const [key, label, hint, off] = it
      return `<div class="stage-menu__it${off ? ' disabled' : ''}" data-item="${key}"${off ? ` title="${off}"` : ''}><span class="stage-menu__chk"></span>${label}<kbd>${hint || ''}</kbd></div>`
    }).join('')
    menu.addEventListener('pointerdown', e => e.stopPropagation())
    menu.addEventListener('mousedown', e => e.stopPropagation())
    menu.addEventListener('click', e => {
      const it = e.target.closest('.stage-menu__it')
      if (!it || it.classList.contains('disabled')) return
      opts.onItem(it.dataset.item)
    })
    opts.paneEl.appendChild(menu)
    this.menu = menu

    // schliesst bei Klick ausserhalb und mit Esc
    document.addEventListener('pointerdown', e => {
      if (this.menu.style.display === 'none') return
      if (this.menu.contains(e.target) || this.el.contains(e.target)) return
      if (this.anchorEl && this.anchorEl.contains(e.target)) return
      this.closeMenu()
    }, true)
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.menu.style.display !== 'none') { this.closeMenu(); e.stopPropagation() }
    }, true)
  }

  isMenuOpen () { return this.menu.style.display !== 'none' }

  // anchorEl: Menue unter diesem Knopf aufklappen (z. B. "Guides ▾" in der Kopfleiste), sonst an der Buehne
  openMenu (anchorEl) {
    this.anchorEl = anchorEl || null
    if (anchorEl) {
      const r = anchorEl.getBoundingClientRect()
      document.body.appendChild(this.menu)
      this.menu.classList.add('stage-menu--anchored')
      this.menu.style.left = Math.round(r.left) + 'px'
      this.menu.style.top = Math.round(r.bottom + 4) + 'px'
      anchorEl.classList.add('open')
    } else {
      this.opts.paneEl.appendChild(this.menu)
      this.menu.classList.remove('stage-menu--anchored')
      this.menu.style.left = this.menu.style.top = ''
      this.el.querySelector('[data-menu]').classList.add('open')
    }
    this.menu.style.display = ''
  }

  closeMenu () {
    this.menu.style.display = 'none'
    this.el.querySelector('[data-menu]').classList.remove('open')
    if (this.anchorEl) this.anchorEl.classList.remove('open')
  }

  toggleMenu (anchorEl) {
    const same = (anchorEl || null) === (this.anchorEl || null)
    if (this.isMenuOpen() && same) this.closeMenu()
    else { if (this.isMenuOpen()) this.closeMenu(); this.openMenu(anchorEl) }
  }

  setState (state) {
    this.el.querySelectorAll('[data-layer]').forEach(a => a.classList.toggle('on', !!state[a.dataset.layer]))
    this.menu.querySelectorAll('[data-item]').forEach(it => it.classList.toggle('on', !!state[it.dataset.item]))
  }
}

// Zustand pro Anzeige-Ebene merken (nur Komfort, Fehler ignorieren)
StageLayers.readFlag = (name, fallback) => {
  try { const v = localStorage.getItem('sb.stage.' + name); return v == null ? fallback : v !== '0' } catch (e) { return fallback }
}
StageLayers.writeFlag = (name, v) => { try { localStorage.setItem('sb.stage.' + name, v ? '1' : '0') } catch (e) {} }

module.exports = StageLayers
