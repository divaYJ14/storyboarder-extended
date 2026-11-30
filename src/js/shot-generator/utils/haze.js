// World › Atmosphere › Haze (Teil 6, 30.11.2026)
//
// A volumetric haze that looks the same from every direction: the fog of three.js is replaced by
// an exponential fog over the true 3D distance camera → surface (not the view depth), optionally
// with a height falloff (outdoor mist: thick on the ground, thin above). Every material with
// fog: true gets it, including the outline pass and the dark-ground materials.
//
// How it is wired into three r115 without touching every material:
// - The fog shader chunks are replaced once on import. Only the FOG_EXP2 branch changes; the linear
//   fog (Depth shading uses it) works as before.
// - The extra parameters live in one uniform `hazeParams` (vec4: start distance, layer height, ground
//   height, max amount). Its value is ONE shared plain object: UniformsUtils.clone copies plain objects
//   by reference, so all materials read the same values and nothing has to be updated per material.
//   Materials without the uniform (foreign ShaderMaterials) get 0 = even haze, no crash.
// - The haze itself is a FogExp2 (renderer sets fogColor and fogDensity); fogDensity is the
//   extinction per metre, not the squared three.js density.
import * as THREE from 'three'

export const HAZE_PARAMS = { x: 0, y: 0, z: 0, w: 1 }
// Depth shading on top of the haze (x near, y far, z on 0/1): DepthShading keeps the haze as scene fog
// and switches this on, so the far-to-black fade follows the haze instead of replacing it
export const HAZE_DEPTH = { x: 0, y: 1, z: 0, w: 0 }

let patched = false
const patch = () => {
  if (patched) return
  patched = true
  const C = THREE.ShaderChunk
  C.fog_pars_vertex = `
#ifdef USE_FOG
  varying float fogDepth;
  varying vec3 hazeViewPos;
#endif
`
  C.fog_vertex = `
#ifdef USE_FOG
  fogDepth = -mvPosition.z;
  hazeViewPos = mvPosition.xyz;
#endif
`
  C.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float fogDepth;
  varying vec3 hazeViewPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
    uniform vec4 hazeParams;
    uniform vec4 hazeDepth;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
`
  C.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    // true distance (same value whatever way the camera looks), minus the clear zone in front of the lens
    float hzL = max( length( hazeViewPos ) - hazeParams.x, 0.0 );
    float hzAvg = 1.0;
    if ( hazeParams.y > 0.0 ) {
      // world height of this point: inverse of the (rigid) view matrix
      vec3 hzRel = hazeViewPos - viewMatrix[ 3 ].xyz;
      float hzY = dot( viewMatrix[ 1 ].xyz, hzRel ) - hazeParams.z;
      float hzC = cameraPosition.y - hazeParams.z;
      float hzE0 = exp( - max( hzC, 0.0 ) / hazeParams.y );
      float hzE1 = exp( - max( hzY, 0.0 ) / hazeParams.y );
      float hzDy = max( hzY, 0.0 ) - max( hzC, 0.0 );
      // mean density along the ray through a layer that thins out upwards
      hzAvg = abs( hzDy ) > 0.01 ? hazeParams.y * ( hzE0 - hzE1 ) / hzDy : hzE0;
    }
    float fogFactor = 1.0 - exp( - fogDensity * hzL * hzAvg );
    fogFactor *= ( hazeParams.w > 0.0 ? hazeParams.w : 1.0 );
    // Depth shading: same linear fade to #0e0e0e as without haze, applied after the haze
    if ( hazeDepth.z > 0.0 ) {
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
      fogFactor = smoothstep( hazeDepth.x, hazeDepth.y, fogDepth ) * hazeDepth.z;
      gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 0.0549 ), fogFactor );
      fogFactor = 0.0;
    }
  #else
    float fogFactor = smoothstep( fogNear, fogFar, fogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`
  const add = u => {
    if (u && u.fogColor && !u.hazeParams) u.hazeParams = { value: HAZE_PARAMS }
    if (u && u.fogColor && !u.hazeDepth) u.hazeDepth = { value: HAZE_DEPTH }
  }
  add(THREE.UniformsLib.fog)
  Object.keys(THREE.ShaderLib).forEach(k => add(THREE.ShaderLib[k].uniforms))
}
patch()

// density 0..1 → extinction per metre. 0 = a faint far haze (95 % at ~120 m), 1 = thick (95 % at ~3 m).
// Default 35 % hides ~95 % at about 33 m: a room of 10 m gets a clear veil (~60 % at the back wall).
export const extinction = density => {
  const d = Math.min(1, Math.max(0, density || 0))
  const reach = 120 * Math.pow(3 / 120, d)
  return 3 / reach
}

// distance in metres at which the haze hides ~95 % (shown in the inspector)
export const reachOf = density => 3 / extinction(density)

export const AUTO_COLOR = { haze: 0xbdb9b2, mist: 0xaeb4bb }
// Auto colour in the Dark ground tone: a dim haze, still clearly brighter than the dark background
export const AUTO_COLOR_DARK = { haze: 0x5c5a57, mist: 0x565c63 }
export const hazeColorOf = fog => (fog && fog.color != null ? fog.color : AUTO_COLOR[(fog && fog.kind) || 'haze'] || AUTO_COLOR.haze)

export class HazeFog extends THREE.FogExp2 {
  constructor (color, k) {
    super(color, k)
    this.isHaze = true
  }
}

// how much of the empty background (sky) turns into haze colour: roughly a view straight ahead
// into 40 m of haze at eye height
export const skyAmount = fog => {
  if (!fog || !fog.visible) return 0
  const k = extinction(fog.density)
  const layer = fog.kind === 'mist' ? Math.exp(-1.6 / Math.max(0.3, fog.height || 2.5)) : 1
  return Math.min(0.92, 1 - Math.exp(-k * 40 * layer))
}

// applies World › Atmosphere › Haze to a scene; returns nothing. Called on every change.
export const applyHaze = (scene, fog) => {
  if (!scene) return
  if (!fog || !fog.visible) {
    scene.fog = null
    scene.userData.haze = null
    return
  }
  const color = new THREE.Color(hazeColorOf(fog))
  const k = extinction(fog.density) * (fog.kind === 'mist' ? 1.6 : 1)
  scene.fog = new HazeFog(color, k)
  HAZE_PARAMS.x = Math.max(0, fog.near != null ? Math.min(fog.near, 50) : 0)
  HAZE_PARAMS.y = fog.kind === 'mist' ? Math.max(0.3, fog.height || 2.5) : 0
  HAZE_PARAMS.z = 0
  HAZE_PARAMS.w = 1
  const auto = fog.color == null
  scene.userData.haze = { color, sky: skyAmount(fog), darkColor: auto ? new THREE.Color(AUTO_COLOR_DARK[fog.kind] || AUTO_COLOR_DARK.haze) : null }
}

// background colour with the haze over it (used for the board image and both ground tones)
// color: the haze colour of this render call (Dark tone swaps the auto colour), default the real one
export const hazedBackground = (scene, base, color) => {
  const h = scene && scene.userData.haze
  if (!h || !base) return base
  return base.clone().lerp(color || h.color, h.sky)
}
