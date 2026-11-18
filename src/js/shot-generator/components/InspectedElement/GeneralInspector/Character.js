import { ipcRenderer } from 'electron'
import React, {useCallback, useContext, useMemo, useState} from 'react'
import { useSelector, useDispatch } from 'react-redux'
import {Math as _Math} from 'three'
import path from 'path'
import fs from 'fs'
import {formatters, NumberSlider, transforms, textFormatters, textConstraints} from '../../NumberSlider'
import ColorSelect from '../../ColorSelect'
import {initialState, undoGroupStart as undoGroupStartAction, undoGroupEnd as undoGroupEndAction} from '../../../../shared/reducers/shot-generator'
import defaultPosePresets from '../../../../shared/reducers/shot-generator-presets/poses.json'
import systemEmotions from '../../../../shared/reducers/shot-generator-presets/emotions.json'
import FilepathsContext from '../../../contexts/filepaths'
import CharacterPresetEditor from '../CharacterPresetEditor'
import BoneInspector from '../BoneInspector'
import PosePresetsInspector from '../PosePresetsInspector/index'
import EmotionInspector from '../EmotionInspector/index'
import HandInspector from '../HandInspector/HandPresetsEditor/index'
import ModelInspector from '../ModelInspector/index'
import AttachableInspector from '../AttachableInspector/index'
import HairInspector from '../HairInspector/index'
import { currentPoseId } from '../../../utils/currentPose'
import { categoryOf } from '../../../utils/poseLibrary'
import { Section, Fold, Btn, Row } from '../../InspectorKit'
import Icon from '../../Icon'
import ModelLoader from '../../../../services/model-loader'
import { useTranslation } from 'react-i18next'
const remote = require('@electron/remote')

const MORPH_TARGET_LABELS = {
  'mesomorphic': 'muscular',
  'ectomorphic': 'skinny',
  'endomorphic': 'obese',
}
const MORPH_SHORT = { mesomorphic: 'Muscular', ectomorphic: 'Skinny', endomorphic: 'Obese' }

// Build as chips: sets the three morph targets (fine values under "Proportions")
const BUILDS = [
  { key: 'slim', label: 'Slim', morphs: { mesomorphic: 0, ectomorphic: 0.6, endomorphic: 0 } },
  { key: 'average', label: 'Average', morphs: { mesomorphic: 0, ectomorphic: 0, endomorphic: 0 } },
  { key: 'muscular', label: 'Muscular', morphs: { mesomorphic: 0.6, ectomorphic: 0, endomorphic: 0 } },
  { key: 'heavy', label: 'Heavy', morphs: { mesomorphic: 0, ectomorphic: 0, endomorphic: 0.6 } }
]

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

// Libraries (pose, emotion, model ...) have a fixed height, their lists scroll inside
const Lib = ({ children, tall }) => <div className={'insp-lib' + (tall ? ' insp-lib--tall' : '')}>{children}</div>

const modelName = model => model ? path.basename(model, path.extname(model)) : ''

// Pose: preview image (the library's thumbnail cache) + name + category; "Library" expands the library below
const poseThumb = id => id ? path.join(remote.app.getPath('userData'), 'presets', 'poses', `${id}.jpg`) : null
const readLibOpen = () => { try { return localStorage.getItem('sg.fold.char.poseLib') === '1' } catch (e) { return false } }
const writeLibOpen = o => { try { localStorage.setItem('sg.fold.char.poseLib', o ? '1' : '0') } catch (e) {} }

const PoseSection = ({ pose }) => {
  const [libOpen, setLibOpenState] = useState(readLibOpen)
  const toggle = () => { setLibOpenState(!libOpen); writeLibOpen(!libOpen) }
  const src = poseThumb(pose && pose.id)
  const hasThumb = !!src && fs.existsSync(src)
  const category = pose ? categoryOf(pose, !defaultPosePresets[pose.id]).label : ''
  return (
    <div className="cam-section insp-pose">
      <div className="cam-section-title">Pose</div>
      {/* Exactly one entry point: the whole card opens/closes the library */}
      <div className={'insp-pose__card' + (libOpen ? ' insp-pose__card--open' : '')} onClick={toggle}
        title={libOpen ? 'Close the pose library' : 'Open the pose library'}>
        <div className={'insp-pose__thumb' + (hasThumb ? '' : ' insp-pose__thumb--none')}>
          {hasThumb ? <img src={'file:///' + src.replace(/\\/g, '/')}/> : <Icon src="icon-toolbar-character"/>}
        </div>
        <div className="insp-pose__text">
          <div className="insp-pose__name">{pose ? pose.name : 'Custom'}</div>
          <div className="insp-pose__cat">{pose ? category : 'Joints edited by hand'}</div>
          <div className="insp-pose__open">{libOpen ? 'Close library ▾' : 'Pose library ▸'}</div>
        </div>
      </div>
      {libOpen && <Lib tall><PosePresetsInspector/></Lib>}
    </div>
  )
}

