// Shot Explorer as a panel in the Shot Generator (instead of a separate window).
// Generates shot suggestions for the existing characters – only the camera is set, characters stay in place.
// Targeted instead of random: filters for size, angle, view direction, focal length, character; the search field
// understands German and English terms and sets the filters from them.
import * as THREE from 'three'
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { connect } from 'react-redux'
import { useTranslation } from 'react-i18next'

import { ShotSizes, ShotAngles, setShot } from '../../utils/cameraUtils'
import { SHOT_LAYERS } from '../../utils/ShotLayers'
import { OutlineEffect } from '../../../vendor/OutlineEffect'
import generateRule from '../../../shot-explorer/ShotsRule/RulesGenerator'
import VerticalOneThirdRule from '../../../shot-explorer/ShotsRule/VerticalOneThirdRule'
import HorizontalOneThirdRule from '../../../shot-explorer/ShotsRule/HorizontalOneThirdRule'
import isUserModel from '../../helpers/isUserModel'
import {
  getActiveCamera,
  updateObject,
  createObject,
  selectObject,
  setActiveCamera,
  undoGroupStart,
  undoGroupEnd
} from '../../../shared/reducers/shot-generator'

const THUMB_HEIGHT = 140

// Filtergruppen: key -> { label, values: [{ key, label, words }] }
const SIZES = [
  { key: 'wide', label: 'Wide', sizes: [ShotSizes.ESTABLISHING, ShotSizes.EXTREME_LONG, ShotSizes.LONG], words: ['wide', 'establishing', 'totale', 'weit', 'panorama'] },
  { key: 'full', label: 'Full', sizes: [ShotSizes.MEDIUM_LONG], words: ['full', 'long', 'ganz', 'halbtotale', 'cowboy', 'amerikanisch'] },
  { key: 'medium', label: 'Medium', sizes: [ShotSizes.MEDIUM, ShotSizes.BUST], words: ['medium', 'mid', 'halbnah', 'bust', 'brust'] },
  { key: 'close', label: 'Close-up', sizes: [ShotSizes.MEDIUM_CLOSE_UP, ShotSizes.CLOSE_UP], words: ['close', 'closeup', 'close-up', 'nah', 'nahaufnahme', 'cu'] },
  { key: 'extreme', label: 'Extreme CU', sizes: [ShotSizes.VERY_CLOSE_UP, ShotSizes.EXTREME_CLOSE_UP], words: ['extreme', 'ecu', 'detail', 'gross', 'groß'] },
  { key: 'ots', label: 'Over shoulder', sizes: [ShotSizes.OTS_LEFT, ShotSizes.OTS_RIGHT], words: ['ots', 'over', 'shoulder', 'schulter', 'über'] }
]
const ANGLES = [
  { key: 'bird', label: "Bird's eye", angle: ShotAngles.BIRDS_EYE, words: ['bird', 'birds', 'vogel', 'vogelperspektive', 'top'] },
  { key: 'high', label: 'High', angle: ShotAngles.HIGH, words: ['high', 'aufsicht', 'oben', 'hoch'] },
  { key: 'eye', label: 'Eye level', angle: ShotAngles.EYE, words: ['eye', 'augenhöhe', 'augenhoehe', 'neutral'] },
  { key: 'low', label: 'Low', angle: ShotAngles.LOW, words: ['low', 'untersicht', 'unten', 'tief'] },
  { key: 'worm', label: "Worm's eye", angle: ShotAngles.WORMS_EYE, words: ['worm', 'worms', 'frosch', 'froschperspektive'] }
]
// View direction relative to the character (0 = from the front)
const VIEWS = [
  { key: 'front', label: 'Front', yaw: [0], words: ['front', 'frontal', 'vorne', 'vorn', 'von vorne'] },
  { key: 'three-quarter', label: '¾', yaw: [-40, 40], words: ['3/4', '¾', 'quarter', 'dreiviertel', 'schräg', 'schraeg'] },
  { key: 'side', label: 'Profile', yaw: [-90, 90], words: ['side', 'profile', 'profil', 'seite', 'seitlich'] },
  { key: 'back', label: 'Back', yaw: [180, 150, -150], words: ['back', 'behind', 'hinten', 'rücken', 'ruecken', 'von hinten'] }
]
const LENSES = [
  { key: 'wide-lens', label: 'Wide lens', mm: [14, 18, 21], words: ['weitwinkel', 'wideangle', 'wide-angle', 'fisheye'] },
  { key: 'normal-lens', label: 'Normal', mm: [28, 35, 50], words: ['normal', 'standard'] },
  { key: 'tele', label: 'Tele', mm: [85, 100, 135], words: ['tele', 'telephoto', 'teleobjektiv'] }
]
const GROUPS = [
  { key: 'size', label: 'Size', values: SIZES },
  { key: 'angle', label: 'Angle', values: ANGLES },
  { key: 'view', label: 'View', values: VIEWS },
  { key: 'lens', label: 'Lens', values: LENSES }
]

