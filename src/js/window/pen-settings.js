// Pen settings of the ACTIVE pen, 28.11.2026; since Paket 1 (29.11.2026) a flyout right next to the
// pen dock (#tool-dock): opens with a click on a pen (or the eraser), a second click on the same pen,
// Esc or a click outside closes it. Size, flow (node opacity = how dark each dab is) and opacity
// (stroke opacity). The color sits below the pens in the dock (#toolbar-current-color). Values live in the toolbar state per pen,
// main-window saves them to the preferences. "Default" / "Reset all pens" go back to the original
// upstream size/opacity/flow (ORIGINAL_TOOL_VALUES in reducers/toolbar.js); the color is separate.
const Color = require('color-js')
const util = require('../utils/index')
const observeStore = require('../shared/helpers/observeStore')
const { ORIGINAL_TOOL_VALUES } = require('../shared/reducers/toolbar')

const PEN_NAMES = ['light-pencil', 'brush', 'tone', 'pencil', 'pen', 'note-pen', 'eraser']

// size slider is logarithmic: small sizes (1–10) get most of the travel
const SIZE_MAX = 256
const sizeToSlider = size => Math.round(Math.log(Math.max(1, size)) / Math.log(SIZE_MAX) * 1000)
const sliderToSize = v => Math.max(1, Math.round(Math.pow(SIZE_MAX, v / 1000)))
const fmtSize = size => (size > 1 && size < 2) ? String(size) : String(Math.round(size))

// Filled part of the slider track in the accent colour (CSS reads --fill, Paket 2 29.11.2026)
const paintFill = r => {
  let min = Number(r.min) || 0, max = Number(r.max) || 100
  let f = max > min ? (Number(r.value) - min) / (max - min) * 100 : 0
  r.style.setProperty('--fill', Math.max(0, Math.min(100, f)).toFixed(1) + '%')
}

