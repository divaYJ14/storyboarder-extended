import React, { useState, useMemo, useRef, useCallback } from 'react'
import { connect } from 'react-redux'
import * as THREE from 'three'
import { useTranslation } from 'react-i18next'
const remote = require('@electron/remote')

import { machineIdSync } from 'node-machine-id'
import pkg from '../../../../../../package.json'
import request from 'request'
import {
  updateObject,
  createPosePreset,
  getSceneObjects,
  getSelections,
  undoGroupStart,
  undoGroupEnd,
  deletePosePreset,
  updateCharacterIkSkeleton
} from '../../../../shared/reducers/shot-generator'

import defaultPosePresets from '../../../../shared/reducers/shot-generator-presets/poses.json'
import presetsStorage from '../../../../shared/store/presetsStorage'

import { comparePresetNames, comparePresetPriority } from '../../../utils/searchPresetsForTerms' 
import { NUM_COLS, ITEM_HEIGHT, CHARACTER_MODEL } from '../../../utils/InspectorElementsSettings'
import Modal from '../../Modal'
import { filepathFor } from '../../../utils/filepathFor'
import deepEqualSelector from './../../../../utils/deepEqualSelector'
import PosePresetInspectorItem from './PosePresetInspectorItem'
import { ALL_CATEGORIES, categoryOf, matchesQuery } from '../../../utils/poseLibrary'
import Grid from '../../Grid'
import Scrollable from '../../Scrollable';
import { currentPoseId } from '../../../utils/currentPose'
import { useAsset } from '../../../hooks/use-assets-manager'

const shortId = id => id.toString().substr(0, 7).toLowerCase()

