import React, { useState, useEffect, useRef } from 'react'
import ReactDOM from 'react-dom'
import { NumberSlider, textFormatters } from '../NumberSlider'
import LineIcon from '../LineIcon'
import { tipProps } from '../Tip'

// Shared building blocks of the inspectors (character, object, light, image, volume, arrow, world) – same look as the camera inspector.
// Classes: .insp-* (see shot-generator.css, section "Inspectors"), number fields/toggles come from NumberSlider/Checkbox/ColorSelect, restyled under .insp.
// Explanation pop-ups: FoldRow/Fold/Section/Row take tip="sentence" (shown with the title/label as heading),
// Btn takes tip="sentence" (heading = button text) and keys="Ctrl+…". See components/Tip.
const labelTip = (label, tip, keys) => (tip ? tipProps(typeof label === 'string' ? label.replace(/…$/, '') : '', tip, keys) : {})

const readOpen = (key, fallback) => {
  if (!key) return fallback
  try { const v = localStorage.getItem('sg.fold.' + key); return v === null ? fallback : v === '1' } catch (e) { return fallback }
}
const writeOpen = (key, open) => {
  if (!key) return
  try { localStorage.setItem('sg.fold.' + key, open ? '1' : '0') } catch (e) {}
}

// Header like the camera inspector: type icon, name bold (click = rename), second line dimmed (sub, else the type)
export const InspHead = ({ name, type, sub, icon, onRename }) => (
  <div className="cam-head insp-head">
    {icon && <span className="cam-head__avatar"><LineIcon name={icon}/></span>}
    <span className="cam-head__text">
      <span className={'cam-head__name' + (onRename ? ' insp-head__name--link' : '')} {...(onRename ? tipProps('Rename', 'Click to give it a new name.') : {})} onClick={onRename}>{name}</span>
      <span className="cam-head__sub">{sub || type}</span>
    </span>
  </div>
)

// Fold group in the camera inspector style: caret, bold title, optional extra (e.g. key diamond), current value on the right.
// Open state is kept per group (localStorage sg.fold.<storageKey>). Clicks on "extra" don't toggle the group.
export const FoldRow = ({ title, value, extra, children, defaultOpen = false, storageKey, tip }) => {
  const [open, setOpenState] = useState(() => readOpen(storageKey, defaultOpen))
  const setOpen = v => { setOpenState(v); writeOpen(storageKey, v) }
  return (
    <div className={'cam-fold cam-fold--row' + (open ? ' cam-fold--open' : '')} data-fold={storageKey}>
      <div className="cam-fold__head" onClick={() => setOpen(!open)}>
        <i className="cam-fold__caret"/>
        <span className="cam-fold__title" {...labelTip(title, tip)}>{title}</span>
        {extra && <span className="cam-fold__extra" onClick={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()}>{extra}</span>}
        <span className="cam-fold__value">{value}</span>
      </div>
      {open && <div className="cam-fold__body">{children}</div>}
    </div>
  )
}

// Modal pop-up inside the Shot Generator window (no OS window): dark backdrop, Esc or a click beside it closes.
// Esc is left to a text field that still has text (it clears itself first), to a naming modal inside and to app dialogs.
export const Popup = ({ title, sub, tools, onClose, children, className, escapeAlways }) => {
  const ref = useRef()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.dlg-overlay')) return
      if (ref.current && ref.current.querySelector('.modal__overlay')) return
      // stacked pop-ups (e.g. a naming pop-up over the pose library): only the top one reacts
      const overlays = document.querySelectorAll('.sg-popup__overlay')
      if (ref.current && overlays.length && overlays[overlays.length - 1] !== ref.current.parentNode) return
      const t = e.target
      if (!escapeAlways && t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.value) return // search field: Esc clears it first
      e.preventDefault(); e.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return ReactDOM.createPortal(
    <div className="sg-popup__overlay" onPointerDown={e => { if (e.target === e.currentTarget) closeRef.current() }} onKeyDown={e => e.stopPropagation()}>
      <div ref={ref} className={'sg-popup insp' + (className ? ' ' + className : '')} role="dialog">
        <div className="sg-popup__head">
          <span className="sg-popup__title">{title}</span>
          {sub && <span className="sg-popup__sub">{sub}</span>}
          <span className="sg-popup__spacer"/>
          {tools}
          <a href="#" className="sg-popup__close" {...tipProps('Close', null, 'Esc', null, 'left')} onClick={e => { e.preventDefault(); closeRef.current() }}>{'✕'}</a>
        </div>
        <div className="sg-popup__body">{children}</div>
      </div>
    </div>,
    document.body
  )
}

// Small pop-up with a form (name a pose etc.): fields on top, buttons at the bottom right. Enter = primary, Esc = cancel.
export const FormPopup = ({ title, onClose, onSubmit, submitLabel = 'Save', children }) => (
  <Popup title={title} onClose={onClose} className="sg-popup--small" escapeAlways>
    <form className="sg-form" onSubmit={e => { e.preventDefault(); onSubmit() }}>
      {children}
      <div className="sg-form__buttons">
        <button type="button" className="sg-form__btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="sg-form__btn sg-form__btn--primary">{submitLabel}</button>
      </div>
    </form>
  </Popup>
)

// Open section with title (12 bold) and optionally the current value on the right
export const Section = ({ title, value, children, className, tip }) => (
  <div className={'cam-section' + (className ? ' ' + className : '')}>
    <div className="cam-section-title">
      {tip ? <span {...labelTip(title, tip)}>{title}</span> : title}
      {value != null && value !== '' && <span className="cam-section-value">{value}</span>}
    </div>
    {children}
  </div>
)

// Collapsible row with the current value on the right (content is only created when expanded). storageKey remembers the state.
export const Fold = ({ title, value, children, defaultOpen = false, storageKey, strong, tip }) => {
  const [open, setOpenState] = useState(() => readOpen(storageKey, defaultOpen))
  const setOpen = o => { setOpenState(o); writeOpen(storageKey, o) }
  return (
    <div className={'cam-fold' + (open ? ' cam-fold--open' : '') + (strong ? ' insp-fold--strong' : '')}>
      <div className="cam-fold__head" onClick={() => setOpen(!open)}>
        <span className="cam-fold__title" {...labelTip(title, tip)}>{title}</span>
        <span className="cam-fold__value">{value}</span>
        <span className="cam-fold__arrow">{open ? '\u25be' : '\u25b8'}</span>
      </div>
      {open && <div className="cam-fold__body">{children}</div>}
    </div>
  )
}

// Row with label on the left (11, dimmed) and any content on the right
export const Row = ({ label, children, className, tip }) => (
  <div className={'insp-row' + (className ? ' ' + className : '')}>
    <div className="insp-row__label" {...labelTip(label, tip)}>{label}</div>
    <div className="insp-row__field">{children}</div>
  </div>
)

// Button in token style (24 px)
// tip: one sentence; the button text is the heading (title = old name of the same prop, still accepted)
export const Btn = ({ children, onClick, disabled, title, tip, keys }) => (
  <a href="#" className={'insp-btn' + (disabled ? ' insp-btn--disabled' : '')} {...labelTip(children, tip || title, keys)}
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
