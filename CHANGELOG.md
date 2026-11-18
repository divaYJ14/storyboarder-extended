# Changelog

## 3.0.0 – Storyboarder Extended, first public release (unreleased)

First public release of the source code. No installer yet. The version number continues from Storyboarder 3.0.0, the version this fork is based on.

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
- Preferences with categories and search.
- Log file with version and system info; a crash notice points to it (Help › Show Log File).
- First start offers to import settings, presets and key map from Storyboarder.
- Issue forms for bug reports (with log file) and feedback.

### Changed
- New name and app ID with its own settings folder, so it installs next to Storyboarder.
- Welcome and About windows credit Storyboarder by Wonder Unit.
- The installer shows a notice with the license terms instead of Wonder Unit's EULA.

### Removed
- Google Analytics, license check and sign-in window, auto-updater.
- Hidden upload of saved poses and hand presets to a Wonder Unit server.
- Export to Web (uploaded to a Wonder Unit server).
