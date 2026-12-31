import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
// Builds a sample state with a listed company and index funds, for screenshots of Finance → Markets.
import { writeFileSync } from "node:fs";
import { newGame, serialize } from "../src/engine";
import { listCompany, fundamental } from "../src/engine/market";
const s = newGame(5, undefined, "Ane", 1998);
act(s, { t: "buyUsed", id: "beige" });
registerNow(s, "Halfbyte Labs", "corp");
act(s, { t: "bank" });
for (let i = 0; i < 365 * 3; i++) {
  if (s.cash < 5000) s.cash = 20000;
  tick(s);
} // keep this sample company alive
s.cap = [
  { n: "You", pct: 52, color: "#a98bff" },
  { n: "Seedcamp", pct: 18, color: "#5ad49a" },
  { n: "Public shareholders", pct: 30, color: "#ff8f6b" },
];
s.cash = 40e6;
s.savings = 50000;
listCompany(s, 6e8, "ES");
act(s, { t: "investIndex", ex: "nasdaq", amt: 20000 });
for (let i = 0; i < 400; i++) {
  if (s.cash < 5e6) s.cash = 30e6;
  tick(s);
}
writeFileSync("shots/mkt-state.json", serialize(s));
console.log(
  "company",
  s.company?.name,
  s.feed
    .filter((f) => /wound up|insolvent/.test(f.title))
    .map((f) => f.day + " " + f.title)
    .join("; "),
  "day",
  s.day,
  "cash",
  Math.round(s.cash),
  "fund",
  fundamental(s),
  "price",
  s.stock?.price,
  s.stock?.hist.slice(0, 5),
  s.feed.filter((f) => f.title.startsWith("Results")).length,
  "results",
);
