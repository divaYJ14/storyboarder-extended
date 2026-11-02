// PDF-Dienst fuer die Export-Seite (UI-KONZEPT.md, Station D).
// Wird per Webpack gebuendelt (configs/export-page), weil exporters/pdf @thi.ng (ESM) braucht: npm run build:export-page
// Nutzt dieselben Bausteine wie das Druckfenster (exporters/pdf, print-project/data), aber im Hauptfenster.
const fs = require('fs-extra')
const os = require('os')
const path = require('path')
const moment = require('moment')
const { pipeline } = require('stream/promises')

const pdfjsLib = require('pdfjs-dist')
pdfjsLib.GlobalWorkerOptions.workerSrc = '../node_modules/pdfjs-dist/build/pdf.worker.js'

const generate = require('../exporters/pdf')
const groupByPage = require('../exporters/pdf/group-by-page')
const { getProjectData } = require('../windows/print-project/data')

const PAPER = { a4: [841.89, 595.28], letter: [792.0, 612.0] }

const paperSize = (key, orientation) => {
  const [a, b] = PAPER[key]
  const long = Math.max(a, b), short = Math.min(a, b)
  return orientation === 'portrait' ? [short, long] : [long, short]
}

// Vorlage + Optionen -> Konfiguration fuer exporters/pdf
const buildConfig = o => ({
  paperSize: paperSize(o.paper, o.orientation),
  gridDim: o.gridDim,
  direction: 'column',
  enableDialogue: o.dialogue,
  enableAction: o.action,
  enableNotes: o.notes,
  enableShotNumber: o.shotNumber,
  enableCameraMoves: o.cameraMove,
  boardTimeDisplay: o.shotNumber ? 'duration' : 'none',
  boardTextSize: o.textSize || 7,
  boardBorderStyle: 'minimal',
  header: { stats: { boards: true, shots: true, sceneDuration: true, aspectRatio: true, dateExported: true } }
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

const pageCount = (project, gridDim) => groupByPage(project.scenes, gridDim[0] * gridDim[1]).length

const writePdf = async (project, cfg, filepath, pages) => {
  fs.mkdirpSync(path.dirname(filepath))
  await pipeline(
    generate({ project }, { ...cfg, pages }),
    fs.createWriteStream(filepath)
  )
}

const exportsDir = project => path.join(project.root, 'exports')

// "<Name>.pdf", bei Bedarf "<Name> v2.pdf" usw.
const defaultFilename = project => {
  const base = project.scenes.length > 1 && project.scriptFilepath
    ? path.parse(project.scriptFilepath).name
    : path.parse(project.scenes[0].storyboarderFilePath).name
  let name = `${base}.pdf`
  for (let v = 2; fs.existsSync(path.join(exportsDir(project), name)); v++) name = `${base} v${v}.pdf`
  return name
}

// Eine Seite in ein Canvas rendern, das in (maxW x maxH) passt
const renderPage = async (project, cfg, pageIndex, maxW, maxH) => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'storyboarder-')), 'preview.pdf')
  try {
    await writePdf(project, cfg, tmp, [pageIndex, pageIndex])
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

module.exports = { buildConfig, loadProject, pageCount, writePdf, exportsDir, defaultFilename, renderPage, moment }
