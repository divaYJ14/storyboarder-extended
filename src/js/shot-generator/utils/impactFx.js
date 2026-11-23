// Einschuss mit Rauch: Loch (Mulde, Schusskanal, Schmauchring, Randbrocken), Splitter, Blitz mit Punktlicht
// und eine aus der Wand geschleuderte Staubwolke. Alles deterministisch aus (seed, t) -> Spulen/Keyframes gehen.
//
// Bewusst ohne Imports (CommonJS, THREE als Parameter): dieselbe Datei läuft im Shot Generator und in der
// Studie planung/prototyp/einschuss-rauch/einschuss-rauch.html (dort per `var module={exports:{}}`-Shim).
//
// Koordinaten: root sitzt am Einschlagpunkt, ohne Drehung (Welt-Achsen, Schwerkraft -Y). Die Loch-Teile liegen in
// einer Untergruppe, die +Z auf die Wandnormale dreht. root.scale = Größe.
//
// Loch ohne Wandschnitt ("Tiefen-Stempel"): Lochinneres zeichnet zuerst (renderOrder -2, normaler Tiefentest),
// danach eine unsichtbare Scheibe in Form der Öffnung (renderOrder -1, nur Tiefe, knapp vor der Wand). Die Wand
// selbst kommt später und verliert dort den Tiefentest -> man sieht ins Loch. Braucht keinen Stencil-Puffer.
//
// Konturen: eigene Hüllen (BackSide, nach außen geschoben). Kein userData.outlineParameters -> der Outline-Effekt
// des Shot Generators zeichnet für diese Materialien nichts (keine doppelten Linien).
'use strict'

const T_END = 3.2
const HOLE_R = 0.035       // stilisiert (echtes Loch ~1 cm), sonst im Shot unsichtbar
const WALL_FRONT = 0.07    // Tiefe des Schusskanals
const CRATER_DEPTH = 0.015
const SEG = 28
const GRAV = -9.81
const MAX_GRAINS = 280     // feste Instanzanzahl (Maximum); überzählige Kugeln werden auf 0 skaliert -> nie neu kompilieren

// ---------- Rauch-Parameter ----------
// Die ganze Rauchform ergibt sich aus diesen 8 Werten (pro Objekt gespeichert in smokeParams).
//   count    Anzahl Kugeln              puffSize Kugelradius (m)
//   reach    Länge des Strahls (m)      stretch  0 = alle Kugeln gleich weit (Ball), 1 = vom Loch bis zur Spitze verteilt (Strahl)
//   spread   Kegelöffnung (Grad)        burst    Ausstoß: wie schnell der Strahl herausschießt und abbremst (1/s)
//   rise     Aufsteigen (m/s)           life     Lebensdauer (s)
const SMOKE_PARAMS = [
  { key: 'count', label: 'Puffs', min: 4, max: 140, step: 1 },
  { key: 'puffSize', label: 'Puff size', min: 0.015, max: 0.12, step: 0.005 },
  { key: 'reach', label: 'Length', min: 0.05, max: 1.5, step: 0.01 },
  { key: 'stretch', label: 'Stretch', min: 0, max: 1, step: 0.01 },
  { key: 'spread', label: 'Cone', min: 3, max: 90, step: 1 },
  { key: 'burst', label: 'Burst', min: 2, max: 25, step: 0.5 },
  { key: 'rise', label: 'Rise', min: 0, max: 0.4, step: 0.01 },
  { key: 'life', label: 'Lifetime', min: 0.4, max: 3, step: 0.05 }
]
const SMOKE_PRESETS = {
  puff: { count: 24, puffSize: 0.075, reach: 0.3, stretch: 0.35, spread: 32, burst: 9, rise: 0.16, life: 2.4 },
  debris: { count: 115, puffSize: 0.03, reach: 0.45, stretch: 0.55, spread: 55, burst: 11, rise: 0.12, life: 2.2 },
  spray: { count: 44, puffSize: 0.042, reach: 0.95, stretch: 0.9, spread: 10, burst: 9, rise: 0.1, life: 2.0 }
}
const DEFAULT_SMOKE_PRESET = 'spray'
// Werte eines Szenenobjekts: gespeicherte smokeParams vor Preset vor Standard (Spray); alles auf den Bereich begrenzt
function resolveSmoke (obj) {
  obj = obj || {}
  const base = SMOKE_PRESETS[obj.smokePreset] || SMOKE_PRESETS[DEFAULT_SMOKE_PRESET]
  const out = {}
  SMOKE_PARAMS.forEach(p => {
    const v = obj.smokeParams && typeof obj.smokeParams[p.key] === 'number' ? obj.smokeParams[p.key] : base[p.key]
    out[p.key] = Math.min(p.max, Math.max(p.min, v))
  })
  return out
}

