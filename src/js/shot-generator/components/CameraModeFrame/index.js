// Frame + pill "Moving camera · Esc" around the shot camera panel while "drive camera" mode is running (utils/cameraMode).
// Esc ends the mode and is consumed (capture + stopImmediatePropagation), so "select camera" (Esc in the
// inspector) and "shrink panel" (PanelSystem) don't fire as well. A click outside the shot image ends it too.
// While the chip preview (ShotPreviewFrame) is running, only that one shows its frame.
import React, { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { getActiveCamera } from '../../../shared/reducers/shot-generator'
import { useCameraMode, endCameraMode } from '../../utils/cameraMode'
import { subscribePreviewLabel, getPreviewLabel } from '../../utils/shotPreview'

const CameraModeFrame = () => {
  const on = useCameraMode()
  const activeCamera = useSelector(state => getActiveCamera(state))
  const [preview, setPreview] = useState(getPreviewLabel())
  useEffect(() => subscribePreviewLabel(setPreview), [])
  useEffect(() => { endCameraMode() }, [activeCamera])

  useEffect(() => {
    if (!on) return
    const onKey = e => {
      if (e.key !== 'Escape') return
      endCameraMode()
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    const onDown = e => {
      const image = document.getElementById('camera-view-view')
      if (image && image.contains(e.target)) return
      endCameraMode()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [on])

  if (!on || preview) return null
  return (
    <div className="camera-mode-frame">
      <div className="camera-mode-frame__pill">Moving camera · Esc</div>
    </div>
  )
}

export default CameraModeFrame
