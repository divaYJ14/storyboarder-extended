import React, { useState } from 'react'
import { NumberSlider, textFormatters } from '../NumberSlider'

// Shared building blocks of the inspectors (character, object, light, image, volume, arrow, world) – same look as the camera inspector.
// Classes: .insp-* (see shot-generator.css, section "Inspectors"), number fields/toggles come from NumberSlider/Checkbox/ColorSelect, restyled under .insp.

const readOpen = (key, fallback) => {
  if (!key) return fallback
  try { const v = localStorage.getItem('sg.fold.' + key); return v === null ? fallback : v === '1' } catch (e) { return fallback }
}
const writeOpen = (key, open) => {
  if (!key) return
  try { localStorage.setItem('sg.fold.' + key, open ? '1' : '0') } catch (e) {}
}

// Header: name bold, type dimmed. Click on the name = rename (onRename)
export const InspHead = ({ name, type, onRename }) => (
  <div className="cam-head insp-head">
    <span className={'cam-head__name' + (onRename ? ' insp-head__name--link' : '')} title={onRename ? 'Rename' : undefined} onClick={onRename}>{name}</span>
    <span className="cam-head__shot insp-head__type">{type}</span>
  </div>
)

// Open section with title (12 bold) and optionally the current value on the right
export const Section = ({ title, value, children, className }) => (
  <div className={'cam-section' + (className ? ' ' + className : '')}>
    <div className="cam-section-title">
      {title}
      {value != null && value !== '' && <span className="cam-section-value">{value}</span>}
    </div>
    {children}
  </div>
)

// Collapsible row with the current value on the right (content is only created when expanded). storageKey remembers the state.
export const Fold = ({ title, value, children, defaultOpen = false, storageKey, strong }) => {
  const [open, setOpenState] = useState(() => readOpen(storageKey, defaultOpen))
  const setOpen = o => { setOpenState(o); writeOpen(storageKey, o) }
  return (
    <div className={'cam-fold' + (open ? ' cam-fold--open' : '') + (strong ? ' insp-fold--strong' : '')}>
      <div className="cam-fold__head" onClick={() => setOpen(!open)}>
        <span className="cam-fold__title">{title}</span>
        <span className="cam-fold__value">{value}</span>
        <span className="cam-fold__arrow">{open ? '\u25be' : '\u25b8'}</span>
      </div>
      {open && <div className="cam-fold__body">{children}</div>}
    </div>
  )
}

// Row with label on the left (11, dimmed) and any content on the right
export const Row = ({ label, children }) => (
  <div className="insp-row">
    <div className="insp-row__label">{label}</div>
    <div className="insp-row__field">{children}</div>
  </div>
)

// Button in token style (24 px)
export const Btn = ({ children, onClick, disabled, title }) => (
  <a href="#" className={'insp-btn' + (disabled ? ' insp-btn--disabled' : '')} title={title}
     onClick={e => { e.preventDefault(); if (!disabled && onClick) onClick(e) }}>{children}</a>
)

export const metersText = m => (typeof m === 'number' ? m.toFixed(2) + ' m' : '')

const r2 = n => (Math.round(n * 100) / 100).toFixed(2)
export const posValue = o => `${r2(o.x)}, ${r2(o.y)}, ${r2(o.z)}`

// X / Y / Z as number fields (drag or double-click to type)
export const XYZ = ({ sceneObject, updateObject }) => (
  <React.Fragment>
    {['x', 'y', 'z'].map(k => (
      <NumberSlider key={k} label={k.toUpperCase()} value={sceneObject[k]} min={-30} max={30}
        onSetValue={v => updateObject(sceneObject.id, { [k]: v })} textFormatter={textFormatters.imperialToMetric}/>
    ))}
  </React.Fragment>
)
