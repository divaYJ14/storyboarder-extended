// Dialogs for building blocks (28.11.) in the look of dialog.js (dlg-*), styles in css/blocks.css.
//   saveDialog({ count, defaultName, defaultKind }) -> Promise<{ name, kind } | null>
//   pickDialog({ blocks, thumbOf }) -> Promise<block id | null>   (thumbOf(block) -> file path or null)
//   renameDialog({ name }) -> Promise<string | null>
const { KINDS, kindOf } = require('../shared/building-blocks')

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fmtDuration = ms => {
  const s = Math.max(0, Math.round((ms || 0) / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

// generic modal: html of the body, buttons [{ label, value, kind }], onReady(box, close)
// close(value) resolves; Esc / click outside -> null. Enter -> getValue() of the primary button.
let open = null
const modal = ({ title, bodyHtml, buttons, wide, onReady, primaryValue }) => new Promise(resolve => {
  if (open) open(null)
  const overlay = document.createElement('div')
  overlay.className = 'dlg-overlay'
  const box = document.createElement('div')
  box.className = 'dlg blk-dlg' + (wide ? ' blk-dlg--wide' : '')
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-modal', 'true')
  box.innerHTML = `<div class="dlg__head">${esc(title)}</div><div class="dlg__body">${bodyHtml}</div><div class="dlg__foot"></div>`
  const foot = box.querySelector('.dlg__foot')
  const prevFocus = document.activeElement
  let done = false
  const close = value => {
    if (done) return
    done = true
    document.removeEventListener('keydown', onKey, true)
    overlay.remove()
    open = null
    if (prevFocus && prevFocus.focus) prevFocus.focus()
    resolve(value)
  }
  buttons.forEach(b => {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'dlg__btn' + (b.kind ? ' dlg__btn--' + b.kind : '')
    el.textContent = b.label
    el.addEventListener('click', () => close(typeof b.value === 'function' ? b.value() : b.value))
    foot.appendChild(el)
  })
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null) }
    else if (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON')) {
      e.preventDefault(); e.stopPropagation()
      const v = primaryValue ? primaryValue() : undefined
      if (v !== undefined) close(v)
    } else e.stopPropagation() // keys belong to the dialog, not to the board behind it
  }
  document.addEventListener('keydown', onKey, true)
  overlay.addEventListener('pointerdown', e => { if (e.target === overlay) close(null) })
  overlay.appendChild(box)
  document.body.appendChild(overlay)
  open = close
  if (onReady) onReady(box, close)
})

const saveDialog = ({ count, defaultName = '', defaultKind = 'other' }) => {
  let box
  const read = () => {
    const name = box.querySelector('.blk-name').value.trim()
    const kind = (box.querySelector('.blk-kind.on') || {}).dataset
    return name ? { name, kind: kind ? kind.kind : 'other' } : undefined
  }
  return modal({
    title: 'Save as Building Block',
    bodyHtml:
      `<p>Keeps ${count === 1 ? 'this board' : 'these ' + count + ' boards'} as a moment for later, with drawings, Shot Generator scene, timing and text.</p>` +
      `<label class="blk-label">Name</label><input class="blk-name" type="text" spellcheck="false" value="${esc(defaultName)}">` +
      `<label class="blk-label">Kind</label><div class="blk-kinds">` +
      KINDS.map(k => `<button type="button" class="blk-kind k-${k.id}${k.id === defaultKind ? ' on' : ''}" data-kind="${k.id}">` +
        `<svg class="icon"><use xlink:href="./img/symbol-defs.svg#${k.icon}"></use></svg>${esc(k.single)}</button>`).join('') +
      `</div>`,
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Save Building Block', value: () => read() || null, kind: 'primary' }
    ],
    primaryValue: read,
    onReady: b => {
      box = b
      const input = b.querySelector('.blk-name')
      b.querySelectorAll('.blk-kind').forEach(el => el.addEventListener('click', () => {
        b.querySelectorAll('.blk-kind').forEach(o => o.classList.toggle('on', o === el))
      }))
      input.focus()
      input.select()
    }
  })
}

