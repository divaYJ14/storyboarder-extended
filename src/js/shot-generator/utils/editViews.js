// Zusaetzliche Ansichten, in denen direkt bearbeitet werden kann (z. B. der freie Blick).
// Eine Ansicht = { host, canvas, camera }: host bekommt die Maus-Listener, canvas liefert die Groesse,
// camera ist die Kamera, mit der diese Ansicht rendert.
const views = new Set()
const listeners = new Set()
const notify = () => listeners.forEach(fn => fn())

const registerEditView = view => {
  views.add(view)
  notify()
  return () => { views.delete(view); notify() }
}
const getEditViews = () => [...views]
const onEditViewsChange = fn => { listeners.add(fn); return () => listeners.delete(fn) }

module.exports = { registerEditView, getEditViews, onEditViewsChange }
