import React, {useCallback, useRef, useEffect, useState} from 'react'
import {connect} from 'react-redux'

const remote = require('@electron/remote')
// dialogs in the app look
const appDialog = require('../../../window/dialog')
const {dialog} = remote

import {
  getSceneObjects,
  getSelections,
  getActiveCamera, selectObject, deleteObjects, updateObject,
  setActiveCamera, getWorld
} from './../../../shared/reducers/shot-generator'

import deepEqualSelector from './../../../utils/deepEqualSelector'
import Item from './Item'
const { focalLengthMm } = require('../../../shared/focal-length')
import clampElementToView from '../../../utils/clampElementToView'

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

const ItemList = React.memo(({sceneObjects, selections, activeCamera, world, selectObject, deleteObjects, updateObject, setActiveCamera, withState}) => {
  const listRef = useRef(null)
  const [filter, setFilter] = useState('')
  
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
    return { cat, items }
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
          {sections.map(({ cat, items }) => (
              <div className="scene-group" key={cat.id}>
                <div className="scene-group__head">
                  <span>{cat.title.charAt(0) + cat.title.slice(1).toLowerCase()}</span>
                  <span className="scene-group__count">{items.filter(o => !o.group).length}</span>
                </div>
                {items.map(renderItem)}
              </div>
          ))}
          {!sections.length && <div className="scene-list__empty">{query ? 'Nothing matches.' : 'The scene is empty.'}</div>}
        </div>
        <div
            className={'scene-list__world' + (selections.length === 0 ? ' selected' : '')}
            onClick={e => onSelectItem(e, null)}
            title="World settings: ground, room, background, light"
        >
          <span className="scene-list__world-name">World</span>
          <span className="scene-list__world-info">{worldInfo(world)}</span>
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
  withState: (fn) => (dispatch, getState) => fn(dispatch, getState())
}

export default connect(mapStateToProps, mapDispatchToProps)(ItemList)
