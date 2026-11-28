// Confirmation in the design system look (only for irreversible actions). The button names the action, not "OK".
//   choice({ title, message, buttons: [{ label, value, kind: 'danger' | 'primary' | '' }], focus: value })
//     -> Promise<value of the button> or null on Esc / click outside
//   confirm({ title, message, confirmLabel, cancelLabel, danger }) -> Promise<boolean>
//   optional checkboxLabel: adds a checkbox left of the buttons; the promise then resolves { value, checked }
//   optional escValue: value for Esc / click outside (default null)
//   Enter picks the focused button, or the `focus` button when the checkbox has the focus
let openDialog

const choice = ({ title, message, buttons, focus, checkboxLabel, escValue = null, variant, details, detailsLabel = 'Details' }) => new Promise(resolve => {
  if (openDialog) openDialog.close(null)

  const overlay = document.createElement('div')
  overlay.className = 'dlg-overlay'

  const box = document.createElement('div')
  box.className = 'dlg' + (checkboxLabel || details ? ' dlg--wide' : '') + (variant ? ' dlg--' + variant : '')
  box.setAttribute('role', 'alertdialog')
  box.setAttribute('aria-modal', 'true')

  const head = document.createElement('div')
  head.className = 'dlg__head'
  head.textContent = title
  box.appendChild(head)

  const body = document.createElement('div')
  body.className = 'dlg__body'
  String(message || '').split(/\n+/).forEach((line, i) => {
    if (i) body.appendChild(document.createElement('br'))
    body.appendChild(document.createTextNode(line))
  })
  box.appendChild(body)

  // error variant: technical text folded away (monospace, selectable)
  let detailsEl = null
  if (details) {
    detailsEl = document.createElement('details')
    detailsEl.className = 'dlg__details'
    const summary = document.createElement('summary')
    summary.textContent = detailsLabel
    const pre = document.createElement('pre')
    pre.textContent = String(details)
    detailsEl.appendChild(summary)
    detailsEl.appendChild(pre)
    body.appendChild(detailsEl)
  }

  const foot = document.createElement('div')
  foot.className = 'dlg__foot'
  box.appendChild(foot)

  let checkbox = null
  if (checkboxLabel) {
    const label = document.createElement('label')
    label.className = 'dlg__check'
    checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    label.appendChild(checkbox)
    label.appendChild(document.createTextNode(checkboxLabel))
    foot.appendChild(label)
  }

  const previousFocus = document.activeElement
  let done = false
  const close = value => {
    if (done) return
    done = true
    document.removeEventListener('keydown', onKey, true)
    overlay.remove()
    openDialog = null
    if (previousFocus && previousFocus.focus) previousFocus.focus()
    resolve(checkbox ? { value, checked: checkbox.checked } : value)
  }

  const els = buttons.map(b => {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'dlg__btn' + (b.kind ? ' dlg__btn--' + b.kind : '')
    el.textContent = b.label
    el.dataset.value = String(b.value)
    el.addEventListener('click', () => close(b.value))
    foot.appendChild(el)
    return el
  })

  const onKey = event => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(escValue)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      const i = els.indexOf(document.activeElement)
      close(i >= 0 ? buttons[i].value : (buttons.find(b => b.value === focus) || buttons[0]).value)
    } else if (event.key === 'Tab') {
      // focus stays in the dialog
      event.preventDefault()
      const order = [detailsEl && detailsEl.querySelector('summary'), checkbox, ...els].filter(Boolean)
      const i = order.indexOf(document.activeElement)
      order[(i + (event.shiftKey ? order.length - 1 : 1)) % order.length].focus()
    } else {
      // keys belong to the dialog, not to the board behind it
      event.stopPropagation()
    }
  }
  document.addEventListener('keydown', onKey, true)
  overlay.addEventListener('pointerdown', event => { if (event.target === overlay) close(escValue) })

  overlay.appendChild(box)
  document.body.appendChild(overlay)
  openDialog = { close }
  const target = els.find((el, i) => buttons[i].value === focus) || els[0]
  target.focus()
})

const confirm = ({ title, message, confirmLabel, cancelLabel = 'Cancel', danger = true }) =>
  choice({
    title,
    message,
    buttons: [
      { label: cancelLabel, value: false },
      { label: confirmLabel, value: true, kind: danger ? 'danger' : 'primary' }
    ],
    focus: false
  }).then(v => v === true)

