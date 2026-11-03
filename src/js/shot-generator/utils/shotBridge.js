// Brueckenobjekt zwischen SceneManagerR3fLarge (kennt Szene + Live-Kamera) und dem Kamera-Inspector (Chips, Hover-Vorschau).
// source: { scene, camera } der grossen Leinwand; applied: zuletzt per Chip gesetzte Pose je Kamera-ID
// (damit eine von Hand veraenderte Kamera erkannt wird und HUD/Chips nichts Falsches behaupten).
export const shotBridge = {
  source: null,
  applied: {}
}

// Pruefhook (nur Dev-Build), siehe .claude/pruefung/evals/shot-logik.js
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") window.__shotBridge = shotBridge
