import React, { useState, useCallback, useEffect } from 'react'
import { connect } from 'react-redux'
import classNames from 'classnames'
import {
  selectObject,
  setActiveCamera,
  getActiveCamera,
  getSceneObjects,
  undoGroupStart,
  undoGroupEnd
} from '../../../shared/reducers/shot-generator'

const BoardInspector = connect(
  state => ({
    board: state.board,
    activeCamera: getActiveCamera(state),
    sceneObjects: getSceneObjects(state)
  }),
  {
    selectObject,
    setActiveCamera,
    undoGroupStart,
    undoGroupEnd
  }
)(
({ board, activeCamera, sceneObjects, selectObject, setActiveCamera, undoGroupStart, undoGroupEnd }) => {

  const cameras = Object.values(sceneObjects).filter(o => o.type === 'camera')
  const present = value => value && value.length > 1
  const shotLabel = present(board.shot) ? board.shot : '—'

  const onCameraClick = useCallback((camId, e) => {
    e.preventDefault()
    undoGroupStart()
    selectObject(camId)
    setActiveCamera(camId)
    undoGroupEnd()
  }, [])

  return (
    <div className="bottom-bar-content">
      {/* Camera Switcher */}
      <div className="bb-cameras">
        {cameras.map((cam, i) => (
          <button
            key={cam.id}
            className={classNames('bb-cam-btn', { active: activeCamera === cam.id })}
            onClick={(e) => onCameraClick(cam.id, e)}
          >
            {i + 1}
          </button>
        ))}
      </div>

      {/* Divider */}
      <div className="bb-divider"/>

      {/* Shot name */}
      <div className="bb-shot-name">{shotLabel}</div>

      {/* Scrubber track */}
      <div className="bb-scrubber">
        <div className="bb-scrubber-track">
          <div className="bb-scrubber-fill" style={{ width: '0%' }}/>
          <div className="bb-playhead" style={{ left: '0%' }}/>
        </div>
      </div>

      {/* Time display (placeholder) */}
      <div className="bb-time">00:00</div>
    </div>
  )
})

export default BoardInspector
