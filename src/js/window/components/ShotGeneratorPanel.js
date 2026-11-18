const h = require('../../utils/h')

const placeholderPath = `./img/shot-generator/placeholder-thumbnails`

const placeholder = aspectRatio =>
 ({
   0.5625: 'shot-generator-bg-9x16',
   1: 'shot-generator-bg-1x1',
   1.3333333333333333: 'shot-generator-bg-4x3',
   1.7777777777777777: 'shot-generator-bg-16x9',
   1.85: 'shot-generator-bg-1.85x1',
   2.39: 'shot-generator-bg-2.39',
   2: 'shot-generator-bg-2x1'
 }[aspectRatio])

const ShotGeneratorPanel = ({ thumbnail, onOpen, aspectRatio }) => {
  let src = thumbnail
    ? thumbnail
    : `${placeholderPath}/${placeholder(aspectRatio)}.jpg`

  let paddingTop = `${1 / aspectRatio * 100}%`

  return h(
    ['div', [
      // Header "Shot Generator" + camera/mm sits in the board panel (main-window.html #bm-sg)
      ['div.shot-generator-layer-thumbnail', { style: { paddingTop } }, [
        ['a[href=#]', { onPointerDown: onOpen }, [
          ['img', { src }]
        ]]
      ]]
      // "Open" is a text link in the section header (main-window.html #sg-open), no second primary button
    ]]
  )
}

module.exports = ShotGeneratorPanel
