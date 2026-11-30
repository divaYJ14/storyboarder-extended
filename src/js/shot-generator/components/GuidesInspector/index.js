import React from 'react'
import classNames from 'classnames'
import { updateObject, getSceneObjects, getActiveCamera } from '../../../shared/reducers/shot-generator'
import { connect } from 'react-redux'
import Icon from '../Icon'
import { useTranslation } from 'react-i18next'
import { guidesOf } from '../../utils/cameraGuides'
const preventDefault = (fn, ...args) => e => {
    e.preventDefault()
    fn(e, ...args)
  }

// fork: guides are a setting of the active camera (camera.guides), default off – see utils/cameraGuides
const GuidesInspector = connect(
  state => {
    const camera = getSceneObjects(state)[getActiveCamera(state)]
    return { camera, ...guidesOf(camera) }
  },
  {
    updateObject
  }
)(
(({
  camera,
  center, thirds, eyeline,
  updateObject
}) => {
  const { t } = useTranslation()
  if (!camera) return null
  const toggle = key => updateObject(camera.id, { guides: { ...guidesOf(camera), [key]: !guidesOf(camera)[key] } })
  return<div className="guides-inspector">
        <div className="row">
          <div className="guides-inspector__label">{t('shot-generator.guides-inspector.guides')}</div>
            <div className="round-buttons-panel">
                <a href="#"
                  title="Center"
                  className={ classNames({ active: center }) }
                  onClick={ preventDefault(() => toggle("center")) }>
                <Icon src="icon-guides-center"/>
                </a>
                <a href="#"
                  title="Rule of thirds"
                  className={ classNames({ active: thirds }) }
                  onClick={ preventDefault(() => toggle("thirds")) }>
                <Icon src="icon-guides-thirds"/>
                </a>
                <a href="#"
                  title="Eyeline"
                  className={ classNames({ active: eyeline }) }
                  onClick={ preventDefault(() => toggle("eyeline")) }>
                <Icon src="icon-guides-eyeline"/>
                </a>
              </div>
        </div>
    </div>
}))

export default GuidesInspector
