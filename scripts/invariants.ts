// Invariants every game state must keep, checked by the bots after each action (scripts/monkey.ts) and by the
// fast-check model-based test (src/engine/fuzz.test.ts).
import type { GameState } from "../src/engine";
import { providerById } from "../src/engine/employment";
import { contractOf, hasEntity } from "../src/engine/employment";
import { desksUsed, officeCap } from "../src/engine/offices";

export function bad(o: unknown, path: string, out: string[]) {
  if (typeof o === "number") {
    if (!Number.isFinite(o)) out.push("non-finite " + path.replace(/\[\d+\]/g, "[]"));
    return;
  }
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) {
    o.forEach((v, i) => bad(v, `${path}[${i}]`, out));
    return;
  }
  for (const [k, v] of Object.entries(o)) bad(v, `${path}.${k}`, out);
}
export function checks(s: GameState): string[] {
  const out: string[] = [];
  if (s.stock) {
    const tot = (s.cap ?? []).reduce((a, x) => a + x.pct, 0);
    if (Math.abs(tot - 100) > 0.5) out.push(`cap table adds up to ${tot.toFixed(2)}% after a share change`);
    if (!(s.stock.price > 0) || !Number.isFinite(s.stock.price)) out.push(`share price ${s.stock.price}`);
  }
  for (const [ex, v] of Object.entries(s.mkt?.lvl ?? {})) if (!(v > 0) || !Number.isFinite(v)) out.push(`${ex} index at ${v}`);
  const ids = new Set(s.people.map((p) => p.id)),
    offs = new Set(s.offices.map((o) => o.id));
  for (const t of s.teams) {
    for (const m of t.members) if (!ids.has(m)) out.push(`team has missing member`);
    const tot = t.alloc.reduce((a, x) => a + x.share, 0);
    if (t.alloc.length && tot > 0.001 && Math.abs(tot - 1) > 0.02) out.push(`team alloc sums ${tot.toFixed(2)}`);
  }
  // [M123] employment invariants
  for (const p of s.people) {
    if (p.founder) continue;
    if (p.eng === "eor" && !providerById(p.eor)) out.push("EOR person without a provider");
    if (p.eng !== "eor" && p.eor) out.push("non-EOR person keeps a provider");
    if (p.eng === "freelance" && p.until == null) out.push("freelancer without an end date");
    if (p.eng === "employee" && s.entities && !hasEntity(s, contractOf(s, p).cc, false))
      out.push(`employee in ${contractOf(s, p).cc} with no entity`);
  }
  if (s.entities && new Set(s.entities.map((e) => e.cc)).size !== s.entities.length) out.push("duplicate entity");
  if (s.company && s.entities && !s.entities.some((e) => e.kind === "hq")) out.push("no HQ entity");
  const inTeams = s.teams.flatMap((t) => t.members);
  if (new Set(inTeams).size !== inTeams.length) out.push("person in two teams");
  for (const p of s.people) {
    // People may be between teams: they stay employed, sit idle and show in Team → Teams to be assigned.
    if (p.office && !offs.has(p.office)) out.push("person in missing office");
    if (p.salary < 0) out.push("salary<0");
    for (const k of ["mentor", "mgr", "manager"] as const) {
      const v = (p as unknown as Record<string, unknown>)[k];
      if (typeof v === "string" && v && !ids.has(v)) out.push(`person.${k} points to someone gone`);
    }
    if (p.morale < 0 || p.morale > 100) out.push("morale range");
  }
  if (s.offices.length && !offs.has(s.hq)) out.push("hq missing");
  for (const o of s.offices) {
    const n = desksUsed(s, o),
      c = officeCap(s, o);
    if (n > c + 0.01)
      out.push(`office over capacity (${o.kind}${o.renoUntil && s.day < o.renoUntil ? ", renovating" : ""}${o.sublet ? ", sublet" : ""})`);
    if (o.sublet && o.sublet.desks > o.desks) out.push("sublet more than desks");
  }
  for (const j of s.jobs) {
    if (j.team && !s.teams.some((t) => t.id === j.team)) out.push("job for missing team");
    if (j.office && !offs.has(j.office)) out.push("job for missing office");
  }
  for (const f of s.feed)
    if (f.choices && !f.done)
      for (const c of f.choices) {
        const a = c.action as { id?: string; t: string };
        if (["retain", "acceptResignation", "promote", "letGo", "keepIntern"].includes(a.t) && a.id && !ids.has(a.id) && s.day - f.day > 8)
          out.push("open decision about gone person " + a.t);
      }
  if (s.budget)
    for (const k of Object.keys(s.budget.lines))
      if (k.startsWith("team:") && !s.teams.some((t) => "team:" + t.name === k || "team:" + t.id === k)) {
        /* renamed teams */
      }
  // [#348] organization, outsourcing and advisor/exec references
  {
    const pids = new Set(s.products.map((p) => p.id)),
      sids = new Set((s.subs ?? []).map((x) => x.id)),
      inOrg = new Set<string>();
    for (const o of s.orgs ?? []) {
      if (o.director && !ids.has(o.director)) out.push("organization director points to someone gone");
      for (const id of o.teams) {
        if (!s.teams.some((t) => t.id === id)) out.push("organization lists a missing team");
        if (inOrg.has(id)) out.push("team belongs to two organizations");
        inOrg.add(id);
      }
      if (Array.isArray(o.scope)) for (const id of o.scope) if (!pids.has(id)) out.push("organization scope lists a missing product");
    }
    for (const t of s.teams) if (t.sub && !sids.has(t.sub)) out.push("team belongs to a missing subsidiary");
    // [#350] nobody works at two clients at once, and no client gets more people than it asked for
    const placed = (s.subs ?? []).flatMap((x) => (x.deals ?? []).flatMap((d) => d.people));
    if (new Set(placed).size !== placed.length) out.push("someone is at two clients at once");
    for (const x of s.subs ?? [])
      for (const d of x.deals ?? []) if (d.people.length > d.seats) out.push("an agreement has more people than seats");
    for (const c of s.contracts) if (c.sub && !sids.has(c.sub)) out.push("contract belongs to a missing subsidiary");
  }
  for (const pr of s.products) {
    if (pr.users < 0) out.push("users<0");
    if ((pr.paying ?? 0) > pr.users + 1) out.push("paying>users");
    if (pr.bugs < 0) out.push("bugs<0");
  }
  if (new Set(s.feed.map((f) => f.id)).size !== s.feed.length) out.push("duplicate feed id");
  bad(s, "s", out);
  return out;
}
