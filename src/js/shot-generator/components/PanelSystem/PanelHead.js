// Panel header: view name with menu (or shot camera display), maximize, separate window
import React, { useState, useEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import { getSceneObjects, getActiveCamera } from '../../../shared/reducers/shot-generator'
import { VIEWS } from '../../utils/panelLayout'
import PanelIcon from './PanelIcon'
import FrameMenu from './FrameMenu'
import { focalLengthMm } from '../../utils/shotChips'
import { tipProps } from '../Tip'

const GROUPS = [
  { key: 'through', title: 'LOOK THROUGH', items: ['shot', 'cameras'] },
  { key: 'set', title: 'LOOK AT THE SET', items: ['top', 'free'] },
  { key: 'tools', title: 'TOOLS', items: ['explorer', 'poses'] }
]

const ShotLabel = () => {
  const cams = useSelector(state => Object.values(getSceneObjects(state)).filter(o => o.type === 'camera'))
  const activeId = useSelector(getActiveCamera)
  const i = cams.findIndex(c => c.id === activeId)
  const c = cams[i]
  return (
    <span className="panel__head-shot">
      Shot camera
      { c && <span className="panel__head-sub">{ c.name || `Camera ${i + 1}` } · { focalLengthMm(c.fov) } mm</span> }
    </span>
  )
}

const PanelHead = ({ id, view, maximized, canDetach, detached, onView, onMaximize, onDetach, onActivate }) => {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = e => { if (!ref.current || !ref.current.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc) }
  }, [open])

  const isShot = id === 'shot'
  const label = (name) => name === 'shot' ? { label: 'Shot camera', hint: 'active' } : VIEWS[name]
  return (
    <div className="panel__head" onPointerDown={ onActivate }>
      <div className="panel__head-left" ref={ ref }>
        <a href="#" className={ 'panel__head-name' + (open ? ' open' : '') } { ...(open ? {} : tipProps('View', 'Choose what this panel shows: shot camera, free view, top view …')) }
           onClick={ e => { e.preventDefault(); setOpen(!open) } }>
          { isShot ? <ShotLabel/> : VIEWS[view].label } <PanelIcon name="caret"/>
        </a>
        { open && <div className="panel__menu">
          { GROUPS.map(g => (
            <div key={ g.key }>
              <div className="panel__menu-title">{ g.title }</div>
              { g.items.map(name => {
                const disabled = false
                const item = label(name)
                return (
                  <a href="#" key={ name }
                     className={ 'panel__menu-item' + (name === view ? ' active' : '') + (disabled ? ' disabled' : '') }
                     onClick={ e => { e.preventDefault(); if (disabled) return; setOpen(false); onView(name) } }>
                    <span>{ item.label }</span><small>{ item.hint }</small>
                  </a>
                )
              }) }
            </div>
          )) }
        </div> }
      </div>
      <div className="panel__head-right">
        { isShot && <FrameMenu/> }
        {/* Ground dark/light moved to World › Ground */}
        { view === 'top' && <a href="#" className="panel__text-btn" { ...tipProps('Fit', 'Zoom to show all objects. Wheel zooms at the pointer, right or middle drag pans.') }
             onClick={ e => { e.preventDefault(); window.dispatchEvent(new Event('sg:top-view-fit')) } }>Fit</a> }
        { canDetach && <a href="#" className={ 'panel__btn' + (detached ? ' active' : '') } { ...tipProps('Own window', 'Open this view in its own window, e.g. on a second monitor.') }
             onClick={ e => { e.preventDefault(); onDetach() } }><PanelIcon name="window"/></a> }
        <a href="#" className={ 'panel__btn' + (maximized ? ' active' : '') } { ...(maximized ? tipProps('Restore', 'Back to the layout.', 'Esc') : tipProps('Maximize', 'Fill the whole viewport area with this view.')) }
           onClick={ e => { e.preventDefault(); onMaximize() } }><PanelIcon name={ maximized ? 'restore' : 'maximize' }/></a>
      </div>
    </div>
  )
}

export default PanelHead
