import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'
import ReactDOM from 'react-dom'
import LineIcon from '../LineIcon'

// Tooltips in the Shot Generator style: title (with icon), shortcut only if there is one, one sentence.
// Dark gray box, 1 px border, 3 px radius. Shows after ~600 ms hover, right away on the next button
// while one is (or was just) open, and hides on click.
//
// Usage: <a {...tipProps('Open in VR', 'Walk through this scene …', 'Ctrl+J', 'vr')}>
// One <TipLayer/> (mounted in the Editor) handles every element with data-tip, so no per-button state.
// Same look and behaviour in the windows without React: js/window/tooltips.js, CSS in css/tip.css.
// Fallback: a remaining native title="" is turned into a tip when the mouse comes over it (short label
// -> tip title, sentence -> tip with text only), so there is never a second, native hint.
// Preference "Show tooltips" (enableTooltips) off -> no tips at all.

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

let enabledPref = null
const tipsEnabled = () => {
  if (enabledPref !== null) return enabledPref
  try {
    enabledPref = require('@electron/remote').require('./prefs').getPrefs('tips').enableTooltips !== false
  } catch (e) {
    enabledPref = true
  }
  return enabledPref
}

const isSentence = t => t.length > 40 || /[.:!?]\s|[.!?]$/.test(t)
const adoptTitle = el => {
  const t = (el.getAttribute('title') || '').trim()
  el.removeAttribute('title')
  if (!t) return
  if (el.getAttribute('data-tip') && !el.dataset.tipAuto) return // a written tip wins
  el.dataset.tipAuto = '1'
  if (isSentence(t)) { el.setAttribute('data-tip', ''); el.setAttribute('data-tip-text', t) } else { el.setAttribute('data-tip', t); el.removeAttribute('data-tip-text') }
}
const findTip = target => {
  if (!target || !target.closest) return null
  // every native title on the way up becomes a tip (else the browser shows an ancestor's title as a
  // second hint); SVG <title> children are not attributes and stay. The nearest tip is shown.
  for (let a = target.closest('[title]'); a; a = a.parentElement && a.parentElement.closest('[title]')) adoptTitle(a)
  const el = target.closest('[data-tip]')
  if (!el || !(el.getAttribute('data-tip') || el.getAttribute('data-tip-text'))) return null
  return el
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
      {tip.title && <div className="sg-tip__title">
        {tip.icon && <LineIcon name={tip.icon}/>}
        <span>{tip.title}</span>
        {tip.keys && <kbd className="sg-tip__keys">{tip.keys}</kbd>}
      </div>}
      {tip.text && <div className={'sg-tip__text' + (tip.title ? '' : ' sg-tip__text--only')}>{tip.text}</div>}
    </div>,
    document.body
  )
}

export const TipLayer = () => {
  const [tip, setTip] = useState(null)
  useEffect(() => {
    if (!tipsEnabled()) {
      // no tips, but no native titles either (they would come back as the old grey hints)
      const strip = e => { const t = e.target && e.target.closest ? e.target.closest('[title]') : null; if (t) t.removeAttribute('title') }
      document.addEventListener('mouseover', strip, true)
      return () => document.removeEventListener('mouseover', strip, true)
    }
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
      const el = findTip(e.target)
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
      blocked = findTip(e.target)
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
