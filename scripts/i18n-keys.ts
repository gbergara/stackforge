// Every translation key used in the code (first argument of t()/tr()/feedMsg()), and what each locale file is missing.
//   npx vite-node scripts/i18n-keys.ts            → counts per language
//   npx vite-node scripts/i18n-keys.ts es out.json → writes es's missing keys (English → "") to translate
import ts from "typescript";
import { readFileSync, writeFileSync, globSync } from "node:fs";
export function usedKeys(): Set<string> {
  const keys = new Set<string>();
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
