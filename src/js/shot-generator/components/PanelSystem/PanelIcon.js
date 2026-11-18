// Drawn icons for panel headers and panel actions, in the style of the original set (src/img/symbol-defs.svg):
// viewBox 32, two-tone via --color1 (lines) / --color2 (fill). Colors are set by the CSS (.panel-icon).
import React from 'react'

const c1 = { fill: 'var(--color1, #999)' }
const c2 = { fill: 'var(--color2, #444)' }

const ICONS = {
  // panel fills the area: corner brackets pointing outward
  maximize: <React.Fragment>
    <path style={ c2 } d="M7 7h18v18H7z"/>
    <path style={ c1 } d="M5 5h8v2.5H7.5V13H5zM27 5h-8v2.5h5.5V13H27zM5 27h8v-2.5H7.5V19H5zM27 27h-8v-2.5h5.5V19H27z"/>
  </React.Fragment>,
  // back: corner brackets pointing inward
  restore: <React.Fragment>
    <path style={ c2 } d="M10 10h12v12H10z"/>
    <path style={ c1 } d="M12.5 5H15v10H5v-2.5h7.5zM19.5 5H17v10h10v-2.5h-7.5zM12.5 27H15V17H5v2.5h7.5zM19.5 27H17V17h10v2.5h-7.5z"/>
  </React.Fragment>,
  // separate window: second window over the first
  window: <React.Fragment>
    <path style={ c2 } d="M4 5h17v13H4z"/>
    <path style={ c1 } fillRule="evenodd" d="M4 5h17v5.5H4zM6.5 7.5h12v0.1z"/>
    <path style={ c2 } d="M11 14h17v13H11z"/>
    <path style={ c1 } fillRule="evenodd" d="M11 14h17v13H11zM13.5 19h12v5.5h-12z"/>
  </React.Fragment>,
  // image frame: image with an inset frame (aspect ratio overlay)
  frame: <React.Fragment>
    <path style={ c2 } d="M3 7h26v18H3z"/>
    <path style={ c1 } fillRule="evenodd" d="M3 7h26v18H3zM6 12h20v8H6z"/>
  </React.Fragment>,
  // selection arrow
  caret: <path style={ c1 } d="M9 13h14l-7 8z"/>
}

const PanelIcon = ({ name }) => (
  <svg className={ 'panel-icon panel-icon--' + name } viewBox="0 0 32 32" width="16" height="16" aria-hidden="true">
    { ICONS[name] }
  </svg>
)

export default PanelIcon
