// Projects without a name ("Untitled") live in an app-owned folder until the user names them:
//   <userData>/untitled/<YYYY-MM-DD_HH-MM-SS>/Untitled.storyboarder
// Used by the main process (create, move, discard) and the main window (name display, close prompt).
const path = require('path')
const fs = require('fs')

const ROOT_NAME = 'untitled'
const FILE_NAME = 'Untitled.storyboarder'

const untitledRoot = userData => path.join(userData, ROOT_NAME)

const pad = n => String(n).padStart(2, '0')
const stampOf = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`

// path of a new, not yet existing untitled project file
const newUntitledPath = (userData, d = new Date()) => {
  const base = path.join(untitledRoot(userData), stampOf(d))
  let dir = base
  for (let i = 2; fs.existsSync(dir); i++) dir = `${base}-${i}`
  return path.join(dir, FILE_NAME)
}

// is the file inside <userData>/untitled/ ?
const isUntitled = (file, userData) => {
  if (!file || !userData) return false
  const rel = path.relative(untitledRoot(userData), path.resolve(file))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

// label for lists: "Untitled (2026-11-28 14:05)"
const untitledLabel = file => {
  const m = path.basename(path.dirname(file)).match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})/)
  return m ? `Untitled (${m[1]} ${m[2]}:${m[3]})` : 'Untitled'
}

// folder name a user may type in a save dialog
const isValidProjectFolder = dst =>
  !!dst && !!path.basename(dst).trim() && !path.extname(dst).length

// dst inside src (or the same folder)?
const isInside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

module.exports = {
  ROOT_NAME,
  FILE_NAME,
  untitledRoot,
  stampOf,
  newUntitledPath,
  isUntitled,
  untitledLabel,
  isValidProjectFolder,
  isInside
}
