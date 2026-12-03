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
  updateWorldWeather,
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
import { reachOf, hazeColorOf } from '../../utils/haze'
import { useTranslation } from 'react-i18next'

// World = scene settings in one place: Room, Ground, Atmosphere (fog + weather), Background, Shading, Set model, Light.
// The scene tree on the left keeps its name "Scene"; this inspector shows when nothing is selected.

const onOff = v => v ? 'On' : 'Off'
const hex = n => '#' + ('000000' + (n >>> 0).toString(16)).slice(-6).toUpperCase()

// Atmosphere (Teil 6): haze is fog on the scene (utils/haze.js), weather is a particle system around
// the rendering camera (components/Three/Atmosphere.js). Both live in world.fog / world.weather.
const HAZE = [
  { key: 'off', label: 'Off', tip: 'Clear air.' },
  { key: 'haze', label: 'Haze', tip: 'Even haze in the whole room, like a hazer on set. Far things fade, light-coloured air.' },
  { key: 'mist', label: 'Mist', tip: 'Outdoor mist: thick near the ground, thinner above, with soft drifting layers.' }
]
const WEATHER = [
  { key: 'none', label: 'None', tip: 'No weather.' },
  { key: 'rain', label: 'Rain', tip: 'Falling rain streaks around the camera, seen from every direction.' },
  { key: 'snow', label: 'Snow', tip: 'Slowly falling snowflakes around the camera.' },
  { key: 'dust', label: 'Dust', tip: 'Fine dust floating in the air, close to the camera.' }
]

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

// haze colour: Auto (follows the kind) or an own colour
const HazeColorField = ({ fog, onChange }) => {
  const auto = fog.color == null
  return (
    <span className="world-color">
      <a href="#" className={'sg-chip world-auto' + (auto ? ' sg-chip--active' : '')}
        {...tipProps('Auto', 'Neutral light grey, a little cooler for mist.')}
        onClick={e => { e.preventDefault(); onChange(null) }}>Auto</a>
      {auto
        ? <input type="color" className="world-color__swatch" value={hex(hazeColorOf(fog)).toLowerCase()}
            onChange={e => onChange(parseInt(e.target.value.slice(1), 16))}/>
        : <BackgroundField value={fog.color} onChange={onChange}/>}
    </span>
  )
}

const InspectedWorld = React.memo(({
  updateObject, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog, updateWorldWeather,
  world, storyboarderFilePath
}) => {
  const { t } = useTranslation()
  const groundTone = useGround()

  const setGround = useCallback(() => updateWorld({ground: !world.ground}), [world.ground])
  const setBounds = useCallback((key) => updateWorldRoom({visible: key === 'limited'}), [])
  const setEnvVisible = useCallback(() => updateWorldEnvironment({visible: !world.environment.visible}), [world.environment.visible])
  const fog = world.fog
  const weather = world.weather || { kind: 'none', amount: 0.5, wind: 0.15 }
  const hazeKind = fog.visible ? (fog.kind || 'haze') : 'off'
  const setHazeKind = useCallback((key) => updateWorldFog(key === 'off' ? {visible: false} : {visible: true, kind: key}), [])
  const setFogDensity = useCallback((v) => updateWorldFog({density: Math.round(v) / 100}), [])
  const setFogNear = useCallback((near) => updateWorldFog({near}), [])
  const setFogHeight = useCallback((height) => updateWorldFog({height}), [])
  const setFogColor = useCallback((color) => updateWorldFog({color}), [])
  const setWeatherKind = useCallback((kind) => updateWorldWeather({kind}), [])
  const setWeatherAmount = useCallback((v) => updateWorldWeather({amount: Math.round(v) / 100}), [])
  const setWeatherWind = useCallback((v) => updateWorldWeather({wind: Math.round(v) / 100}), [])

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

  const EnvironmentModelLabel = useMemo(() => (
      <span className="insp-label-help">
        <span>{t("shot-generator.inspector.inspected-world.file")}</span>
        <HelpButton
          url="https://github.com/wonderunit/storyboarder/wiki/Creating-custom-3D-Models-for-Shot-Generator"
          title={t("shot-generator.inspector.common.object-creation-help")}
        />
      </span>
  ), [])

  // at most one decimal, no trailing ".0": "10.0" read like "100" in the small header font
  const m1 = v => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : v)
  const roomValue = world.room.visible
    ? `${m1(world.room.width)} × ${m1(world.room.length)} m`
    : 'Endless'
  const pct = v => Math.round((v != null ? v : 0) * 100)
  const weatherItem = WEATHER.find(w => w.key === weather.kind)
  const atmoValue = [
    fog.visible ? `${HAZE.find(h => h.key === hazeKind).label} ${pct(fog.density)}%` : null,
    weather.kind !== 'none' && weatherItem ? weatherItem.label : null
  ].filter(Boolean).join(' + ') || 'Clear'
  const reach = reachOf(fog.density)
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
          <div data-i18n-ctx="tone" style={{ display: 'contents' }}>
          <Row label="Tone">
            <Chips value={groundTone} onChange={setGroundTone} items={[
              { key: 'dark', label: 'Dark', tip: 'Dark floor, walls and background in the shot camera and free view. Save to Board stays light for printing.' },
              { key: 'light', label: 'Light', tip: 'Grey floor and walls, lit like the scene. Same look as the saved board.' }
            ]}/>
          </Row>
          </div>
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
          <Row label="Haze">
            <Chips value={hazeKind} onChange={setHazeKind} items={HAZE}/>
          </Row>
          {fog.visible && <div className="world-sub">
            <NumberSlider label="Density" value={pct(fog.density)} min={0} max={100} step={1}
              onSetValue={setFogDensity} formatter={formatters.percent}/>
            <NumberSlider label="Clear zone" value={fog.near != null ? fog.near : 0} min={0} max={20} step={0.1}
              onSetValue={setFogNear} textFormatter={ textFormatters.imperialToMetric }/>
            {hazeKind === 'mist' &&
              <NumberSlider label="Layer height" value={fog.height || 2.5} min={0.5} max={12} step={0.1}
                onSetValue={setFogHeight} textFormatter={ textFormatters.imperialToMetric }/>}
            <Row label="Color"><HazeColorField fog={fog} onChange={setFogColor}/></Row>
            <div className="world-hint">
              {`Things ${reach < 20 ? reach.toFixed(1) : Math.round(reach)} m behind the clear zone are almost gone. `}
              {hazeKind === 'mist' ? 'Thick on the ground, thinner above the layer height. ' : ''}
              Shot camera, free view and Save to Board; the top view stays clear.
            </div>
          </div>}
          <Row label="Weather">
            <Chips value={weather.kind} onChange={setWeatherKind} items={WEATHER}/>
          </Row>
          {weather.kind !== 'none' && <div className="world-sub">
            <NumberSlider label={weather.kind === 'rain' ? 'Intensity' : 'Amount'} value={pct(weather.amount)} min={0} max={100} step={1}
              onSetValue={setWeatherAmount} formatter={formatters.percent}/>
            <NumberSlider label="Wind" value={pct(weather.wind)} min={0} max={100} step={1}
              onSetValue={setWeatherWind} formatter={formatters.percent}/>
            <div className="world-hint">Moves around whichever camera looks, so it is there from every direction. Not lit by the lights yet.</div>
          </div>}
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

const mapStateToProps = (state) => ({
  world: getWorldM(state),
  storyboarderFilePath: state.meta.storyboarderFilePath
})

const mapDispatchToProps = {
  selectObject, updateObject, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog, updateWorldWeather
}

export default connect(mapStateToProps, mapDispatchToProps)(InspectedWorld)
