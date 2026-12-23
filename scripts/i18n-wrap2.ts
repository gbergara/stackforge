// [M139] Second i18n pass over UI code: English string and template literals the first pass left (data tables at
// module level, texts built with `${}` in components). Module-level tables become perLang(() => …) so they follow a
// language switch; literals inside functions become tr("… {{x}} …", { x }). Run: npx vite-node scripts/i18n-wrap2.ts <files>
import ts from "typescript";
import { readFileSync, writeFileSync, globSync } from "node:fs";
import { relative, dirname } from "node:path";
const TEXTPROPS = new Set(["title", "placeholder", "aria-label", "label", "alt", "tip", "hint", "sub", "note", "desc", "txt", "help"]);
const SKIP_KEYS =
  /^(t|k|id|key|go|tab|tabs|kind|type|cat|act|action|mode|icon|ic|color|c|cls|className|style|role|duty|track|seat|area|code|cc|ex|unit|fmt|href|src|path|ticker|city|country|brand|model|ref|vb|d)$/;
const CSS =
  /^(btn|row|small|mute|dim|tiny|num|good|bad|warn|ghost|primary|sm|r|between|stack|card|pill|ell|grid|wrap|center|big|danger|info|kpi|kpis|sel|on|off|end|start|link|linkbtn|bar|seg|chip|tag|r|ok|hot|cold|neutral|accent|strong|grow|nowrap)$/;