const getAttachmentM = deepEqualSelector([(state) => state.attachments], (attachments) => { 
    let filepath = filepathFor(CHARACTER_MODEL)
    return !attachments[filepath] ? undefined : attachments[filepath].status
})
const PosePresetsEditor = connect(
  state => ({
    attachmentStatus: getAttachmentM(state),
    posePresets: state.presets.poses,
    id: getSelections(state)[0],
    currentPose: currentPoseId(getSceneObjects(state)[getSelections(state)[0]], state.presets.poses),
    characterPath: filepathFor(CHARACTER_MODEL)
  }),
  {
    updateObject,
    createPosePreset,
    undoGroupStart,
    undoGroupEnd,
    updateCharacterIkSkeleton,
    deletePosePreset,
    withState: (fn) => (dispatch, getState) => fn(dispatch, getState())
  }
)(
React.memo(({
  id,
  currentPose,
  forceLarge, // als Panel im Panel-System: immer gross, ohne Schliessen/Umschalten

  posePresets,
  characterPath,
  updateObject,
  createPosePreset,
  undoGroupStart,
  undoGroupEnd,
  updateCharacterIkSkeleton,
  deletePosePreset,
  withState
}) => {
  const { t } = useTranslation()
  const thumbnailRenderer = useRef()

  const sortedAttachament = useRef([])
  const {asset: attachment} = useAsset(characterPath)
  
  const [isModalShown, showModal] = useState(false)
  // Suche + Kategorie; Auswahl der Kategorie und Groesse bleiben fuer die Sitzung erhalten
  const readPref = (key, fallback) => { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v) } catch (e) { return fallback } }
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(() => readPref('sg.poses.category', null))
  const [isLargeState, setLarge] = useState(false)
  const isLarge = !!forceLarge || isLargeState
  const chooseCategory = key => {
    const next = category === key ? null : key
    setCategory(next)
    try { localStorage.setItem('sg.poses.category', JSON.stringify(next)) } catch (e) {}
  }
  const newPresetName = useRef('')
  const newGeneratedId = useRef()

  // Posen mit Kategorie (eigene Posen = nicht in den mitgelieferten)
  const presets = useMemo(() => {
    if(!posePresets) return []
    return Object.values(posePresets).sort(comparePresetNames).sort(comparePresetPriority)
      .map(preset => ({ preset, category: categoryOf(preset, !defaultPosePresets[preset.id]) }))
  }, [posePresets])

  const matching = useMemo(
    () => presets.filter(p => matchesQuery(p.preset, p.category.label, query)),
    [presets, query]
  )
  const counts = useMemo(() => {
    const c = {}
    matching.forEach(p => { c[p.category.key] = (c[p.category.key] || 0) + 1 })
    return c
  }, [matching])
  const results = useMemo(
    () => matching.filter(p => !category || p.category.key === category).map(p => p.preset),
    [matching, category]
  )

  const getPosePresetId = () => {
    let posePresetId
    withState((dispatch, state) => {
      posePresetId = getSceneObjects(state)[id].posePresetId
    })
    return posePresetId
  }

  const onCreatePosePreset = event => {
    event.preventDefault()
    newGeneratedId.current = "Pose "+shortId(THREE.Math.generateUUID())
    newPresetName.current = newGeneratedId.current
    showModal(true)
  }

  const addNewPosePreset = (name) => {
    if (name != null && name != '' && name != ' ') {
      withState((dispatch, state) => {
        // get the latest skeleton data
        let sceneObject = getSceneObjects(state)[id]
        let skeleton = sceneObject.skeleton
        let model = sceneObject.model

        // create a preset out of it
        let newPreset = {
          id: THREE.Math.generateUUID(),
          name,
          keywords: name, // TODO keyword editing
          state: {
            skeleton: skeleton || {}
          },
          priority: 0
        }

        // add it to state
        createPosePreset(newPreset)

        // save to server
        // for pose harvesting (maybe abstract this later?)
        request.post('https://storyboarders.com/api/create_pose', {
          form: {
            name: name,
            json: JSON.stringify(skeleton),
            model_type: model,
            storyboarder_version: pkg.version,
            machine_id: machineIdSync()
          }
        })

        undoGroupStart()
        // select the preset in the list
        updateObject(id, { posePresetId: newPreset.id })
        undoGroupEnd()
        // get updated state (with newly created pose preset)
        withState((dispatch, state) => {
          // ... and save it to the presets file
          let denylist = Object.keys(defaultPosePresets)
          let filteredPoses = Object.values(state.presets.poses)
            .filter(pose => denylist.includes(pose.id) === false)
            .reduce(
              (coll, pose) => {
                coll[pose.id] = pose
                return coll
              },
              {}
            )
          presetsStorage.savePosePresets({ poses: filteredPoses })
        })
      })
    }
  }
  const limbsSide = (limbName) => {
    let currentSide, oppositeSide
    if(limbName.includes("Left")) {
      currentSide = "Left"
      oppositeSide = "Right"
    } else {
      currentSide = "Right"
      oppositeSide = "Left"
    }
    return {currentSide, oppositeSide}
  }


  const mirrorSkeleton = () => {
    let sceneObject
    withState((dispatch, state) => {
      sceneObject = getSceneObjects(state)[id]
    })
    let oppositeSkeleton = []
    let originalSkeleton = sceneObject.skeleton
    let keys = Object.keys(originalSkeleton)
    for (let i = 0; i < keys.length; i++) {
      let key = keys[i]
      let boneName = key
      let boneRot = originalSkeleton[key].rotation
      let position = originalSkeleton[key].position
      let mirroredQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(boneRot.x, boneRot.y, boneRot.z))
      mirroredQuat.x *= -1
      mirroredQuat.w *= -1
      if(key.includes("Left") || key.includes("Right")) {
        let {currentSide, oppositeSide} = limbsSide(boneName)
        boneName = boneName.replace(currentSide, oppositeSide)
      }
      let euler = new THREE.Euler().setFromQuaternion(mirroredQuat)
      oppositeSkeleton.push({
        id: originalSkeleton[boneName].id,
        name: boneName, 
        rotation : { x: euler.x, y: euler.y, z: euler.z },
        position: { x: position.x, y: position.y, z: position.z }
      })
    }
    updateCharacterIkSkeleton({id:sceneObject.id, skeleton: oppositeSkeleton})
  }

  const onRemoval = (data) => {
    const choice = remote.dialog.showMessageBoxSync({
      type: 'question',
      buttons: [t('shot-generator.inspector.common.yes'), t('shot-generator.inspector.common.no')],
      message: t('shot-generator.inspector.common.are-you-sure'),
      defaultId: 1
    })

    if (choice !== 0) return

    //let sceneObjects 
    withState((dispatch, state) => {
      //sceneObjects = Object.values(getSceneObjects(state)).filter(object => object.emotion === data.filename)
/*       for(let i = 0; i < sceneObjects.length; i++) {
        updateObject(sceneObjects[i].id, { posePresetId: null }) 
      } */
      // ... and save it to the presets file
      let denylist = Object.keys(defaultPosePresets)
      denylist.push(data.id)
      let filteredPoses = Object.values(state.presets.poses)
        .filter(pose => denylist.includes(pose.id) === false)
        .reduce(
          (coll, pose) => {
            coll[pose.id] = pose
            return coll
          },
          {}
        )
      presetsStorage.savePosePresets({ poses: filteredPoses })
    })
    deletePosePreset(data.id)
  }

  return (
    <React.Fragment>
    <Modal visible={ isModalShown } onClose={() => showModal(false)}>
      <div style={{ margin:"5px 5px 5px 5px" }}>
      {t("shot-generator.inspector.common.select-preset-name")} 
      </div>
      <div className="column" style={{ flex: 1 }}> 
        <input 
          className="modalInput"
          type="text" 
          placeholder={ newGeneratedId.current }
          onChange={ (value) => newPresetName.current = value.currentTarget.value }/>
      </div>
      <div className="skeleton-selector__div">
        <button
          className="skeleton-selector__button"
          onClick={() => {
            showModal(false)
            addNewPosePreset(newPresetName.current)
          }}>
             {t("shot-generator.inspector.common.add-preset")}
        </button>
      </div>
   </Modal>
   <div className={ 'thumbnail-search column pose-library' + (isLarge ? ' pose-library--large' : '') + (forceLarge ? ' pose-library--panel' : '') }>
      { isLarge && <div className="pose-library__title">
        <span>{t("shot-generator.inspector.pose-preset.library", "Pose library")}</span>
        <a href="#" onClick={ e => { e.preventDefault(); setLarge(false) } }>✕</a>
      </div> }
      <div className="row" style={{ padding: "6px 0" } }> 
        <div className="column" style={{ flex: 1 }}>
          <input
            className="pose-library__search"
            value={ query }
            placeholder={t("shot-generator.inspector.pose-preset.search-pose-de", "Search poses (e.g. sit, sitzen, aim gun)")}
            onChange={ e => setQuery(e.currentTarget.value) }
            onKeyDown={ e => { e.stopPropagation(); if (e.key === 'Escape') setQuery('') } }/>
        </div>
        <div className="column" style={{ marginLeft: 5 }}> 
          <a className="button_add" href="#"
            style={{ width: 30, height: 34 }}
            title={t("shot-generator.inspector.pose-preset.add", "Save current pose as preset")}
            onPointerDown={ onCreatePosePreset }
          >+</a>
        </div>
      </div> 
      <div className="pose-library__chips">
        <a href="#" className={ 'pose-library__chip' + (!category ? ' active' : '') }
           onClick={ e => { e.preventDefault(); chooseCategory(null) } }>
          {t("shot-generator.inspector.pose-preset.all", "All")} <i>{ matching.length }</i>
        </a>
        { ALL_CATEGORIES.filter(c => counts[c.key] || category === c.key).map(c => (
          <a href="#" key={ c.key } className={ 'pose-library__chip' + (category === c.key ? ' active' : '') }
             onClick={ e => { e.preventDefault(); chooseCategory(c.key) } }>
            { c.label } <i>{ counts[c.key] || 0 }</i>
          </a>
        )) }
      </div>
      <div className="pose-library__tools">
        <div className="mirror_button" onPointerDown={ mirrorSkeleton }>{t('shot-generator.inspector.pose-preset.mirror-pose')}</div>
        { !forceLarge && <a href="#" className="pose-library__size" onClick={ e => { e.preventDefault(); setLarge(!isLarge) } }>
          { isLarge ? t("shot-generator.inspector.pose-preset.smaller", "Smaller") : t("shot-generator.inspector.pose-preset.larger", "Large view") }
        </a> }
      </div>
      { results.length === 0 && <div className="pose-library__empty">
        {t("shot-generator.inspector.pose-preset.none", "No pose found. Try another word – German or English works.")}
      </div> }
      <Scrollable>
       <Grid
          key={ `${isLarge}-${category}-${query}` /* neu aufbauen, damit genug Vorschaubilder geladen werden */ }
          itemData={{
            presets: results,

            id: id,
            posePresetId: currentPose,

            attachment,
            updateObject,

            thumbnailRenderer,
            undoGroupStart,
            undoGroupEnd,
            onRemoval
          }}
          Component={PosePresetInspectorItem}
          elements={results}
          numCols={ isLarge ? 8 : NUM_COLS }
          initialCount={ isLarge ? 96 : 32 }
          itemHeight={ITEM_HEIGHT}
       />
      </Scrollable>
    </div> 
    </React.Fragment>
  )
}))

export default PosePresetsEditor
