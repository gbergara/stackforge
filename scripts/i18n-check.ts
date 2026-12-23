// Finds tr()/t() values that are React elements (they can't go inside a translated string: they'd show [object Object]).
import ts from "typescript";
const host = ts.parseJsonConfigFileContent(ts.readConfigFile("tsconfig.json", ts.sys.readFile).config, ts.sys, ".");
const prog = ts.createProgram(host.fileNames, host.options),
  tc = prog.getTypeChecker();
for (const sf of prog.getSourceFiles()) {
  if (!sf.fileName.includes("/src/")) continue;
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && /^(t|tr)$/.test(n.expression.getText()) && n.arguments[1] && ts.isObjectLiteralExpression(n.arguments[1]))
      for (const p of n.arguments[1].properties) {
        const e = ts.isPropertyAssignment(p) ? p.initializer : ts.isShorthandPropertyAssignment(p) ? p.name : null;
        if (!e) continue;
        const ty = tc.typeToString(tc.getTypeAtLocation(e));
        if (/Element|ReactNode|ReactElement/.test(ty)) {
          const { line } = sf.getLineAndCharacterOfPosition(e.getStart());
          console.log(`${sf.fileName.split("/src/")[1]}:${line + 1}  ${e.getText().slice(0, 80)}  : ${ty}`);
        }
      }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
