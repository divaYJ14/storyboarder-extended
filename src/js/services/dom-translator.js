// Translates the fixed English UI texts the fork added (panels, inspector, tooltips, hints, dialogs)
// without touching every component: a MutationObserver swaps visible text nodes and title/placeholder
// attributes that exactly match an entry of the "fork-ui" table in the language file
// (src/js/locales/<lng>.json → "fork-ui": { "English text": "translation" }).
//
// - English (or a language without a "fork-ui" table) changes nothing; the observer only swaps on a hit.
// - Text inside inputs, textareas, contenteditable and [data-no-i18n] is never touched (user content).
// - The original English is kept on the node, so switching languages (also back to English) is clean.
// - Texts built at runtime ("Board 3 of 5") are not matched; those need real i18n keys.

const ATTRS = ['title', 'placeholder', 'aria-label']
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE'])

const norm = s => s.replace(/\s+/g, ' ').trim()

const install = (i18n, root) => {
  if (typeof document === 'undefined') return
  root = root || document.body || document.documentElement
  if (!root || root.__forkTranslator) return
  root.__forkTranslator = true

  let table = null

  const loadTable = () => {
    table = null
    try {
      const lng = i18n.language
      if (!lng || /^en(-|$)/i.test(lng)) return
      const bundle = i18n.getResourceBundle(lng, 'translation')
      const t = bundle && bundle['fork-ui']
      if (t && typeof t === 'object' && Object.keys(t).length) table = t
    } catch (e) { table = null }
  }

  // Same English word, different meaning (e.g. "Light" = lamp vs. bright tone): an ancestor with
  // data-i18n-ctx="tone" makes "tone|Light" win over "Light".
  const ctxOf = el => {
    for (let e = el; e && e.nodeType === 1; e = e.parentNode) {
      const c = e.getAttribute && e.getAttribute('data-i18n-ctx')
      if (c) return c
    }
    return null
  }

  const lookup = (english, el) => {
    if (!table) return null
    const key = norm(english)
    const ctx = el && ctxOf(el)
    let v = ctx ? table[ctx + '|' + key] : undefined
    if (typeof v !== 'string' || !v.length) v = table[key]
    return typeof v === 'string' && v.length ? v : null
  }

  const skipped = el => {
    for (let e = el; e && e.nodeType === 1; e = e.parentNode) {
      if (SKIP_TAGS.has(e.tagName)) return true
      if (e.isContentEditable) return true
      if (e.hasAttribute && e.hasAttribute('data-no-i18n')) return true
    }
    return false
  }

  // ---- text nodes ----
  const doText = node => {
    const value = node.nodeValue
    // React/JS wrote new text into a node we translated before: that is the new English original
    if (node.__forkSet !== undefined && value !== node.__forkSet) { node.__forkOrig = undefined; node.__forkSet = undefined }
    // nothing to translate; a node we translated before (e.g. Russian, no Latin letters) still is
    if (node.__forkOrig === undefined && (!value || !/[A-Za-z]/.test(value))) return
    const english = node.__forkOrig !== undefined ? node.__forkOrig : value
    const tr = lookup(english, node.parentNode)
    if (tr) {
      if (node.parentNode && skipped(node.parentNode)) return
      const lead = english.match(/^\s*/)[0], trail = english.match(/\s*$/)[0]
      const next = lead + tr + trail
      node.__forkOrig = english
      node.__forkSet = next
      if (node.nodeValue !== next) node.nodeValue = next
    } else if (node.__forkOrig !== undefined) {
      // language without a translation (e.g. back to English): restore
      const orig = node.__forkOrig
      node.__forkOrig = undefined
      node.__forkSet = undefined
      if (node.nodeValue !== orig) node.nodeValue = orig
    }
  }

  // ---- attributes ----
  const doAttr = (el, name) => {
    const value = el.getAttribute(name)
    const store = el.__forkAttr || (el.__forkAttr = {})
    let s = store[name]
    if (s && value !== s.set) { s = store[name] = undefined }
    if (value == null) return
    const english = s ? s.orig : value
    const tr = lookup(english, el)
    if (tr) {
      if (skipped(el) && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return
      store[name] = { orig: english, set: tr }
      if (value !== tr) el.setAttribute(name, tr)
    } else if (s) {
      store[name] = undefined
      if (value !== s.orig) el.setAttribute(name, s.orig)
    }
  }

  const walk = start => {
    if (!start) return
    if (start.nodeType === 3) { doText(start); return }
    if (start.nodeType !== 1 && start.nodeType !== 9 && start.nodeType !== 11) return
    if (start.nodeType === 1) {
      if (SKIP_TAGS.has(start.tagName) && start.tagName !== 'INPUT' && start.tagName !== 'TEXTAREA') return
      for (const a of ATTRS) if (start.hasAttribute(a)) doAttr(start, a)
    }
    const tw = document.createTreeWalker(start, 1 | 4, null)
    let n = tw.nextNode()
    while (n) {
      if (n.nodeType === 3) doText(n)
      else for (const a of ATTRS) if (n.hasAttribute(a)) doAttr(n, a)
      n = tw.nextNode()
    }
  }

  const applyAll = () => { loadTable(); walk(document.body || root) }

  const observer = new MutationObserver(records => {
    if (!table) {
      // still restore nodes after a switch back to English (handled in applyAll), nothing to add
      return
    }
    for (const r of records) {
      if (r.type === 'characterData') doText(r.target)
      else if (r.type === 'attributes') doAttr(r.target, r.attributeName)
      else for (const n of r.addedNodes) walk(n)
    }
  })
  observer.observe(document.documentElement, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTRS
  })

  i18n.on('languageChanged', () => applyAll())
  i18n.on('loaded', () => applyAll())
  applyAll()
  return { refresh: applyAll }
}

module.exports = { install }
