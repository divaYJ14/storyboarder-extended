import React, {useCallback, useRef, useEffect, useState} from 'react'
import ReactDOM from 'react-dom'
import {connect} from 'react-redux'
import * as THREE from 'three'

const remote = require('@electron/remote')
// dialogs in the app look
const appDialog = require('../../../window/dialog')
const {dialog} = remote

import {
  getSceneObjects,
  getSelections,
  getActiveCamera, selectObject, deleteObjects, updateObject,
  setActiveCamera, getWorld,
  duplicateObjects, groupObjects, ungroupObjects, mergeGroups,
  undoGroupStart, undoGroupEnd
} from './../../../shared/reducers/shot-generator'
import getGroupAction from '../../../utils/getGroupAction'

import deepEqualSelector from './../../../utils/deepEqualSelector'
import Item from './Item'
const { focalLengthMm } = require('../../../shared/focal-length')
import clampElementToView from '../../../utils/clampElementToView'
import LineIcon from '../LineIcon'
import KeyCommandsSingleton from '../KeyHandler/KeyCommandsSingleton'

const sortPriority = ['camera', 'character', 'object', 'image', 'arrow', 'fx', 'light', 'volume', 'group']

// Groups of the scene list (order = display order)
const CATEGORIES = [
  { id: 'cameras', title: 'CAMERAS', types: ['camera'] },
  { id: 'characters', title: 'CHARACTERS', types: ['character'] },
  { id: 'objects', title: 'OBJECTS', types: ['object'] },
  { id: 'lights', title: 'LIGHTS', types: ['light'] },
  { id: 'other', title: 'OTHER', types: ['image', 'volume', 'arrow', 'fx', 'group'] }
]

const itemName = item => (item.name || item.displayName || '')

// Pinned heads (with their children) move to the top of their group; otherwise the order stays
const pinnedFirst = (items) => {
  let blocks = []
  for (let object of items) {
    if (object.group && blocks.length) blocks[blocks.length - 1].push(object)
    else blocks.push([object])
  }
  return [].concat(...blocks.filter(b => b[0].pinned), ...blocks.filter(b => !b[0].pinned))
}

// Targets of Pin/Unpin: the selected top-level rows (a group pins as a whole)
const pinTargets = (sceneObjects, ids) => {
  let heads = ids.filter(id => sceneObjects[id] && !sceneObjects[id].group)
  return heads.length ? heads : ids.filter(id => sceneObjects[id])
}

const getSortedItems = (sceneObjectsArray) => {
  const headItems = sceneObjectsArray
    .filter(object => sortPriority.indexOf(object.type) !== -1)
    .sort((prev, current) => sortPriority.indexOf(prev.type) - sortPriority.indexOf(current.type))
    .filter(object => !!object.group === false)
  
  const sortedItems = []
  
  for (let object of headItems) {
    sortedItems.push(object)
    if (object.children) {
      sortedItems.push(...sceneObjectsArray.filter(target => target.group === object.id))
    }
  }
  
  return sortedItems
}

const isSelected = (id, selections, children = []) => {
  if (!children || children.length === 0) {
    return selections.indexOf(id) !== -1
  }
  
  const unselectedChildren = children.filter((child) => {
    return selections.indexOf(child) === -1
  })
  
  return unselectedChildren.length === 0
}

const worldInfo = (world) => {
  let parts = []
  if (world.ground) parts.push('Ground')
  if (world.room && world.room.visible) parts.push(`Room ${world.room.width}\u00d7${world.room.length} m`)
  return parts.length ? parts.join(' \u00b7 ') : 'Empty'
}

// fork: right-click menu of the scene list (app look, not the OS menu); closes on Esc, a click elsewhere or scrolling
const ContextMenu = ({ x, y, entries, onClose }) => {
  const ref = useRef(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useEffect(() => {
    // keep it inside the window
    if (ref.current) {
      const r = ref.current.getBoundingClientRect()
      setPos({ left: Math.min(x, window.innerWidth - r.width - 4), top: Math.min(y, window.innerHeight - r.height - 4) })
    }
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) onClose() }
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onClose)
    }
  }, [])
  return ReactDOM.createPortal(
    <div ref={ref} className='kf-menu scene-menu' style={{ position: 'fixed', ...pos }} onContextMenu={e => e.preventDefault()}>
      {entries.map((entry, i) => entry === '-'
        ? <div key={i} className='kf-menu-sep'/>
        : <div key={i}
            className={'kf-menu-item' + (entry.disabled ? ' disabled' : '') + (entry.danger ? ' scene-menu__danger' : '')}
            title={entry.title}
            onClick={() => { if (entry.disabled) return; onClose(); entry.onClick() }}>
            <span>{entry.label}</span>
            {entry.keys && <span className='scene-menu__keys'>{entry.keys}</span>}
          </div>
      )}
    </div>,
    document.body
  )
}

