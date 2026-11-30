const R = require('ramda')

// Original pen values from upstream Storyboarder, i.e. before the 28.11. changes (pencil was
// size 4 / node opacity 0.45 there). The "Default" / "Reset all pens" buttons in the pen settings
// panel return to these (size, opacity, flow; NOT the color). Fresh profiles start with the same
// values (initialState below).
const ORIGINAL_TOOL_VALUES = {
  'light-pencil': { color: 0x90CBF9, size: 20, nodeOpacity: 0.25, strokeOpacity: 1.0 },
  'brush': { color: 0x90CBF9, size: 26, nodeOpacity: 0.7, strokeOpacity: 1.0 },
  'tone': { color: 0x162A3F, size: 50, nodeOpacity: 0.15, strokeOpacity: 1.0 },
  'pencil': { color: 0x121212, size: 4, nodeOpacity: 0.45, strokeOpacity: 1.0 },
  'pen': { color: 0x000000, size: 2, nodeOpacity: 0.9, strokeOpacity: 1.0 },
  'note-pen': { color: 0xF44336, size: 8, nodeOpacity: 0.9, strokeOpacity: 1.0 },
  'eraser': { color: 0xffffff, size: 26, nodeOpacity: 1.0, strokeOpacity: 1.0 }
}

const initialState = {
  tools: {
    'light-pencil': {
      name: 'light-pencil',
      color: 0x90CBF9,
      size: 20,
      nodeOpacity: 0.25,
      strokeOpacity: 1.0,
      palette: [0xCFCFCF, 0x9FA8DA, 0x90CBF9],

      defaultLayerName: 'reference'
    },
    'brush': {
      name: 'brush',
      color: 0x90CBF9,
      size: 26,
      nodeOpacity: 0.7,
      strokeOpacity: 1.0,
      palette: [0x4DABF5, 0x607D8B, 0x9E9E9E],

      defaultLayerName: 'fill'
    },
    'tone': {
      name: 'tone',
      color: 0x162A3F,
      size: 50,
      nodeOpacity: 0.15,
      strokeOpacity: 1.0,
      palette: [0x162A3F, 0x162A3F, 0x162A3F],

      defaultLayerName: 'tone'
    },
    'pencil': {
      name: 'pencil',
      color: 0x121212,
      // start values as in upstream Storyboarder (Yannic 28.11.: back to the originals);
      // saved sizes in the preferences still win
      size: 4,
      nodeOpacity: 0.45,
      strokeOpacity: 1.0,
      palette: [0x373737, 0x223131, 0x121212],

      defaultLayerName: 'pencil'
    },
    'pen': {
      name: 'pen',
      color: 0x000000,
      size: 2,
      nodeOpacity: 0.9,
      strokeOpacity: 1.0,
      palette: [0x373737, 0x223131, 0x000000],

      defaultLayerName: 'ink'
    },
    'note-pen': {
      name: 'note-pen',
      color: 0xF44336,
      size: 8,
      nodeOpacity: 0.9,
      strokeOpacity: 1.0,
      palette: [0x4CAF50, 0xFF9800, 0xF44336],

      defaultLayerName: 'notes'
    },
    'eraser': {
      name: 'eraser',
      color: 0xffffff,
      size: 26,
      nodeOpacity: 1.0,
      strokeOpacity: 1.0,
      palette: [0xffffff, 0xffffff, 0xffffff],

      defaultLayerName: undefined
    }
  },

  captions: false,

  grid: false,
  center: false,
  thirds: false,
  perspective: false,

  onion: false,

  prevTool: undefined,
  activeTool: undefined,

  // drawing, moving, scaling, locked, panning, lineDrawing, marquee
  mode: undefined,

  // busy, idle
  modeStatus: 'idle',

  // Neutral tool on the stage (Yannic 30.11.): 'pointer' (V) = normal mouse pointer, draws nothing;
  // 'hand' (H) = drag to pan; null = the active pen draws. Choosing a pen (TOOLBAR_TOOL_CHANGE) clears it.
  neutral: 'pointer'
}

const updateBrushSize = (size, direction) => {
  let min = 1
  let max = 256

  if (
    (size >= 1 && size < 2) ||
    (size === 2 && direction === -1)
  ) {
    return size + (direction * 0.25)
  }

  if (size < 5) {
    size = Math.floor(size + direction)
  } else {
    size *= direction > 0 ? 1.2 : 0.8
  }
  
  return Math.min(Math.max(size, min), max)
}
const setBrushSize = size => {
  let min = 1
  let max = 256
  return Math.min(Math.max(size, min), max)
}

