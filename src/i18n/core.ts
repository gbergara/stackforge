// [M139] The translation core, with no UI code, so the engine can translate its messages too.
// Languages: i18next with the English text as the key (the gettext convention), so a string that isn't translated
// yet simply shows in English. The locale JSON files are loaded through ./resources (main thread and tests) or
// registered from the locale bundle the worker client sends with the language (#345), so the inline worker does
// not carry a second copy of every language file.
import i18next from "i18next";
import { hashKey } from "./hash";

/** [M138] One language file in ./locales (English text → translation), with its name and flag under "_lang". */
export type LocaleFile = {
  _lang: { name: string; flag: string; locale?: string };
  /** [#363] Build-only: FNV-1a seed when the table's keys are hashed. */
  _seed?: number;
} & Record<string, unknown>;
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
  phrases.clear();
  if (id === "en") return;
  const existed = id in LOCALE_DATA;
  LOCALE_DATA[id] = data;
  if (!existed) LANGS.push({ id, flag: data._lang.flag, name: data._lang.name });
  const { _lang, _seed, ...tx } = data;
  void _lang;
  void _seed;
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
/** [#146] Show a text kept in English by the engine (a table's label or note) in the player's language; nothing stays nothing. */
export const tx = <T extends string | null | undefined>(v: T): T => (v ? (figures(phrase(v)) as T) : v);
/** [#365] Marks a text the game keeps in English, so it gets a translation; it's shown with tx(). */
export const kept = (k: string) => k;
/** [#365] English sentences the game keeps with values already filled in ("Books and tutorials for Ana"), as
 *  {{placeholder}} patterns. A placeholder whose name starts with x holds text to translate as well. */
