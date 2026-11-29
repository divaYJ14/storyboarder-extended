const Tone = require('tone')

const AppMenu = require('../menu')

// i love my curvy modified tone player.
// as a teenager i was often teased by my friends
// for my attraction to audio envelopes on the `exponential` side,
// curves that the average (basic) bro might refer to as
// not `linear` (the default shape)
require('../vendor/ext/tone-player-with-curve.js')

const AudioPlan = require('../shared/audio-plan')

class AudioPlayback {
  constructor ({ store, sceneData, getAudioFilePath }) {
    this.store = store
    this.sceneData = sceneData
    this.getAudioFilePath = getAudioFilePath

    this.players = undefined

    this.isPlaying = false

    this.isBypassed = false
    this.enableAudition = false

    this._storedState = {}
    this.scheduled = [] // playback (Paket 3): { entry, src, gain } per sound of the audio plan

    this.resetBuffers()
  }

  getAudioBufferByFilename (filename) {
    // console.log("getAudioBufferByFilename is BEING CALLED A LOT!")
    if (this.players._players) {
      return this.players._players[filename].buffer
    }
  }

  setBypassed (value) {
    this.isBypassed = value
  }

  setEnableAudition (value) {
    this.enableAudition = value

    // HACK we're controlling the menu directly here
    //      a cleaner solution would be to ask the menu to make the change,
    //      listen for the change,
    //      and then update the view state in response
    AppMenu.setEnableAudition(value)
  }

  toggleAudition () {
    this.setEnableAudition(!this.enableAudition)
  }
  pushState () {
    this._storedState = {
      enableAudition: this.enableAudition
    }
  }
  popState () {
    this.setEnableAudition(this._storedState.enableAudition)
  }

  setSceneData (sceneData) {
    this.sceneData = sceneData
  }

  resetBuffers () {
    // reset existing players
    if (this.players) {
      this.players.stopAll()
      this.players.dispose()
    }

    this.players = new Tone.Players().toMaster()
  }

  updateBuffers () {
    return new Promise((resolve, reject) => {
      let loadables = []
      let failed = []
      let remaining = 0

      let onLoad = player => {
        // console.log('onLoad', player)
        remaining--
        checkDone()
      }

      let onError = event => {
        if (event instanceof ProgressEvent) {
          // find the associated player by comparing XHRs :/
          for (let filename of Object.keys(this.players._players)) {
            let player = this.players._players[filename]
            if (player.buffer._xhr === event.target) {
              failed.push(filename)
            }
          }
        }
        remaining--
        checkDone()
      }

      let checkDone = () => {
        if (remaining === 0) {
          Tone.Buffer.off('error', onError)
          resolve({ failed })
        }
      }
      Tone.Buffer.on('error', onError)

      for (let board of this.sceneData.boards) {
        if (!board.audio) continue

        if (!this.players.has(board.audio.filename)) {
          loadables.push(board.audio.filename)
        }
      }

      // remove any players for files no longer referenced in scene boards
      //
      // for every loaded audio file ...
      let sceneAudioFilenames = this.sceneData.boards.map(b => b.audio).map(a => a && a.filename).filter(a => !!a)
      for (let filename of Object.keys(this.players._players)) {
        // ... check to see if it's not referenced in the scene
        if (!sceneAudioFilenames.includes(filename)) {
          // remove the unused player
          console.log('removing unused player', filename)
          this.players._players[filename].dispose()
          delete this.players._players[filename]
        }
      }

      remaining = loadables.length

      if (remaining === 0) {
        resolve({ failed })
      } else {
        for (let filepath of loadables) {
          this.players.add(filepath, this.getAudioFilePath(filepath), onLoad)
        }
      }
    })
  }

  supportsType (url) {
    return Tone.Buffer.supportsType(url)
  }

