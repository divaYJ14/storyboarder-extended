const remote = require('@electron/remote')
const EventEmitter = require('events').EventEmitter
const Color = require('color-js')

const Detector = require('../vendor/Detector')

const util = require('../utils/index')
const sfx = require('../wonderunit-sound')
const observeStore = require('../shared/helpers/observeStore')

class Toolbar extends EventEmitter {
  constructor (store, el) {
    super()

    this.store = store
    this.el = el
    // Second root: pen block on the stage (#tool-dock) – pens, move/scale/lasso/fill/eraser/clear, colors;
    // third root: bar above the board (#stage-bar) – onion skin
    this.roots = [el, document.getElementById('tool-dock'), document.getElementById('stage-bar')].filter(Boolean)

    this.swatchTimer = null
    this.swatchDelay = 2000

    this.onButtonDown = this.onButtonDown.bind(this)
    this.onButtonOver = this.onButtonOver.bind(this)
    this.onSwatchUp = this.onSwatchUp.bind(this)
    this.onSwatchDown = this.onSwatchDown.bind(this)

    this.draggables = []

    this.attachedCallback(this.el)

    // listen for changes to the toolbar state
    observeStore(this.store, state => state.toolbar, this.render.bind(this), true)
  }

  q (sel) {
    for (let root of this.roots) {
      let found = root.querySelector(sel)
      if (found) return found
    }
    return null
  }

  qa (sel) {
    return [].concat(...this.roots.map(root => [...root.querySelectorAll(sel)]))
  }

  attachedCallback () {
    const immediateButtons = this.qa('.button:not([id^="toolbar-palette-color"])')
    const swatchButtons = this.qa('.button[id^="toolbar-palette-color"]')
    const overableControls = [].concat(
      immediateButtons,
      swatchButtons
    )

    for (let buttonEl of immediateButtons) {
      buttonEl.addEventListener('pointerdown', this.onButtonDown)
    }

    for (let buttonEl of swatchButtons) {
      // buttonEl.addEventListener('pointerup', this.onSwatchUp)
      buttonEl.addEventListener('pointerdown', this.onSwatchDown)
    }

    for (let el of overableControls) {
      el.addEventListener('pointerenter', this.onButtonOver)
    }

    this.draggables.push(
      new DraggableText({
        el: this.el.querySelector('.toolbar-brush-modifier-controls_size'),
        getValue: () => {
          let state = this.store.getState()
          return state.toolbar.tools[state.toolbar.activeTool].size
        },
        setValue: (pos, curr) => {
          let payload = curr + (pos * 256)
          if (payload > 1 && payload <= 1.25) {
            payload = 1.25
          } else if (payload > 1.25 && payload < 1.75) {
            payload = 1.5
          } else if (payload >= 1.75 && payload < 2) {
            payload = 1.75
          } else {
            payload = Math.floor(payload)
          }
          this.store.dispatch({ type: 'TOOLBAR_BRUSH_SIZE_SET', payload, meta: { scope: 'local' } })
          // TODO sound, throttled
        },
        formatValueForDisplay: value => {
          if (value > 1 && value < 2) {
            return value
          } else {
            return Math.round(value)
          }
        }
      })
    )

    this.draggables.push(
      new DraggableText({
        el: this.el.querySelector('.toolbar-brush-modifier-controls_stroke-opacity'),
        getValue: () => {
          let state = this.store.getState()
          return state.toolbar.tools[state.toolbar.activeTool].strokeOpacity
        },
        setValue: (pos, curr) => {
          let payload = curr + (pos * 10)
          this.store.dispatch({ type: 'TOOLBAR_BRUSH_STROKE_OPACITY_SET', payload, meta: { scope: 'local' } })
        },
        formatValueForDisplay: value => {
          return Math.round(value * 100) + '%'
        }
      })
    )
  }

  // TODO cleanup, remove listeners
  // detachedCallback () {}

  getEventTargetSelection (target) {
    // interpret brush tool icon div clicks
    // a click on the icon/text inside the button (svg, use, span) counts for the button
    let button = target.closest && target.closest('.button')
    if (button) {
      target = button
    } else if (target.classList.contains('icon')) {
      target = target.parentNode
    }

    return target.id.replace(/^toolbar-/, '')
  }

