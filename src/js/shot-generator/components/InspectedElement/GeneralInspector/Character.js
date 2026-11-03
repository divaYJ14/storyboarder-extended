import { ipcRenderer } from 'electron'
import React, {useCallback, useMemo} from 'react'
import { useSelector } from 'react-redux'
import {Math as _Math} from 'three'
import path from 'path'
import {formatters, NumberSlider, transforms, textFormatters, textConstraints} from '../../NumberSlider'
import ColorSelect from '../../ColorSelect'
import {initialState} from '../../../../shared/reducers/shot-generator'
import CharacterPresetEditor from '../CharacterPresetEditor'
import BoneInspector from '../BoneInspector'
import PosePresetsInspector from '../PosePresetsInspector/index'
import EmotionInspector from '../EmotionInspector/index'
import HandInspector from '../HandInspector/HandPresetsEditor/index'
import ModelInspector from '../ModelInspector/index'
import AttachableInspector from '../AttachableInspector/index'
import HairInspector from '../HairInspector/index'
import { currentPoseId } from '../../../utils/currentPose'
import { Section, Fold, Btn } from '../../InspectorKit'
import ModelLoader from '../../../../services/model-loader'
import { useTranslation } from 'react-i18next'
const MORPH_TARGET_LABELS = {
  'mesomorphic': 'muscular',
  'ectomorphic': 'skinny',
  'endomorphic': 'obese',
}
const MORPH_SHORT = { mesomorphic: 'Muscular', ectomorphic: 'Skinny', endomorphic: 'Obese' }

const CHARACTER_HEIGHT_RANGE = {
  character: { min: 1.4732, max: 2.1336 },
  child: { min: 1.003, max: 1.384 },
  baby: { min: 0.492, max: 0.94 }
}
const feetAndInchesAsString = (feet, inches) => `${feet}′${inches}″`

const metersAsFeetAndInches = meters => {
  let heightInInches = meters * 39.3701
  let heightFeet = Math.floor(heightInInches / 12)
  let heightInches = Math.floor(heightInInches % 12)
  return [heightFeet, heightInches]
}

// Bibliotheken (Pose, Emotion, Modell ...) haben eine feste Hoehe, ihre Listen scrollen darin
const Lib = ({ children, tall }) => <div className={'insp-lib' + (tall ? ' insp-lib--tall' : '')}>{children}</div>

const modelName = model => model ? path.basename(model, path.extname(model)) : ''

