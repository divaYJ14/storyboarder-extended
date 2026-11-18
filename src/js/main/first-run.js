// First start of Storyboarder Extended:
// own user data folder (from productName), so offer to take over the settings
// of an existing Storyboarder (the original by Wonder Unit).
// Files are only copied; nothing in the original's folder is changed.

const fs = require('fs-extra')
const path = require('path')
const { app, dialog } = require('electron')
const log = require('../shared/storyboarder-electron-log')

// Files/folders that can safely be taken over.
// Not: license.key, uuid.txt, auth.json, recovery/, caches.
const ITEMS = [
  'pref.json',
  'keymap.json',
  'presets',
  'storyboarder-settings.json',
  'shot-generator-settings.json'
]

const originalDir = () => path.join(app.getPath('appData'), 'Storyboarder')
const ownDir = () => app.getPath('userData')

const isFirstRun = () => !fs.existsSync(path.join(ownDir(), 'pref.json'))

// Don't block automated test runs (remote debugging) with a dialog
const isAutomated = () => process.argv.some(a => a.startsWith('--remote-debugging-port'))

// Returns true if files were taken over.
const offerImport = () => {
  const from = originalDir()
  const to = ownDir()

  if (path.resolve(from) === path.resolve(to)) return false
  if (!fs.existsSync(path.join(from, 'pref.json'))) return false
  if (isAutomated()) {
    log.info('first-run: automated run, skipping settings import dialog')
    return false
  }

  const choice = dialog.showMessageBoxSync({
    type: 'question',
    buttons: ['Import settings', 'Start fresh'],
    defaultId: 0,
    cancelId: 1,
    title: 'Welcome to Storyboarder Extended',
    message: 'Import settings from Storyboarder?',
    detail:
      'An existing installation of Storyboarder (by Wonder Unit) was found.\n\n' +
      'Storyboarder Extended keeps its own settings, so the original stays untouched. ' +
      'Do you want to copy your preferences, key commands and presets from Storyboarder?\n\n' +
      `From: ${from}`
  })

  if (choice !== 0) {
    log.info('first-run: settings import declined')
    return false
  }

  let copied = []
  for (const item of ITEMS) {
    const src = path.join(from, item)
    if (!fs.existsSync(src)) continue
    try {
      fs.copySync(src, path.join(to, item), { overwrite: true })
      copied.push(item)
    } catch (err) {
      log.error('first-run: could not copy', src, err)
    }
  }
  log.info('first-run: imported from', from, copied.join(', '))
  return copied.includes('pref.json')
}

module.exports = { isFirstRun, offerImport, originalDir }
