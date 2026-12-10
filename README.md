# Storyboarder Extended

Storyboarder Extended builds on the incredible [Storyboarder](https://github.com/wonderunit/storyboarder) by Wonder Unit, with an overhauled UI, a keyframe & animatic system for camera moves, movement & camera arrows, diverse exports for all your needs, expanded scene-building in the Shot Generator, automated captions and much more. Visualize a story as fast as you can draw stick figures.

![Main window: a board with push-in camera arrows, the script on the left, the inspector on the right and the timeline below](docs/readme/main-window.png)

> Storyboarder Extended is an independent fork. It is **not affiliated with, endorsed by or supported by Wonder Unit.** Please report problems with this fork here, not to Wonder Unit.

## Download

**[Get the latest release](https://github.com/divaYJ14/storyboarder-extended/releases)** – Windows, **alpha**.

- **Unsigned installer.** Windows SmartScreen shows a warning the first time. Click **More info**, then **Run anyway**.
- **Runs next to the original.** It has its own settings folder, so an installed Storyboarder stays untouched. On first start you can take over your settings from it.
- **Updates.** When a new version is out, the app tells you and asks before installing it.
- **macOS and Linux.** No ready-made version yet. You can [build from source](#build-from-source); a Mac version is planned.

This is an early version. Please [report](#feedback--bugs) what you run into.

## Highlights

### Interface & main window

Toolbar on top, scenes and script on the left, the board in the middle, inspector on the right, timeline at the bottom. Switch between the **Draw**, **Edit** and **Overview** layouts with one click. The inspector keeps everything about a board in one place: camera, camera move, the text under the board, and timing in seconds and frames.

### Camera moves & arrows

![Animatic playback: a keyframed camera move from the Shot Generator plays as a moving image, then wipes to the next shot](docs/readme/camera-move-animatic.gif)

- **Camera arrows.** Mark Push in, Pull out, Pan, Tilt, Track, Zoom, Arc or Dolly zoom at the edge of the frame, with an optional target frame.
- **Automatic captions.** The line under the board is written for you ("PUSH IN – camera dollies towards the marked area") and stays editable.
- **Pan into next.** Show a pan that runs on into the next board without a cut.
- **Moving camera in the animatic.** A camera move keyed in the Shot Generator plays as a moving image in the timeline and the video export.
- **Character arrows.** When a character moves via keyframes, an arrow and a line like "walks left" appear on their own.

### Timeline, animatic & transitions

![Edit layout: the Effects tab with transitions, a "DISSOLVE TO:" note under the board, and the timeline with board, camera, dialogue and audio tracks](docs/readme/timeline-transitions.png)

- **Timeline.** Tracks for boards, camera moves, dialogue and audio with waveform. Drag, trim and zoom.
- **Transitions between shots.** Drag Dissolve, Fade to black, Fade to white or Wipe (left, right, up, down) from the **Effects** tab onto a cut. Fade in and Fade out work at scene starts and ends. Board lengths stay the same.
- **Cut notation.** Smash cut and Match cut, written under the board in screenplay style ("DISSOLVE TO:", "SMASH CUT TO:").
- **Audio across cuts.** Drop a Crossfade or a J-cut onto a cut; sounds get fade handles.
- **Paint layers over time.** Draw on top of a moving board; the layer gets its own track with start, end and fade.

### Storybits

- **Reusable moments.** A Storybit is a short moment – a camera move, a bit of action, a line of dialogue – saved from a few boards with **Save as Storybit…**.
- **Drag into any project.** The **Storybits** tab holds your library; drag one into the timeline or use **Insert Storybit…**.
- **Sorted and shareable.** Camera Moves, Action, Dialogue, Other. Filter, reorder, rename, delete. Each Storybit is its own folder, so you can copy and share it.

### Shot Generator

![Shot Generator: free view of a warehouse set, the shot camera, top view, the camera inspector with shot chips and the keyframe timeline](docs/readme/shot-generator.png)

- **Free view.** Walk through the set and move things while the shot camera stays put.
- **Panel layouts.** Build, Shoot, Compare and 2 monitors; drag views into their own window.
- **Shot chips.** Shot size (WS to ECU), angle, single, two shot, over-the-shoulder and POV with one click.
- **Wide shots that respect the room.** If a wall or object is in the way, a shorter lens is used instead.
- **Keyframes.** Animate cameras, characters (position, rotation, pose) and objects; scrub and play.
- **Camera move templates.** Push in, Pull out, Track, Pan, Tilt, Arc, Crane, Pedestal, Zoom and Dolly zoom set the keyframes for you.
- **Emotions.** 17 drawn faces, plus a tip on how to add your own.

### Export

![Export page: storyboard PDF preview with camera arrows and captions, templates and options on the right](docs/readme/export.png)

- **One export page.** Every export with a live preview.
- **Storyboard PDF.** Templates (Review, Notes, Shooting, custom grid), arrows in or next to the image, camera data, header and footer.
- **Camera moves on paper.** Start / middle / end frames with a line like "PUSH IN · 24 mm · 4.0 s".
- **Shooting board and shot list.** As PDF or CSV.
- **Animatic video and GIF.** Up to 4K, resolution and frame rate of your choice, camera moves and transitions included.
- **Images and editing timelines.** One PNG per board, or an XML timeline for Premiere / Final Cut.

## All new features

What Storyboarder Extended adds on top of Storyboarder.

**Main window**
- **New layout.** Script and scenes left, inspector right, timeline below; Draw / Edit / Overview.
- **Script view.** Scenes with board count and a filter; click a line to jump to its board.
- **Scene list.** Merge scene groups.
- **Camera arrows and captions.** Eight camera moves plus Pan into next, with an automatic caption.
- **Inspector.** One camera block, one text block that shows where each text ends up, duration in seconds and frames.
- **Timeline.** Board, camera, dialogue and audio tracks; many tracks of one kind get their own tab.
- **Moving animatic.** Shot Generator camera moves play as moving images.
- **Paint layers with a time range.** Draw over a moving board.
- **Character arrows.** Added automatically from keyframed movement.
- **Transitions.** Dissolve, Fade to black / white, Wipe, Fade in / out; Smash cut and Match cut as notation.
- **Audio transitions.** Crossfade and J-cut on a cut, fade handles on sounds.
- **Storybits.** A library of reusable moments to drag into the timeline.

**Shot Generator**
- **Free view.** A second view next to the shot camera.
- **Panel layouts.** Build / Shoot / Compare / 2 monitors; views in their own window.
- **Top view.** Dark, with a grid; all cameras live at once.
- **Shot chips.** Size, angle, two shot, POV, over-the-shoulder.
- **Room-aware wide shots.** A shorter lens before walls and objects.
- **Shot Explorer panel.** Shot suggestions with filters (Ctrl+J).
- **3D arrows.** Ribbon arrows for movement in the set.
- **Character inspector.** Pose map, pose library with categories and search, your own categories, face grid.
- **Emotions.** 17 drawn faces, a face template and a tip for your own.
- **Keyframes.** For cameras, characters and objects; timeline with its own tabs and track colours.
- **Camera move templates.** Keyframes created for you.
- **Follows the main window.** Switch boards and the Shot Generator switches too.
- **Precise moving.** Axis lock (X / Y / Z), arrow keys to nudge, End to drop to the floor.
- **One-step undo.** For pose and bone changes.
- **Scene recovery.** The scene comes back after closing or a crash; set library.

**Export**
- **Export page.** All formats with live preview.
- **Storyboard PDF.** Templates, arrows, camera data, header and footer; camera moves in four layouts.
- **Shooting board, shot list.** PDF and CSV.
- **Video and GIF.** Resolution and frame rate of your choice, up to 4K.

**Other**
- **Tutorials.** Short guided tours, in the **Help** menu and the welcome window.
- **Languages.** English, Russian and Chinese (a few of the newest tips are still English only).
- **Own settings folder.** Runs next to the original; take over settings on first start.
- **Updates on request.** The app asks before installing an update.
- **No tracking.** No analytics, no license check; hidden pose upload and "Export to Web" removed.
- **Help when things go wrong.** Log file (**Help › Show Log File**), a notice after a crash, bug forms (**Help › Report a Bug**).
- **Settings.** With categories and search.

## What's the same as the original

Everything Storyboarder already did is still here: drawing with pens and a tablet, Fountain scripts, onion skin, guides, editing in Photoshop, the Shot Generator's characters, poses and objects, and the `.storyboarder` file format. Storyboarder projects open in Storyboarder Extended.

## Credits & license

**Storyboarder Extended is based on [Storyboarder](https://github.com/wonderunit/storyboarder) by [Wonder Unit](https://wonderunit.com).** The drawing engine, the Shot Generator, the file format and the exporters come from Storyboarder. This fork reworks the interface and adds tools on top. Thank you to Wonder Unit for releasing Storyboarder for free and with its source.

Storyboarder Extended is an independent fork. It is not affiliated with, endorsed by or supported by Wonder Unit.

**License.** The same terms Wonder Unit gave for Storyboarder: MIT-style, with two exceptions – **it may not be sold**, and **credit to Wonder Unit with a link to <https://wonderunit.com/storyboarder> must be kept** wherever the program or its code is shared. Full text in [LICENSE](LICENSE) and [NOTICE](NOTICE); background in [Wonder Unit's notes on the license](https://wonderunit.com/thoughts-on-free-and-open-source/). The original repository has no separate license file; these terms follow Wonder Unit's own statement. Third-party components keep their own licenses.

Wonder Unit is welcome to take any part of this fork back into Storyboarder, with credit. Commercial use of the Storyboarder Extended additions needs prior agreement with the author (see [NOTICE](NOTICE)).

Changes by [divaYJ14](https://github.com/divaYJ14), built together with an AI coding assistant (Claude Opus 5.5): ideas, mockups and testing by hand, most of the code written and checked by the assistant.

## Feedback & bugs

Ideas and bug reports are welcome in the [issues of this repository](https://github.com/divaYJ14/storyboarder-extended/issues/new/choose). In the app: **Help › Report a Bug…**

For a bug, please attach your log file (**Help › Show Log File**). It holds the version, your operating system and error messages. Have a quick look first: it can contain file paths from your computer.

## Roadmap

Planned next, in no particular order:

- **Lights.** Place and shape lights in the Shot Generator, with ready-made looks.
- **Effects.** Smoke trails, muzzle flashes, glowing blades and the like.
- **Props and costumes.** More objects and clothing for characters.
- **Mac version.** A ready-made build for macOS.
- **Second monitor.** Spread the work across two screens.
- **Shared library.** Share sets, poses and Storybits between projects and people.

Details in [ROADMAP.md](ROADMAP.md), changes per version in [CHANGELOG.md](CHANGELOG.md).

## Support

Storyboarder Extended is free and stays free. If you'd like to support it, there's a voluntary tip jar on [Ko-fi](https://ko-fi.com/yannicjentzsch/tip) (also the **Sponsor** button at the top of this page).

## Build from source

You need **Node.js 18** (tested with 18.20.4) and npm.

```sh
cd server && npm install && cd ..
npm install
# webpack 4 needs the legacy OpenSSL provider:
# Windows (PowerShell): $env:NODE_OPTIONS="--openssl-legacy-provider"
# macOS / Linux:        export NODE_OPTIONS=--openssl-legacy-provider
npm start
```

More in [DEVELOPERS.md](DEVELOPERS.md).
