// Set library: toolbar entry "Sets" with a dropdown. Saves the scene's environment + objects as a set
// (optionally with characters/cameras), loads, renames and deletes sets. Logic: utils/setLibrary.js.
import React, { useState, useEffect, useRef } from 'react'
import { useStore, useSelector } from 'react-redux'
import { createScenePreset, updateScenePreset, deleteScenePreset } from '../../../shared/reducers/shot-generator'
import { listSets, buildSet, applySet, persist, describe } from '../../utils/setLibrary'
import notifications from '../../../window/notifications'
const { ActionCreators } = require('redux-undo')
const dialog = require('../../../window/dialog')

const SEARCH_FROM = 8

const Caret = () => (
  <svg className="sets-caret" viewBox="0 0 32 32" width="12" height="12" aria-hidden="true">
    <path style={{ fill: 'var(--text-2)' }} d="M9 13h14l-7 8z"/>
  </svg>
)

// panel = rendered as the "Set library" tab of the left column (always open, no toolbar button)
const SetLibrary = ({ panel = false }) => {
  const store = useStore()
  const presets = useSelector(state => state.presets.scenes)
  const sets = listSets(presets)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [withCharacters, setWithCharacters] = useState(false)
  const [withCameras, setWithCameras] = useState(false)
  const [renaming, setRenaming] = useState(null)
  const [renameText, setRenameText] = useState('')
  const [query, setQuery] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = e => { if (!ref.current || !ref.current.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape' && !dialog.isOpen()) setOpen(false) }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc) }
  }, [open])

  const toggle = e => {
    e.preventDefault()
    if (!open) { setSaving(false); setRenaming(null); setQuery('') }
    setOpen(!open)
  }
  const save = () => {
    if (!name.trim()) return
    store.dispatch(createScenePreset(buildSet(store.getState(), { name, withCharacters, withCameras })))
    persist(store.getState().presets.scenes)
    notifications.notify({ message: 'Set "' + name.trim() + '" saved', level: 'ok' })
    setSaving(false); setName(''); setOpen(false)
  }
  const load = preset => {
    const n = applySet(store, preset)
    setOpen(false)
    notifications.notify({
      message: 'Set "' + preset.name + '" loaded · ' + n + (n === 1 ? ' object' : ' objects'),
      action: { label: 'Undo', onClick: () => store.dispatch(ActionCreators.undo()) }
    })
  }
  const rename = preset => {
    const t = renameText.trim()
    if (t && t !== preset.name) {
      store.dispatch(updateScenePreset(preset.id, { name: t }))
      persist(store.getState().presets.scenes)
    }
    setRenaming(null)
  }
  const remove = async preset => {
    const ok = await dialog.confirm({
      title: 'Delete set',
      message: 'Delete the set "' + preset.name + '"? This cannot be undone. Boards that used it keep their objects.',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel'
    })
    if (!ok) return
    store.dispatch(deleteScenePreset(preset.id))
    persist(store.getState().presets.scenes)
  }

  const shown = sets.filter(s => !query.trim() || s.name.toLowerCase().includes(query.trim().toLowerCase()))
  const stop = e => e.stopPropagation()

  const body = (open || panel) && <div className={ 'sets-menu' + (panel ? ' sets-menu--panel' : '') } onKeyDown={ stop }>
        { !saving
          ? <a href="#" className="sets-menu__save" onClick={ e => { e.preventDefault(); setSaving(true) } }>Save current set…</a>
          : <div className="sets-menu__form">
              <input type="text" autoFocus placeholder="Set name" value={ name } onChange={ e => setName(e.target.value) }
                     onKeyDown={ e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setSaving(false) } }/>
              <label><input type="checkbox" checked={ withCharacters } onChange={ e => setWithCharacters(e.target.checked) }/>Include characters</label>
              <label><input type="checkbox" checked={ withCameras } onChange={ e => setWithCameras(e.target.checked) }/>Include cameras</label>
              <div className="sets-menu__buttons">
                <a href="#" className="sets-menu__btn" onClick={ e => { e.preventDefault(); setSaving(false) } }>Cancel</a>
                <a href="#" className={ 'sets-menu__btn sets-menu__btn--primary' + (name.trim() ? '' : ' disabled') }
                   onClick={ e => { e.preventDefault(); save() } }>Save set</a>
              </div>
            </div> }
        <div className="sets-menu__title">SAVED SETS</div>
        { sets.length > SEARCH_FROM && <input type="text" className="sets-menu__search" placeholder="Search sets" value={ query }
               onChange={ e => setQuery(e.target.value) }/> }
        <div className="sets-menu__list">
          { shown.length === 0 && <div className="sets-menu__empty">{ sets.length ? 'No set matches' : 'No sets yet. Build a room, bridge or landscape, then save it here.' }</div> }
          { shown.map(s => (
            <div className="sets-menu__item" key={ s.id } data-set-id={ s.id }>
              { renaming === s.id
                ? <input type="text" autoFocus className="sets-menu__rename" value={ renameText } onChange={ e => setRenameText(e.target.value) }
                         onBlur={ () => rename(s) }
                         onKeyDown={ e => { if (e.key === 'Enter') rename(s); if (e.key === 'Escape') setRenaming(null) } }/>
                : <div className="sets-menu__name"><b>{ s.name }</b><small>{ describe(s) }</small></div> }
              <div className="sets-menu__actions">
                <a href="#" data-act="load" onClick={ e => { e.preventDefault(); load(s) } }>Load</a>
                <a href="#" data-act="rename" onMouseDown={ e => e.preventDefault() } onClick={ e => { e.preventDefault(); setRenaming(s.id); setRenameText(s.name) } }>Rename</a>
                <a href="#" data-act="delete" className="danger" onClick={ e => { e.preventDefault(); remove(s) } }>Delete</a>
              </div>
            </div>
          )) }
        </div>
      </div>

  if (panel) return <div className="sets-panel">{ body }</div>
  return (
    <span className="toolbar-sets-wrap" ref={ ref }>
      <a href="#" id="toolbar-sets" className={ open ? 'active' : null } onClick={ toggle }
         title="Save the environment and objects of this scene as a set, or load a saved set">
        <img className="icon" width={ 32 } height={ 32 } src="./img/shot-generator/icon-toolbar-sets.svg"/>
        <span>Sets</span><Caret/>
      </a>
      { body }
    </span>
  )
}

export default SetLibrary
