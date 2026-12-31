import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
// Headless playthrough with a simple policy, printing a yearly report. Usage: npm run sim -- [seed] [years]
import { newGame, fmt$, dateStr, type GameState } from "../src/engine";
import { veteran } from "../src/engine/state";
import { gigPayFor, offerEta, teamMeetsBar } from "../src/engine/contracts";
import { insights } from "../src/engine/insights";

const seed = +(process.argv[2] || 1),
  years = +(process.argv[3] || 4);
const s: GameState = process.argv[4] === "fresh" ? newGame(seed) : veteran(newGame(seed));
if (s.people[0].gear.pc === "nopc") act(s, { t: "buyUsed", id: "pbp75" }); // [M128] first buy a (used) computer
const log = (m: string) => console.log(`${dateStr(s)}  ${m}`);
let built = false;
for (let d = 0; d < years * 365; d++) {
  // policy: take the best-paying gig we can do; start a product after €4k; register after 3 gigs; hire as income allows
  if (!s.employment && s.contracts.length === 0) {
    const ok = s.offers
      .filter((o) => o.kind === "gig" && teamMeetsBar(s, "t0", o).ok && offerEta(s, o, "t0", built ? 0.7 : 1) <= o.dl)
      .sort((a, b) => gigPayFor(s, b) / b.d - gigPayFor(s, a) / a.d)[0];
    if (ok)
      log(`take gig ${ok.title} ${fmt$(gigPayFor(s, ok))} ${act(s, { t: "takeOffer", id: ok.id, team: "t0", share: built ? 0.7 : 1 })}`);
  }
  if (!built && (s.company ? s.cash : s.savings) > 4000) {
    act(s, {
      t: "newProduct",
      name: "Ledgerly",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing", "Reports"],
      team: "t0",
    });
    built = true;
    log("start product");
  }
  if (!s.company && s.gigsDone >= 3 && s.savings > 1500) {
    registerNow(s, "Simco", "llc");
    act(s, { t: "bank" });
    log("registered");
  }
  const p = s.products[0];
  if (p?.stage === "beta" && s.day - (p.betaDay ?? 0) > 45) {
    act(s, { t: "launch", id: p.id });
    log("launched");
  }
  if (s.jobOffer) log(`JOB OFFER from ${s.jobOffer.client} ${fmt$(s.jobOffer.salary)} → declined`), act(s, { t: "declineJob" });
  tick(s);
  if (s.day % 182 === 0) {
    log(`cash ${fmt$(s.cash)} rep ${s.rep.toFixed(0)} gigs ${s.gigsDone} people ${s.people.length} code ${s.people[0].sk[0].toFixed(1)}`);
    for (const q of s.products)
      log(
        `  ${q.name} ${q.stage} v${q.ver.join(".")} users ${Math.round(q.users)} mrr ${q.mrr} ★${q.rating} bugs ${q.bugs.toFixed(0)} latent ${q.latent.toFixed(0)} debt ${q.debt.toFixed(0)} feats ${q.features.filter((f) => f.status === "done").length} req ${q.features.filter((f) => f.origin === "request").length} backlog ${q.fx.backlog.toFixed(0)}`,
      );
    log("  me: " + s.people[0].activities.map((a) => `${a.label} ${Math.round(a.share * 100)}%`).join(" | "));
    for (const i of insights(s)) log(`  ! ${i.title}`);
  }
}
