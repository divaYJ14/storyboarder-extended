import React, {useCallback, useMemo, useState, useEffect} from 'react'
import {Math as _Math} from 'three'

import {connect} from 'react-redux'
import path from 'path'

import HelpButton from './../HelpButton'
import Checkbox from './../Checkbox'
import FileInput from './../FileInput'
import { InspHead, FoldRow, Row } from './../InspectorKit'

import {NumberSlider, formatters, transforms, textFormatters, textConstraints} from './../NumberSlider'

import {
  updateWorldRoom,
  updateWorldEnvironment,
  updateWorldFog,
  getWorld,
  getSceneObjects,
  getActiveCamera,

  selectObject, deleteObjects, updateObject, updateWorld, createObject,
  undoGroupStart, undoGroupEnd
} from './../../../shared/reducers/shot-generator'

import deepEqualSelector from './../../../utils/deepEqualSelector'
import CopyFile from '../../utils/CopyFile'
import { useGround, setGround as setGroundTone } from '../../utils/groundMode'
import { ShadingType } from '../../../vendor/shading-effects/ShadingType'
import { tipProps } from '../Tip'
import { useTranslation } from 'react-i18next'

// World = scene settings in one place: Room, Ground, Atmosphere (fog + weather), Background, Shading, Set model, Light.
// The scene tree on the left keeps its name "Scene"; this inspector shows when nothing is selected.

const onOff = v => v ? 'On' : 'Off'
const hex = n => '#' + ('000000' + (n >>> 0).toString(16)).slice(-6).toUpperCase()

// Weather is a volume object (rain / mist textures) that World manages for you; marked with weather: true.
// Snow and dust have no textures yet, so they are not offered.
const WEATHER = [
  { key: 'none', label: 'None', tip: 'No weather volume.' },
  { key: 'rain', label: 'Rain', ids: ['rain2', 'rain1'], tip: 'Falling rain around the live camera.' },
  { key: 'mist', label: 'Mist', ids: ['fog2', 'fog1'], tip: 'Drifting mist layers around the live camera.' }
]
const weatherKindOf = obj => {
  if (!obj) return 'none'
  const first = (obj.volumeImageAttachmentIds || [])[0] || ''
  return first.indexOf('fog') === 0 ? 'mist' : 'rain'
}

const SHADING = [
  [ShadingType.Outline, 'Outline', 'Gray surfaces with dark outlines, like a drawing.'],
  [ShadingType.Flat, 'Flat', 'Flat gray surfaces without outlines.'],
  [ShadingType.Depth, 'Depth', 'Near is light, far is dark. Good for judging distances.'],
  [ShadingType.Wireframe, 'Wire', 'Only the edges of every model.']
]

const Chips = ({ items, value, onChange }) => (
  <span className="cam-chips world-chips">
    {items.map(it => (
      <a href="#" key={it.key}
         className={'sg-chip' + (value === it.key ? ' sg-chip--active' : '')}
         data-value={it.key}
         {...(it.tip ? tipProps(it.label, it.tip) : {})}
         onClick={e => { e.preventDefault(); onChange(it.key) }}>{it.label}</a>
    ))}
  </span>
)

const BackgroundField = ({ value, onChange }) => {
  const [text, setText] = useState(hex(value))
  useEffect(() => setText(hex(value)), [value])
  const commit = v => {
    const m = /^#?([0-9a-f]{6})$/i.exec(v.trim())
    if (m) onChange(parseInt(m[1], 16))
    else setText(hex(value))
  }
  return (
    <span className="world-color">
      <input type="color" className="world-color__swatch" value={hex(value).toLowerCase()}
        onChange={e => onChange(parseInt(e.target.value.slice(1), 16))}/>
      <input type="text" className="world-color__hex" value={text} spellCheck={false}
        onChange={e => setText(e.target.value)}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); e.stopPropagation() }}/>
    </span>
  )
}

