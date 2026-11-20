function configureElectronLog (log) {
  // For compatibility with older versions of Storyboarder,
  //   write all process logs to a single log,
  //     and name it as we had before.
  //
  // Note that as of electron-log 4.x, the directory for logs on Windows and Linux changed,
  //   and we don't try to override the directory name,
  //     which means users might retain old electron-log 3.x logs on their system in the old directory
  //
  // Reference:
  // - https://github.com/megahertz/electron-log/blob/master/docs/migration.md
  // - https://github.com/megahertz/electron-log/issues/194#issuecomment-628492930
  log.transports.file.fileName = 'log.log'

  // Windows (renderer) write into the same file as the main process: <userData>/logs/log.log.
  // On their own they resolve the folder from the app name, which differs from userData when the
  // app runs with --user-data-dir (test instances then wrote into the real user's log).
  if (process.type === 'renderer') {
    try {
      const path = require('path')
      const userData = require('@electron/remote').app.getPath('userData')
      if (userData) log.transports.file.resolvePath = () => path.join(userData, 'logs', 'log.log')
    } catch (err) {}
  }

  return log
}

module.exports = configureElectronLog(require('electron-log'))
