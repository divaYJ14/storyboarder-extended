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

  // All processes write into <userData>/logs/log.log, i.e. the own settings folder
  // "Storyboarder Extended" (or the folder given with --user-data-dir).
  // On its own electron-log resolves the folder from the app name it finds in a package.json,
  // which in the packaged app and with --user-data-dir did not match userData
  // (installed build wrote no log at all, test instances wrote into the real user's log).
  try {
    const path = require('path')
    const app = process.type === 'renderer'
      ? require('@electron/remote').app
      : require('electron').app
    const userData = app && app.getPath('userData')
    if (userData) log.transports.file.resolvePath = () => path.join(userData, 'logs', 'log.log')
  } catch (err) {}

  return log
}

module.exports = configureElectronLog(require('electron-log'))
