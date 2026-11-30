// Guides (center, thirds, eyeline) belong to a camera: stored as camera.guides = { center, thirds, eyeline }.
// Missing field = all off (old scenes, new cameras). The overlay shows the guides of the active camera.
export const GUIDE_KEYS = ['center', 'thirds', 'eyeline']
export const GUIDE_LABELS = { center: 'Center', thirds: 'Thirds', eyeline: 'Eyeline' }

export const guidesOf = camera => {
  const g = (camera && camera.guides) || {}
  return { center: !!g.center, thirds: !!g.thirds, eyeline: !!g.eyeline }
}

export const guideNamesOf = camera => {
  const g = guidesOf(camera)
  return GUIDE_KEYS.filter(k => g[k]).map(k => GUIDE_LABELS[k])
}
