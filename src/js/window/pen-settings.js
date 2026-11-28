// Pen settings panel below the pen block on the stage (#tool-dock), 28.11.2026.
// Size, opacity (stroke opacity, same value as "Opacity" in the header bar), flow (node opacity =
// how dark each dab is) and color of the ACTIVE pen. Values live in the toolbar state per pen,
// main-window saves them to the preferences. "Default" / "Reset all pens" go back to the original
// upstream values (ORIGINAL_TOOL_VALUES in reducers/toolbar.js).
const Color = require('color-js')
const util = require('../utils/index')
const observeStore = require('../shared/helpers/observeStore')
const { ORIGINAL_TOOL_VALUES } = require('../shared/reducers/toolbar')

const OPEN_KEY = 'sb.penSettings.open'
const PEN_NAMES = ['light-pencil', 'brush', 'tone', 'pencil', 'pen', 'note-pen', 'eraser']

// size slider is logarithmic: small sizes (1–10) get most of the travel
const SIZE_MAX = 256
const sizeToSlider = size => Math.round(Math.log(Math.max(1, size)) / Math.log(SIZE_MAX) * 1000)
const sliderToSize = v => Math.max(1, Math.round(Math.pow(SIZE_MAX, v / 1000)))
const fmtSize = size => (size > 1 && size < 2) ? String(size) : String(Math.round(size))

class PenSettings {
  constructor ({ store, el, onColorClick, onTextInput }) {
    this.store = store
    this.el = el
    this.onColorClick = onColorClick
    this.onTextInput = onTextInput || (() => {})
    if (!el) return

    this.q = sel => el.querySelector(sel)
    this.toggleEl = this.q('.pen-settings_toggle')

    let open = false
    try { open = window.localStorage.getItem(OPEN_KEY) === '1' } catch (e) {}
    this.setOpen(open)

    this.toggleEl.addEventListener('click', () => {
      this.setOpen(!this.el.classList.contains('is-open'))
      try { window.localStorage.setItem(OPEN_KEY, this.el.classList.contains('is-open') ? '1' : '0') } catch (e) {}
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

    this.q('.pen-settings_swatch').addEventListener('click', event => {
      if (this.onColorClick) this.onColorClick(event.currentTarget)
    })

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

  setOpen (open) {
    this.el.classList.toggle('is-open', open)
    this.toggleEl.setAttribute('aria-expanded', open ? 'true' : 'false')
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
      if (r) r.value = v
    }
    setNum('size', fmtSize(tool.size))
    setRange('size', sizeToSlider(tool.size))
    setNum('strokeOpacity', Math.round(tool.strokeOpacity * 100))
    setRange('strokeOpacity', Math.round(tool.strokeOpacity * 100))
    setNum('nodeOpacity', Math.round(tool.nodeOpacity * 100))
    setRange('nodeOpacity', Math.round(tool.nodeOpacity * 100))

    this.el.classList.toggle('is-eraser', name === 'eraser')
    this.q('.pen-settings_swatch').style.backgroundColor = Color(util.numberToColor(tool.color)).toCSS()

    let orig = ORIGINAL_TOOL_VALUES[name]
    let isOrig = orig &&
      orig.size === tool.size && orig.nodeOpacity === tool.nodeOpacity &&
      orig.strokeOpacity === tool.strokeOpacity && orig.color === tool.color
    let def = this.q('.pen-settings_default')
    def.classList.toggle('is-same', !!isOrig)
    def.title = orig
      ? `Back to the original values of this pen: size ${fmtSize(orig.size)}, opacity ${Math.round(orig.strokeOpacity * 100)} %, flow ${Math.round(orig.nodeOpacity * 100)} %` + (name === 'eraser' ? '' : ', original color')
      : ''

    let toolBtn = document.getElementById('toolbar-' + name)
    this.q('.pen-settings_tool').textContent = toolBtn ? toolBtn.dataset.tooltipTitle : name
  }
}

module.exports = PenSettings
module.exports.sizeToSlider = sizeToSlider
module.exports.sliderToSize = sliderToSize
