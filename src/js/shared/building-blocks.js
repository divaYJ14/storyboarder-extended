// Building blocks (28.11.): single moments (a few boards) kept in an app library for later use.
//
// Library: <userData>/blocks/<id>/block.json + images/ (board files with their original names)
// block.json:
//   { format: 'storyboarder-extended-block', version: 1, id, name, kind, created,
//     source: { title, file }, aspectRatio, fps, defaultBoardTiming, duration,
//     boards: [ full board objects as in a .storyboarder file ] }
// A block folder is self-contained, so it can be copied / shared as is.
const fs = require('fs-extra')
const path = require('path')

const FORMAT = 'storyboarder-extended-block'
const VERSION = 1

const KINDS = [
  { id: 'camera', label: 'Camera Moves', single: 'Camera Move', icon: 'icon-camera' },
  { id: 'action', label: 'Action', single: 'Action', icon: 'icon-action' },
  { id: 'dialogue', label: 'Dialogue', single: 'Dialogue', icon: 'icon-dialogue' },
  { id: 'other', label: 'Other', single: 'Other', icon: 'icon-boardfile' }
]
const kindOf = id => KINDS.find(k => k.id === id) || KINDS[KINDS.length - 1]

const libraryPath = userDataPath => path.join(userDataPath, 'blocks')
const blockPath = (userDataPath, id) => path.join(libraryPath(userDataPath), id)

const newId = () =>
  Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)

const boardDuration = (block, board) =>
  board.duration != null ? Number(board.duration) : Number(block.defaultBoardTiming || 2000)

// Files a board uses inside images/ (layers, layer thumbnails, thumbnail, posterframe,
// link, audio, camera plot, camera move sheet parts)
const boardFiles = board => {
  const base = board.url.replace(/\.png$/, '')
  const out = [board.url, base + '-thumbnail.png', base + '-posterframe.jpg', base + '-camera-plot.png']
  for (const layer of Object.values(board.layers || {})) {
    if (layer.url) out.push(layer.url)
    if (layer.thumbnail) out.push(layer.thumbnail)
  }
  if (board.link) out.push(board.link)
  if (board.audio && board.audio.filename) out.push(board.audio.filename)
  const sheet = board.cameraMoveSheet
  if (sheet && sheet.url) {
    const parts = Math.max(1, sheet.parts || 1)
    for (let k = 0; k < parts; k++) out.push(k > 0 ? sheet.url.replace(/\.jpg$/i, '-' + k + '.jpg') : sheet.url)
  }
  return [...new Set(out)]
}

// boards: board objects of the open project (will be cloned), imagesPath: <project>/images
const save = ({ userDataPath, name, kind, boards, imagesPath, scene, source }) => {
  const id = newId()
  const dir = blockPath(userDataPath, id)
  const imgDir = path.join(dir, 'images')
  fs.ensureDirSync(imgDir)

  const clones = JSON.parse(JSON.stringify(boards))
  // the last board must not pan into a board that is not part of the block
  const last = clones[clones.length - 1]
  if (last && last.cameraMove && last.cameraMove.type === 'pan-next') delete last.cameraMove

  for (const board of clones) {
    for (const f of boardFiles(board)) {
      const from = path.join(imagesPath, f)
      if (fs.existsSync(from)) fs.copySync(from, path.join(imgDir, f))
    }
  }

  const block = {
    format: FORMAT,
    version: VERSION,
    id,
    name: String(name || 'Untitled Block').trim() || 'Untitled Block',
    kind: kindOf(kind).id,
    created: Date.now(),
    source: source || {},
    aspectRatio: scene.aspectRatio,
    fps: scene.fps,
    defaultBoardTiming: scene.defaultBoardTiming,
    boards: clones
  }
  block.duration = clones.reduce((sum, b) => sum + boardDuration(block, b), 0)
  fs.writeFileSync(path.join(dir, 'block.json'), JSON.stringify(block, null, 2))
  return block
}

const read = (userDataPath, id) => {
  const file = path.join(blockPath(userDataPath, id), 'block.json')
  const block = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (block.format !== FORMAT) throw new Error('Not a building block: ' + file)
  return block
}

// newest first; broken folders are skipped
const list = userDataPath => {
  const dir = libraryPath(userDataPath)
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const id of fs.readdirSync(dir)) {
    try { out.push(read(userDataPath, id)) } catch (err) {}
  }
  return out.sort((a, b) => (b.created || 0) - (a.created || 0))
}

const imagesPath = (userDataPath, id) => path.join(blockPath(userDataPath, id), 'images')

// one picture per board (absolute paths, existing files only): posterframe, else the thumbnail
// (boards saved without a posterframe used to show nothing / an empty tile)
const posterframes = (userDataPath, block) =>
  block.boards
    .map(b => ['-posterframe.jpg', '-thumbnail.png']
      .map(suffix => path.join(imagesPath(userDataPath, block.id), b.url.replace(/\.png$/, suffix)))
      .find(f => fs.existsSync(f)))
    .filter(Boolean)

