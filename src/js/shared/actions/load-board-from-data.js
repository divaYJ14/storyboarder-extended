const { ActionCreators } = require('redux-undo')

const {
  setBoard,
  loadScene,
  resetScene,
} = require('../reducers/shot-generator')
const { migrateMoveKeys, DEFAULT_SHOT_LENGTH } = require('../camera-keyframes')

// A board's Shot Generator part is usable when it carries a data object (sceneObjects may be missing,
// the reducer fills in a camera). `sg: {}` or `sg: { data: null }` counts as damaged.
const hasSceneData = shot => !!(shot && shot.data && typeof shot.data === 'object')

const loadBoardFromData = (board, dispatch) => {
  let shot = board.sg

  dispatch(setBoard(board))

  // A damaged shot loads as an empty scene. Never keep the previous scene: the board is switched
  // already, so "Save to Board" would write that scene into this board.
  if (hasSceneData(shot)) {
    // old start/end camera keys -> keyframes, the end key lands at the end of the shot (board duration)
    const ms = board.durationMs != null ? board.durationMs : board.duration
    const seconds = ms != null && Number(ms) > 0 ? Number(ms) / 1000 : DEFAULT_SHOT_LENGTH
    const sceneObjects = migrateMoveKeys(shot.data.sceneObjects, seconds)
    dispatch(loadScene(sceneObjects === shot.data.sceneObjects ? shot.data : { ...shot.data, sceneObjects }))
  } else {
    dispatch(resetScene())
  }

  dispatch(ActionCreators.clearHistory())
}

module.exports = loadBoardFromData
module.exports.hasSceneData = hasSceneData
