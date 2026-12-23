// Languages: i18next with the English text as the key (the gettext convention), so a string that isn't translated
// yet simply shows in English. Each language is a JSON file in ./locales. The choice is kept in localStorage and starts from the
// browser's language.
import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";

/** [M138] Each language is one JSON file in ./locales (English text → translation), with its name and flag under
 *  "_lang". Drop in a new file to add a language; English is the keys themselves. */
type LocaleFile = { _lang: { name: string; flag: string; locale?: string } } & Record<string, unknown>;
const FILES = import.meta.glob<LocaleFile>("./locales/*.json", { eager: true, import: "default" });
const LOCALES = Object.fromEntries(Object.entries(FILES).map(([p, d]) => [p.replace(/^.*\/|\.json$/g, ""), d]));
export const LANGS = [{ id: "en", flag: "🇬🇧", name: "English" }, ...Object.entries(LOCALES).map(([id, d]) => ({ id, flag: d._lang.flag, name: d._lang.name }))];
export const LOCALE_DATA = LOCALES;
export type Lang = string;
const KEY = "sf.lang";
function initial(): Lang {
  try { const v = localStorage.getItem(KEY); if (v && LANGS.some((l) => l.id === v)) return v; } catch { /* storage blocked */ }
  // the first of your system's preferred languages that the game speaks (navigator.languages, BCP 47 tags)
  const pref = typeof navigator !== "undefined" ? [...(navigator.languages ?? []), navigator.language] : [];
  for (const l of pref) { const b = l?.slice(0, 2).toLowerCase(); if (b && LANGS.some((l) => l.id === b)) return b; }
  return "en";
}
void i18next.use(initReactI18next).init({
  lng: initial(), fallbackLng: "en",
  resources: { en: { translation: {} }, ...Object.fromEntries(Object.entries(LOCALES).map(([id, d]) => { const { _lang, ...tx } = d; void _lang; return [id, { translation: tx }]; })) },
  keySeparator: false, nsSeparator: false, // keys are whole English sentences, with dots and colons in them
  interpolation: { escapeValue: false }, // React escapes already
  returnEmptyString: false,
});
if (typeof document !== "undefined") document.documentElement.lang = i18next.language; // WCAG 3.1.1: the page says its language
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
  void i18next.changeLanguage(l);
  document.documentElement.lang = l;
}
export const lang = () => i18next.language as Lang;
/** Translate outside React (re-rendered by the component that calls useLang). */
export const t = (k: string, o?: Record<string, unknown>) => i18next.t(k, o) as string;
/** the same as t(), under a name no local variable uses (the codemod writes tr) */
export const tr = t;
/** In a component: re-renders when the language changes. */
export function useLang() { const { i18n } = useTranslation(); return { t, lang: i18n.language as Lang }; }
