// Pfeilarten (Presets). Punkte lokal zum Pfeil in Redux-Koordinaten:
// x = rechts (aus Sicht der Kamera beim Anlegen), y = Richtung Kamera, z = Hoehe.
// Abgestimmt in der Spielwiese (Storyboarder-Extended/planung/prototyp/pfeil-spielwiese.html).

const spiral = () => {
  const p = []
  for (let i = 0; i <= 6; i++) {
    const a = -0.3 + i / 6 * Math.PI * 1.55
    p.push({ x: Math.cos(a) * 0.62, y: Math.sin(a) * 0.62, z: 0.95 + i * 0.05 })
  }
  return p
}

const WHITE = { color: '#f4f1e8', outlineColor: '#1a1a1a' }
const RED = { color: '#d9382b', outlineColor: '#5a0f0a' }
const YELLOW = { color: '#f2c230', outlineColor: '#4a3500' }

const ARROW_COLORS = [WHITE, RED, YELLOW, { color: '#2b2b2b', outlineColor: '#f4f1e8' }]

const ARROW_PRESETS = {
  walk: {
    kind: 'figure', label: 'Walk', description: 'Path on the ground, ends at the character',
    points: [{ x: -2.0, y: 1.0, z: 0.02 }, { x: -1.3, y: 1.2, z: 0.02 }, { x: -0.6, y: 0.6, z: 0.02 }, { x: -0.15, y: 0.15, z: 0.02 }],
    width: 0.3, headLength: 0.6, facing: 0.35, ...WHITE
  },
  'to-target': {
    kind: 'figure', label: 'To target', description: 'Character walks away to the right',
    points: [{ x: 0.3, y: 0.2, z: 0.02 }, { x: 1.0, y: 0.4, z: 0.02 }, { x: 1.6, y: 0.1, z: 0.02 }, { x: 1.9, y: -0.3, z: 0.02 }],
    width: 0.26, headLength: 0.5, facing: 0.35, ...WHITE
  },
  turn: {
    kind: 'figure', label: 'Turn', description: 'Ribbon wraps around the character',
    points: spiral(),
    width: 0.15, headLength: 0.3, facing: 0.6, ...RED
  },
  arc: {
    kind: 'figure', label: 'Arc / Jump', description: 'Through the air, turned toward the camera',
    points: [{ x: 0.5, y: 0.5, z: 0.15 }, { x: 1.3, y: 0.3, z: 1.5 }, { x: 1.7, y: -0.4, z: 2.3 }, { x: 1.3, y: -1.4, z: 2.6 }, { x: 0.4, y: -2.1, z: 2.1 }],
    width: 0.28, headLength: 0.55, facing: 0.8, ...WHITE
  },
  'push-in': {
    kind: 'camera', label: 'Push-in', description: 'Camera moves toward the subject',
    points: [{ x: 0, y: 1.0, z: 0.02 }, { x: 0, y: 0.2, z: 0.02 }, { x: 0, y: -0.6, z: 0.02 }],
    width: 0.35, headLength: 0.6, facing: 0.35, ...YELLOW
  },
  truck: {
    kind: 'camera', label: 'Truck right', description: 'Camera slides sideways',
    points: [{ x: -1.6, y: 0.6, z: 0.02 }, { x: 0, y: 0.6, z: 0.02 }, { x: 1.6, y: 0.6, z: 0.02 }],
    width: 0.3, headLength: 0.5, facing: 0.3, ...YELLOW
  }
}

// Felder, die ein Preset am Pfeil setzt (Position/Rotation bleiben)
const presetValues = key => {
  const p = ARROW_PRESETS[key]
  return {
    preset: key, kind: p.kind,
    points: p.points.map(pt => ({ ...pt })),
    width: p.width, headLength: p.headLength, facing: p.facing,
    color: p.color, outlineColor: p.outlineColor
  }
}

module.exports = { ARROW_PRESETS, ARROW_COLORS, presetValues }