const InspectedWorld = React.memo(({
  updateObject, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog,
  createObject, deleteObjects, undoGroupStart, undoGroupEnd,
  world, weatherVolumes, activeCameraObject, storyboarderFilePath
}) => {
  const { t } = useTranslation()
  const groundTone = useGround()

  const setGround = useCallback(() => updateWorld({ground: !world.ground}), [world.ground])
  const setBounds = useCallback((key) => updateWorldRoom({visible: key === 'limited'}), [])
  const setEnvVisible = useCallback(() => updateWorldEnvironment({visible: !world.environment.visible}), [world.environment.visible])
  const setFogVisible = useCallback(() => updateWorldFog({visible: !world.fog.visible}), [world.fog.visible])

  const setFogNear = useCallback((near) => updateWorldFog({near}), [])
  const setFogFar = useCallback((far) => updateWorldFog({far}), [])

  const setRoomWidth = useCallback((width) => updateWorldRoom({width}), [])
  const setRoomHeight = useCallback((height) => updateWorldRoom({height}), [])
  const setRoomLength = useCallback((length) => updateWorldRoom({length}), [])

  const setEnvX = useCallback((x) => updateWorldEnvironment({x}), [])
  const setEnvY = useCallback((y) => updateWorldEnvironment({y}), [])
  const setEnvZ = useCallback((z) => updateWorldEnvironment({z}), [])

  const setEnvScale = useCallback((scale) => updateWorldEnvironment({scale}), [])
  const setEnvRotation = useCallback((rotation) => updateWorldEnvironment({rotation: _Math.radToDeg(rotation)}), [])
  const setEnvFile = useCallback((event) => {
    if (event.file) {
      updateWorldEnvironment({file: CopyFile(storyboarderFilePath, event.file, 'environment')})
    }
  }, [])
  const setGrayscale = useCallback(() => updateWorldEnvironment({grayscale: !world.environment.grayscale}), [world.environment.grayscale])

  const setAmbientIntensity = useCallback((intensity) => updateWorldEnvironment({intensity}), [])
  const setDirectionalIntensity = useCallback((intensityDirectional) => updateWorldEnvironment({intensityDirectional}), [])

  const setDirectionalRotation = useCallback((rotationDirectional) => updateWorldEnvironment({rotationDirectional: _Math.degToRad(rotationDirectional)}), [])
  const setDirectionalTilt = useCallback((tiltDirectional) => updateWorldEnvironment({tiltDirectional: _Math.degToRad(tiltDirectional)}), [])

  const setBackground = useCallback((backgroundColor) => updateWorld({backgroundColor}), [])
  const setShading = useCallback((shadingMode) => updateWorld({shadingMode}), [])

  const weatherObject = weatherVolumes[0]
  const weather = weatherKindOf(weatherObject)
  const setWeather = useCallback((key) => {
    const kind = WEATHER.find(w => w.key === key)
    undoGroupStart()
    if (key === 'none') {
      if (weatherVolumes.length) deleteObjects(weatherVolumes.map(o => o.id))
    } else if (weatherObject) {
      updateObject(weatherObject.id, { volumeImageAttachmentIds: kind.ids })
    } else {
      // a large volume around the live camera (on the floor, turned like the camera)
      const cam = activeCameraObject || { x: 0, y: 0, rotation: 0 }
      createObject({
        id: THREE.Math.generateUUID(),
        type: 'volume',
        name: 'Weather',
        weather: true,
        x: cam.x, y: cam.y, z: 0,
        width: 10, height: 5, depth: 10,
        rotation: cam.rotation || 0,
        visible: true,
        opacity: key === 'mist' ? 0.25 : 0.3,
        color: 0x777777,
        numberOfLayers: 4,
        distanceBetweenLayers: 1.5,
        volumeImageAttachmentIds: kind.ids
      })
    }
    undoGroupEnd()
  }, [weatherVolumes, weatherObject, activeCameraObject])

  const EnvironmentModelLabel = useMemo(() => (
      <span className="insp-label-help">
        <span>{t("shot-generator.inspector.inspected-world.file")}</span>
        <HelpButton
          url="https://github.com/wonderunit/storyboarder/wiki/Creating-custom-3D-Models-for-Shot-Generator"
          title={t("shot-generator.inspector.common.object-creation-help")}
        />
      </span>
  ), [])

  const m1 = v => (typeof v === 'number' ? v.toFixed(1) : v)
  const roomValue = world.room.visible
    ? `${m1(world.room.width)} × ${m1(world.room.length)} m`
    : 'Endless'
  const fogValue = world.fog.visible ? `${m1(world.fog.near != null ? world.fog.near : 0)}–${m1(world.fog.far)} m` : 'Off'
  const atmoValue = [world.fog.visible ? 'Fog' : null, weather !== 'none' ? WEATHER.find(w => w.key === weather).label : null].filter(Boolean).join(' + ') || 'Clear'
  const shadingLabel = (SHADING.find(s => s[0] === world.shadingMode) || [null, world.shadingMode])[1]

  return (
      <div className="insp insp-world">
        <InspHead name="World" type="Scene settings" icon="world"/>

        <FoldRow title="Room" storageKey="world.room" defaultOpen value={roomValue}>
          <Row label="Bounds">
            <Chips value={world.room.visible ? 'limited' : 'endless'} onChange={setBounds} items={[
              { key: 'limited', label: 'Limited', tip: 'Floor and walls end at the room size.' },
              { key: 'endless', label: 'Endless', tip: 'No walls, the ground runs to the horizon.' }
            ]}/>
          </Row>
          {world.room.visible && <>
            <NumberSlider label="Width" value={world.room.width} min={1.83} max={76.2} onSetValue={setRoomWidth} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
            <NumberSlider label="Depth" value={world.room.length} min={1.83} max={76.2} onSetValue={setRoomLength} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
            <NumberSlider label="Height" value={world.room.height} min={1.83} max={12.19} onSetValue={setRoomHeight} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
          </>}
        </FoldRow>

        <FoldRow title="Ground" storageKey="world.ground" defaultOpen
          value={world.room.visible ? 'follows room' : onOff(world.ground)}>
          <Row label="Tone">
            <Chips value={groundTone} onChange={setGroundTone} items={[
              { key: 'dark', label: 'Dark', tip: 'Dark floor, walls and background in the shot camera and free view. Save to Board stays light for printing.' },
              { key: 'light', label: 'Light', tip: 'Grey floor and walls, lit like the scene. Same look as the saved board.' }
            ]}/>
          </Row>
          {!world.room.visible && (
            <Checkbox label="Show ground" checked={world.ground} onClick={setGround}/>
          )}
          <div className="world-hint">
            {world.room.visible
              ? 'The room floor is the ground. Grid: 1 m lines, stronger every 5 m, as in the top view. Save to Board always uses Light.'
              : 'Grid: 1 m lines, stronger every 5 m, as in the top view. Save to Board always uses Light.'}
          </div>
        </FoldRow>

        <FoldRow title="Atmosphere" storageKey="world.atmosphere" defaultOpen value={atmoValue}>
          <Checkbox label="Fog" checked={world.fog.visible} onClick={setFogVisible}/>
          {world.fog.visible && <>
            <NumberSlider label="Starts at" value={world.fog.near != null ? world.fog.near : 0} min={0} max={100} step={0.1} onSetValue={setFogNear} textFormatter={ textFormatters.imperialToMetric }/>
            <NumberSlider label="Full at" value={world.fog.far} min={1} max={500} step={0.1} onSetValue={setFogFar} textFormatter={ textFormatters.imperialToMetric }/>
            <Row label="Color"><span className="world-note">same as background</span></Row>
            <div className="world-hint">Visible in the shot camera, free view and Save to Board. The top view stays clear.</div>
          </>}
          <Row label="Weather">
            <Chips value={weather} onChange={setWeather} items={WEATHER}/>
          </Row>
        </FoldRow>

        <FoldRow title="Background" storageKey="world.background" value={hex(world.backgroundColor)}>
          <Row label="Color">
            <BackgroundField value={world.backgroundColor} onChange={setBackground}/>
          </Row>
        </FoldRow>

        <FoldRow title="Shading" storageKey="world.shading" defaultOpen value={shadingLabel}>
          <Row label="Mode">
            <Chips value={world.shadingMode} onChange={setShading}
              items={SHADING.map(([key, label, tip]) => ({ key, label, tip }))}/>
          </Row>
          <div className="world-hint">{world.shadingMode === ShadingType.Depth
            ? 'Depth: near is light, far fades to black, in the shot camera, free view and Save to Board. The top view stays a clear plan.'
            : 'All views use this mode: shot camera, free view, top view and Save to Board.'}</div>
        </FoldRow>

        <FoldRow title="Set model" storageKey="world.set" value={world.environment.file ? onOff(world.environment.visible) : 'None'}>
          <FileInput
            onChange={setEnvFile}
            label={EnvironmentModelLabel}
            value={world.environment.file && path.basename(world.environment.file)}
          />
          {world.environment.file && <>
            <Checkbox label="Show model" checked={world.environment.visible} onClick={setEnvVisible}/>
            <Checkbox label="Gray (ignore model colors)" checked={world.environment.grayscale} onClick={setGrayscale}/>
            <NumberSlider label="X" value={world.environment.x} min={-30} max={30} onSetValue={setEnvX} textFormatter={ textFormatters.imperialToMetric }/>
            <NumberSlider label="Y" value={world.environment.y} min={-30} max={30} onSetValue={setEnvY} textFormatter={ textFormatters.imperialToMetric }/>
            <NumberSlider label="Z" value={world.environment.z} min={-30} max={30} onSetValue={setEnvZ} textFormatter={ textFormatters.imperialToMetric }/>
            <NumberSlider label={t("shot-generator.inspector.common.scale")} value={world.environment.scale} min={0.001} max={2} onSetValue={setEnvScale} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
            <NumberSlider
                label={t("shot-generator.inspector.common.rotation")}
                value={_Math.degToRad(world.environment.rotation)}
                min={-180}
                max={180}
                step={1}
                onSetValue={setEnvRotation}
                formatter={formatters.degrees}
                transform={transforms.degrees}
            />
          </>}
        </FoldRow>

        {/* Light gets its own package later; the old sliders stay usable here, folded and dimmed */}
        <div className="world-later">
          <FoldRow title="Light" storageKey="world.light" value="coming later">
            <NumberSlider label="Fill" value={world.ambient.intensity} min={0} max={1} onSetValue={setAmbientIntensity}/>
            <NumberSlider label="Sun" value={world.directional.intensity} min={0} max={1} onSetValue={setDirectionalIntensity}/>
            <NumberSlider
                label="Sun turn"
                value={_Math.radToDeg(world.directional.rotation)}
                min={-180}
                max={180}
                step={1}
                onSetValue={setDirectionalRotation}
                formatter={formatters.degrees}
                transform={transforms.degrees}
            />
            <NumberSlider
                label="Sun tilt"
                value={_Math.radToDeg(world.directional.tilt)}
                min={-180}
                max={180}
                step={1}
                onSetValue={setDirectionalTilt}
                formatter={formatters.degrees}
                transform={transforms.degrees}
            />
          </FoldRow>
        </div>
      </div>
  )
})

const getWorldM = deepEqualSelector([getWorld], world => world)
const getWeatherVolumesM = deepEqualSelector([getSceneObjects], objs =>
  Object.values(objs).filter(o => o.type === 'volume' && o.weather)
)
const getActiveCameraObjectM = deepEqualSelector([getSceneObjects, getActiveCamera], (objs, id) => {
  const c = objs[id]
  return c ? { x: c.x, y: c.y, rotation: c.rotation } : null
})

const mapStateToProps = (state) => ({
  world: getWorldM(state),
  weatherVolumes: getWeatherVolumesM(state),
  activeCameraObject: getActiveCameraObjectM(state),
  storyboarderFilePath: state.meta.storyboarderFilePath
})

const mapDispatchToProps = {
  selectObject, deleteObjects, updateObject, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog,
  createObject, undoGroupStart, undoGroupEnd
}

export default connect(mapStateToProps, mapDispatchToProps)(InspectedWorld)
