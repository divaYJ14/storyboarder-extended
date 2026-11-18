// via https://github.com/rehooks/component-size/blob/master/index.js
// Measures the element behind `ref` itself (previously: #main minus #aside – #aside no longer exists since the 3-column layout).
// ResizeObserver instead of window resize, so panel resizes (right panel) are detected too.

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
