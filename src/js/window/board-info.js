// Reine Hilfsfunktionen fuer die Board-Leiste und die Beschriftung unter dem Board (kein DOM, keine Abhaengigkeit zum Shot-Generator-Bundle)
const CameraMove = require('../shared/camera-move')

// Brennweite in mm aus dem vertikalen fov – dieselbe Rechnung wie im Shot Generator (utils/shotChips.js focalLengthMm):
// THREE.PerspectiveCamera mit Seitenverhaeltnis 2.348927875243665 (Upstream), Filmbreite 35 mm
const FAKE_ASPECT = 2.348927875243665
const focalLengthMm = fov => {
  const filmHeight = 35 / Math.max(FAKE_ASPECT, 1)
  return Math.round(0.5 * filmHeight / Math.tan(Math.PI / 180 * 0.5 * fov))
}

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// Kamera-Info eines Boards aus dem Shot Generator: { camera, mm, text, framing, on, size, angle, height } – alle Felder optional.
// Quelle 1: board.sg.data.shotMeta (schreibt der Shot Generator beim Speichern). Quelle 2: aktive Kamera in board.sg.data.
// null, wenn das Board keine SG-Daten hat.
const shotInfo = board => {
  const data = board && board.sg && board.sg.data
  if (!data) return null
  const info = Object.assign({}, data.shotMeta || {})
  const objs = data.sceneObjects || {}
  const cam = objs[data.activeCamera]
  if (cam && cam.type === 'camera') {
    if (!info.camera) {
      const cams = Object.keys(objs).filter(k => objs[k] && objs[k].type === 'camera')
      info.camera = cam.name || cam.displayName || `Camera ${cams.indexOf(data.activeCamera) + 1}`
    }
    if (info.mm == null && cam.fov > 0) info.mm = focalLengthMm(cam.fov)
  }
  return Object.keys(info).length ? info : null
}

// "Camera 2 · 35 mm"
const cameraLabel = info => info ? [info.camera, info.mm != null ? `${info.mm} mm` : null].filter(Boolean).join(' · ') : ''

// "OTS on Jonah" (Einstellung + Bezug), sonst Einstellungsgroesse
const framingLabel = info => {
  if (!info) return ''
  if (info.framing) return info.on ? `${info.framing} on ${info.on}` : String(info.framing)
  return info.size ? String(info.size) : ''
}

// „MARCUS: You said it would be empty.“ -> Marcus: “You said it would be empty.”
const dialogueLabel = text => {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  const m = /^([^:]{1,30}):\s*(.+)$/.exec(t)
  if (!m) return `“${t}”`
  const name = m[1].trim()
  const nice = name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name
  return `${nice}: “${m[2]}”`
}

// Beschriftung unter dem Board als HTML: „<b>STATIC</b> – OTS on Jonah. Marcus: “…”“.
// Eigener Text (cameraMove.text) gewinnt vor der automatischen Zeile; leer, wenn es nichts zu sagen gibt.
const captionHtml = board => {
  if (!board) return ''
  const mv = board.cameraMove && board.cameraMove.type ? board.cameraMove : null
  const move = mv ? CameraMove.autoText(mv) : ''
  const head = mv ? (move.split(' – ')[0] || mv.type.toUpperCase()) : 'STATIC'
  const custom = mv && mv.text && mv.text.trim() ? mv.text.trim() : ''
  let body = ''
  let headHtml = `<b>${esc(head)}</b>`
  if (custom) {
    const [h, ...rest] = custom.split(' – ')
    if (rest.length) { headHtml = `<b>${esc(h)}</b>`; body = rest.join(' – ') } else body = custom
  } else {
    body = framingLabel(shotInfo(board))
    if (!body && mv) body = move.split(' – ').slice(1).join(' – ')
  }
  const dia = dialogueLabel(board.dialogue)
  if (!body && !dia) return ''
  if (!body) return `${headHtml} – ${esc(dia)}`
  return `${headHtml} – ${esc(body)}` + (dia ? (/[.!?]$/.test(body) ? ' ' : '. ') + esc(dia) : '')
}

// Dauer: ms <-> Sekunden-Text mit einer Nachkommastelle
const msToSeconds = ms => (ms / 1000).toFixed(1)
const secondsToMs = text => {
  const n = parseFloat(String(text).replace(',', '.'))
  return isNaN(n) ? undefined : Math.round(n * 1000)
}

// Anzahl der Notizen = nichtleere Zeilen
const notesCount = notes => String(notes || '').split('\n').filter(l => l.trim()).length

module.exports = { focalLengthMm, shotInfo, cameraLabel, framingLabel, dialogueLabel, captionHtml, msToSeconds, secondsToMs, notesCount }
