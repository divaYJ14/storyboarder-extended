// Welche Pose steckt gerade in der Figur? posePresetId wird im Reducer geleert, sobald der IK-Abgleich das Skelett
// neu schreibt (exakter Vergleich) -> die Posen-Bibliothek konnte die gewaehlte Pose nie markieren.
// Loesung: zuletzt angewendete Pose je Figur merken und mit Toleranz gegen das Skelett pruefen.
const lastApplied = {}
const EPS = 0.005 // rad, ~0.3 Grad

export const rememberPose = (characterId, presetId) => { lastApplied[characterId] = presetId }

const matches = (sceneObject, preset) => {
  const curr = sceneObject.skeleton
  const pose = preset && preset.state && preset.state.skeleton
  if (!curr || !pose) return false
  let compared = 0
  for (const name in pose) {
    const a = pose[name].rotation, b = curr[name] && curr[name].rotation
    if (!b) continue
    compared++
    if (Math.abs(a.x - b.x) > EPS || Math.abs(a.y - b.y) > EPS || Math.abs(a.z - b.z) > EPS) return false
  }
  return compared > 0
}

// presets = state.presets.poses; liefert die Preset-ID oder null
export const currentPoseId = (sceneObject, presets) => {
  if (!sceneObject) return null
  if (sceneObject.posePresetId && presets[sceneObject.posePresetId]) return sceneObject.posePresetId
  const id = lastApplied[sceneObject.id]
  return id && matches(sceneObject, presets[id]) ? id : null
}
