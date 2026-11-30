import { connect } from 'react-redux'
import React, { useState } from 'react'

import ItemList from '../ItemList'
import SetLibrary from '../SetLibrary'
import {
    selectObject,
    selectObjectToggle,
  
    updateObject,
    deleteObjects,
  
    selectBone,
    updateCharacterSkeleton,
    setActiveCamera,
  
    updateWorld,
    updateWorldRoom,
    updateWorldEnvironment,
    updateWorldFog,
    undoGroupStart,
    undoGroupEnd,
    getSceneObjects,
    getSelections,
    getActiveCamera,
    getSelectedBone,
    getWorld,
  
  } from '../../../shared/reducers/shot-generator'

const ElementsPanel = connect(
  state => ({
    world: getWorld(state),
    sceneObjects: getSceneObjects(state),
    selections: getSelections(state),
    selectedBone: getSelectedBone(state),
    models: state.models,
    activeCamera: getActiveCamera(state),
    storyboarderFilePath: state.meta.storyboarderFilePath
  }),
  {
    selectObject,
    selectObjectToggle,
    updateObject,
    deleteObjects,
    setActiveCamera,
    selectBone,
    updateCharacterSkeleton,
    updateWorld,
    updateWorldRoom,
    updateWorldEnvironment,
    updateWorldFog,
    undoGroupStart,
    undoGroupEnd
  }
)(
  React.memo(({ world, sceneObjects, models, selections, selectObject, selectObjectToggle, updateObject, deleteObjects, selectedBone, activeCamera, setActiveCamera, selectBone, updateCharacterSkeleton, updateWorld, updateWorldRoom, updateWorldEnvironment, updateWorldFog, storyboarderFilePath }) => {
    // Left column (fork): tabs "Scene" (tree) and "Set library" side by side; the set library is no longer a toolbar dropdown
    const [tab, setTabState] = useState(() => { try { return localStorage.getItem('sg.leftTab') === 'sets' ? 'sets' : 'scene' } catch (e) { return 'scene' } })
    const setTab = t => { setTabState(t); try { localStorage.setItem('sg.leftTab', t) } catch (e) {} }
    return (
        <div id="listing" className="left-tabs-host">
          <div className="left-tabs">
            <a href="#" className={'left-tab' + (tab === 'scene' ? ' on' : '')} data-tab="scene" onClick={e => { e.preventDefault(); if (tab !== 'scene') setTab('scene'); else if (selections.length) selectObject(null) }} title={tab === 'scene' ? 'Click again for the world settings' : undefined}>Scene</a>
            <a href="#" className={'left-tab' + (tab === 'sets' ? ' on' : '')} data-tab="sets" onClick={e => { e.preventDefault(); setTab('sets') }}>Set library</a>
          </div>
          {tab === 'scene' ? <ItemList/> : <SetLibrary panel/>}
        </div>
    )
  }
))
export default ElementsPanel
