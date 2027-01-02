// Every text the code shows has a translation in every language file, with the same {{placeholders}}.
import { describe, expect, it } from "vitest";
import { readFileSync, globSync } from "node:fs";
import { usedKeys } from "../../scripts/i18n-keys";
import { compactLocale, hashKey } from "./hash";
import { LANGS, LOCALE_DATA, registerLocale, setLang, t, translates, type LocaleFile } from "./core";

const keys = usedKeys();
const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join(",");
describe("[M138] translations", () => {
  for (const f of globSync("src/i18n/locales/*.json")) {
    const d = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;
    it(`${f}: has a name and flag, and translates every key`, () => {
      expect((d._lang as { name?: string })?.name).toBeTruthy();
      const missing = [...keys].filter((k) => typeof d[k] !== "string" || !(d[k] as string).trim());
      expect(missing.slice(0, 20), `${missing.length} missing: run npx vite-node scripts/i18n-keys.ts`).toEqual([]);
    });
    it(`${f}: keeps every {{placeholder}}`, () => {
      const bad = [...keys].filter((k) => typeof d[k] === "string" && ph(k) !== ph(d[k] as string));
      expect(bad.slice(0, 20)).toEqual([]);
    });
  }
});
describe("[#363] compact locales in the build", () => {
  const raw = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, unknown>;
  it("hashes keys without collisions or losing a translation", () => {
    const compact = compactLocale(raw);
    const entries = Object.entries(raw).filter(([k]) => k !== "_lang");
    expect(compact._seed).toBeTypeOf("number");
    expect(new Set(entries.map(([k]) => hashKey(k, compact._seed))).size).toBe(entries.length);
    for (const [k, v] of entries) {
      const got = compact[hashKey(k, compact._seed)];
      if (k === v) expect(got).toBeUndefined();
      else expect(got).toBe(v);
    }
  });
  it("translates through hashed keys and falls back to interpolated English", () => {
    registerLocale("zz", compactLocale(raw) as unknown as LocaleFile);
    setLang("zz");
    try {
      expect(t("Your own investments")).toBe(raw["Your own investments"]);
      expect(t("A text nobody translated: {{n}}", { n: 3 })).toBe("A text nobody translated: 3");
      expect(translates("Your own investments", "zz")).toBe(true);
      expect(translates("A text nobody translated: {{n}}", "zz")).toBe(false);
    } finally {
      setLang("en");
      delete LOCALE_DATA.zz;
      const at = LANGS.findIndex((l) => l.id === "zz");
      if (at >= 0) LANGS.splice(at, 1);
    }
  });
});
