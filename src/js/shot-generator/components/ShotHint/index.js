import React, { useState, useRef, useEffect, useCallback } from 'react'
import ReactDOM from 'react-dom'
import classNames from 'classnames'
import { HINTS, IMG, useShotHintsMode } from '../../utils/shotHints'
import { previewPoseFor, renderPoseImage, showPoseInPanel, restorePanel } from '../../utils/shotPreview'

const WIDTH = 240
const DELAY = 350

// Schwebender Hinweis: Abkuerzung + voller Name + ein Satz (+ Bild in Variante B)
const Hint = ({ hintId, rect, mode, live, reason }) => {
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
  const picture = mode === 'picture' && !reason && (live || hint.img)

  return ReactDOM.createPortal(
    <div className="sg-hint" ref={ref} style={{ left: pos.left, top: pos.top, width: WIDTH }}>
      <div className="sg-hint__title">
        <span className="sg-hint__abbr">{hintId}</span>{hint.name}
      </div>
      {picture && <div className="sg-hint__pic" style={{ backgroundImage: `url(${live ? live.src : IMG + hint.img})`, ...(live ? { height: 'auto', aspectRatio: String(live.aspect) } : {}) }}/>}
      <div>{hint.text}</div>
      {reason && <div className="sg-hint__note">{reason}</div>}
      {picture && <div className="sg-hint__note">{live ? live.text : 'Example picture'}</div>}
    </div>,
    document.body
  )
}

// Chip mit Hinweis (hintId = Schluessel in HINTS)
// getPreview() -> { shot, selections, fov, aspect, label, text } fuer die Hover-Vorschau (nur wenn die Wahl moeglich ist)
// disabledReason: Grund, der im Hinweis statt des Beispielbilds steht
const HintChip = ({ hintId, label, active, disabled, disabledReason, className, onClick, getPreview, children }) => {
  const mode = useShotHintsMode()
  const [rect, setRect] = useState(null)
  const [live, setLive] = useState(null)
  const timer = useRef()
  const el = useRef()
  const previewing = useRef(false)

  const show = useCallback(() => {
    clearTimeout(timer.current)
    const spec = (!disabled && getPreview) ? getPreview() : null
    const result = spec && mode !== 'text' ? previewPoseFor(spec.shot, spec.selections) : null
    // C: das Panel zeigt die Pose sofort, der Tooltip bleibt kurz
    if (mode === 'preview' && result) {
      previewing.current = showPoseInPanel(result.pose, `PREVIEW ${spec.label} · click to apply`)
    }
    timer.current = setTimeout(() => {
      if (!el.current) return
      // B: echte Szene aus der Pose rendern, sonst statisches Beispielbild
      if (mode === 'picture' && result) {
        const src = renderPoseImage(result.pose, spec.fov, spec.aspect)
        setLive(src ? { src, text: spec.text(result), aspect: spec.aspect } : null)
      } else setLive(null)
      setRect(el.current.getBoundingClientRect())
    }, DELAY)
  }, [mode, disabled, getPreview])
  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setRect(null)
    if (previewing.current) { previewing.current = false; restorePanel() }
  }, [])
  useEffect(() => () => { clearTimeout(timer.current); if (previewing.current) restorePanel() }, [])

  return (
    <div
      ref={el}
      className={classNames('sg-chip', className, { 'sg-chip--active': active, 'sg-chip--disabled': disabled })}
      onMouseEnter={show}
      onMouseLeave={hide}
      onClick={() => { hide(); if (!disabled && onClick) onClick() }}
    >
      {children || label || hintId}
      {rect && <Hint hintId={hintId} rect={rect} mode={mode} live={live} reason={disabled ? disabledReason : null}/>}
    </div>
  )
}

export default HintChip
