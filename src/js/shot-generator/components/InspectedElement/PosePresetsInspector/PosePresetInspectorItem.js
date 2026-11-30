import path from 'path'
import React from 'react'
import fs from 'fs-extra'
import classNames from 'classnames'
import '../../../../vendor/three/examples/js/utils/SkeletonUtils'
import ThumbnailRenderer from '../../../utils/ThumbnailRenderer'
import Image from '../../Image'
import { GUTTER_SIZE, ITEM_WIDTH, ITEM_HEIGHT, IMAGE_HEIGHT, IMAGE_WIDTH } from '../../../utils/InspectorElementsSettings'
const remote = require('@electron/remote')
import { useMemo } from 'react'
import cloneGltf from '../../../helpers/cloneGltf'
import {patchMaterial} from '../../../helpers/outlineMaterial'
import RemovableItem from '../RemovableItem/RemovableItem'
import { rememberPose } from '../../../utils/currentPose'
import defaultPosePresets from '../../../../shared/reducers/shot-generator-presets/poses.json'
let defaultArray = Object.values(defaultPosePresets)
const isDefaultPreset = (id) => {
  return defaultArray.find(image => image.id === id)
} 

const createCharacter = (gltf) => {
  let lod = new THREE.LOD()
  let { scene } = cloneGltf(gltf)
  let map

  // for built-in Characters
  // SkinnedMeshes are immediate children
  let meshes = scene.children.filter(child => child.isSkinnedMesh)

  // if no SkinnedMeshes are found there, this may be a custom model file
  if (meshes.length === 0 && scene.children.length && scene.children[0].children) {
        // try to find the first SkinnedMesh in the first child object's children
        let mesh = scene.children[0].children.find(child => child.isSkinnedMesh)
        if (mesh) {
          meshes = [mesh]
        }
  }

  // if there's only 1 mesh
  let startAt = meshes.length == 1
    // start at mesh index 0 (for custom characters)
    ? 0
    // otherwise start at mesh index 1 (for built-in characters)
    : 1

  for (let i = startAt, d = 0; i < startAt+1; i++, d++) {
        let mesh = meshes[i]
        mesh.matrixAutoUpdate = false
        map = mesh.material.map

        mesh.material = new THREE.MeshToonMaterial({
          map: map,
          color: 0xffffff,
          emissive: 0x0,
          specular: 0x0,
          skinning: true,
          shininess: 0,
          flatShading: false,
          morphNormals: true,
          morphTargets: true
        })

        patchMaterial(mesh.material)
        
        lod.addLevel(mesh, d * 4)
  }

  let skeleton = lod.children[0].skeleton
  skeleton.pose()

  let originalSkeleton = skeleton.clone()
  originalSkeleton.bones = originalSkeleton.bones.map(bone => bone.clone())

  let armature = scene.getObjectByProperty("type", "Bone").parent
  let character = new THREE.Group()
  character.add(lod)
  character.add(armature)
  return character
}

const setupRenderer = ({ thumbnailRenderer, attachment, preset }) => {
  if (!thumbnailRenderer.getGroup().children.length) {
    let modelData = attachment
    let group = createCharacter(modelData)

    thumbnailRenderer.getGroup().add(group)
    group.rotation.y = Math.PI/20
  }

  // setup thumbnail renderer
  let mesh = thumbnailRenderer.getGroup().getObjectByProperty("type", "SkinnedMesh")
  let pose = preset.state.skeleton
  let skeleton = mesh.skeleton
  skeleton.pose()
  for (let name in pose) {
    let bone = skeleton.getBoneByName(name)
    if (bone) {
      bone.rotation.x = pose[name].rotation.x
      bone.rotation.y = pose[name].rotation.y
      bone.rotation.z = pose[name].rotation.z
    }
  }
}

