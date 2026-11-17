// Panel-System (UI Schritt 2): die Mitte des Shot Generators ist ein Raster aus drei Panels
// (shot, p1, p2). Layout-Vorlagen (Toolbar) setzen die Anordnung, jedes Panel waehlt seine Ansicht.
// Die Panels bleiben in fester React-Reihenfolge mit festen keys, nur die Grid-Flaeche aendert sich –
// so wird die Haupt-Canvas (Speichern ins Board) nie neu gemountet.
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { useSelector } from 'react-redux'

import FreeView from '../FreeView'
import DetachedWindow from '../FreeView/DetachedWindow'
import ShotExplorerPanel from '../ShotExplorerPanel'
import PosePresetsInspector from '../InspectedElement/PosePresetsInspector'
import PanelHead from './PanelHead'
import PanelIcon from './PanelIcon'
import { getSceneObjects, getSelections } from '../../../shared/reducers/shot-generator'
import {
  LAYOUTS, VIEWS, DEFAULT_LAYOUT, usePanelPrefs, currentViews, showsView, getPrefs, setLayout, setPanelView, setShare,
  chooseViewAt, areaOf
} from '../../utils/panelLayout'
import { HUD_HEIGHT } from '../ShotHud'

const PANELS = ['shot', 'p1', 'p2']
const isFreeish = v => v === 'free' || v === 'cameras'

const PosesBody = () => {
  const hasCharacter = useSelector(state => {
    const sel = getSelections(state)[0]
    const o = sel && getSceneObjects(state)[sel]
    return !!o && o.type === 'character'
  })
  return hasCharacter
    ? <PosePresetsInspector forceLarge/>
    : <div className="panel__empty">Select a character to browse poses</div>
}

