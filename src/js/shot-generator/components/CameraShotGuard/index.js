// Invisible: if the camera is moved by hand after a chip choice (mouse, WASD, number fields, gizmo, undo),
// size/angle/framing no longer match – this camera's entries in state.cameraShots are cleared
// so the HUD and chips don't claim anything wrong. mm/height in the HUD stay live (they come from the camera itself).
import { useEffect, useRef } from 'react'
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
  const seen = useRef(null)
  useEffect(() => {
    if (!camera) return
    const shot = shots[camera.id]
    if (!shot || (!shot.size && !shot.angle && !shot.framing)) return
    // Chips restored with a loaded scene (no stamp): the saved camera pose is the reference from now on,
    // so a later move by hand clears them again (a pose from the previous board must not count)
    if (!shot.stamp && seen.current !== shot) {
      seen.current = shot
      shotBridge.applied[camera.id] = { x: camera.x, y: camera.y, z: camera.z, rotation: camera.rotation, tilt: camera.tilt, roll: camera.roll }
      return
    }
    const applied = shotBridge.applied[camera.id]
    if (applied && !poseEquals(applied, camera)) {
      delete shotBridge.applied[camera.id]
      clearCameraShot(camera.id)
    }
  }, [camera, shots])
  return null
})

export default CameraShotGuard
