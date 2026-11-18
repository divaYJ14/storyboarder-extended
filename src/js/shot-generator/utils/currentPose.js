// Which pose is currently in the character? posePresetId is cleared in the reducer as soon as the IK sync rewrites
// the skeleton (exact comparison) -> the pose library could never mark the chosen pose.
// Solution: remember the last applied pose per character and check it against the skeleton with a tolerance.
const lastApplied = {}
const EPS = 0.005 // rad, ~0.3 degrees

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

// presets = state.presets.poses; returns the preset ID or null
export const currentPoseId = (sceneObject, presets) => {
  if (!sceneObject) return null
  if (sceneObject.posePresetId && presets[sceneObject.posePresetId]) return sceneObject.posePresetId
  const id = lastApplied[sceneObject.id]
  return id && matches(sceneObject, presets[id]) ? id : null
}
