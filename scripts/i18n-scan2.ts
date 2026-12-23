// Broader scan: English-looking string and template literals anywhere in UI code that aren't inside t()/tr().
import ts from "typescript";
import { readFileSync, globSync } from "node:fs";
const SKIP_PROPS = new Set([
  "className",
  "key",
  "style",
  "id",
  "href",
  "type",
  "role",
  "src",
  "rel",
  "target",
  "k",
  "go",
  "kind",
  "mode",
  "fill",
  "stroke",
  "d",
  "viewBox",
]);
const files = globSync(process.argv[2] ?? "src/ui/**/*.tsx").filter((f) => !f.includes(".test."));
const out: string[] = [];
for (const f of files) {
  const src = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const skip = (node: ts.Node) => {
    for (let p = node.parent; p; p = p.parent) {
      if (
        ts.isCallExpression(p) &&
        /^(t|tr|en|console\.\w+|act|send|go|setTab|querySelector|matchMedia|getItem|setItem)$/.test(
          p.expression.getText().replace(/^.*\./, (m) => m),
        )
      )
        return true;
      if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) return true;
      if (ts.isJsxAttribute(p) && SKIP_PROPS.has(p.name.getText())) return true;
      if (ts.isPropertyAssignment(p) && /^(t|k|id|key|go|tab|kind|type|cat|act|action|mode|icon|ic|color|c|cls)$/.test(p.name.getText()))
        return true;
      if (ts.isBinaryExpression(p) && /===|!==|==/.test(p.operatorToken.getText())) return true;
      if (ts.isCaseClause(p)) return true;
    }
    return false;
  };
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      const txt = ts.isTemplateExpression(node)
        ? node.head.text + node.templateSpans.map((s) => " X " + s.literal.text).join("")
        : (node as ts.StringLiteral).text;
      if (
        /[A-Za-z]{3,}/.test(txt) &&
        /(^|[\s(])[A-Z][a-z]+|[a-z]{3,} [a-z]{2,}/.test(txt) &&
        !/^[\w.-]+\.(tsx?|css|json|png)$/.test(txt) &&
        !skip(node)
      ) {
        const { line } = src.getLineAndCharacterOfPosition(node.getStart());
        out.push(`${f}:${line + 1}\t${node.getText().slice(0, 90)}`);
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
}
console.log(out.join("\n"));
console.log("total", out.length);
