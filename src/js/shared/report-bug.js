// Storyboarder Extended: Adresse des Fehlerbericht-Formulars (GitHub-Issue-Formular bug_report.yml).
// Eigenes Repo: github.com/divaYJ14/storyboarder-extended. Stuende hier wieder ein Platzhalter,
// blenden Fehler-Pop-up und Help-Menue den Knopf "Report bug" aus.
const REPORT_BUG_URL = 'https://github.com/divaYJ14/storyboarder-extended/issues/new?template=bug_report.yml'

const isReportBugAvailable = () => !REPORT_BUG_URL.includes('REPLACE-WITH')

module.exports = {
  REPORT_BUG_URL,
  isReportBugAvailable
}
