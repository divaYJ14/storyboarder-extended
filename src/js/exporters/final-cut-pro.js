// https://developer.apple.com/library/content/documentation/AppleApplications/Reference/FinalCutPro_XML
const path = require('path')

const Tone = require('tone')

const { msecsToFrames } = require('./common')
const { boardFileImageSize, boardFilenameForExport } = require('../models/board')
const util = require('../utils')
const Transitions = require('../shared/transitions')

// transitions (shared/transitions.js) -> <transitionitem>; smash / match cut -> sequence marker
const TRANSITION_EFFECTS = {
  dissolve:  { name: 'Cross Dissolve', id: 'Cross Dissolve', category: 'Dissolve' },
  fadeBlack: { name: 'Dip to Black', id: 'Dip to Color Dissolve', category: 'Dissolve', color: [0, 0, 0] },
  fadeWhite: { name: 'Dip to White', id: 'Dip to Color Dissolve', category: 'Dissolve', color: [255, 255, 255] },
  wipe:      { name: 'Edge Wipe', id: 'Edge Wipe', category: 'Wipe' },
  fadeIn:    { name: 'Cross Dissolve', id: 'Cross Dissolve', category: 'Dissolve' },
  fadeOut:   { name: 'Cross Dissolve', id: 'Cross Dissolve', category: 'Dissolve' }
}
// angle of the edge wipe: B comes in from the side the edge moves away from
const WIPE_ANGLE = { left: 180, right: 0, up: 270, down: 90 }

const transitionItem = data => {
  const fx = TRANSITION_EFFECTS[data.type]
  const params = []
  if (fx.color) params.push(`
              <parameter>
                <parameterid>color</parameterid>
                <name>Color</name>
                <value>
                  <alpha>255</alpha>
                  <red>${fx.color[0]}</red>
                  <green>${fx.color[1]}</green>
                  <blue>${fx.color[2]}</blue>
                </value>
              </parameter>`)
  if (data.type === 'wipe') params.push(`
              <parameter>
                <parameterid>angle</parameterid>
                <name>Angle</name>
                <value>${WIPE_ANGLE[data.dir] || 180}</value>
              </parameter>`)
  return `
          <transitionitem>
            <start>${data.start}</start>
            <end>${data.end}</end>
            <alignment>${data.alignment}</alignment>
            <rate>
              <timebase>${data.timebase}</timebase>
              <ntsc>${data.ntsc}</ntsc>
            </rate>
            <effect>
              <name>${fx.name}</name>
              <effectid>${fx.id}</effectid>
              <effectcategory>${fx.category}</effectcategory>
              <effecttype>transition</effecttype>
              <mediatype>video</mediatype>
              <wipecode>0</wipecode>
              <wipeaccuracy>100</wipeaccuracy>
              <startratio>0</startratio>
              <endratio>1</endratio>
              <reverse>FALSE</reverse>${params.join('')}
            </effect>
          </transitionitem>
`
}

const sequenceMarker = data => `
    <marker>
      <name>${data.name}</name>
      <comment>${data.name}</comment>
      <in>${data.frame}</in>
      <out>-1</out>
    </marker>`

// fcp templating
const clipItem = data =>
`
          <clipitem id="${data.id}">
            <!-- id -->
            <masterclipid>${data.masterClipId}</masterclipid>
            <!-- set name if dialogue or action, otherwise filename -->
            <name>${data.name}</name>
            <description>${data.description}</description>
            <enabled>TRUE</enabled>
            <duration>${data.duration}</duration>
            <rate>
              <timebase>${data.timebase}</timebase>
              <ntsc>${data.ntsc}</ntsc>
            </rate>
            <!-- start time in frames (${data.timebase}fps) -->
            <start>${data.start}</start>
            <!-- end time in frames (${data.timebase}fps) -->
            <end>${data.end}</end>
            <in>107892</in>
            <out>107916</out>
            <!-- file id -->
            <file id="${data.fileId}">
              <!-- filename -->
              <name>${data.fileFilename}</name>
              <pathurl>${data.filePathUrl}</pathurl>
              <media>
                <video>
                  <samplecharacteristics>
                    <!-- width -->
                    <width>${data.fileWidth}</width>
                    <!-- height -->
                    <height>${data.fileHeight}</height>
                  </samplecharacteristics>
                </video>
              </media>
            </file>
            <labels>
              <label2>${data.label2}</label2>
            </labels>
          </clipitem>
`

