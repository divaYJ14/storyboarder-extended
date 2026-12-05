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
import { FoldRow, Popup, Btn, Row, posValue } from '../../InspectorKit'
import Icon from '../../Icon'
import { tipProps } from '../../Tip'
import ModelLoader from '../../../../services/model-loader'
import { useTranslation } from 'react-i18next'
const remote = require('@electron/remote')

const MORPH_TARGET_LABELS = {
  'mesomorphic': 'muscular',
  'ectomorphic': 'skinny',
  'endomorphic': 'obese',
}
const MORPH_SHORT = { mesomorphic: 'Muscular', ectomorphic: 'Skinny', endomorphic: 'Obese' }

// Build as chips: sets the three morph targets (fine values below them)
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

// Libraries (model, hair, attachables ...) have a fixed height, their lists scroll inside. fill = whole pop-up body
const Lib = ({ children, tall, fill }) => <div className={'insp-lib' + (tall ? ' insp-lib--tall' : '') + (fill ? ' insp-lib--fill' : '')}>{children}</div>

const modelName = model => model ? path.basename(model, path.extname(model)) : ''
const toFileUrl = p => 'file:///' + p.replace(/\\/g, '/')

// Pose: preview image (the library's thumbnail cache) + name + category. Click = open the Pose library pop-up
const poseThumb = id => id ? path.join(remote.app.getPath('userData'), 'presets', 'poses', `${id}.jpg`) : null

const PoseCard = ({ pose, onOpen }) => {
  const src = poseThumb(pose && pose.id)
  const hasThumb = !!src && fs.existsSync(src)
  const category = pose ? categoryOf(pose, !defaultPosePresets[pose.id]).label : ''
  return (
    <div className="insp-pose__card" onClick={onOpen} {...tipProps('Pose', 'Opens the pose library to pick a body pose.')}>
      <div className={'insp-pose__thumb' + (hasThumb ? '' : ' insp-pose__thumb--none')}>
        {hasThumb ? <img src={toFileUrl(src)}/> : <Icon src="icon-toolbar-character"/>}
      </div>
      <div className="insp-pose__text">
        <div className="insp-pose__name">{pose ? pose.name : 'Custom'}</div>
        <div className="insp-pose__cat">{pose ? category : 'Joints edited by hand'}</div>
      </div>
    </div>
  )
}

// Current face + name; click = open the Emotions pop-up
const EmotionCard = ({ emotion, onOpen }) => {
  const { getAssetPath, getUserPresetPath } = useContext(FilepathsContext)
  const src = emotion && (systemEmotions[emotion.id]
    ? getAssetPath('emotion', `${emotion.id}-thumbnail.jpg`)
    : getUserPresetPath('emotions', `${emotion.id}-thumbnail.jpg`))
  return (
    <div className="insp-pose__card insp-emo__card" onClick={onOpen} {...tipProps('Emotion', 'Opens the faces to pick an emotion.')}>
      <div className="insp-pose__thumb insp-emo__thumb">
        {src && fs.existsSync(src) ? <img src={toFileUrl(src)}/> : <span>–</span>}
      </div>
      <div className="insp-pose__text">
        <div className="insp-pose__name">{emotion ? emotion.name : 'None'}</div>
        <div className="insp-pose__cat">{emotion ? (systemEmotions[emotion.id] ? 'Drawn face' : 'My emotion') : 'No face drawn on'}</div>
      </div>
    </div>
  )
}

const POPUP_TABS = [['pose', 'Body poses'], ['hands', 'Hand poses']]

