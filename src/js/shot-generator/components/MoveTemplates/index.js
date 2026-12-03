// "Camera move" panel: opened by the timeline button, shown in the right column instead of the inspector.
// Pick a template (Push in, Arc, Dolly zoom ...), set 1-3 values, "Create keys" writes the camera's
// keyframes in one undo step (one updateObject, like "Set key"). Math: utils/moveTemplates.js.
// While open, top view and free view draw the keys it would create as a dashed path (keyframeView).
import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { connect } from 'react-redux'
import classNames from 'classnames'
import { updateObject, getSceneObjects, getActiveCamera, getSelections } from '../../../shared/reducers/shot-generator'
import { keyframesOf, shotLengthOf, snap, timecode, FPS } from '../../../shared/keyframes'
import { TEMPLATES, GROUPS, AMOUNTS, templateOf, pivotCandidates, findPivot, depthPoint, defaultsFor, buildMove, mergeMove, replacedKeys } from '../../utils/moveTemplates'
import { MOVE_LABELS, classifyMove } from '../../utils/moveKeys'
import { describe } from '../../../exporters/pdf/move-info'
import { usePlayhead, getPlayhead, seek, setMovePanelOpen, setMovePreview } from '../../utils/keyframeView'

const nameOf = cam => cam.name || cam.displayName || 'Camera'
const AUTO = 'auto', POINT = 'point'

// Text field instead of type=number: Chromium shows numbers with the system's decimal comma (0,5 on
// German Windows). Here it is always a point; a typed comma is accepted, arrow keys step by `step`.
const parseNum = t => parseFloat(String(t).replace(',', '.'))
const fmtNum = v => String(Math.round(v * 100) / 100)
const NumField = ({ value, min, max, step, onChange }) => {
  const [text, setText] = useState(fmtNum(value))
  const [editing, setEditing] = useState(false)
  useEffect(() => { if (!editing) setText(fmtNum(value)) }, [value, editing])
  const clamp = v => Math.min(max, Math.max(min, v))
  const commit = t => { const v = parseNum(t); if (isFinite(v) && v > 0) onChange(v) }
  return (
    <input type="text" inputMode="decimal" spellCheck={false} className="mt-num" value={text}
      onFocus={() => setEditing(true)}
      onBlur={() => { setEditing(false); setText(fmtNum(value)) }}
      onChange={e => { setText(e.target.value); commit(e.target.value) }}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter') e.target.blur()
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const v = clamp(Math.round(((parseNum(text) || 0) + (e.key === 'ArrowUp' ? step : -step)) * 100) / 100)
          setText(fmtNum(v))
          if (v > 0) onChange(v)
        }
      }}/>
  )
}

const Seg = ({ options, value, onChange }) => (
  <span className="mt-seg">
    {options.map(o => (
      <button key={o.value} className={classNames({ on: value === o.value })} title={o.title}
        onClick={() => onChange(o.value)}>{o.label}</button>
    ))}
  </span>
)

