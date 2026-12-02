const execa = require('execa')
const fs = require('fs-extra')
const path = require('path')
const moment = require('moment')
const tmp = require('tmp')
const os = require('os')

const reportedFfmpegPath = require('ffmpeg-static')
const AudioPlan = require('../shared/audio-plan')

// via https://github.com/sindresorhus/electron-util/blob/main/source/is-using-asar.js
const isUsingAsar = () => {
  if (!('electron' in process.versions)) return

  let mainModule = process.type == 'renderer'
    ? require('@electron/remote').process.mainModule
    : require.main

  return mainModule && mainModule.filename.includes('app.asar')
}

let ffmpegPath = reportedFfmpegPath
if (isUsingAsar()) {
  ffmpegPath = reportedFfmpegPath.replace('app.asar', 'app.asar.unpacked')
}

const boardModel = require('../models/board')
const exporterCommon = require('../exporters/common')
const TransitionFrames = require('./transition-frames')
const Transitions = require('../shared/transitions')

// const durationRegex = /Duration: (\d\d:\d\d:\d\d.\d\d)/gm
// const frameRegex = /frame=\s+(\d+)/gm

// via https://github.com/sindresorhus/slash/blob/master/index.js
const slash = input => {
	const isExtendedLengthPath = /^\\\\\?\\/.test(input)
	const hasNonAscii = /[^\u0000-\u0080]+/.test(input)

	if (isExtendedLengthPath || hasNonAscii) {
		return input
	}

	return input.replace(/\\/g, '/')
}

const checkVersion = async () =>
  new Promise((resolve, reject) => {
    let matchedVersion

    console.log('Checking for ffmpeg at', ffmpegPath)
    const process = execa(ffmpegPath, [
      '-version'
    ])
    process.stdout.on('data', data => {
      data = data.toString().trim()
      const matchesVersion = data.match(/^ffmpeg version (\S+)/)
      if (matchesVersion) {
        matchedVersion = matchesVersion[1]
      }
    })
    process.on('error', reject)
    process.on('exit', code => {
      if (code === 0) {
        resolve(matchedVersion)
      } else {
        reject(new Error(`Could not use ffmpeg. Failed with error ${code}`))
      }
    })
    process.catch(reject)
  })

// via https://github.com/wulkano/kap/blob/5769d76587/app/src/scripts/convert.js
// Windows: ffmpeg cannot open paths of MAX_PATH (260) characters or more. Such files go through the
// short temp folder (inputs copied there, output written there and moved afterwards; Node handles long paths).
const LONG_PATH = 240
const isLongPath = p => process.platform === 'win32' && path.resolve(p).length >= LONG_PATH

const convert = async (opts, args) =>
  new Promise((resolve, reject) => {
    const converter = execa(ffmpegPath, args)
    let lastLine = ''
    // let amountOfFrames

    converter.stderr.on('data', data => {
      data = data.toString().trim()

      //
      // FIXME this doesn't work because ffmpeg doesn't report the correct Duration
      //         actual Duration would be Input #0's Duration (the ffconcat stream)
      //          OR, the time + duration of the final audio
      //           (whichever is greater)
      //
      // const matchesDuration = durationRegex.exec(data)
      // const matchesFrame = frameRegex.exec(data)
      //
      // if (matchesDuration) {
      //   amountOfFrames = Math.ceil(moment.duration(matchesDuration[1]).asSeconds() * 30)
      // } else if (matchesFrame) {
      //   const currentFrame = matchesFrame[1]
      //   opts.progressCallback(currentFrame / amountOfFrames)
      // }

      // for debugging
      console.log(data)
      if (data) lastLine = data.split(/\r?\n/).pop()
    })
    converter.on('error', reject)
    converter.on('exit', code => {
      if (code === 0) {
        resolve(true)
      } else {
        reject(new Error(`Could not use ffmpeg. Failed with error ${code}` + (lastLine ? ` (${lastLine.slice(0, 300)})` : '')))
      }
    })
    converter.catch(reject)
  })