  playBoard (index) {
    if (this.isBypassed) return

    // is the user auditioning audio by moving from board to board?
    let isAuditioning = !this.isPlaying

    // Playback (Paket 3): start() has already scheduled the whole audio plan (fades, crossfades, J-cuts)
    if (!isAuditioning && this.planned) return

    // Auditioning a single board: play its sound with its own fades
    if (isAuditioning && this.enableAudition) {
      let board = this.sceneData.boards[index]
      if (!board || !board.audio) return
      let entry = AudioPlan.plan(this.sceneData.boards).find(e => e.index === index)
      if (entry) {
        this.stopScheduled()
        this.scheduleEntries([entry], entry.start)
        return
      }
    }

    // should we prevent auditioning?
    if (isAuditioning && !this.enableAudition) return

    const MSECS_IN_A_SECOND = 1000
    // related: ffmpeg.js afade
    const FADE_OUT_IN_SECONDS = 0.35

    // unused. this literally cuts at the exact point.
    // const CUT_EARLY_IN_SECONDS = 0.5

    let playingBoard = this.sceneData.boards[index]

    for (let i = 0; i < this.sceneData.boards.length; i++) {
      let board = this.sceneData.boards[i]

      if (board.audio) {
        let player = this.players.get(board.audio.filename)

        if (!player.buffer.loaded) {
          console.error('audio not yet loaded', board.audio.filename)
          continue
        }

        // console.log('found', board.audio.filename, 'with duration', player.buffer.duration, 'at', board.time)

        // is this the currently playing board?
        if (board === playingBoard) {
          // console.log('\tplaying current board', board.audio.filename, this.players.get(board.audio.filename))

          // let durationInSeconds = Math.max(0, player.buffer.duration - CUT_EARLY_IN_SECONDS)

          player.fadeOut = FADE_OUT_IN_SECONDS
          player.curve = 'exponential'

          // TODO
          // If audio is already playing, .stop is called on the player by Tone. But,
          // for some reason, this causes a warning:
          // "Time is in the past. Scheduled time must be >= AudioContext.currentTime"
          // Couldn't figure out how to prevent that. Seems to be harmless? :/
          player.start(
            // start now
            Tone.Time(),
            // no offset
            0
            // duration, cut early
            // durationInSeconds
          )

        // does this board end AFTER this current playing board starts?
        } else if (
          // it started before
          board.time < playingBoard.time &&
          // ... but it ends after
          ((board.time + (player.buffer.duration * MSECS_IN_A_SECOND)) > playingBoard.time) &&
          // ... and we're NOT in auditioning mode
          //   (i.e.: we don't want to play overlapping audio from prior boards
          //    when we're auditioning a single board)
          !isAuditioning
        ) {
          // console.log('\tfound overlapping board, i')
          if (board.audio) {
            let offsetInMsecs = playingBoard.time - board.time
            // console.log('\tplaying overlapping', board.audio.filename, 'at offset', offsetInMsecs)
            let player = this.players.get(board.audio.filename)
            if (player.state !== 'started') {
              // let durationInSeconds = Math.max(0, (player.buffer.duration - (offsetInMsecs / MSECS_IN_A_SECOND) - CUT_EARLY_IN_SECONDS))
              player.fadeOut = FADE_OUT_IN_SECONDS
              player.curve = 'exponential'
              player.start(
                // start now
                Tone.Time(),

                // offset by offsetInMsecs (converted to seconds)
                offsetInMsecs / MSECS_IN_A_SECOND

                // duration, cut early
                // durationInSeconds
              )
            }
          }
        }
      }
    }
  }

  // fromMs: playback position on the scene time axis; all sounds of the scene are scheduled from there
  start (fromMs) {
    this.isPlaying = true
    this.planned = false
    if (fromMs == null || this.isBypassed) return
    this.stopScheduled()
    this.planned = true
    this.scheduleEntries(AudioPlan.plan(this.sceneData.boards), fromMs)
  }

  // native nodes: one BufferSource + Gain per sound, the gain follows the fade envelope (linear ramps)
  scheduleEntries (entries, fromMs) {
    const ctx = Tone.context._context || Tone.context
    const t0 = ctx.currentTime + 0.02
    this.scheduleT0 = t0
    this.scheduleFrom = fromMs
    for (let e of entries) {
      if (e.end <= fromMs) continue
      let player = this.players.has(e.filename) && this.players.get(e.filename)
      let audioBuffer = player && player.buffer && player.buffer.loaded && player.buffer.get()
      if (!audioBuffer) { console.error('audio not yet loaded', e.filename); continue }
      const begin = Math.max(e.start, fromMs)
      const at = ms => t0 + (ms - fromMs) / 1000
      const src = ctx.createBufferSource()
      src.buffer = audioBuffer
      const gain = ctx.createGain()
      const g = gain.gain
      g.setValueAtTime(AudioPlan.gainAt(e, begin), at(begin))
      for (let [ms, v] of AudioPlan.envelope(e)) {
        if (ms > begin) g.linearRampToValueAtTime(v, at(ms))
      }
      src.connect(gain)
      gain.connect(Tone.Master)
      src.start(at(begin), (begin - e.start) / 1000, (e.end - begin) / 1000)
      const item = { entry: e, src, gain }
      src.onended = () => {
        try { gain.disconnect() } catch (err) {}
        this.scheduled = this.scheduled.filter(s => s !== item)
      }
      this.scheduled.push(item)
    }
  }

  stopScheduled () {
    for (let s of this.scheduled) {
      try { s.src.onended = null; s.src.stop() } catch (err) {}
      try { s.gain.disconnect() } catch (err) {}
    }
    this.scheduled = []
  }

  // test hook / inspection: the sounds that are playing now with their current gain (0..1)
  activeGains () {
    const ctx = Tone.context._context || Tone.context
    const ms = this.scheduleFrom + (ctx.currentTime - this.scheduleT0) * 1000
    return this.scheduled.map(s => ({ filename: s.entry.filename, ms: Math.round(ms), planned: AudioPlan.gainAt(s.entry, ms), value: s.gain.gain.value }))
  }

  stop () {
    this.isPlaying = false
    this.planned = false
    this.stopScheduled()
    this.players.stopAll()
  }

  stopAllSounds () {
    this.stopScheduled()
    this.players.stopAll()
  }

  dispose () {
    this.stopScheduled()
    this.players.stopAll()
    this.players.dispose()
  }
}

module.exports = AudioPlayback
