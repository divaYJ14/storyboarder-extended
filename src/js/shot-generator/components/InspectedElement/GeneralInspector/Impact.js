import React, { useCallback, useEffect, useState } from 'react'

import { NumberSlider } from '../../NumberSlider'
import Checkbox from '../../Checkbox'
import { Section, Fold, XYZ, posValue, Row, Btn } from '../../InspectorKit'
import { fxStateTime, setFxPreview, hasTimeline } from '../../../utils/fxClock'
import { IMPACT_DURATION } from '../../../utils/impactFx'

const r2 = v => Math.round(v * 100) / 100

// Bullet impact (type 'fx', fxType 'impact')
const ImpactInspector = React.memo(({ updateObject, sceneObject }) => {
  const { id } = sceneObject
  const startTime = sceneObject.startTime || 0
  const size = sceneObject.size || 1
  const smoke = sceneObject.smoke == null ? 1 : sceneObject.smoke

  const reroll = useCallback(() => updateObject(id, { seed: Math.floor(Math.random() * 1e6) }), [id])
  const setSize = useCallback(size => updateObject(id, { size }), [id])
  const setSmoke = useCallback(smoke => updateObject(id, { smoke }), [id])
  const setStart = useCallback(startTime => updateObject(id, { startTime: r2(startTime) }), [id])
  const setVisibleToCam = useCallback(() => updateObject(id, { visibleToCam: !sceneObject.visibleToCam }), [id, sceneObject.visibleToCam])

  // current state time (scene time - start time, or preview), polled: the timeline lives outside Redux
  const [stateTime, setStateTime] = useState(() => fxStateTime(id, startTime))
  const [timeline, setTimeline] = useState(hasTimeline())
  useEffect(() => {
    const tick = () => { setStateTime(fxStateTime(id, startTime)); setTimeline(hasTimeline()) }
    tick()
    const h = setInterval(tick, 100)
    return () => clearInterval(h)
  }, [id, startTime])

  const setPreview = useCallback(value => {
    setFxPreview(id, startTime, value)
    setStateTime(value)
  }, [id, startTime])

  const shown = Math.max(0, Math.min(IMPACT_DURATION, stateTime))
  const stateText = stateTime < 0 ? 'before impact' : `${r2(stateTime).toFixed(2)} s`

  return (
    <React.Fragment>
      <Section title="Effect" value={`seed ${sceneObject.seed}`}>
        <Row label="Variation">
          <Btn onClick={reroll} title="New random hole, splinters and cloud">Re-roll</Btn>
        </Row>
        <NumberSlider label="Size" value={size} min={0.25} max={3} step={0.05} onSetValue={setSize}/>
        <NumberSlider label="Smoke" value={smoke} min={0} max={2} step={0.05} onSetValue={setSmoke}/>
        <Checkbox label="Visible to camera" checked={sceneObject.visibleToCam} onClick={setVisibleToCam}/>
      </Section>

      <Section title="Time" value={stateText}>
        <NumberSlider label="Start time" value={startTime} min={-5} max={30} step={0.05} onSetValue={setStart}/>
        <NumberSlider label="Preview" value={shown} min={0} max={IMPACT_DURATION} step={0.02} onSetValue={setPreview}/>
        <div className="fx-time-hint">
          {timeline
            ? 'State = scene time − start time. Preview moves the playhead.'
            : 'No timeline on this board: the preview time is shown.'}
        </div>
      </Section>

      <Fold title="Position" value={posValue(sceneObject)}>
        <XYZ sceneObject={sceneObject} updateObject={updateObject}/>
      </Fold>
    </React.Fragment>
  )
})

export default ImpactInspector
