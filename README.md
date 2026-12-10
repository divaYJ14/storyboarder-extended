# Storyboarder Extended

Storyboarder Extended is a free storyboard app for directors, students and anyone who plans shots. It builds on [Storyboarder](https://github.com/wonderunit/storyboarder) by Wonder Unit and adds camera moves you can play back, a timeline with transitions, a reworked Shot Generator and more ways to export.

![Main window: a board with push-in camera arrows, the script on the left, the inspector on the right and the timeline below](docs/readme/main-window.png)

> Storyboarder Extended is an independent fork. It is **not affiliated with, endorsed by or supported by Wonder Unit.** Please report problems with this fork here, not to Wonder Unit.

## Download

**[Get the latest release](https://github.com/divaYJ14/storyboarder-extended/releases)** for Windows. This is an **alpha** version.

- **Unsigned installer.** Windows SmartScreen shows a warning the first time. Click **More info**, then **Run anyway**.
- **Runs next to the original.** It has its own settings folder, so an installed Storyboarder stays untouched. On first start you can take over your settings from it.
- **Updates.** When a new version is out, the app tells you and asks before installing it.
- **macOS and Linux.** There is no ready-made version yet. You can [build from source](#build-from-source). A Mac version is planned.

Please [report](#feedback--bugs) what you run into.

## What it does

### Camera moves you can watch

![Animatic playback: a dissolve into a board with an Arc camera move, which plays as a moving image while the arrow and the caption stay on the board](docs/readme/camera-move-animatic.gif)

- **Camera arrows.** Mark Push in, Pull out, Pan, Tilt, Track, Zoom, Arc or Dolly zoom on the board, with an optional target frame.
- **Captions.** The line under the board is written for you, for example "camera circles around the subject to the right", and stays editable.
- **Moving animatic.** A camera move keyed in the Shot Generator plays as a moving image in the timeline and in the video export.
- **Character arrows.** When a character moves via keyframes, an arrow and a line like "walks left" appear by themselves.

### Shot Generator

Build the location in 3D, place characters and cameras, and keep what you made for the next scene. The whole interface was redone.

![Shot Generator in six steps: the new interface and its layouts, grouping shelves in the scene list, saving a warehouse set and loading it on another board, saving a pose, adding a painted face, and orbiting the set in the free view](docs/readme/shot-generator.gif)

- **Bigger scenes.** Group objects in the scene list, so a row of shelves moves as one.
- **Set library.** Save a room or a whole location as a set and load it on any other board, with or without characters and cameras.
- **Your own poses.** Pose a character, save the pose to the library and sort it into your own categories.
- **Your own faces.** Paint a face as a PNG over the included template and put it on a character.
- **Free view.** Walk around the set and move things while the shot camera stays where it is.
- **Layouts.** Build, Shoot, Compare and 2 monitors arrange the views for each step. The free view can go to a second screen.
- **Shot chips and keyframes.** Pick shot size, angle or over-the-shoulder with one click, and animate cameras, characters and objects.

### Timeline and transitions

![Edit layout: the Effects tab with transitions, a "DISSOLVE TO:" note under the board, and the timeline with board, camera, dialogue and audio tracks](docs/readme/timeline-transitions.png)

- **Timeline.** Tracks for boards, camera moves, dialogue and audio with waveform, which you can drag, trim and zoom.
- **Transitions.** Drag Dissolve, Fade to black, Fade to white or Wipe from the **Effects** tab onto a cut, and board lengths stay the same.
- **Audio across cuts.** A Crossfade or J-cut on a cut gives sounds their own fade handles.

### Storybits

A good shot often gets lost with a cut scene or an old script. Storybits keep such moments so you can use them again in the next project.

![A Storybit with three boards is dragged from the Storybits tab into the timeline, then the new boards are shown one by one](docs/readme/storybits.gif)

- **Save a moment.** Select a few boards and choose **Save as Storybit…**: a fight beat, a camera move, an exchange of lines.
- **Your own library.** The **Storybits** tab and the welcome window keep them across projects.
- **Drop it in.** Drag a Storybit into the timeline and its boards land there, with drawings, camera moves and sound.

### Export

![Export page: storyboard PDF preview with camera arrows and captions, templates and options on the right](docs/readme/export.png)

- **One export page.** Every format with a live preview.
- **PDF.** Storyboards with arrows, captions and start, middle and end frames of camera moves, plus shooting board and shot list.
- **Video and GIF.** Up to 4K, with camera moves and transitions.
- **Editing timelines.** XML for Premiere and Final Cut.

<details>
<summary><b>All new features</b></summary>

What Storyboarder Extended adds on top of Storyboarder.

**Main window**
- **New layout.** Script and board pool on the left, inspector on the right, timeline below. Switch between Draw, Edit and Overview.
- **Script tab.** Import a Fountain or Final Draft script with **Import Script…** and see it next to the boards.
- **Inspector.** Camera, camera move, text, timing in seconds and frames, paint layers and audio in one place.
- **Format preview.** Check the board in 2.39, 1.85, 16:9, 4:3, 1:1 or 9:16.
- **Pen dock.** Pens, eraser and colours in a dock on the board, with pen settings.
- **Undo notices.** Short messages after an action, with an Undo button.
- **Welcome window.** Recent projects and your Storybits. A new storyboard starts without asking for a name.
- **Camera arrows and captions.** Eight camera moves plus Pan into next, each with an automatic caption.
- **Camera move from keys.** A move keyed in the Shot Generator can become an arrow with one click on **Use**.
- **Timeline.** Board, camera, dialogue and audio tracks. Many tracks of one kind get their own tab.
- **Moving animatic.** Shot Generator camera moves play as moving images.
- **Paint layers with a time range.** Draw over a moving board, with start, end and fade.
- **Character arrows.** Added from keyframed movement.
- **Transitions.** Dissolve, Fade to black or white, Wipe, Fade in and Fade out. Smash cut and Match cut as notation.
- **Audio transitions.** Crossfade and J-cut on a cut, fade handles on sounds.
- **Storybits.** A library of reusable moments, sorted into Camera Moves, Action, Dialogue and Other. Each one is its own folder, so you can copy and share it.

**Shot Generator**
- **Free view.** A second view with its own camera next to the shot camera.
- **Panel layouts.** Build, Shoot, Compare and 2 monitors. The free view and the all-cameras view can move into their own window, for example on a second screen.
- **Top view.** Dark, with a grid. All cameras can be shown at once.
- **Scene list.** Merge groups and pin items.
- **Shot chips.** Size, angle, two shot, POV and over-the-shoulder.
- **Room-aware wide shots.** A shorter lens is used when a wall or object is in the way.
- **Shot Explorer.** Shot suggestions with filters (Ctrl+J).
- **Frame overlay.** Lay 2.39, 1.85, 4:3, 5:4 or your own format over the shot.
- **3D arrows.** Ribbon arrows for movement in the set.
- **Character inspector.** Pose card, pose library with categories and search, your own categories.
- **Emotions.** 17 drawn faces, with a template and a short guide for your own.
- **Keyframes.** For cameras, characters and objects. The timeline has its own tabs and track colours.
- **Camera move templates.** Push in, Pull out, Track, Pan, Tilt, Arc, Crane, Pedestal, Zoom and Dolly zoom.
- **World settings.** Room size, ground, background, shading and depth.
- **Atmosphere.** Haze indoors, mist outdoors, and rain, snow or dust with wind.
- **Follows the main window.** Switch boards and the Shot Generator switches too.
- **Precise moving.** Axis lock (X, Y, Z), arrow keys to nudge, End to drop to the floor.
- **One-step undo.** For pose and bone changes.
- **Scene recovery.** After a crash or closing without saving, the scene can be restored.
- **Set library.** Save sets and use them again.

**Export**
- **Export page.** All formats with live preview.
- **Storyboard PDF.** Templates (Review, Notes, Shooting), arrows, camera data, transitions, header and footer.
- **Camera moves on paper.** Start, middle and end frames, or the start frame only, per board.
- **Shooting board and shot list.** As PDF, the shot list also as CSV.
- **Video and GIF.** Resolution and frame rate of your choice, up to 4K.
- **XML.** For Premiere, Final Cut and Final Cut Pro X, with transitions.

**Other**
- **Tutorials.** Seven short guided tours, in the **Help** menu and the welcome window.
- **Languages.** English, Russian and Chinese.
- **Own settings folder.** Runs next to the original and can take over its settings on first start.
- **Updates on request.** The app asks before installing an update.
- **No tracking.** No analytics and no license check. The hidden pose upload and "Export to Web" are removed.
- **Help when things go wrong.** A log file (**Help › Show Log File**), error messages you can copy, and a bug form (**Help › Report a Bug**).
- **Settings.** Sorted into categories, with a switch for tooltips.

</details>

## What's the same as the original

Everything Storyboarder already did is still here: drawing with pens and a tablet, Fountain scripts, onion skin, guides, editing in Photoshop, the Shot Generator's characters, poses and objects, PNG and PSD export, and the `.storyboarder` file format. Storyboarder projects open in Storyboarder Extended.

## Known limits

- **Alpha.** Expect rough edges and please report them.
- **Windows only for now.** The installer is not signed, so SmartScreen warns on first start.
- **Languages.** Some of the newest tips are English only in Russian and Chinese. There is no German version yet.
- **Phone and VR.** The phone connection and VR mode of the original are switched off.
- **Not there yet.** L-cuts, and lights you can see and control in the Shot Generator.

## Credits & license

**Storyboarder Extended is based on [Storyboarder](https://github.com/wonderunit/storyboarder) by [Wonder Unit](https://wonderunit.com).** The drawing engine, the Shot Generator, the file format and the exporters come from Storyboarder. This fork reworks the interface and adds tools on top. Thank you to Wonder Unit for releasing Storyboarder for free and with its source.

Storyboarder Extended is an independent fork. It is not affiliated with, endorsed by or supported by Wonder Unit.

**License.** The same terms Wonder Unit gave for Storyboarder: MIT-style, with two exceptions. **It may not be sold**, and **credit to Wonder Unit with a link to <https://wonderunit.com/storyboarder> must be kept** wherever the program or its code is shared. Full text in [LICENSE](LICENSE) and [NOTICE](NOTICE). Background in [Wonder Unit's notes on the license](https://wonderunit.com/thoughts-on-free-and-open-source/). The original repository has no separate license file; these terms follow Wonder Unit's own statement. Third-party components keep their own licenses.

Wonder Unit is welcome to take any part of this fork back into Storyboarder, with credit. Commercial use of the Storyboarder Extended additions needs prior agreement with the author (see [NOTICE](NOTICE)).

Changes by [divaYJ14](https://github.com/divaYJ14), built together with an AI coding assistant (Claude Opus 5.5). Ideas, mockups and testing were done by hand. Most of the code was written and checked by the assistant.

## Feedback & bugs

Ideas and bug reports are welcome in the [issues of this repository](https://github.com/divaYJ14/storyboarder-extended/issues/new/choose). In the app: **Help › Report a Bug…**

For a bug, please attach your log file (**Help › Show Log File**). It holds the version, your operating system and error messages. Have a quick look first, since it can contain file paths from your computer.

## Roadmap

Planned next, in no particular order:

- **Lights.** Place and shape lights in the Shot Generator, with ready-made looks.
- **Effects.** Smoke trails, muzzle flashes, glowing blades and the like.
- **Props and costumes.** More objects and clothing for characters.
- **Mac version.** A ready-made build for macOS.
- **Shared library.** Share sets, poses and Storybits between projects and people.

Details in [ROADMAP.md](ROADMAP.md), changes per version in [CHANGELOG.md](CHANGELOG.md).

## Support

Storyboarder Extended is free and stays free. If you'd like to support it and its development, you can do so on Ko-fi (also the **Sponsor** button at the top of this page).

[![Support Storyboarder Extended on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/yannicjentzsch/tip)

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
