import { connect } from 'react-redux'
import React from 'react'

import ItemList from '../ItemList'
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
    return (
        <div style={{flex: 1, display: "flex", flexDirection: "column"}}>
          <div id="listing" style={{flex: 1, overflow: "auto"}}>
            <ItemList/>
          </div>
        </div>
    )
  }
))
export default ElementsPanel
