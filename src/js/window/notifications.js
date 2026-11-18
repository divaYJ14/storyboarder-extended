// Notifications at the bottom right (design system: short, visible for 3 s, optional button, multiple ones stack).
// API as before: notify({ message, timing, onClick, author }) - new: action: { label, onClick } (e.g. "Undo").
// "timing" of old calls is only roughly respected (>= 20 s = important -> readable for longer), otherwise 3 s applies.
const SHORT_MS = 3000
const LONG_MS = 8000
const FADE_MS = 200

let notifications = []
let container
let enabled = true

const isProblem = message => /^\[WARNING\]|error|could not|can[’']t|cannot|whoops|failed|missing/i.test(message)

const removeNotification = (item, immediate) => {
  if (!item || item.removed) return
  item.removed = true
  clearTimeout(item.timer)
  notifications = notifications.filter(n => n !== item)
  const el = item.el
  if (immediate) {
    if (el.parentNode) el.parentNode.removeChild(el)
    return
  }
  el.classList.add('notification--out')
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el) }, FADE_MS)
}

const startTimer = item => {
  clearTimeout(item.timer)
  item.timer = setTimeout(() => removeNotification(item), item.duration)
}

const addNotification = data => {
  const message = String(data.message == null ? '' : data.message).replace(/\*\*/g, '').trim()
  const problem = data.level === 'error' || (data.level !== 'ok' && isProblem(message))

  let duration = data.duration
  if (duration == null) duration = (problem || Number(data.timing) >= 20) ? LONG_MS : SHORT_MS

  const el = document.createElement('div')
  el.className = 'notification' + (problem ? ' notification--problem' : '')
  el.setAttribute('role', 'status')

  const text = document.createElement('div')
  text.className = 'notification__text'
  message.split(/\n+/).forEach((line, i) => {
    if (i) text.appendChild(document.createElement('br'))
    text.appendChild(document.createTextNode(line))
  })
  el.appendChild(text)

  const item = { el, duration, removed: false }

  if (data.action && data.action.label) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'notification__action'
    btn.textContent = data.action.label
    btn.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      removeNotification(item)
      if (data.action.onClick) data.action.onClick(event)
    })
    el.appendChild(btn)
  }

  if (data.onClick) el.addEventListener('click', event => {
    event.preventDefault()
    data.onClick(event)
  })

  // a click closes it; under the mouse the notification stays
  el.addEventListener('pointerdown', event => {
    if (event.target.closest('.notification__action')) return
    removeNotification(item)
  })
  el.addEventListener('pointerenter', () => clearTimeout(item.timer))
  el.addEventListener('pointerleave', () => startTimer(item))

  container.appendChild(el)
  notifications.push(item)
  startTimer(item)
  return item
}

const init = (el, enableNotifications) => {
  container = el
  enabled = enableNotifications
}

const setEnabled = value => { enabled = !!value }

const notify = data => {
  if (!enabled || !container) return
  return addNotification(typeof data === 'string' ? { message: data } : data)
}

module.exports = {
  init,
  notify,
  setEnabled,
  // for automated checks
  _count: () => notifications.length
}