type Pattern = { key: string; re: RegExp; names: string[]; lit: string };
const PATTERNS: Pattern[] = [];
/** what some placeholders stand for: a role may have commas in it, and square metres are a number */
const GROUPS: Record<string, string> = { role: "(.+)", m2: "([\\d.,]+)" };
export function keepPatterns(keys: string[]) {
  for (const key of keys) {
    const parts = key.split(/\{\{(\w+)\}\}/),
      lits = parts.filter((_, i) => i % 2 === 0),
      esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    PATTERNS.push({
      key,
      names: parts.filter((_, i) => i % 2 === 1),
      re: new RegExp(`^${parts.map((x, i) => (i % 2 ? (GROUPS[x] ?? "(.+?)") : esc(x))).join("")}$`, "s"),
      lit: lits.reduce((a, b) => (b.length > a.length ? b : a), ""),
    });
  }
  // on a tie, the most specific sentence wins
  const size = (p: Pattern) => p.key.replace(/\{\{\w+\}\}/g, "").length;
  PATTERNS.sort((a, b) => size(b) - size(a));
  phrases.clear();
}
/** a text in the player's language, and how many of its letters no translation explained */
type Phrase = { out: string; left: number };
const phrases = new Map<string, Phrase>();
const phrase = (v: string) => (i18next.language === "en" ? v : explain(v).out);
/** A kept English text in the player's language: word for word, by its sentence pattern, or part by part around " · ". */
function explain(v: string): Phrase {
  const k = `${i18next.language}\n${v}`,
    hit = phrases.get(k);
  if (hit) return hit;
  const x = explained(v);
  if (phrases.size > 20000) phrases.clear();
  phrases.set(k, x);
  return x;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** An English month-day date written the way the language writes it; an impossible date ("Sep 31") stays as it is. */
function showDate(text: string, month: string, day: string, year?: string) {
  const m = MONTHS.indexOf(month),
    d = new Date(Date.UTC(year ? Number(year) : 2000, m, Number(day)));
  if (d.getUTCMonth() !== m || d.getUTCDate() !== Number(day)) return text;
  return new Intl.DateTimeFormat(locale(), { day: "2-digit", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" }).format(
    d,
  );
}
/** [#363] A key as stored in the locale table: hashed in the build, as English in unbuilt tests. */
function keyOf(k: string, l: Lang): string {
  const seed = LOCALE_DATA[l]?._seed;
  return typeof seed === "number" ? String(hashKey(k, seed)) : k;
}
function translateTo(l: Lang, k: string, o?: Record<string, unknown>): string {
  const seed = LOCALE_DATA[l]?._seed;
  if (typeof seed !== "number") return i18next.t(k, o) as string;
  const hash = String(hashKey(k, seed)),
    out = i18next.t(hash, o) as string;
  // a missing translation still shows the interpolated English key, never its hash
  return out === hash ? (i18next.t(k, { ...o, lng: "en" }) as string) : out;
}
function explained(v: string): Phrase {
  const has = (k: string) => i18next.exists(keyOf(k, i18next.language), { lng: i18next.language, fallbackLng: false }),
    raw = (k: string, o?: Record<string, string>) => translateTo(i18next.language, k, o);
  if (!v.trim()) return { out: v, left: 0 };
  if (has(v)) return { out: raw(v), left: 0 };
  if (COUNTRY[v]) return { out: region(COUNTRY[v]) ?? v, left: 0 };
  // a date kept in English ("Jan 05, 1996")
  const fullDate = /^([A-Z][a-z]{2}) (\d\d), (\d{4})$/.exec(v);
  if (fullDate) {
    const out = showDate(v, fullDate[1], fullDate[2], fullDate[3]);
    if (out !== v) return { out, left: 0 };
  }
  const cap = v[0].toUpperCase() + v.slice(1);
  if (cap !== v && has(cap)) {
    const x = raw(cap); // the same text in the middle of a sentence
    return { out: x[0].toLowerCase() + x.slice(1), left: 0 };
  }
  // several patterns can match ("Deposit (25%): Ana's website…"): the one that leaves the least English unexplained
  let best: Phrase = { out: v, left: v.length };
  const parts = v.includes(" · ") ? v.split(" · ").map(explain) : [];
  if (parts.length) best = { out: parts.map((x) => x.out).join(" · "), left: parts.reduce((a, x) => a + x.left, 0) };
  // a list whose parts are all known texts ("reviews, support")
  const items = v.includes(", ") ? v.split(", ").map(explain) : [];
  if (items.length && items.every((x) => !x.left)) return { out: items.map((x) => x.out).join(", "), left: 0 };
  for (const p of PATTERNS) {
    if (!v.includes(p.lit)) continue;
    const m = p.re.exec(v);
    if (!m) continue;
    const vs = p.names.map((n, i) => (n[0] === "x" ? explain(m[i + 1]) : { out: figures(m[i + 1]), left: m[i + 1].length })),
      left = vs.reduce((a, x) => a + x.left, 0);
    // straight to i18next: tr() would translate the values once more
    if (left < best.left) best = { out: raw(p.key, Object.fromEntries(p.names.map((n, i) => [n, vs[i].out]))), left };
  }
  return best;
}
/** A value inside a message: a phrase is translated, a name (starts with a capital, one word) stays as it is. */
export const phraseIn = (v: string) => figures(/ |^[a-z]|^You$/.test(v) || COUNTRY[v] ? phrase(v) : v);
/** [#321, #387] The rules on Dzygar write amounts and dates in English inside a message ("€1,650", "€1.2M", "12,000", "1.5M", "Jan 05"):
 *  shown the way the player's language writes them. */
export function figures(v: string): string {
  if (i18next.language === "en" || !/\d/.test(v)) return v;
  const show = (n: string) => {
    const digits = n.split(".")[1]?.length ?? 0;
    return new Intl.NumberFormat(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(+n.replaceAll(",", ""));
  };
  const euros = new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR" }).formatToParts(1),
    first = euros[0].type === "currency";
  return v
    .replace(/€(\d[\d,]*(?:\.\d+)?)([kMB]?)(?![\w.]*[A-Za-z])/g, (_, n, unit) =>
      first ? `€${show(n)}${unit}` : `${show(n)}\u00a0${unit}€`,
    )
    .replace(/(?<![\d.,])[1-9]\d{0,2}(,\d{3})+(?![\d,])/g, show)
    .replace(/^\d+\.\d(?=M$)/, show)
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d\d)(?:, (\d{4}))?\b/g, showDate);
}
/** The values of a message, with the texts among them translated. */
function vals(o?: Record<string, unknown>) {
  if (!o || i18next.language === "en" || o.lng) return o;
  let out = o;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== "string") continue;
    const x = phraseIn(v);
    if (x !== v) out = { ...out, [k]: x };
  }
  return out;
}
/** [#365] Country names in English, by code: shown with the browser's own region names. */
const COUNTRY: Record<string, string> = Object.create(null);
export function keepCountries(names: Record<string, string>) {
  for (const [cc, n] of Object.entries(names)) COUNTRY[n] = cc;
}
let regions: Intl.DisplayNames | null = null,
  regionsLang = "";
export function region(cc: string): string | undefined {
  try {
    const l = locale();
    if (regionsLang !== l) {
      regions = new Intl.DisplayNames([l], { type: "region" });
      regionsLang = l;
    }
    return regions!.of(cc);
  } catch {
    return undefined;
  }
}
/** [#146] For the Spanish sweep (e2e/es.html): whether this English text has a different translation in `l`. */
export function translates(text: string, l: Lang = lang()): boolean {
  const data = LOCALE_DATA[l];
  if (!data || l === "en") return false;
  const key = keyOf(text, l),
    translated = i18next.getResource(l, "translation", key);
  return typeof translated === "string" && translated !== text;
}
/** Translate outside React (re-rendered by the component that calls useLang). */
export const t = (k: string, o?: Record<string, unknown>) => {
  const l = typeof o?.lng === "string" ? o.lng : i18next.language,
    out = translateTo(l, k, vals(o));
  return i18next.language !== "en" && o?.lng !== "en" ? figures(out) : out;
};
/** the same as t(), under a name no local variable uses; scripts/i18n-keys.ts looks for both */
export const tr: (k: string, o?: Record<string, unknown>) => string = t;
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
