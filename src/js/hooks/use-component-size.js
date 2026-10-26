// via https://github.com/rehooks/component-size/blob/master/index.js
// Misst das Element hinter `ref` selbst (frueher: #main minus #aside – #aside gibt es seit dem 3-Spalten-Layout nicht mehr).
// ResizeObserver statt window-resize, damit auch Panel-Resizes (rechtes Panel) erkannt werden.

let { useState, useLayoutEffect } = require('react')

function getSize(element) {
  if (!element) {
    return {}
  }

  return {
    width: element.offsetWidth,
    height: element.offsetHeight
  }
}

function useComponentSize(ref) {
  let [ComponentSize, setComponentSize] = useState(getSize(ref.current))

  useLayoutEffect(() => {
    if (!ref || !ref.current) return
    const handleResize = () => setComponentSize(getSize(ref.current))
    handleResize()
    const observer = new ResizeObserver(handleResize)
    observer.observe(ref.current)

    return () => {
      observer.disconnect()
    }
  }, [ref.current])

  return ComponentSize
}

module.exports = useComponentSize
