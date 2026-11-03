

import * as THREE from 'three'
import { Object3D, Sprite } from 'three'
import createGeometry from 'three-bmfont-text'

import allSprites from './IconContainer'

// Beschriftungen in konstanter Bildschirmgroesse: Rendert eine Kamera mit userData.labelPx (Draufsicht im Panel),
// wird der Text pro Bild so skaliert, dass er labelPx Pixel gross ist – unabhaengig von Ortho-Zoom und Panelgroesse.
// Ohne labelPx (Board-Export "Camera plot") bleibt die urspruengliche Weltgroesse.
const rendererSize = new THREE.Vector2()
function labelBeforeRender (renderer, scene, camera) {
    const base = this.userData.labelBase
    const px = camera.userData && camera.userData.labelPx
    let k = 1
    if (px && camera.isOrthographicCamera) {
        renderer.getSize(rendererSize)
        const worldPerPx = (camera.right - camera.left) / (camera.zoom || 1) / Math.max(1, rendererSize.x)
        const fontSize = (this.geometry._opt && this.geometry._opt.font && this.geometry._opt.font.info.size) || 82
        k = (px * (base.scale / 0.006) * worldPerPx / fontSize) / base.scale
    }
    if (Math.abs(this.scale.x - base.scale * k) < 1e-9) return
    this.scale.set(base.scale * k, base.scale * k, base.scale * k)
    this.position.set(base.x, base.y, base.z * k)
    this.updateMatrixWorld(true)
}
class IconSprites extends Object3D {
    constructor(type, mesh) {
        super()
        let icon 
        switch(type) {
            case 'character':
                icon = allSprites.character
                break
            case 'camera':
                icon = allSprites.camera
                break
            case 'light':
                icon = allSprites.light
                break
            case 'object':
                icon = allSprites.object
                break
            case 'volume':
                icon = allSprites.volume
                break
            case 'image':
                icon = allSprites.image
                break
        }
        this.mesh = mesh.clone()
        this.textMeshes = []
        this.icon = icon.clone()
        this.add(this.icon)
    }
    
    addText(text, index, position = { x: 0.7, y: 0, z: 0 }, scale = 0.006, rotation = { x: -Math.PI/2, y: Math.PI, z: Math.PI }) {
        let mesh = this.mesh.clone()
        mesh.geometry = createGeometry(mesh.geometry._opt)
        mesh.scale.set(scale, scale, scale)
        mesh.rotation.set(rotation.x, rotation.y, rotation.z)
        mesh.position.set(position.x, position.y, position.z)
        mesh.userData.text = text
        mesh.userData.labelBase = { scale, x: position.x, y: position.y, z: position.z }
        mesh.onBeforeRender = labelBeforeRender
        mesh.geometry.update(text)
        this.textMeshes.push({ key:index, value:mesh })
        this.add(mesh)
    }

    changeText(indexOfText, text) {
        let textField = this.isTextExists(indexOfText).value
        if(!textField) return
        textField.geometry.update(text)
    }

    setSelected(value) {
        this.icon.material.color.set(value
            ? 0xff00ff
            : 0xffffff
          )
    }

    isTextExists(indexOfText) {
        return this.textMeshes.find(object => object.key === indexOfText )
    }
}

Sprite.prototype.clone = function ( recursive ) {
    
    let result = new this.constructor().copy (this, recursive)
    result.material = this.material.clone()
    result.material.map = this.material.map
    if (this.clones) this.clones.push(result)
    else this.clones = [result]
    return result
}

export default IconSprites