const isCand = (txt: string) => {
  const t = txt.trim();
  if (!/[A-Za-z]{3,}/.test(t) || t.includes("{{") || /^(https?:|\/|\.|#|var\(|rgb|M\d|data:)/.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.every((w) => CSS.test(w) || /^[a-z]+-[a-z-]+$/.test(w))) return false;
  if (/^[a-z0-9_.:\/-]+$/.test(t)) return false; // ids, keys, paths
  if (/^[A-Z0-9_]+$/.test(t)) return false; // CONSTANTS, tickers
  return / [A-Za-z(€]/.test(t) || /^[A-Z][a-z]{2,}/.test(t);
};
const files = process.argv
  .slice(2)
  .flatMap((g) => globSync(g))
  .filter((f) => !f.includes(".test."));
let total = 0;
for (const f of files) {
  const text = readFileSync(f, "utf8");
  const src = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits: [number, number, string][] = [];
  let usedPerLang = false;
  const inFn = (n: ts.Node) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true;
    return false;
  };
  const skip = (node: ts.Node) => {
    let child: ts.Node = node;
    for (let p = node.parent; p; child = p, p = p.parent) {
      if (ts.isCallExpression(p)) {
        const callee = p.expression.getText();
        if (/(^|\.)(t|tr|perLang)$/.test(callee)) return true;
        if (p.arguments.includes(child as ts.Expression)) return true; // a direct argument: could be a key or id
      }
      if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isTypeNode(p) || ts.isLiteralTypeNode(p)) return true;
      if (ts.isJsxAttribute(p)) return !TEXTPROPS.has(p.name.getText());
      if (ts.isPropertyAssignment(p) && p.initializer === child && SKIP_KEYS.test(p.name.getText())) return true;
      if (ts.isPropertyAssignment(p) && p.name === child) return true;
      if (ts.isBinaryExpression(p) && /^(===|!==|==|!=|in)$/.test(p.operatorToken.getText())) return true;
      if (ts.isCaseClause(p) || ts.isElementAccessExpression(p) || ts.isComputedPropertyName(p)) return true;
      if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.PlusToken) return true; // glued pieces: leave for review
    }
    return false;
  };
  const params = (e: ts.TemplateExpression) => {
    const names = new Set<string>();
    const o: [string, string][] = [];
    let key = e.head.text;
    e.templateSpans.forEach((sp, i) => {
      const x = sp.expression;
      let n = ts.isIdentifier(x) ? x.text : ts.isPropertyAccessExpression(x) ? x.name.text : `v${i}`;
      if (names.has(n) || !/^\w+$/.test(n)) n = `v${i}`;
      names.add(n);
      o.push([n, x.getText()]);
      key += `{{${n}}}` + sp.literal.text;
    });
    return { key, args: o.map(([n, x]) => (n === x ? n : `${n}: ${x}`)).join(", ") };
  };
  const wrap0 = (node: ts.Node) => {
    if (ts.isTemplateExpression(node)) {
      const { key, args } = params(node);
      return `tr(${JSON.stringify(key)}, { ${args} })`;
    }
    return `tr(${JSON.stringify((node as ts.StringLiteral).text)})`;
  };
  // a JSX attribute's string needs braces once it's an expression
  const wrap = (node: ts.Node) => (ts.isJsxAttribute(node.parent) ? `{${wrap0(node)}}` : wrap0(node));
  // literals inside a module-level table, or inside functions
  const cands = (root: ts.Node, out: ts.Node[]) => {
    const v = (n: ts.Node) => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
        const txt = ts.isTemplateExpression(n)
          ? n.head.text + n.templateSpans.map((s) => " x " + s.literal.text).join("")
          : (n as ts.StringLiteral).text;
        if (isCand(txt) && !skip(n) && !(ts.isJsxAttribute(n.parent) && !TEXTPROPS.has(n.parent.name.getText()))) {
          out.push(n);
          return;
        } // outermost only: no nested edits
        if (!ts.isTemplateExpression(n)) return;
      }
      if (ts.isJsxText(n)) return;
      ts.forEachChild(n, v);
    };
    v(root);
  };
  for (const st of src.statements) {
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!d.initializer) continue;
        let init: ts.Expression = d.initializer;
        while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) init = init.expression;
        if (ts.isObjectLiteralExpression(init) || ts.isArrayLiteralExpression(init)) {
          const out: ts.Node[] = [];
          cands(d.initializer, out);
          const top = out.filter((n) => !inFn(n)),
            inner = out.filter((n) => inFn(n));
          if (top.length) {
            usedPerLang = true;
            // rebuild the initializer text with the literals wrapped
            let body = d.initializer.getText();
            const base = d.initializer.getStart();
            for (const n of [...out].sort((a, b) => b.getStart() - a.getStart()))
              body = body.slice(0, n.getStart() - base) + wrap(n) + body.slice(n.getEnd() - base);
            edits.push([d.initializer.getStart(), d.initializer.getEnd(), `perLang(() => (${body}))`]);
            total += out.length;
          } else
            for (const n of inner) {
              edits.push([n.getStart(), n.getEnd(), wrap(n)]);
              total++;
            }
          continue;
        }
        const out: ts.Node[] = [];
        cands(d.initializer, out);
        for (const n of out.filter(inFn)) {
          edits.push([n.getStart(), n.getEnd(), wrap(n)]);
          total++;
        }
      }
    } else {
      const out: ts.Node[] = [];
      cands(st, out);
      for (const n of out.filter(inFn)) {
        edits.push([n.getStart(), n.getEnd(), wrap(n)]);
        total++;
      }
    }
  }
  if (!edits.length) continue;
  let s = text;
  for (const [a, b, r] of edits.sort((x, y) => y[0] - x[0])) s = s.slice(0, a) + r + s.slice(b);
  let rel = relative(dirname(f), "src/i18n");
  if (!rel.startsWith(".")) rel = "./" + rel;
  const m = s.match(/import \{([^}]*)\} from "([./]+i18n)";/);
  const need = ["tr", ...(usedPerLang ? ["perLang"] : [])];
  if (m) {
    const have = m[1]
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const add = need.filter((x) => !have.includes(x));
    if (add.length) s = s.replace(m[0], `import { ${[...have, ...add].join(", ")} } from "${m[2]}";`);
  } else s = `import { ${need.join(", ")} } from "${rel}";\n` + s;
  writeFileSync(f, s);
  console.log(edits.length, f);
}
console.log("wrapped", total);
