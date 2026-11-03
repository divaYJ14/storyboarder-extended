// Unsichtbar: Wird die Kamera nach einer Chip-Wahl von Hand bewegt (Maus, WASD, Zahlenfelder, Gizmo, Undo),
// stimmen Size/Angle/Framing nicht mehr – die Eintraege dieser Kamera in state.cameraShots werden geleert,
// damit HUD und Chips nichts Falsches behaupten. mm/Hoehe im HUD bleiben live (kommen aus der Kamera selbst).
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
