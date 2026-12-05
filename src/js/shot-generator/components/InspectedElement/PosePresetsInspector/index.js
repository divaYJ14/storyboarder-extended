import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import { connect } from 'react-redux'
import * as THREE from 'three'
import { useTranslation } from 'react-i18next'
const remote = require('@electron/remote')
// dialogs in the app look
const appDialog = require('../../../../window/dialog')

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
import { FormPopup } from '../../InspectorKit'
import { filepathFor } from '../../../utils/filepathFor'
import deepEqualSelector from './../../../../utils/deepEqualSelector'
import PosePresetInspectorItem from './PosePresetInspectorItem'
import { ALL_CATEGORIES, categoryOf, matchRank, naturalCompare, groupFamilies, vocabularyOf, suggestionsFor } from '../../../utils/poseLibrary'
import Grid from '../../Grid'
import Scrollable from '../../Scrollable';
import { currentPoseId } from '../../../utils/currentPose'
import { useAsset } from '../../../hooks/use-assets-manager'
import { tipProps } from '../../Tip'

// width of the category column in the pop-up (see .pose-library--popup in shot-generator.css)
const POPUP_SIDEBAR = 184

const shortId = id => id.toString().substr(0, 7).toLowerCase()

// pinned at the front of the pop-up grid: "+ save current pose" and the default pose (empty skeleton = rest pose)
export const DEFAULT_POSE_ID = 'AE56DD1E-3F6F-4A74-B247-C8A6E3EB8FC0'
const ADD_TILE = { id: 'special:add', special: 'add' }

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
  forceLarge, // as a panel in the panel system: always large, without close/toggle
  popup, // inside the Pose library pop-up: categories as a column on the left, big tiles, no own title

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
  // Search + category; the chosen category and size persist for the session
  const readPref = (key, fallback) => { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v) } catch (e) { return fallback } }
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState(() => readPref('sg.poses.category', null))
  const [isLargeState, setLarge] = useState(false)
  const isLarge = !!forceLarge || !!popup || isLargeState
  const chooseCategory = key => {
    const next = category === key ? null : key
    setCategory(next)
    try { localStorage.setItem('sg.poses.category', JSON.stringify(next)) } catch (e) {}
  }
  const newPresetName = useRef('')
  const newPresetCategory = useRef('')
  const newGeneratedId = useRef()

  // fork: preview size (columns), separately for the list and the large view, remembered
  const colsKey = popup ? 'sg.poses.colsPopup' : isLarge ? 'sg.poses.colsLarge' : 'sg.poses.cols'
  const [colsList, setColsList] = useState(() => readPref('sg.poses.cols', NUM_COLS))
  const [colsBig, setColsBig] = useState(() => readPref('sg.poses.colsLarge', 8))
  const [colsPopup, setColsPopup] = useState(() => readPref('sg.poses.colsPopup', 6))
  const cols = popup ? colsPopup : isLarge ? colsBig : colsList
  const colRange = popup ? [3, 10] : isLarge ? [3, 12] : [2, 8]
  const setCols = n => {
    (popup ? setColsPopup : isLarge ? setColsBig : setColsList)(n)
    try { localStorage.setItem(colsKey, JSON.stringify(n)) } catch (e) {}
  }
  // measure the width so the image height follows the column width
  const libRef = useRef()
  const [libWidth, setLibWidth] = useState(0)
  useEffect(() => {
    if (!libRef.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(entries => setLibWidth(Math.round(entries[0].contentRect.width)))
    ro.observe(libRef.current)
    return () => ro.disconnect()
  }, [])
  const colWidth = libWidth ? (libWidth - 10 - (popup ? POPUP_SIDEBAR : 0)) / cols : 68
  const imageHeight = Math.round(Math.max(50, colWidth - 6) * 100 / 68)
  // narrow columns get one more line for the name, so long names are not cut
  // large view: tighter rows (names rarely need more than two lines in the wide columns there)
  const nameLines = isLarge ? (colWidth < 90 ? 3 : 2) : (colWidth < 90 ? 4 : 3)
  const namePad = isLarge ? 3 : 8
  const itemHeight = imageHeight + namePad + nameLines * 14

  // fork: pose families (same name, different number) as open/closable groups
  const [openFamilies, setOpenFamilies] = useState(() => new Set())
  const toggleFamily = useCallback(key => setOpenFamilies(prev => {
    const next = new Set(prev)
    next.has(key) ? next.delete(key) : next.add(key)
    return next
  }), [])

  // fork: search suggestions from the first letter on
  const [suggestIndex, setSuggestIndex] = useState(-1)
  const [suggestOpen, setSuggestOpen] = useState(false)

  // Poses with category (own poses = not among the bundled ones)
  const presets = useMemo(() => {
    if(!posePresets) return []
    return Object.values(posePresets).sort(comparePresetNames).sort(comparePresetPriority)
      .map(preset => ({ preset, category: categoryOf(preset, !defaultPosePresets[preset.id]) }))
  }, [posePresets])
  // own categories (set when saving a pose) appear as chips after the built-in ones
  const customCategories = useMemo(() => {
    const seen = {}
    presets.forEach(p => { if (p.category.custom && p.category.key !== 'custom' && !seen[p.category.key]) seen[p.category.key] = p.category })
    return Object.values(seen).sort((a, b) => naturalCompare(a.label, b.label))
  }, [presets])
  const allCategories = useMemo(() => ALL_CATEGORIES.concat(customCategories), [customCategories])
  const vocabulary = useMemo(() => vocabularyOf(presets.map(p => p.preset)), [presets])
  const suggestions = useMemo(() => suggestOpen ? suggestionsFor(vocabulary, query) : [], [vocabulary, query, suggestOpen])
  const applySuggestion = word => {
    const parts = query.split(/\s+/)
    parts[parts.length - 1] = word
    setQuery(parts.join(' ') + ' ')
    setSuggestIndex(-1)
  }

  // word-start matches first, then matches inside a word; alphabetical within each group
  const matching = useMemo(
    () => presets.map(p => ({ ...p, rank: matchRank(p.preset, p.category.label, query) })).filter(p => p.rank >= 0),
    [presets, query]
  )
  const counts = useMemo(() => {
    const c = {}
    matching.forEach(p => { c[p.category.key] = (c[p.category.key] || 0) + 1 })
    return c
  }, [matching])
  const results = useMemo(
    () => matching.filter(p => !category || p.category.key === category)
      .sort((a, b) => (a.rank - b.rank) || naturalCompare(a.preset.name, b.preset.name)).map(p => p.preset),
    [matching, category]
  )
  const display = useMemo(() => {
    if (!popup) return groupFamilies(results, openFamilies)
    const defaultPose = posePresets && posePresets[DEFAULT_POSE_ID]
    const lead = [ADD_TILE].concat(defaultPose ? [{ ...defaultPose, name: t('shot-generator.inspector.pose-preset.default', 'Default pose') }] : [])
    return lead.concat(groupFamilies(results.filter(p => p.id !== DEFAULT_POSE_ID), openFamilies))
  }, [results, openFamilies, popup, posePresets])

  const getPosePresetId = () => {
    let posePresetId
    withState((dispatch, state) => {
      posePresetId = getSceneObjects(state)[id].posePresetId
    })
    return posePresetId
  }

  const onCreatePosePreset = event => {
    if (event) event.preventDefault()
    newGeneratedId.current = "Pose "+shortId(THREE.Math.generateUUID())
    newPresetName.current = newGeneratedId.current
    newPresetCategory.current = readPref('sg.poses.lastCategory', '') || ''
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
          ...(newPresetCategory.current.trim() ? { category: newPresetCategory.current.trim() } : {}),
          state: {
            skeleton: skeleton || {}
          },
          priority: 0
        }

        // add it to state
        createPosePreset(newPreset)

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

  const onRemoval = async (data) => {
    const ok = await appDialog.confirm({
      title: 'Delete preset?',
      message: 'The preset is removed from the list. This cannot be undone.',
      confirmLabel: 'Delete'
    })

    if (!ok) return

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
    {/* fork: naming pop-up in the app look (name + optional own category; empty = "My poses") */}
    { isModalShown && <FormPopup
      title={t("shot-generator.inspector.pose-preset.save-title", "Save current pose")}
      submitLabel={t("shot-generator.inspector.common.add-preset")}
      onClose={() => showModal(false)}
      onSubmit={() => {
        showModal(false)
        try { localStorage.setItem('sg.poses.lastCategory', JSON.stringify(newPresetCategory.current.trim())) } catch (e) {}
        addNewPosePreset(newPresetName.current.trim() || newGeneratedId.current)
      }}>
      <label className="sg-form__label">{t("shot-generator.inspector.common.select-preset-name")}</label>
      <input
        className="sg-form__input"
        type="text"
        autoFocus
        defaultValue={ newGeneratedId.current }
        onFocus={ e => e.currentTarget.select() }
        onKeyDown={ e => e.stopPropagation() }
        onChange={ e => newPresetName.current = e.currentTarget.value }/>
      <label className="sg-form__label">{t("shot-generator.inspector.pose-preset.category", "Category (optional)")}</label>
      <input
        className="sg-form__input pose-library__category-input"
        type="text"
        list="pose-library-categories"
        defaultValue={ newPresetCategory.current }
        placeholder={t("shot-generator.inspector.pose-preset.my-poses", "My poses")}
        onKeyDown={ e => e.stopPropagation() }
        onChange={ e => newPresetCategory.current = e.currentTarget.value }/>
      <datalist id="pose-library-categories">
        { customCategories.map(c => <option key={ c.key } value={ c.label }/>) }
      </datalist>
      <div className="sg-form__hint">{t("shot-generator.inspector.pose-preset.save-hint", "Saves the character's current pose to the library (category \u201cMy poses\u201d if empty).")}</div>
    </FormPopup> }
   <div ref={ libRef } style={{ '--pose-name-lines': nameLines, '--pose-name-pad': namePad + 'px' }} className={ 'thumbnail-search column pose-library' + (isLarge ? ' pose-library--large' : '') + (forceLarge ? ' pose-library--panel' : '') + (popup ? ' pose-library--popup' : '') }>
      { isLarge && <div className="pose-library__title">
        <span>{t("shot-generator.inspector.pose-preset.library", "Pose library")}</span>
        <a href="#" onClick={ e => { e.preventDefault(); setLarge(false) } }>✕</a>
      </div> }
      <div className="row" style={{ padding: "6px 0" } }> 
        <div className="column pose-library__searchbox" style={{ flex: 1 }}>
          <input
            className="pose-library__search"
            value={ query }
            placeholder={t("shot-generator.inspector.pose-preset.search-pose-de", "Search poses (e.g. sit, aim gun)")}
            onChange={ e => { setQuery(e.currentTarget.value); setSuggestOpen(true); setSuggestIndex(-1) } }
            onFocus={ () => setSuggestOpen(true) }
            onBlur={ () => setSuggestOpen(false) }
            onKeyDown={ e => {
              e.stopPropagation()
              if (suggestions.length && e.key === 'ArrowDown') { e.preventDefault(); setSuggestIndex((suggestIndex + 1) % suggestions.length) }
              else if (suggestions.length && e.key === 'ArrowUp') { e.preventDefault(); setSuggestIndex(suggestIndex <= 0 ? suggestions.length - 1 : suggestIndex - 1) }
              else if (suggestions.length && (e.key === 'Tab' || (e.key === 'Enter' && suggestIndex >= 0))) { e.preventDefault(); applySuggestion(suggestions[Math.max(0, suggestIndex)]) }
              else if (e.key === 'Escape') { if (suggestions.length) setSuggestOpen(false); else setQuery('') }
            } }/>
          { suggestions.length > 0 && <div className="pose-library__suggest">
            { suggestions.map((w, i) => (
              <div key={ w } className={ 'pose-library__suggest-item' + (i === suggestIndex ? ' active' : '') }
                onMouseDown={ e => { e.preventDefault(); applySuggestion(w) } }>{ w }</div>
            )) }
          </div> }
        </div>
        { !popup && <div className="column" style={{ marginLeft: 5 }}> 
          <a className="button_add" href="#"
            style={{ width: 30, height: 34 }}
            {...tipProps('Save pose', 'Saves the current pose as your own preset.')}
            onPointerDown={ onCreatePosePreset }
          >+</a>
        </div> }
      </div> 
      <div className="pose-library__chips">
        <a href="#" className={ 'pose-library__chip' + (!category ? ' active' : '') }
           onClick={ e => { e.preventDefault(); chooseCategory(null) } }>
          {t("shot-generator.inspector.pose-preset.all", "All")} <i>{ matching.length }</i>
        </a>
        { allCategories.filter(c => counts[c.key] || category === c.key).map(c => (
          <a href="#" key={ c.key } className={ 'pose-library__chip' + (category === c.key ? ' active' : '') }
             onClick={ e => { e.preventDefault(); chooseCategory(c.key) } }>
            { c.label } <i>{ counts[c.key] || 0 }</i>
          </a>
        )) }
      </div>
      <div className="pose-library__tools">
        <div className="mirror_button" onPointerDown={ mirrorSkeleton } {...tipProps(t('shot-generator.inspector.pose-preset.mirror-pose'), 'Swaps the left and right side of the pose.')}>{t('shot-generator.inspector.pose-preset.mirror-pose')}</div>
        <label className="pose-library__zoom" {...tipProps('Preview size', 'Makes the pose previews bigger or smaller.')}>
          <span className="pose-library__zoom-s">▪</span>
          <input type="range" min={ 0 } max={ colRange[1] - colRange[0] } step={ 1 }
            value={ colRange[1] - Math.min(colRange[1], Math.max(colRange[0], cols)) }
            onKeyDown={ e => e.stopPropagation() }
            onChange={ e => setCols(colRange[1] - Number(e.currentTarget.value)) }/>
          <span className="pose-library__zoom-l">■</span>
        </label>
        { !forceLarge && !popup && <a href="#" className="pose-library__size" onClick={ e => { e.preventDefault(); setLarge(!isLarge) } }>
          { isLarge ? t("shot-generator.inspector.pose-preset.smaller", "Smaller") : t("shot-generator.inspector.pose-preset.larger", "Large view") }
        </a> }
      </div>
      { results.length === 0 && <div className="pose-library__empty">
        {t("shot-generator.inspector.pose-preset.none", "No pose found. Try another word – German or English works.")}
      </div> }
      <Scrollable>
       <Grid
          key={ `${isLarge}-${category}-${query}-${cols}-${itemHeight}` /* rebuild so enough preview images get loaded */ }
          itemData={{
            presets: results,
            imageHeight,
            toggleFamily,

            id: id,
            posePresetId: currentPose,

            attachment,
            updateObject,

            thumbnailRenderer,
            undoGroupStart,
            undoGroupEnd,
            onRemoval,
            onAdd: onCreatePosePreset
          }}
          Component={PosePresetInspectorItem}
          elements={display}
          numCols={ cols }
          initialCount={ Math.max(cols * 8, isLarge ? 96 : 32) }
          itemHeight={ itemHeight }
       />
      </Scrollable>
    </div> 
    </React.Fragment>
  )
}))

export default PosePresetsEditor
