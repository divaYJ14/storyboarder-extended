// Unhandled errors in a window (renderer process): write message, place and stack to the log,
// keep them visible in DevTools and report real errors to the main process for the error dialog
// (main/error-popup.js). Replaces electron-log's catchErrors: that one logged only the error
// object, which is null for many browser errors ("[error] null" in log.log), and its
// preventDefault also hid the "Uncaught" console message that main.js listens for.
const { ipcRenderer } = require('electron')
const log = require('./storyboarder-electron-log')

// noise that isn't a real error
const isNoise = text => /ResizeObserver loop/.test(String(text || ''))

// readable text for anything that can be thrown or rejected
const describe = value => {
  if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`
  if (value && typeof value === 'object') {
    try { return JSON.stringify(value) } catch (err) {}
  }
  return String(value)
}

const firstLine = text => String(text || '').split('\n')[0]

// errors with an Error object get the dialog, the rest (events, strings) only the log
const report = (where, error, summary) => {
  try {
    if (!(error instanceof Error)) return
    ipcRenderer.send('storyboarder:report-error', { where, summary: firstLine(summary) })
  } catch (err) {}
}

// Also for errors that React error boundaries catch (they never reach window 'error')
// dialog: false = only log (e.g. a part of the UI that simply hides itself)
const logCaughtError = (where, error, info, { dialog = true } = {}) => {
  try {
    const componentStack = info && info.componentStack ? `\n  React components:${info.componentStack}` : ''
    log.error(`[${where}] ${describe(error)}${componentStack}`)
    if (dialog) report(where, error, error && `${error.name}: ${error.message}`)
  } catch (err) {}
}

const catchRendererErrors = where => {
  if (window.__storyboarderCatchErrors) return
  window.__storyboarderCatchErrors = true

  window.addEventListener('error', event => {
    const error = event.error
    const message = (error && error.message) || event.message || 'Unknown error'
    if (isNoise(message)) return
    // Without an error object ("Script error.", e.g. thrown inside a module loaded with require)
    // the browser hides the details here, but its "Uncaught …" console message has them:
    // main.js logs that one (console-message), so leave it alone.
    if (!error) return
    // handled here: log + dialog; DevTools still shows it through console.error
    event.preventDefault()
    const place = `${event.filename || '(inline script)'}:${event.lineno}:${event.colno}`
    const text = error instanceof Error ? describe(error) : `${message} (${describe(error)})`
    log.error(`[${where}] Uncaught ${text}\n  at ${place}`)
    console.error(error || message)
    report(where, error, error instanceof Error ? `${error.name}: ${error.message}` : message)
  })

  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason
    if (isNoise(reason && reason.message)) return
    event.preventDefault()
    log.error(`[${where}] Unhandled promise rejection: ${describe(reason)}`)
    console.error(reason)
    report(where, reason, reason instanceof Error ? `${reason.name}: ${reason.message}` : '')
  })
}

module.exports = { catchRendererErrors, logCaughtError }
