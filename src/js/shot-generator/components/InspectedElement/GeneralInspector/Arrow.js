import React, {useCallback} from 'react'
import {Math as _Math} from 'three'

import {formatters, NumberSlider, transforms, textFormatters} from '../../NumberSlider'
import Checkbox from '../../Checkbox'
import { useTranslation } from 'react-i18next'

const ArrowInspector = React.memo(({updateObject, sceneObject}) => {
  const {id, ...props} = sceneObject
  const { t } = useTranslation()
  const setX = useCallback((x) => updateObject(id, {x}), [])
  const setY = useCallback((y) => updateObject(id, {y}), [])
  const setZ = useCallback((z) => updateObject(id, {z}), [])
  const setRotation = useCallback((y) => updateObject(id, { rotation: {x: 0, y: _Math.degToRad(y), z: 0} }), [])

  const setWidth = useCallback((width) => updateObject(id, {width}), [])
  const setHeadLength = useCallback((headLength) => updateObject(id, {headLength}), [])
  const setFacing = useCallback((facing) => updateObject(id, {facing}), [])

  const setVisibleToCam = useCallback(() => updateObject(id, {visibleToCam: !props.visibleToCam}), [props.visibleToCam])

  return (
    <React.Fragment>
      <NumberSlider label="X" value={props.x} min={-30} max={30} onSetValue={setX} textFormatter={ textFormatters.imperialToMetric }/>
      <NumberSlider label="Y" value={props.y} min={-30} max={30} onSetValue={setY} textFormatter={ textFormatters.imperialToMetric }/>
      <NumberSlider label="Z" value={props.z} min={-30} max={30} onSetValue={setZ} textFormatter={ textFormatters.imperialToMetric }/>

      <NumberSlider
        label={t("shot-generator.inspector.common.rotation", "Rotation")}
        value={_Math.radToDeg(props.rotation.y)}
        min={-180}
        max={180}
        step={1}
        onSetValue={setRotation}
        transform={transforms.degrees}
        formatter={formatters.degrees}
      />

      <NumberSlider label={t("shot-generator.inspector.arrow.width", "Width")} value={props.width} min={0.05} max={1.5} onSetValue={setWidth}/>
      <NumberSlider label={t("shot-generator.inspector.arrow.head-length", "Head length")} value={props.headLength} min={0.1} max={2} onSetValue={setHeadLength}/>
      <NumberSlider label={t("shot-generator.inspector.arrow.facing", "Face camera")} value={props.facing} min={0} max={1} onSetValue={setFacing}/>

      <Checkbox
        label={t("shot-generator.inspector.arrow.visible-to-camera", "Show in board")}
        checked={props.visibleToCam}
        onClick={setVisibleToCam}
      />
    </React.Fragment>
  )
})

export default ArrowInspector