const pick = list => list[Math.floor(Math.random() * list.length)]
const fovForMm = (mm, aspectRatio) => {
  const filmHeight = 35 / Math.max(aspectRatio, 1)
  return THREE.Math.RAD2DEG * 2 * Math.atan(0.5 * filmHeight / mm)
}
const mmForFov = (fov, aspectRatio) => {
  const filmHeight = 35 / Math.max(aspectRatio, 1)
  return Math.round(0.5 * filmHeight / Math.tan(THREE.Math.DEG2RAD * fov / 2))
}

// Search text -> filters (at most one value per group; characters by name or "figur 2")
const parseQuery = (query, characters) => {
  const text = ` ${query.toLowerCase()} `
  const filters = {}
  GROUPS.forEach(g => {
    const hit = g.values.find(v => v.words.some(w => text.includes(` ${w} `) || text.includes(` ${w}`) && w.length > 3))
    if (hit) filters[g.key] = hit.key
  })
  const num = text.match(/(figur|figure|character|person|char)\s*(\d+)/)
  if (num && characters[num[2] - 1]) filters.character = characters[num[2] - 1].userData.id
  characters.forEach(c => {
    const name = (c.userData.name || '').toLowerCase()
    if (name && text.includes(name)) filters.character = c.userData.id
  })
  return filters
}