function rng (seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

const DITHER = `
float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(0.5,a.y*0.75)));}
float b4(vec2 a){return b2(0.5*a)*0.25+b2(a);}`
// feste Lichtrichtung in Welt-Koordinaten (wie die Sonne der Studie) -> kein Pro-Kamera-Uniform nötig
const LIGHT = 'normalize(vec3(0.371, 0.743, 0.557))'

// Vertex-Teil für Instanz-Opazität: aOp <= 0 -> Instanz komplett aus dem Bild schieben
const VERT_HEAD = `
uniform float uOpacity;
varying float vOp;
#ifdef USE_INSTANCING
attribute float aOp;
#endif
mat4 fxModel(){
#ifdef USE_INSTANCING
  vOp = aOp * uOpacity; return modelMatrix * instanceMatrix;
#else
  vOp = uOpacity; return modelMatrix;
#endif
}`

function fxMaterial (THREE, color, opts) {
  opts = opts || {}
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 1 },
      uFlash: opts.flash || { value: 0 },
      uFlashGain: { value: opts.flashGain == null ? 0.6 : opts.flashGain }
    },
    side: opts.side || THREE.FrontSide,
    vertexShader: `${VERT_HEAD}
      varying vec3 vN;
      void main(){
        mat4 m = fxModel();
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
        if (vOp <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uFlash; uniform float uFlashGain;
      varying vec3 vN; varying float vOp; ${DITHER}
      void main(){
        if (vOp < 0.999 && vOp <= b4(gl_FragCoord.xy)) discard;
        vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        float d = dot(n, ${LIGHT});
        float tone = d > 0.35 ? 1.0 : (d > -0.2 ? 0.86 : 0.72);
        gl_FragColor = vec4(min(uColor * tone + vec3(uFlash * uFlashGain), vec3(1.0)), 1.0);
      }`
  })
  return m
}

function hullMaterial (THREE, color, width) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 }, uLineW: { value: width || 0.0035 } },
    side: THREE.BackSide,
    vertexShader: `${VERT_HEAD}
      uniform float uLineW;
      void main(){
        mat4 m = fxModel();
        vec4 wp = m * vec4(position, 1.0);
        vec3 wn = normalize(mat3(m) * normal);
        wp.xyz += wn * distance(cameraPosition, wp.xyz) * uLineW;
        gl_Position = projectionMatrix * viewMatrix * wp;
        if (vOp <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vOp; ${DITHER}
      void main(){ if (vOp < 0.999 && vOp <= b4(gl_FragCoord.xy)) discard; gl_FragColor = vec4(uColor, 1.0); }`
  })
}

// ---------- Geometrie ----------
// klumpige Kugel: Ikosphäre, Radius nur von der Richtung abhängig verbeult (bleibt wasserdicht)
function lumpGeo (THREE, k) {
  const g = new THREE.IcosahedronBufferGeometry(1, 2), p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3()
  const a = 2 + k * 1.7, b = 1 + k * 2.3, c = 0.7 + k * 3.1
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    const r = 1 + 0.13 * Math.sin(3.1 * v.x + a) * Math.sin(2.7 * v.y + b) + 0.09 * Math.sin(5.3 * v.z + a * b) +
      0.07 * Math.sin(9.1 * v.x + c) * Math.sin(8.3 * v.z + a)
    n.setXYZ(i, v.x, v.y, v.z); p.setXYZ(i, v.x * r, v.y * r, v.z * r)
  }
  return g
}
// Splitter: unregelmäßiges Polyeder mit flachen Facetten
function chipGeo (THREE, k) {
  const R = rng(k * 7919 + 13)
  const g = new THREE.IcosahedronBufferGeometry(1, 0), p = g.attributes.position, v = new THREE.Vector3(), cache = {}
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const key = v.x.toFixed(3) + ',' + v.y.toFixed(3) + ',' + v.z.toFixed(3)
    if (!cache[key]) cache[key] = 0.55 + R() * 0.7
    v.multiplyScalar(cache[key]); p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()   // nicht indiziert -> Facetten-Normalen
  return g
}