// Emotion as a face grid: preview image per emotion, selected one with accent frame, click again = none
const toFileUrl = p => 'file:///' + p.replace(/\\/g, '/')
const EmotionTiles = ({ emotions, activeId, onSelect }) => {
  const { getAssetPath, getUserPresetPath } = useContext(FilepathsContext)
  const thumb = id => systemEmotions[id]
    ? getAssetPath('emotion', `${id}-thumbnail.jpg`)
    : getUserPresetPath('emotions', `${id}-thumbnail.jpg`)
  const tile = (id, name) => {
    const active = (activeId || null) === id
    const src = id && thumb(id)
    return (
      <div key={id || 'none'} className={'insp-emo__tile' + (active ? ' insp-emo__tile--active' : '')}
        title={active && id ? 'Click again for no emotion' : name}
        onClick={() => onSelect(active ? undefined : (id || undefined))}>
        <div className="insp-emo__img">
          {src && fs.existsSync(src) ? <img src={toFileUrl(src)}/> : <span>–</span>}
        </div>
        <div className="insp-emo__name">{name}</div>
      </div>
    )
  }
  return (
    <div className="insp-emo__grid">
      {tile(null, 'None')}
      {emotions.map(e => tile(e.id, e.name))}
    </div>
  )
}

const CharacterInspector = React.memo(({updateObject, sceneObject, selectedBone, updateCharacterSkeleton}) => {
  const {id, ...props} = sceneObject
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const pose = useSelector(state => state.presets.poses[currentPoseId(sceneObject, state.presets.poses)])
  const emotionsMap = useSelector(state => state.presets.emotions)
  const emotionName = emotionsMap && emotionsMap[props.emotionPresetId] && emotionsMap[props.emotionPresetId].name
  const handName = useSelector(state => { const p = state.presets.handPoses && state.presets.handPoses[props.handPosePresetId]; return p && p.name })
  const attachableCount = useSelector(state => Object.values(state.undoable.present.sceneObjects).filter(o => o.type === 'attachable' && o.attachToId === id && o.attachableType !== 'hair').length)
  const hairCount = useSelector(state => Object.values(state.undoable.present.sceneObjects).filter(o => o.type === 'attachable' && o.attachToId === id && o.attachableType === 'hair').length)

  // Neutral first, then by priority
  const emotions = useMemo(() => Object.values(emotionsMap || {})
    .sort((a, b) => ((b.name === 'Neutral') - (a.name === 'Neutral')) || ((b.priority || 0) - (a.priority || 0))), [emotionsMap])

  const setX = useCallback((x) => updateObject(id, {x}), [])
  const setY = useCallback((y) => updateObject(id, {y}), [])
  const setZ = useCallback((z) => updateObject(id, {z}), [])

  const setRotation = useCallback((x) => updateObject(id, {rotation: _Math.degToRad(x)}), [])
  const setHeight = useCallback((height) => updateObject(id, {height}), [])
  const setHeadScale = useCallback((value) => updateObject(id, {headScale: (value / 100)}), [])

  const setTintColor = useCallback((tintColor) => updateObject(id, {tintColor}), [])

  // One click = one undo step
  const asOneStep = fn => { dispatch(undoGroupStartAction()); fn(); dispatch(undoGroupEndAction()) }
  const setEmotion = emotionPresetId => asOneStep(() => updateObject(id, { emotionPresetId }))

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
  const morphSummary = objectTargets.filter(([, v]) => v > 0).map(([k, v]) => `${MORPH_SHORT[k] || k} ${Math.round(v * 100)}%`).join(', ')

  // Build chips only if the model knows all three morph targets
  const buildsAvailable = validTargetsExist && BUILDS[0] && Object.keys(BUILDS[0].morphs).every(k => validTargets.includes(k))
  const activeBuild = buildsAvailable
    ? BUILDS.find(b => Object.keys(b.morphs).every(k => Math.abs((props.morphTargets[k] || 0) - b.morphs[k]) < 0.005))
    : null
  const setBuild = b => asOneStep(() => updateObject(id, { morphTargets: b.morphs }))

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
  const boneName = selectedBone ? ((Object.values(sceneObject.skeleton).find(b => b.id === selectedBone) || {}).name || '') : ''
  const headText = isCustom ? '' : `Head ${Math.round(props.headScale * 100)}%`
  const proportionsText = [headText, morphSummary].filter(Boolean).join(' · ') || 'Default'
  const tintDefault = !props.tintColor || props.tintColor.toLowerCase() === '#000000'
  const outfitText = [tintDefault ? 'Default' : props.tintColor, attachableCount ? `+${attachableCount}` : ''].filter(Boolean).join(' ')

  return (
    <React.Fragment>
      {/* Intent first: pose (preview image, library on click) and emotion as a face grid */}
      <PoseSection pose={pose}/>

      <Section title="Emotion" className="insp-emotion">
        <EmotionTiles emotions={emotions} activeId={props.emotionPresetId} onSelect={setEmotion}/>
      </Section>

      {/* Numbers expanded: X/Y = ground, Z = height above ground, rotation */}
      <Section title="Position" className="insp-position">
        <NumberSlider label="X" value={props.x} min={-30} max={30} onSetValue={setX} textFormatter={ textFormatters.imperialToMetric }/>
        <NumberSlider label="Y" value={props.y} min={-30} max={30} onSetValue={setY} textFormatter={ textFormatters.imperialToMetric }/>
        <NumberSlider label="Z" value={props.z} min={-30} max={30} onSetValue={setZ} textFormatter={ textFormatters.imperialToMetric }/>
        <NumberSlider
          label="Turn"
          value={_Math.radToDeg(props.rotation)}
          min={-180}
          max={180}
          step={1}
          onSetValue={setRotation}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
        <div className="insp-btns insp-btns--end">
          <Btn title="Z is the height above the ground. Drop puts the figure on the floor or on the object below it."
            onClick={() => ipcRenderer.send('shot-generator:object:drops')}>Drop to floor</Btn>
        </div>
      </Section>

      <Section title="Body" className="insp-body">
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
        {buildsAvailable && <Row label="Build">
          <div className="cam-chips">
            {BUILDS.map(b => (
              <div key={b.key} className={'sg-chip' + (activeBuild === b ? ' sg-chip--active' : '')} onClick={() => setBuild(b)}>{b.label}</div>
            ))}
          </div>
        </Row>}
      </Section>

      {/* Collapsed: rarely used items, current value in the row */}
      <Fold title="Color & outfit" value={outfitText}>
        {isCustom || <ColorSelect
          label={t("shot-generator.inspector.common.tint-color")}
          value={props.tintColor}
          onSetValue={setTintColor}
        />}
        <div className="insp-sub">Attachables</div>
        <Lib tall><AttachableInspector/></Lib>
      </Fold>
      <Fold key={selectedBone ? 'bone' : 'nobone'} defaultOpen={!!selectedBone} title="Joints" value={selectedBone ? (boneName || 'Selected') : 'None selected'}>
        {selectedBone
          ? <BoneInspector selectedBone={ selectedBone } sceneObject={ sceneObject } updateCharacterSkeleton={ updateCharacterSkeleton }/>
          : <div className="cam-hint">Click a joint on the figure in the viewport to edit its rotation.</div>}
      </Fold>
      {(validTargetsExist || !isCustom) && <Fold title="Proportions" value={proportionsText}>
        {isCustom || <NumberSlider
          label={t("shot-generator.inspector.character.head")}
          value={props.headScale * 100}
          min={80} max={120} step={1}
          formatter={formatters.percent}
          onSetValue={setHeadScale}
        />}
        {morphFields}
      </Fold>}
      <Fold title="Hand poses" value={handName || 'None'}>
        <Lib tall><HandInspector/></Lib>
      </Fold>
      <Fold title="Hair" value={hairCount ? String(hairCount) : 'None'}>
        <Lib tall><HairInspector/></Lib>
      </Fold>
      <Fold title="Model" value={modelName(props.model)}>
        <Lib tall><ModelInspector/></Lib>
      </Fold>
      <Fold title="Emotion library" value={emotionName || 'None'}>
        <Lib><EmotionInspector/></Lib>
      </Fold>
      <Fold title="Character presets" value="Save · load">
        <CharacterPresetEditor t={t}/>
      </Fold>
    </React.Fragment>
  )
})

export default CharacterInspector
