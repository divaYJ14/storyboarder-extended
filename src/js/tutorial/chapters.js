// ============================================================================
//  TUTORIAL CONTENT – this is the only file you need to change the tutorial.
// ============================================================================
//
//  How it works, in plain words:
//  - The tutorial is a list of CHAPTERS. Each chapter is a short tour.
//  - Each chapter has a list of STEPS. A step points at ONE area of the window
//    and shows a small speech bubble next to it (title + text).
//
//  There are two kinds of chapters (field "stage"):
//    'overview' = the window gets darker, only the area of the current step
//                 stays bright. Short "what is where" tour. Starts by itself
//                 the first time its window opens (if switched on).
//    'detail'   = nothing gets darker. The area gets a purple frame and the
//                 app stays usable. Explains how one system works. Starts only
//                 from Help › Tutorials… or Preferences › Tutorials.
//
//  Fields of a CHAPTER:
//    id          short name without spaces. Do not change it later, it is used
//                to remember "done" / "switched off" in the preferences.
//    name        name shown in the bubble and in the chapter list.
//    window      'main' (main window) or 'shot-generator'.
//    stage       'overview' or 'detail' (see above).
//    description one sentence for the chapter list.
//    steps       the list of steps (see below).
//
//  Fields of a STEP:
//    target      which area to show. A CSS selector, e.g. '#board-metadata'.
//                Several areas at once: a list, e.g. ['#a', '#b'].
//                Tip: in the app press Ctrl+Shift+I, click the arrow icon and
//                click the area – its id (#…) or class (.…) is the selector.
//    title       short heading of the bubble.
//    text        one to three short sentences.
//    place       optional: where the bubble sits – 'right', 'left', 'top',
//                'bottom'. Without it the tutorial picks the side with room.
//
//  To add a step: copy one { … } block inside "steps", paste it where the step
//  should come, change target/title/text. Keep the comma between blocks.
//  To add a chapter: copy a whole chapter block, give it a new id.
//  After a change: restart the app (or Ctrl+R in the window).
// ============================================================================

module.exports = [

  // --------------------------------------------------------------------------
  //  BASICS – overview of the main window (starts by itself on first launch)
  // --------------------------------------------------------------------------
  {
    id: 'basics',
    name: 'Basics',
    window: 'main',
    stage: 'overview',
    description: 'What is where in the main window.',
    steps: [
      {
        target: '#storyboarder-main',
        title: 'Board and timeline',
        text: 'The current board sits in the middle. Below it: playback and the timeline with all boards of the scene.'
      },
      {
        target: '#tool-dock',
        title: 'Pens and tools',
        text: 'Pencil, pen, brush, eraser, lasso and more. Colors and sizes are at the bottom of the strip.'
      },
      {
        target: '#board-metadata',
        title: 'Inspector',
        text: 'Everything about the current board: duration, shot, camera move, dialogue, action and notes.'
      },
      {
        target: '#lp-tabs',
        title: 'Left tabs',
        text: 'Board pool, Script, Storybits and Effects. Each tab fills the column on the left.'
      },
      {
        target: '.nav-bar__stations',
        place: 'top',
        title: 'Board › Shot › Export',
        text: 'The three stations of the work: draw boards, build shots in 3D, export the result.'
      }
    ]
  },

  // --------------------------------------------------------------------------
  //  SHOT GENERATOR – overview (starts by itself the first time the
  //  Shot Generator opens)
  // --------------------------------------------------------------------------
  {
    id: 'shot-generator',
    name: 'Shot Generator',
    window: 'shot-generator',
    stage: 'overview',
    description: 'What is where in the Shot Generator.',
    steps: [
      {
        target: '#panel-left',
        title: 'Scene list',
        text: 'Every object of the 3D scene: cameras, characters, objects, lights, groups.'
      },
      {
        target: '#viewport-area',
        title: 'Views',
        text: 'Free view, shot camera and top view. Each view has its own menu at its top edge.'
      },
      {
        target: '.toolbar__addition',
        title: 'Add',
        text: 'Adds cameras, objects, characters, lights, images and arrows to the scene.'
      },
      {
        target: '#panel-right',
        title: 'Inspector',
        text: 'Settings of the selected object, or of the camera when nothing is selected.'
      },
      {
        target: '.toolbar__save',
        title: 'Save to Board',
        text: 'Saves the shot back into the board in the main window.'
      }
    ]
  },

  // --------------------------------------------------------------------------
  //  DETAIL CHAPTERS – start only from Help › Tutorials…
  // --------------------------------------------------------------------------
  {
    id: 'camera-move',
    name: 'Camera move',
    window: 'main',
    stage: 'detail',
    description: 'How the camera move of a board is set.',
    steps: [
      {
        target: '#bm-move',
        title: 'Camera move',
        text: 'Each board can have one camera move: static, push in, pull out, pan, tilt, track, zoom, arc or dolly zoom.'
      },
      {
        target: '#bm-move',
        title: 'Direction, arrow, target frame',
        text: 'Depending on the move, Direction and Target frame appear below it. Arrow picks the color of the arrow drawn on the board. The move also shows in the camera track of the timeline.'
      }
    ]
  },
  {
    id: 'timeline-tracks',
    name: 'Timeline tracks',
    window: 'main',
    stage: 'detail',
    description: 'What the rows of the timeline show.',
    steps: [
      {
        target: ['.tt__head[data-row="v1"]', '.tt__row.tt__v1'],
        title: 'Board track',
        text: 'One clip per board. Its length is the board duration. Drag an edge to change it.'
      },
      {
        target: ['.tt__head[data-row="draw-sum"]', '.tt__row.tt__dsum'],
        title: 'Drawing track',
        text: 'The drawing layers of the boards. The small arrow at DRW opens one row per layer (D1, D2 …), the eye there turns a layer on or off.'
      },
      {
        target: ['.tt__head[data-row="cam"]', '.tt__row.tt__cam'],
        title: 'Camera track',
        text: 'The camera move of each board, as set in the inspector.'
      },
      {
        target: ['.tt__head[data-row="dia"]', '.tt__row.tt__dia'],
        title: 'Dialogue track',
        text: 'The dialogue of each board, so you can see where lines fall.'
      },
      {
        target: ['.tt__head[data-row="a1"]', '.tt__row.tt__a1'],
        title: 'Audio track',
        text: 'Sound files placed on the boards.'
      }
    ]
  },

  // --------------------------------------------------------------------------
  //  PLACEHOLDERS – to be filled later (one or two steps each)
  // --------------------------------------------------------------------------
  {
    id: 'board',
    name: 'Board',
    window: 'main',
    stage: 'detail',
    description: 'Drawing on the board (placeholder).',
    steps: [
      {
        target: '#storyboarder-main',
        title: 'The board',
        text: 'Draw here with the pens on the left. More about layers and tools will follow.'
      }
    ]
  },
  {
    id: 'timeline',
    name: 'Timeline',
    window: 'main',
    stage: 'detail',
    description: 'Working with the timeline (placeholder).',
    steps: [
      {
        target: '#track-timeline',
        title: 'The timeline',
        text: 'All boards of the scene in order. More about trimming and moving boards will follow.'
      }
    ]
  },
  {
    id: 'export',
    name: 'Export',
    window: 'main',
    stage: 'detail',
    description: 'Exporting the storyboard (placeholder).',
    steps: [
      {
        target: '.nav-bar__stations',
        place: 'top',
        title: 'Export',
        text: 'Click Export to open the export page: PDF, video, images and more. Details will follow.'
      }
    ]
  }
]
