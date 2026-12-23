// Counts user-visible English strings not yet wrapped in t(): JSX text, text-like JSX attributes, and string /
// template literals passed as JSX children or to text props.
import ts from "typescript";
import { readFileSync } from "node:fs";
import { globSync } from "node:fs";
const TEXTPROPS = new Set([
  "title",
  "placeholder",
  "aria-label",
  "label",
  "l",
  "sub",
  "txt",
  "tip",
  "note",
  "hint",
  "alt",
  "name",
  "v",
  "help",
  "desc",
]);
const files = process.argv
  .slice(2)
  .flatMap((g) => globSync(g))
  .filter((f) => !f.includes(".test."));
let total = 0;
const per: Record<string, number> = {};
const isText = (s: string) => /[A-Za-z]{2,}/.test(s) && !/^[a-z0-9_.:#/-]+$/.test(s.trim()) && !/^(var\(|#|rgb|\d)/.test(s.trim());
for (const f of files) {
  const src = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let n = 0;
  const inT = (node: ts.Node) => {
    for (let p = node.parent; p; p = p.parent) if (ts.isCallExpression(p) && /^(t|tr)$/.test(p.expression.getText())) return true;
    return false;
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && isText(node.text)) n++;
    else if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      TEXTPROPS.has(node.name.getText()) &&
      isText(node.initializer.text)
    )
      n++;
    else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) &&
      !inT(node) &&
      isText(node.getText()) &&
      ts.isJsxExpression(node.parent)
    )
      n++;
    ts.forEachChild(node, visit);
  };
  visit(src);
  per[f] = n;
  total += n;
}
console.log(
  Object.entries(per)
    .filter(([, n]) => n)
    .sort((a, b) => b[1] - a[1])
    .map(([f, n]) => `${n}\t${f}`)
    .join("\n"),
);
console.log("total", total);
