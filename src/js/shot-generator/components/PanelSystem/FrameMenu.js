// Kleines Dropdown im Kopf des Shot-camera-Panels: "Frame: Off / 2.39 / 1.85 / 4:3 / 5:4 / Custom…" (Overlay, siehe utils/frameOverlay.js)
import React, { useState, useEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import PanelIcon from './PanelIcon'
import { FRAME_PRESETS, parseRatio, useFrame, setFrame } from '../../utils/frameOverlay'

const FrameMenu = () => {
  const path = useSelector(state => state.meta.storyboarderFilePath)
  const aspect = useSelector(state => state.aspectRatio)
  const frame = useFrame(path)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [custom, setCustom] = useState(false)
  const [bad, setBad] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = e => { if (!ref.current || !ref.current.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc) }
  }, [open])

  const toggle = e => {
    e.preventDefault()
    if (!open) { setCustom(frame.mode === 'custom'); setText(frame.custom || ''); setBad(false) }
    setOpen(!open)
  }
  const pick = mode => e => { e.preventDefault(); setFrame(path, mode); setOpen(false) }
  const apply = () => {
    if (!parseRatio(text)) { setBad(true); return }
    setFrame(path, 'custom', text.trim()); setOpen(false)
  }

  return (
    <div className="panel__frame" ref={ ref }>
      <a href="#" className={ 'panel__frame-btn' + (frame.ratio ? ' on' : '') + (open ? ' open' : '') } data-frame-btn="1"
         title="Frame overlay: darken everything outside another aspect ratio" onClick={ toggle }>
        <PanelIcon name="frame"/>Frame: { frame.ratio ? frame.label : 'Off' }
      </a>
      { open && <div className="panel__menu panel__menu--right frame-menu">
        <div className="panel__menu-title">FRAME OVERLAY</div>
        { [{ key: 'off', label: 'Off', hint: '' }, ...FRAME_PRESETS].map(p => (
          <a href="#" key={ p.key } data-frame={ p.key }
             className={ 'panel__menu-item' + (frame.mode === p.key || (p.key === 'off' && !frame.ratio) ? ' active' : '') }
             onClick={ pick(p.key) }><span>{ p.label }</span><small>{ p.hint }</small></a>
        )) }
        <a href="#" data-frame="custom" className={ 'panel__menu-item' + (frame.mode === 'custom' ? ' active' : '') }
           onClick={ e => { e.preventDefault(); setCustom(true) } }>
          <span>Custom…</span><small>{ frame.mode === 'custom' ? frame.label : '' }</small>
        </a>
        { custom && <div className="frame-menu__custom">
          <input type="text" autoFocus className={ bad ? 'bad' : '' } placeholder="2.2 or 21:9" value={ text }
                 onChange={ e => { setText(e.target.value); setBad(false) } }
                 onKeyDown={ e => { e.stopPropagation(); if (e.key === 'Enter') apply() } }/>
          <a href="#" className="frame-menu__apply" onClick={ e => { e.preventDefault(); apply() } }>Set</a>
        </div> }
        <div className="frame-menu__note">Project format { Math.round(aspect * 100) / 100 }:1 stays the picture. The overlay is not part of the board image.</div>
      </div> }
    </div>
  )
}

export default FrameMenu
