// Codemod: wrap user-visible English in t() (react-i18next, English text as the key; gettext convention).
// Handles JSX text, text-like props, string/template children, ternary/|| branches in those places and [id, "Label"]
// tab tuples. Templates become t("… {{name}} …", { name: expr }). Run: npx vite-node scripts/i18n-wrap.ts <files…>
import ts from "typescript";
import { readFileSync, writeFileSync, globSync } from "node:fs";
import { relative, dirname } from "node:path";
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
  "help",
  "desc",
  "empty",
  "cta",
]);
const isText = (s: string) =>
  /[A-Za-z]{2,}/.test(s) &&
  !/^[a-z0-9_.:#/|-]+$/.test(s.trim()) &&
  !/^(var\(|#|rgb|\d+(px|%|em)|https?:)/.test(s.trim()) &&
  !/[{}<>]|^\s*$/.test(s) &&
  !/^[A-Z][A-Za-z]+\|/.test(s);
const ENGINE = process.env.ENGINE === "1";
const ENGINE_PROPS = new Set([
  "title",
  "body",
  "txt",
  "note",
  "why",
  "hint",
  "tip",
  "msg",
  "text",
  "desc",
  "reason",
  "detail",
  "advice",
  "fix",
  "what",
  "summary",
  "headline",
  "sub",
]);
/** engine text must read like a sentence or phrase (a space between words), so ids and keys stay as they are */
const sentence = (e: ts.Node) => / [A-Za-z(€]|[A-Za-z][.!?:]\s*$/.test(e.getText()) && !/^["'`][a-z0-9_-]+["'`]$/.test(e.getText());
const files = process.argv
  .slice(2)
  .flatMap((g) => globSync(g))
  .filter((f) => !f.includes(".test."));
let total = 0;
for (const f of files) {
  const code = readFileSync(f, "utf8");
  const src = ts.createSourceFile(f, code, ts.ScriptTarget.Latest, true, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits: [number, number, string][] = [];
  const inT = (node: ts.Node) => {
    for (let p = node.parent; p; p = p.parent) if (ts.isCallExpression(p) && /^(t|tr)$/.test(p.expression.getText())) return true;
    return false;
  };
  const q = (s: string) => JSON.stringify(s);
  /** a template literal → t("a {{x}} b", { x: expr }) */
  const tpl = (n: ts.TemplateExpression) => {
    let key = n.head.text;
    const params: string[] = [];
    const used = new Set<string>();
    n.templateSpans.forEach((sp, i) => {
      const e = sp.expression;
      let nm = (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : "") || `v${i}`;
      nm = nm.replace(/\W/g, "");
      if (!/^[A-Za-z_]/.test(nm) || used.has(nm)) nm = `v${i}`;
      used.add(nm);
      key += `{{${nm}}}` + sp.literal.text;
      params.push(nm === e.getText() ? nm : `${nm}: ${wrapInner(e)}`);
    });
    return `tr(${q(key)}, { ${params.join(", ")} })`;
  };
  /** inside a value position: text literals and ternary/|| branches get t() too; everything else stays as written */
  const wrapInner = (e: ts.Expression): string => {
    if ((ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && isText(e.text)) return `tr(${q(e.text)})`;
    if (ts.isTemplateExpression(e) && isText(e.head.text + e.templateSpans.map((s) => s.literal.text).join(""))) return tpl(e);
    if (ts.isConditionalExpression(e)) return `${e.condition.getText()} ? ${wrapInner(e.whenTrue)} : ${wrapInner(e.whenFalse)}`;
    if (ts.isParenthesizedExpression(e)) return `(${wrapInner(e.expression)})`;
    if (
      ts.isBinaryExpression(e) &&
      (e.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    )
      return `${e.kind === ts.SyntaxKind.BinaryExpression && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? e.left.getText() : wrapInner(e.left)} ${e.operatorToken.getText()} ${wrapInner(e.right)}`;
    return e.getText();
  };
  const changed = (e: ts.Expression) => wrapInner(e) !== e.getText();
  const visit = (node: ts.Node) => {
    if (inT(node)) return;
    // a run of JSX text and plain values inside one element becomes one sentence: "speed {{v0}}% of a new machine"
    if ((ts.isJsxElement(node) || ts.isJsxFragment(node)) && node.children.length) {
      const kids = [...node.children],
        hasJsx = (e: ts.Node): boolean => {
          let f = false;
          const w = (n: ts.Node) => {
            if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) f = true;
            else ts.forEachChild(n, w);
          };
          w(e);
          return f;
        };
      const plain = (k: ts.JsxChild) =>
        ts.isJsxText(k) ||
        (ts.isJsxExpression(k) && k.expression && !hasJsx(k.expression) && !ts.isCallExpression(k.expression)) ||
        (ts.isJsxExpression(k) &&
          k.expression &&
          ts.isCallExpression(k.expression) &&
          !/\.(map|filter|join)\(/.test(k.expression.getText()) &&
          !hasJsx(k.expression));
      let i = 0;
      while (i < kids.length) {
        if (!plain(kids[i])) {
          visit(kids[i]);
          i++;
          continue;
        }
        let j = i;
        while (j < kids.length && plain(kids[j])) j++;
        const run = kids.slice(i, j);
        const txt = run
          .filter(ts.isJsxText)
          .map((k) => k.text)
          .join("");
        if (isText(txt)) {
          let key = "",
            n = 0;
          const params: string[] = [],
            used = new Set<string>();
          for (const k of run) {
            if (ts.isJsxText(k)) key += k.text.replace(/\s*\n\s*/g, " ");
            else {
              const e = (k as ts.JsxExpression).expression!;
              if (ts.isStringLiteral(e) && /^\s*$/.test(e.text)) {
                key += e.text;
                continue;
              }
              let nm = (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : "") || `v${n}`;
              nm = nm.replace(/\W/g, "");
              if (!/^[A-Za-z_]/.test(nm) || used.has(nm)) nm = `v${n}`;
              used.add(nm);
              n++;
              key += `{{${nm}}}`;
              params.push(nm === e.getText() ? nm : `${nm}: ${wrapInner(e)}`);
            }
          }
          const lead = /^\s/.test(key) && !/^\s*\n/.test((run[0] as ts.JsxText).text ?? "") ? `{" "}` : "",
            trail =
              /\s$/.test(key) && !(ts.isJsxText(run[run.length - 1]) && /\n\s*$/.test((run[run.length - 1] as ts.JsxText).text))
                ? `{" "}`
                : "";
          key = key.trim();
          edits.push([
            run[0].getStart(),
            run[run.length - 1].getEnd(),
            `${lead}{tr(${q(key)}${params.length ? `, { ${params.join(", ")} }` : ""})}${trail}`,
          ]);
        } else run.forEach(visit);
        i = j;
      }
      if (ts.isJsxElement(node)) visit(node.openingElement);
      return;
    }
    if (ts.isJsxText(node) && isText(node.text)) {
      const raw = node.text,
        body = raw.replace(/\s*\n\s*/g, " ").trim();
      const lead = /^[ \t]+\S/.test(raw) && !/^\s*\n/.test(raw) ? `{" "}` : "",
        trail = /\S[ \t]+$/.test(raw) && !/\n\s*$/.test(raw) ? `{" "}` : "";
      const l2 = /^\s*\n/.test(raw) ? "" : lead,
        t2 = /\n\s*$/.test(raw) ? "" : trail;
      edits.push([node.getStart(), node.getEnd(), `${l2}{tr(${q(body)})}${t2}`]);
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer && TEXTPROPS.has(node.name.getText())) {
      const ini = node.initializer;
      if (ts.isStringLiteral(ini) && isText(ini.text)) {
        edits.push([ini.getStart(), ini.getEnd(), `{tr(${q(ini.text)})}`]);
        return;
      }
      if (ts.isJsxExpression(ini) && ini.expression && changed(ini.expression)) {
        edits.push([ini.expression.getStart(), ini.expression.getEnd(), wrapInner(ini.expression)]);
        return;
      }
    }
    if (
      (ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent)) ||
      (ts.isJsxExpression(node) && node.expression && ts.isJsxFragment(node.parent))
    ) {
      const e = (node as ts.JsxExpression).expression!;
      if (changed(e) && !ts.isCallExpression(e)) {
        edits.push([e.getStart(), e.getEnd(), wrapInner(e)]);
        return;
      }
    }
    // [M139] engine code (.ts): feed(s, kind, title, body) arguments, sentences a function returns, and text-like fields
    if (ENGINE) {
      if (ts.isCallExpression(node) && /^(feed|notify|mail|toast|warn)$/.test(node.expression.getText())) {
        node.arguments.forEach((a, i) => {
          if (i < 2 && node.expression.getText() === "feed") return;
          if (ts.isArrayLiteralExpression(a)) {
            // decision buttons: { label: "Not now", action }
            const w = (n: ts.Node) => {
              if (ts.isPropertyAssignment(n) && n.name.getText() === "label" && changed(n.initializer))
                edits.push([n.initializer.getStart(), n.initializer.getEnd(), wrapInner(n.initializer)]);
              else ts.forEachChild(n, w);
            };
            w(a);
            return;
          }
          if (changed(a) && sentence(a)) edits.push([a.getStart(), a.getEnd(), wrapInner(a)]);
        });
        return;
      }
      if (ts.isReturnStatement(node) && node.expression && changed(node.expression) && sentence(node.expression)) {
        edits.push([node.expression.getStart(), node.expression.getEnd(), wrapInner(node.expression)]);
        return;
      }
      if (
        ts.isPropertyAssignment(node) &&
        ENGINE_PROPS.has(node.name.getText()) &&
        changed(node.initializer) &&
        sentence(node.initializer)
      ) {
        edits.push([node.initializer.getStart(), node.initializer.getEnd(), wrapInner(node.initializer)]);
        return;
      }
    }
    // tab / option tuples: [["id", "Label"], …] inside JSX props
    if (
      ts.isArrayLiteralExpression(node) &&
      node.parent &&
      node.elements.length >= 2 &&
      ts.isStringLiteral(node.elements[0]) &&
      /^[a-z0-9_-]+$/i.test(node.elements[0].text) &&
      !isText(node.elements[0].text.replace(/[a-z]/g, "")) &&
      (ts.isStringLiteral(node.elements[1]) || ts.isTemplateExpression(node.elements[1])) &&
      ts.isArrayLiteralExpression(node.parent as ts.Node)
    ) {
      let inJsx = false;
      for (let p = node.parent; p; p = p.parent)
        if (ts.isJsxAttribute(p)) {
          inJsx = true;
          break;
        }
      const el = node.elements[1] as ts.Expression;
      if (inJsx && changed(el)) {
        edits.push([el.getStart(), el.getEnd(), wrapInner(el)]);
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  if (!edits.length) continue;
  edits.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [a, b, r] of edits) out = out.slice(0, a) + r + out.slice(b);
  if (!/import \{[^}]*\btr\b[^}]*\} from "[./]+i18n(\/core)?"/.test(out)) {
    let rel = relative(dirname(f), ENGINE ? "src/i18n/core" : "src/i18n");
    if (!rel.startsWith(".")) rel = "./" + rel;
    out = `import { tr } from "${rel}";\n` + out;
  }
  writeFileSync(f, out);
  total += edits.length;
  console.log(edits.length, f);
}
console.log("wrapped", total);
