import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { connect } from 'react-redux'
import * as THREE from 'three'
import {
    updateObject,
    setCameraShot,
    selectObject,
    setMainViewCamera,
    getSceneObjects,
    getActiveCamera,
} from '../../../shared/reducers/shot-generator'
import { ipcRenderer } from 'electron'
import CameraControls from '../../CameraControls'
import { ShotSizes, ShotAngles } from '../../utils/cameraUtils'

import KeyCommandsSingleton from '../KeyHandler/KeyCommandsSingleton'
import { useTranslation } from 'react-i18next'

const indexOfGreaterThan = (array, item) => {
  for (var i = 0, imax = array.length; i < imax; ++i) {
    if (array[i] > item) { return i }
  }
  return -1
}
const indexIn = (array, item) => {
  var i, j = indexOfGreaterThan(array, item)
  if (j === -1) { return array.length - 1 }
  if (j ===  0) { return j }
  i = j - 1
  return ((item - array[i]) < (array[j] - item)) ? i : j
}

// Reusable numeric input row component
const NumericRow = ({ label, value, onChange, color, unit, step = 0.01, precision = 2 }) => {
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState('')
  const inputRef = useRef(null)

  const displayValue = typeof value === 'number' ? value.toFixed(precision) : value

  const startEdit = () => {
    setEditValue(displayValue)
    setEditing(true)
    setTimeout(() => inputRef.current && inputRef.current.select(), 0)
  }

  const commitEdit = () => {
    setEditing(false)
    const parsed = parseFloat(editValue)
    if (!isNaN(parsed)) onChange(parsed)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter') commitEdit()
    if (e.key === 'Escape') setEditing(false)
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      const parsed = parseFloat(editValue)
      if (!isNaN(parsed)) {
        const newVal = parsed + step
        setEditValue(newVal.toFixed(precision))
        onChange(newVal)
      }
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const parsed = parseFloat(editValue)
      if (!isNaN(parsed)) {
        const newVal = parsed - step
        setEditValue(newVal.toFixed(precision))
        onChange(newVal)
      }
    }
  }

  return (
    <div className="cam-prop-row">
      <div className="cam-prop-label" style={color ? { color } : undefined}>{label}</div>
      <div className="cam-prop-value">
        {editing ? (
          <input
            ref={inputRef}
            className="cam-prop-input"
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={onKeyDown}
          />
        ) : (
          <div className="cam-prop-display" onDoubleClick={startEdit}>
            {displayValue}{unit || ''}
          </div>
        )}
      </div>
      <div className="cam-keyframe-diamond" title="Keyframe (coming soon)">
        <span className="diamond">◇</span>
      </div>
    </div>
  )
}

// Lens preset chip
const LensChip = ({ mm, active, onClick }) => (
  <div
    className={`lens-chip ${active ? 'lens-chip--active' : ''}`}
    onClick={() => onClick(mm)}
  >
    {mm}
  </div>
)