const renameDialog = ({ name }) => {
  let box
  const read = () => { const v = box.querySelector('.blk-name').value.trim(); return v || undefined }
  return modal({
    title: 'Rename Building Block',
    bodyHtml: `<label class="blk-label">Name</label><input class="blk-name" type="text" spellcheck="false" value="${esc(name)}">`,
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Rename', value: () => read() || null, kind: 'primary' }
    ],
    primaryValue: read,
    onReady: b => { box = b; const i = b.querySelector('.blk-name'); i.focus(); i.select() }
  })
}

const pickDialog = ({ blocks, thumbOf }) => {
  let box
  const current = () => { const el = box.querySelector('.blk-item.on'); return el ? el.dataset.id : undefined }
  const groups = KINDS.map(k => ({ k, items: blocks.filter(b => kindOf(b.kind).id === k.id) })).filter(g => g.items.length)
  const body = !blocks.length
    ? `<p class="blk-empty">No building blocks yet. Select boards in the timeline and choose <b>Save as Building Block…</b> to keep a moment for later.</p>`
    : `<input class="blk-filter" type="text" placeholder="Filter building blocks" spellcheck="false"><div class="blk-list">` +
      groups.map(({ k, items }) =>
        `<div class="blk-grp" data-kind="${k.id}"><div class="blk-grp-h"><svg class="icon"><use xlink:href="./img/symbol-defs.svg#${k.icon}"></use></svg>${esc(k.label)}<span>${items.length}</span></div><div class="blk-items">` +
        items.map(b => {
          const t = thumbOf(b)
          return `<button type="button" class="blk-item" data-id="${esc(b.id)}" data-search="${esc((b.name + ' ' + ((b.source && b.source.title) || '')).toLowerCase())}">` +
            `<span class="blk-th">${t ? `<img src="${esc(t)}">` : ''}<i class="k-${k.id}"></i></span>` +
            `<span class="blk-t">${esc(b.name)}</span>` +
            `<span class="blk-m">${b.boards.length} board${b.boards.length === 1 ? '' : 's'} · ${fmtDuration(b.duration)}${b.source && b.source.title ? ' · from ' + esc(b.source.title) : ''}</span></button>`
        }).join('') + `</div></div>`).join('') + `</div>`
  return modal({
    title: 'Insert Building Block',
    wide: true,
    bodyHtml: body,
    buttons: blocks.length
      ? [{ label: 'Cancel', value: null }, { label: 'Insert after current board', value: () => current() || null, kind: 'primary' }]
      : [{ label: 'Close', value: null }],
    primaryValue: () => (box ? current() : undefined),
    onReady: (b, close) => {
      box = b
      const items = [...b.querySelectorAll('.blk-item')]
      if (items[0]) items[0].classList.add('on')
      items.forEach(el => {
        el.addEventListener('click', () => items.forEach(o => o.classList.toggle('on', o === el)))
        el.addEventListener('dblclick', () => close(el.dataset.id))
      })
      const filter = b.querySelector('.blk-filter')
      if (filter) {
        filter.addEventListener('input', () => {
          const q = filter.value.trim().toLowerCase()
          items.forEach(el => { el.hidden = q && !el.dataset.search.includes(q) })
          b.querySelectorAll('.blk-grp').forEach(g => { g.hidden = !g.querySelector('.blk-item:not([hidden])') })
          const vis = items.find(el => !el.hidden)
          if (vis && (!b.querySelector('.blk-item.on') || b.querySelector('.blk-item.on').hidden)) items.forEach(o => o.classList.toggle('on', o === vis))
        })
        filter.focus()
      }
    }
  })
}

// confirmDialog({ title, message, confirmLabel, danger }) -> Promise<boolean>
const confirmDialog = ({ title, message, confirmLabel = 'OK', danger = false }) =>
  modal({
    title,
    bodyHtml: `<p>${esc(message)}</p>`,
    buttons: [
      { label: 'Cancel', value: false },
      { label: confirmLabel, value: true, kind: danger ? 'danger' : 'primary' }
    ],
    primaryValue: () => true
  }).then(v => v === true)

module.exports = { saveDialog, pickDialog, renameDialog, confirmDialog, fmtDuration }