const convertToVideo = async opts => {
  const { outputPath, sceneFilePath, scene } = opts
  // export settings (export page): opts.size [w, h] (even numbers) and opts.fps; without them as before
  // (board size scaled to 900 px height, project frame rate). opts.renderedMoves: Map uid -> { fps, frames, files }
  // = camera moves rendered again at this size by the Shot Generator (otherwise the stored sheet is used)
  const outSize = opts.size || null
  const frameSize = outSize || boardModel.boardFileImageSize(scene)
  const outFps = opts.fps || scene.fps
  const renderedMoves = opts.renderedMoves || new Map()
  // large frames as JPEG (PNG encoding of 4K frames takes about a second each)
  const largeFrames = frameSize[0] * frameSize[1] > 2.5e6

  let tmpDir = tmp.dirSync()
  let outputFilePath
  try {
		let shouldWatermark = opts.shouldWatermark

    // copy the watermark
    console.log('copying required resources …')
    fs.copySync(
      opts.watermarkImagePath,
      path.join(tmpDir.name, 'watermark.png')
    )

    // export flattened boards to output path
    console.log('exporting images and audio for output …')
    // video entries per board: [{ file, durationMs }]; a board with a precomputed camera move
    // (stage 1b) gets one image per move frame instead of its still image
    let entriesByBoard = new Map()
    let writers = scene.boards.map(async board => {
      let durationMs = boardModel.boardDuration(scene, board)
      if (exporterCommon.hasCameraMove(board)) {
        try {
          let entries = []
          await exporterCommon.flattenCameraMoveFrames(
            board,
            frameSize,
            sceneFilePath,
            durationMs,
            async (canvas, frame) => {
              let file = board.url.replace('.png', `-camera-move-${String(frame.index).padStart(4, '0')}${largeFrames ? '.jpg' : '.png'}`)
              fs.writeFileSync(
                path.join(tmpDir.name, file),
                (largeFrames ? canvas.toDataURL('image/jpeg', 0.95) : canvas.toDataURL()).replace(/^data:image\/\w+;base64,/, ''),
                'base64'
              )
              entries.push({ file, durationMs: frame.durationMs })
            },
            renderedMoves.get(board.uid) || null
          )
          entriesByBoard.set(board, entries)
          return
        } catch (err) {
          console.error('camera move export failed, using the still image', err)
        }
      }
      if (largeFrames) {
        // same image format for all entries of the ffconcat list
        let file = board.url.replace('.png', '.jpg')
        let canvas = await exporterCommon.flattenBoardToCanvas(board, null, frameSize, sceneFilePath)
        fs.writeFileSync(
          path.join(tmpDir.name, file),
          canvas.toDataURL('image/jpeg', 0.95).replace(/^data:image\/\w+;base64,/, ''),
          'base64'
        )
        entriesByBoard.set(board, [{ file, durationMs }])
        return
      }
      await exporterCommon.exportFlattenedBoard(
        board,
        board.url,
        frameSize,
        sceneFilePath,
        tmpDir.name
      )
      entriesByBoard.set(board, [{ file: board.url, durationMs }])
    })
    await Promise.all(writers)

    let streamOffset = shouldWatermark
			? 2 // video + watermark
			: 1 // video only

    const FADE_OUT_IN_SECONDS = 0.25

    let audioFilterComplex
    let audioFileArgs = []
    let audioFilters = []
    let audioStreamIndex = 0
    // audio plan (Paket 3): fades, crossfades and J-cuts, same data as the playback (shared/audio-plan.js)
    const sec = ms => (Math.max(0, ms) / 1000).toFixed(3)
    for (let e of AudioPlan.plan(scene.boards, board => boardModel.boardDuration(scene, board))) {
      let board = scene.boards[e.index]
      let audioFile = path.join(path.dirname(sceneFilePath), 'images', board.audio.filename)
      if (isLongPath(audioFile)) {
        const shortFile = path.join(tmpDir.name, `audio-${audioStreamIndex}${path.extname(audioFile)}`)
        fs.copySync(audioFile, shortFile)
        audioFile = shortFile
      }
      audioFileArgs = audioFileArgs.concat([
        '-i', audioFile
      ])
      let len = e.end - e.start
      let parts = []
      // cut at the end of a crossfade window
      if (e.cutAtEnd) parts.push(`atrim=0:${sec(len)}`, 'asetpts=PTS-STARTPTS')
      if (e.fadeIn) parts.push(`afade=t=in:st=0:d=${sec(e.fadeIn)}`)
      if (e.fadeOut) {
        parts.push(`afade=t=out:st=${sec(len - e.fadeOut)}:d=${sec(e.fadeOut)}`)
      } else if (!e.cutAtEnd) {
        // lol via https://video.stackexchange.com/a/22115
        // short fade at the end of the file, as before (related: audio-playback.js / audio-plan.js AUTO_TAIL)
        parts.push(`areverse, afade=d=${FADE_OUT_IN_SECONDS}:curve=exp, areverse`)
      }
      let delay = Math.round(e.start)
      if (delay > 0) parts.push(`adelay=${delay}|${delay}`)
      let filter = parts.length ? parts.join(',') : 'anull'

      // stream index
      let n = audioStreamIndex + streamOffset
      audioFilters.push(`[${n}]${filter}[s${n}]`)

      audioStreamIndex++
    }

    if (audioFileArgs.length) {
      let mixout = ';'
      for (let i = 0; i < audioFilters.length; i++) {
        mixout += `[s${i + streamOffset}]`
      }
      // normalize=0: every sound at its own level like in the playback (amix scaled by the number of inputs and raised the rest
      // when one ended, which turned fades and crossfades into a level ramp)
      mixout += `amix=inputs=${audioFilters.length}:normalize=0[mix]`

      audioFilterComplex = audioFilters.join(';') + mixout
    }

    // TODO write ffconcat to tmp folder

    // generate the ffconcat image sequencer file
    // add last board twice because ffmpeg ¯\_(ツ)_/¯
    // transitions (dissolve, fades, wipe): blend frames around the cuts, the total length stays the same
    let entries = TransitionFrames.withTransitions(
      scene.boards,
      scene.boards.map(board => (entriesByBoard.get(board) || []).map(e => ({ src: e.file, durationMs: e.durationMs }))),
      board => boardModel.boardDuration(scene, board),
      outFps
    )
    let blendCount = 0
    let fileImage = async file => file
      ? exporterCommon.getImage('file:///' + slash(path.resolve(path.join(tmpDir.name, file))))
      : null
    for (let entry of entries) {
      if (!entry.blend) { entry.file = entry.src; continue }
      let { type, p, dir, a, b } = entry.blend
      let canvas = document.createElement('canvas')
      canvas.width = frameSize[0]
      canvas.height = frameSize[1]
      Transitions.drawMix(canvas.getContext('2d'), await fileImage(a), await fileImage(b), type, p, dir, canvas.width, canvas.height)
      let file = `transition-${String(blendCount++).padStart(5, '0')}${largeFrames ? '.jpg' : '.png'}`
      fs.writeFileSync(
        path.join(tmpDir.name, file),
        (largeFrames ? canvas.toDataURL('image/jpeg', 0.95) : canvas.toDataURL()).replace(/^data:image\/\w+;base64,/, ''),
        'base64'
      )
      entry.file = file
    }
    let entriesWithLastTwice = entries.concat(entries[entries.length - 1])
    let videoConcats = ['ffconcat version 1.0']
    for (let entry of entriesWithLastTwice) {
      let durationInSeconds = entry.durationMs / 1000
      videoConcats.push('')
      // via https://superuser.com/questions/718027/ffmpeg-concat-doesnt-work-with-absolute-path
      // > use forward slashes, not backslashes, even in Windows
      videoConcats.push(`file ${slash(path.resolve(path.join(tmpDir.name, entry.file)))}`)
      videoConcats.push(`duration ${durationInSeconds}`)
    }
    // the repeated last file is only there so ffmpeg honors the duration of the real last one;
    // with its own duration line (and with the constant frame rate output) the last board was held
    // twice as long, so the video is also cut to the exact frame count in the filter below
    // (-frames:v would also cut the audio)
    videoConcats.splice(videoConcats.length - 1, 1)
    let totalFrames = Math.round(entries.reduce((sum, e) => sum + e.durationMs, 0) / 1000 * outFps)

    console.log('\n')
    console.log('writing video.ffconcat')
    console.log(videoConcats.join('\n'))
    fs.writeFileSync(path.join(tmpDir.name, 'video.ffconcat'), videoConcats.join('\n'))
    console.log('\n')

    console.log('\n')
    outputFilePath = path.join(outputPath, `${path.basename(sceneFilePath, path.extname(sceneFilePath))} Exported ${moment().format('YYYY-MM-DD hh.mm.ss')}.mp4`)
    console.log('writing to', outputFilePath)
    // long output path: ffmpeg writes into the temp folder, the file is moved afterwards
    const ffmpegOutputPath = isLongPath(outputFilePath) ? path.join(tmpDir.name, 'export.mp4') : outputFilePath
    console.log('\n')

    let args = [
      // accept any filename for ffconcat
      '-safe', '0',

      // Input #0
      '-i', path.join(tmpDir.name, 'video.ffconcat'),

      // Input #1
      ...(shouldWatermark ? ['-i', path.join(tmpDir.name, 'watermark.png')] : [])
    ]

    args = args.concat(audioFileArgs)

    // TODO operate in tmp folder but write to exports folder

    args = args.concat([
      '-filter_complex',
			[
                          // via https://stackoverflow.com/a/20848224
                          // fixes "width not divisible by 2"
                          `[0]fps=${outFps},trim=end_frame=${totalFrames},` + (outSize ? `scale=${outSize[0]}:${outSize[1]}:flags=lanczos[frame]` : 'scale=-2:900[frame]'),

													...(shouldWatermark
                          	? [
																// input #1 = watermark
																// scaled to 1/8th, don't re-scale below 255 px
																// see: https://superuser.com/a/567934
																// see: https://trac.ffmpeg.org/wiki/Scaling#AvoidingUpscaling
																`[1]scale=-2:'min(225,ih)':force_original_aspect_ratio=decrease[watermark]`,
																// overlay watermark w/ shorthand positioning
																'[frame][watermark]overlay=W-w:H-h[vid]'
															]
														: [
																// frame = vid
																'[frame]null[vid]'
															]
													),

                          // use audio (if present) or route silence to mix
                          ...(audioFilterComplex
                            ? [audioFilterComplex]
                            : [])
			].join(';'),
      '-map', '[vid]:v'
    ])

    args = args.concat([
      '-r', outFps,
      '-vcodec', 'libx264',
      '-acodec', 'aac',

      // via https://trac.ffmpeg.org/wiki/Encode/H.264
      // QuickTime only supports YUV planar color space with 4:2:0 chroma subsampling (use -vf format=yuv420p or -pix_fmt yuv420p) for H.264 video.
      '-pix_fmt', 'yuv420p',

      // TODO tweak settings for best output
      // via https://trac.ffmpeg.org/wiki/Encode/H.264
      '-tune', 'stillimage',
      // veryslow takes minutes for 4K frames
      '-preset', frameSize[0] * frameSize[1] > 2.5e6 ? 'slow' : 'veryslow',
      // chosen size (e.g. for DaVinci): higher quality than the default crf 23
      ...(outSize ? ['-crf', '18'] : [])

      // via https://medium.com/@forasoft/the-grip-of-ffmpeg-4b05d7f7678c
      // '-b:v', '700k',

      // '-b:a', '128k',
      // '-ar', '44100',
    ])

    // mix audio only if we have at least 1 audio input file
    if (audioFileArgs.length) {
      args = args.concat([
        '-map', '[mix]:a'
      ])
    }

    args = args.concat([
      // via https://uart.cz/1570/simple-animation-with-ffmpeg/
      // The -movflags +faststart parameters will move some media informations to
      // the beginning of file, which allows browser to start video even before it
      // was completely downloaded from the server.
      '-movflags', '+faststart',

      // don't overwriting existing file
      '-n',

      '-stats',

      ffmpegOutputPath
    ])

    console.log('calling ffmpeg with args', args)
    console.log('\n')

    // debugging directory listing
    // console.log('\n')
    // console.log(`tree ${outputPath}:`)
    // let result = await execa('tree', [ outputPath ])
    // console.log(result.stdout)
    // console.log('\n')

    // opts.progressCallback(0)
    await convert(opts, args)
    if (ffmpegOutputPath !== outputFilePath) {
      fs.moveSync(ffmpegOutputPath, outputFilePath, { overwrite: false })
    }

    // TODO cleanup PNG files

    console.log('ffmpeg complete!')
  } finally {
    // cleanup
    console.log('cleaning', tmpDir.name)
    fs.emptyDirSync(tmpDir.name)
    tmpDir.removeCallback()
  }
  return outputFilePath
}

module.exports = {
  checkVersion,
  convertToVideo,
  convert
}
