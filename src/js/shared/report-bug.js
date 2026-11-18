// Storyboarder Extended: address of the bug report form (GitHub issue form bug_report.yml).
// Our own repo: github.com/divaYJ14/storyboarder-extended. If a placeholder were here again,
// the error pop-up and the Help menu would hide the "Report bug" button.
const REPORT_BUG_URL = 'https://github.com/divaYJ14/storyboarder-extended/issues/new?template=bug_report.yml'

const isReportBugAvailable = () => !REPORT_BUG_URL.includes('REPLACE-WITH')

module.exports = {
  REPORT_BUG_URL,
  isReportBugAvailable
}
