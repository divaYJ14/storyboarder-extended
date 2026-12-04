// Feature switches (plain CommonJS: used by the main process, the unbundled main window
// and the webpack bundles alike).
//
// Switched off for the first alpha (Yannic, 04.12.2026). The code stays in place;
// set a switch to true to bring the feature back.
module.exports = {
  // Phone import page: local web server on port 1888 (express + socket.io,
  // src/js/express-app). Upload a photo or a scanned worksheet from a phone browser.
  MOBILE_SERVER: false,

  // "Open in VR" in the Shot Generator: connects to the PeerJS lobby at stbr.link
  // (src/js/shared/network) so a VR headset browser can open the scene (src/js/xr).
  VR: false
}
