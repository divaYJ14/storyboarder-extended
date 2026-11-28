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

module.exports = {
  FORMAT, VERSION, KINDS, kindOf,
  libraryPath, blockPath, imagesPath,
  boardFiles, boardDuration,
  save, read, list, posterframes, rename, remove
}
