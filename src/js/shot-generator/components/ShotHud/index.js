// Bildinfo unter dem Shot-Bild (Panel "Shot camera"): Framing · Size, Angle, Brennweite · Kamerahoehe.
// Werte live aus der aktiven Kamera; Size/Angle/Framing aus demselben Zustand wie die Chips im Kamera-Inspector
// (state.cameraShots, utils/shotChips). Was nicht gewaehlt ist, fehlt statt geraten zu werden.
import React from 'react'
import { useSelector } from 'react-redux'
import { getSceneObjects, getActiveCamera } from '../../../shared/reducers/shot-generator'
import { shotInfo, focalLengthMm } from '../../utils/shotChips'

export const HUD_HEIGHT = 30 // Platz unter dem Bild (px), Editor reserviert ihn bei der Bildgroesse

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