const stereoTrack = data => `
        <track TL.SQTrackAudioKeyframeStyle="0" TL.SQTrackShy="0" TL.SQTrackExpandedHeight="25" TL.SQTrackExpanded="0" MZ.TrackTargeted="1" PannerCurrentValue="0.5" PannerIsInverted="true" PannerStartKeyframe="-91445760000000000,0.5,0,0,0,0,0,0" PannerName="Balance" currentExplodedTrackIndex="0" totalExplodedTrackCount="2" premiereTrackType="Stereo">
    ${data.audioClips.filter(c => c.numberOfChannels == 1).map(c => audioClip(Object.assign(c, { currentExplodedTrackIndex: 0 }))).join('\n')}
    ${data.audioClips.filter(c => c.numberOfChannels  > 1).map(c => audioClip(Object.assign(c, { currentExplodedTrackIndex: 0 }))).join('\n')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
          <outputchannelindex>1</outputchannelindex>
        </track>
        <track TL.SQTrackAudioKeyframeStyle="0" TL.SQTrackShy="0" TL.SQTrackExpandedHeight="25" TL.SQTrackExpanded="0" MZ.TrackTargeted="1" PannerCurrentValue="0.5" PannerIsInverted="true" PannerStartKeyframe="-91445760000000000,0.5,0,0,0,0,0,0" PannerName="Balance" currentExplodedTrackIndex="1" totalExplodedTrackCount="2" premiereTrackType="Stereo">
    ${data.audioClips.filter(c => c.numberOfChannels  > 1).map(c => audioClip(Object.assign(c, { currentExplodedTrackIndex: 1 }))).join('\n')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
          <outputchannelindex>2</outputchannelindex>
        </track>
`

const audioClipFile = data =>
  data.numberOfChannels == 1 || data.currentExplodedTrackIndex === 0
  ? `
            <file id="file-${data.audioIndexPos}">
              <name>${data.filename}</name>
              <pathurl>${data.pathurl}</pathurl>
              <rate>
                <timebase>${data.timebase}</timebase>
                <ntsc>${data.ntsc}</ntsc>
              </rate>
              <duration>${data.duration}</duration>
              <timecode>
                <rate>
                  <timebase>${data.timebase}</timebase>
                  <ntsc>${data.ntsc}</ntsc>
                </rate>
                <string>00;00;00;00</string>
                <frame>0</frame>
                <displayformat>DF</displayformat>
                <reel>
                  <name></name>
                </reel>
              </timecode>
              <media>
                <audio>
` +
/*`                  <samplecharacteristics>
                    <depth>${data.bitDepth}</depth>
                    <samplerate>${data.sampleRate}</samplerate>
                  </samplecharacteristics>` + */
`                  <channelcount>${data.numberOfChannels}</channelcount>
` +
/*`                  <audiochannel>
                    <sourcechannel>1</sourcechannel>
                  </audiochannel>`*/
`                </audio>
              </media>
            </file>
`
: `<file id="file-${data.audioIndexPos}" />`

const audioClip = data => `
          <clipitem id="clipindex-${data.audioIndexPos + data.currentExplodedTrackIndex}" premiereChannelType="${data.numberOfChannels == 1 ? 'mono' : 'stereo'}">
            <masterclipid>${`masterclip-${data.audioIndexPos}`}</masterclipid>
            <name>${data.name}</name>
            <enabled>TRUE</enabled>
            <duration>${data.duration}</duration>
            <rate>
              <timebase>${data.timebase}</timebase>
              <ntsc>${data.ntsc}</ntsc>
            </rate>
            <start>${data.start}</start>
            <end>${data.end}</end>
            <in>${data.in}</in>
            <out>${data.out}</out>
            <pproTicksIn>${data.pproTicksIn}</pproTicksIn>
            <pproTicksOut>${data.pproTicksOut}</pproTicksOut>

            ${audioClipFile(data)}

            <sourcetrack>
              <mediatype>audio</mediatype>
              <trackindex>${data.currentExplodedTrackIndex + 1}</trackindex>
            </sourcetrack>

            ${
              data.numberOfChannels > 1
              ? `<link>
                <linkclipref>clipindex-${data.audioIndexPos}</linkclipref>
              </link>
              <link>
                <linkclipref>clipindex-${data.audioIndexPos + 1}</linkclipref>
              </link>`
              : ''
            }

            <logginginfo>
              <description></description>
              <scene></scene>
              <shottake></shottake>
              <lognote></lognote>
            </logginginfo>
            <labels>
              <label2>Caribbean</label2>
            </labels>
          </clipitem>`

