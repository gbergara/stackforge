// Every translation key used in the code (first argument of t()/tr()/feedMsg()), and what each locale file is missing.
//   npx vite-node scripts/i18n-keys.ts            → counts per language
//   npx vite-node scripts/i18n-keys.ts es out.json → writes es's missing keys (English → "") to translate
import ts from "typescript";
import { readFileSync, writeFileSync, globSync } from "node:fs";
import { CATS, MODEL_HOW, MODELS } from "../src/engine/data/categories";
import { STACKS } from "../src/engine/data/tech";
import { INDUSTRY } from "../src/engine/data/industries";
import { DOCS } from "../src/engine/docs";
import { splitRefs } from "../src/ui/refs";
export function usedKeys(): Set<string> {
  const keys = new Set<string>();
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
      if (ts.isCallExpression(n) && /^(t|tr|feedMsg)$/.test(n.expression.getText())) {
        const a = n.arguments[0];
        if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) keys.add(a.text);
      }
      ts.forEachChild(n, v);
    };
    v(sf);
  }
  return keys;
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
