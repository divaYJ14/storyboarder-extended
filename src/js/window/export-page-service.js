// PDF service for the export page.
// Bundled with webpack (configs/export-page) because exporters/pdf needs @thi.ng (ESM): npm run build:export-page
// Uses the same building blocks as the print window (exporters/pdf, print-project/data), but in the main window.
const fs = require('fs-extra')
const os = require('os')
const path = require('path')
const moment = require('moment')
const remote = require('@electron/remote')
const log = require('../shared/storyboarder-electron-log')
const { shell, nativeImage } = require('electron')
const { pipeline } = require('stream/promises')

const pdfjsLib = require('pdfjs-dist')
pdfjsLib.GlobalWorkerOptions.workerSrc = '../node_modules/pdfjs-dist/build/pdf.worker.js'

const X = require('../exporters/pdf/export-pdf')
const MoveInfo = require('../exporters/pdf/move-info')

// Camera move frames: cut one frame out of the sheet (pdfkit would otherwise embed the whole sheet per frame).
// Cached per file + change time + rectangle.
const frameCache = new Map()
const frameImage = (file, [x, y, width, height]) => {
  const key = `${file}|${fs.statSync(file).mtimeMs}|${x},${y},${width},${height}`
  if (!frameCache.has(key)) {
    if (frameCache.size > 300) frameCache.clear()
    const img = nativeImage.createFromPath(file)
    if (img.isEmpty()) return null
    frameCache.set(key, img.crop({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }).toJPEG(90))
  }
  return frameCache.get(key)
}
const { getProjectData } = require('../windows/print-project/data')

// Export page UI state -> options of exporters/pdf/export-pdf.js
const buildConfig = o => X.normalize({
  paper: o.paper, orientation: o.orientation, gridDim: o.gridDim,
  scenes: o.scenes, shotNumber: o.shotNumber, cameraMove: o.cameraMove, arrows: o.arrows, arrowMode: o.arrowMode,
  dialogue: o.dialogue, action: o.action, notes: o.notes, cameraData: o.cameraData,
  header: o.header, pageNumbers: o.pageNumbers, title: o.title, stamp: o.stamp, fileLabel: o.fileLabel,
  moveStyle: o.moveStyle, frameImage,
  arrowOverhang: (() => { try { return remote.require('./prefs').getPrefs().cameraArrowOverhang } catch (e) { log.warn('Export page: could not read the arrow overhang preference, using the default', e); return undefined } })()
})

// Boards of one preview page in PDF points (clicks on camera moves) and the page size
const tileRects = (project, cfg, pageIndex) => X.tileRects(project, cfg, pageIndex)
const movesWithoutPreview = project => X.movesWithoutPreview(project)

const loadProject = ctx =>
  getProjectData({
    currentFilePath: ctx.scriptFilePath || ctx.boardFilename,
    projectData: {
      scriptData: ctx.scriptData,
      currentScene: ctx.currentScene,
      currentStoryboarderFilePath: ctx.boardFilename,
      currentBoardData: ctx.boardData
    }
  })

const pageCount = (project, kind, cfg) => X.pageCount(kind, project, cfg)

const writePdf = async (project, kind, cfg, filepath, pages) => {
  fs.mkdirpSync(path.dirname(filepath))
  await pipeline(
    X.generate(kind, { project }, { ...cfg, pages }),
    fs.createWriteStream(filepath)
  )
}

const writeCsv = (project, filepath) => {
  fs.mkdirpSync(path.dirname(filepath))
  fs.writeFileSync(filepath, X.shotListCsv(project))
}

// CSV preview: { head, rows }
const csvPreview = project => ({ head: X.SHOT_COLUMNS, rows: X.shotRows(project).map(r => r.cells) })

// Prints the generated PDF via the system print dialog (Windows: SumatraPDF -print-dialog, the same SumatraPDF the old
// print window uses, just with a dialog instead of silent printing); otherwise the default program opens the PDF.
const printCommand = file => {
  if (process.platform !== 'win32') return null
  const exe = path.join(remote.app.getAppPath(), 'src', 'data', 'app', 'SumatraPDF.exe')
  return fs.existsSync(exe) ? { exe, args: ['-print-dialog', file] } : null
}
const printPdf = async (project, kind, cfg) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'storyboarder-print-')), 'print.pdf')
  await writePdf(project, kind, cfg, file, [0, pageCount(project, kind, cfg) - 1])
  const cmd = printCommand(file)
  if (cmd) {
    // the temp folder goes away once SumatraPDF is closed (otherwise at quit / next start, see shared/temp-cleanup)
    const { ipcRenderer } = require('electron')
    const dir = path.dirname(file)
    ipcRenderer.send('temp-cleanup:busy', dir, true)
    require('child_process').execFile(cmd.exe, cmd.args, err => {
      if (err) console.error(err)
      ipcRenderer.send('temp-cleanup:busy', dir, false)
      fs.remove(dir).catch(() => {})
    })
  }
  else await shell.openPath(file)
  return { file, command: cmd }
}

const exportsDir = project => path.join(project.root, 'exports')

const SUFFIX = { storyboard: 'boards', shooting: 'shooting', shotlist: 'shotlist' }

// "<Name>_boards.pdf", if needed "<Name>_boards_v2.pdf" etc.
const defaultFilename = (project, kind = 'storyboard', ext = '.pdf', dir = exportsDir(project)) => {
  const base = project.scenes.length > 1 && project.scriptFilepath
    ? path.parse(project.scriptFilepath).name
    : path.parse(project.scenes[0].storyboarderFilePath).name
  let name = `${base}_${SUFFIX[kind]}${ext}`
  for (let v = 2; fs.existsSync(path.join(dir, name)); v++) name = `${base}_${SUFFIX[kind]}_v${v}${ext}`
  return name
}

// Render one page into a canvas that fits into (maxW x maxH)
const renderPage = async (project, kind, cfg, pageIndex, maxW, maxH) => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'storyboarder-')), 'preview.pdf')
  try {
    await writePdf(project, kind, cfg, tmp, [pageIndex, pageIndex])
    const pdf = await pdfjsLib.getDocument(tmp).promise
    const page = await pdf.getPage(1)
    const full = page.getViewport({ scale: 1 })
    const scale = Math.min(maxW / full.width, maxH / full.height)
    const viewport = page.getViewport({ scale: scale * window.devicePixelRatio })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    canvas.style.width = viewport.width / window.devicePixelRatio + 'px'
    canvas.style.height = viewport.height / window.devicePixelRatio + 'px'
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    return canvas
  } finally {
    fs.removeSync(path.dirname(tmp))
  }
}

module.exports = { MOVE_STYLES: MoveInfo.STYLES, MOVE_STYLE_LABELS: MoveInfo.STYLE_LABELS, tileRects, movesWithoutPreview, buildConfig, loadProject, pageCount, writePdf, writeCsv, csvPreview, printPdf, printCommand, exportsDir, defaultFilename, renderPage, moment }