// fork: family tile (several poses with the same base name) – click opens/closes the group
// renders the preview image of a pose once and caches it as jpg in userData/presets/poses
const ensureThumbnail = (src, preset, attachment, thumbnailRenderer) => {
  if (fs.existsSync(src)) return
  thumbnailRenderer.current = thumbnailRenderer.current || new ThumbnailRenderer()
  setupRenderer({
    thumbnailRenderer: thumbnailRenderer.current,
    attachment,
    preset
  })
  thumbnailRenderer.current.render()
  let dataURL = thumbnailRenderer.current.toDataURL('image/jpg')
  thumbnailRenderer.current.clear()
  fs.ensureDirSync(path.dirname(src))
  fs.writeFileSync(src, dataURL.replace(/^data:image\/\w+;base64,/, ''), 'base64')
}

const FamilyItem = ({ style, data: family, imageHeight, posePresetId, toggleFamily, attachment, thumbnailRenderer }) => {
  const first = family.members[0]
  const src = path.join(remote.app.getPath('userData'), 'presets', 'poses', `${first.id}.jpg`)
  useMemo(() => ensureThumbnail(src, first, attachment, thumbnailRenderer), [src])
  const selected = family.members.some(m => m.id === posePresetId)
  return <div className={ classNames('thumbnail-search__item pose-family', { 'pose-family--open': family.open, 'thumbnail-search__item--selected': selected && !family.open }) }
    style={ style } title={ family.members.map(m => m.name).join(String.fromCharCode(10)) }
    onPointerUp={ e => { e.preventDefault(); toggleFamily(family.family) } }>
    <div className="pose-thumb" style={{ height: imageHeight }}>
      <Image src={ src } className="thumbnail" fallback={ <div className="pose-thumb__ph"/> }/>
      <span className="pose-family__count">{ family.open ? '▾' : '▸' } { family.members.length }</span>
    </div>
    <div className="thumbnail-search__name">{ family.name }</div>
  </div>
}

// fork: first tile of the pop-up – saves the character's current pose as an own preset
const AddItem = ({ style, imageHeight, onAdd }) => (
  <div className="thumbnail-search__item pose-add" style={ style } title="Save the current pose as an own preset"
    onPointerUp={ e => { e.preventDefault(); onAdd() } }>
    <div className="pose-thumb" style={{ height: imageHeight }}>
      <span className="pose-add__plus">+</span>
    </div>
    <div className="thumbnail-search__name">Save current pose</div>
  </div>
)

const PosePresetsEditorItem = React.memo(props => props.data && props.data.special === 'add'
  ? <AddItem { ...props }/>
  : props.data && props.data.family ? <FamilyItem { ...props }/> : <PoseItem { ...props }/>)

const PoseItem = ({ style, id, posePresetId, data : preset, updateObject, attachment, thumbnailRenderer, undoGroupStart, undoGroupEnd, onRemoval, imageHeight = IMAGE_HEIGHT }) => {
  const src = path.join(remote.app.getPath('userData'), 'presets', 'poses', `${preset.id}.jpg`)

  const onPointerDown = event => {
    event.preventDefault()

    let posePresetId = preset.id
    let skeleton = preset.state.skeleton
    rememberPose(id, posePresetId)
    undoGroupStart()
    updateObject(id, { posePresetId, skeleton })
    setTimeout(() => { 
      undoGroupEnd()
    }, 50)
  }

  useMemo(() => ensureThumbnail(src, preset, attachment, thumbnailRenderer), [src])

  let className = classNames("thumbnail-search__item", {
    "thumbnail-search__item--selected": posePresetId === preset.id,
    "pose-family__member": !!preset.inFamily
  })

  return <RemovableItem 
      className={ className } 
      style={ style }
      onPointerUp={ onPointerDown }
      title={ preset.name }
      onRemoval= { onRemoval }
      data={ preset }
      isRemovable={ !isDefaultPreset(preset.id) }> 
      {/* fork: image scales with the size slider; calm placeholder until the image is loaded */}
      <div className="pose-thumb" style={{ height: imageHeight }}>
        <Image src={ src } className="thumbnail" fallback={ <div className="pose-thumb__ph"/> }/>
      </div>
      <div className="thumbnail-search__name">
      { preset.name }
      </div>
    </RemovableItem>
}

export default PosePresetsEditorItem
