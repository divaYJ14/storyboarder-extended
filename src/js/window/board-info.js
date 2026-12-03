// Pure helper functions for the board panel and the caption below the board (no DOM, no dependency on the Shot Generator bundle)
const CameraMove = require('../shared/camera-move')
const FigureMove = require('../shared/figure-move')

// Focal length in mm from the vertical fov – the one computation of the Shot Generator (shared/focal-length.js)
const { focalLengthMm } = require('../shared/focal-length')

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// Camera info of a board from the Shot Generator: { camera, mm, text, framing, on, size, angle, height } – all fields optional.
// Source 1: board.sg.data.shotMeta (written by the Shot Generator on save). Source 2: active camera in board.sg.data.
// null if the board has no SG data.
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

// "OTS on Jonah" (shot type + subject), otherwise the shot size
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
  // only the name is softened, script extensions like (O.S.) or (CONT'D) stay as written
  const paren = name.indexOf('(')
  const base = paren > 0 ? name.slice(0, paren).trim() : name
  const ext = paren > 0 ? ' ' + name.slice(paren).trim() : ''
  const nice = (base === base.toUpperCase() ? base.charAt(0) + base.slice(1).toLowerCase() : base) + ext
  return `${nice}: “${m[2]}”`
}

// Caption below the board as HTML: "<b>STATIC</b> – OTS on Jonah. Marcus: “…”".
// Custom text (cameraMove.text) wins over the automatic line; empty if there is nothing to say.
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
  const moves = movementHtml(board)
  let html = ''
  if (body) html = `${headHtml} – ${esc(body)}` + (dia ? (/[.!?]$/.test(body) ? ' ' : '. ') + esc(dia) : '')
  else if (dia) html = `${headHtml} – ${esc(dia)}`
  // one span: #stage-caption is a flex row, which would drop the spaces between <b> and the text,
  // and a bare text node cannot shrink there (long dialogue would run out on both sides, no ellipsis)
  if (!moves) return html ? '<span>' + html + '</span>' : ''
  return '<span>' +(html ? html + (/[.!?]$/.test(html) ? ' ' : '. ') + moves : moves) + '</span>'
}

// movement line of keyframed characters/objects: "<b>BEDRAENGTER</b> backs away from camera, <b>ANGREIFER</b> follows."
const movementHtml = board => {
  let parts = []
  try { parts = FigureMove.movementParts(board) } catch (e) { parts = [] }
  return parts.length ? parts.map(p => `<b>${esc(p.name)}</b> ${esc(p.text)}`).join(', ') + '.' : ''
}

// Duration: ms <-> seconds text with one decimal place
const msToSeconds = ms => (ms / 1000).toFixed(1)
const secondsToMs = text => {
  const n = parseFloat(String(text).replace(',', '.'))
  return isNaN(n) ? undefined : Math.round(n * 1000)
}

// Number of notes = non-empty lines
const notesCount = notes => String(notes || '').split('\n').filter(l => l.trim()).length

module.exports = { focalLengthMm, shotInfo, cameraLabel, framingLabel, dialogueLabel, captionHtml, msToSeconds, secondsToMs, notesCount }