const generateFinalCutProXml = data =>
`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="${data.sequenceId}">
    <uuid>${data.uuid}</uuid>
    <rate>
      <timebase>${data.timebase}</timebase>
      <ntsc>${data.ntsc}</ntsc>
    </rate>${(data.markers || []).map(sequenceMarker).join('')}
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <rate>
              <timebase>${data.timebase}</timebase>
            </rate>
            <!-- WIDTH -->
            <width>${data.width}</width>
            <!-- HEIGHT -->
            <height>${data.height}</height>
            <anamorphic>FALSE</anamorphic>
            <pixelaspectratio>square</pixelaspectratio>
            <fielddominance>none</fielddominance>
            <colordepth>24</colordepth>
          </samplecharacteristics>
        </format>
        <track>${(data.transitionsBefore || []).map(transitionItem).join('')}${data.clipItems.map(c => clipItem(c) + (c.transitionAfter ? transitionItem(c.transitionAfter) : '')).join('\n')}
          <!-- END OF CLIPS -->
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
        <track>
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
        <track>
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
      </video>
      <audio>
        <numOutputChannels>2</numOutputChannels>
        <format>
          <samplecharacteristics>
            <depth>16</depth>
            <samplerate>48000</samplerate>
          </samplecharacteristics>
        </format>
        <outputs>
          <group>
            <index>1</index>
            <numchannels>1</numchannels>
            <downmix>0</downmix>
            <channel>
              <index>1</index>
            </channel>
          </group>
          <group>
            <index>2</index>
            <numchannels>1</numchannels>
            <downmix>0</downmix>
            <channel>
              <index>2</index>
            </channel>
          </group>
        </outputs>
        ${data.stereoTracks.map(stereoTrack).join('\n')}

        <track TL.SQTrackAudioKeyframeStyle="0" TL.SQTrackShy="0" TL.SQTrackExpandedHeight="25" TL.SQTrackExpanded="0" MZ.TrackTargeted="1" PannerCurrentValue="0.5" PannerIsInverted="true" PannerStartKeyframe="-91445760000000000,0.5,0,0,0,0,0,0" PannerName="Balance" currentExplodedTrackIndex="0" totalExplodedTrackCount="2" premiereTrackType="Stereo">
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
          <outputchannelindex>1</outputchannelindex>
        </track>
        <track TL.SQTrackAudioKeyframeStyle="0" TL.SQTrackShy="0" TL.SQTrackExpandedHeight="25" TL.SQTrackExpanded="0" MZ.TrackTargeted="1" PannerCurrentValue="0.5" PannerIsInverted="true" PannerStartKeyframe="-91445760000000000,0.5,0,0,0,0,0,0" PannerName="Balance" currentExplodedTrackIndex="1" totalExplodedTrackCount="2" premiereTrackType="Stereo">
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
          <outputchannelindex>2</outputchannelindex>
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>
`