// Drop-in for Electron's dialog.showMessageBox(options) in the app look.
//   -> Promise<{ response, checkboxChecked }> like Electron
//   options: type ('question' | 'warning' | 'error' | 'info' | 'none'), title, message, detail,
//            buttons, defaultId, cancelId, checkboxLabel, checkboxChecked,
//            details (extra: technical text in a fold, e.g. a stack trace)
// Heading = title if it says something (not the app name), else message; body = the rest.
const APP_TITLES = /^(storyboarder( extended)?|electron|)$/i
const DANGER_LABELS = /^(discard|delete|remove|close without saving|discard changes|close anyway|overwrite|replace|don't save|do not save)\b/i
const showMessageBox = (options = {}) => {
  const buttons = (options.buttons && options.buttons.length) ? options.buttons : ['OK']
  const title = String(options.title || '').trim()
  const message = String(options.message || '').trim()
  const detail = String(options.detail || '').trim()
  let head, text
  if (title && !APP_TITLES.test(title)) {
    head = title
    text = [message, detail].filter(Boolean).join('\n')
  } else {
    head = message || (options.type === 'error' ? 'Error' : 'Storyboarder Extended')
    text = detail
  }
  const defaultId = typeof options.defaultId === 'number' ? options.defaultId : 0
  let cancelId = options.cancelId
  if (typeof cancelId !== 'number') {
    const i = buttons.findIndex(b => /^(cancel|no|close)$/i.test(b))
    cancelId = i >= 0 ? i : (buttons.length === 1 ? 0 : buttons.length - 1)
  }
  // Electron lists buttons left to right as given; the app look puts cancel on the left
  // and the main (default) button on the right, the rest in between
  let order = buttons.map((label, i) => i)
  if (buttons.length > 1) {
    const rest = order.filter(i => i !== cancelId && i !== defaultId)
    order = [cancelId, ...rest]
    if (defaultId !== cancelId) order.push(defaultId)
    order = order.filter(i => buttons[i] !== undefined)
  }
  const list = order.map(i => {
    let kind = ''
    if (DANGER_LABELS.test(buttons[i])) kind = 'danger'
    else if (i === defaultId && (i !== cancelId || buttons.length === 1)) kind = 'primary'
    return { label: buttons[i], value: i, kind }
  })
  return choice({
    title: head,
    message: text,
    buttons: list,
    focus: defaultId,
    escValue: cancelId,
    checkboxLabel: options.checkboxLabel,
    variant: options.type === 'error' ? 'error' : (options.type === 'warning' ? 'warning' : undefined),
    details: options.details
  }).then(result => {
    if (options.checkboxLabel) return { response: result.value, checkboxChecked: !!result.checked }
    return { response: result, checkboxChecked: false }
  })
}

// Short forms for notices and errors (replace alert / showErrorBox)
const alert = (message, { title, type = 'info', details } = {}) =>
  showMessageBox({ type, title, message, details, buttons: ['OK'] }).then(() => undefined)
const error = (message, detailsOrError) => {
  const details = detailsOrError instanceof Error
    ? (detailsOrError.stack || detailsOrError.message)
    : detailsOrError
  return alert(message, { type: 'error', details })
}

// Requests from the main process (main/app-dialog.js): it waits for the "shown" ack,
// otherwise it falls back to the native box
let listening = false
const listenForMainDialogs = () => {
  if (listening) return
  listening = true
  const { ipcRenderer } = require('electron')
  let currentId = null
  // main gave up waiting and showed the native box: take ours away
  ipcRenderer.on('app-dialog:cancel', (event, { id }) => {
    if (id === currentId && openDialog) openDialog.close(null)
  })
  ipcRenderer.on('app-dialog:show', (event, { id, options }) => {
    let result
    try {
      result = showMessageBox(options)
      currentId = id
      ipcRenderer.send('app-dialog:shown', { id })
    } catch (err) {
      ipcRenderer.send('app-dialog:failed', { id, message: err.message })
      return
    }
    result.then(
      r => ipcRenderer.send('app-dialog:result', { id, response: r.response, checkboxChecked: r.checkboxChecked }),
      err => ipcRenderer.send('app-dialog:failed', { id, message: err.message })
    )
  })
  const ready = () => ipcRenderer.send('app-dialog:ready')
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready)
  else ready()
}

module.exports = { choice, confirm, showMessageBox, alert, error, listenForMainDialogs, isOpen: () => !!openDialog }
