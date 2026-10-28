// Posen-Bibliothek: Kategorien aus Name/Stichworten ableiten und Suche auf Deutsch + Englisch.
// Die mitgelieferten Posen haben keine Kategorien – die Regeln unten ordnen fast alle 342 Posen zu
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

const categoryOf = (preset, isCustom) => {
  if (isCustom) return CUSTOM
  const text = textOf(preset)
  return CATEGORIES.find(c => c.re.test(text)) || OTHER
}

// Alle Woerter der Suche muessen passen – im Namen, in den Stichworten oder in der Kategorie,
// direkt oder ueber die deutsche Uebersetzung (auch als Wortanfang, ab 3 Buchstaben).
// Treffer nur am Wortanfang ("sit" findet "sitting", aber nicht "hesitant")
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

const ALL_CATEGORIES = [...CATEGORIES, OTHER, CUSTOM]

module.exports = { ALL_CATEGORIES, categoryOf, matchesQuery }
