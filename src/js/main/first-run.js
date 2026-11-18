// Erster Start von Storyboarder Extended:
// eigener Benutzerordner (aus productName), daher anbieten, die Einstellungen
// eines vorhandenen Storyboarder (Original von Wonder Unit) zu uebernehmen.
// Kopiert wird nur, nichts im Ordner des Originals wird veraendert.

const fs = require('fs-extra')
const path = require('path')
const { app, dialog } = require('electron')
const log = require('../shared/storyboarder-electron-log')

// Dateien/Ordner, die gefahrlos uebernommen werden koennen.
// Nicht: license.key, uuid.txt, auth.json, recovery/, Caches.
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

// Automatisierte Testlaeufe (Remote-Debugging) nicht mit einem Dialog blockieren
const isAutomated = () => process.argv.some(a => a.startsWith('--remote-debugging-port'))

// Gibt true zurueck, wenn Dateien uebernommen wurden.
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
