import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'
import ReactDOM from 'react-dom'
import LineIcon from '../LineIcon'

// Tooltips in the Shot Generator style: title (with icon), shortcut only if there is one, one sentence.
// Dark gray box, 1 px border, 3 px radius. Shows after ~600 ms hover, right away on the next button
// while one is (or was just) open, and hides on click.
//
// Usage: <a {...tipProps('Open in VR', 'Walk through this scene …', 'Ctrl+J', 'vr')}>
// One <TipLayer/> (mounted in the Editor) handles every element with data-tip, so no per-button state.

const DELAY = 600
const CHAIN = 400 // ms after hiding in which the next tip shows without delay

export const tipProps = (title, text, keys, icon, placement) => {
  const p = { 'data-tip': title }
  if (text) p['data-tip-text'] = text
  if (keys) p['data-tip-keys'] = keys
  if (icon) p['data-tip-icon'] = icon
  if (placement) p['data-tip-place'] = placement
  return p
}

const read = el => ({
  el,
  title: el.getAttribute('data-tip'),
  text: el.getAttribute('data-tip-text'),
  keys: el.getAttribute('data-tip-keys'),
  icon: el.getAttribute('data-tip-icon'),
  place: el.getAttribute('data-tip-place') || 'bottom'
})

const Tip = ({ tip }) => {
  const ref = useRef()
  const [pos, setPos] = useState(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box || !tip.el.isConnected) return
    const r = tip.el.getBoundingClientRect()
    const w = box.offsetWidth, h = box.offsetHeight
    const W = window.innerWidth, H = window.innerHeight
    let place = tip.place
    let left, top
    if (place === 'right') {
      left = r.right + 10
      top = r.top + r.height / 2 - 16
      if (left + w > W - 4) { place = 'left'; left = r.left - 10 - w }
    } else if (place === 'left') {
      left = r.left - 10 - w
      top = r.top + r.height / 2 - 16
      if (left < 4) { place = 'right'; left = r.right + 10 }
    } else {
      left = r.left + r.width / 2 - w / 2
      top = place === 'top' ? r.top - 8 - h : r.bottom + 8
      if (place !== 'top' && top + h > H - 4) { place = 'top'; top = r.top - 8 - h }
      else if (place === 'top' && top < 4) { place = 'bottom'; top = r.bottom + 8 }
    }
    const cl = Math.max(4, Math.min(W - w - 4, left))
    top = Math.max(4, Math.min(H - h - 4, top))
    // arrow points at the element's middle, even when the box is pushed in from the window edge
    const ax = place === 'top' || place === 'bottom'
      ? Math.max(8, Math.min(w - 18, r.left + r.width / 2 - cl - 5))
      : null
    setPos({ left: cl, top, place, ax })
  }, [tip])
  return ReactDOM.createPortal(
    <div ref={ref} className={'sg-tip' + (pos ? ' sg-tip--' + pos.place : '')}
      style={pos ? { left: pos.left, top: pos.top, '--ax': pos.ax != null ? pos.ax + 'px' : undefined } : { left: -9999, top: -9999 }}>
      <div className="sg-tip__title">
        {tip.icon && <LineIcon name={tip.icon}/>}
        <span>{tip.title}</span>
        {tip.keys && <kbd className="sg-tip__keys">{tip.keys}</kbd>}
      </div>
      {tip.text && <div className="sg-tip__text">{tip.text}</div>}
    </div>,
    document.body
  )
}

export const TipLayer = () => {
  const [tip, setTip] = useState(null)
  useEffect(() => {
    let timer = null
    let current = null // element under the mouse with data-tip
    let shown = false
    let hiddenAt = 0
    let blocked = null // element clicked: no tip again until the mouse leaves it

    const hide = () => {
      clearTimeout(timer)
      if (shown) hiddenAt = Date.now()
      shown = false
      setTip(null)
    }
    const show = el => {
      shown = true
      setTip(read(el))
    }
    const onOver = e => {
      const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null
      if (el === current) return
      if (current && el !== current) blocked = null
      current = el
      clearTimeout(timer)
      if (!el || el === blocked) { if (shown) hide(); return }
      if (shown || Date.now() - hiddenAt < CHAIN) {
        show(el)
      } else {
        timer = setTimeout(() => { if (current === el && el.isConnected) show(el) }, DELAY)
      }
    }
    const onDown = e => {
      const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null
      blocked = el
      clearTimeout(timer)
      shown = false
      hiddenAt = 0
      setTip(null)
    }
    const onLeaveWindow = e => { if (!e.relatedTarget) { current = null; hide() } }
    document.addEventListener('mouseover', onOver, true)
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('mouseout', onLeaveWindow, true)
    window.addEventListener('blur', hide)
    window.addEventListener('wheel', hide, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', onOver, true)
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('mouseout', onLeaveWindow, true)
      window.removeEventListener('blur', hide)
      window.removeEventListener('wheel', hide, true)
    }
  }, [])
  return tip ? <Tip tip={tip}/> : null
}

export default TipLayer
