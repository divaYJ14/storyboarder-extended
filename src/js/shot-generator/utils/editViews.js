// Additional views in which direct editing is possible (e.g. the free view).
// A view = { host, canvas, camera }: host gets the mouse listeners, canvas provides the size,
// camera is the camera this view renders with.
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
