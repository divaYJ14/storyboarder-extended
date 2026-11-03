import React, {useState, useEffect, useCallback, useMemo} from 'react'
import { formatters, NumberSlider, transforms } from '../../NumberSlider'

const BoneInspector = ({ sceneObject, selectedBone, updateCharacterSkeleton }) => {
  const [render, setRender] = useState(false)
  let bone = useMemo(() => Object.values(sceneObject.skeleton).find(object => object.id === selectedBone), [sceneObject, selectedBone])
  const createOnSetValue = useCallback((key, transform) => value => {
    updateCharacterSkeleton({
      id: sceneObject.id,
      name: bone.name,
      rotation: {
        x: bone.rotation.x,
        y: bone.rotation.y,
        z: bone.rotation.z,
        [key]: transform(value)
      }
    })
  }, [bone])

  const transfromValue = (key) => THREE.Math.radToDeg(bone.rotation[key]) 

  // the posePresetId and skeleton will change synchronously
  // but the three scene will not have updated bones until SceneManager renders
  // so for now, just wait until that has probably happened :/
  useEffect(() => {
    setRender(false)

    setTimeout(() => {
      setRender(true)
    }, 1)
  }, [sceneObject.posePresetId])

  const field = key => (
    <NumberSlider
      label={key.toUpperCase()}
      min={ -180 }
      max={ 180 }
      step={ 1 }
      value={ transfromValue(key) }
      onSetValue={ createOnSetValue(key, THREE.Math.degToRad) }
      transform={ transforms.degrees }
      formatter={ formatters.degrees }/>
  )

  return (!bone && <div/> )|| <div className="insp-bone">
        <div className="cam-hint insp-bone__name">{ bone.name }</div>
        { field('x') }
        { field('y') }
        { field('z') }
    </div>
}

export default BoneInspector
