import React, {useCallback} from 'react'
import {Math as _Math} from 'three'

import {formatters, NumberSlider, transforms, textFormatters} from '../../NumberSlider'
import Checkbox from '../../Checkbox'
import { Section, Fold, Btn, XYZ, posValue } from '../../InspectorKit'
import { useTranslation } from 'react-i18next'
import { ARROW_PRESETS, ARROW_COLORS, presetValues } from '../../../utils/arrowPresets'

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

  // Change type: shape and look of the preset, position/rotation stay
  const setPreset = useCallback((key) => updateObject(id, presetValues(key)), [])
  const setColor = useCallback((c) => updateObject(id, {color: c.color, outlineColor: c.outlineColor}), [])

  const addPoint = useCallback(() => {
    const pts = props.points, a = pts[pts.length - 2], b = pts[pts.length - 1]
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    const len = Math.hypot(dx, dy, dz) || 1
    updateObject(id, { points: [...pts, { x: b.x + dx / len * 0.8, y: b.y + dy / len * 0.8, z: b.z + dz / len * 0.8 }] })
  }, [props.points])
  const removePoint = useCallback(() => {
    if (props.points.length > 2) updateObject(id, { points: props.points.slice(0, -1) })
  }, [props.points])

  const presetGroup = kind => (
    <div className="arrow-inspector__chips">
      {Object.entries(ARROW_PRESETS).filter(([, p]) => p.kind === kind).map(([key, p]) => (
        <a href="#" key={key}
           className={'arrow-inspector__chip' + (props.preset === key ? ' active' : '')}
           onClick={e => { e.preventDefault(); setPreset(key) }}>{p.label}</a>
      ))}
    </div>
  )

  const presetLabel = (ARROW_PRESETS[props.preset] || {}).label || 'Custom'
  return (
    <React.Fragment>
      <Section title="Arrow" value={presetLabel}>
        <div className="insp-sub">{t("shot-generator.inspector.arrow.figure", "Character moves")}</div>
        {presetGroup('figure')}
        {/* Show camera presets only for old arrows; new camera moves = Camera move on the board */}
        {props.kind === 'camera' && <div className="insp-sub">{t("shot-generator.inspector.arrow.camera", "Camera moves")}</div>}
        {props.kind === 'camera' && presetGroup('camera')}
        <div className="insp-sub">{t("shot-generator.inspector.arrow.color", "Color")}</div>
        <div className="arrow-inspector__swatches">
          {ARROW_COLORS.map(c => (
            <a href="#" key={c.color}
               className={'arrow-inspector__swatch' + (props.color === c.color ? ' active' : '')}
               style={{ background: c.color }}
               onClick={e => { e.preventDefault(); setColor(c) }}/>
          ))}
        </div>
        <Checkbox
          label={t("shot-generator.inspector.arrow.visible-to-camera", "Show in board")}
          checked={props.visibleToCam}
          onClick={setVisibleToCam}
        />
      </Section>

      <Fold title="Shape" value={`Width ${props.width.toFixed(2)} \u00b7 ${props.points.length} points`}>
        <NumberSlider label={t("shot-generator.inspector.arrow.width", "Width")} value={props.width} min={0.05} max={1.5} onSetValue={setWidth}/>
        <NumberSlider label={t("shot-generator.inspector.arrow.facing", "Face camera")} tip="How much the arrow turns its flat side to the camera." value={props.facing} min={0} max={1} onSetValue={setFacing}/>
        <NumberSlider label={t("shot-generator.inspector.arrow.head-length", "Head length")} value={props.headLength} min={0.1} max={2} onSetValue={setHeadLength}/>
        <div className="insp-sub">{t("shot-generator.inspector.arrow.points", "Points")} ({props.points.length})</div>
        <div className="insp-btns">
          <Btn onClick={addPoint}>+ {t("shot-generator.inspector.arrow.add-point", "Add point")}</Btn>
          <Btn disabled={props.points.length <= 2} onClick={removePoint}>{t("shot-generator.inspector.arrow.remove-point", "Remove last")}</Btn>
        </div>
        <div className="cam-hint">{t("shot-generator.inspector.arrow.hint", "Drag the purple points in the viewport. Drag = left/right/up/down, hold Shift = forward/back.")}</div>
      </Fold>

      <Fold title="Position / Rotation" value={`${posValue(props)} \u00b7 ${Math.round(_Math.radToDeg(props.rotation.y))}\u00b0`}>
        <XYZ sceneObject={sceneObject} updateObject={updateObject}/>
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
      </Fold>
    </React.Fragment>
  )
})

export default ArrowInspector
