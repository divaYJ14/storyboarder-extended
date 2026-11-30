import React from 'react'

// Line icons of the shot generator (fork, layout from the "kombi" draft): stroke 1.5, currentColor.
// One set for the add bar, the scene tree and the tool window, so every object type looks the same everywhere.
const PATHS = {
  camera: <><rect x="1.5" y="5" width="10" height="8" rx="1"/><path d="M11.5 8l4-2v6l-4-2"/></>,
  character: <><circle cx="9" cy="4" r="2.4"/><path d="M5 16v-5a4 4 0 0 1 8 0v5"/></>,
  object: <><path d="M9 2l6 3.4v7.2L9 16l-6-3.4V5.4z"/><path d="M3 5.4L9 9l6-3.6M9 9v7"/></>,
  light: <><circle cx="9" cy="9" r="3"/><path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.7 3.7l1.4 1.4M12.9 12.9l1.4 1.4M3.7 14.3l1.4-1.4M12.9 5.1l1.4-1.4"/></>,
  volume: <><path d="M2 6c2-2 4 2 7 0s5 2 7 0M2 10c2-2 4 2 7 0s5 2 7 0M2 14c2-2 4 2 7 0s5 2 7 0"/></>,
  image: <><rect x="2" y="3" width="14" height="12" rx="1"/><path d="M2 12l4-4 4 4 2-2 4 4"/><circle cx="12" cy="6.5" r="1.2"/></>,
  arrow: <><path d="M2 13c3-6 7-8 11-8"/><path d="M10 2.5l3.5 2.5-3 3"/></>,
  fx: <><circle cx="9" cy="9" r="2"/><path d="M9 2v3M9 13v3M2 9h3M13 9h3M4 4l2 2M12 12l2 2M4 14l2-2M12 6l2-2"/></>,
  group: <><rect x="2" y="2" width="6" height="6"/><rect x="10" y="10" width="6" height="6"/><path d="M8 5h5v5"/></>,
  // tools
  translate: <><path d="M9 1.5v15M1.5 9h15M6.5 4l2.5-2.5L11.5 4M6.5 14l2.5 2.5 2.5-2.5M4 6.5L1.5 9 4 11.5M14 6.5l2.5 2.5-2.5 2.5"/></>,
  rotate: <><path d="M15 9a6 6 0 1 1-1.9-4.4"/><path d="M13.8 1.8v3.6h-3.6"/></>,
  scale: <><rect x="2" y="8" width="8" height="8"/><path d="M9.5 8.5l6-6M11.5 2.5h4v4"/></>,
  floor: <><path d="M9 1.5v9.5M5.5 7.5L9 11l3.5-3.5M2.5 16h13"/></>,
  insert: <><rect x="2" y="3" width="10" height="12" rx="1"/><path d="M15 6v6M12 9h6"/></>,
  save: <><path d="M3 2.5h9.5l2.5 2.5v10.5H3z"/><path d="M6 2.5v4h6v-4M6 15.5v-5h6v5"/></>,
  vr: <><path d="M2 6h14v7h-4.5l-2.5-2.5L6.5 13H2z"/></>,
  explorer: <><circle cx="9" cy="9" r="6.5"/><circle cx="9" cy="9" r="2.5"/></>,
  world: <><circle cx="9" cy="9" r="7"/><path d="M2 9h14M9 2c-2.5 2-2.5 12 0 14M9 2c2.5 2 2.5 12 0 14"/></>,
  pin: <><path d="M6.5 2h5M7.5 2v5l-2.5 3h8l-2.5-3V2M9 10v6"/></>,
  shading: <><circle cx="9" cy="9" r="7"/><path d="M9 2a7 7 0 0 1 0 14z" fill="currentColor"/></>,
  layout: <><rect x="2" y="3" width="14" height="12" rx="1"/><path d="M8 3v12M8 9h8"/></>,
  monitors: <><rect x="1.5" y="3.5" width="7" height="6" rx="1"/><rect x="9.5" y="3.5" width="7" height="6" rx="1"/><path d="M5 12.5v2M13 12.5v2M3 14.5h4M11 14.5h4"/></>,
  live: <><circle cx="9" cy="9" r="3" fill="currentColor"/><circle cx="9" cy="9" r="6.5"/></>,
  // transport
  first: <><path d="M4 4v10"/><path d="M14 4L7 9l7 5z" fill="currentColor"/></>,
  prev: <><path d="M9 4L3 9l6 5zM15 4l-6 5 6 5z" fill="currentColor"/></>,
  play: <><path d="M5 3l10 6-10 6z" fill="currentColor"/></>,
  pause: <><path d="M5 3.5h2.5v11H5zM10.5 3.5H13v11h-2.5z" fill="currentColor"/></>,
  next: <><path d="M9 4l6 5-6 5zM3 4l6 5-6 5z" fill="currentColor"/></>,
  last: <><path d="M14 4v10"/><path d="M4 4l7 5-7 5z" fill="currentColor"/></>
}

const LineIcon = React.memo(({ name, className }) => (
  <svg className={'line-icon' + (className ? ' ' + className : '')} viewBox="0 0 18 18" aria-hidden="true">
    {PATHS[name] || PATHS.object}
  </svg>
))

export default LineIcon
