import * as THREE from 'three'
import ShadingEffect from "./ShadingEffect"
import { HAZE_DEPTH } from '../../shot-generator/utils/haze'

// colour of "far away": dark, so near objects stand out light
const DEPTH_FAR = '#0e0e0e'
const DEPTH_TYPES = { character: true, object: true, image: true, arrow: true, light: true, volume: false }
class DepthShading extends ShadingEffect {

    constructor( renderer ){
        super(renderer)
        this.depthMaterials = {}
        this.originalMaterials = {}
        this.fog = new THREE.Fog(new THREE.Color(DEPTH_FAR), 0, 20)
    }

    cleanupCache() {
        super.cleanupCache();
        let depthMaterials = Object.keys(this.depthMaterials);
        for ( var i = 0, il = depthMaterials.length; i < il; i ++ ) {
            let depthMaterial = this.depthMaterials[depthMaterials[i]];
            depthMaterial.dispose();
            this.depthMaterials[depthMaterials[i]] = undefined;
        }
        this.depthMaterials = undefined;
        this.originalMaterials = undefined;
    }

    getShaderMaterial( material ) {
        if(!this.depthMaterials[material.uuid]) {
            let depthMaterial = new THREE.MeshDepthMaterial(
                { 
                    depthTest: true,
                    depthWrite: true,
                    side: THREE.FrontSide,
                });
            this.depthMaterials[material.uuid] = depthMaterial;

            this.originalMaterials[depthMaterial.uuid] = material;
        }

        this.depthMaterials[material.uuid].skinning = material.skinning;
        this.depthMaterials[material.uuid].morphTargets = material.morphTargets;
        this.depthMaterials[material.uuid].morphNormals = material.morphNormals;
        this.depthMaterials[material.uuid].fog = material.fog;
        this.depthMaterials[material.uuid].needsUpdate = true;
        return this.depthMaterials[material.uuid];
    }

    getOriginalMaterial( material ) {
        return this.originalMaterials[material.uuid];
    }

    setDepthShading( getMaterial ) {
        for(let i = 0; i < this.objects.length; i++) {
            let object = this.objects[i];
            if ( Array.isArray( object.material ) ) {
                for ( var j = 0, jl = object.material.length; j < jl; j ++ ) {
    
                    object.material[ j ] = getMaterial( object.material[ j] );
    
                }
    
            } else {
    
                let outlineMaterial = getMaterial( object.material );
                object.material = outlineMaterial;
                
            }   
        }
    }

    // Depth: near is light, far fades into black. Linear fog whose range follows the camera's
    // distance to the scene objects, so it reads the same in the shot camera (a few metres),
    // the free view (often further away) and Save to Board. The top view (orthographic) stays clear.
    updateRange( scene, camera ) {
        let min = Infinity, max = 0
        const p = this.tmp || (this.tmp = new THREE.Vector3())
        const cp = camera.getWorldPosition(this.cp || (this.cp = new THREE.Vector3()))
        const visit = o => {
            const t = o.userData && o.userData.type
            if (!o.visible || !DEPTH_TYPES[t]) return false
            o.getWorldPosition(p)
            p.y += t === 'character' ? 1 : 0 // middle of a body, not the feet
            const d = p.distanceTo(cp)
            if (d < min) min = d
            if (d > max) max = d
            return true
        }
        // scene objects sit directly in the scene or in its root group
        for (let i = 0; i < scene.children.length; i++) {
            const c = scene.children[i]
            if (!visit(c)) for (let j = 0; j < c.children.length; j++) visit(c.children[j])
        }
        if (min === Infinity) { min = 2; max = 8 }
        // the nearest object stays fully light, everything behind the furthest one is nearly black
        this.fog.near = Math.max(0, min - 0.5)
        this.fog.far = Math.max(this.fog.near + 5, max + 5)
    }

    render( scene, camera ) {
        super.render(scene, camera)
        let isPlot = camera instanceof THREE.OrthographicCamera
        if (isPlot) return this.renderer.render(scene, camera)
        // the scene's own fog (World > Atmosphere) and background come back afterwards
        const sceneFog = scene.fog
        const background = scene.background
        this.updateRange(scene, camera)
        // with World > Atmosphere > Haze on, the haze stays and the depth fade is added in its shader
        const haze = sceneFog && sceneFog.isHaze
        if (haze) {
            HAZE_DEPTH.x = this.fog.near
            HAZE_DEPTH.y = this.fog.far
            HAZE_DEPTH.z = 1
        } else {
            scene.fog = this.fog
        }
        scene.background = this.fog.color
        try {
            this.renderer.render(scene, camera)
        } finally {
            HAZE_DEPTH.z = 0
            scene.fog = sceneFog
            scene.background = background
        }
    }
}

export default DepthShading;