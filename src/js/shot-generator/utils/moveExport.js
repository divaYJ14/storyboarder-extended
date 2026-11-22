// Export of camera moves at a higher size/frame rate than the stored sheet (export settings, 22.11.2026).
// The Editor registers its frame renderer here (useSaveToStoryboarder.renderMoveFrames),
// windows/shot-generator/window.js loads the boards one after another and calls it.
let renderer = null
const setMoveRenderer = fn => { renderer = fn }
const getMoveRenderer = () => renderer

module.exports = { setMoveRenderer, getMoveRenderer }
