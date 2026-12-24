// [M139] The translation core, with no UI code, so the engine can translate its messages too.
// Languages: i18next with the English text as the key (the gettext convention), so a string that isn't translated
// yet simply shows in English. Each language is a JSON file in ./locales. The choice is kept in localStorage and starts from the
// browser's language.
import i18next from "i18next";

/** [M138] Each language is one JSON file in ./locales (English text → translation), with its name and flag under
 *  "_lang". Drop in a new file to add a language; English is the keys themselves. */
type LocaleFile = { _lang: { name: string; flag: string; locale?: string } } & Record<string, unknown>;
const FILES = import.meta.glob<LocaleFile>("./locales/*.json", { eager: true, import: "default" });
const LOCALES = Object.fromEntries(Object.entries(FILES).map(([p, d]) => [p.replace(/^.*\/|\.json$/g, ""), d]));
export const LANGS = [
  { id: "en", flag: "🇬🇧", name: "English" },
  ...Object.entries(LOCALES).map(([id, d]) => ({ id, flag: d._lang.flag, name: d._lang.name })),
];
export const LOCALE_DATA = LOCALES;
export type Lang = string;
const KEY = "sf.lang";
function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v && LANGS.some((l) => l.id === v)) return v;
  } catch {
    /* storage blocked */
  }
  // the first of your system's preferred languages that the game speaks (navigator.languages, BCP 47 tags)
  const pref = typeof navigator !== "undefined" ? [...(navigator.languages ?? []), navigator.language] : [];
  for (const l of pref) {
    const b = l?.slice(0, 2).toLowerCase();
    if (b && LANGS.some((l) => l.id === b)) return b;
  }
  return "en";
}
void i18next.init({
  lng: initial(),
  fallbackLng: "en",
  resources: {
    en: { translation: {} },
    ...Object.fromEntries(
      Object.entries(LOCALES).map(([id, d]) => {
        const { _lang, ...tx } = d;
        void _lang;
        return [id, { translation: tx }];
      }),
    ),
  },
  keySeparator: false,
  nsSeparator: false, // keys are whole English sentences, with dots and colons in them
  interpolation: { escapeValue: false }, // React escapes already
  returnEmptyString: false,
});
if (typeof document !== "undefined") document.documentElement.lang = i18next.language; // WCAG 3.1.1: the page says its language
export function setLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* storage blocked */
  }
  void i18next.changeLanguage(l);
  if (typeof document !== "undefined") document.documentElement.lang = l;
}
export const lang = () => i18next.language as Lang;
/** [#146] Show a text kept in English by the engine (a table's label or note) in the player's language; nothing stays nothing. */
export const tx = <T extends string | null | undefined>(v: T): T => (v ? (tr(v) as T) : v);
/** [#146] For the Spanish sweep (e2e/es.html): the English texts this language translates differently. */
export const translatedKeys = (l: Lang) =>
  Object.entries((i18next.getResourceBundle(l, "translation") ?? {}) as Record<string, unknown>)
    .filter(([k, v]) => typeof v === "string" && v !== k)
    .map(([k]) => k);
/** Translate outside React (re-rendered by the component that calls useLang). */
export const t = (k: string, o?: Record<string, unknown>) => i18next.t(k, o) as string;
/** [M139] Translated text remembers its English original, so code that sorts messages by their English wording
 *  (who sent it, which folder, which button to show) works in every language. Bounded: the newest 3,000. */
const EN = new Map<string, string>();
/** the same as t(), under a name no local variable uses (the codemod writes tr); records the English version */
export function tr(k: string, o?: Record<string, unknown>): string {
  const out = i18next.t(k, o) as string;
  if (i18next.language !== "en" && out !== k) {
    EN.set(out, i18next.t(k, { ...o, lng: "en" }) as string);
    if (EN.size > 3000) EN.delete(EN.keys().next().value!);
  }
  return out;
}
/** The English original of a text made by tr() (or the text itself). */
export const en = (s: string) => EN.get(s) ?? s;
/** Locale-aware formatting for the current language (BCP 47 tag from the locale file, e.g. es-ES). */
export const locale = () =>
  (LOCALES[i18next.language]?._lang.locale as string | undefined) ?? (i18next.language === "en" ? "en-GB" : i18next.language);

/** [M139] A table of UI text built once per language: the text inside is translated with tr() for the language in use
 *  whenever it's read, so module-level data (role descriptions, option lists…) follows a language switch. The proxy
 *  forwards every read to the current language's copy, so callers use it like the plain object or array. */
export function perLang<T extends object>(make: () => T): T {
  const cache = new Map<string, T>();
  const cur = (): T => {
    const l = i18next.language ?? "en";
    let v = cache.get(l);
    if (!v) {
      v = make();
      cache.set(l, v);
    }
    return v;
  };
  return new Proxy(make(), {
    get: (_, k) => {
      const c = cur(),
        v = Reflect.get(c, k);
      return typeof v === "function" && Array.isArray(c) ? v.bind(c) : v;
    },
    has: (_, k) => k in cur(),
    ownKeys: () => Reflect.ownKeys(cur()),
    getOwnPropertyDescriptor: (_, k) => Reflect.getOwnPropertyDescriptor(cur(), k),
  });
}
