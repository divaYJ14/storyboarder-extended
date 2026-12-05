// Left column of the main window with four tabs side by side (Paket 2, 29.11.2026):
// Board pool | Script | Storybits | Effects.
// - Script: the existing scenes/script list (moved unchanged into its pane).
// - Board pool: the boards of the scene as a list, click = go to the board.
// - Storybits: the app library (shared/building-blocks), double-click or "Insert" = insert after the current board;
//   drag into the timeline = insert at that position, drag up/down in the list = reorder,
//   right-click = rename, kind, replace with the selected boards (05.12.2026, each one undo step).
// - Effects: transition tiles, dragged onto a cut in the timeline (TrackTimeline.dropEdgeAt/showDropTarget).
//   The data written is the same as with the transition menu at the cut (board.transitionOut / transitionIn).
const Transitions = require('../shared/transitions')
const AudioPlan = require('../shared/audio-plan')

const TABS = [
  ['pool', 'Board pool', 'Lists all boards of this scene.'],
  ['script', 'Script', 'Shows the scenes and the script text.'],
  ['bits', 'Storybits', 'Your saved groups of boards, ready to insert again.'],
  ['fx', 'Effects', 'Transitions to drag onto a cut in the timeline.']
]

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const fmtS = ms => (Math.round((ms || 0) / 100) / 10).toFixed(1) + ' s'

// small pictures of the tiles (DaVinci-like: two frames meeting)
const PIC = {
  dissolve: '<rect x="2" y="4" width="36" height="20" fill="#6a6a6a"/><rect x="26" y="4" width="36" height="20" fill="#bdbdbd" opacity=".75"/>',
  fade: c => `<rect x="2" y="4" width="28" height="20" fill="#8a8a8a"/><rect x="32" y="4" width="30" height="20" fill="${c === 'white' ? '#f2f2f2' : '#000'}" stroke="#555" stroke-width="1"/>`,
  wipe: '<rect x="2" y="4" width="60" height="20" fill="#bdbdbd"/><path d="M2 4 H34 L28 24 H2 Z" fill="#5a5a5a"/>',
  smash: '<rect x="2" y="4" width="28" height="20" fill="#5a5a5a"/><rect x="34" y="4" width="28" height="20" fill="#bdbdbd"/><path d="M31 3 L28 13 L34 13 L30 25" stroke="#e6c34a" stroke-width="2" fill="none"/>',
  match: '<rect x="2" y="4" width="28" height="20" fill="#5a5a5a"/><rect x="34" y="4" width="28" height="20" fill="#5a5a5a"/><circle cx="16" cy="14" r="6" fill="none" stroke="#e6e6e6" stroke-width="1.6"/><circle cx="48" cy="14" r="6" fill="none" stroke="#e6e6e6" stroke-width="1.6"/>',
  cut: '<rect x="2" y="4" width="29" height="20" fill="#5a5a5a"/><rect x="33" y="4" width="29" height="20" fill="#bdbdbd"/>',
  crossfade: '<path d="M4 6 L60 22 M4 22 L60 6" stroke="#8a8a8a" stroke-width="1.6"/>',
  jcut: '<rect x="4" y="5" width="56" height="7" fill="#5a5a5a"/><rect x="4" y="16" width="30" height="7" fill="#4b6b4b"/><rect x="24" y="16" width="36" height="7" fill="#6b8f6b"/>',
  lcut: '<rect x="4" y="5" width="56" height="7" fill="#5a5a5a"/><rect x="4" y="16" width="38" height="7" fill="#4b6b4b"/><rect x="32" y="16" width="28" height="7" fill="#6b8f6b"/>'
}
const arrowSvg = rot => `<svg viewBox="0 0 10 10" width="10" height="10" style="transform:rotate(${rot}deg)"><path d="M8.5 5H2M4.5 2L1.5 5L4.5 8" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>`
const DIR_ARROWS = { left: arrowSvg(0), right: arrowSvg(180), up: arrowSvg(90), down: arrowSvg(270) }

