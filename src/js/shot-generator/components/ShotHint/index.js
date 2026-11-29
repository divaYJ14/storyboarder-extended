import React, { useState, useRef, useEffect, useCallback } from 'react'
import ReactDOM from 'react-dom'
import classNames from 'classnames'
import { HINTS, IMG, useShotHintsMode } from '../../utils/shotHints'
import { previewPoseFor, renderPoseImage, showPoseInPanel, restorePanel } from '../../utils/shotPreview'

const WIDTH = 240
const DELAY = 350

// Floating hint: abbreviation + full name + one sentence (+ image in variant B)
const Hint = ({ hintId, rect, mode, live, reason }) => {
  const hint = HINTS[hintId]
  const ref = useRef()
  const [pos, setPos] = useState({ left: -9999, top: -9999 })

  // below the chip, left-aligned; no room below -> above
  useEffect(() => {
    if (!ref.current) return
    let h = ref.current.offsetHeight
    let left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8))
    let top = rect.bottom + 6
    if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6)
    setPos({ left, top })
  }, [rect, mode])

  if (!hint) return null
  // disabled chips still show the static example image (plus the reason), so the hint teaches what the shot looks like
  const picture = mode === 'picture' && (live || hint.img)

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

// Chip with a hint (hintId = key in HINTS)
// getPreview() -> { shot, selections, fov, aspect, label, text } for the hover preview (only if the choice is possible)
// disabledReason: reason shown in the hint below the example image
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
    // C: the panel shows the pose immediately, the tooltip stays short
    if (mode === 'preview' && result) {
      previewing.current = showPoseInPanel(result.pose, `PREVIEW ${spec.label} · click to apply`)
    }
    timer.current = setTimeout(() => {
      if (!el.current) return
      // B: render the real scene from the pose, otherwise a static example image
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
