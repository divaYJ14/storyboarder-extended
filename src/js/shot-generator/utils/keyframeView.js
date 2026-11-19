// View options of the keyframe timeline that other views need too (free view: camera path on/off).
// Small module with listeners instead of Redux: pure display setting, no undo step, no dirty scene.
import { useEffect, useState } from 'react'

const STORAGE_KEY = 'sg-keyframes-show-path'
const listeners = new Set()

let showPath = true
try { showPath = window.localStorage.getItem(STORAGE_KEY) !== '0' } catch (e) {}

export const getShowPath = () => showPath

export const setShowPath = value => {
  showPath = !!value
  try { window.localStorage.setItem(STORAGE_KEY, showPath ? '1' : '0') } catch (e) {}
  listeners.forEach(fn => fn(showPath))
}

export const useShowPath = () => {
  const [value, setValue] = useState(showPath)
  useEffect(() => {
    listeners.add(setValue)
    return () => listeners.delete(setValue)
  }, [])
  return value
}
