// Image info below the shot image ("Shot camera" panel): framing · size, angle, focal length · camera height.
// Values live from the active camera; size/angle/framing from the same state as the chips in the camera inspector
// (state.cameraShots, utils/shotChips). Whatever isn't chosen is left out instead of guessed.
import React from 'react'
import { useSelector } from 'react-redux'
import { getSceneObjects, getActiveCamera } from '../../../shared/reducers/shot-generator'
import { shotInfo, focalLengthMm } from '../../utils/shotChips'

export const HUD_HEIGHT = 30 // room below the image (px), the editor reserves it when sizing the image

const ShotHud = ({ width }) => {
  const cam = useSelector(state => getSceneObjects(state)[getActiveCamera(state)])
  const shot = useSelector(state => cam && state.cameraShots[cam.id])
  if (!cam || cam.type !== 'camera') return <div className="shot-hud" style={{ width }}/>
  const { framing, size, angleLong } = shotInfo(shot)
  const mm = focalLengthMm(cam.fov)
  const height = typeof cam.z === 'number' ? cam.z.toFixed(2) : null
  return (
    <div className="shot-hud" style={{ width }}>
      { (framing || size) && <span className="shot-hud__item" data-hud="shot">
        { framing && <b>{ framing }</b> }{ framing && size && <i> · </i> }{ size }
      </span> }
      { angleLong && <span className="shot-hud__item" data-hud="angle">{ angleLong }</span> }
      <span className="shot-hud__item" data-hud="lens">{ mm }<i> mm</i>{ height && <React.Fragment><i> · </i>{ height }<i> m</i></React.Fragment> }</span>
    </div>
  )
}

export default ShotHud
