const util = require('../../utils/index')
const tips = require('./tips')


class StoryTips {
  constructor (sfx, notifications) {
    this.sfx = sfx
    this.notifications = notifications
    this.tips = util.shuffle(tips)
  }

  // Zitat-/Tipp-Einblendungen entfallen (UI-Konzept: Meldungen unten rechts sind kurz und sachlich)
  show () {}

  getTipString () {
    if (this.tips.length == 0) {
      this.tips = util.shuffle(tips)
    }
    let tip = this.tips.shift()
    
    return tip.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(\r\n|\n|\r)/gm,'')
  }

}

module.exports = StoryTips