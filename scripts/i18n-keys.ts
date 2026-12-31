// Every translation key used in the code (first argument of t()/tr()/feedMsg()), and what each locale file is missing.
//   npx vite-node scripts/i18n-keys.ts            → counts per language
//   npx vite-node scripts/i18n-keys.ts es out.json → writes es's missing keys (English → "") to translate
import ts from "typescript";
import { readFileSync, writeFileSync, globSync } from "node:fs";
import { CATS, MODEL_HOW, MODELS } from "../src/engine/data/categories";
import { STACKS } from "../src/engine/data/tech";
import { BIG_CLIENTS, CLIENTS, GIG_KINDS, PROJECT_KINDS, gigTitles } from "../src/engine/data/gigs";
import * as GEAR_DATA from "../src/engine/data/gear";
import { COUNTRIES } from "../src/engine/data/countries";
import { WORLD } from "../src/engine/data/world";
import { KEPT, KEPT_EXACT } from "../src/i18n/kept";
import { INDUSTRY } from "../src/engine/data/industries";
import { DOCS } from "../src/engine/docs";
import { splitRefs } from "../src/ui/refs";
/** [#365] severance law and its parts, by country: `add("Notice paid in lieu", …)` and the name of the law */
const SEV = /labour\.ts$|data\/world\.ts$/;
export function usedKeys(): Set<string> {
  const keys = new Set<string>([...KEPT, ...KEPT_EXACT]);
  for (const k of [...GIG_KINDS, ...PROJECT_KINDS]) {
    for (const x of gigTitles(k)) keys.add(x);
    keys.add(k.desc);
  }
  // game data shown with tx(): equipment, homes, countries, companies
  const notes = (o: unknown) => {
    if (Array.isArray(o)) o.forEach(notes);
    else if (o && typeof o === "object")
      for (const [k, v] of Object.entries(o))
        if (k === "note" && typeof v === "string" && v) keys.add(v);
        else notes(v);
  };
  notes(Object.values(GEAR_DATA));
  for (const c of Object.values(COUNTRIES)) for (const y of [1996, 2002, 2008, 2014, 2024]) for (const n of c.notes(y)) if (n) keys.add(n);
  for (const w of WORLD) for (const y of [1996, 2002, 2008, 2014, 2024]) for (const n of w.notes?.(y) ?? []) if (n) keys.add(n);
  for (const [c] of [...CLIENTS, ...BIG_CLIENTS]) keys.add(c);
  // catalogue labels shown through tx()/tr() with dynamic keys
  for (const c of Object.values(CATS)) {
    keys.add(c.l);
    for (const x of [...c.features, ...c.requests]) keys.add(x);
    if (c.need) keys.add(c.need.msg);
  }
  for (const m of Object.values(MODELS)) {
    keys.add(m.l);
    keys.add(m.note);
  }
  for (const m of Object.values(MODEL_HOW)) {
    keys.add(m.good);
    keys.add(m.bad);
    for (const x of m.how) keys.add(x);
  }
  for (const opts of Object.values(STACKS))
    for (const o of opts) {
      if (o.l) keys.add(o.l);
      if (o.note) keys.add(o.note);
      if (o.short) keys.add(o.short);
    }
  for (const i of Object.values(INDUSTRY)) keys.add(i.l);
  // Engine entries are shown through tx()/tr() with dynamic keys
  for (const d of DOCS) {
    keys.add(d.grp);
    keys.add(d.name);
    keys.add(d.drives);
    keys.add(d.f);
    for (const [k, v] of d.p) {
      keys.add(k);
      if (typeof v === "string") keys.add(v);
    }
    for (const r of splitRefs(d.ref)) keys.add(r);
    for (const [l] of d.links ?? []) keys.add(l);
  }
  for (const f of globSync("src/**/*.{ts,tsx}").filter((f) => !f.includes(".test."))) {
    const sf = ts.createSourceFile(
      f,
      readFileSync(f, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const v = (n: ts.Node) => {
      if (
        ts.isCallExpression(n) &&
        (/^(t|tr|feedMsg|kept)$/.test(n.expression.getText()) || (n.expression.getText() === "add" && SEV.test(f)))
      ) {
        const a = n.arguments[0];
        if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) keys.add(a.text);
      }
      if (/engine\/holidays\.ts$/.test(f) && ts.isPropertyAssignment(n) && ts.isStringLiteral(n.initializer) && n.initializer.text)
        keys.add(n.initializer.text);
      // ledger lines ("Client work|Invoices"): both parts are shown
      if (/src\/engine\//.test(f) && ts.isStringLiteralLike(n)) {
        const m = /^([A-Z][A-Za-z &]+)\|([A-Z][^|\n]+[^|\s])$/.exec(n.text);
        if (m) for (const k of m.slice(1)) keys.add(k);
      }
      if (SEV.test(f) && ts.isStringLiteral(n) && / (?:[Ll]aw|Code|Act|CLT)\b/.test(n.text) && !ts.isImportDeclaration(n.parent))
        keys.add(n.text);
      ts.forEachChild(n, v);
    };
    v(sf);
  }
  for (const k of ruleTexts()) keys.add(k);
  return keys;
}
/** Short texts the rules pick with an `if` ("home", "years"), which can't be told apart from ids. */
const SHORT = [
  "a coworking space",
  "a real office",
  "business",
  "corporate tax return and annual accounts",
  "could be stronger",
  "hiring for it",
  "home",
  "is in the distress zone",
  "it stays live, with ops, support, sales and marketing as before",
  "people are",
  "person is",
  "personal",
  "the build pauses where it is",
  "year",
  "yearly income-tax return",
  "years",
  "your Finance team",
  "your decision",
];
/** The texts the rules write (dzygar/game/src): what goes into msg(), say(), is() or told(), and the ledger's two parts.
 *  A sentence chosen some other way counts when a language file has it; `npm run fuzz:rules` finds the ones none has. */
export function ruleTexts(): Set<string> {
  const out = new Set(SHORT),
    es = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
  for (const f of globSync("dzygar/game/src/**/*.rs")) {
    const src = readFileSync(f, "utf8")
      .split("#[cfg(test)]")[0]
      .replace(/^\s*\/\/.*$/gm, "");
    for (const m of src.matchAll(/"((?:[^"\\]|\\[\s\S])*)"/g)) {
      const k = m[1]
          .replace(/\\\n\s*/g, "")
          .replace(/\\n/g, "\n")
          .replace(/\\(["\\])/g, "$1"),
        ledger = /^([A-Z][A-Za-z &]+)\|([A-Z][^|\n{]+[^|\s{])$/.exec(k);
      if (ledger) for (const x of ledger.slice(1)) out.add(x);
      else if (
        /\b(msg|say|is|told)\(\s*$/.test(src.slice(Math.max(0, m.index - 60), m.index))
          ? /[a-z]{2}/i.test(k.replace(/\{\{.*?\}\}/g, ""))
          : / /.test(k) && k in es
      )
        out.add(k);
    }
  }
  return out;
}
if (process.argv[1]?.includes("vite-node") && !process.env.VITEST) {
  const keys = usedKeys(),
    [lang, out] = process.argv.slice(2);
  for (const f of globSync("src/i18n/locales/*.json")) {
    const id = f.replace(/^.*\/|\.json$/g, ""),
      d = JSON.parse(readFileSync(f, "utf8"));
    const miss = [...keys].filter((k) => !(k in d));
    console.log(`${id}: ${keys.size - miss.length}/${keys.size} translated, ${miss.length} missing`);
    if (id === lang && out) writeFileSync(out, JSON.stringify(Object.fromEntries(miss.map((k) => [k, ""])), null, 1));
  }
}
