// World › Atmosphere: weather particles and mist wisps (Teil 6, 30.11.2026).
// The haze itself is fog on the scene (utils/haze.js); this adds what moves through it.
//
// Weather (rain / snow / dust): one mesh of camera-facing quads. The vertex shader places every drop
// in a box around the camera that is rendering right now (`cameraPosition`), so it works the same in
// the shot camera, the free view, "All cameras" and Save to Board, from every direction. Drops wrap
// around inside the box while they fall; time is wall-clock, so every view shows the same moment.
// Mist wisps: soft sprites (always facing the camera, never seen as plates) lying in the mist layer.
// Both are on SHOT_LAYERS (board image) and skipped by the shading effects (filter in ShadingEffect).
import * as THREE from 'three'
import React, { useMemo, useEffect } from 'react'
import { SHOT_LAYERS } from '../../utils/ShotLayers'

const MAX_DROPS = 14000

// per weather kind: box around the camera (m), count at 0 % / 100 %, fall speed (m/s), streak length,
// width (m), sideways sway (m), wind speed at 100 % (m/s), round flakes
export const WEATHER_KINDS = {
  rain: { box: [30, 16, 30], min: 800, max: 13000, fall: 9, len: 0.55, width: 0.011, sway: 0, wind: 7, round: 0, opacity: 0.6, minPx: 0.9 },
  snow: { box: [24, 14, 24], min: 500, max: 9000, fall: 0.9, len: 0.045, width: 0.022, sway: 0.35, wind: 2.5, round: 1, opacity: 0.9, minPx: 1.1 },
  dust: { box: [10, 6, 10], min: 400, max: 5000, fall: 0.03, len: 0.012, width: 0.006, sway: 0.25, wind: 0.4, round: 1, opacity: 0.85, minPx: 2 }
}

const vertexShader = `
attribute vec4 seed;
attribute vec2 corner;
uniform float uTime;
uniform vec3 uBox;
uniform float uFall;
uniform vec2 uWind;
uniform float uLen;
uniform float uWidth;
uniform float uSway;
uniform float uMinPx;
uniform float uRound;
uniform float uViewH;
varying float vAlpha;
varying vec2 vCorner;
void main() {
  float spd = uFall * (0.75 + 0.5 * seed.w);
  vec3 vel = vec3(uWind.x, -spd, uWind.y);
  vec3 p = seed.xyz * uBox + vel * uTime;
  p.x += sin(uTime * 0.9 + seed.w * 40.0) * uSway;
  p.z += cos(uTime * 0.7 + seed.x * 30.0) * uSway;
  p.y += sin(uTime * 0.5 + seed.z * 20.0) * uSway * 0.5;
  vec3 origin = cameraPosition - uBox * 0.5;
  p = origin + mod(p - origin, uBox);
  vec3 dir = length(vel) > 0.2 ? normalize(vel) : vec3(0.0, -1.0, 0.0);
  // never thinner than uMinPx on screen: in a small view (shot camera in the panel) the drops and
  // specks would fall below one pixel and flicker away; a big view keeps the physical size
  float pxPerM = projectionMatrix[1][1] * uViewH * 0.5 / max(length(p - cameraPosition), 0.05);
  float grow = max(1.0, uMinPx / max(uWidth * 2.0 * pxPerM, 1e-4));
  float len = uRound > 0.5 ? uLen * grow : uLen;
  vec3 pos = p - dir * len * corner.y;
  vec3 toCam = normalize(cameraPosition - pos);
  vec3 side = cross(dir, toCam);
  side = length(side) > 0.001 ? normalize(side) : vec3(1.0, 0.0, 0.0);
  pos += side * uWidth * grow * corner.x;
  // soft edge of the box, nothing right at the lens, nothing below the ground
  vec3 rel = (p - cameraPosition) / (uBox * 0.5);
  float edge = 1.0 - smoothstep(0.65, 1.0, max(abs(rel.x), max(abs(rel.y), abs(rel.z))));
  float dist = length(p - cameraPosition);
  float near = smoothstep(0.25, 0.9, dist);
  vAlpha = edge * near * (0.55 + 0.45 * seed.w) * step(0.0, p.y);
  vCorner = corner;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}
`
const fragmentShader = `
uniform vec3 uColor;
uniform vec3 uRim;
uniform float uOpacity;
uniform float uRound;
varying float vAlpha;
varying vec2 vCorner;
void main() {
  float a = uOpacity * vAlpha;
  vec3 col = uColor;
  if (uRound > 0.5) {
    float d = length(vec2(vCorner.x, vCorner.y * 2.0 - 1.0));
    if (d > 1.0) discard;
    col = mix(uColor, uRim, smoothstep(0.35, 0.85, d));
  } else {
    a *= mix(1.0, 0.35, vCorner.y);
    col = mix(uColor, uRim, abs(vCorner.x));
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
}
`

