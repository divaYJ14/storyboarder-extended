const { createObject, getDefaultPosePreset } = require('../reducers/shot-generator')

// the 'stand' pose preset used for new characters
const defaultPosePreset = getDefaultPosePreset()

// at: optional { x, y, rotation } in Redux coordinates (placement preview click) – replaces the
// "5 m in front of the camera" default and its random offset
const generatePositionAndRotation = (camera, room, at = null) => {
  if (at) return { x: at.x, y: at.y, z: 0, rotation: at.rotation }

  let direction = new THREE.Vector3()
  camera.getWorldDirection( direction )

  let distance = 5

  if (room) {
    let vector = camera.getWorldDirection().normalize()
    let raycaster = new THREE.Raycaster()
    raycaster.set(camera.position, vector)
    let intersects = raycaster.intersectObject(room)
    if (intersects.length) {
      let intersect = intersects[0]
      console.log('nearest room surface is', intersect.distance, 'm away')
      // if the room surface is closer than the default distance ...
      if (intersect.distance < distance) {
        // ... use a distance of halfway to the room surface
        distance = intersect.distance / 2
      }
    }
  }

  let center = new THREE.Vector3().addVectors( camera.position, direction.multiplyScalar( distance ) )

  let obj = new THREE.Object3D()
  obj.position.set(center.x, 0, center.z)
  obj.position.x += (Math.random() * 2 - 1) * 0.3 // offset by +/- 0.3m
  obj.position.z += (Math.random() * 2 - 1) * 0.3 // offset by +/- 0.3m
  obj.lookAt(camera.position)

  let euler = new THREE.Euler()
    .setFromQuaternion(
      obj.quaternion.clone().normalize(),
      'YXZ'
    )

  return {
    x: obj.position.x,
    y: obj.position.z,
    z: obj.position.y,
    rotation: euler.y
  }
}

const createCamera = (id, cameraState, camera, at = null) => {
  let { x, y, z } = camera.position
  let rotation = camera.rotation.y
  let tilt = camera.rotation.x
  let roll = camera.rotation.z

  if (at) {
    // placed by click: exactly there, at the active camera's height, level
    x = at.x
    z = at.y
    rotation = at.rotation
    tilt = 0
    roll = 0
  } else {
    // TODO base on current camera rotation so offset is always left-ward
    // offset by ~3 feet
    x -= 0.91
  }

  let object = {
    id,
    type: 'camera',

    fov: cameraState.fov,

    x, y: z, z: y,
    rotation, tilt, roll
  }

  return createObject(object)
}

const createModelObject = (id, camera, room, at = null) => {
  let { x, y, z, rotation } = generatePositionAndRotation(camera, room, at)

  return createObject({
    id,
    type: 'object',
    model: 'box',

    tintColor: '#000000',

    width: 1, height: 1, depth: 1,

    x, y, z,

    rotation: { x: 0, y: rotation, z: 0 },

    visible: true
  })
}

const createCharacter = (id, camera, room, at = null) => {
  let { x, y, z, rotation } = generatePositionAndRotation(camera, room, at)

  return createObject({
    id,
    type: 'character',
    height: 1.8,
    model: 'adult-male',

    x, y, z,
    rotation,

    headScale: 1,
    tintColor: '#000000',

    morphTargets: {
      mesomorphic: 0,
      ectomorphic: 0,
      endomorphic: 0
    },

    posePresetId: defaultPosePreset.id,
    skeleton: defaultPosePreset.state.skeleton,

    visible: true
  })
}

const createLight = (id, camera, room, at = null) => {
  let { x, y, z, rotation } = generatePositionAndRotation(camera, room, at)
  return createObject({
    id,
    type: 'light',

    x: x, y: y, z: 2,
    rotation: rotation, tilt: 0, roll: 0,

    intensity: 0.8,
    visible: true,
    angle: 1.04,
    distance: 5,
    penumbra: 1.0,
    decay: 1,
  })
}

const createVolume = (id, camera, room, at = null) => {
  let { x, y, z, rotation } = generatePositionAndRotation(camera, room, at)
  return createObject({
    id,
    type: 'volume',

    x: x, y: y, z: z,

    width: 5, height: 5, depth: 5,

    rotation: rotation,

    visible: true,
    opacity: 0.3,
    color: 0x777777,
    numberOfLayers: 4,
    distanceBetweenLayers: 1.5,
    volumeImageAttachmentIds: ['rain2', 'rain1']
  })
}

const createImage = (id, camera, room, imagePath = 'placeholder', at = null) => {
  let { x, y, z, rotation } = generatePositionAndRotation(camera, room, at)
  
  return createObject({
    id,
    type: 'image',
    tintColor: '#000000',

    height: 1,

    x, y, z: 1,

    rotation: { x: 0, y: rotation, z: 0 },

    visible: true,
    opacity: 1,
    visibleToCam: true,
    imageAttachmentIds: [imagePath]
  })
}

// Movement arrow (band arrow). points are local to the arrow, Redux coordinates (y = depth, z = height).
// anchor: optional { x, y } (e.g. selected character) – character arrows are placed there
const createArrow = (id, camera, room, presetKey = 'walk', anchor = null, at = null) => {
  const { presetValues, ARROW_PRESETS } = require('../../shot-generator/utils/arrowPresets')
  let { x, y, rotation } = generatePositionAndRotation(camera, room, at)
  if (!at && anchor && ARROW_PRESETS[presetKey].kind === 'figure') {
    x = anchor.x
    y = anchor.y
    // align to the camera so "right" in the preset is also right in the image
    rotation = Math.atan2(camera.position.x - x, camera.position.z - y)
  }

  return createObject({
    id,
    type: 'arrow',
    x, y, z: 0,
    rotation: { x: 0, y: rotation, z: 0 },
    ...presetValues(presetKey),
    visible: true,
    visibleToCam: true
  })
}

// Einschuss-Effekt. hit = { x, y, z, normal: {x,y,z} } in Redux-Koordinaten (y = Tiefe, z = Höhe).
// Ohne hit: vor der Kamera wie andere Objekte, Normale zur Kamera.
const { SMOKE_PRESETS } = require('../../shot-generator/utils/impactFx')

const createImpact = (id, camera, room, hit = null, startTime = 0) => {
  let pos, normal
  if (hit) {
    pos = { x: hit.x, y: hit.y, z: hit.z }
    normal = hit.normal
  } else {
    const { x, y } = generatePositionAndRotation(camera, room)
    pos = { x, y, z: 1.4 }
    const dx = camera.position.x - x, dy = camera.position.z - y, l = Math.hypot(dx, dy) || 1
    normal = { x: dx / l, y: dy / l, z: 0 }
  }
  return createObject({
    id,
    type: 'fx',
    fxType: 'impact',
    name: 'Impact',
    ...pos,
    normal: { x: normal.x, y: normal.y, z: normal.z },
    seed: Math.floor(Math.random() * 1e6),
    size: 1,
    smoke: 1,
    smokePreset: 'spray',
    smokeParams: { ...SMOKE_PRESETS.spray },
    startTime,
    rotation: { x: 0, y: 0, z: 0 },
    visible: true,
    visibleToCam: true
  })
}

module.exports = {
  createImpact,
  createArrow,
  createCamera,
  createModelObject,
  createCharacter,
  createLight,
  createVolume,
  createImage
}