class PenSettings {
  constructor ({ store, el, onColorClick, onTextInput }) {
    this.store = store
    this.el = el
    this.onColorClick = onColorClick
    this.onTextInput = onTextInput || (() => {})
    if (!el) return

    this.q = sel => el.querySelector(sel)
    this.dock = el.closest('#tool-dock') || el.parentNode
    this.setOpen(false)

    // click on a pen: open; click on the already active pen while open: close
    const PEN_SEL = '[data-group="brushes"]'
    let wasActive = false
    this.dock.addEventListener('pointerdown', e => {
      const btn = e.target.closest(PEN_SEL)
      wasActive = !!btn && btn.classList.contains('active')
    }, true)
    this.dock.addEventListener('click', e => {
      const btn = e.target.closest(PEN_SEL)
      if (!btn) return
      this.setOpen(!(wasActive && this.isOpen()))
    })
    document.addEventListener('pointerdown', e => {
      if (!this.isOpen() || this.el.contains(e.target) || e.target.closest(PEN_SEL)) return
      this.setOpen(false)
    }, true)
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.isOpen() && !e.target.closest('input, textarea')) this.setOpen(false)
    })

    const dispatchValue = (k, value) => {
      switch (k) {
        case 'size':
          this.store.dispatch({ type: 'TOOLBAR_BRUSH_SIZE_SET', payload: value, meta: { scope: 'local' } })
          break
        case 'strokeOpacity':
          this.store.dispatch({ type: 'TOOLBAR_BRUSH_STROKE_OPACITY_SET', payload: value, meta: { scope: 'local' } })
          break
        case 'nodeOpacity':
          this.store.dispatch({ type: 'TOOLBAR_BRUSH_NODE_OPACITY_SET', payload: value, meta: { scope: 'local' } })
          break
      }
    }

    for (let range of el.querySelectorAll('input[type=range][data-k]')) {
      range.addEventListener('input', () => {
        let k = range.dataset.k
        let v = Number(range.value)
        paintFill(range)
        dispatchValue(k, k === 'size' ? sliderToSize(v) : v / 100)
      })
    }

    for (let num of el.querySelectorAll('input.pen-settings_num[data-k]')) {
      const apply = () => {
        let k = num.dataset.k
        let v = parseFloat(num.value)
        if (!isFinite(v)) { this.render(); return }
        dispatchValue(k, k === 'size' ? Math.min(Math.max(v, 1), SIZE_MAX) : Math.min(Math.max(v, 5), 100) / 100)
      }
      num.addEventListener('change', apply)
      num.addEventListener('focus', () => { this.onTextInput(true); num.select() })
      num.addEventListener('blur', () => { this.onTextInput(false); this.render() })
      num.addEventListener('keydown', e => {
        // keep digits/arrows away from the tool shortcuts; Enter/Escape leave the field
        e.stopPropagation()
        if (e.key === 'Enter') { apply(); num.blur() }
        if (e.key === 'Escape') { this.render(); num.blur() }
      })
    }

    this.q('.pen-settings_default').addEventListener('click', () => {
      let tool = this.store.getState().toolbar.activeTool
      if (!tool) return
      this.store.dispatch({ type: 'TOOLBAR_TOOL_RESET_ORIGINAL', payload: { names: [tool] }, meta: { scope: 'local' } })
      this.flash(this.q('.pen-settings_default'))
    })

    this.q('.pen-settings_reset-all').addEventListener('click', () => {
      this.store.dispatch({ type: 'TOOLBAR_TOOL_RESET_ORIGINAL', payload: { names: PEN_NAMES }, meta: { scope: 'local' } })
      this.flash(this.q('.pen-settings_reset-all'))
    })

    observeStore(this.store, state => state.toolbar, () => this.render(), true)
  }

  isOpen () { return this.el.classList.contains('is-open') }

  setOpen (open) {
    this.el.classList.toggle('is-open', !!open)
    if (open) this.place()
  }

  // vertically next to the active pen (eraser: next to the tool grid)
  place () {
    const name = this.store.getState().toolbar.activeTool
    const btn = document.getElementById('toolbar-' + name)
    if (!btn || !this.dock) return
    const d = this.dock.getBoundingClientRect()
    const r = btn.getBoundingClientRect()
    const h = this.el.offsetHeight || 190
    const top = Math.max(0, Math.min(r.top + r.height / 2 - d.top - 22, window.innerHeight - d.top - h - 8))
    this.el.style.top = Math.round(top) + 'px'
  }

  flash (btn) {
    btn.classList.add('is-done')
    setTimeout(() => btn.classList.remove('is-done'), 600)
  }

  render () {
    let state = this.store.getState().toolbar
    let name = state.activeTool
    let tool = name && state.tools[name]
    if (!tool) return

    const setNum = (k, text) => {
      let num = this.q(`input.pen-settings_num[data-k="${k}"]`)
      if (num && document.activeElement !== num) num.value = text
    }
    const setRange = (k, v) => {
      let r = this.q(`input[type=range][data-k="${k}"]`)
      if (r) { r.value = v; paintFill(r) }
    }
    setNum('size', fmtSize(tool.size))
    setRange('size', sizeToSlider(tool.size))
    setNum('strokeOpacity', Math.round(tool.strokeOpacity * 100))
    setRange('strokeOpacity', Math.round(tool.strokeOpacity * 100))
    setNum('nodeOpacity', Math.round(tool.nodeOpacity * 100))
    setRange('nodeOpacity', Math.round(tool.nodeOpacity * 100))

    this.el.classList.toggle('is-eraser', name === 'eraser')
    // ink dot on every pen image = current color of that pen (makes the pens easier to tell apart)
    for (const n of PEN_NAMES) {
      const dot = document.querySelector(`#toolbar-${n} .pen-ink`)
      if (dot && state.tools[n]) dot.style.backgroundColor = Color(util.numberToColor(state.tools[n].color)).toCSS()
    }
    if (this.isOpen()) this.place()

    let orig = ORIGINAL_TOOL_VALUES[name]
    let isOrig = orig &&
      orig.size === tool.size && orig.nodeOpacity === tool.nodeOpacity &&
      orig.strokeOpacity === tool.strokeOpacity
    let def = this.q('.pen-settings_default')
    def.classList.toggle('is-same', !!isOrig)
    if (orig) {
      def.dataset.tip = 'Reset pen'
      def.dataset.tipText = `Sets this pen back to size ${fmtSize(orig.size)}, opacity ${Math.round(orig.strokeOpacity * 100)} %, flow ${Math.round(orig.nodeOpacity * 100)} %.`
    } else {
      delete def.dataset.tip
      delete def.dataset.tipText
    }

    let toolBtn = document.getElementById('toolbar-' + name)
    this.q('.pen-settings_tool').textContent = toolBtn ? (toolBtn.dataset.tip || toolBtn.dataset.tooltipTitle) : name
  }
}

module.exports = PenSettings
module.exports.sizeToSlider = sizeToSlider
module.exports.sliderToSize = sliderToSize