const CharacterInspector = React.memo(({updateObject, sceneObject, selectedBone, updateCharacterSkeleton}) => {
  const {id, ...props} = sceneObject
  const { t } = useTranslation()
  const poseName = useSelector(state => { const p = state.presets.poses[currentPoseId(sceneObject, state.presets.poses)]; return p && p.name })
  const emotionName = useSelector(state => { const p = state.presets.emotions[props.emotionPresetId]; return p && p.name })
  const handName = useSelector(state => { const p = state.presets.handPoses && state.presets.handPoses[props.handPosePresetId]; return p && p.name })
  const attachableCount = useSelector(state => Object.values(state.undoable.present.sceneObjects).filter(o => o.type === 'attachable' && o.attachToId === id && o.attachableType !== 'hair').length)
  const hairCount = useSelector(state => Object.values(state.undoable.present.sceneObjects).filter(o => o.type === 'attachable' && o.attachToId === id && o.attachableType === 'hair').length)

  const setX = useCallback((x) => updateObject(id, {x}), [])
  const setY = useCallback((y) => updateObject(id, {y}), [])
  const setZ = useCallback((z) => updateObject(id, {z}), [])

  const setRotation = useCallback((x) => updateObject(id, {rotation: _Math.degToRad(x)}), [])
  const setHeight = useCallback((height) => updateObject(id, {height}), [])
  const setHeadScale = useCallback((value) => updateObject(id, {headScale: (value / 100)}), [])

  const setTintColor = useCallback((tintColor) => updateObject(id, {tintColor}), [])

  const validTargets = initialState.models[props.model] && initialState.models[props.model].validMorphTargets
  const validTargetsExist = (validTargets && Object.values(validTargets).length !== 0)
  const isCustom = ModelLoader.isCustomModel(sceneObject.model)

  const heightRange =
  sceneObject.type == 'character' && !isCustom
    ? ['adult', 'teen'].some(el => sceneObject.model.includes(el))
      ? CHARACTER_HEIGHT_RANGE['character']
      : CHARACTER_HEIGHT_RANGE[sceneObject.model]
    : undefined

  const objectTargets = validTargetsExist
    ? Object.entries(props.morphTargets).filter(m => validTargets.includes(m[0]))
    : []
  const morphSummary = objectTargets.filter(([, v]) => v > 0).map(([k, v]) => `${MORPH_SHORT[k] || k} ${Math.round(v * 100)}%`).join(', ') || 'None'

  const morphFields = useMemo(() => objectTargets.map(([key, value]) => (
    <NumberSlider
      label={t(`shot-generator.inspector.character.${MORPH_TARGET_LABELS[key]}`)}
      value={value * 100}
      min={0} max={100} step={1}
      onSetValue={(value) => updateObject(id, { morphTargets: { [key]: value / 100 } })}
      formatter={formatters.percent}
      key={key}
    />
  )), [props.morphTargets, props.model, t])

  const heightText = isCustom ? props.height.toFixed(2) + ' m' : feetAndInchesAsString(...metersAsFeetAndInches(props.height))
  const r2 = n => (Math.round(n * 100) / 100).toFixed(2)
  const boneName = selectedBone ? ((Object.values(sceneObject.skeleton).find(b => b.id === selectedBone) || {}).name || '') : ''

  return (
    <React.Fragment>
      {/* Absicht zuerst: Pose und Emotion aus der Bibliothek */}
      <Fold strong storageKey="char.pose" defaultOpen title="Pose" value={poseName || 'Custom'}>
        <Lib tall><PosePresetsInspector/></Lib>
      </Fold>
      <Fold strong storageKey="char.emotion" title="Emotion" value={emotionName || 'None'}>
        <Lib><EmotionInspector/></Lib>
      </Fold>

      <Section title="Character" value={heightText}>
        <CharacterPresetEditor t={t}/>
        {isCustom
          ? <NumberSlider
              label={t("shot-generator.inspector.common.scale")}
              min={ 0.3 }
              max={ 3.05 }
              step={ 0.0254 }
              value={ sceneObject.height }
              onSetValue={ setHeight }
              textFormatter={ textFormatters.imperialToMetric }
              textConstraint={ textConstraints.sizeConstraint }
            />
          : <NumberSlider
              label={t("shot-generator.inspector.common.height")}
              value={props.height}
              min={ (heightRange || { min: 1 }).min }
              max={ (heightRange || { max: 2.2 }).max }
              step={ 0.0254 }
              onSetValue={setHeight}
              formatter={ () => heightText }
              textFormatter={ textFormatters.imperialToMetric }
            />
        }
        {isCustom || <NumberSlider
          label={t("shot-generator.inspector.character.head")}
          value={props.headScale * 100}
          min={80} max={120} step={1}
          formatter={formatters.percent}
          onSetValue={setHeadScale}
        />}
        {isCustom || <ColorSelect
          label={t("shot-generator.inspector.common.tint-color")}
          value={props.tintColor}
          onSetValue={setTintColor}
        />}
      </Section>

      {/* Eingeklappt: Zahlen und seltener Gebrauchtes, aktueller Wert in der Zeile */}
      <Fold title="Model" value={modelName(props.model)}>
        <Lib tall><ModelInspector/></Lib>
      </Fold>
      {validTargetsExist && <Fold title="Morphs" value={morphSummary}>
        {morphFields}
      </Fold>}
      <Fold title="Position / Rotation" value={`${r2(props.x)}, ${r2(props.y)}, ${r2(props.z)} · ${Math.round(_Math.radToDeg(props.rotation))}°`}>
        <NumberSlider label="X" value={props.x} min={-30} max={30} onSetValue={setX} textFormatter={ textFormatters.imperialToMetric }/>
        <NumberSlider label="Y" value={props.y} min={-30} max={30} onSetValue={setY} textFormatter={ textFormatters.imperialToMetric }/>
        <NumberSlider label="Z" value={props.z} min={-30} max={30} onSetValue={setZ} textFormatter={ textFormatters.imperialToMetric }/>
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
        <Btn onClick={() => ipcRenderer.send('shot-generator:object:drops')}>{t("shot-generator.inspector.character.drop-character")}</Btn>
      </Fold>
      <Fold key={selectedBone ? 'bone' : 'nobone'} defaultOpen={!!selectedBone} title="Joints" value={selectedBone ? (boneName || 'Selected') : 'None selected'}>
        {selectedBone
          ? <BoneInspector selectedBone={ selectedBone } sceneObject={ sceneObject } updateCharacterSkeleton={ updateCharacterSkeleton }/>
          : <div className="cam-hint">Click a joint on the figure in the viewport to edit its rotation.</div>}
      </Fold>
      <Fold title="Hand poses" value={handName || 'None'}>
        <Lib tall><HandInspector/></Lib>
      </Fold>
      <Fold title="Attachables" value={attachableCount ? String(attachableCount) : 'None'}>
        <Lib tall><AttachableInspector/></Lib>
      </Fold>
      <Fold title="Hair" value={hairCount ? String(hairCount) : 'None'}>
        <Lib tall><HairInspector/></Lib>
      </Fold>
    </React.Fragment>
  )
})

export default CharacterInspector