  onButtonDown (event) {
    let selection = this.getEventTargetSelection(event.target)

    const state = this.store.getState()

    switch (selection) {
      // tools
      case 'light-pencil':
      case 'brush':
      case 'tone':
      case 'pencil':
      case 'pen':
      case 'note-pen':
      case 'eraser':
        // choosing a pen ends move/scale (otherwise the highlight gets stuck)
        if (state.toolbar.mode === 'moving' || state.toolbar.mode === 'scaling') {
          this.store.dispatch({ type: 'TOOLBAR_MODE_SET', payload: 'drawing', meta: { scope: 'local' } })
        }
        // also re-pick the same pen while Pointer/Hand is active (that clears the neutral tool)
        if (state.toolbar.activeTool !== selection || state.toolbar.neutral) {
          this.store.dispatch({ type: 'TOOLBAR_TOOL_CHANGE', payload: selection, meta: { scope: 'local' } })
          sfx.playEffect('tool-' + selection)
        }
        break

      // neutral tools: Pointer (V) draws nothing, Hand (H) pans
      case 'pointer':
      case 'hand':
        if (state.toolbar.mode !== 'drawing') {
          this.store.dispatch({ type: 'TOOLBAR_MODE_SET', payload: 'drawing', meta: { scope: 'local' } })
        }
        this.store.dispatch({ type: 'TOOLBAR_NEUTRAL_SET', payload: selection, meta: { scope: 'local' } })
        break

      case 'trash':
        this.emit('trash')
        break
      case 'fill':
        this.emit('fill')
        break
      case 'guides-menu':
        this.emit('guides-menu', this.q('#toolbar-guides-menu'))
        break
      case 'onion-skin':
        this.store.dispatch({ type: 'TOOLBAR_ONION_TOGGLE' })
        sfx.playEffect('metal')
        break
      case 'lightbox':
        // coming later
        break

      case 'move':
        // attempt change
        this.store.dispatch({
          type: 'TOOLBAR_MODE_SET',
          payload: this.store.getState().toolbar.mode === 'moving' ? 'drawing' : 'moving',
          meta: { scope: 'local' }
        })
        // play a sound if it worked
        if (this.store.getState().toolbar.mode === 'moving') {
          sfx.playEffect('metal')
        }
        break
      case 'scale':
        // attempt change
        this.store.dispatch({
          type: 'TOOLBAR_MODE_SET',
          payload: this.store.getState().toolbar.mode === 'scaling' ? 'drawing' : 'scaling',
          meta: { scope: 'local' }
        })
        // play a sound if it worked
        if (this.store.getState().toolbar.mode === 'scaling') {
          sfx.playEffect('metal')
        }
        break

      case 'marquee':
        // attempt toggle
        this.store.dispatch({
          type: 'TOOLBAR_MODE_SET',
          payload: this.store.getState().toolbar.mode === 'marquee'
            ? 'drawing'
            : 'marquee',
          meta: { scope: 'local' }
        })
        // play a sound if it worked
        if (this.store.getState().toolbar.mode === 'marquee') {
          sfx.playEffect('metal')
        }
        break

      // undo/redo
      case 'undo':
        this.emit('undo')
        break
      case 'redo':
        this.emit('redo')
        break

      case 'current-color':
        if (state.toolbar.activeTool === 'eraser') return
        this.emit('current-color-picker')
        break

      case 'grid':
        this.store.dispatch({ type: 'TOOLBAR_GUIDE_TOGGLE', payload: 'grid' })
        // this.store.dispatch({ type: 'PLAY_SOUND', payload: 'metal' }) // TODO
        sfx.playEffect('metal')
        break
      case 'center':
        this.store.dispatch({ type: 'TOOLBAR_GUIDE_TOGGLE', payload: 'center' })
        // this.store.dispatch({ type: 'PLAY_SOUND', payload: 'metal' }) // TODO
        sfx.playEffect('metal')
        break
      case 'thirds':
        this.store.dispatch({ type: 'TOOLBAR_GUIDE_TOGGLE', payload: 'thirds' })
        // this.store.dispatch({ type: 'PLAY_SOUND', payload: 'metal' }) // TODO
        sfx.playEffect('metal')
        break
      case 'perspective':
        this.store.dispatch({ type: 'TOOLBAR_GUIDE_TOGGLE', payload: 'perspective' })
        // this.store.dispatch({ type: 'PLAY_SOUND', payload: 'metal' }) // TODO
        sfx.playEffect('metal')
        break

      case 'onion':
        this.store.dispatch({ type: 'TOOLBAR_ONION_TOGGLE' })
        sfx.playEffect('metal')
        break
      case 'captions':
        this.store.dispatch({ type: 'TOOLBAR_CAPTIONS_TOGGLE' })
        sfx.playEffect('metal')
        break
      case 'open-in-editor':
        this.emit('open-in-editor')
        break
      case 'pomodoro-rest':
        sfx.playEffect('metal')
        this.emit('pomodoro-rest')
        break
      case 'pomodoro-running':
      case 'pomodoro-running-status':
        this.emit('pomodoro-running')
        break

      default:
        // console.log('toolbar selection', selection)
        break
    }
  }