const holeRad = a => HOLE_R * (1 + 0.12 * Math.sin(3 * a + 1) + 0.08 * Math.sin(5 * a + 2))
const craterRad = a => HOLE_R * 2.1 * (1 + 0.14 * Math.sin(2 * a + 0.5) + 0.09 * Math.sin(7 * a + 1) + 0.05 * Math.sin(11 * a))

// Instanz-Satz: InstancedMesh + Hüllen-InstancedMesh mit geteilter Geometrie und instanceMatrix
function instSet (THREE, geo, count, mat, hmat) {
  const g = geo.clone()
  const aOp = new THREE.InstancedBufferAttribute(new Float32Array(count), 1)
  if (aOp.setUsage) aOp.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute('aOp', aOp)
  const mesh = new THREE.InstancedMesh(g, mat, count)
  mesh.frustumCulled = false
  if (mesh.instanceMatrix.setUsage) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const hull = new THREE.InstancedMesh(g, hmat, count)
  hull.instanceMatrix = mesh.instanceMatrix
  hull.frustumCulled = false
  const m4 = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0)
  return {
    mesh, hull, geo: g, n: count,
    set (i, pos, quat, scl, op) {
      if (op <= 0) { mesh.setMatrixAt(i, zero); aOp.array[i] = 0; return }
      m4.compose(pos, quat, scl); mesh.setMatrixAt(i, m4); aOp.array[i] = op
    },
    commit () { mesh.instanceMatrix.needsUpdate = true; aOp.needsUpdate = true }
  }
}

