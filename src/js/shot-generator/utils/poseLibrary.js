// Pose library: derive categories from name/keywords and search in German + English.
// The bundled poses have no categories – the rules below assign almost all 342 poses
// (erste passende Regel gewinnt). Eigene Posen landen in "Eigene".

const CATEGORIES = [
  { key: 'kneeling', label: 'Kneeling & crouching', re: /\b(kneel\w*|crouch\w*|squat\w*|duck\w*)\b/ },
  { key: 'lying', label: 'Lying & falling', re: /\b(lay|laying|lying|fall\w*|freefall|dead|sleep\w*|crawl\w*|knocked|floor|roll\w*|dive|pushed|flying|get up|getting up)\b/ },
  { key: 'action', label: 'Fight & action', re: /\b(gun|aim\w*|shoot\w*|punch\w*|kick\w*|fight\w*|sword|hit|block\w*|attack\w*|throw\w*|stab\w*|rifle|pistol|explosion|body check|hammer|shotgun|cuffed|inject\w*|syringe|middle finger|guard\w*)\b/ },
  { key: 'sitting', label: 'Sitting', re: /\b(sit|sits|sitting|seat\w*|chair|bench)\b/ },
  { key: 'moving', label: 'Walking & running', re: /\b(walk\w*|run|runs|running|jog\w*|sprint\w*|step\d*|stride|jump\w*|climb\w*|swim\w*|swing\w*|riding|ride|skateboard\w*|danc\w*|basketball)\b/ },
  { key: 'activity', label: 'With object', re: /\b(carry\w*|holding|hold|lifting|lift|open door|getting in car|reading|read|guitar\d*|mask|phone|box|object|fix tie|drink\w*|eat\w*)\b/ },
  { key: 'gesture', label: 'Gestures', re: /\b(point\w*|wave|waving|hi|cross arms|shrug|salute|clap\w*|pray\w*|laugh\w*|cry\w*|think\w*|talk\w*|speak\w*|hug\w*|kiss\w*|celebrat\w*|explaining|hesitant|awe|shook|go to your room|reaching|touch|hand on neck|cautious|slouch\w*)\b/ },
  { key: 'standing', label: 'Standing', re: /\b(stand\w*|lean\w*|idle|default|pose|wait\w*|wide stance|turning)\b/ }
]
const OTHER = { key: 'other', label: 'Other' }
const CUSTOM = { key: 'custom', label: 'My poses' }

// Deutsche Suchbegriffe -> englische Wortstaemme in Namen/Stichworten
const GERMAN = {
  sitzen: 'sit', sitzt: 'sit', sitzend: 'sit', stuhl: 'chair', bank: 'bench', sessel: 'chair',
  gehen: 'walk', geht: 'walk', gehend: 'walk', laufen: 'run', rennen: 'run', rennt: 'run', joggen: 'jog',
  liegen: 'lay', liegt: 'lay', liegend: 'lay', fallen: 'fall', fällt: 'fall', sturz: 'fall', schlafen: 'sleep', kriechen: 'crawl',
  knien: 'kneel', kniet: 'kneel', hocken: 'crouch', hocke: 'squat', ducken: 'duck',
  stehen: 'stand', steht: 'stand', lehnen: 'lean', anlehnen: 'lean', warten: 'wait', drehen: 'turn',
  zeigen: 'point', zeigt: 'point', winken: 'wave', hallo: 'hi', klatschen: 'clap', beten: 'pray', lachen: 'laugh', weinen: 'cry',
  denken: 'think', reden: 'talk', sprechen: 'speak', umarmen: 'hug', küssen: 'kiss', jubeln: 'celebrat', feiern: 'celebrat',
  waffe: 'gun', pistole: 'pistol', gewehr: 'rifle', schrotflinte: 'shotgun', zielen: 'aim', schießen: 'shoot', schiessen: 'shoot',
  schlagen: 'punch', schlag: 'punch', treten: 'kick', tritt: 'kick', kämpfen: 'fight', kampf: 'fight', schwert: 'sword', werfen: 'throw', hammer: 'hammer',
  tragen: 'carry', trägt: 'carry', halten: 'hold', heben: 'lift', tisch: 'table', wand: 'wall', tür: 'door', auto: 'car',
  lesen: 'read', telefon: 'phone', handy: 'phone', gitarre: 'guitar', maske: 'mask', kiste: 'box', karton: 'box',
  springen: 'jump', klettern: 'climb', leiter: 'ladder', schwimmen: 'swim', tanzen: 'danc', fahrrad: 'bike', rad: 'bike', reiten: 'riding',
  arme: 'arms', hand: 'hand', hände: 'hands', kopf: 'head', rücken: 'back', boden: 'floor', verletzt: 'hurt', angst: 'scared', wind: 'wind'
}

