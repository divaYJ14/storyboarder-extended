// Inhalt in einem eigenen Fenster (z. B. zweiter Monitor).
// window.open('') liefert in Electron (nativeWindowOpen) ein Fenster im selben JS-Kontext:
// React rendert per Portal hinein, Store und Three-Szene werden direkt geteilt, das Fenster
// bekommt nur eine eigene WebGL-Leinwand. Schliessen des Fensters = zurueck ins Hauptfenster.
import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'

const readBounds = key => { try { return JSON.parse(localStorage.getItem(key)) } catch (e) { return null } }

// Ohne gespeicherte Lage: auf einen anderen Bildschirm als das Shot-Generator-Fenster, sonst daneben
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

// Zeiger-Ereignisse waehrend eines Zugs auch ans Hauptdokument geben: TransformControls (Drehring,
// IK-Punkte, Gelenke) lauschen beim Ziehen auf dem globalen `document`, nicht auf dem des Fensters.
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
    // relative Stylesheet-Pfade gelten fuer about:blank nur mit <base>
    const base = doc.createElement('base')
    base.href = window.location.href
    doc.head.appendChild(base)
    document.querySelectorAll('link[rel="stylesheet"], style').forEach(n => doc.head.appendChild(n.cloneNode(true)))
    doc.body.className = 'detached-window'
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
    // Shot Generator schliesst/laedt neu: Fenster mitnehmen
    const closeChild = () => { save(); w.close() }
    window.addEventListener('pagehide', closeChild)
    setWin(w)
    if (process.env.NODE_ENV === 'development') window.__detached = w // Pruef-Zugriff
    return () => {
      window.removeEventListener('pagehide', closeChild)
      closeChild()
    }
  }, [])

  return win ? ReactDOM.createPortal(children(win), win.__root) : null
}

export default DetachedWindow
