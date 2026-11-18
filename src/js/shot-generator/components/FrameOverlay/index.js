// Frame overlay over the shot image: darkened outside the chosen format, thin line, label.
// width/height = size of the image (#camera-view-view). Screen only, never in the board export.
import React from 'react'
import { useSelector } from 'react-redux'
import { useFrame } from '../../utils/frameOverlay'

const FrameOverlay = ({ width, height }) => {
  const path = useSelector(state => state.meta.storyboarderFilePath)
  const frame = useFrame(path)
  if (!frame.ratio || !width || !height) return null
  let w, h
  if (frame.ratio >= width / height) { w = width; h = width / frame.ratio } else { h = height; w = height * frame.ratio }
  return (
    <div className="frame-overlay" data-frame={ frame.label }>
      <div className="frame-overlay__rect" style={{ width: w, height: h }}>
        <span className="frame-overlay__label">{ frame.label }</span>
      </div>
    </div>
  )
}

export default FrameOverlay
