let i18n = require('i18next')
let i18nextBackend = require('i18next-fs-backend')
const { app } = process && process.type == 'renderer'
  ? require('@electron/remote')
  : require('electron')
const path = require('path')
const fs = require('fs')
const { initReactI18next } = require("react-i18next")
const {settings:config} = require('./language.config')

const loadPath = path.join(app.getAppPath(), 'src', 'js', 'locales')
const userDataPath = app.getPath('userData')

const getLoadPath = (lng, namespace) => {
    let builtInPath = path.join(loadPath, `${lng}.json`)
    // First run (own user data folder): language-settings.json doesn't exist yet,
    // still find the built-in languages, otherwise the menu only shows keys like "menu.file.title"
    if((config.getSettingByKey("builtInLanguages") || []).some((item) => item.fileName === lng) || fs.existsSync(builtInPath)) {
        return builtInPath
    } else {
        return path.join(userDataPath, "locales", `${lng}.json`)
    }
}

const i18nextOptions = {
 
    interpolation: {
        escapeValue: false
    },

    lng: config.getSettingByKey('selectedLanguage') || 'en-US',
    react: {
        useSuspense: true,
        wait: false
    },
    fallbackLng:  config.getSettingByKey('defaultLanguage') || 'en-US',
    backend: {
        loadPath: getLoadPath,

        jsonIdent: 2
    },
}

if(i18n.default) {
    i18n = i18n.default

}
if(i18nextBackend.default) {
    i18nextBackend = i18nextBackend.default
}
i18n.use(i18nextBackend).use(initReactI18next)

if(!i18n.isInitialized) {
    i18n.init(i18nextOptions)
}

module.exports = i18n