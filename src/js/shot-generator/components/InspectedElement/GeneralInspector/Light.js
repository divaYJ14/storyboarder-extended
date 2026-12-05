import React, {useCallback} from 'react'
import {Math as _Math} from 'three'
import {formatters, NumberSlider, transforms} from '../../NumberSlider'
import { Section, Fold, XYZ, posValue } from '../../InspectorKit'
import { useTranslation } from 'react-i18next'
const LightInspector = React.memo(({updateObject, sceneObject}) => {
  const {id, ...props} = sceneObject
  const { t } = useTranslation()

  const setIntensity = useCallback((intensity) => updateObject(id, {intensity}), [])
  const setDistance = useCallback((distance) => updateObject(id, {distance}), [])
  const setPenumbra = useCallback((penumbra) => updateObject(id, {penumbra}), [])
  const setDecay = useCallback((decay) => updateObject(id, {decay}), [])

  const setAngle = useCallback((angle) => updateObject(id, {angle: _Math.degToRad(angle)}), [])
  const setRotation = useCallback((value) => updateObject(id, {rotation: _Math.degToRad(value)}), [])
  const setTilt = useCallback((value) => updateObject(id, {tilt: _Math.degToRad(value)}), [])

  return (
    <React.Fragment>
      <Section title="Light" value={`Intensity ${props.intensity.toFixed(2)}`}>
        <NumberSlider label={t("shot-generator.inspector.common.intensity")} tip="How bright the light is." value={props.intensity} min={0.025} max={1} onSetValue={setIntensity}/>
        <NumberSlider
          label={t("shot-generator.inspector.light.angle")}
          tip="How wide the cone of light is."
          value={_Math.radToDeg(props.angle)}
          min={1}
          max={90}
          step={1}
          onSetValue={setAngle}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
        <NumberSlider label={t("shot-generator.inspector.common.distance")} tip="How far the light reaches." value={props.distance} min={0.025} max={100} onSetValue={setDistance}/>
        <NumberSlider label={t("shot-generator.inspector.light.penumbra")} tip="How soft the edge of the light cone is." value={props.penumbra} min={0} max={1} onSetValue={setPenumbra}/>
        <NumberSlider label={t("shot-generator.inspector.light.decay")} tip="How fast the light gets weaker with distance." value={props.decay} min={1} max={2} onSetValue={setDecay}/>
      </Section>

      <Fold title="Position / Rotation" value={`${posValue(props)} · ${Math.round(_Math.radToDeg(props.rotation))}°, ${Math.round(_Math.radToDeg(props.tilt))}°`}>
        <XYZ sceneObject={sceneObject} updateObject={updateObject}/>
        <NumberSlider
          label={t("shot-generator.inspector.common.rotation")}
          value={_Math.radToDeg(props.rotation)}
          min={-180}
          max={180}
          step={1}
          onSetValue={setRotation}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
        <NumberSlider
          label={t("shot-generator.inspector.common.tilt")}
          value={_Math.radToDeg(props.tilt)}
          min={-90}
          max={90}
          step={1}
          onSetValue={setTilt}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
      </Fold>
    </React.Fragment>
  )
})

export default LightInspector
