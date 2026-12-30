// [#321] Writes dzygar/game/src/state.rs: the whole GameState as Rust types, generated from src/engine/types.ts so the
// two can't drift apart while the engine is ported. Usage: node scripts/rustState.cjs
const ts = require("typescript"),
  fs = require("node:fs"),
  path = require("node:path");
const root = path.join(__dirname, "..");
const cfg = ts.getParsedCommandLineOfConfigFile(
  path.join(root, "tsconfig.json"),
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} },
);
const program = ts.createProgram(cfg.fileNames, cfg.options),
  ck = program.getTypeChecker(),
  F = ts.TypeFlags;
const file = program.getSourceFile(path.join(root, "src/engine/types.ts"));
const game = ck.getDeclaredTypeOfSymbol(ck.getExportsOfModule(ck.getSymbolAtLocation(file)).find((x) => x.name === "GameState"));

const names = new Map(), // type id → Rust name
  used = new Set(["Num", "Map", "Json", "FeedText"]),
  out = [];
const pascal = (s) => s.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, _a, c) => c.toUpperCase());
const KEYWORDS = new Set(
  "as break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await box final macro override priv typeof unsized virtual yield try gen abstract become do".split(
    " ",
  ),
);
const field = (s) => {
  let r = s
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
  if (/^[0-9]/.test(r) || r === "") r = "n" + r;
  return KEYWORDS.has(r) ? r + "_" : r;
};
const isNull = (t) => (t.flags & F.Union ? t.types.some((x) => x.flags & F.Null) : !!(t.flags & F.Null));
const isUndef = (t) => (t.flags & F.Union ? t.types.some((x) => x.flags & F.Undefined) : !!(t.flags & F.Undefined));
const ownName = (t) => {
  const n = t.aliasSymbol?.name ?? t.symbol?.name;
  return n && !n.startsWith("__") && !["Pick", "Omit", "Partial", "Record", "Required"].includes(n) ? n : null;
};
function claim(want) {
  let n = pascal(want),
    i = 2;
  while (used.has(n)) n = pascal(want) + i++;
  used.add(n);
  return n;
}
/** Fields of one object type, or of a union of object types merged (a field missing from any member becomes optional). */
function struct(name, members) {
  const props = new Map();
  for (const m of members)
    for (const p of ck.getPropertiesOfType(m)) {
      const t = ck.getTypeOfSymbol(p),
        e = props.get(p.name) ?? { types: [], opt: false, count: 0 };
      e.types.push(t);
      e.count++;
      e.opt ||= !!(p.flags & ts.SymbolFlags.Optional) || isUndef(t);
      props.set(p.name, e);
    }
  const lines = [];
  for (const [k, e] of props) {
    const opt = e.opt || e.count < members.length,
      nul = e.types.some(isNull),
      kinds = [...new Set(e.types.map((t) => rust(t, `${name} ${k}`)))],
      inner = kinds.length === 1 ? kinds[0] : "Json",
      f = field(k);
    const attrs = [];
    if (f !== k) attrs.push(`rename = ${JSON.stringify(k)}`);
    let ty = inner;
    if (nul && opt) {
      ty = `Option<Option<${inner}>>`;
      attrs.push("default", 'skip_serializing_if = "Option::is_none"', 'deserialize_with = "present"');
    } else if (opt) {
      ty = `Option<${inner}>`;
      attrs.push("default", 'skip_serializing_if = "Option::is_none"');
    } else if (nul) ty = `Option<${inner}>`;
    lines.push(`${attrs.length ? `    #[serde(${attrs.join(", ")})]\n` : ""}    pub ${f}: ${ty},`);
  }
  out.push(`#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]\npub struct ${name} {\n${lines.join("\n")}\n}\n`);
}
function rust(t, at) {
  if (t.flags & F.Union) {
    const m = t.types.filter((x) => !(x.flags & (F.Undefined | F.Null)));
    if (m.every((x) => x.flags & F.StringLike)) return "String";
    if (m.every((x) => x.flags & F.BooleanLike)) return "bool";
    if (m.every((x) => x.flags & F.NumberLike)) return "Num";
    if (m.length === 1) return rust(m[0], at);
    // a text the game keeps: a message to translate, or (in older games) a finished sentence
    if (m.length === 2 && m.some((x) => x.flags & F.StringLike) && m.some((x) => ownName(x) === "FeedMessage")) return "FeedText";
    // player actions stay as JSON until the actions themselves are ported
    if (t.aliasSymbol?.name === "Action" || m.length > 50) return "Json";
    if (m.every((x) => x.flags & F.Object && !ck.isArrayType(x) && !ck.isTupleType(x))) {
      const key = m.map((x) => x.id).join();
      if (!names.has(key)) {
        names.set(key, claim(t.aliasSymbol?.name ?? at));
        struct(names.get(key), m);
      }
      return names.get(key);
    }
    return "Json";
  }
  if (t.flags & F.StringLike) return "String";
  if (t.flags & F.NumberLike) return "Num";
  if (t.flags & F.BooleanLike) return "bool";
  if (t.flags & (F.Any | F.Unknown | F.Null)) return "Json";
  if (ck.isTupleType(t)) {
    const parts = ck
      .getTypeArguments(t)
      .map((x, i) => (isNull(x) || isUndef(x) ? `Option<${rust(x, `${at} ${i}`)}>` : rust(x, `${at} ${i}`)));
    return new Set(parts).size === 1 ? `[${parts[0]}; ${parts.length}]` : `(${parts.join(", ")},)`;
  }
  if (ck.isArrayType(t)) return `Vec<${rust(ck.getTypeArguments(t)[0], at.replace(/s$/, ""))}>`;
  // shares by kind of task: their order decides the order of the tasks
  if (t.aliasSymbol?.name === "Partial" && / mix$/.test(at)) return "Map<Num>";
  const index = ck.getIndexInfosOfType(t);
  if (index.length) return `Map<${rust(index[0].type, at)}>`;
  if (!names.has(t.id)) {
    names.set(t.id, claim(ownName(t) ?? at));
    struct(names.get(t.id), [t]);
  }
  return names.get(t.id);
}
const top = rust(game, "GameState");
const to = path.join(root, "dzygar/game/src/state.rs"),
  text = `// Generated by scripts/rustState.cjs from src/engine/types.ts. Don't edit: change the types and run it again.\nuse serde::{Deserialize, Serialize};\n\nuse crate::feed::FeedText;\nuse crate::json::{Json, Map, Num, present};\n\n${out.join("\n")}`;
if (process.argv.includes("--check")) {
  if (fs.readFileSync(to, "utf8") !== text) {
    console.error("The Rust types are older than src/engine/types.ts: run node scripts/rustState.cjs");
    process.exit(1);
  }
} else fs.writeFileSync(to, text);
console.log(`${top}: ${out.length} types`);
