// Invisible: if the camera is moved by hand after a chip choice (mouse, WASD, number fields, gizmo, undo),
// size/angle/framing no longer match – this camera's entries in state.cameraShots are cleared
// so the HUD and chips don't claim anything wrong. mm/height in the HUD stay live (they come from the camera itself).
import { useEffect } from 'react'
import { connect } from 'react-redux'
import { getSceneObjects, getActiveCamera, clearCameraShot } from '../../../shared/reducers/shot-generator'
import { shotBridge } from '../../utils/shotBridge'
import { poseEquals } from '../../utils/shotPose'

const CameraShotGuard = connect(
  state => ({
    camera: getSceneObjects(state)[getActiveCamera(state)],
    shots: state.cameraShots
  }),
  { clearCameraShot }
)(({ camera, shots, clearCameraShot }) => {
  useEffect(() => {
    if (!camera) return
    const shot = shots[camera.id]
    if (!shot || (!shot.size && !shot.angle && !shot.framing)) return
    const applied = shotBridge.applied[camera.id]
    if (applied && !poseEquals(applied, camera)) {
      delete shotBridge.applied[camera.id]
      clearCameraShot(camera.id)
    }
  }, [camera, shots])
  return null
})

export default CameraShotGuard
