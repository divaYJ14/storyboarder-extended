import * as THREE from 'three'

// Bandpfeil (Johnston-Stil): flaches Band entlang einer Kurve mit Pfeilspitze.
// Liefert zwei Geometrien: `fill` (helle Flaeche) und `outline` (breiteres Band dahinter = Kontur).
// Entwickelt und getestet als Prototyp in .claude/pruefung/prototypen/bandpfeil.js (Skill `bandpfeil`).
//
// points: THREE.Vector3[] (lokal, Three-Koordinaten), mind. 2
// cameraPosition: THREE.Vector3 (lokal) oder null – noetig fuer facing > 0
const createBandpfeilGeometries = ({
  points,
  width = 0.25,
  headLength = 0.5,
  headWidth = 2.2,
  outline = 0.03,
  facing = 0,
  cameraPosition = null,
  taper = true,
  segments = 64
}) => {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal')
  const length = curve.getLength()
  const headLen = Math.min(headLength, length * 0.45)
  const uBody = (length - headLen) / length
  const up = new THREE.Vector3(0, 1, 0)

  // Muss in aufsteigender u-Reihenfolge aufgerufen werden: prevFace haelt die Kamera-Normale stetig,
  // sonst kippt das Band dort, wo die Blickrichtung die Ebene wechselt (Kerbe in der Kontur)
  let prevFace = null
  const frameAt = u => {
    const p = curve.getPointAt(u)
    const t = curve.getTangentAt(u).normalize()
    let nFlat = up.clone().sub(t.clone().multiplyScalar(up.dot(t)))
    if (nFlat.lengthSq() < 1e-6) nFlat = new THREE.Vector3(1, 0, 0)
    nFlat.normalize()
    let n = nFlat
    if (facing > 0 && cameraPosition) {
      const v = cameraPosition.clone().sub(p).normalize()
      const nFace = v.sub(t.clone().multiplyScalar(v.dot(t)))
      if (nFace.lengthSq() > 1e-6) {
        nFace.normalize()
        if (prevFace ? nFace.dot(prevFace) < 0 : nFace.dot(nFlat) < 0) nFace.negate()
        prevFace = nFace.clone()
        n = nFlat.clone().lerp(nFace, facing).normalize()
      }
    }
    const side = new THREE.Vector3().crossVectors(t, n).normalize()
    return { p, t, side }
  }

  const build = extra => {
    prevFace = null
    const pos = []
    const idx = []
    for (let i = 0; i <= segments; i++) {
      const u = uBody * i / segments
      const f = frameAt(u)
      const w = width * (taper ? 0.55 + 0.45 * (i / segments) : 1) / 2 + extra
      let p = f.p
      if (i === 0 && extra > 0) p = p.clone().sub(f.t.clone().multiplyScalar(extra))
      pos.push(...p.clone().addScaledVector(f.side, w).toArray(), ...p.clone().addScaledVector(f.side, -w).toArray())
      if (i > 0) {
        const a = (i - 1) * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
    // Spitze: Ueberlappung in Koerperbreite, dann Basis in Spitzenbreite, dann Spitze –
    // sonst deckt die helle Spitze die Kontur des Koerpers ab
    const fb = frameAt(uBody)
    const tip = curve.getPointAt(1).addScaledVector(curve.getTangentAt(1).normalize(), extra * 2.2)
    const hw = width * headWidth / 2 + extra * 1.6
    const bw = width / 2 + extra
    const back = fb.p.clone().addScaledVector(fb.t, -(extra + width * 0.3))
    const base = fb.p.clone().addScaledVector(fb.t, -extra)
    const s = pos.length / 3
    pos.push(
      ...back.clone().addScaledVector(fb.side, bw).toArray(), ...back.clone().addScaledVector(fb.side, -bw).toArray(),
      ...base.clone().addScaledVector(fb.side, hw).toArray(), ...base.clone().addScaledVector(fb.side, -hw).toArray(),
      ...tip.toArray())
    idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2, s + 2, s + 3, s + 4)

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeBoundingSphere()
    return g
  }

  return {
    fill: build(0),
    outline: outline > 0 ? build(outline) : null
  }
}

export { createBandpfeilGeometries }
