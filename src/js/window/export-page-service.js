// PDF-Dienst fuer die Export-Seite (UI-KONZEPT.md, Station D).
// Wird per Webpack gebuendelt (configs/export-page), weil exporters/pdf @thi.ng (ESM) braucht: npm run build:export-page
// Nutzt dieselben Bausteine wie das Druckfenster (exporters/pdf, print-project/data), aber im Hauptfenster.
const fs = require('fs-extra')
const os = require('os')
const path = require('path')
const moment = require('moment')
const remote = require('@electron/remote')
const { shell } = require('electron')
const { pipeline } = require('stream/promises')

const pdfjsLib = require('pdfjs-dist')
pdfjsLib.GlobalWorkerOptions.workerSrc = '../node_modules/pdfjs-dist/build/pdf.worker.js'

const X = require('../exporters/pdf/export-pdf')
const { getProjectData } = require('../windows/print-project/data')

// UI-Zustand der Export-Seite -> Optionen von exporters/pdf/export-pdf.js
const buildConfig = o => X.normalize({
  paper: o.paper, orientation: o.orientation, gridDim: o.gridDim,
  scenes: o.scenes, shotNumber: o.shotNumber, cameraMove: o.cameraMove, arrows: o.arrows, arrowMode: o.arrowMode,
  dialogue: o.dialogue, action: o.action, notes: o.notes, cameraData: o.cameraData,
  header: o.header, pageNumbers: o.pageNumbers, title: o.title, stamp: o.stamp, fileLabel: o.fileLabel
})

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

// CSV-Vorschau: { head, rows }
const csvPreview = project => ({ head: X.SHOT_COLUMNS, rows: X.shotRows(project).map(r => r.cells) })

// Druckt das erzeugte PDF ueber den System-Druckdialog (Windows: SumatraPDF -print-dialog, wie das alte Druckfenster
// SumatraPDF nutzt, nur mit Dialog statt stillem Druck); sonst oeffnet das Standardprogramm das PDF.
const printCommand = file => {
  if (process.platform !== 'win32') return null
  const exe = path.join(remote.app.getAppPath(), 'src', 'data', 'app', 'SumatraPDF.exe')
  return fs.existsSync(exe) ? { exe, args: ['-print-dialog', file] } : null
}
const printPdf = async (project, kind, cfg) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'storyboarder-print-')), 'print.pdf')
  await writePdf(project, kind, cfg, file, [0, pageCount(project, kind, cfg) - 1])
  const cmd = printCommand(file)
  if (cmd) require('child_process').execFile(cmd.exe, cmd.args, err => { if (err) console.error(err) })
  else await shell.openPath(file)
  return { file, command: cmd }
}

const exportsDir = project => path.join(project.root, 'exports')

const SUFFIX = { storyboard: 'boards', shooting: 'shooting', shotlist: 'shotlist' }

// "<Name>_boards.pdf", bei Bedarf "<Name>_boards_v2.pdf" usw.
const defaultFilename = (project, kind = 'storyboard', ext = '.pdf', dir = exportsDir(project)) => {
  const base = project.scenes.length > 1 && project.scriptFilepath
    ? path.parse(project.scriptFilepath).name
    : path.parse(project.scenes[0].storyboarderFilePath).name
  let name = `${base}_${SUFFIX[kind]}${ext}`
  for (let v = 2; fs.existsSync(path.join(dir, name)); v++) name = `${base}_${SUFFIX[kind]}_v${v}${ext}`
  return name
}

// Eine Seite in ein Canvas rendern, das in (maxW x maxH) passt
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

module.exports = { buildConfig, loadProject, pageCount, writePdf, writeCsv, csvPreview, printPdf, printCommand, exportsDir, defaultFilename, renderPage, moment }
