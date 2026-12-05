// Layer switches at the top right of the stage: Arrows / Guides | v / Captions (each independently on/off).
// "Guides" is a split button: left toggles all guides on/off, right (v) opens the menu with Thirds, Center, Grid,
// Perspective, Onion skin and Snap target frame.
const KEYS = [['arrows', 'Arrows'], ['guides', 'Guides'], ['captions', 'Captions']]

// [key, label, hint on the right, disabled reason]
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

// Small 14×14 line icons for the header row (same style as the format icon in format-preview.js: stroke 1.3, currentColor)
const ICO = (body) => `<svg class="kopf-ico" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const ICONS = {
  arrows: ICO('<path d="M2 11.5 C2.6 7.2 5.6 4.6 10.8 4.6"/><path d="M8.4 2.2 L11 4.6 L8.4 7"/>'),
  guides: ICO('<rect x="1.5" y="3" width="11" height="8" rx="1"/><path d="M5.2 3.3 V10.7 M8.8 3.3 V10.7 M1.8 6.3 H12.2 M1.8 8.4 H12.2" stroke-width="0.9" opacity=".75"/>'),
  captions: ICO('<rect x="1.5" y="3" width="11" height="8" rx="1"/><path d="M4 8.6 H10 M5 6.4 H9" stroke-width="1.1"/>')
}
const ONION_ICON = ICO('<rect x="1.5" y="4.6" width="8" height="6.4" rx="1" opacity=".55"/><rect x="4.5" y="2.6" width="8" height="6.4" rx="1"/>')

const CARET = '<svg width="8" height="8" viewBox="0 0 8 8"><path d="M1 2.5 L4 5.5 L7 2.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'

class StageLayers {
  // opts: { paneEl, headEl? (button bar in the stage header instead of the pane), getState: () => ({ arrows, guides, captions, thirds, center, grid, perspective, onion, snap }),
  //         onToggle: key => void (arrows | guides | captions), onItem: key => void (menu entry) }
  constructor (opts) {
    this.opts = opts
    const el = document.createElement('div')
    el.className = 'stage-layers'
    el.innerHTML = KEYS.map(([k, label]) => {
      if (k === 'guides') {
        return `<span class="stage-layers__split"><a href="#" data-layer="guides" data-tip="Guides" data-tip-text="Shows or hides the drawing guides.">${opts.headEl ? ICONS.guides : ''}Guides</a>` +
          `<a href="#" data-menu data-tip="Choose guides" data-tip-text="Pick which guides are shown.">${CARET}</a></span>`
      }
      return `<a href="#" data-layer="${k}" data-tip="${label}" data-tip-text="Shows or hides ${label.toLowerCase()} on the board.">${opts.headEl ? ICONS[k] : ''}${label}</a>`
    }).join('')
    // don't pass pointer events on to the drawing canvas
    el.addEventListener('pointerdown', e => e.stopPropagation())
    el.addEventListener('mousedown', e => e.stopPropagation())
    el.addEventListener('click', e => {
      const a = e.target.closest('a')
      if (!a) return
      e.preventDefault()
      // in the header row the menu opens below "Guides ▾" (anchored), on the stage at the stage
      if (a.dataset.menu != null) { this.toggleMenu(opts.headEl ? a.closest('.stage-layers__split') : undefined); return }
      opts.onToggle(a.dataset.layer)
    })
    ;(opts.headEl || opts.paneEl).appendChild(el)
    // Onion skin sits in main-window.html next to the bar: give it the same icon
    const onionIco = opts.headEl && document.querySelector('#toolbar-onion-skin .icon')
    if (onionIco) onionIco.outerHTML = ONION_ICON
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

    // closes on a click outside and with Esc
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

  // anchorEl: open the menu below this button (e.g. "Guides ▾" in the header bar), otherwise at the stage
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

// Remember the state per display layer (convenience only, ignore errors)
StageLayers.readFlag = (name, fallback) => {
  try { const v = localStorage.getItem('sb.stage.' + name); return v == null ? fallback : v !== '0' } catch (e) { return fallback }
}
StageLayers.writeFlag = (name, v) => { try { localStorage.setItem('sb.stage.' + name, v ? '1' : '0') } catch (e) {} }

module.exports = StageLayers
