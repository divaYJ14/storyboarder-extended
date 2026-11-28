import React, {useCallback} from 'react'
import {Math as _Math} from 'three'

import fs from 'fs-extra'
import path from 'path'
// dialogs in the app look
const appDialog = require('../../../../window/dialog')

import {formatters, NumberSlider, transforms, textFormatters, textConstraints} from '../../NumberSlider'

import FileInput from '../../FileInput'
import Checkbox from '../../Checkbox'
import { Section, Fold, XYZ, posValue } from '../../InspectorKit'
import { useTranslation } from 'react-i18next'
const loadImages = (files, baseDir) => {
  return new Promise((resolve, reject) => {
    let projectDir = path.dirname(baseDir)
    let assetsDir = path.join(projectDir, 'models', 'images')
    fs.ensureDirSync(assetsDir)

    let dsts = []
    for (let src of files) {
      let dst = path.join(assetsDir, path.basename(src))
      try {
        fs.copySync(src, dst)
        dsts.push(dst)
      } catch (err) {
        reject(src)
      }
    }

    let ids = dsts.map(filepath => path.relative(projectDir, filepath))
    
    resolve(ids)
  })
}

const ImageInspector = React.memo(({updateObject, sceneObject, storyboarderFilePath}) => {
  const {id, ...props} = sceneObject
  const { t } = useTranslation()
  const setX = useCallback((x) => updateObject(id, {x}), [])
  const setY = useCallback((y) => updateObject(id, {y}), [])
  const setZ = useCallback((z) => updateObject(id, {z}), [])
  
  const setSize = useCallback((height) => updateObject(id, {height}), [])

  const setRotateX = useCallback((x) => updateObject(id, { rotation: {x: _Math.degToRad(x)} }), [])
  const setRotateY = useCallback((z) => updateObject(id, { rotation: {z: _Math.degToRad(z)} }), [])
  const setRotateZ = useCallback((y) => updateObject(id, { rotation: {y: _Math.degToRad(y)} }), [])

  const setOpacity = useCallback((opacity) => updateObject(id, {opacity}), [])
  
  const setVisibleToCam = useCallback(() => updateObject(id, {visibleToCam: !props.visibleToCam}), [props.visibleToCam])

  const setImageFile = useCallback((event) => {
    if (event.files.length) {
      loadImages(event.files, storyboarderFilePath)
      .then((ids) => {
        updateObject(sceneObject.id, {imageAttachmentIds: ids})
      })
      .catch((src) => appDialog.error('Could not copy the image.', String(src)))
    }
  }, [])

  const imageFileLabel = sceneObject.imageAttachmentIds[0] === 'placeholder'
    ? '(none)' 
    : sceneObject.imageAttachmentIds[0] 
    ? sceneObject.imageAttachmentIds[0].split(/[\\\/]/).pop() 
    : '(none)'

  const rot = axis => Math.round(_Math.radToDeg(props.rotation[axis]))
  return (
    <React.Fragment>
      <Section title="Image" value={imageFileLabel}>
        <FileInput
          onChange={setImageFile}
          label={t("shot-generator.inspector.image.image-file")}
          value={imageFileLabel}
          refClassName="file-input image-file-input"
        />
        <NumberSlider label={t("shot-generator.inspector.common.opacity")} value={props.opacity} min={0.1} max={1} onSetValue={setOpacity}/>
        <NumberSlider label={t("shot-generator.inspector.common.scale")} value={props.height} min={0.025} max={5} onSetValue={setSize} textConstraint={ textConstraints.sizeConstraint }/>
        <Checkbox
          label={t("shot-generator.inspector.image.visible-to-camera")}
          checked={props.visibleToCam}
          onClick={setVisibleToCam}
        />
      </Section>

      <Fold title="Position / Rotation" value={`${posValue(props)} \u00b7 ${rot('x')}, ${rot('z')}, ${rot('y')}\u00b0`}>
        <XYZ sceneObject={sceneObject} updateObject={updateObject}/>
        <NumberSlider
          label={t("shot-generator.inspector.common.rotate-x")}
          value={_Math.radToDeg(props.rotation.x)}
          min={-180}
          max={180}
          step={1}
          onSetValue={setRotateX}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
        <NumberSlider
          label={t("shot-generator.inspector.common.rotate-y")}
          value={_Math.radToDeg(props.rotation.z)}
          min={-180}
          max={180}
          step={1}
          onSetValue={setRotateY}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
        <NumberSlider
          label={t("shot-generator.inspector.common.rotate-z")}
          value={_Math.radToDeg(props.rotation.y)}
          min={-180}
          max={180}
          step={1}
          onSetValue={setRotateZ}
          transform={transforms.degrees}
          formatter={formatters.degrees}
        />
      </Fold>
    </React.Fragment>
  )
})

export default ImageInspector