  onSwatchDown (event) {
    const state = this.store.getState()

    if (state.toolbar.activeTool == null || state.toolbar.activeTool === 'eraser') return

    clearTimeout(this.swatchTimer)
    this.swatchTimer = setTimeout(this.onSwatchColorPicker.bind(this, event.target), this.swatchDelay)

    document.addEventListener('pointerup', this.onSwatchUp)
  }

  onSwatchColorPicker (target) {
    clearTimeout(this.swatchTimer)
    this.swatchTimer = null
    document.removeEventListener('pointerup', this.onSwatchUp)

    let selection = this.getEventTargetSelection(target)

    switch (selection) {
      case 'palette-colorA':
      case 'palette-colorB':
      case 'palette-colorC':
        let index = ['palette-colorA', 'palette-colorB', 'palette-colorC'].indexOf(selection)
        this.emit('palette-color-picker', { target, index })
        break
    }
  }

  onSwatchUp (event) {
    if (this.swatchTimer) {
      // timer is still running so we never showed the Color Picker
      clearTimeout(this.swatchTimer)
      this.swatchTimer = null

      if (this.store.getState().toolbar.activeTool === 'eraser') return

      let selection = this.getEventTargetSelection(event.target)
      let index = ['palette-colorA', 'palette-colorB', 'palette-colorC'].indexOf(selection)

      if (index > -1) {
        this.store.dispatch((dispatch, getState) => {
          const state = getState()
          dispatch({
            type: 'TOOLBAR_TOOL_SET',
            payload: {
              color: state.toolbar.tools[state.toolbar.activeTool].palette[index]
            }
          })
        })
      }
    }
  }

  getState () {
    return this.state
  }

