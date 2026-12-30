import { tr } from "../i18n";
import { officeName } from "../engine/offices";
import type { FeedItem, GameState } from "../engine";

/** Where a message points: a screen, the tabs to open there, and for products which one. */
export function linkOf(s: GameState, f: FeedItem): { l: string; go: string; tabs?: Record<string, string>; prod?: string } | null {
  if (f.titleMsg?.key === "{{name}} is ready to launch") {
    const p = s.products.find((p) => p.launchReadyNotice === f.id);
    return p ? { l: tr("Open {{name}}", { name: p.name }), go: "products", prod: p.id, tabs: { prodtab: "now" } } : null;
  }
  const t = f.en ?? f.title,
    acts = (f.choices ?? []).map((c) => c.action.t);
  const subject = f.titleMsg?.key;
  if (subject === "{{name}} has left" || subject === "{{name}} left the company")
    return { l: tr("Open leavers"), go: "team", tabs: { team: "leavers" } };
  if (subject === "{{name}} joined" || subject === "{{name}} is back")
    return { l: tr("Open the team"), go: "team", tabs: { team: "people" } };
  const prod = s.products.find((p) => t.includes(p.name));
  const office =
    s.offices.find((o) => t.includes(o.name) || t.includes(officeName(o))) ??
    (acts.includes("letOffice") || acts.includes("sublet") ? s.offices[0] : undefined);
  if (/all-hands/.test(t)) return { l: tr("Open the all-hands"), go: "company", tabs: { company: "allhands" } };
  if (/relocation review/i.test(t)) return { l: tr("Open Leadership"), go: "company", tabs: { company: "lead" } };
  if (/People Ops warning/i.test(t)) return { l: tr("Open People care"), go: "team", tabs: { team: "care" } };
  if (/Monthly company pulse/i.test(t)) return { l: tr("Open the all-hands"), go: "company", tabs: { company: "allhands" } };
  if (/integration review|footprint review/i.test(t)) return { l: tr("Open Finance"), go: "finance", tabs: { finance: "fc" } };
  if (/property deal/.test(t)) return { l: tr("See the listing"), go: "company", tabs: { company: "offices", offices: "market" } };
  if (/^Estate agent|your tenant|Your tenant|New tenant in your|eviction|mortgage paid off|You bought a /.test(t))
    return { l: tr("Open your properties"), go: "life", tabs: { life: "homes" } };
  if (office || /sublet|wants to rent|has been empty|renovation finished|You bought |moved out/.test(t))
    return { l: tr("Open Offices"), go: "company", tabs: { company: "offices", offices: "mine" } };
  if (/pay review/.test(t)) return { l: tr("Open the raise planner"), go: "team", tabs: { team: "market", jobmarket: "planner" } };
  if (/budget/.test(t)) return { l: tr("Open the budget"), go: "finance", tabs: { finance: "bud" } };
  if (/tax/i.test(t)) return { l: tr("Open payroll & taxes"), go: "finance", tabs: { finance: "pay" } };
  if (/loan|Loan/.test(t)) return { l: tr("Open loans"), go: "finance", tabs: { finance: "loans" } };
  if (/term sheet|investor/i.test(t)) return { l: tr("Open investors"), go: "finance", tabs: { finance: "eq" } };
  if (/invoice|never paid|burofax| paid$/.test(t)) return { l: tr("Open invoices"), go: "finance", tabs: { finance: "inv" } };
  if (
    /wants to hire you|offers you a job|job offer|You joined|You left|let you go|gave you a raise|internship|accepted a permanent job|you're now/.test(
      t,
    ) &&
    !s.people.some((p) => !p.founder && t.includes(p.name))
  )
    return { l: tr("Open your job"), go: "career", tabs: { career: "jobs" } };
  if (/request for proposal|Delivered|is late|cancelled|more days|said no|met you halfway/.test(t))
    return { l: tr("Open client work"), go: "work", tabs: { work: /request/.test(t) ? "offers" : "active" } };
  if (/^Research complete/.test(t)) return { l: tr("Open Research"), go: "research" };
  if (/^New rival|cut its prices|shipped a big release| raised money| bought | shut down$/.test(t)) {
    const pr = s.products.find((p) => f.text.includes(p.name));
    if (pr) return { l: tr("See the market for {{name}}", { name: pr.name }), go: "products", prod: pr.id, tabs: { prodtab: "market" } };
  }
  if (prod) return { l: tr("Open {{name}}", { name: prod.name }), go: "products", prod: prod.id };
  if (/asks for a |opened a .* position|hired|wants to work with you|asks about|no match yet|accepted your offer|joined/.test(t))
    return { l: tr("Open hiring"), go: "team", tabs: { team: "hiring" } };
  if (/suggests a .* team|wants to split/.test(t)) return { l: tr("Open teams"), go: "team", tabs: { team: "teams" } };
  if (/days off|holiday/.test(t)) return { l: tr("Open the calendar"), go: "team", tabs: { team: "calendar" } };
  if (/ has left$| left$/.test(t)) return { l: tr("Open leavers"), go: "team", tabs: { team: "leavers" } };
  if (/promot|notice|probation|has left|left the company|wants .* more/.test(t))
    return { l: tr("Open the team"), go: "team", tabs: { team: "people" } };
  return null;
}

/** [M120] Some choices take you somewhere after they run: holding the all-hands opens it. */
export function afterChoice(a: { t: string; k?: string }): { go: string; tabs?: Record<string, string> } | null {
  if (a.t === "holdEvent" && a.k === "allhands") return { go: "company", tabs: { company: "allhands" } };
  return null;
}
