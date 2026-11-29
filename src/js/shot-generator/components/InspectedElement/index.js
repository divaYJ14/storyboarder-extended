import React, {useState} from 'react'
import {connect} from 'react-redux'
import { useTranslation } from 'react-i18next'

import {
  getSelections,
  getSceneObjects,
  updateObject
} from './../../../shared/reducers/shot-generator'

import deepEqualSelector from './../../../utils/deepEqualSelector'

import GeneralInspector from './GeneralInspector/index'
import { InspHead } from '../InspectorKit'
import Modal from '../Modal'

const ICONS = { character: 'character', object: 'object', light: 'light', image: 'image', volume: 'volume', arrow: 'arrow', fx: 'fx', attachable: 'object', camera: 'camera' }
// "adult-male" -> "adult male"; own models: file name
const modelLabel = model => model ? String(model).split(/[\\/]/).pop().replace(/\.(glb|gltf)$/i, '').replace(/[-_]+/g, ' ') : ''
const TYPE_LABELS = { character: 'Character', object: 'Object', light: 'Light', image: 'Image', volume: 'Volume', arrow: 'Arrow', fx: 'Bullet impact', attachable: 'Attachable', camera: 'Camera' }

// Header (name + type) and the type's inspector. Characters/objects bring their own libraries (pose, emotion, model ...).
const Inspector = React.memo(({id, selectedName, selectedType, selectedModel, updateObject}) => {
  const { t } = useTranslation()
  const [isModalShown, showModal] = useState(false)
  const [changedName, changeNameTo] = useState(false)

  return (
    <div className="insp" key={id}>
      { isModalShown && <Modal visible={ isModalShown } onClose={() => showModal(false)}>
        <div style={{ margin:"5px 5px 5px 5px" }}>
        {t("shot-generator.inspector.common.select-preset-name")}
        </div>
        <div className="column" style={{ flex: 1}}>
          <input
            className="modalInput"
            type="text"
            placeholder={ selectedName }
            onChange={ (value) => changeNameTo(value.currentTarget.value) }/>
        </div>
        <div className="skeleton-selector__div">
          <button
            className="skeleton-selector__button"
            onClick={() => {
              showModal(false)
              updateObject(id, { displayName: changedName, name: changedName })
            }}>
                {t("shot-generator.inspector.common.add-preset")}
          </button>
      </div>
      </Modal> }
      <InspHead name={selectedName} type={TYPE_LABELS[selectedType] || selectedType} icon={ICONS[selectedType]}
        sub={selectedType === 'character' && selectedModel ? `Character · ${modelLabel(selectedModel)}` : null}
        onRename={() => showModal(true)}/>
      <GeneralInspector key={id}/>
    </div>
  )
})

const getObjectInfo = (state) => {
  const selected = getSelections(state)[0]
  const object = getSceneObjects(state)[selected]

  if (!object) {
    return null
  }

  return {
    id: selected,
    selectedName: object.name || object.displayName,
    selectedType: object.type,
    selectedModel: object.type === 'character' ? object.model : null
  }
}

const getObjectInfoM = deepEqualSelector([getObjectInfo], (info) => info)

const mapStateToProps = (state) => getObjectInfoM(state)

const mapDispatchToProps = {
  updateObject,
}

export default connect(mapStateToProps, mapDispatchToProps)(Inspector)
