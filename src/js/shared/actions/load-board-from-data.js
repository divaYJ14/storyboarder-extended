const { ActionCreators } = require('redux-undo')

const {
  setBoard,
  loadScene,
  resetScene,
} = require('../reducers/shot-generator')
const { migrateMoveKeys, DEFAULT_SHOT_LENGTH } = require('../camera-keyframes')

const loadBoardFromData = (board, dispatch) => {
  let shot = board.sg

  dispatch(setBoard(board))

  if (shot) {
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