const toolbar = (state = initialState, action) => {
  switch (action.type) {
    // TODO prevent update if getIsDrawingOrStabilizing ?
    case 'TOOLBAR_TOOL_CHANGE':
      return {
        ...state,
        activeTool: action.payload,
        neutral: null
      }
    case 'TOOLBAR_NEUTRAL_SET':
      return {
        ...state,
        neutral: action.payload || null
      }
    case 'TOOLBAR_TOOL_QUICK_PUSH': {
      return {
        ...state,
        // remember the current tool if it's not an eraser
        prevTool: state.activeTool !== 'eraser' ? state.activeTool : state.prevTool,
        activeTool: action.payload
      }
    }
    case 'TOOLBAR_TOOL_QUICK_POP': {
      return {
        ...state,
        prevTool: undefined,
        // switch to last remembered tool (unless it's empty)
        activeTool: state.prevTool || state.activeTool
      }
    }
    case 'TOOLBAR_TOOL_SET':
      return state.activeTool == null
        ? state
        : {
          ...state,
          tools: {
            ...state.tools,
            [state.activeTool]: {
              ...state.tools[state.activeTool],
              size: action.payload.size != null ? action.payload.size : state.tools[state.activeTool].size,
              color: action.payload.color != null ? action.payload.color : state.tools[state.activeTool].color,
              nodeOpacity: action.payload.nodeOpacity != null ? action.payload.nodeOpacity : state.tools[state.activeTool].nodeOpacity,
              strokeOpacity: action.payload.strokeOpacity != null ? action.payload.strokeOpacity : state.tools[state.activeTool].strokeOpacity
            }
          }
        }

    // TODO setting, saving to prefs
    case 'TOOLBAR_TOOL_PALETTE_SET':
      return {
        ...state,
        tools: {
          ...state.tools,
          [state.activeTool]: {
            ...state.tools[state.activeTool],
            palette: R.update(
              action.payload.index,
              action.payload.color,
              state.tools[state.activeTool].palette
            )
          }
        }
      }

    case 'TOOLBAR_MERGE_FROM_PREFERENCES':
      return {
        ...state,
        tools: R.mergeDeepRight(state.tools, action.payload.toolbar.tools),
        captions: action.payload.toolbar.captions != null ? action.payload.toolbar.captions : state.captions
      }

    case 'TOOLBAR_BRUSH_SIZE_INC':
      return {
        ...state,
        tools: {
          ...state.tools,
          [state.activeTool]: {
            ...state.tools[state.activeTool],
            size: updateBrushSize(state.tools[state.activeTool].size, +1)
          }
        }
      }

    case 'TOOLBAR_BRUSH_SIZE_DEC':
      return {
        ...state,
        tools: {
          ...state.tools,
          [state.activeTool]: {
            ...state.tools[state.activeTool],
            size: updateBrushSize(state.tools[state.activeTool].size, -1)
          }
        }
      }

    case 'TOOLBAR_BRUSH_SIZE_SET':
      return {
        ...state,
        tools: {
          ...state.tools,
          [state.activeTool]: {
            ...state.tools[state.activeTool],
            size: setBrushSize(action.payload)
          }
        }
      }

    case 'TOOLBAR_BRUSH_STROKE_OPACITY_SET':
      return {
        ...state,
        tools: {
          ...state.tools,
          [state.activeTool]: {
            ...state.tools[state.activeTool],
            strokeOpacity: Math.min(Math.max(action.payload, 0.05), 1)
          }
        }
      }

    // pen settings panel: per-dab opacity ("Flow"), 5–100 %
    case 'TOOLBAR_BRUSH_NODE_OPACITY_SET':
      return state.activeTool == null
        ? state
        : {
          ...state,
          tools: {
            ...state.tools,
            [state.activeTool]: {
              ...state.tools[state.activeTool],
              nodeOpacity: Math.min(Math.max(action.payload, 0.05), 1)
            }
          }
        }

    // pen settings panel "Default" / "Reset all pens": back to the original upstream values
    // payload: { names: ['pencil', ...] }  (color and palette stay as they are, Yannic 28.11.)
    case 'TOOLBAR_TOOL_RESET_ORIGINAL': {
      let tools = { ...state.tools }
      for (let name of action.payload.names) {
        if (tools[name] && ORIGINAL_TOOL_VALUES[name]) {
          let { size, nodeOpacity, strokeOpacity } = ORIGINAL_TOOL_VALUES[name]
          tools[name] = { ...tools[name], size, nodeOpacity, strokeOpacity }
        }
      }
      return { ...state, tools }
    }

    case 'TOOLBAR_GUIDE_TOGGLE':
      return {
        ...state,
        [action.payload]: !state[action.payload]
      }

    case 'TOOLBAR_CAPTIONS_TOGGLE':
      return {
        ...state,
        captions: !state.captions
      }

    case 'TOOLBAR_ONION_TOGGLE':
      return {
        ...state,
        onion: !state.onion
      }

    case 'TOOLBAR_MODE_SET':
      return {
        ...state,
        // only allow change if currently idle
        mode: state.modeStatus === 'idle' ? action.payload : state.mode
      }

    case 'TOOLBAR_MODE_STATUS_SET':
      return {
        ...state,
        modeStatus: action.payload
      }

    default:
      return state
  }
}

module.exports = toolbar
module.exports.ORIGINAL_TOOL_VALUES = ORIGINAL_TOOL_VALUES
module.exports.initialTools = initialState.tools