const random = seed => () => {
  // small deterministic generator, same drops on every start
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

const viewport = new THREE.Vector4()
const buildWeatherMesh = () => {
  const rnd = random(12345)
  const seeds = new Float32Array(MAX_DROPS * 4 * 4)
  const corners = new Float32Array(MAX_DROPS * 4 * 2)
  const positions = new Float32Array(MAX_DROPS * 4 * 3)
  const index = new Uint32Array(MAX_DROPS * 6)
  const C = [[-1, 0], [1, 0], [1, 1], [-1, 1]]
  for (let i = 0; i < MAX_DROPS; i++) {
    const s = [rnd(), rnd(), rnd(), rnd()]
    for (let v = 0; v < 4; v++) {
      const k = i * 4 + v
      seeds.set(s, k * 4)
      corners.set(C[v], k * 2)
    }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
  geometry.setAttribute('corner', new THREE.BufferAttribute(corners, 2))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uBox: { value: new THREE.Vector3(30, 16, 30) },
      uFall: { value: 9 },
      uWind: { value: new THREE.Vector2(0, 0) },
      uLen: { value: 0.5 },
      uWidth: { value: 0.01 },
      uSway: { value: 0 },
      uColor: { value: new THREE.Color(1, 1, 1) },
      uRim: { value: new THREE.Color(1, 1, 1) },
      uOpacity: { value: 0.6 },
      uRound: { value: 0 },
      uMinPx: { value: 1 },
      uViewH: { value: 500 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 10
  mesh.raycast = () => {}
  mesh.userData.type = 'weather'
  mesh.layers.enable(SHOT_LAYERS)
  // colour follows what is behind it in this very render call (dark tone, light tone, board image)
  mesh.onBeforeRender = (renderer, scene) => {
    const u = material.uniforms
    u.uTime.value = (performance.now() / 1000) % 600
    u.uViewH.value = renderer.getCurrentViewport(viewport).w || 500
    const bg = scene.background && scene.background.isColor ? scene.background : null
    const light = bg ? (bg.r * 0.3 + bg.g * 0.59 + bg.b * 0.11) > 0.45 : false
    const kind = mesh.userData.kind
    if (kind === 'rain') {
      u.uColor.value.set(light ? 0x3e4650 : 0xdfe7f0)
      u.uRim.value.set(light ? 0x5a636e : 0xaeb8c4)
    } else if (kind === 'snow') {
      u.uColor.value.set(0xffffff)
      u.uRim.value.set(light ? 0x77808c : 0xdde4ec)
    } else {
      u.uColor.value.set(light ? 0x554c42 : 0xe8dcc8)
      u.uRim.value.set(light ? 0x6e6458 : 0xbfb29d)
    }
    material.uniformsNeedUpdate = true
  }
  return mesh
}

const updateWeather = (mesh, weather) => {
  const kind = weather && WEATHER_KINDS[weather.kind]
  mesh.visible = !!kind
  if (!kind) return
  const amount = Math.min(1, Math.max(0, weather.amount != null ? weather.amount : 0.5))
  const wind = Math.min(1, Math.max(0, weather.wind != null ? weather.wind : 0))
  const count = Math.round(kind.min + (kind.max - kind.min) * amount)
  mesh.geometry.setDrawRange(0, Math.min(MAX_DROPS, count) * 6)
  const u = mesh.material.uniforms
  u.uBox.value.fromArray(kind.box)
  u.uFall.value = kind.fall
  u.uWind.value.set(kind.wind * wind, kind.wind * wind * 0.35)
  u.uLen.value = kind.len
  u.uWidth.value = kind.width
  u.uSway.value = kind.sway
  u.uOpacity.value = kind.opacity
  u.uRound.value = kind.round
  u.uMinPx.value = kind.minPx
  mesh.userData.kind = weather.kind
}

// soft round blob with a little texture, drawn once
let wispTexture = null
const getWispTexture = () => {
  if (wispTexture) return wispTexture
  const S = 128
  const cv = document.createElement('canvas')
  cv.width = cv.height = S
  const g = cv.getContext('2d')
  const rnd = random(777)
  for (let i = 0; i < 14; i++) {
    const x = S * (0.3 + 0.4 * rnd()), y = S * (0.35 + 0.3 * rnd()), r = S * (0.18 + 0.2 * rnd())
    const grd = g.createRadialGradient(x, y, 0, x, y, r)
    grd.addColorStop(0, 'rgba(255,255,255,0.22)')
    grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, S, S)
  }
  wispTexture = new THREE.CanvasTexture(cv)
  return wispTexture
}

const WISPS = 46
const buildWisps = () => {
  const group = new THREE.Group()
  group.userData.type = 'mist-wisps'
  const rnd = random(4242)
  for (let i = 0; i < WISPS; i++) {
    const material = new THREE.SpriteMaterial({ map: getWispTexture(), transparent: true, depthWrite: false, fog: true })
    const s = new THREE.Sprite(material)
    s.raycast = () => {}
    s.frustumCulled = false
    s.layers.enable(SHOT_LAYERS)
    s.userData.seed = [rnd(), rnd(), rnd(), rnd()]
    // fade wisps that come close to the lens, and hide them in Depth shading (its own fog)
    s.onBeforeRender = (renderer, scene, camera) => {
      const d = camera.position.distanceTo(s.position)
      const near = THREE.Math.smoothstep(d, s.scale.x * 0.35, s.scale.x * 1.1)
      const isHaze = scene.fog && scene.fog.isHaze
      material.opacity = isHaze ? s.userData.opacity * near : 0
      // same colour as the haze of this render call (Dark tone uses a dimmer auto colour)
      if (isHaze) material.color.copy(scene.fog.color)
    }
    group.add(s)
  }
  return group
}

const updateWisps = (group, fog, room) => {
  const on = !!(fog && fog.visible && fog.kind === 'mist')
  group.visible = on
  if (!on) return
  const H = Math.max(0.3, fog.height || 2.5)
  const density = Math.min(1, Math.max(0, fog.density != null ? fog.density : 0.35))
  // inside a limited room the wisps stay in it, outdoors they spread over 70 m around the origin
  const w = room && room.visible ? room.width : 70
  const l = room && room.visible ? room.length : 70
  group.children.forEach((s, i) => {
    const [a, b, c, d] = s.userData.seed
    const size = (2.5 + 5 * c) * Math.min(1.6, Math.max(0.6, H / 2.5))
    s.position.set((a - 0.5) * w, H * (0.15 + 0.5 * d), (b - 0.5) * l)
    s.scale.set(size * 1.8, size * 0.7, 1)
    s.material.rotation = (d - 0.5) * 0.4
    s.userData.opacity = 0.22 + 0.5 * density
  })
}

const Atmosphere = React.memo(({ fog, weather, room }) => {
  const weatherMesh = useMemo(buildWeatherMesh, [])
  const wisps = useMemo(buildWisps, [])

  useEffect(() => { updateWeather(weatherMesh, weather) }, [weather])
  useEffect(() => { updateWisps(wisps, fog, room) }, [fog, room && room.visible, room && room.width, room && room.length])

  useEffect(() => () => {
    weatherMesh.geometry.dispose()
    weatherMesh.material.dispose()
    wisps.children.forEach(s => s.material.dispose())
  }, [])

  return <group userData={{ type: 'atmosphere' }}>
    <primitive object={ weatherMesh }/>
    <primitive object={ wisps }/>
  </group>
})

export default Atmosphere
