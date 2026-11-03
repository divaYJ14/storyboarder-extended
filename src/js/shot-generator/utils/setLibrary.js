// Set library (S5): Umgebung + Objekte der Szene als wiederverwendbares "Set" speichern und in jedes Board laden.
// Ablage: dieselben Szenen-Presets wie bisher (shared/store/presetsStorage -> <userData>/presets/scenes.json). Der
// userData-Ordner gehoert zum Programm, nicht zum Projekt – Sets stehen darum in jedem Projekt zur Verfuegung.
// Format: { id, name, kind: 'set', created, withCharacters, withCameras, state: { world, sceneObjects, activeCamera } }
const R = require('ramda')
const presetsStorage = require('../../shared/store/presetsStorage')
const {
  getSerializedState, getSceneObjects, getActiveCamera,
  undoGroupStart, undoGroupEnd, createObjects, deleteObjects, replaceWorld, setActiveCamera, selectObject
} = require('../../shared/reducers/shot-generator')

const DEFAULT_SCENE_ID = 'C181CF19-AF44-4348-8BCB-FB3EE582FC5D'
const BASE_TYPES = ['object', 'light', 'volume', 'image', 'group']

export const includedTypes = ({ withCharacters, withCameras }) => [
  ...BASE_TYPES,
  ...(withCharacters ? ['character', 'attachable'] : []),
  ...(withCameras ? ['camera'] : []),
  ...(withCharacters || withCameras ? ['arrow'] : [])
]

export const listSets = presets =>
  Object.values(presets || {}).filter(p => p && p.kind === 'set').sort((a, b) => (b.created || 0) - (a.created || 0))

const uuid = () => THREE.Math.generateUUID()

// Preset aus dem aktuellen Szenenzustand
export const buildSet = (state, { name, withCharacters = false, withCameras = false }) => {
  const types = includedTypes({ withCharacters, withCameras })
  const serialized = getSerializedState(state)
  const objects = R.filter(o => types.includes(o.type), serialized.sceneObjects)
  // Gruppen: nur Mitglieder behalten, die im Set sind; leere Gruppen entfallen
  Object.values(objects).forEach(o => {
    if (o.type === 'group') {
      const kids = (o.children || []).filter(id => objects[id])
      if (kids.length) objects[o.id] = { ...o, children: kids }
      else delete objects[o.id]
    }
  })
  Object.values(objects).forEach(o => {
    if (o.group && !objects[o.group]) objects[o.id] = R.omit(['group'], o)
    if (o.attachToId && !objects[o.attachToId]) delete objects[o.id]
  })
  const activeCamera = withCameras && objects[serialized.activeCamera] ? serialized.activeCamera : undefined
  return {
    id: uuid(),
    name: String(name).trim(),
    kind: 'set',
    created: Date.now(),
    withCharacters, withCameras,
    state: JSON.parse(JSON.stringify({ world: serialized.world, sceneObjects: objects, activeCamera }))
  }
}

export const persist = presets => {
  // Standard-Szene (fest eingebaut) gehoert nicht in die Datei
  const scenes = R.filter(p => p && p.id !== DEFAULT_SCENE_ID, presets)
  presetsStorage.saveScenePresets({ scenes })
}

// Set in die Szene laden: ersetzt Umgebung und die im Set enthaltenen Objektarten; alles in einem Undo-Schritt.
// Alle Objekte bekommen neue IDs, damit nichts mit vorhandenen Objekten kollidiert.
export const applySet = (store, preset) => {
  const { world, sceneObjects, activeCamera } = preset.state
  const types = includedTypes(preset)
  const current = getSceneObjects(store.getState())
  const idMap = {}
  Object.keys(sceneObjects).forEach(id => { idMap[id] = uuid() })
  const created = Object.values(sceneObjects).map(o => {
    let n = { ...JSON.parse(JSON.stringify(o)), id: idMap[o.id] }
    if (n.children) n.children = n.children.map(c => idMap[c]).filter(Boolean)
    if (n.group) n.group = idMap[n.group]
    if (n.attachToId) n.attachToId = idMap[n.attachToId]
    if (['character', 'object', 'volume', 'image', 'attachable'].includes(n.type)) n.loaded = false
    return n
  })
  const old = Object.values(current).filter(o => types.includes(o.type)).map(o => o.id)

  store.dispatch(undoGroupStart())
  store.dispatch(selectObject(null))
  if (world) store.dispatch(replaceWorld(world))
  if (created.length) store.dispatch(createObjects(created))
  if (preset.withCameras && created.some(o => o.type === 'camera')) {
    const cam = (activeCamera && idMap[activeCamera]) || created.find(o => o.type === 'camera').id
    store.dispatch(setActiveCamera(cam))
  }
  if (old.length) store.dispatch(deleteObjects(old))
  store.dispatch(undoGroupEnd())
  return created.length
}

export const describe = preset => {
  const objs = Object.values((preset.state && preset.state.sceneObjects) || {})
  const n = objs.filter(o => o.type !== 'group' && o.type !== 'camera' && o.type !== 'character' && o.type !== 'arrow' && o.type !== 'attachable').length
  const parts = [n + (n === 1 ? ' object' : ' objects')]
  if (preset.withCharacters) parts.push('figures')
  if (preset.withCameras) parts.push('cameras')
  return parts.join(' · ')
}
