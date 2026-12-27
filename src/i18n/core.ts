// [M139] The translation core, with no UI code, so the engine can translate its messages too.
// Languages: i18next with the English text as the key (the gettext convention), so a string that isn't translated
// yet simply shows in English. The locale JSON files are loaded through ./resources (main thread and tests) or
// registered from the locale bundle the worker client sends with the language (#345), so the inline worker does
// not carry a second copy of every language file.
import i18next from "i18next";

/** [M138] One language file in ./locales (English text → translation), with its name and flag under "_lang". */
export type LocaleFile = { _lang: { name: string; flag: string; locale?: string } } & Record<string, unknown>;
/** Registered locale files by id; filled by ./resources or by registerLocale() in the worker. */
export const LOCALE_DATA: Record<string, LocaleFile> = {};
export const LANGS = [{ id: "en", flag: "🇬🇧", name: "English" }];
export type Lang = string;
const KEY = "sf.lang";

void i18next.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  keySeparator: false,
  nsSeparator: false, // keys are whole English sentences, with dots and colons in them
  interpolation: { escapeValue: false }, // React escapes already
  returnEmptyString: false,
});

/** Add one language's table to i18next and the language picker. Safe to call more than once. */
export function registerLocale(id: string, data: LocaleFile) {
  if (id === "en") return;
  const existed = id in LOCALE_DATA;
  LOCALE_DATA[id] = data;
  if (!existed) LANGS.push({ id, flag: data._lang.flag, name: data._lang.name });
  const { _lang, ...tx } = data;
  void _lang;
  i18next.addResourceBundle(id, "translation", tx, true, true);
}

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
/** Apply the stored/system language once the locale files are registered. */
export function initLang() {
  const l = initial();
  if (l !== i18next.language) void i18next.changeLanguage(l);
  if (typeof document !== "undefined") document.documentElement.lang = l; // WCAG 3.1.1: the page says its language
}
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
/** The raw locale file for a language, sent to the simulation worker with init/lang messages. */
export const localeBundle = (l: Lang) => LOCALE_DATA[l];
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
  (LOCALE_DATA[i18next.language]?._lang.locale as string | undefined) ?? (i18next.language === "en" ? "en-GB" : i18next.language);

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
