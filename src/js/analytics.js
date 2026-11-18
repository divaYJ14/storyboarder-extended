// Storyboarder Extended: Die Google-Analytics-Telemetrie des Originals ist entfernt.
// Das Modul bleibt als leerer Stub, damit vorhandene Aufrufe (analyticsEvent usw.)
// weiter funktionieren, aber nichts mehr gesendet oder gespeichert wird.

const noop = () => {}

module.exports = {
  init: noop,
  screenView: noop,
  event: noop,
  timing: noop,
  exception: noop,
  ping: noop,
}