const textOf = preset => `${preset.name || ''} ${preset.keywords || ''}`.toLowerCase()

// own poses can carry their own category (chosen when saving); without one they stay under "My poses"
const customCategory = label => ({ key: 'custom:' + label.toLowerCase(), label, custom: true })
const categoryOf = (preset, isCustom) => {
  if (isCustom) return preset.category && String(preset.category).trim() ? customCategory(String(preset.category).trim()) : CUSTOM
  const text = textOf(preset)
  return CATEGORIES.find(c => c.re.test(text)) || OTHER
}

// All search words must match – in the name, the keywords or the category,
// directly or via the German translation (also as a word prefix, from 3 letters).
// Matches only at word starts ("sit" finds "sitting", but not "hesitant")
const escape = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const hasWordStart = (hay, w) => new RegExp('(^|[^a-z0-9äöüß])' + escape(w)).test(hay)
const matchesQuery = (preset, categoryLabel, query) => {
  const words = (query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = `${textOf(preset)} ${categoryLabel.toLowerCase()}`
  return words.every(w =>
    hasWordStart(hay, w) ||
    (GERMAN[w] && hasWordStart(hay, GERMAN[w])) ||
    (w.length >= 3 && Object.keys(GERMAN).some(de => de.startsWith(w) && hasWordStart(hay, GERMAN[de])))
  )
}
// Search rank, judged on the visible name first: 0 = every word starts a word of the name,
// 1 = every word is in the name, some only inside a word ("sit" in "hesitant", from 2 letters),
// 2 = found only via keywords/category (also inside a word), -1 = no match.
// Results: rank 0 first, then 1, then 2; alphabetical within each group.
const wordStartHit = (hay, w) => hasWordStart(hay, w) ||
  (GERMAN[w] && hasWordStart(hay, GERMAN[w])) ||
  (w.length >= 3 && Object.keys(GERMAN).some(de => de.startsWith(w) && hasWordStart(hay, GERMAN[de])))
const rankIn = (hay, words) =>
  words.every(w => wordStartHit(hay, w)) ? 0
  : words.every(w => wordStartHit(hay, w) || (w.length >= 2 && hay.includes(w))) ? 1 : -1
const matchRank = (preset, categoryLabel, query) => {
  const words = (query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return 0
  const inName = rankIn((preset.name || '').toLowerCase(), words)
  if (inName >= 0) return inName
  return rankIn(`${textOf(preset)} ${categoryLabel.toLowerCase()}`, words) >= 0 ? 2 : -1
}

const ALL_CATEGORIES = [...CATEGORIES, OTHER, CUSTOM]

// natural order: "step2" before "step10", case-insensitive
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const naturalCompare = (a, b) => collator.compare(a, b)

// Pose families: same name apart from a trailing number ("guitar1", "guitar 2" -> "guitar")
const familyKey = name => (name || '').toLowerCase().replace(/[\s_-]*\(?\d+\)?$/, '').trim()

// Build the grid list: families with 2+ poses become one collapsible tile, followed by its poses when open.
// Singles stay plain poses. Order follows the first pose of each family.
const groupFamilies = (presets, openFamilies) => {
  const families = new Map()
  presets.forEach(p => {
    const k = familyKey(p.name) || p.id
    if (!families.has(k)) families.set(k, [])
    families.get(k).push(p)
  })
  const out = []
  families.forEach((members, key) => {
    if (members.length < 2) { out.push(members[0]); return }
    members.sort((a, b) => naturalCompare(a.name, b.name))
    const open = openFamilies.has(key)
    out.push({ id: 'family:' + key, family: key, members, open, name: members[0].name.replace(/[\s_-]*\(?\d+\)?$/, '') || members[0].name })
    if (open) members.forEach(m => out.push({ ...m, inFamily: key }))
  })
  return out
}

// Search suggestions: every word of names/keywords (+ German search words that find something),
// starting with the last typed word; no duplicates, natural order
const vocabularyOf = presets => {
  const words = new Set()
  presets.forEach(p => textOf(p).split(/[^a-z0-9äöüß]+/).forEach(w => { if (w.length > 1 && !/^\d+$/.test(w)) words.add(w) }))
  const hay = [...words].join(' ')
  Object.keys(GERMAN).forEach(de => { if (hasWordStart(hay, GERMAN[de])) words.add(de) })
  return [...words].sort(naturalCompare)
}
const suggestionsFor = (vocabulary, query, limit = 8) => {
  const m = /(\S+)$/.exec(query || '')
  if (!m) return []
  const w = m[1].toLowerCase()
  return vocabulary.filter(v => v.startsWith(w) && v !== w).slice(0, limit)
}

module.exports = { ALL_CATEGORIES, CUSTOM, categoryOf, matchesQuery, matchRank, naturalCompare, groupFamilies, vocabularyOf, suggestionsFor }
