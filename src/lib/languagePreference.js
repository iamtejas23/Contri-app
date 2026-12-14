const LANGUAGE_KEY = 'contri.language'

export const getLanguagePreference = () => {
  try {
    const savedLanguage = globalThis.localStorage?.getItem(LANGUAGE_KEY)
    if (savedLanguage === 'en' || savedLanguage === 'mr') return savedLanguage
  } catch { /* storage can be unavailable in private browser contexts */ }
  return globalThis.navigator?.language?.toLowerCase().startsWith('mr') ? 'mr' : 'en'
}

export const saveLanguagePreference = (language) => {
  if (language !== 'en' && language !== 'mr') return
  try {
    globalThis.localStorage?.setItem(LANGUAGE_KEY, language)
  } catch { /* keep the current screen usable when storage is unavailable */ }
}
