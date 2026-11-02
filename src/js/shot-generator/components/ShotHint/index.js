import React, { useState, useRef, useEffect, useCallback } from 'react'
import ReactDOM from 'react-dom'
import classNames from 'classnames'
import { HINTS, IMG, useShotHintsMode } from '../../utils/shotHints'

const WIDTH = 240
const DELAY = 350

// Schwebender Hinweis: Abkuerzung + voller Name + ein Satz (+ Bild in Variante B)
const Hint = ({ hintId, rect, mode }) => {
  const hint = HINTS[hintId]
  const ref = useRef()
  const [pos, setPos] = useState({ left: -9999, top: -9999 })

  // unter dem Chip, links buendig; unten kein Platz -> darueber
  useEffect(() => {
    if (!ref.current) return
    let h = ref.current.offsetHeight
    let left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8))
    let top = rect.bottom + 6
    if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6)
    setPos({ left, top })
  }, [rect, mode])

  if (!hint) return null
  const picture = mode === 'picture' && hint.img

  return ReactDOM.createPortal(
    <div className="sg-hint" ref={ref} style={{ left: pos.left, top: pos.top, width: WIDTH }}>
      <div className="sg-hint__title">
        <span className="sg-hint__abbr">{hintId}</span>{hint.name}
      </div>
      {picture && <div className="sg-hint__pic" style={{ backgroundImage: `url(${IMG}${hint.img})` }}/>}
      <div>{hint.text}</div>
      {hint.soon && <div className="sg-hint__note">Coming soon</div>}
      {picture && <div className="sg-hint__note">Example picture</div>}
      {mode === 'preview' && !hint.soon && <div className="sg-hint__note">Preview in panel: not available yet, showing text only</div>}
    </div>,
    document.body
  )
}

// Chip mit Hinweis (hintId = Schluessel in HINTS)
const HintChip = ({ hintId, label, active, disabled, className, onClick, children }) => {
  const mode = useShotHintsMode()
  const [rect, setRect] = useState(null)
  const timer = useRef()
  const el = useRef()

  const show = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => el.current && setRect(el.current.getBoundingClientRect()), DELAY)
  }, [])
  const hide = useCallback(() => { clearTimeout(timer.current); setRect(null) }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <div
      ref={el}
      className={classNames('sg-chip', className, { 'sg-chip--active': active, 'sg-chip--disabled': disabled })}
      onMouseEnter={show}
      onMouseLeave={hide}
      onClick={() => { hide(); if (!disabled && onClick) onClick() }}
    >
      {children || label || hintId}
      {rect && <Hint hintId={hintId} rect={rect} mode={mode}/>}
    </div>
  )
}

export default HintChip
