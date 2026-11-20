// Confirmation in the design system look (only for irreversible actions). The button names the action, not "OK".
//   choice({ title, message, buttons: [{ label, value, kind: 'danger' | 'primary' | '' }], focus: value })
//     -> Promise<value of the button> or null on Esc / click outside
//   confirm({ title, message, confirmLabel, cancelLabel, danger }) -> Promise<boolean>
//   optional checkboxLabel: adds a checkbox left of the buttons; the promise then resolves { value, checked }
//   optional escValue: value for Esc / click outside (default null)
//   Enter picks the focused button, or the `focus` button when the checkbox has the focus
let openDialog

const choice = ({ title, message, buttons, focus, checkboxLabel, escValue = null }) => new Promise(resolve => {
  if (openDialog) openDialog.close(null)

  const overlay = document.createElement('div')
  overlay.className = 'dlg-overlay'

  const box = document.createElement('div')
  box.className = 'dlg' + (checkboxLabel ? ' dlg--wide' : '')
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
      const order = checkbox ? [checkbox, ...els] : els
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

module.exports = { choice, confirm, isOpen: () => !!openDialog }
