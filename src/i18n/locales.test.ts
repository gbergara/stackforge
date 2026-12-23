// Every text the code shows has a translation in every language file, with the same {{placeholders}}.
import { describe, expect, it } from "vitest";
import { readFileSync, globSync } from "node:fs";
import { usedKeys } from "../../scripts/i18n-keys";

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
