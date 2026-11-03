// Ebenen-Schalter oben rechts auf der Buehne: Arrows / Guides / Captions (jeweils unabhaengig an/aus)
const KEYS = [['arrows', 'Arrows'], ['guides', 'Guides'], ['captions', 'Captions']]

class StageLayers {
  // opts: { paneEl, getState: () => ({ arrows, guides, captions }), onToggle: key => void }
  constructor (opts) {
    this.opts = opts
    const el = document.createElement('div')
    el.className = 'stage-layers'
    el.innerHTML = KEYS.map(([k, label]) => `<a href="#" data-layer="${k}" title="Show or hide ${label.toLowerCase()}">${label}</a>`).join('')
    // Pointer-Ereignisse dem Zeichenbrett nicht weiterreichen
    el.addEventListener('pointerdown', e => e.stopPropagation())
    el.addEventListener('mousedown', e => e.stopPropagation())
    el.addEventListener('click', e => {
      const a = e.target.closest('a')
      if (!a) return
      e.preventDefault()
      opts.onToggle(a.dataset.layer)
    })
    opts.paneEl.appendChild(el)
    this.el = el
  }

  setState (state) {
    this.el.querySelectorAll('a').forEach(a => a.classList.toggle('on', !!state[a.dataset.layer]))
  }
}

// Zustand pro Anzeige-Ebene merken (nur Komfort, Fehler ignorieren)
StageLayers.readFlag = (name, fallback) => {
  try { const v = localStorage.getItem('sb.stage.' + name); return v == null ? fallback : v !== '0' } catch (e) { return fallback }
}
StageLayers.writeFlag = (name, v) => { try { localStorage.setItem('sb.stage.' + name, v ? '1' : '0') } catch (e) {} }

module.exports = StageLayers
