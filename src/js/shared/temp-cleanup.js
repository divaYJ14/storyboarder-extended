// Removes the temp folders the PDF export/print leaves behind (%TEMP%\storyboarder-print-XXXXXX, storyboarder-XXXXXX).
// Main process only. Safe by design:
// - only folders of exactly this name pattern, directly in os.tmpdir()
// - only if they are empty or contain nothing but the PDFs this app writes there
// - at start: only folders older than this session and older than one hour (another running Storyboarder
//   instance, e.g. the original app, may still be using a fresh one)
// - at quit: additionally the folders of this session, except prints that are still open in SumatraPDF
// Every folder on its own; locked or vanished folders are skipped.
const fs = require('fs')
const os = require('os')
const path = require('path')

const NAME = /^storyboarder-(print-)?[A-Za-z0-9]{6}$/
const OWN_FILES = new Set(['print.pdf', 'preview.pdf', 'export.pdf'])
const MIN_AGE_MS = 60 * 60 * 1000

const sessionStart = Date.now()
const busy = new Set() // folders of prints still running (registered by the export page)

const candidates = (dir = os.tmpdir()) => {
  let names
  try { names = fs.readdirSync(dir) } catch (err) { return [] }
  let result = []
  for (let name of names) {
    if (!NAME.test(name)) continue
    let full = path.join(dir, name)
    try {
      let stat = fs.lstatSync(full)
      if (!stat.isDirectory()) continue
      let files = fs.readdirSync(full)
      if (!files.every(f => OWN_FILES.has(f))) continue
      // newest change of folder or content
      let mtime = files.reduce((t, f) => Math.max(t, fs.statSync(path.join(full, f)).mtimeMs), stat.mtimeMs)
      result.push({ full, mtime })
    } catch (err) {
      // vanished or not readable: skip
    }
  }
  return result
}

const remove = full => {
  try {
    fs.rmSync(full, { recursive: true, force: true })
    return true
  } catch (err) {
    return false // e.g. PDF still open in another program
  }
}

// at app start: leftovers of earlier sessions
const cleanupStale = (dir, now = Date.now()) =>
  candidates(dir)
    .filter(c => c.mtime < sessionStart && now - c.mtime > MIN_AGE_MS)
    .filter(c => remove(c.full))
    .map(c => c.full)

// at quit: leftovers of this session (and stale ones)
const cleanupOnQuit = (dir, now = Date.now()) =>
  candidates(dir)
    .filter(c => !busy.has(path.resolve(c.full)))
    .filter(c => c.mtime >= sessionStart || now - c.mtime > MIN_AGE_MS)
    .filter(c => remove(c.full))
    .map(c => c.full)

const setBusy = (full, isBusy) => {
  let key = path.resolve(full)
  if (isBusy) busy.add(key)
  else busy.delete(key)
}

module.exports = { NAME, sessionStart, cleanupStale, cleanupOnQuit, setBusy }