const CameraPanelInspector = connect(
    state => ({
      activeCamera: getSceneObjects(state)[getActiveCamera(state)],
      cameraShots: state.cameraShots,
      mainViewCamera: state.mainViewCamera,
    }),
    {
      updateObject,
      setCameraShot,
      selectObject,
      setMainViewCamera
    }
)(
  React.memo(({
      activeCamera,
      cameraShots,
      updateObject,
      setCameraShot,
      setMainViewCamera,
      selectObject,
      mainViewCamera,
    }) => {
    if (!activeCamera) return <div className="camera-inspector-v2"/>

    const { t } = useTranslation()
    const fakeCamera = useRef()

    // Keyboard shortcuts (keep existing behavior)
    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "t", value: () => setMainViewCamera(mainViewCamera === 'ortho' ? 'live' : 'ortho') })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "t", value: () => setMainViewCamera(mainViewCamera === 'ortho' ? 'live' : 'ortho') })
    }, [mainViewCamera])

    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "Escape", value: () => selectObject(activeCamera) })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "Escape", value: () => selectObject(activeCamera) })
    }, [activeCamera])

    // Roll keyboard shortcut
    const rollCamera = useCallback((event) => {
      let roll = {
        'z': Math.max(activeCamera.roll - THREE.Math.DEG2RAD, -45 * THREE.Math.DEG2RAD),
        'x': Math.min(activeCamera.roll + THREE.Math.DEG2RAD, 45 * THREE.Math.DEG2RAD)
      }[event.key]
      updateObject(activeCamera.id, { roll })
    }, [activeCamera])

    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({
        key: "cameraRoll",
        keyCustomCheck: (event) => (event.key === 'z' || event.key === 'x') &&
                            !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && !event.mousePressed,
        value: (event) => { rollCamera(event) }
      })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "cameraRoll" })
    }, [activeCamera, rollCamera])

    // Focal length logic
    const mms = [14, 18, 21, 24, 28, 35, 50, 85, 100, 135, 200]
    const fovs = useMemo(() => {
      fakeCamera.current = fakeCamera.current || new THREE.PerspectiveCamera(activeCamera.fov, 2.348927875243665)
      return mms.map(mm => {
        fakeCamera.current.setFocalLength(mm)
        return fakeCamera.current.fov
      }).sort((a, b) => a - b)
    }, [])

    const switchCameraFocalLength = useCallback((iterator) => {
      let index = indexIn(fovs, activeCamera.fov)
      let switchTo = index + iterator
      let fov = fovs[Math.max(Math.min(switchTo, fovs.length - 1), 0)]
      fakeCamera.current.fov = fov
      updateObject(activeCamera.id, { fov })
    }, [activeCamera])

    const focalLength = useMemo(() => {
      if (!fakeCamera.current) return 0
      fakeCamera.current.fov = activeCamera.fov
      return Math.round(fakeCamera.current.getFocalLength())
    }, [activeCamera.fov])

    const setFocalLengthMm = useCallback((mm) => {
      fakeCamera.current = fakeCamera.current || new THREE.PerspectiveCamera(activeCamera.fov, 2.348927875243665)
      fakeCamera.current.setFocalLength(mm)
      updateObject(activeCamera.id, { fov: fakeCamera.current.fov })
    }, [activeCamera])

    // Lens keyboard shortcuts
    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "[", value: () => switchCameraFocalLength(1) })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "[" })
    }, [switchCameraFocalLength])
    useEffect(() => {
      KeyCommandsSingleton.getInstance().addKeyCommand({ key: "]", value: () => switchCameraFocalLength(-1) })
      return () => KeyCommandsSingleton.getInstance().removeKeyCommand({ key: "]" })
    }, [switchCameraFocalLength])

    // WASD movement keyboard shortcuts remain via KeyHandler component

    // Derived values
    const panDeg = Math.round(THREE.Math.radToDeg(activeCamera.rotation))
    const tiltDeg = Math.round(THREE.Math.radToDeg(activeCamera.tilt))
    const rollDeg = Math.round(THREE.Math.radToDeg(activeCamera.roll))

    return (
      <div className="camera-inspector-v2">
        {/* ── Position ── */}
        <div className="cam-section">
          <div className="cam-section-title">Position</div>
          <NumericRow
            label="X" color="#f87171" unit="m"
            value={activeCamera.x} step={0.1} precision={2}
            onChange={(v) => updateObject(activeCamera.id, { x: v })}
          />
          <NumericRow
            label="Y" color="#4ade80" unit="m"
            value={activeCamera.y} step={0.1} precision={2}
            onChange={(v) => updateObject(activeCamera.id, { y: v })}
          />
          <NumericRow
            label="Z" color="#60a5fa" unit="m"
            value={activeCamera.z} step={0.1} precision={2}
            onChange={(v) => updateObject(activeCamera.id, { z: v })}
          />
        </div>

        {/* ── Rotation ── */}
        <div className="cam-section">
          <div className="cam-section-title">Rotation</div>
          <NumericRow
            label="Pan" unit="°"
            value={panDeg} step={1} precision={0}
            onChange={(v) => updateObject(activeCamera.id, { rotation: THREE.Math.degToRad(v) })}
          />
          <NumericRow
            label="Tilt" unit="°"
            value={tiltDeg} step={1} precision={0}
            onChange={(v) => updateObject(activeCamera.id, { tilt: THREE.Math.degToRad(v) })}
          />
          <NumericRow
            label="Roll" unit="°"
            value={rollDeg} step={1} precision={0}
            onChange={(v) => {
              const clamped = Math.max(-45, Math.min(45, v))
              updateObject(activeCamera.id, { roll: THREE.Math.degToRad(clamped) })
            }}
          />
        </div>

        {/* ── Lens ── */}
        <div className="cam-section">
          <div className="cam-section-title">
            Lens
            <span className="cam-section-value">{focalLength}mm</span>
            <span className="cam-keyframe-diamond" title="Keyframe (coming soon)"><span className="diamond">◇</span></span>
          </div>
          <div className="lens-chips">
            {mms.map(mm => (
              <LensChip
                key={mm}
                mm={mm}
                active={focalLength === mm}
                onClick={setFocalLengthMm}
              />
            ))}
          </div>
        </div>

        {/* ── Shot Info ── */}
        <div className="cam-section cam-section-shotinfo">
          <div className="cam-section-title">Shot</div>
          <div className="cam-shot-info">
            <span className="cam-shot-label">
              {cameraShots[activeCamera.id]?.size || '—'}
            </span>
            <span className="cam-shot-divider">·</span>
            <span className="cam-shot-label">
              {cameraShots[activeCamera.id]?.angle || '—'}
            </span>
          </div>
        </div>
      </div>
    )
  }
))

export default CameraPanelInspector