// ---------- Effekt ----------
// opts: seed, smoke (0..2, Rauchmenge), smokeParams (siehe SMOKE_PARAMS), normal {x,y,z}, height (Abstand Einschlag–Boden, m), size (Maßstab)
function createImpact (THREE, opts) {
  opts = opts || {}
  const seed = opts.seed == null ? 7 : opts.seed
  const R = rng(seed)
  const disposables = []
  const keep = x => { disposables.push(x); return x }

  const root = new THREE.Group()
  root.name = 'impactFx'
  const hole = new THREE.Group()   // +Z = Wandnormale
  root.add(hole)
  const flash = { value: 0 }

  // Punktlicht: immer vorhanden (feste Lichtanzahl -> keine Shader-Neukompilierung), nur Helligkeit ändert sich
  const light = new THREE.PointLight(0xffffff, 0, 2.2, 2)
  root.add(light)

  const up = new THREE.Vector3(0, 1, 0)
  const N = new THREE.Vector3(0, 0, 1), T = new THREE.Vector3(1, 0, 0), B = new THREE.Vector3(0, 1, 0)
  let floorLocal = -10, frameVersion = 0

  // ---------- Loch ----------
  const polar = (f, s, z) => { const out = []; for (let i = 0; i < SEG; i++) { const a = i / SEG * Math.PI * 2, r = f(a) * s; out.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z)) } return out }
  const band = (outerPts, innerPts, mat) => {
    const pos = [], idx = [], n = outerPts.length
    outerPts.concat(innerPts).forEach(p => pos.push(p.x, p.y, p.z))
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, n + i, j, j, n + i, n + j) }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    const m = new THREE.Mesh(g, mat); m.renderOrder = -2; hole.add(m); return m
  }
  const shapeGeo = pts => keep(new THREE.ShapeBufferGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y)))))
  // Mulde, Schusskanal, Boden (zeichnen zuerst, normaler Tiefentest)
  band(polar(craterRad, 1.0, 0.0), polar(holeRad, 1, -CRATER_DEPTH), keep(fxMaterial(THREE, 0x9a9a9a, { side: THREE.DoubleSide, flash, flashGain: 0.4 })))
  band(polar(holeRad, 1, -CRATER_DEPTH), polar(holeRad, 0.5, -WALL_FRONT + 0.001), keep(new THREE.MeshBasicMaterial({ color: 0x333333, side: THREE.DoubleSide })))
  {
    const cap = new THREE.Mesh(shapeGeo(polar(holeRad, 0.5, 0)), keep(new THREE.MeshBasicMaterial({ color: 0x151515 })))
    cap.position.z = -WALL_FRONT + 0.0015; cap.renderOrder = -2; hole.add(cap)
  }
  // Tiefen-Stempel in Form der Öffnung: schreibt nur Tiefe, knapp vor der Wand -> Wand verliert dort den Tiefentest
  {
    const stamp = new THREE.Mesh(shapeGeo(polar(craterRad, 1, 0)), keep(new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    })))
    stamp.position.z = 0.0003; stamp.renderOrder = -1; hole.add(stamp)
  }
  // Schmauchring flach auf der Wand, harte Stufen; Innenkante folgt der Kraterkante
  const ring = (outerScale, color, z, rs) => {
    const RR = rng(rs), pos = [], idx = [], jit = []
    for (let i = 0; i < SEG; i++) jit.push(0.85 + 0.3 * RR())
    for (let i = 0; i < SEG; i++) {
      const a = i / SEG * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), ri = craterRad(a) * 0.99
      const ro = HOLE_R * outerScale * (jit[i] * 0.5 + 0.25 * jit[(i + 1) % SEG] + 0.25 * jit[(i + SEG - 1) % SEG])
      pos.push(c * ri, s * ri, 0, c * ro, s * ro, 0)
    }
    for (let i = 0; i < SEG; i++) { const j = (i + 1) % SEG; idx.push(2 * i, 2 * i + 1, 2 * j, 2 * j, 2 * i + 1, 2 * j + 1) }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
    const m = new THREE.Mesh(g, keep(new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 - z, polygonOffsetUnits: -1 - z })))
    m.position.z = 0.0004 * (z + 1); hole.add(m)
  }
  ring(4.4, 0xa4a4a4, 0, seed * 3 + 11)
  ring(2.9, 0x808080, 1, seed * 3 + 23)
  // feine Risse
  {
    const RR = rng(seed * 5 + 77)
    const quad = keep(new THREE.PlaneBufferGeometry(1, 1))
    const mat = keep(new THREE.MeshBasicMaterial({ color: 0x555555, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
    for (let i = 0; i < 6; i++) {
      const a = RR() * Math.PI * 2, r0 = craterRad(a) * 0.95, len = HOLE_R * (0.8 + RR() * 1.8), m = new THREE.Mesh(quad, mat)
      m.scale.set(len, 0.0014, 1); m.rotation.z = a; m.position.set(Math.cos(a) * (r0 + len / 2), Math.sin(a) * (r0 + len / 2), 0.0014); hole.add(m)
    }
  }
  const CHIPS = [0, 1, 2].map(k => keep(chipGeo(THREE, k + (seed % 5))))
  // lose Brocken auf der Kraterkante -> Relief von der Seite
  {
    const RR = rng(seed * 7 + 99)
    const mat = keep(fxMaterial(THREE, 0xc4c4c4, { flash, flashGain: 0.3 })), hm = keep(hullMaterial(THREE, 0x3c3c3c, 0.002))
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + RR() * 0.4, r = craterRad(a) * (0.9 + RR() * 0.15), s = HOLE_R * (0.14 + RR() * 0.16)
      const m = new THREE.Mesh(CHIPS[i % 3], mat); m.add(new THREE.Mesh(CHIPS[i % 3], hm))
      m.scale.set(s * 1.3, s, s * 0.5); m.rotation.set(RR() * 6, RR() * 6, RR() * 6)
      m.position.set(Math.cos(a) * r, Math.sin(a) * r, s * 0.1); hole.add(m)
    }
  }
  // Einschlagblitz: kleiner 3D-Stern aus Kegeln (lokal +Z = Normale)
  const star = new THREE.Group()
  {
    const starMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff })), starOut = keep(new THREE.MeshBasicMaterial({ color: 0x777777, side: THREE.BackSide }))
    const RR = rng(seed * 11 + 5)
    for (let i = 0; i < 7; i++) {
      const g = keep(new THREE.ConeBufferGeometry(0.012, 0.09 + RR() * 0.08, 5)); g.translate(0, g.parameters.height / 2, 0)
      const m = new THREE.Mesh(g, starMat), o = new THREE.Mesh(g, starOut); o.scale.setScalar(1.25); m.add(o)
      const a = RR() * Math.PI * 2, th = Math.sqrt(RR()) * 1.2
      m.quaternion.setFromUnitVectors(up, new THREE.Vector3(Math.cos(a) * Math.sin(th), Math.sin(a) * Math.sin(th), Math.cos(th)))
      star.add(m)
    }
    star.add(new THREE.Mesh(keep(new THREE.IcosahedronBufferGeometry(0.03, 1)), starMat))
    star.position.z = 0.02; hole.add(star)
  }

  // ---------- Rauch: Kugeln, gerichtet aus dem Loch geschleudert (Form aus SMOKE_PARAMS) ----------
  // Zufallswerte je Kugel-Index fest aus dem Seed (eigener Generator): mehr Kugeln = dieselben plus neue,
  // Slider ändern nur die Formel, nicht die Zufallszahlen; die Splitter bleiben davon unberührt.
  const U = 12, uni = new Float32Array(MAX_GRAINS * U)
  { const RS = rng(seed * 7919 + 101); for (let i = 0; i < uni.length; i++) uni[i] = RS() }
  const grains = []
  for (let i = 0; i < MAX_GRAINS; i++) {
    const u = k => uni[i * U + k]
    grains.push({
      a: u(0) * Math.PI * 2, thU: Math.sqrt(u(1)), along: u(2), sz: u(3), kU: u(4), riseU: u(5),
      f0U: u(6), f1U: u(7), delay: u(8) * 0.03, spin: u(9) * Math.PI * 2, spinW: (u(10) - 0.5) * 2, wob: u(11) * 6,
      drift: new THREE.Vector3(uni[(i * U + 3) % uni.length] - 0.5, 0, uni[(i * U + 7) % uni.length] - 0.5),
      d: { a: 0, th: 0 }, geo: i % 2, slot: i >> 1
    })
  }
  let sp = resolveSmoke({ smokeParams: opts.smokeParams }), nGrains = 0
  function setSmoke (params, amount) {
    sp = resolveSmoke({ smokeParams: params })
    const a = amount == null ? 1 : Math.max(0, amount)
    nGrains = Math.min(MAX_GRAINS, Math.round(sp.count * a))
    const spr = sp.spread * Math.PI / 180
    for (let i = 0; i < MAX_GRAINS; i++) {
      const g = grains[i]
      g.on = i < nGrains
      g.d.a = g.a; g.d.th = g.thU * spr
      // Entfernung auf der Strahlachse: stretch verteilt die Kugeln zwischen Loch und Spitze
      const f = 1 - sp.stretch * Math.pow(g.along, 0.85)
      g.dist = sp.reach * f
      g.k = sp.burst * (0.75 + 0.5 * g.kU)
      // Spitze dünner, Kugeln am Loch dicker (Spray); bei stretch 0 alle ähnlich
      g.s1 = sp.puffSize * (0.6 + 0.8 * g.sz) * (1 - 0.45 * sp.stretch * (1 - f))
      g.r = sp.rise * (0.6 + 0.8 * g.riseU)
      const lf = sp.life * (1 - 0.3 * sp.stretch * (1 - f))   // Spitze verfliegt früher
      g.f0 = lf * (0.3 + 0.25 * g.f0U)
      g.f1 = lf * (0.75 + 0.25 * g.f1U)
    }
    frameVersion++
  }
  const smokeMat = keep(fxMaterial(THREE, 0xf2f2f2, { flash, flashGain: 0.2 })), smokeHull = keep(hullMaterial(THREE, 0x5a5a5a, 0.0028))
  const LUMPS = [0, 1].map(k => keep(lumpGeo(THREE, k + (seed % 3))))
  const smokeSets = LUMPS.map(geo => instSet(THREE, geo, MAX_GRAINS / 2, smokeMat, smokeHull))

  const cone = maxAng => ({ a: R() * Math.PI * 2, th: Math.sqrt(R()) * maxAng })
  // ---------- Splitter: grobe Putzbrocken + feiner Staub, Physik in festen Schritten ----------
  const chips = []
  for (let i = 0; i < 46; i++) {
    const coarse = i < 22
    chips.push({
      size: coarse ? 0.012 + R() * 0.022 : 0.004 + R() * 0.006,
      d: cone(coarse ? 0.85 : 1.0), upBias: 0.15,
      speed: coarse ? 1.5 + R() * 2.6 : 0.8 + R() * 2.0,
      flat: new THREE.Vector3(1.2, 0.8, 0.3 + R() * 0.25),
      axis: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(),
      w: 8 + R() * 25,
      rot0: new THREE.Quaternion().setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6)),
      drag: coarse ? 0.6 : 2.2,
      geo: i % 3
    })
  }
  const chipMat = keep(fxMaterial(THREE, 0xc8c8c8, { flash, flashGain: 0.5 })), chipHull = keep(hullMaterial(THREE, 0x2e2e2e, 0.003))
  const chipSets = CHIPS.map((geo, k) => instSet(THREE, geo, chips.filter(c => c.geo === k).length, chipMat, chipHull))
  { const c = [0, 0, 0]; chips.forEach(ch => { ch.slot = c[ch.geo]++ }) }

  // Reihenfolge: Rauch/Splitter als Kinder von root (Welt-Achsen)
  smokeSets.concat(chipSets).forEach(s => { root.add(s.mesh); root.add(s.hull) })
  smokeSets.concat(chipSets).forEach(s => disposables.push(s.geo))

  // ---------- Rahmen (Normale, Bodenhöhe, Größe) ----------
  const dirOf = (d, out) => {
    const sx = Math.cos(d.a) * Math.sin(d.th), sy = Math.sin(d.a) * Math.sin(d.th), sz = Math.cos(d.th)
    return out.set(0, 0, 0).addScaledVector(T, sx).addScaledVector(B, sy).addScaledVector(N, sz)
  }
  function setFrame (normal, height, size) {
    const n = new THREE.Vector3(normal && normal.x || 0, normal && normal.y || 0, normal && normal.z || 0)
    if (n.lengthSq() < 1e-8) n.set(0, 0, 1)
    N.copy(n.normalize())
    // T/B: B möglichst "oben" an der Wand, damit Wand-Körner seitlich und nach oben fliegen
    if (Math.abs(N.y) < 0.95) { B.copy(up).addScaledVector(N, -N.dot(up)).normalize() } else { B.set(0, 0, -Math.sign(N.y)) }
    T.crossVectors(B, N).normalize()
    hole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), N)
    const s = size > 0 ? size : 1
    root.scale.setScalar(s)
    floorLocal = (height == null ? -10 : -Math.max(0, height) / s)
    light.position.copy(N).multiplyScalar(0.15)
    light.distance = 2.2 * s
    frameVersion++
  }
  setFrame(opts.normal, opts.height, opts.size)
  setSmoke(opts.smokeParams, opts.smoke)

  // ---------- Zustand zur Zeit t (Sekunden nach dem Einschlag) ----------
  const P = new THREE.Vector3(), V = new THREE.Vector3(), D = new THREE.Vector3(), S = new THREE.Vector3()
  const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1)
  let lastT = NaN, lastVersion = -1
  const allSets = () => smokeSets.concat(chipSets)
  function setTime (t) {
    t = +t || 0
    if (t === lastT && lastVersion === frameVersion) return
    lastT = t; lastVersion = frameVersion
    // vor dem Einschlag: nichts zu sehen; das Licht bleibt in der Szene (Intensität 0), sonst kompiliert Three die Shader neu
    const before = t < 0
    // nicht per visible schalten: das erste Zeigen eines Teils würde einen Shader kompilieren
    hole.scale.setScalar(before ? 1e-5 : 1)
    allSets().forEach(s => { s.mesh.count = before ? 0 : s.n; s.hull.count = before ? 0 : s.n })
    if (before) { light.intensity = 0; flash.value = 0; star.scale.setScalar(1e-5); return }

    // Blitz
    const fl = t < 0.06 ? 1 - t / 0.06 : 0
    light.intensity = 4 * fl
    flash.value = fl
    // Stern nie unsichtbar schalten (erstes Zeigen würde einen Shader kompilieren), sondern auf fast null skalieren
    star.scale.setScalar(t < 0.05 ? 0.6 + t / 0.05 : 1e-5)

    // Rauch: gerichtet heraus (Strahl), stark abbremsen, aufweiten, dann langsam aufsteigen und ausblenden
    for (const g of grains) {
      const set = smokeSets[g.geo], tau = t - g.delay
      if (!g.on || tau <= 0 || tau >= g.f1) { set.set(g.slot, P, Q, S, 0); continue }
      const op = tau < g.f0 ? 1 : Math.max(0, 1 - (tau - g.f0) / (g.f1 - g.f0))
      dirOf(g.d, D)
      const e = Math.exp(-g.k * tau)
      const travel = g.dist * (1 - e)
      const speed = g.dist * g.k * e
      const tauR = 0.35
      const rise = g.r * (tau - tauR * (1 - Math.exp(-tau / tauR)))
      const grow = 0.3 + 0.7 * (1 - Math.exp(-8 * tau))
      const widen = 1 + 0.7 * tau / sp.life                       // aufweiten nach dem Abbremsen
      let s = g.s1 * grow * widen * (1 - 0.3 * (1 - op)) * Math.min(1, tau / 0.02 + 0.2)
      P.copy(D).multiplyScalar(travel)
      P.y += rise + Math.sin(g.wob + tau * 2.2) * 0.008 * tau
      P.addScaledVector(g.drift, 0.1 * tau)
      // nicht in die Wand, nicht in den Boden
      const dn = P.dot(N)
      if (dn < 0.7 * s) P.addScaledVector(N, 0.7 * s - dn)
      if (P.y < floorLocal + 0.6 * s) P.y = floorLocal + 0.6 * s
      // bei hoher Geschwindigkeit entlang der Flugrichtung gestreckt
      const st = 1 + Math.min(2.5, speed * 0.25)
      S.set(s / Math.sqrt(st), s / Math.sqrt(st), s * st)
      Q.setFromUnitVectors(Z, D)
      Q2.setFromAxisAngle(Z, g.spin + g.spinW * tau)
      Q.multiply(Q2)
      set.set(g.slot, P, Q, S, op)
    }
    smokeSets.forEach(s => s.commit())

    // Splitter (feste Schritte, damit Bodenabpraller deterministisch sind)
    const dt = 1 / 240, steps = Math.round(Math.min(t, T_END) / dt)
    for (const c of chips) {
      const set = chipSets[c.geo]
      if (t <= 0.005) { set.set(c.slot, P, Q, S, 0); continue }
      dirOf(c.d, V); V.y += c.upBias; V.normalize().multiplyScalar(c.speed)
      P.copy(N).multiplyScalar(0.01)
      let ang = 0, w = c.w, rest = false
      const fy = floorLocal + c.size * 0.3
      for (let i = 0; i < steps && !rest; i++) {
        V.y += GRAV * dt; V.multiplyScalar(Math.exp(-c.drag * dt)); P.addScaledVector(V, dt); ang += w * dt
        if (P.y < fy) { P.y = fy; V.y = -V.y * 0.3; V.x *= 0.5; V.z *= 0.5; w *= 0.5; if (Math.abs(V.y) < 0.15) { V.set(0, 0, 0); rest = true } }
      }
      S.copy(c.flat).multiplyScalar(c.size)
      Q2.setFromAxisAngle(c.axis, ang)
      Q.copy(c.rot0).premultiply(Q2)
      set.set(c.slot, P, Q, S, 1)
    }
    chipSets.forEach(s => s.commit())
  }

  function dispose () {
    disposables.forEach(d => { try { d.dispose() } catch (e) {} })
    if (root.parent) root.parent.remove(root)
  }

  return { root, light, setTime, setFrame, setSmoke, dispose, duration: T_END }
}

module.exports = { createImpact, IMPACT_DURATION: T_END, SMOKE_PARAMS, SMOKE_PRESETS, DEFAULT_SMOKE_PRESET, resolveSmoke }
