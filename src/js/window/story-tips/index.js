const util = require('../../utils/index')
const tips = require('./tips')


class StoryTips {
  constructor (sfx, notifications) {
    this.sfx = sfx
    this.notifications = notifications
    this.tips = util.shuffle(tips)
  }

  // Quote/tip overlays are dropped (notifications at the bottom right are short and factual)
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