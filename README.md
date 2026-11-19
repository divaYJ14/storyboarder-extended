# Storyboarder Extended

Storyboarder Extended is a free storyboard and previs tool for people who want to get from a script to a planned film on their own or in a small team: draw boards, block shots in 3D, mark camera moves, cut an animatic in a timeline and export boards and shot lists.

**It is based on [Storyboarder](https://wonderunit.com/storyboarder) by [Wonder Unit](https://wonderunit.com).** Almost everything that makes it work â€” the drawing engine, the Shot Generator, the file format, the exporters â€” comes from Storyboarder. This fork reworks the interface and adds tools on top. Thank you to Wonder Unit for releasing Storyboarder for free and making its source available.

> Storyboarder Extended is an independent fork. It is **not affiliated with, endorsed by or supported by Wonder Unit.** Please don't report problems with this fork to Wonder Unit.

**Status: early release.** This is the first public version of the source code. There is **no installer yet** â€” for now you run it from source (see below). Expect rough edges.

![Main window: board with camera move arrows, inspector and timeline](docs/screenshots/main-window.png)

## What's new compared to Storyboarder

### Main window
- **New layout:** toolbar on top, scenes and script on the left, the board in the middle with the pens docked to it, an inspector on the right and the timeline at the bottom. Layout presets *Draw*, *Edit* and *Grid*; the choice is remembered.
- **Camera move arrows on the board:** mark a push in, pull out, pan, tilt, track or zoom with arrows drawn on the edge of the frame, in their own layer, with an editable caption under the board. Panning across several boards without a cut is shown as one move in the timeline.
- **Inspector:** one camera block (Shot Generator preview, camera move, target frame), one text block for caption, dialogue, action and notes (each shows where the text ends up), timing in seconds and frames.
- **Timeline with tracks:** boards, camera moves, dialogue and audio as separate tracks with an audio waveform; scrub the playhead, drag boards to reorder (with undo), drag clip edges to change duration, zoom, scene markers.
- **Script view:** scenes with board counts, a filter field, and clicking a line of the script jumps to its board.

### Shot Generator
- **Free view:** a second viewport where you can walk around the set freely and move objects, characters (with IK), joints and 3D arrows, while the shot camera stays where it is. Dark or light ground; move / rotate / scale with W / E / R.
- **Panel layouts:** *Build*, *Shoot*, *Compare* and *2 monitors*; each panel can show the free view, the shot camera, the top view or all cameras live. Views can be popped out into their own window, for example on a second monitor.
- **Dark top view** with grid, zoom and pan, and labels that avoid overlapping.
- **Shot chips:** set shot size, angle and framing (including two shot, POV and over-the-shoulder) with one click, with hint images.
- **Shot Explorer** as a panel with filters (Ctrl+J).
- **3D band arrows** to show movement inside the set.
- **Character inspector:** pose card with a pose library (categories and search), emotions as a grid of faces, position and body build at a glance.
- **More emotions:** 17 drawn facial expressions, plus a face template to draw your own (*Create own emotion â€“ open template*).
- **Camera keyframes:** mark start and end of a camera move.
- **Recovery** of the scene after closing or a crash; a set library.

![Shot Generator: free view, shot camera, top view and character inspector](docs/screenshots/shot-generator.png)

### Export
- **One export page** with a live preview: storyboard PDF (templates Review, Notes, Shooting and a custom grid, arrows inside or outside the image, camera data, header and footer), shooting board, shot list (PDF and CSV), animatic video, images, Premiere / Final Cut XML and animated GIF.

![Export page with live PDF preview](docs/screenshots/export-page.png)

### Privacy and housekeeping
- **No analytics, no license check, no auto-updater.** The program does not send anything over the internet on its own; it only opens web pages when you click a link.
- The hidden upload of saved poses to a Wonder Unit server is removed, and so is *Export to Web*.
- **Own settings folder** (`Storyboarder Extended`), so it can be installed next to the original. On first start it offers to import your settings, presets and key map from Storyboarder; the original stays untouched.
- **Log file** for bug reports (*Help â€º Show Log File*), including errors from crashes. After an unexpected error a small dialog offers to open the log folder or to report the bug.
- Preferences reorganised into categories with search, changes apply immediately.

![Welcome window](docs/screenshots/welcome.png)

Everything Storyboarder already did â€” drawing with pens and a tablet, Fountain scripts, onion skin, guides, editing in Photoshop, the Shot Generator's characters, poses and objects â€” is still there.

## Run from source

You need **Node.js 18** (tested with 18.20.4) and npm. Newer Node versions don't work with the bundled webpack 4. Windows is what this fork has been tested on; macOS and Linux should work like the original but are untested (see *macOS* below).

```sh
# 1. install dependencies (takes a few minutes)
cd server
npm install
cd ..
npm install

# 2. start (webpack watchers + Electron in one go)
#    webpack 4 on Node 18 needs the legacy OpenSSL provider:
#    Windows (cmd):        set NODE_OPTIONS=--openssl-legacy-provider
#    Windows (PowerShell): $env:NODE_OPTIONS="--openssl-legacy-provider"
#    macOS / Linux:        export NODE_OPTIONS=--openssl-legacy-provider
npm start
```

`npm start` runs all webpack watchers (Shot Generator, export page and others) and Electron in parallel. The first start takes a moment until the bundles are built; after a code change, reload the window with Ctrl+R.

On Windows, `SETUP.bat` (install) and `START.bat` (start) in this folder do the same steps.

Building an installer (`npm run dist:win`, `dist:mac`, `dist:linux`) uses electron-builder as in the original. It has not been tested for this fork yet; a Windows installer will follow.

## macOS

There is **no ready-made Mac version yet** â€” for now, Mac users can run Storyboarder Extended from source as described above.

A Mac version is planned. It will be built automatically on GitHub (on a macOS build machine), but only signed "ad hoc", not by Apple. Because of that, macOS will warn you the first time you open it. To open it anyway: try to open the app once, then go to **System Settings â€º Privacy & Security**, scroll down to the message about Storyboarder Extended and click **Open Anyway**.

Opening without any warning needs an Apple Developer account (about $99 per year) so the app can be notarized by Apple. If enough support comes together (see *Support* below), that's what it will be used for. Help from Mac users with testing is very welcome.

## Feedback & bug reports

Feedback, ideas and bug reports are very welcome â€” please use the issue forms of this repository (in the program: *Help â€º Report a Bugâ€¦*): <https://github.com/divaYJ14/storyboarder-extended/issues/new/choose>

For a bug, please attach your log file: in the program, open **Help â€º Show Log File** and drag the file into the issue (or paste its contents). It contains the program version, your operating system and error messages. Have a quick look before posting: it can contain file paths from your computer.

## Support

Storyboarder Extended is and stays free. If you'd like to support the work, you can make a voluntary donation via Ko-fi â€” use the **Sponsor** button at the top of this repository or go to [ko-fi.com/yannicjentzsch](https://ko-fi.com/yannicjentzsch). Donations go for example towards the Apple Developer account needed for a Mac version without warnings.

## Roadmap

What's planned next (a lighting system first) is in [ROADMAP.md](ROADMAP.md). Changes per version are in [CHANGELOG.md](CHANGELOG.md).

## How this was made

Storyboarder Extended was built by one person together with an AI coding assistant (Claude Opus 5.5, "vibe coding"): ideas, mockups and testing by hand, most of the code written and checked by the assistant with automated test runs. If you find something odd in the code, that's probably why â€” issues and pull requests are welcome.

## License

Storyboarder Extended is shared under the same terms Wonder Unit gave for Storyboarder: MIT-style, with two exceptions â€” **it may not be sold**, and **credit to Wonder Unit with a link to <https://wonderunit.com/storyboarder> must be kept** wherever the program or its code is shared. See [NOTICE](NOTICE) for the full text and [Wonder Unit's notes on the license](https://wonderunit.com/thoughts-on-free-and-open-source/).

The original Storyboarder repository has no separate license file; these terms follow Wonder Unit's own statement. Third-party components keep their own licenses.

## Credits

- **Storyboarder** by [Wonder Unit](https://wonderunit.com) â€” the program this fork is built on.
- **Storyboarder Extended** changes by [divaYJ14](https://github.com/divaYJ14), made with Claude Opus 5.5.

Wonder Unit is welcome to take any part of this fork back into Storyboarder, as long as the work of this fork is credited. Commercial use of the Storyboarder Extended additions (for example in a paid or licensed version) needs prior agreement with the author â€” see [NOTICE](NOTICE).