const rename = (userDataPath, id, name) => {
  const block = read(userDataPath, id)
  block.name = String(name).trim() || block.name
  fs.writeFileSync(path.join(blockPath(userDataPath, id), 'block.json'), JSON.stringify(block, null, 2))
  return block
}

const remove = (userDataPath, id) => fs.removeSync(blockPath(userDataPath, id))

/* ---------- editing in the main window (05.12.2026): order, name/kind, content, undo ---------- */
// Order of the library list: <library>/order.json = [ids]. Blocks that are not in it (new ones)
// come first, newest first, as before. order.json is a file, so list() skips it as a block.
const orderFile = userDataPath => path.join(libraryPath(userDataPath), 'order.json')
const readOrder = userDataPath => {
  try { const o = JSON.parse(fs.readFileSync(orderFile(userDataPath), 'utf8')); return Array.isArray(o) ? o : [] } catch (e) { return [] }
}
const setOrder = (userDataPath, ids) => {
  fs.ensureDirSync(libraryPath(userDataPath))
  fs.writeFileSync(orderFile(userDataPath), JSON.stringify(ids))
}
const applyOrder = (userDataPath, blocks) => {
  const order = readOrder(userDataPath)
  const pos = new Map(order.map((id, i) => [id, i]))
  const fresh = blocks.filter(b => !pos.has(b.id))
  const known = blocks.filter(b => pos.has(b.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id))
  return [...fresh, ...known]
}
// list in the order the user set (main window, welcome window and insert dialog)
const listOrdered = userDataPath => applyOrder(userDataPath, list(userDataPath))

const writeBlock = (userDataPath, block) =>
  fs.writeFileSync(path.join(blockPath(userDataPath, block.id), 'block.json'), JSON.stringify(block, null, 2))

// name and/or kind
const update = (userDataPath, id, { name, kind } = {}) => {
  const block = read(userDataPath, id)
  if (name != null) block.name = String(name).trim() || block.name
  if (kind != null) block.kind = kindOf(kind).id
  writeBlock(userDataPath, block)
  return block
}

// Content versions: the folder of a block is replaced as a whole; the previous content is kept in
// <userData>/blocks-history/<id>/<rev>/ so undo/redo can bring it back. block.rev names the content.
const historyPath = (userDataPath, id, rev) => path.join(userDataPath, 'blocks-history', id, rev)
const revOf = block => block.rev || 'r0'
const archive = (userDataPath, block) => {
  const to = historyPath(userDataPath, block.id, revOf(block))
  if (!fs.existsSync(to)) fs.copySync(blockPath(userDataPath, block.id), to)
}

// the block gets the given boards (drawings, SG scene, timing, text); id, name, kind, created stay
const replaceBoards = ({ userDataPath, id, boards, imagesPath: srcImages, scene }) => {
  const old = read(userDataPath, id)
  archive(userDataPath, old)
  const tmpId = id + '.new'
  fs.removeSync(blockPath(userDataPath, tmpId))
  const fresh = save({ userDataPath, name: old.name, kind: old.kind, boards, imagesPath: srcImages, scene, source: old.source })
  // save() made a new folder with a new id: move its content into the block's folder
  fs.moveSync(blockPath(userDataPath, fresh.id), blockPath(userDataPath, tmpId))
  fs.removeSync(blockPath(userDataPath, id))
  fs.moveSync(blockPath(userDataPath, tmpId), blockPath(userDataPath, id))
  const block = { ...fresh, id, name: old.name, kind: old.kind, created: old.created, source: old.source, rev: 'r' + Date.now().toString(36), edited: Date.now() }
  writeBlock(userDataPath, block)
  return block
}

// state of the library for the undo stack: order plus name, kind and content version per block
const snapshot = userDataPath => {
  const blocks = listOrdered(userDataPath)
  return {
    order: blocks.map(b => b.id),
    entries: Object.fromEntries(blocks.map(b => [b.id, { name: b.name, kind: b.kind, rev: revOf(b) }]))
  }
}

// bring the library back to a snapshot (blocks deleted meanwhile in the welcome window stay deleted)
const restore = (userDataPath, snap) => {
  for (const [id, e] of Object.entries(snap.entries || {})) {
    let block
    try { block = read(userDataPath, id) } catch (err) { continue }
    if (revOf(block) !== e.rev) {
      const from = historyPath(userDataPath, id, e.rev)
      if (fs.existsSync(from)) {
        archive(userDataPath, block)
        fs.removeSync(blockPath(userDataPath, id))
        fs.copySync(from, blockPath(userDataPath, id))
        block = read(userDataPath, id)
      }
    }
    block.name = e.name
    block.kind = e.kind
    writeBlock(userDataPath, block)
  }
  if (snap.order) setOrder(userDataPath, snap.order)
}

module.exports = {
  FORMAT, VERSION, KINDS, kindOf,
  libraryPath, blockPath, imagesPath,
  boardFiles, boardDuration,
  save, read, list, posterframes, rename, remove,
  listOrdered, readOrder, setOrder, update, replaceBoards, snapshot, restore
}