const ShotExplorerPanel = connect(
  state => ({
    activeCamera: getActiveCamera(state),
    aspectRatio: state.aspectRatio,
    sceneObjects: state.undoable.present.sceneObjects
  }),
  { updateObject, createObject, selectObject, setActiveCamera, undoGroupStart, undoGroupEnd }
)(React.memo(({ sourceData, activeCamera, aspectRatio, sceneObjects, onClose, ...actions }) => {
  const { t } = useTranslation()
  const [filters, setFilters] = useState({})
  const [query, setQuery] = useState('')
  const [shots, setShots] = useState([])
  const [message, setMessage] = useState(null)
  const [applied, setApplied] = useState(null)
  const effect = useRef(null)

  const characterIds = useMemo(
    () => Object.values(sceneObjects).filter(o => o.type === 'character').map(o => o.id).join(','),
    [sceneObjects]
  )
  const characterObjects = () => {
    const scene = sourceData.current && sourceData.current.scene
    if (!scene || !scene.__interaction) return []
    return scene.__interaction.filter(o => o.userData.type === 'character' && !isUserModel(o.userData.modelName || ''))
  }

  useEffect(() => {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    effect.current = new OutlineEffect(renderer, { defaultThickness: 0.015 })
    return () => { renderer.dispose(); renderer.forceContextLoss(); effect.current = null }
  }, [])

  // Create one suggestion: place the camera in front of the character (view direction), setShot for size/angle,
  // then rule-of-thirds composition (no random rotation/roll – the filters should apply)
  const makeShot = (characters, f) => {
    const character = f.character ? characters.find(c => c.userData.id === f.character) : pick(characters)
    if (!character) return null
    const skinnedMesh = character.getObjectByProperty('type', 'SkinnedMesh')
    if (!skinnedMesh) return null
    const size = pick((f.size ? SIZES.find(s => s.key === f.size) : pick(SIZES.filter(s => s.key !== 'ots'))).sizes)
    const angleDef = f.angle ? ANGLES.find(a => a.key === f.angle) : pick([ANGLES[1], ANGLES[2], ANGLES[2], ANGLES[3]])
    const viewDef = f.view ? VIEWS.find(v => v.key === f.view) : pick([VIEWS[0], VIEWS[1], VIEWS[1], VIEWS[2]])
    const lensDef = f.lens ? LENSES.find(l => l.key === f.lens) : pick([LENSES[0], LENSES[1], LENSES[1], LENSES[2]])
    const mm = pick(lensDef.mm)

    const camera = sourceData.current.camera.clone()
    camera.aspect = aspectRatio
    camera.fov = fovForMm(mm, aspectRatio)
    camera.updateProjectionMatrix()
    const pos = character.getWorldPosition(new THREE.Vector3())

    // Over shoulder: over the shoulder of the nearest other character onto the chosen character.
    // For OTS, setShot puts the camera behind the foreground character (backSide) – so first
    // place it in front of them, looking at them.
    const isOts = size === ShotSizes.OTS_LEFT || size === ShotSizes.OTS_RIGHT
    const others = characters.filter(c => c !== character)
      .sort((a, b) => a.getWorldPosition(new THREE.Vector3()).distanceTo(pos) - b.getWorldPosition(new THREE.Vector3()).distanceTo(pos))
    const foreground = isOts && others[0]
    let selected = character
    if (foreground) {
      const fgPos = foreground.getWorldPosition(new THREE.Vector3())
      const towardSubject = pos.clone().sub(fgPos).setY(0).normalize()
      camera.position.copy(fgPos).addScaledVector(towardSubject, 3).setY(1.6)
      camera.lookAt(fgPos.clone().setY(1.4))
      selected = foreground
    } else {
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(character.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize()
      const yaw = pick(viewDef.yaw) * THREE.Math.DEG2RAD
      const dir = facing.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
      camera.position.copy(pos).addScaledVector(dir, 4).setY(1.6)
      camera.lookAt(pos.clone().setY(1.4))
    }
    camera.updateMatrixWorld(true)

    const box = setShot({ camera, characters, selected, shotAngle: angleDef.angle, shotSize: size })
    camera.updateMatrixWorld(true)
    if (size !== ShotSizes.ESTABLISHING && !foreground) {
      const center = new THREE.Vector3()
      box.getCenter(center)
      const shotInfo = { angle: angleDef.angle, size, character }
      generateRule(center, character, shotInfo, camera, skinnedMesh)
        .filter(r => r instanceof VerticalOneThirdRule || r instanceof HorizontalOneThirdRule)
        .forEach(r => r.applyRule())
      camera.updateMatrixWorld(true)
    }
    const sizeLabel = (SIZES.find(s => s.sizes.includes(size)) || {}).label
    return {
      id: THREE.Math.generateUUID(),
      camera,
      label: foreground ? `${sizeLabel} · ${angleDef.label}` : `${sizeLabel} · ${angleDef.label} · ${viewDef.label}`,
      sub: `${character.userData.name || ''} · ${mmForFov(camera.fov, aspectRatio)} mm`,
      image: null
    }
  }

  const renderShot = shot => {
    const width = Math.round(THUMB_HEIGHT * 2 * aspectRatio), height = THUMB_HEIGHT * 2
    effect.current.setSize(width, height)
    const cam = shot.camera.clone()
    cam.layers.set(SHOT_LAYERS)
    cam.aspect = aspectRatio
    cam.updateProjectionMatrix()
    effect.current.render(sourceData.current.scene, cam)
    return effect.current.domElement.toDataURL('image/jpeg', 0.7)
  }

  const generate = useCallback((count = 12, append = false, activeFilters = filters) => {
    const characters = characterObjects()
    if (!characters.length) {
      setMessage(t('shot-generator.shot-explorer.need-character', 'Add a character to the scene – shots are built around characters.'))
      setShots([])
      return
    }
    setMessage(null)
    const list = []
    for (let i = 0; i < count; i++) {
      const s = makeShot(characters, activeFilters)
      if (s) list.push(s)
    }
    // Render the images one after another so the panel appears immediately
    setShots(prev => append ? prev.concat(list) : list)
    list.forEach((s, i) => setTimeout(() => {
      if (!effect.current) return
      s.image = renderShot(s)
      setShots(prev => prev.map(p => p.id === s.id ? { ...s } : p))
    }, 30 * (i + 1)))
  }, [filters, aspectRatio, activeCamera])

  // Regenerate when the filters or the character list change
  useEffect(() => { generate(12, false, filters) }, [filters, characterIds])

  const toggle = (group, key) => setFilters(prev => {
    const next = { ...prev }
    if (next[group] === key) delete next[group]
    else next[group] = key
    return next
  })

  const onSearch = e => {
    const value = e.currentTarget.value
    setQuery(value)
    setFilters(parseQuery(value, characterObjects()))
  }

  const toRedux = camera => {
    const rot = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ')
    return { x: camera.position.x, y: camera.position.z, z: camera.position.y, rotation: rot.y, tilt: rot.x, roll: rot.z, fov: camera.fov }
  }
  const applyShot = shot => {
    actions.undoGroupStart()
    actions.updateObject(activeCamera, toRedux(shot.camera))
    actions.undoGroupEnd()
    setApplied(shot.id)
  }
  const addAsCamera = (e, shot) => {
    e.stopPropagation()
    const id = THREE.Math.generateUUID()
    actions.undoGroupStart()
    actions.createObject({ id, type: 'camera', ...toRedux(shot.camera) })
    actions.selectObject(id)
    actions.setActiveCamera(id)
    actions.undoGroupEnd()
    setApplied(shot.id)
  }

  const characters = characterObjects()

  return (
    <div className="shot-explorer-panel">
      <div className="shot-explorer-panel__head">
        <b>{t('shot-generator.shot-explorer.title', 'Shot Explorer')}</b>
        <input
          className="shot-explorer-panel__search"
          value={ query }
          placeholder={ t('shot-generator.shot-explorer.search', 'Describe the shot … e.g. "close low figure 2", "over shoulder", "wide high"') }
          onChange={ onSearch }
          onKeyDown={ e => e.stopPropagation() }/>
        <span className="shot-explorer-panel__hint">{t('shot-generator.shot-explorer.hint', 'Click: set active camera · + : new camera · characters stay where they are')}</span>
        <a href="#" className="shot-explorer-panel__btn" onClick={ e => { e.preventDefault(); generate(12, false) } }>↻ {t('shot-generator.shot-explorer.new', 'New')}</a>
        { onClose && <a href="#" className="shot-explorer-panel__btn" onClick={ e => { e.preventDefault(); onClose() } }>✕</a> }
      </div>
      <div className="shot-explorer-panel__filters">
        { GROUPS.map(g => (
          <div key={ g.key } className="shot-explorer-panel__group">
            <span>{ g.label }</span>
            { g.values.map(v => (
              <a href="#" key={ v.key } className={ 'pose-library__chip' + (filters[g.key] === v.key ? ' active' : '') }
                 onClick={ e => { e.preventDefault(); toggle(g.key, v.key) } }>{ v.label }</a>
            )) }
          </div>
        )) }
        { characters.length > 1 && <div className="shot-explorer-panel__group">
          <span>{t('shot-generator.shot-explorer.on', 'On')}</span>
          { characters.map(c => (
            <a href="#" key={ c.userData.id } className={ 'pose-library__chip' + (filters.character === c.userData.id ? ' active' : '') }
               onClick={ e => { e.preventDefault(); toggle('character', c.userData.id) } }>{ c.userData.name }</a>
          )) }
        </div> }
      </div>
      <div className="shot-explorer-panel__shots">
        { message && <div className="shot-explorer-panel__message">{ message }</div> }
        { shots.map(s => (
          <div key={ s.id } className={ 'shot-explorer-panel__shot' + (applied === s.id ? ' active' : '') } onClick={ () => applyShot(s) } title={ `${s.label} – ${s.sub}` }>
            <div className="shot-explorer-panel__img" style={{ width: Math.round(THUMB_HEIGHT * 0.72 * aspectRatio), backgroundImage: s.image ? `url(${s.image})` : null }}>
              <a href="#" className="shot-explorer-panel__add" title={ t('shot-generator.shot-explorer.as-new-camera', 'Add as new camera') } onClick={ e => addAsCamera(e, s) }>+</a>
            </div>
            <div className="shot-explorer-panel__label">{ s.label }</div>
            <div className="shot-explorer-panel__sub">{ s.sub }</div>
          </div>
        )) }
        { shots.length > 0 && <a href="#" className="shot-explorer-panel__more" onClick={ e => { e.preventDefault(); generate(6, true) } }>+ {t('shot-generator.shot-explorer.more', 'More')}</a> }
      </div>
    </div>
  )
}))

export default ShotExplorerPanel
