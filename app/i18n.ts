import * as Localization from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';
import tr from './locales/tr.json';

const resources = {
    en: { translation: en.translation },
    tr: { translation: tr.translation }
};

// Initial language detection based on device locale
let initialLang = 'en';
try {
    const locales = Localization.getLocales();
    if (locales && locales.length > 0) {
        initialLang = locales[0].languageCode === 'tr' ? 'tr' : 'en';
    }
} catch (e) {
    console.warn("Could not get device locale", e);
}

i18n
    .use(initReactI18next)
    .init({
        compatibilityJSON: 'v4', // Expo tends to like v4 compatibility or v3
        resources,
        lng: initialLang, // Set default language
        fallbackLng: 'en',
        interpolation: {
            escapeValue: false
        }
    });

export default i18n;
