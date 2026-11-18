// Bridge object between SceneManagerR3fLarge (knows the scene + live camera) and the camera inspector (chips, hover preview).
// source: { scene, camera } of the large canvas; applied: pose last set via chip, per camera ID
// (so a camera changed by hand is detected and the HUD/chips don't claim anything wrong).
export const shotBridge = {
  source: null,
  applied: {}
}

// Test hook (dev build only)
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") window.__shotBridge = shotBridge
