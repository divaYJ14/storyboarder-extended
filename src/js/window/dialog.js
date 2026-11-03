// Rueckfrage im Designsystem-Look (nur fuer Unumkehrbares). Der Knopf nennt die Aktion, nicht "OK".
//   choice({ title, message, buttons: [{ label, value, kind: 'danger' | 'primary' | '' }], focus: value })
//     -> Promise<value des Knopfs> oder null bei Esc / Klick daneben
//   confirm({ title, message, confirmLabel, cancelLabel, danger }) -> Promise<boolean>
let openDialog

const choice = ({ title, message, buttons, focus }) => new Promise(resolve => {
  if (openDialog) openDialog.close(null)

  const overlay = document.createElement('div')
  overlay.className = 'dlg-overlay'

  const box = document.createElement('div')
  box.className = 'dlg'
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

  const previousFocus = document.activeElement
  let done = false
  const close = value => {
    if (done) return
    done = true
    document.removeEventListener('keydown', onKey, true)
    overlay.remove()
    openDialog = null
    if (previousFocus && previousFocus.focus) previousFocus.focus()
    resolve(value)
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
      close(null)
    } else if (event.key === 'Tab') {
      // Fokus bleibt im Dialog
      event.preventDefault()
      const i = els.indexOf(document.activeElement)
      els[(i + (event.shiftKey ? els.length - 1 : 1)) % els.length].focus()
    } else {
      // Tasten gehoeren dem Dialog, nicht dem Board dahinter
      event.stopPropagation()
    }
  }
  document.addEventListener('keydown', onKey, true)
  overlay.addEventListener('pointerdown', event => { if (event.target === overlay) close(null) })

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