const ItemList = React.memo(({sceneObjects, selections, activeCamera, world, selectObject, deleteObjects, updateObject, setActiveCamera, duplicateObjects, groupObjects, ungroupObjects, mergeGroups, undoGroupStart, undoGroupEnd, withState}) => {
  const listRef = useRef(null)
  const [filter, setFilter] = useState('')
  const [renaming, setRenaming] = useState(null)
  const [menu, setMenu] = useState(null)

  const onStartRename = useCallback(props => { if (!props.locked) setRenaming(props.id) }, [])
  const onRenameDone = useCallback((props, value) => {
    setRenaming(null)
    if (value == null) return
    const name = value.trim()
    // empty name = back to the automatic name ("Character 2")
    if (name === (props.name || '')) return
    undoGroupStart()
    updateObject(props.id, { name: name || undefined })
    undoGroupEnd()
  }, [])
  
  const onSelectItem = useCallback((event, props) => {
    if (!props) {
      if (selections.length) {
        selectObject(null)
      }
      
      return false
    }

    let currentSelections = props.children ? [props.id, ...props.children] : [props.id]
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      if (selections.indexOf(props.id) === -1) {
        currentSelections.push(props.id, ...selections)
      } else {
        currentSelections = selections.filter(id => currentSelections.indexOf(id) === -1)
      }
    }
    
    selectObject([...new Set(currentSelections)])
    if(props.type === "camera") {
      setActiveCamera(props.id)
    }
  }, [selections])

  const onHideItem = useCallback((event, props) => {
    let nextVisibility = !props.visible
    updateObject(props.id, {visible: nextVisibility})
    if (props.children) {
      for (let child of props.children) {
        updateObject(child, {visible: nextVisibility})
      }
    }
  }, [])

  const onLockItem = useCallback((event, props) => {
    let nextAvailability = !props.locked
    updateObject(props.id, {locked: nextAvailability})
    if (props.children) {
      for (let child of props.children) {
        updateObject(child, {locked: nextAvailability})
      }
    }
  }, [])
  
  // fork: pin/unpin (context menu and key P); one undo step, pins all if any target is unpinned
  const togglePin = (ids) => {
    let sceneObjectsFull = {}
    withState((dispatch, state) => { sceneObjectsFull = getSceneObjects(state) })
    let targets = pinTargets(sceneObjectsFull, ids)
    if (!targets.length) return
    let pin = targets.some(id => !sceneObjectsFull[id].pinned)
    undoGroupStart()
    for (let id of targets) updateObject(id, { pinned: pin })
    undoGroupEnd()
  }
  const togglePinRef = useRef(null)
  togglePinRef.current = () => togglePin(selections)

  useEffect(() => {
    const keys = KeyCommandsSingleton.getInstance()
    keys.addKeyCommand({
      key: 'scene-list:pin',
      keyCustomCheck: (event) => {
        if (event.key !== 'p' && event.key !== 'P') return false
        if (event.ctrlKey || event.metaKey || event.altKey) return false
        let t = event.target
        return !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))
      },
      value: () => togglePinRef.current()
    })
    return () => keys.removeKeyCommand({ key: 'scene-list:pin' })
  }, [])

  const onDeleteItem = useCallback((event, props) => {
    appDialog.confirm({
      title: 'Delete object?',
      message: `“${props.name || props.displayName || 'This object'}” is removed from the scene.`,
      confirmLabel: 'Delete'
    })
    .then(ok => {
      if (ok) {
        let idsToRemove = props.children ? [...props.children, props.id] : [props.id]
        if(props.type === "character") {
          withState((dispatch, state) => {
            let sceneObjects = getSceneObjects(state)
            let attachableIds = Object.values(sceneObjects).filter(obj => obj.attachToId === props.id).map(obj => obj.id)
            idsToRemove = attachableIds.concat(idsToRemove)
          })
        }
        deleteObjects(idsToRemove)
      }
    })
    .catch(err => console.error(err))
  }, [])
  
  const onContextMenu = useCallback((event, props) => {
    event.preventDefault()
    event.stopPropagation()
    // right-click on an unselected row selects it first (like Explorer/Blender)
    let ids = selections
    if (selections.indexOf(props.id) === -1) {
      ids = props.children ? [props.id, ...props.children] : [props.id]
      selectObject(ids)
      if (props.type === 'camera') setActiveCamera(props.id)
    }
    setMenu({ x: event.clientX, y: event.clientY, props, ids })
  }, [selections])

  // one undo step for the merge; the name field of the merged group opens right after (own step)
  const mergeAndName = (sceneObjectsFull, groupAction) => {
    const groupIds = groupAction.groupsIds
    const dest = groupIds[0]
    const members = [...new Set([].concat(...groupIds.map(g => (sceneObjectsFull[g] && sceneObjectsFull[g].children) || []), groupAction.objectsIds))]
    if (!members.length) return
    undoGroupStart()
    selectObject(null)
    mergeGroups(groupIds, members)
    selectObject([dest, ...members])
    undoGroupEnd()
    setRenaming(dest)
  }

  const menuEntries = () => {
    const { props, ids } = menu
    const isCamera = props.type === 'camera'
    const allowDelete = !isCamera || activeCamera !== props.id
    let sceneObjectsFull = {}
    withState((dispatch, state) => { sceneObjectsFull = getSceneObjects(state) })
    const groupAction = getGroupAction(sceneObjectsFull, ids)
    const canGroup = groupAction.shouldGroup && groupAction.withoutGroup.length >= 2 && !ids.some(id => sceneObjectsFull[id] && sceneObjectsFull[id].type === 'camera')
    const entries = [
      { label: 'Rename', keys: 'Double-click', disabled: props.locked, title: props.locked ? 'Unlock it first' : undefined, onClick: () => setRenaming(props.id) },
      { label: 'Duplicate', keys: 'Ctrl+D', disabled: isCamera && false, onClick: () => {
        const toCopy = props.type === 'group' ? [props.id] : ids.filter(id => !(sceneObjectsFull[id] && sceneObjectsFull[id].group && ids.indexOf(sceneObjectsFull[id].group) !== -1))
        duplicateObjects(toCopy, toCopy.map(() => THREE.Math.generateUUID()))
      } },
      '-'
    ]
    if (!isCamera) entries.push({ label: props.visible ? 'Hide' : 'Show', onClick: () => onHideItem(null, props) })
    entries.push({ label: props.locked ? 'Unlock' : 'Lock', onClick: () => onLockItem(null, props) })
    const pinIds = pinTargets(sceneObjectsFull, ids)
    const anyUnpinned = pinIds.some(id => !sceneObjectsFull[id].pinned)
    entries.push({ label: anyUnpinned ? 'Pin to top' : 'Unpin', keys: 'P', title: 'Pinned rows stay at the top of their group', onClick: () => togglePin(ids) })
    if (canGroup) entries.push({ label: 'Group selection', keys: 'Ctrl+G', onClick: () => {
      const group = groupObjects(groupAction.objectsIds)
      selectObject([group.payload.groupId, ...group.payload.ids])
    } })
    else if (groupAction.shouldUngroup && groupAction.groupsIds.length === 1) entries.push({ label: 'Ungroup', keys: 'Ctrl+G', onClick: () => {
      const groupId = groupAction.groupsIds[0]
      const members = groupAction.objectsIds.length ? groupAction.objectsIds : (sceneObjectsFull[groupId].children || [])
      selectObject(members)
      ungroupObjects(groupId, members)
    } })
    // fork: several groups (or a group plus loose objects) become one group, then its name field opens
    else if (groupAction.shouldMerge && groupAction.groupsIds.length && !ids.some(id => sceneObjectsFull[id] && sceneObjectsFull[id].type === 'camera')) {
      const several = groupAction.groupsIds.length > 1
      entries.push({
        label: several ? 'Merge groups' : 'Add to group', keys: 'Ctrl+G',
        title: several ? 'Puts the selected groups into one group. Type the shared name right after.' : 'Puts the selected objects into the selected group.',
        onClick: () => mergeAndName(sceneObjectsFull, groupAction)
      })
    }
    entries.push('-')
    entries.push({ label: 'Delete', keys: 'Del', danger: true, disabled: !allowDelete, title: allowDelete ? undefined : 'The live camera cannot be deleted', onClick: () => onDeleteItem(null, props) })
    return entries
  }

  const sortedList = getSortedItems(sceneObjects)
  const query = filter.trim().toLowerCase()
  const visibleList = query ? sortedList.filter(o => itemName(o).toLowerCase().indexOf(query) !== -1) : sortedList

  useEffect(() => {
    if (listRef.current) {
      let selected = listRef.current.querySelector('.scene-item.selected')
      if (selected) clampElementToView(listRef.current, selected)
    }
  }, [listRef.current, selections[0]])

  const renderItem = (props, index) => {
    const allowDelete = props.type !== 'camera' || (props.type === 'camera' && activeCamera !== props.id)
    return (
      <Item
          selected={isSelected(props.id, selections, props.children)}
          index={index}
          key={props.id}
          allowDelete={allowDelete}
          activeCamera={activeCamera}
          onSelectItem={onSelectItem}
          onHideItem={onHideItem}
          onLockItem={onLockItem}
          onDeleteItem={onDeleteItem}
          onContextMenu={onContextMenu}
          renaming={renaming === props.id}
          onStartRename={onStartRename}
          onRenameDone={onRenameDone}
          {...props}
      />
    )
  }

  // Children (group) follow their head and stay in its category
  const sections = CATEGORIES.map(cat => {
    let items = []
    let inCategory = false
    for (let object of visibleList) {
      if (!object.group) inCategory = cat.types.indexOf(object.type) !== -1
      if (inCategory) items.push(object)
    }
    return { cat, items: pinnedFirst(items) }
  }).filter(section => section.items.length)

  return (
      <div className="scene-list">
        <div className="scene-list__filter">
          <input
              type="text"
              placeholder={'Filter scene\u2026'}
              value={filter}
              spellCheck={false}
              onChange={e => setFilter(e.target.value)}
              onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setFilter('') }}
          />
        </div>
        <div
            className="objects-list scene-list__body"
            ref={listRef}
            onClick={e => { if (e.target === e.currentTarget) onSelectItem(e, null) }}
        >
          <div
              className={'element scene-item scene-item--world' + (selections.length === 0 ? ' selected' : '')}
              onClick={e => onSelectItem(e, null)}
              title="World settings: ground, room, background, light"
          >
            <a className='title'>
              <span className='type'><LineIcon name='world'/></span>
              <span className='id'>World</span>
              <span className='scene-item__info'>{worldInfo(world)}</span>
            </a>
          </div>
          {sections.map(({ cat, items }) => (
              <div className="scene-group" key={cat.id}>
                <div className="scene-group__head">
                  <span>{cat.title.charAt(0) + cat.title.slice(1).toLowerCase()}</span>
                  <span className="scene-group__count">{items.filter(o => !o.group).length}</span>
                </div>
                {items.map(renderItem)}
              </div>
          ))}
          {menu && <ContextMenu x={menu.x} y={menu.y} entries={menuEntries()} onClose={() => setMenu(null)}/>}
          {!sections.length && <div className="scene-list__empty">{query ? 'Nothing matches.' : 'The scene is empty.'}</div>}
        </div>
      </div>
  )
})