const MoveTemplates = ({ cam, sceneObjects, selections, board, aspectRatio, world, updateObject }) => {
  const playhead = usePlayhead()
  const [id, setId] = useState('push-in')
  const [dir, setDir] = useState(0)
  const [amount, setAmount] = useState(null)       // null = template default
  const [pivotSel, setPivotSel] = useState(AUTO)
  const [currentIs, setCurrentIs] = useState('start')
  const [mode, setMode] = useState('whole')
  const [ease, setEase] = useState('smooth')

  const template = templateOf(id)
  const shotLen = shotLengthOf(board)
  const pose = cam ? { x: cam.x, y: cam.y, z: cam.z, rotation: cam.rotation, tilt: cam.tilt, roll: cam.roll || 0, fov: cam.fov } : null

  // pivot: selected figure/object, else the nearest character in front, else a point in front
  const candidates = useMemo(() => (cam ? pivotCandidates(sceneObjects, cam) : []), [sceneObjects, cam])
  const autoPivot = useMemo(() => (cam ? findPivot(sceneObjects, selections, cam) : null), [sceneObjects, selections, cam])
  const pivot = pivotSel === AUTO ? autoPivot
    : pivotSel === POINT ? (cam && depthPoint(cam, autoPivot && autoPivot.depth > 0.3 ? autoPivot.depth : 3))
    : (candidates.find(c => c.id === pivotSel) || autoPivot)

  const defaults = useMemo(() => (cam ? defaultsFor(id, cam, pivot) : {}), [id, cam && cam.id, pivot && pivot.id, pivotSel])
  const value = amount == null ? defaults.amount : amount
  const range = template ? AMOUNTS[template.amount] : null

  const t0 = mode === 'playhead' ? snap(playhead || 0) : 0
  const tooShort = shotLen - t0 < 2 / FPS
  const oldKeys = keyframesOf(cam)

  const keys = useMemo(() => {
    if (!cam || !template || tooShort) return []
    return buildMove({ id, dir, amount: value, pose, pivot, currentIs, t0, t1: shotLen, ease })
  }, [cam, id, dir, value, pivot && pivot.point.join(), currentIs, t0, shotLen, ease, tooShort])

  // dashed path in top view / free view while the panel is open
  useEffect(() => { setMovePreview(cam && keys.length > 1 ? { cameraId: cam.id, keys } : null) }, [keys, cam && cam.id])
  useEffect(() => () => setMovePreview(null), [])

  const close = useCallback(() => setMovePanelOpen(false), [])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const create = () => {
    if (!cam || keys.length < 2) return
    updateObject(cam.id, { keyframes: mergeMove(oldKeys, keys, mode, t0) })
    const at = getPlayhead()
    close()
    seek(at == null ? t0 : at) // camera shows the new pose at the playhead
  }

  if (!cam) {
    return <div className="move-templates"><div className="mt-head"><b>Camera move</b><span className="mt-spacer"/><button className="mt-x" onClick={close}>×</button></div><div className="mt-empty">No camera.</div></div>
  }

  // preview line = text of the existing recognizer (board arrow and PDF)
  const first = keys[0], last = keys[keys.length - 1]
  let label = null
  if (keys.length > 1) {
    let d = null
    try { d = describe(first, last, aspectRatio, sceneObjects, world) } catch (e) {}
    label = d ? d.head : (MOVE_LABELS[classifyMove(first, last)] || 'Move').toUpperCase()
  }
  const replaced = replacedKeys(oldKeys, mode, t0)
  const pivotLabel = p => `${p.name}${p.dist ? ' · ' + p.dist.toFixed(1) + ' m' : ''}`

  return (
    <div className="move-templates">
      <div className="mt-head">
        <b>Camera move</b><span className="mt-cam"> · {nameOf(cam)}</span>
        <span className="mt-spacer"/>
        <button className="mt-x" title="Close (Esc)" onClick={close}>×</button>
      </div>

      <div className="mt-list">
        {GROUPS.map(g => (
          <div key={g} className="mt-group">
            <span className="mt-group-label">{g}</span>
            <span className="mt-chips">
              {TEMPLATES.filter(t => t.group === g).map(t => (
                <button key={t.id} className={classNames('mt-chip', { on: t.id === id })}
                  onClick={() => { setId(t.id); setAmount(null); setDir(0) }}>{t.label}</button>
              ))}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-values">
        {template.dirs && (
          <div className="mt-row">
            <span className="mt-label">Direction</span>
            <Seg value={dir} onChange={setDir} options={template.dirs.map((label, i) => ({ value: i, label }))}/>
          </div>
        )}
        {range && (
          <div className="mt-row">
            <span className="mt-label">{range.label}</span>
            <span className="mt-amount">
              <input type="range" min={range.min} max={range.max} step={range.step} value={value}
                onChange={e => setAmount(Number(e.target.value))}/>
              <NumField value={value} min={range.min} max={range.max} step={range.step} onChange={setAmount}/>
              <span className="mt-unit">{range.unit}</span>
            </span>
          </div>
        )}
        {template.pivot && (
          <div className="mt-row">
            <span className="mt-label">{id === 'arc' ? 'Around' : 'Subject'}</span>
            <select className="cam-select mt-select" value={pivotSel} onChange={e => setPivotSel(e.target.value)}>
              <option value={AUTO}>{autoPivot ? `Auto · ${pivotLabel(autoPivot)}` : 'Auto'}</option>
              {candidates.map(c => <option key={c.id} value={c.id}>{pivotLabel(c)}</option>)}
              <option value={POINT}>Point at subject depth</option>
            </select>
          </div>
        )}
        <div className="mt-row">
          <span className="mt-label">Current view</span>
          <Seg value={currentIs} onChange={setCurrentIs} options={[{ value: 'start', label: 'Is start' }, { value: 'end', label: 'Is end' }]}/>
        </div>
        <div className="mt-row">
          <span className="mt-label">Time</span>
          <Seg value={mode} onChange={setMode} options={[
            { value: 'whole', label: 'Whole shot', title: 'Replaces all keys of the camera' },
            { value: 'playhead', label: 'From playhead', title: 'Keeps the keys before the playhead' }
          ]}/>
        </div>
        <div className="mt-row mt-row--sub">
          <span className="mt-label"/>
          <span className="mt-time">{timecode(t0)} – {timecode(shotLen)}</span>
        </div>
        <div className="mt-row">
          <span className="mt-label">Ease</span>
          <Seg value={ease} onChange={setEase} options={[{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }]}/>
        </div>
      </div>

      <div className="mt-preview">
        {tooShort
          ? <div className="mt-warn">Playhead is at the end of the shot – move it back or use Whole shot.</div>
          : <div className="mt-line">Board arrow and PDF: <b>{label || '—'}</b> · {keys.length} keys</div>}
        {!tooShort && replaced.length > 0 && (
          <div className="mt-warn">
            {mode === 'whole'
              ? `Replaces the ${replaced.length === 1 ? 'key' : replaced.length + ' keys'} of ${nameOf(cam)}`
              : `Replaces ${replaced.length === 1 ? '1 key' : replaced.length + ' keys'} from ${timecode(t0)} on`}
          </div>
        )}
        <div className="mt-actions">
          <button className="mt-cancel" onClick={close}>Cancel</button>
          <button className="mt-create" disabled={keys.length < 2} onClick={create}>Create keys</button>
        </div>
      </div>
    </div>
  )
}

export default connect(
  state => {
    const sceneObjects = getSceneObjects(state)
    const activeCamera = getActiveCamera(state)
    return {
      sceneObjects,
      cam: activeCamera ? sceneObjects[activeCamera] : null,
      selections: getSelections(state),
      board: state.board,
      aspectRatio: state.aspectRatio,
      world: state.undoable.present.world
    }
  },
  { updateObject }
)(MoveTemplates)
