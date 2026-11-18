// Dashed frame + label over the shot image while a chip preview is running in the panel (variant C).
import React, { useState, useEffect } from 'react'
import { subscribePreviewLabel, getPreviewLabel } from '../../utils/shotPreview'

const ShotPreviewFrame = () => {
  const [label, setLabel] = useState(getPreviewLabel())
  useEffect(() => subscribePreviewLabel(setLabel), [])
  if (!label) return null
  const [head, ...rest] = label.split(' ')
  const [what, tail] = rest.join(' ').split(' · ')
  return (
    <div className="shot-preview-frame">
      <div className="shot-preview-frame__label"><b>{head}</b> {what}{tail ? ' · ' + tail : ''}</div>
    </div>
  )
}

export default ShotPreviewFrame