const sanitizeNameString = function (nameString) {
    return nameString.replace(/&/g, '+')
               .replace(/</g, '-')
               .replace(/>/g, '-')
               .replace(/"/g, '')
               .replace(/'/g, '')
               .replace(/\//g, '');
  };

// via https://forums.adobe.com/message/8161911#8161911
// 1 s = 254016000000 ticks
// "This value is not guaranteed to remain the same from version to version."
const pproTicksForFrames = (fps, frames) => frames / fps * 254016000000

const generateFinalCutProData = async (boardData, { projectFileAbsolutePath, outputPath }) => {
  let [width, height] = boardFileImageSize(boardData)

  let dirname = path.dirname(projectFileAbsolutePath)

  let extname = path.extname(projectFileAbsolutePath)
  let basenameWithoutExt = path.basename(projectFileAbsolutePath, extname)

  // fps is always rounded up
  let timebase = Math.ceil(boardData.fps)
  // ntsc is set true if fps is a decimal, false if fps is an integer
  let ntsc = boardData.fps % 1 > 0
    ? 'TRUE'
    : 'FALSE'

  let clipItems = []
  let currFrame = 0
  let index = 0
  let currAudioIndex = 0
  let timelinePosInMsecs = 0
  let stereoTracks = [ { endInMsecs: 0, audioClips: [] }]
  for (let board of boardData.boards) {
    let fileFilename = util.dashed(boardFilenameForExport(board, index, basenameWithoutExt)),
        filePathUrl = `./${encodeURI(fileFilename)}` //`file://${outputPath}/${fileFilename}`

    let duration = (util.isUndefined(board.duration) || board.duration == 0)
                     ? boardData.defaultBoardTiming
                     : board.duration

    let lastFrame = Math.round(msecsToFrames(boardData.fps, duration)),
        endFrame = currFrame + lastFrame

    let clipItem = {
      start: currFrame,
      end: endFrame,

      id: `clipitem-${index + 1}`,
      masterClipId: `masterclip-${index + 1}`,

      // set name if dialogue or action, otherwise filename
      name: board.dialogue
              ? sanitizeNameString(board.dialogue)
              : board.action
                ? sanitizeNameString(board.action)
                : fileFilename,

      description: board.notes
                     ? sanitizeNameString(board.notes)
                     : '',

      duration: 1294705, // ???
      timebase,
      ntsc,

      fileId: `file-${index + 1}`,
      fileFilename,
      filePathUrl,

      fileWidth: width,
      fileHeight: height,

      label2: 'Lavender'
    }
    clipItems.push(clipItem)

    if (board.audio && board.audio.filename && board.audio.filename.length) {
      let filepath = path.join(dirname, 'images', board.audio.filename)
      let buffer

      try {
        buffer = await new Tone.Buffer().load(filepath)
      } catch (err) {
        console.error(err)
        throw new Error(`could not load audio file ${board.audio.filename}`)
      }

      // buffer.length               // length in samples, e.g. 44788
      // buffer.duration             // duration in seconds, e.g. 0.933...
      // buffer._buffer.sampleRate   // sample rate
      // buffer.numberOfChannels     // number of channels (0 if not loaded)

      // read the values
      let audioDurationInMsecs = Math.round(buffer.duration * 1000)
      let bitDepth = -1
      let sampleRate = buffer._buffer.sampleRate
      let numberOfChannels = buffer.numberOfChannels

      let audioEndFrame = currFrame + Math.round(msecsToFrames(boardData.fps, audioDurationInMsecs))

      let audioClip = {
        name: board.audio.filename,

        duration: msecsToFrames(boardData.fps, audioDurationInMsecs),

        timebase: timebase,
        ntsc: ntsc,

        start: currFrame,
        end: audioEndFrame,
        in: 0,
        out: Math.round(msecsToFrames(boardData.fps, audioDurationInMsecs)),

        pproTicksIn: pproTicksForFrames(boardData.fps, 0),
        pproTicksOut: pproTicksForFrames(boardData.fps, Math.round(msecsToFrames(boardData.fps, audioDurationInMsecs))),

        filename: board.audio.filename,
        pathurl: `./${board.audio.filename}`, // `file://localhost${path.join(dirname, board.audio.filename)}`,

        bitDepth: bitDepth,
        sampleRate: sampleRate,

        numberOfChannels: numberOfChannels,

        audioIndexPos: currAudioIndex + boardData.boards.length + 1
      }

      let nextAvailableTrackIndex = stereoTracks.length
      for (let i = 0; i < stereoTracks.length; i++) {
        let time = stereoTracks[i].endInMsecs
        if (timelinePosInMsecs >= time) {
          nextAvailableTrackIndex = i
          break
        }
      }

      stereoTracks[nextAvailableTrackIndex] = stereoTracks[nextAvailableTrackIndex] || {}
      stereoTracks[nextAvailableTrackIndex].audioClips = stereoTracks[nextAvailableTrackIndex].audioClips || []
      stereoTracks[nextAvailableTrackIndex].endInMsecs = timelinePosInMsecs + audioDurationInMsecs

      stereoTracks[nextAvailableTrackIndex].audioClips.push(audioClip)

      currAudioIndex = currAudioIndex + 2
    }

    timelinePosInMsecs += duration

    currFrame = endFrame
    index++
  }

  // transitions: centred on the cut, half length rounded to frames; fades sit at the sequence ends
  const durationOf = b => (util.isUndefined(b.duration) || b.duration == 0) ? boardData.defaultBoardTiming : b.duration
  const toFrames = ms => Math.max(1, Math.round(msecsToFrames(boardData.fps, ms)))
  let transitionsBefore = []
  for (let w of Transitions.windows(boardData.boards, durationOf)) {
    let item = { type: w.type, dir: w.dir, timebase, ntsc }
    if (w.type === 'fadeIn') {
      transitionsBefore.push(Object.assign(item, { start: 0, end: toFrames(w.to - w.from), alignment: 'start-black' }))
    } else if (w.type === 'fadeOut') {
      let end = clipItems[w.a].end
      clipItems[w.a].transitionAfter = Object.assign(item, { start: end - toFrames(w.to - w.from), end, alignment: 'end-black' })
    } else {
      let cut = clipItems[w.b].start
      let half = toFrames((w.to - w.from) / 2)
      clipItems[w.a].transitionAfter = Object.assign(item, { start: cut - half, end: cut + half, alignment: 'center' })
    }
  }
  let markers = []
  boardData.boards.forEach((b, i) => {
    let t = Transitions.outAt(boardData.boards, i)
    if (t && Transitions.typeInfo(t.type).notationOnly && clipItems[i + 1]) {
      markers.push({ name: Transitions.typeInfo(t.type).label.toUpperCase(), frame: clipItems[i + 1].start })
    }
  })

  return {
    sequenceId: 'sequence-1',
    transitionsBefore,
    markers,
    uuid: util.uuid4(),
    width: width,
    height: height,
    clipItems: clipItems,
    stereoTracks: stereoTracks,

    timebase,
    ntsc
  }
}

module.exports = {
  generateFinalCutProData,
  generateFinalCutProXml
}
