export type Lang = 'de' | 'en';
let lang: Lang = typeof navigator !== 'undefined' && !navigator.language.toLowerCase().startsWith('de') ? 'en' : 'de';
export const getLang = () => lang;
export const setLang = (l: Lang) => { lang = l; if (typeof document !== 'undefined') document.documentElement.lang = l; };
/** Beide Sprachfassungen stehen direkt an der Verwendungsstelle. */
export const tr = (de: string, en: string) => (lang === 'de' ? de : en);