  render () {
    const state = this.store.getState()

    for (let brushEl of this.qa('.button[data-group=brushes]')) {
      // With move/scale/lasso no pen is highlighted, only the active tool below
      let modeActive = ['moving', 'scaling', 'marquee'].includes(state.toolbar.mode)
      brushEl.classList.toggle('active', !modeActive && !state.toolbar.neutral && brushEl.id === `toolbar-${state.toolbar.activeTool}`)
    }
    {
      let modeActive = ['moving', 'scaling', 'marquee'].includes(state.toolbar.mode)
      for (let name of ['pointer', 'hand']) {
        let el = this.q('#toolbar-' + name)
        if (el) el.classList.toggle('active', !modeActive && state.toolbar.neutral === name)
      }
    }

    let btnMove = this.q('#toolbar-move')
    let btnScale = this.q('#toolbar-scale')
    let btnMarquee = this.q('#toolbar-marquee')

    switch (state.toolbar.mode) {
      case 'moving':
        btnMove.classList.add('active')
        btnScale.classList.remove('active')
        btnMarquee.classList.remove('active')
        break
      case 'scaling':
        btnScale.classList.add('active')
        btnMove.classList.remove('active')
        btnMarquee.classList.remove('active')
        break
      case 'marquee':
        btnScale.classList.remove('active')
        btnMove.classList.remove('active')
        btnMarquee.classList.add('active')
        break
      default:
        btnScale.classList.remove('active')
        btnMove.classList.remove('active')
        btnMarquee.classList.remove('active')
        break
    }

    let btnCaptions = this.q('#toolbar-captions')
    if (state.toolbar.captions) {
      btnCaptions.classList.add('active')
    } else {
      btnCaptions.classList.remove('active')
    }

    // Guides ▾ / Onion skin in the header bar (the menu itself: stage-layers.js)
    let btnOnion = this.q('#toolbar-onion-skin')
    if (btnOnion) btnOnion.classList.toggle('active', !!state.toolbar.onion)

    // Name and image of the active tool at the front of the header bar
    let activeEl = this.q('#toolbar-active-tool')
    if (activeEl) {
      let modeNames = { moving: 'Move', scaling: 'Scale', marquee: 'Lasso' }
      let toolBtn = this.q(`#toolbar-${state.toolbar.activeTool}`)
      let name = modeNames[state.toolbar.mode] ||
        (toolBtn ? (toolBtn.dataset.tip || toolBtn.dataset.tooltipTitle) : state.toolbar.activeTool)
      activeEl.querySelector('.toolbar-active-tool_name').textContent = name || ''
      activeEl.dataset.tool = modeNames[state.toolbar.mode] ? state.toolbar.mode : state.toolbar.activeTool
      let icons = { moving: 'icon-move', scaling: 'icon-scale', marquee: 'icon-marquee', eraser: 'icon-eraser' }
      let use = activeEl.querySelector('use')
      if (use) use.setAttribute('xlink:href', './img/symbol-defs.svg#' + (icons[activeEl.dataset.tool] || 'icon-pencil'))
    }

    if (state.toolbar.activeTool && state.toolbar.activeTool !== 'eraser') {
      this.q('#toolbar-current-color .icon').style.backgroundColor = Color(
        util.numberToColor(
          state.toolbar.tools[state.toolbar.activeTool].color
        )
      )

      let palette = state.toolbar.tools[state.toolbar.activeTool].palette
      const paletteIcons = ['A', 'B', 'C'].map(letter => this.q(`#toolbar-palette-color${letter} .icon`))
      paletteIcons[0].style.backgroundColor = Color(util.numberToColor(palette[0])).toCSS()
      paletteIcons[1].style.backgroundColor = Color(util.numberToColor(palette[1])).toCSS()
      paletteIcons[2].style.backgroundColor = Color(util.numberToColor(palette[2])).toCSS()
    }

    if (state.toolbar.activeTool) {
      for (let draggable of this.draggables) {
        draggable.render()
      }
    }

  }

  onButtonOver (event) {
    sfx.rollover()
  }

  startPomodoroTimer (data) {
    let elRest = document.querySelector('#toolbar-pomodoro-rest')
    elRest.style.display = 'none'
    let elRunning = document.querySelector('#toolbar-pomodoro-running')
    elRunning.style.display = 'flex'
    let elRunningStatus = document.querySelector('#toolbar-pomodoro-running-status')
    elRunningStatus.innerHTML = data.remainingFriendly
  }

  updatePomodoroTimer (data = { remaining: 0 }) {
    let elRest = document.querySelector('#toolbar-pomodoro-rest')
    let elRunning = document.querySelector('#toolbar-pomodoro-running')
    let elRunningStatus = document.querySelector('#toolbar-pomodoro-running-status')
    switch (data.state) {
      case 'running':
        elRunningStatus.innerHTML = data.remainingFriendly
        break
      case 'completed':
        elRest.style.display = 'flex'
        elRunning.style.display = 'none'
        break
      case 'rest':
        elRest.style.display = 'flex'
        elRunning.style.display = 'none'
    }
  }
}

class DraggableText {
    constructor ({ el, getValue, setValue, formatValueForDisplay }) {
      this.onPointerMove = this.onPointerMove.bind(this)

      this.el = el

      this.getValue = getValue.bind(this)
      this.setValue = setValue.bind(this)
      this.formatValueForDisplay = formatValueForDisplay.bind(this)

      this.anchorX = null
      this.anchorValue = null

      this.el.addEventListener('pointerdown', event => {
        this.anchorX = event.clientX
        this.anchorValue = getValue()
        document.addEventListener('pointermove', this.onPointerMove)
      })

      document.addEventListener('pointerup', event => {
        document.removeEventListener('pointermove', this.onPointerMove)
      })

      // document.addEventListener('pointerleave', event => {
      //   document.removeEventListener('pointermove', this.onPointerMove)
      // })
      // 
      // document.addEventListener('blur', event => {
      //   document.removeEventListener('pointermove', this.onPointerMove)
      // })
    }
    onPointerMove (event) {
      this.setValue((event.clientX - this.anchorX) / document.body.offsetWidth, this.anchorValue)
    }
    render () {
      this.el.innerHTML = this.formatValueForDisplay(this.getValue())
    }
}

module.exports = Toolbar
