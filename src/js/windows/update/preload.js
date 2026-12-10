// Storyboarder Extended: "Update available" window (src/update.html, main/updater.js).
// Runs as an isolated, sandboxed preload: the page itself has no scripts and no Node,
// because the release notes are HTML from the GitHub release text.
const { ipcRenderer } = require('electron')

// keep text, formatting, links, images and video; drop anything active
const DROP = 'script, style, iframe, frame, object, embed, form, input, button, textarea, select, link, meta, base, svg, math'
const sanitize = html => {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html')
  const root = doc.body.firstElementChild || doc.body
  root.querySelectorAll(DROP).forEach(el => el.remove())
  root.querySelectorAll('*').forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const value = attr.value.trim()
      if (name.startsWith('on') || name === 'style' || name === 'srcset') {
        el.removeAttribute(attr.name)
      } else if (['href', 'src', 'poster'].includes(name) && !/^(https:|http:|#)/i.test(value)) {
        el.removeAttribute(attr.name)
      }
    }
    if (el.tagName === 'A') el.setAttribute('target', '_blank')
    if (el.tagName === 'VIDEO') {
      el.setAttribute('controls', '')
      el.removeAttribute('autoplay')
      el.muted = true
    }
  })
  return root.innerHTML
}

const formatDate = iso => {
  const d = iso ? new Date(iso) : null
  return d && !isNaN(d) ? d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : ''
}

let notesShownFor = null

const render = (s, $) => {
  if (!s) return
  $('title').textContent = s.releaseName || 'Update available'
  const date = formatDate(s.releaseDate)
  $('versions').textContent = `You have ${s.currentVersion}${date ? ` · released ${date}` : ''}`
  if (notesShownFor !== s.version) {
    $('notes').innerHTML = sanitize(s.notesHtml)
    notesShownFor = s.version
  }

  const status = $('status')
  status.classList.toggle('error', !!s.error)
  if (s.error) status.textContent = s.error
  else if (s.state === 'downloading') status.textContent = `Downloading… ${s.percent || 0} %`
  else if (s.state === 'downloaded') status.textContent = 'Restart now to install? Otherwise it is installed when you quit.'
  else status.textContent = ''

  $('install').hidden = s.state === 'downloaded'
  $('install').disabled = s.state === 'downloading'
  $('install').textContent = s.state === 'downloading' ? 'Downloading…' : 'Download and install'
  $('restart').hidden = s.state !== 'downloaded'
  $('later').textContent = s.state === 'downloading' ? 'Hide' : 'Later'
}

window.addEventListener('DOMContentLoaded', async () => {
  const $ = id => document.getElementById(id)
  $('install').addEventListener('click', () => ipcRenderer.send('update:action', 'download'))
  $('restart').addEventListener('click', () => ipcRenderer.send('update:action', 'restart'))
  $('later').addEventListener('click', () => ipcRenderer.send('update:action', 'later'))
  $('release-link').addEventListener('click', event => {
    event.preventDefault()
    ipcRenderer.send('update:action', 'release-page')
  })
  ipcRenderer.on('update:state', (event, s) => render(s, $))
  render(await ipcRenderer.invoke('update:get-state'), $)
})
