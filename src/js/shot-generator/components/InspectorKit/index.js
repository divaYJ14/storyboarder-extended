import React, { useState } from 'react'
import { NumberSlider, textFormatters } from '../NumberSlider'

// Gemeinsame Bausteine der Inspektoren (Figur, Objekt, Licht, Bild, Volumen, Pfeil, World) – gleiche Optik wie der Kamera-Inspector.
// Klassen: .insp-* (siehe shot-generator.css, Abschnitt "Inspektoren S4"), Zahlenfelder/Schalter kommen aus NumberSlider/Checkbox/ColorSelect, die unter .insp umgestylt sind.

const readOpen = (key, fallback) => {
  if (!key) return fallback
  try { const v = localStorage.getItem('sg.fold.' + key); return v === null ? fallback : v === '1' } catch (e) { return fallback }
}
const writeOpen = (key, open) => {
  if (!key) return
  try { localStorage.setItem('sg.fold.' + key, open ? '1' : '0') } catch (e) {}
}

// Kopf: Name fett, Typ gedimmt. Klick auf den Namen = umbenennen (onRename)
export const InspHead = ({ name, type, onRename }) => (
  <div className="cam-head insp-head">
    <span className={'cam-head__name' + (onRename ? ' insp-head__name--link' : '')} title={onRename ? 'Rename' : undefined} onClick={onRename}>{name}</span>
    <span className="cam-head__shot insp-head__type">{type}</span>
  </div>
)

// Offener Abschnitt mit Titel (12 fett) und optional aktuellem Wert rechts
export const Section = ({ title, value, children, className }) => (
  <div className={'cam-section' + (className ? ' ' + className : '')}>
    <div className="cam-section-title">
      {title}
      {value != null && value !== '' && <span className="cam-section-value">{value}</span>}
    </div>
    {children}
  </div>
)

// Einklappbare Zeile mit aktuellem Wert rechts (Inhalt wird erst beim Aufklappen erzeugt). storageKey merkt den Zustand.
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

// Zeile mit Label links (11, gedimmt) und beliebigem Inhalt rechts
export const Row = ({ label, children }) => (
  <div className="insp-row">
    <div className="insp-row__label">{label}</div>
    <div className="insp-row__field">{children}</div>
  </div>
)

// Knopf im Token-Stil (24 px)
export const Btn = ({ children, onClick, disabled, title }) => (
  <a href="#" className={'insp-btn' + (disabled ? ' insp-btn--disabled' : '')} title={title}
     onClick={e => { e.preventDefault(); if (!disabled && onClick) onClick(e) }}>{children}</a>
)

export const metersText = m => (typeof m === 'number' ? m.toFixed(2) + ' m' : '')

const r2 = n => (Math.round(n * 100) / 100).toFixed(2)
export const posValue = o => `${r2(o.x)}, ${r2(o.y)}, ${r2(o.z)}`

// X / Y / Z als Zahlenfelder (Ziehen oder Doppelklick zum Tippen)
export const XYZ = ({ sceneObject, updateObject }) => (
  <React.Fragment>
    {['x', 'y', 'z'].map(k => (
      <NumberSlider key={k} label={k.toUpperCase()} value={sceneObject[k]} min={-30} max={30}
        onSetValue={v => updateObject(sceneObject.id, { [k]: v })} textFormatter={textFormatters.imperialToMetric}/>
    ))}
  </React.Fragment>
)
