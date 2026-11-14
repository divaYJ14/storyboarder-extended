

import * as THREE from 'three'
import { Object3D, Sprite } from 'three'
import createGeometry from 'three-bmfont-text'

import allSprites, { iconMaps } from './IconContainer'
// Beschriftungen in konstanter Bildschirmgroesse, Farben der dunklen Draufsicht, Versatz bei Kollision
import { labelBeforeRender, lineSpriteBeforeRender } from './labelLayout'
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
        this.isIconSprites = true
        this.type = type
        this.selected = false
        this.mesh = mesh.clone()
        this.textMeshes = []
        this.icon = icon.clone()
        // Strich-Sprites (Bildwinkel der Kamera) sind schwarz; auf dunkler Draufsicht grau
        if (type === 'object') this.icon.onBeforeRender = lineSpriteBeforeRender
        this.add(this.icon)
    }
    
    addText(text, index, position = { x: 0.7, y: 0, z: 0 }, scale = 0.006, rotation = { x: -Math.PI/2, y: Math.PI, z: Math.PI }) {
        let mesh = this.mesh.clone()
        mesh.geometry = createGeometry(mesh.geometry._opt)
        // eigenes Material je Beschriftung, damit die Farbe (gewaehlt/nicht gewaehlt) einzeln setzbar ist
        const sharedMap = mesh.material.uniforms && mesh.material.uniforms.map.value
        mesh.material = mesh.material.clone()
        if (sharedMap) mesh.material.uniforms.map.value = sharedMap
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
        textField.userData.text = text
        textField.geometry.update(text)
    }

    setSelected(value) {
        this.selected = !!value
        this.icon.userData.selected = this.selected
        const maps = iconMaps[this.type]
        if (maps && maps.accent) {
            // gewaehlt: Symbol in Akzentfarbe (eingefaerbte Kopie der Textur), Farbe neutral
            this.icon.material.map = this.selected ? maps.accent : maps.normal
            this.icon.material.color.set(0xffffff)
            this.icon.material.needsUpdate = true
        } else {
            this.icon.material.color.set(this.selected ? 0x7c6aef : 0xffffff)
        }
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
