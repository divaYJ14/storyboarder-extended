import React, {useCallback, useMemo} from 'react'
import {Math as _Math} from 'three'

import {connect} from 'react-redux'
import path from 'path'

import HelpButton from './../HelpButton'
import Checkbox from './../Checkbox'
import FileInput from './../FileInput'
import GuidesInspector from './../GuidesInspector'
import { InspHead, Section, Fold } from './../InspectorKit'

import {NumberSlider, formatters, transforms, textFormatters, textConstraints} from './../NumberSlider'

import {
  updateWorldRoom,
  updateWorldEnvironment,
  updateWorldFog,
  getWorld,

  selectObject, deleteObjects, updateObject, updateWorld
} from './../../../shared/reducers/shot-generator'

import deepEqualSelector from './../../../utils/deepEqualSelector'
import CopyFile from '../../utils/CopyFile'
import { useTranslation } from 'react-i18next'

const onOff = v => v ? 'On' : 'Off'

const InspectedWorld = React.memo(({updateObject, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog, world, guides, storyboarderFilePath}) => {
  const { t } = useTranslation()
  const setGround = useCallback(() => updateWorld({ground: !world.ground}), [world.ground])
  const setRoomVisible = useCallback(() => updateWorldRoom({visible: !world.room.visible}), [world.room.visible])
  const setEnvVisible = useCallback(() => updateWorldEnvironment({visible: !world.environment.visible}), [world.environment.visible])
  const setFogVisible = useCallback(() => updateWorldFog({visible: !world.fog.visible}), [world.fog.visible])

  const setFogDistance = useCallback((far) => updateWorldFog({far}), [])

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

  const setBackground = useCallback((value) => {
    // value is 0..1, scale to component value of 0x00...0xFF (0...255)
    let c = 0xFF * value
    // monochrome
    let backgroundColor = (c << 16) | (c << 8) | c
    updateWorld({backgroundColor})
  }, [])

  const EnvironmentModelLabel = useMemo(() => (
      <span className="insp-label-help">
        <span>{t("shot-generator.inspector.inspected-world.file")}</span>
        <HelpButton
          url="https://github.com/wonderunit/storyboarder/wiki/Creating-custom-3D-Models-for-Shot-Generator"
          title={t("shot-generator.inspector.common.object-creation-help")}
        />
      </span>
  ), [])

  const guideNames = [guides.center && 'Center', guides.thirds && 'Thirds', guides.eyeline && 'Eyeline'].filter(Boolean)
  const m = v => (typeof v === 'number' ? v.toFixed(1) : v)

  return (
      <div className="insp">
        <InspHead name="World" type="Scene settings"/>

        <Section title={t("shot-generator.inspector.inspected-world.scene")}>
          <Checkbox
              label={t("shot-generator.inspector.inspected-world.ground")}
              checked={world.ground}
              onClick={setGround}
              style={{opacity: world.room.visible ? 0.5 : 1}}
          />
          <NumberSlider
              label={t("shot-generator.inspector.inspected-world.bg-color")}
              value={world.backgroundColor / 0xFFFFFF}
              min={0}
              max={1}
              onSetValue={setBackground}
          />
          <div className="insp-row">
            <div className="insp-row__label">{t("shot-generator.inspector.inspected-world.shading-mode")}</div>
            <div className="insp-row__field insp-row__text">{world.shadingMode}</div>
          </div>
        </Section>

        <Fold title={t("shot-generator.inspector.inspected-world.room")} value={onOff(world.room.visible)}>
          <Checkbox label={t("shot-generator.inspector.common.visible")} checked={world.room.visible} onClick={setRoomVisible}/>
          <NumberSlider label={t("shot-generator.inspector.common.width")} value={world.room.width} min={1.83} max={76.2} onSetValue={setRoomWidth} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
          <NumberSlider label={t("shot-generator.inspector.common.length")} value={world.room.length} min={1.83} max={76.2} onSetValue={setRoomLength} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
          <NumberSlider label={t("shot-generator.inspector.common.height")} value={world.room.height} min={1.83} max={12.19} onSetValue={setRoomHeight} textFormatter={ textFormatters.imperialToMetric } textConstraint={ textConstraints.sizeConstraint }/>
        </Fold>

        <Fold title={t("shot-generator.inspector.inspected-world.environment")} value={onOff(world.environment.visible)}>
          <Checkbox label={t("shot-generator.inspector.common.visible")} checked={world.environment.visible} onClick={setEnvVisible}/>
          <Checkbox label={t("shot-generator.inspector.inspected-world.grayscale")}  checked={world.environment.grayscale} onClick={setGrayscale}/>
          <FileInput
            onChange={setEnvFile}
            label={EnvironmentModelLabel}
            value={world.environment.file && path.basename(world.environment.file)}
          />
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
        </Fold>

        <Fold title={t("shot-generator.inspector.inspected-world.ambient-light")} value={m(world.ambient.intensity)}>
          <NumberSlider label={t("shot-generator.inspector.common.intensity")} value={world.ambient.intensity} min={0} max={1} onSetValue={setAmbientIntensity}/>
        </Fold>

        <Fold title={t("shot-generator.inspector.inspected-world.directional-light")} value={m(world.directional.intensity)}>
          <NumberSlider label={t("shot-generator.inspector.common.intensity")} value={world.directional.intensity} min={0} max={1} onSetValue={setDirectionalIntensity}/>
          <NumberSlider
              label={t("shot-generator.inspector.common.rotation")}
              value={_Math.radToDeg(world.directional.rotation)}
              min={-180}
              max={180}
              step={1}
              onSetValue={setDirectionalRotation}
              formatter={formatters.degrees}
              transform={transforms.degrees}
          />
          <NumberSlider
              label={t("shot-generator.inspector.common.tilt")}
              value={_Math.radToDeg(world.directional.tilt)}
              min={-180}
              max={180}
              step={1}
              onSetValue={setDirectionalTilt}
              formatter={formatters.degrees}
              transform={transforms.degrees}
          />
        </Fold>

        <Fold title={t("shot-generator.inspector.inspected-world.fog")} value={onOff(world.fog.visible)}>
          <Checkbox label={t("shot-generator.inspector.common.visible")} checked={world.fog.visible} onClick={setFogVisible}/>
          <NumberSlider label={t("shot-generator.inspector.common.distance")} value={world.fog.far} min={10} max={500} step={1} onSetValue={setFogDistance}/>
        </Fold>

        <Fold title="Guides" value={guideNames.length ? guideNames.join(', ') : 'Off'}>
          <GuidesInspector/>
        </Fold>
      </div>
  )
})

const getWorldM = deepEqualSelector([getWorld], world => world)

const mapStateToProps = (state) => ({
  world: getWorldM(state),
  guides: state.workspace.guides,
  storyboarderFilePath: state.meta.storyboarderFilePath
})

const mapDispatchToProps = {
  selectObject, deleteObjects, updateObject, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog
}

export default connect(mapStateToProps, mapDispatchToProps)(InspectedWorld)
