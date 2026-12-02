# Changelog

## 3.0.0 – Storyboarder Extended, first alpha (release date not set yet)

First public release, as an alpha: source code plus a Windows installer. Expect rough edges; please report bugs via Help › Report a Bug. The version number continues from Storyboarder 3.0.0, the version this fork is based on.

### Added
- New main window layout (toolbar, scenes and script, board with docked pens, inspector, timeline) with layout presets Draw / Edit / Grid.
- Camera move arrows on the board edge with editable caption, own layer and PDF export.
- Timeline with tracks for boards, camera moves, dialogue and audio (waveform, scrubbing, drag to reorder, duration by dragging, zoom).
- Shot Generator: free view as a second viewport, panel layouts (Build, Shoot, Compare, 2 monitors), views in their own window, dark top view, all cameras live.
- Shot chips for size, angle and framing (two shot, POV, over-the-shoulder) with hint images; Shot Explorer as a panel; camera keyframes.
- 3D band arrows in the set.
- Character inspector with pose card and pose library (categories, search), emotions as a face grid.
- 11 new drawn emotions (17 in total) and a face template for your own emotions.
- Scene recovery after closing or a crash; set library.
- Export page with live preview: storyboard PDF templates, shooting board, shot list (PDF/CSV), animatic, images, Premiere / Final Cut XML, GIF.
- Transitions between shots: dissolve, fade to black / white, wipe, smash cut and match cut (notation only), fade in / out. Set with the diamond on a cut in the timeline or in the inspector; shown under the board, in the PDF (notation), shooting board (with duration), shot list CSV, animatic, video, GIF and the Premiere / Resolve and Final Cut Pro X XML.
- Keyframes for characters (position, rotation, pose) and objects, not only the camera; camera move presets (push in, pull out, track, pan, tilt, arc, crane, pedestal, zoom, dolly zoom) create them.
- Camera moves from the Shot Generator play as moving pictures in the animatic, video and GIF, and appear in the PDF as start / middle / end frames with a line of text.
- Automatic character arrows and text from character keyframes.
- Arc and dolly zoom camera arrows.
- Paint layers with a time range on moving boards, shown as timeline tracks; timeline tabs for many tracks of one kind.
- Export settings for video and GIF (resolution and frame rate, video up to 4K).
- Axis lock, nudging with the arrow keys and drop to floor in the Shot Generator.
- Bullet hits with smoke (presets Puff / Debris / Spray), early / experimental.
- Preferences with categories and search.
- Log file with version and system info; a crash notice points to it (Help › Show Log File).
- First start offers to import settings, presets and key map from Storyboarder.
- Issue forms for bug reports (with log file) and feedback.
- Help › Support Storyboarder Extended (Ko-fi) and a small Ko-fi link in the About window (optional, no prompts).

### Changed
- New name and app ID with its own settings folder, so it installs next to Storyboarder.
- Welcome and About windows credit Storyboarder by Wonder Unit.
- The installer shows a notice with the license terms instead of Wonder Unit's EULA.

### Removed
- Google Analytics, license check and sign-in window, auto-updater.
- Hidden upload of saved poses and hand presets to a Wonder Unit server.
- Export to Web (uploaded to a Wonder Unit server).
