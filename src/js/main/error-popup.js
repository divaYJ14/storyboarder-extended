// Storyboarder Extended: small dialog for unhandled errors and crashes
// (main process, window renderers, Shot Generator, render-process-gone).
// Buttons: open log folder, report bug (only with a real repo address), close.
// Throttled: never two dialogs at once, then a pause, so a flood of errors
// doesn't pile up. Everything is logged regardless.
const { app, dialog, shell, BrowserWindow } = require('electron')
const log = require('../shared/storyboarder-electron-log')
const { REPORT_BUG_URL, isReportBugAvailable } = require('../shared/report-bug')

const COOLDOWN_MS = 15 * 1000

let isOpen = false
let lastClosedAt = 0

// Noise that isn't a real error
const isNoise = text => /ResizeObserver loop/.test(String(text || ''))

const showLogFolder = () => {
  try {
    shell.showItemInFolder(log.transports.file.getFile().path)
  } catch (err) {
    log.error(err)
  }
}

const openReportBug = () => {
  if (isReportBugAvailable()) shell.openExternal(REPORT_BUG_URL)
}

// where: short description of where it happened ("Shot Generator", "main process" …)
// summary: one line, e.g. "TypeError: x is undefined"
const showErrorPopup = ({ where, summary } = {}) => {
  if (isNoise(summary)) return false
  if (!app.isReady()) return false
  if (isOpen) return false
  if (Date.now() - lastClosedAt < COOLDOWN_MS) return false

  const buttons = ['Open log folder']
  if (isReportBugAvailable()) buttons.push('Report bug')
  buttons.push('Close')
  const closeId = buttons.length - 1

  let detail = ''
  if (where) detail += `Where: ${where}\n`
  if (summary) detail += `${String(summary).split('\n')[0].slice(0, 200)}\n`

  const options = {
    type: 'error',
    title: 'Storyboarder Extended',
    message: 'Something went wrong. The log file helps to find the problem.',
    detail: detail.trim(),
    buttons,
    defaultId: closeId,
    cancelId: closeId,
    noLink: true
  }

  isOpen = true
  let parent = BrowserWindow.getFocusedWindow()
  if (parent && parent.isDestroyed()) parent = null
  const shown = parent
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options)
  shown
    .then(({ response }) => {
      const label = buttons[response]
      if (label === 'Open log folder') showLogFolder()
      if (label === 'Report bug') openReportBug()
    })
    .catch(err => log.error(err))
    .finally(() => {
      isOpen = false
      lastClosedAt = Date.now()
    })
  return true
}

module.exports = {
  showErrorPopup,
  showLogFolder,
  openReportBug,
  isNoise
}