// children = Inhalt des shot-Panels (#camera-view mit der Haupt-Canvas), overlayRef = #topdown-overlay
const PanelSystem = ({ store, sourceData, overlayRef, children }) => {
  const prefs = usePanelPrefs()
  const layout = LAYOUTS[prefs.layout]
  const views = currentViews(prefs)
  const share = prefs.shares[prefs.layout]
  const [active, setActive] = useState('shot')
  const [maxed, setMaxed] = useState(null)
  const [detached, setDetached] = useState({})
  const gridRef = useRef(null)
  const bodyRefs = useRef({})
  const explorerPrev = useRef(null)
  const aspectRatio = useSelector(state => state.aspectRatio)
  const [gridSize, setGridSize] = useState({ w: 0, h: 0 })
  const [headH, setHeadH] = useState(25)

  // Rastergroesse und Kopfhoehe messen (fuer die formatgenaue Shot-Zeile in Build)
  useEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    const measure = () => {
      const r = grid.getBoundingClientRect()
      setGridSize(s => (s.w === Math.round(r.width) && s.h === Math.round(r.height)) ? s : { w: Math.round(r.width), h: Math.round(r.height) })
      const head = grid.querySelector('.panel[data-panel=shot] .panel__head')
      if (head && head.offsetHeight) setHeadH(head.offsetHeight)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(grid)
    return () => ro.disconnect()
  }, [])

  // Shot Explorer (Toolbar, Strg+J, Knopf im Inspector): p2 zeigt ihn bzw. wieder die vorige Ansicht
  useEffect(() => {
    const toggle = () => {
      const p = getPrefs()
      const v = currentViews(p)
      const holder = v.p1 === 'explorer' ? 'p1' : v.p2 === 'explorer' ? 'p2' : null
      if (holder) {
        const other = holder === 'p1' ? v.p2 : v.p1
        const prev = explorerPrev.current
        setPanelView(holder, prev && prev !== 'explorer' && (prev === 'cameras' || prev !== other) ? prev : 'cameras')
      } else {
        explorerPrev.current = v.p2
        setPanelView('p2', 'explorer')
      }
    }
    window.addEventListener('sg:toggle-shot-explorer', toggle)
    return () => window.removeEventListener('sg:toggle-shot-explorer', toggle)
  }, [])
  const explorerShown = showsView(prefs, 'explorer')
  useEffect(() => {
    const el = document.getElementById('toolbar-shot-explorer')
    if (el) el.classList.toggle('active', explorerShown)
    const btn = document.querySelector('.shot-explorer-open')
    if (btn) btn.classList.toggle('active', explorerShown)
  }, [explorerShown])

  // Esc beendet "Panel fuellt den Bereich"
  useEffect(() => {
    if (!maxed) return
    const esc = e => { if (e.key === 'Escape') setMaxed(null) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [maxed])

  // Draufsicht: die vorhandene Overlay-Canvas wird ueber den Koerper des Top-view-Panels gelegt
  const topPanel = views.p1 === 'top' ? 'p1' : views.p2 === 'top' ? 'p2' : null
  const placeOverlay = useCallback(() => {
    const ov = overlayRef.current
    const grid = gridRef.current
    if (!ov || !grid) return
    const body = topPanel && bodyRefs.current[topPanel]
    ov.classList.toggle('is-panel', !!body)
    ov.classList.toggle('is-panel-max', !!body && maxed === topPanel)
    if (!body) { ['left', 'top', 'width', 'height'].forEach(k => { ov.style[k] = '' }); return }
    const g = grid.getBoundingClientRect(), b = body.getBoundingClientRect()
    const set = (k, v) => { const s = Math.round(v) + 'px'; if (ov.style[k] !== s) ov.style[k] = s }
    set('left', b.left - g.left); set('top', b.top - g.top); set('width', b.width); set('height', b.height)
  }, [topPanel, maxed])
  useLayoutEffect(placeOverlay)
  useEffect(() => {
    const body = topPanel && bodyRefs.current[topPanel]
    if (!body) return
    const ro = new ResizeObserver(placeOverlay)
    ro.observe(body); ro.observe(gridRef.current)
    window.addEventListener('resize', placeOverlay)
    return () => { ro.disconnect(); window.removeEventListener('resize', placeOverlay) }
  }, [topPanel, placeOverlay])
  useEffect(() => () => { // Panel-System weg: Overlay wieder als kleine Ecke
    const ov = overlayRef.current
    if (ov) { ov.classList.remove('is-panel', 'is-panel-max'); ['left', 'top', 'width', 'height'].forEach(k => { ov.style[k] = '' }) }
  }, [])

  // Trennlinien ziehen
  const startDrag = (axis) => (e) => {
    e.preventDefault()
    const rect = gridRef.current.getBoundingClientRect()
    const move = ev => {
      if (axis === 'col') setShare('col', (ev.clientX - rect.left) / rect.width)
      else setShare('row', (ev.clientY - rect.top) / rect.height)
    }
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up) }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }

  const renderBody = (pid) => {
    if (pid === 'shot') return children
    const view = views[pid]
    if (isFreeish(view) && detached[pid]) {
      return <a href="#" className="panel__detached" onClick={ e => { e.preventDefault(); setDetached(d => ({ ...d, [pid]: false })) } }>
        <PanelIcon name="window"/>In own window · bring back
      </a>
    }
    switch (view) {
      case 'free':
      case 'cameras':
        return <FreeView key={ view } store={ store } sourceData={ sourceData } mode={ view }/>
      case 'explorer':
        return <ShotExplorerPanel sourceData={ sourceData }/>
      case 'poses':
        return <PosesBody/>
      default:
        return null // top: die Overlay-Canvas liegt darueber
    }
  }

  // Hat ein Panel mit dem Shot-Bild getauscht, gilt die formatgenaue Shot-Zeile nicht mehr (Trennlinie ziehbar)
  const swapped = !!(prefs.swaps && prefs.swaps[prefs.layout])
  const fitShot = layout.fitShot && !swapped
  const rowLeft = layout.rowCol === 0
  // Build: Shot-Zeile = Kopf + Spaltenbreite / Bildformat + Infozeile, damit das Shot-Bild ohne Balken sitzt
  let fitRow = null
  if (fitShot && gridSize.w > 0 && gridSize.h > 0 && aspectRatio) {
    const colW = (gridSize.w - 1) * (1 - share.col)
    const want = headH + Math.ceil(colW / aspectRatio) + HUD_HEIGHT
    fitRow = Math.round(Math.min(want, gridSize.h * 0.72))
  }
  const gridStyle = {
    gridTemplateAreas: layout.areas.map(r => '"' + r.join(' ') + '"').join(' '),
    gridTemplateColumns: 'minmax(0, ' + share.col + 'fr) minmax(0, ' + (1 - share.col) + 'fr)',
    gridTemplateRows: fitRow
      ? fitRow + 'px minmax(0, 1fr)'
      : 'minmax(0, ' + share.row + 'fr) minmax(0, ' + (1 - share.row) + 'fr)'
  }
  const showRowHandle = !maxed && !fitShot
  // Fenster fuer abgeloeste Panels
  const detachedWindows = PANELS.slice(1).filter(pid => isFreeish(views[pid]) && detached[pid])

  return (
    <div className={ 'panel-grid panel-grid--' + prefs.layout } ref={ gridRef } style={ gridStyle }>
      { PANELS.map(pid => {
        const view = pid === 'shot' ? 'shot' : views[pid]
        const isMax = maxed === pid
        return (
          <div key={ pid } className={ 'panel' + (active === pid ? ' active' : '') + (isMax ? ' is-max' : '') }
               data-panel={ pid } data-view={ view }
               style={ isMax ? undefined : { gridArea: areaOf(prefs, pid) } }
               onPointerDownCapture={ () => setActive(pid) }>
            <PanelHead id={ pid } view={ view } maximized={ isMax }
              canDetach={ isFreeish(view) } detached={ !!detached[pid] }
              onView={ v => chooseViewAt(pid, v) }
              onMaximize={ () => setMaxed(isMax ? null : pid) }
              onDetach={ () => setDetached(d => ({ ...d, [pid]: !d[pid] })) }
              onActivate={ () => setActive(pid) }/>
            <div className="panel__body" ref={ el => { bodyRefs.current[pid] = el } }>
              { renderBody(pid) }
            </div>
          </div>
        )
      }) }
      { !maxed && <div className="panel-handle panel-handle--col" style={{ left: 'calc(' + share.col * 100 + '% - 2px)' }} onMouseDown={ startDrag('col') }/> }
      { showRowHandle && <div className="panel-handle panel-handle--row"
          style={ rowLeft
            ? { left: 0, width: 'calc(' + share.col * 100 + '% - 1px)', top: 'calc(' + share.row * 100 + '% - 2px)' }
            : { left: 'calc(' + share.col * 100 + '% + 1px)', right: 0, top: 'calc(' + share.row * 100 + '% - 2px)' } }
          onMouseDown={ startDrag('row') }/> }

      { detachedWindows.map(pid => (
        <DetachedWindow key={ pid } name={ 'sg-view-' + pid } title={ 'Shot Generator – ' + VIEWS[views[pid]].label }
            storageKey={ 'sg.layout.window.' + pid } onClose={ () => setDetached(d => ({ ...d, [pid]: false })) }>
          { win => <FreeView store={ store } sourceData={ sourceData } mode={ views[pid] } ownerWindow={ win }
                     onAttach={ () => setDetached(d => ({ ...d, [pid]: false })) }/> }
        </DetachedWindow>
      )) }
      { prefs.layout === 'monitors' && <DetachedWindow name="sg-layout-window" title="Shot Generator – All cameras"
          storageKey="sg.layout.window" onClose={ () => setLayout(DEFAULT_LAYOUT) }>
        { win => <FreeView store={ store } sourceData={ sourceData } mode="cameras" ownerWindow={ win }
                   onAttach={ () => setLayout(DEFAULT_LAYOUT) }/> }
      </DetachedWindow> }
    </div>
  )
}

export default PanelSystem
