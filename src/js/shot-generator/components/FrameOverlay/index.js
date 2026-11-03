// Rahmen-Overlay ueber dem Shot-Bild (S5): ausserhalb des gewaehlten Formats abgedunkelt, duenne Linie, Label.
// width/height = Groesse des Bildes (#camera-view-view). Nur Bildschirm, nie im Board-Export.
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
