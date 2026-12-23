// Languages: i18next with the English text as the key (the gettext convention), so a string that isn't translated
// yet simply shows in English. Spanish lives in es.ts. The choice is kept in localStorage and starts from the
// browser's language.
import i18next from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";
import { ES } from "./es";

export const LANGS = [
  { id: "en", flag: "🇬🇧", name: "English" },
  { id: "es", flag: "🇪🇸", name: "Español" },
] as const;
export type Lang = (typeof LANGS)[number]["id"];
const KEY = "sf.lang";
function initial(): Lang {
  try { const v = localStorage.getItem(KEY); if (v === "en" || v === "es") return v; } catch { /* storage blocked */ }
  // the first of your system's preferred languages that the game speaks (navigator.languages, BCP 47 tags)
  const pref = typeof navigator !== "undefined" ? [...(navigator.languages ?? []), navigator.language] : [];
  for (const l of pref) { const b = l?.slice(0, 2).toLowerCase(); if (b === "es" || b === "en") return b; }
  return "en";
}
void i18next.use(initReactI18next).init({
  lng: initial(), fallbackLng: "en",
  resources: { en: { translation: {} }, es: { translation: ES } },
  keySeparator: false, nsSeparator: false, // keys are whole English sentences, with dots and colons in them
  interpolation: { escapeValue: false }, // React escapes already
  returnEmptyString: false,
});
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
  void i18next.changeLanguage(l);
  document.documentElement.lang = l;
}
export const lang = () => i18next.language as Lang;
/** Translate outside React (re-rendered by the component that calls useLang). */
export const t = (k: string, o?: Record<string, unknown>) => i18next.t(k, o) as string;
/** In a component: re-renders when the language changes. */
export function useLang() { const { i18n } = useTranslation(); return { t, lang: i18n.language as Lang }; }