class LeftPanel {
  constructor (opts) {
    // opts: colEl, getBoards, getCurrent, gotoBoard, thumbSrc(board), boardDuration(board),
    //       listBlocks(), blockThumb(block), insertBlock(id, insertAt?), blockMenu(id) -> menu items,
    //       reorderBlocks(ids), getTimeline(), setTransition(edge, value),
    //       onTabChange(tab)
    this.opts = opts
    this.col = opts.colEl
    this.fx = { fadeColor: 'black', wipeDir: 'left' }
    try {
      const st = JSON.parse(localStorage.getItem('sb.fx') || '{}')
      if (st.fadeColor === 'white') this.fx.fadeColor = 'white'
      if (Transitions.DIRS.includes(st.wipeDir)) this.fx.wipeDir = st.wipeDir
    } catch (e) {}
    this.build()
    let tab = 'script'
    try { tab = localStorage.getItem('sb.leftTab') || 'script' } catch (e) {}
    this.setTab(TABS.find(t => t[0] === tab) ? tab : 'script', { save: false })
  }

  build () {
    const col = this.col
    const bar = document.createElement('div')
    bar.id = 'lp-tabs'
    bar.innerHTML = TABS.map(([k, t, tip]) => `<button data-tab="${k}" data-tip="${t}" data-tip-text="${esc(tip)}">${t}</button>`).join('')
    // the existing content of the column becomes the Script pane; the project line stays at the bottom of the column
    const script = document.createElement('div')
    script.className = 'lp-pane'
    script.dataset.pane = 'script'
    const projectLine = col.querySelector('#project-line')
    ;[...col.children].forEach(ch => { if (ch !== projectLine) script.appendChild(ch) })
    const pool = document.createElement('div')
    pool.className = 'lp-pane'
    pool.dataset.pane = 'pool'
    pool.innerHTML = '<div class="list-group-head"><span>Boards</span><span class="lp-count"></span></div><div class="lp-pool"></div>'
    const bits = document.createElement('div')
    bits.className = 'lp-pane'
    bits.dataset.pane = 'bits'
    const fx = document.createElement('div')
    fx.className = 'lp-pane'
    fx.dataset.pane = 'fx'
    col.insertBefore(bar, projectLine)
    col.insertBefore(pool, projectLine)
    col.insertBefore(script, projectLine)
    col.insertBefore(bits, projectLine)
    col.insertBefore(fx, projectLine)
    this.panes = { pool, script, bits, fx }
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-tab]')
      if (b) { this.setTab(b.dataset.tab); b.blur() }
    })

    pool.addEventListener('click', e => {
      const row = e.target.closest('[data-i]')
      if (row) this.opts.gotoBoard(Number(row.dataset.i))
    })

    bits.addEventListener('dblclick', e => {
      const row = e.target.closest('[data-id]')
      if (row) this.opts.insertBlock(row.dataset.id)
    })
    bits.addEventListener('click', e => {
      const btn = e.target.closest('[data-insert]')
      if (btn) { e.preventDefault(); this.opts.insertBlock(btn.dataset.insert) }
    })
    bits.addEventListener('contextmenu', e => {
      const row = e.target.closest('.lp-bit[data-id]')
      const t = this.opts.getTimeline()
      if (!row || !t || !this.opts.blockMenu) return
      e.preventDefault()
      const items = this.opts.blockMenu(row.dataset.id)
      if (items && items.length) t.openMenu(items, { x: e.clientX, y: e.clientY })
    })
    bits.addEventListener('pointerdown', e => this.onBitDown(e))

    this.renderFx()
    fx.addEventListener('click', e => {
      const c = e.target.closest('[data-fade]')
      if (c) { this.fx.fadeColor = c.dataset.fade; this.saveFx(); this.renderFx(); return }
      const d = e.target.closest('[data-wdir]')
      if (d) { this.fx.wipeDir = d.dataset.wdir; this.saveFx(); this.renderFx() }
    })
    fx.addEventListener('pointerdown', e => this.onTileDown(e))
  }

  saveFx () { try { localStorage.setItem('sb.fx', JSON.stringify(this.fx)) } catch (e) {} }

  setTab (tab, { save = true } = {}) {
    this.tab = tab
    this.col.querySelectorAll('#lp-tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab))
    Object.entries(this.panes).forEach(([k, el]) => { el.style.display = k === tab ? 'flex' : 'none' })
    if (save) { try { localStorage.setItem('sb.leftTab', tab) } catch (e) {} }
    this.dirty = true
    this.refresh()
    this.opts.onTabChange && this.opts.onTabChange(tab)
  }

  // called whenever boards, timing or the current board change (renderSceneTimeline); cheap when hidden
  refresh () {
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = null
      if (this.col.style.display === 'none') return
      if (this.tab === 'pool') this.renderPool()
      else if (this.tab === 'bits' && this.dirty) this.renderBits()
      this.dirty = false
    })
  }

  // library changed (saved/inserted storybit)
  blocksChanged () { this.dirty = true; this.refresh() }

  renderPool () {
    const boards = this.opts.getBoards() || []
    const cur = this.opts.getCurrent()
    const pane = this.panes.pool
    pane.querySelector('.lp-count').textContent = boards.length
    const list = pane.querySelector('.lp-pool')
    const html = boards.map((b, i) => {
      const t = i > 0 ? Transitions.listLabel(Transitions.outAt(boards, i - 1)) : ''
      return `<div class="lp-board${i === cur ? ' active' : ''}" data-i="${i}" title="Go to board ${esc(b.shot || i + 1)}">` +
        `<img src="${esc(this.opts.thumbSrc(b))}" alt="" draggable="false">` +
        `<span class="lp-board__no">${esc(b.shot || i + 1)}</span>` +
        `<span class="lp-board__m">${fmtS(this.opts.boardDuration(b))}${t ? ' · ' + esc(t) : ''}</span></div>`
    }).join('')
    if (html !== this.poolHtml) {
      this.poolHtml = html
      list.innerHTML = html
    }
    const act = list.querySelector('.lp-board.active')
    if (act && act.dataset.i !== this.poolScrolledTo) {
      this.poolScrolledTo = act.dataset.i
      act.scrollIntoView({ block: 'nearest' })
    }
  }

  renderBits () {
    const pane = this.panes.bits
    let blocks = []
    try { blocks = this.opts.listBlocks() || [] } catch (e) { blocks = [] }
    if (!blocks.length) {
      pane.innerHTML = '<div class="list-group-head"><span>Storybits</span></div>' +
        '<div class="lp-empty">No storybits yet.<br>Select boards in the timeline, right-click and choose <b>Save as Storybit…</b>. They appear here and can be inserted into any project.</div>'
      return
    }
    pane.innerHTML = '<div class="list-group-head"><span>Storybits</span><span class="lp-count">' + blocks.length + '</span></div>' +
      '<div class="lp-bits">' + blocks.map(b => {
        const thumb = this.opts.blockThumb(b)
        const n = (b.boards || []).length
        return `<div class="lp-bit" data-id="${esc(b.id)}" data-tip="Storybit" data-tip-text="Double-click inserts it after the current board. Drag it into the timeline to insert it there, or up and down to reorder. Right-click to rename it or change its boards.">` +
          (thumb ? `<img src="${esc(thumb)}" alt="" draggable="false">` : '<span class="lp-bit__ph"></span>') +
          `<span class="lp-bit__t">${esc(b.name)}</span>` +
          `<span class="lp-bit__m">${n} board${n === 1 ? '' : 's'}<a href="#" data-insert="${esc(b.id)}">Insert</a></span></div>`
      }).join('') + '</div>'
  }

  renderFx () {
    const f = this.fx
    const tile = (fx, pic, label, tip, extra = '') =>
      `<div class="lp-tile" data-fx='${JSON.stringify(fx)}' data-tip="${esc(label)}" data-tip-text="${esc(tip)}"><svg viewBox="0 0 64 28">${pic}</svg><span class="lp-tile__l">${label}</span>${extra}</div>`
    const fadeChips = '<span class="lp-chips">' + ['black', 'white'].map(c =>
      `<a href="#" data-fade="${c}" class="${f.fadeColor === c ? 'on' : ''}" title="Fade ${c === 'white' ? 'through white' : 'through black'}"><i class="sw ${c}"></i></a>`).join('') + '</span>'
    const wipeChips = '<span class="lp-chips">' + Transitions.DIRS.map(d =>
      `<a href="#" data-wdir="${d}" class="${f.wipeDir === d ? 'on' : ''}" title="Wipe ${d}">${DIR_ARROWS[d]}</a>`).join('') + '</span>'
    this.panes.fx.innerHTML =
      '<div class="list-group-head"><span>Transitions</span><span class="lp-hint">drag onto a cut</span></div>' +
      '<div class="lp-tiles">' +
        tile({ type: 'dissolve' }, PIC.dissolve, 'Dissolve', 'Dissolve – drag onto a cut in the timeline') +
        tile({ type: 'fade', color: f.fadeColor }, PIC.fade(f.fadeColor), 'Fade', `Fade through ${f.fadeColor} – on a cut: out and back in; at the start or end of the scene: fade in / fade out (black only)`, fadeChips) +
        tile({ type: 'wipe', dir: f.wipeDir }, PIC.wipe, 'Wipe', 'Wipe – choose the direction below the picture', wipeChips) +
        tile({ type: 'cut' }, PIC.cut, 'Cut', 'Plain cut – removes the transition at this cut') +
      '</div>' +
      '<div class="list-group-head"><span>Cuts</span><span class="lp-hint">notation only</span></div>' +
      '<div class="lp-tiles">' +
        tile({ type: 'smash' }, PIC.smash, 'Smash cut', 'Smash cut – written into the board text and PDF, no visible effect') +
        tile({ type: 'match' }, PIC.match, 'Match cut', 'Match cut – written into the board text and PDF, no visible effect') +
      '</div>' +
      '<div class="list-group-head"><span>Audio</span><span class="lp-hint">drag onto a cut</span></div>' +
      '<div class="lp-tiles">' +
        tile({ audio: 'crossfade' }, PIC.crossfade, 'Crossfade', 'Audio crossfade – the sound before the cut fades out while the next one fades in (needs sound on one side)') +
        tile({ audio: 'jcut' }, PIC.jcut, 'J-cut', 'J-cut – the sound of the next board starts before the picture cuts (needs sound on the next board)') +
        // L-cut stays off: a board sound already runs past the cut to the end of its file; a real L-cut needs an out point / trimming, which the board model has no field for
        `<div class="lp-tile off" title="L-cut: not yet – a board sound already plays on past the cut until the file ends. Controlling how far needs an out point for sounds, which the project file does not have yet."><svg viewBox="0 0 64 28">${PIC.lcut}</svg><span class="lp-tile__l">L-cut</span></div>` +
      '</div>'
  }

  /* ---------- drag a storybit: into the timeline (insert there) or within the list (reorder) ---------- */
  onBitDown (e) {
    if (e.button !== 0 || e.target.closest('a')) return
    const row = e.target.closest('.lp-bit[data-id]')
    if (!row) return
    const id = row.dataset.id
    const list = row.parentNode
    const x0 = e.clientX, y0 = e.clientY
    let ghost = null, slot = -1, pos = -1
    const tl = () => this.opts.getTimeline()
    const rows = () => [...list.querySelectorAll('.lp-bit[data-id]')]
    const clearMarks = () => rows().forEach(r => r.classList.remove('drop-before', 'drop-after'))
    const move = ev => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return
        ghost = row.cloneNode(true)
        ghost.removeAttribute('data-tip')
        ghost.classList.add('lp-ghost', 'lp-bit--ghost')
        ghost.style.width = row.offsetWidth + 'px'
        document.body.appendChild(ghost)
        document.body.classList.add('lp-dragging')
        row.classList.add('dragging')
      }
      ghost.style.left = (ev.clientX + 10) + 'px'
      ghost.style.top = (ev.clientY + 10) + 'px'
      clearMarks()
      pos = -1
      slot = -1
      const pane = this.panes.bits.getBoundingClientRect()
      if (ev.clientX >= pane.left && ev.clientX <= pane.right && ev.clientY >= pane.top && ev.clientY <= pane.bottom) {
        // position in the list: before the first row whose middle is below the pointer
        const rs = rows()
        pos = rs.findIndex(r => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2 })
        if (pos < 0) pos = rs.length
        const from = rs.indexOf(row)
        if (pos === from || pos === from + 1) pos = -1 // same place: no marker
        else if (pos < rs.length) rs[pos].classList.add('drop-before')
        else if (rs.length) rs[rs.length - 1].classList.add('drop-after')
      }
      const t = tl()
      if (t) {
        slot = pos >= 0 ? -1 : t.insertSlotAt(ev.clientX, ev.clientY)
        t.showInsertTarget(slot, slot >= 0 ? 'Insert storybit' : '')
      }
      ghost.classList.toggle('ok', slot >= 0 || pos >= 0)
    }
    const up = ev => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('keydown', key, true)
      if (!ghost) return
      ghost.remove()
      document.body.classList.remove('lp-dragging')
      row.classList.remove('dragging')
      clearMarks()
      const t = tl()
      if (t) t.showInsertTarget(-1)
      if (!ev) return
      if (slot >= 0) this.opts.insertBlock(id, slot)
      else if (pos >= 0 && this.opts.reorderBlocks) {
        const ids = rows().map(r => r.dataset.id)
        const from = ids.indexOf(id)
        ids.splice(pos, 0, id)
        ids.splice(from < pos ? from : from + 1, 1)
        this.opts.reorderBlocks(ids)
      }
    }
    const key = ev => { if (ev.key === 'Escape') { slot = -1; pos = -1; up(null) } }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('keydown', key, true)
  }

  /* ---------- drag a tile onto a cut ---------- */
  onTileDown (e) {
    if (e.button !== 0 || e.target.closest('a')) return
    const tileEl = e.target.closest('.lp-tile[data-fx]')
    if (!tileEl) return
    e.preventDefault()
    const fx = JSON.parse(tileEl.dataset.fx)
    const label = tileEl.querySelector('.lp-tile__l').textContent
    const x0 = e.clientX, y0 = e.clientY
    let ghost = null, edge = -1
    const tl = () => this.opts.getTimeline()
    const valueLabel = v => v && v.audio ? AudioPlan.label(v.audio, v.duration) : v ? Transitions.listLabel(v) : 'Cut'
    const move = ev => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return
        ghost = tileEl.cloneNode(true)
        ghost.classList.add('lp-ghost')
        ghost.style.width = tileEl.offsetWidth + 'px'
        document.body.appendChild(ghost)
        document.body.classList.add('lp-dragging')
        tileEl.classList.add('dragging')
      }
      ghost.style.left = (ev.clientX + 10) + 'px'
      ghost.style.top = (ev.clientY + 10) + 'px'
      const t = tl()
      if (!t) return
      edge = t.dropEdgeAt(ev.clientX, ev.clientY, fx)
      t.showDropTarget(edge, edge >= 0 ? valueLabel(t.effectValue(edge, fx)) : '')
      ghost.classList.toggle('ok', edge >= 0)
    }
    const up = ev => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('keydown', key, true)
      const t = tl()
      if (ghost) {
        ghost.remove()
        document.body.classList.remove('lp-dragging')
        tileEl.classList.remove('dragging')
        if (t) t.showDropTarget(-1)
        if (ev && t && edge >= 0) {
          const v = t.effectValue(edge, fx)
          if (v !== undefined) {
            if (v && v.audio) this.opts.setAudioTransition && this.opts.setAudioTransition(edge, v)
            else this.opts.setTransition(edge, v)
          }
        }
      } else if (ev) {
        tileEl.dataset.tipText = 'Drag the tile onto a cut (◆) in the timeline.'
      }
    }
    const key = ev => { if (ev.key === 'Escape') { edge = -1; up(null) } }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('keydown', key, true)
  }
}

module.exports = LeftPanel