const CharacterInspector = React.memo(({updateObject, sceneObject, selectedBone, updateCharacterSkeleton}) => {
  const {id, ...props} = sceneObject
  const { t } = useTranslation()
  const dispatch = useDispatch()
  const pose = useSelector(state => state.presets.poses[currentPoseId(sceneObject, state.presets.poses)])
  const emotionsMap = useSelector(state => state.presets.emotions)
  const emotion = emotionsMap && emotionsMap[props.emotionPresetId]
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

  // Pose library / hand poses / emotions as pop-ups in the window (null = closed)
  const [popup, setPopup] = useState(null)
  const closePopup = useCallback(() => setPopup(null), [])
  const charName = props.displayName || props.name || 'the character'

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
  const buildText = activeBuild ? activeBuild.label : (morphSummary ? 'Custom build' : '')
  const turnText = Math.round(_Math.radToDeg(props.rotation)) + '°'

  return (
    <React.Fragment>
      {/* Intent first: pose and emotion as cards, the libraries open as pop-ups */}
      <FoldRow title="Pose" storageKey="char.pose" defaultOpen value={pose ? pose.name : 'Custom'}>
        <PoseCard pose={pose} onOpen={() => setPopup('pose')}/>
        <div className="insp-btns">
          <Btn title="Categories, search, big previews, your own poses" onClick={() => setPopup('pose')}>Pose library…</Btn>
          <Btn title="Hand poses for the left, right or both hands" onClick={() => setPopup('hands')}>Hand poses…</Btn>
          <span className="insp-note">Hands: {handName || 'None'}</span>
        </div>
      </FoldRow>

      <FoldRow title="Emotion" storageKey="char.emotion" defaultOpen value={emotion ? emotion.name : 'None'}>
        <EmotionCard emotion={emotion} onOpen={() => setPopup('emotion')}/>
        <div className="insp-btns">
          <Btn title="All faces, your own emotions, template to draw one" onClick={() => setPopup('emotion')}>Emotions…</Btn>
          {props.emotionPresetId && <Btn title="Remove the face" onClick={() => setEmotion(undefined)}>No emotion</Btn>}
        </div>
      </FoldRow>

      {/* X/Y = ground, Z = height above ground, rotation */}
      <FoldRow title="Position & rotation" storageKey="char.position" defaultOpen value={`${posValue(props)} · ${turnText}`}>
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
      </FoldRow>

      {/* Body: height, build, head and the fine morph values */}
      <FoldRow title="Body" storageKey="char.body" value={[heightText, buildText].filter(Boolean).join(' · ')}>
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
        {buildsAvailable && <Row label="Build" tip="Quick body shapes. They set the proportions below." className="insp-row--build">
          <div className="cam-chips">
            {BUILDS.map(b => (
              <div key={b.key} className={'sg-chip' + (activeBuild === b ? ' sg-chip--active' : '')} onClick={() => setBuild(b)}>{b.label}</div>
            ))}
          </div>
        </Row>}
        {(validTargetsExist || !isCustom) && <React.Fragment>
          <div className="insp-sub insp-sub--split"><span>Proportions</span><span className="insp-sub__value">{proportionsText}</span></div>
          {isCustom || <NumberSlider
            label={t("shot-generator.inspector.character.head")}
            value={props.headScale * 100}
            min={80} max={120} step={1}
            formatter={formatters.percent}
            onSetValue={setHeadScale}
          />}
          {morphFields}
        </React.Fragment>}
      </FoldRow>

      {/* Collapsed by default: model, outfit, joints, presets */}
      <FoldRow title="Model" storageKey="char.model" value={modelName(props.model)}>
        <Lib tall><ModelInspector/></Lib>
      </FoldRow>
      <FoldRow title="Outfit & hair" storageKey="char.outfit" value={[outfitText, hairCount ? `Hair ${hairCount}` : ''].filter(Boolean).join(' · ')}>
        {isCustom || <ColorSelect
          label={t("shot-generator.inspector.common.tint-color")}
          value={props.tintColor}
          onSetValue={setTintColor}
        />}
        <div className="insp-sub">Attachables</div>
        <Lib tall><AttachableInspector/></Lib>
        <div className="insp-sub">Hair</div>
        <Lib tall><HairInspector/></Lib>
      </FoldRow>
      <FoldRow key={selectedBone ? 'bone' : 'nobone'} defaultOpen={!!selectedBone} title="Joints" tip="Rotate single joints of the figure by hand." value={selectedBone ? (boneName || 'Selected') : 'None selected'}>
        {selectedBone
          ? <BoneInspector selectedBone={ selectedBone } sceneObject={ sceneObject } updateCharacterSkeleton={ updateCharacterSkeleton }/>
          : <div className="cam-hint">Click a joint on the figure in the viewport to edit its rotation.</div>}
      </FoldRow>
      <FoldRow title="Character presets" tip="Save this character with its look and load it again later." storageKey="char.presets" value="Save · load">
        <CharacterPresetEditor t={t}/>
      </FoldRow>

      {(popup === 'pose' || popup === 'hands') && <Popup className="sg-popup--poses" onClose={closePopup}
        title={popup === 'pose' ? 'Pose library' : 'Hand poses'}
        sub={`Click applies to ${charName}`}
        tools={<span className="sg-popup__tabs">{POPUP_TABS.map(([k, label]) => (
          <a href="#" key={k} className={'sg-popup__tab' + (popup === k ? ' sg-popup__tab--active' : '')}
            onClick={e => { e.preventDefault(); setPopup(k) }}>{label}</a>
        ))}</span>}>
        {popup === 'pose' ? <PosePresetsInspector popup/> : <Lib fill><HandInspector/></Lib>}
      </Popup>}
      {popup === 'emotion' && <Popup className="sg-popup--emotions" onClose={closePopup}
        title="Emotions" sub={`Click applies to ${charName}`}>
        <EmotionInspector big/>
      </Popup>}
    </React.Fragment>
  )
})

export default CharacterInspector
