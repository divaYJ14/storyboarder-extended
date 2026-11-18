// Storyboarder Extended: the original's Google Analytics telemetry has been removed.
// The module remains as an empty stub so existing calls (analyticsEvent etc.)
// keep working, but nothing is sent or stored anymore.

const noop = () => {}

module.exports = {
  init: noop,
  screenView: noop,
  event: noop,
  timing: noop,
  exception: noop,
  ping: noop,
}
