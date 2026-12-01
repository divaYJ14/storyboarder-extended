// Content in a separate window (e.g. a second monitor).
// window.open('') returns a window in the same JS context in Electron (nativeWindowOpen):
// React renders into it via a portal, the store and Three scene are shared directly, the window
// only gets its own WebGL canvas. Closing the window = back to the main window.
import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'

const readBounds = key => { try { return JSON.parse(localStorage.getItem(key)) } catch (e) { return null } }

// Without a saved position: on a different screen than the Shot Generator window, otherwise next to it
const defaultBounds = () => {
  try {
    const remote = require('@electron/remote')
    const { screen } = remote
    const own = screen.getDisplayMatching(remote.getCurrentWindow().getBounds())
    const other = screen.getAllDisplays().find(d => d.id !== own.id)
    const wa = (other || own).workArea
    if (other) return { x: wa.x + 40, y: wa.y + 40, w: wa.width - 80, h: wa.height - 80 }
    return { x: wa.x + wa.width * 0.45, y: wa.y + 60, w: wa.width * 0.5, h: wa.height * 0.6 }
  } catch (e) {
    return { x: 80, y: 80, w: 1000, h: 640 }
  }
}

// Also pass pointer events during a drag to the main document: TransformControls (rotation ring,
// IK points, joints) listen on the global `document` while dragging, not on the window's own.
const FORWARD = ['pointermove', 'pointerup']
const forwardPointer = e => {
  if (e.type === 'pointermove' && !e.buttons) return
  document.dispatchEvent(new PointerEvent(e.type, e))
}

const DetachedWindow = ({ name, title, storageKey, onClose, children }) => {
  const [win, setWin] = useState(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const b = readBounds(storageKey) || defaultBounds()
    const features = `left=${Math.round(b.x)},top=${Math.round(b.y)},width=${Math.round(b.w)},height=${Math.round(b.h)}`
    const w = window.open('', name, features)
    if (!w) { onCloseRef.current(); return }
    const doc = w.document
    doc.title = title
    // relative stylesheet paths only work for about:blank with <base>
    const base = doc.createElement('base')
    base.href = window.location.href
    doc.head.appendChild(base)
    document.querySelectorAll('link[rel="stylesheet"], style').forEach(n => doc.head.appendChild(n.cloneNode(true)))
    doc.body.className = 'detached-window'
    // Windows: same slim app title bar as the other windows (no menu), see app-titlebar.js
    try { require('../../../window/app-titlebar').mountPlain({ kind: 'detached', doc, title }) } catch (e) {}
    const root = doc.createElement('div')
    root.className = 'detached-root'
    doc.body.appendChild(root)
    w.__root = root
    FORWARD.forEach(t => doc.addEventListener(t, forwardPointer))

    const save = () => {
      if (w.closed) return
      try { localStorage.setItem(storageKey, JSON.stringify({ x: w.screenX, y: w.screenY, w: w.innerWidth, h: w.innerHeight })) } catch (e) {}
    }
    w.addEventListener('beforeunload', () => { save(); onCloseRef.current() })
    // Shot Generator closes/reloads: take the window along
    const closeChild = () => { save(); w.close() }
    window.addEventListener('pagehide', closeChild)
    setWin(w)
    if (process.env.NODE_ENV === 'development') window.__detached = w // test access
    return () => {
      window.removeEventListener('pagehide', closeChild)
      closeChild()
    }
  }, [])

  return win ? ReactDOM.createPortal(children(win), win.__root) : null
}

export default DetachedWindow
