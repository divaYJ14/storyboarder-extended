// Storyboarder Extended: Adresse des Fehlerbericht-Formulars (GitHub-Issue-Formular bug_report.yml).
// Nur HIER ersetzen, sobald das eigene Repo existiert. Solange der Platzhalter drinsteht,
// blenden Fehler-Pop-up und Help-Menue den Knopf "Report bug" aus.
const REPORT_BUG_URL = 'https://github.com/REPLACE-WITH-OWN-ACCOUNT/storyboarder-extended/issues/new?template=bug_report.yml'

const isReportBugAvailable = () => !REPORT_BUG_URL.includes('REPLACE-WITH-OWN-ACCOUNT')

module.exports = {
  REPORT_BUG_URL,
  isReportBugAvailable
}