const sceneObjectSelector = (state) => {
  const sceneObjects = getSceneObjects(state)
  return Object.values(sceneObjects).map((object) => {
    return {
      id:           object.id,
      displayName:  object.displayName,
      group:        object.group || null,
      children:     object.children || null,
      visible:      Boolean(object.visible),
      locked:       Boolean(object.locked),
      pinned:       Boolean(object.pinned),
      type:         object.type,
      name:         object.name,
      lensMm:       object.type === 'camera' && object.fov ? focalLengthMm(object.fov) : null
    }
  })
}
const getSceneObjectsM = deepEqualSelector([sceneObjectSelector], (sceneObjects) => sceneObjects)
const getSelectionsM = deepEqualSelector([getSelections], selections => selections)

const mapStateToProps = (state) => ({
  sceneObjects: getSceneObjectsM(state),
  selections: getSelectionsM(state),
  activeCamera: getActiveCamera(state),
  world: getWorld(state)
})

const mapDispatchToProps = {
  selectObject,
  deleteObjects,
  updateObject,
  setActiveCamera,
  duplicateObjects,
  groupObjects,
  ungroupObjects,
  mergeGroups,
  undoGroupStart,
  undoGroupEnd,
  withState: (fn) => (dispatch, getState) => fn(dispatch, getState())
}

export default connect(mapStateToProps, mapDispatchToProps)(ItemList)
