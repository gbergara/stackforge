import { workCountry } from "./ledger";
import { exitBan } from "./war";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
// [M80] Relocating people between cities. Moving is an investment decision for the employee (Sjaastad 1962, the
// human-capital model of migration): they move if the gain in real pay outweighs the cost of uprooting. Real pay =
// salary relative to the local market, so a pay cut to a cheaper city can still be a fair deal. "Roots" (family,
// friends, a partner's job) vary by person and grow with the years they've lived there (Mincer 1978, family migration).
import type { GameState, Person, RelocHold } from "./types";
import { cityById } from "./data/offices";
import { CNAME, isManagement } from "./data/people";
import { hasEntity } from "./ledger";
import { feed, firstName, fmt$, rng, shortDate, uid } from "./core";
import { logistic } from "./models";
import { fnv } from "./rng";
import { marketRole, payLevel, payWhere } from "./wages";
import { localMarket, logCareer, workPlace } from "./people";
import { deskNeed, desksUsed, officeCap, officeName, roomIn } from "./offices";
import { spend } from "./ledger";
import { homeCity } from "./homes";
import { moveNeed, permitFor, startPermit } from "./permits";

/** The city someone lives in: set when they relocate; otherwise their office's city (on-site/hybrid). Remote: none known. */
export function livesIn(s: GameState, p: Person): string | null {
  if (p.founder) return homeCity(s);
  if (p.city) return p.city;
  if (p.mode === "remote") return null;
  const o = s.offices.find((x) => x.id === p.office) ?? s.offices.find((x) => x.id === s.hq);
  return o ? o.city : null;
}
/** Does working at this office mean moving house? (remote people in the same country can commute in) */
export function needsMove(s: GameState, p: Person, oid: string) {
  const o = s.offices.find((x) => x.id === oid);
  if (!o) return false;
  const home = livesIn(s, p);
  return home ? home !== o.city : cityById(o.city).cc !== p.cc;
}
/** Personal attachment to where they live, 0–1: a fixed share of who they are, plus time in the place. */
export const roots = (s: GameState, p: Person) =>
  Math.min(1, ((fnv(p.id + "roots" + s.seed) % 1000) / 1000) * 0.7 + Math.min(0.3, (s.day - p.hired) / 365 / 20));
/** One-off cost to the company: a relocation allowance (≈ a month's new pay) + moving + €1,500 more across borders. */
export const relocCost = (s: GameState, p: Person, oid: string, salary: number) => {
  const o = s.offices.find((x) => x.id === oid)!,
    from = livesIn(s, p),
    intl = from ? cityById(from).cc !== cityById(o.city).cc : p.cc !== cityById(o.city).cc;
  return Math.round(salary + 2500 + (intl ? 1500 : 0));
};
/** Their pay where they'd go if their position against the market stayed the same. */
export function fairOffer(s: GameState, p: Person, oid: string) {
  const o = s.offices.find((x) => x.id === oid)!;
  const now = localMarket(s, p),
    there = marketRole(s, { city: o.city }, p.role, p.level, s.day, false, isManagement(p.track, p.level));
  return Math.max(200, Math.round((p.salary * there) / Math.max(1, now) / 50) * 50);
}
/** P(they say yes): logistic in the change of real pay, the pull of a richer place, roots and personality. */
/** Moving back to their own country is the easiest move to accept; leaving it for a foreign one the hardest
 * (return migration and home bias: DaVanzo 1983, Repeat migration in the United States; Dustmann 2003). */
export function homeTie(s: GameState, p: Person, city: string) {
  const to = cityById(city).cc,
    from = workPlace(s, p).cc;
  return to === p.cc && from !== p.cc ? 2 : from === p.cc && to !== p.cc ? -0.6 : 0;
}
export function relocP(s: GameState, p: Person, oid: string, salary: number) {
  const o = s.offices.find((x) => x.id === oid);
  if (!o) return 0;
  const now = localMarket(s, p),
    there = marketRole(s, { city: o.city }, p.role, p.level, s.day, false, isManagement(p.track, p.level));
  const real = salary / Math.max(1, there) / (p.salary / Math.max(1, now));
  const pull = Math.log(payLevel(s, { city: o.city }) / Math.max(0.05, payLevel(s, payWhere(s, p))));
  const trait = p.trait === "Ambitious" ? 0.6 : p.trait === "Calm" ? -0.3 : 0;
  const recent = p.relocNo && s.day - p.relocNo < 180 ? -1 : 0;
  return logistic(0.8 + 7 * Math.log(real) + 0.6 * pull - 3 * roots(s, p) + trait + recent + (p.morale - 60) / 40 + homeTie(s, p, o.city));
}

export function relocate(s: GameState, pid: string, oid: string, salary: number): string {
  const p = s.people.find((x) => x.id === pid),
    o = s.offices.find((x) => x.id === oid);
  if (!p || !o || p.founder) return "";
  if (!needsMove(s, p, oid)) return "";
  {
    const ban = exitBan(s, p, workCountry(s, p), cityById(o.city).cc); // [#80]
    if (ban) return ban;
  }
  if (permitFor(s, p.id)) return tr("{{v0}} is already waiting for a work permit.", { v0: firstName(p) });
  if (p.relocAsk && s.day - p.relocAsk < 30) return tr("You asked {{v0}} less than a month ago.", { v0: firstName(p) });
  if (o.sublet?.whole) return tr("{{name}} is let to {{who}}.", { name: officeName(o), who: o.sublet.who });
  if (roomIn(s, o) < deskNeed(p.mode === "remote" ? "onsite" : p.mode) - 1e-9) return tr("{{name}} is full.", { name: officeName(o) });
  {
    const cc = cityById(o.city).cc;
    if ((p.eng ?? "employee") === "employee" && s.entities && !hasEntity(s, cc, false))
      return tr("You have no legal entity in {{v0}} to employ {{v1}} there. Company → Employment: register one first.", {
        v0: CNAME[cc] ?? cc,
        v1: firstName(p),
      });
  } // [M123]
  const cost = relocCost(s, p, oid, salary);
  if (s.cash < cost) return tr("A relocation costs {{v0}}: not enough in the business account.", { v0: fmt$(cost) });
  p.relocAsk = s.day;
  const city = cityById(o.city).l;
  if (!rng(s).chance(relocP(s, p, oid, salary))) {
    p.relocNo = s.day;
    p.morale = Math.max(1, p.morale - 2);
    logCareer(s, p, "no", `Turned down a move to ${city} for ${fmt$(salary)}`);
    return tr("{{v0}} doesn't want to move to {{city}}{{v2}}.", {
      v0: firstName(p),
      city,
      v2: salary < fairOffer(s, p, oid) ? tr(" for that money") : tr(": their life is where they are"),
    });
  }
  // [#18] moving to a country where they can't work without a permit: the move waits for it
  {
    const dest = cityById(o.city).cc,
      need = moveNeed(s, p, dest, salary);
    if (need) {
      const pm = startPermit(s, { kind: "move", name: p.name, cc: p.cc, dest, pid: p.id, office: o.id, salary }, need);
      logCareer(s, p, "office", `Agreed to move to ${city}: waiting for a permit (${pm.routeName})`);
      return tr("{{v0}} said yes. They need a permit to work in {{country}}: {{route}}, about {{days}} days.", {
        v0: firstName(p),
        route: tr(pm.routeName),
        country: CNAME[dest] ?? dest,
        days: pm.ready - s.day,
      });
    }
  }
  if (tryCompleteMove(s, p, o.id, salary)) return tr("{{v0}} said yes: moving to {{city}}.", { v0: firstName(p), city });
  return tr(
    "{{v0}} said yes, but {{name}} has no free desk right now. They stay where they are while you choose another office or arrange more space.",
    {
      v0: firstName(p),
      name: officeName(o),
    },
  );
}
/** Does this office have a physical free desk for this move? (Pending permits are not a lock.) */
export function moveFits(s: GameState, p: Person, o: GameState["offices"][number]) {
  const need = deskNeed(p.mode === "remote" ? "onsite" : p.mode);
  return !o.sublet?.whole && officeCap(s, o) - desksUsed(s, o) >= need - 1e-9;
}

function closeHoldFeed(s: GameState, h: RelocHold) {
  if (!h.feedId) return;
  const f = s.feed.find((x) => x.id === h.feedId);
  if (f && !f.done) {
    f.done = true;
    f.read = true;
  }
}

/** A move was accepted (immediately or when its permit came through) but the office is full: hold it and
 * let the player choose another office, arrange space in the city, or cancel. */
function parkMove(s: GameState, p: Person, o: GameState["offices"][number], salary: number, permit: boolean): RelocHold {
  const from = livesIn(s, p),
    city = cityById(o.city).l,
    until = s.day + 14,
    need = deskNeed(p.mode === "remote" ? "onsite" : p.mode);
  let h = (s.relocHolds ??= []).find((x) => x.pid === p.id);
  if (!h) {
    h = { id: uid(s, "rh"), pid: p.id, office: o.id, salary, since: s.day, until, permit };
    s.relocHolds.push(h);
  } else {
    h.office = o.id;
    h.salary = salary;
    h.since = s.day;
    h.until = until;
    h.permit = permit;
  }
  const alts = s.offices.filter((x) => x.id !== o.id && x.city === o.city && !x.sublet?.whole && roomIn(s, x) >= need - 1e-9).slice(0, 2);
  const choices: NonNullable<Parameters<typeof feed>[4]> = [
    ...alts.map((x) => ({
      label: feedMsg("Move to {{office}}", { office: officeName(x) }),
      action: { t: "relocHold" as const, id: h.id, op: "office" as const, office: x.id },
    })),
    {
      label: feedMsg("Keep looking for {{days}} more days", { days: 14 }),
      action: { t: "relocHold" as const, id: h.id, op: "wait" as const },
    },
    { label: feedMsg("Cancel the relocation"), action: { t: "relocHold" as const, id: h.id, op: "cancel" as const } },
  ];
  const f = feed(
    s,
    "decision",
    feedMsg("No desk free for {{name}} in {{office}}", { name: p.name, office: officeName(o) }),
    feedMsg(
      permit
        ? "{{name}}'s work permit was granted, but {{office}} is full. They stay in {{from}}. You have {{days}} days to move them to another office in {{city}}, lease more space there, or wait for a desk."
        : "{{name}} accepted the move, but {{office}} is full. They stay in {{from}}. You have {{days}} days to move them to another office in {{city}}, lease more space there, or wait for a desk.",
      {
        name: p.name,
        office: officeName(o),
        from: from ? cityById(from).l : (CNAME[p.cc] ?? p.cc),
        city,
        days: 14,
      },
    ),
    choices,
  );
  f.mail = true;
  h.feedId = f.id;
  return h;
}

/** Try to complete a move; if the office is full, hold it and ask the player what to do. */
export function tryCompleteMove(s: GameState, p: Person, oid: string, salary: number, permit = false): boolean {
  const o = s.offices.find((x) => x.id === oid);
  if (!o) return false;
  if (!moveFits(s, p, o)) {
    parkMove(s, p, o, salary, permit);
    return false;
  }
  completeMove(s, p, o.id, salary);
  return true;
}

/** The move itself: the package, new pay, desk and city. Only called once the destination has a free desk. */
export function completeMove(s: GameState, p: Person, oid: string, salary: number) {
  const o = s.offices.find((x) => x.id === oid)!,
    city = cityById(o.city).l,
    cost = relocCost(s, p, oid, salary);
  const was = p.salary,
    from = livesIn(s, p);
  spend(s, "Recruiting|Relocation", cost, `${p.name} relocates to ${city}`);
  p.salary = Math.round(salary / 50) * 50;
  p.city = o.city;
  if (p.mode === "remote") p.mode = "onsite";
  p.office = o.id;
  p.morale = Math.min(100, p.morale + 4);
  logCareer(s, p, "office", `Relocated${from ? ` from ${cityById(from).l}` : ""} to ${city}`, was);
  feed(
    s,
    "good",
    feedMsg("{{name}} moves to {{city}}", { name: p.name, city }),
    feedMsg("New salary {{v0}}/month (was {{v1}}). Relocation package: {{v2}}.", { v0: fmt$(p.salary), v1: fmt$(was), v2: fmt$(cost) }),
  );
}

/** Resolve a held relocation from a notice or Team → Hiring. */
export function resolveRelocHold(s: GameState, id: string, op: "office" | "wait" | "cancel", office?: string): string {
  const h = s.relocHolds?.find((x) => x.id === id);
  if (!h) return "";
  const p = s.people.find((x) => x.id === h.pid),
    o = s.offices.find((x) => x.id === h.office);
  if (!p || !o) {
    s.relocHolds = s.relocHolds!.filter((x) => x !== h);
    closeHoldFeed(s, h);
    return "";
  }
  if (op === "office") {
    const alt = s.offices.find((x) => x.id === office);
    if (!alt) return tr("That office is gone.");
    if (!moveFits(s, p, alt)) return tr("{{name}} is full.", { name: officeName(alt) });
    completeMove(s, p, alt.id, h.salary);
    s.relocHolds = s.relocHolds!.filter((x) => x !== h);
    closeHoldFeed(s, h);
    return tr("{{name}} moves to {{city}}.", { name: firstName(p), city: cityById(alt.city).l });
  }
  if (op === "wait") {
    h.until = Math.max(h.until, s.day + 14);
    closeHoldFeed(s, h);
    return tr("{{name}} keeps waiting for a desk in {{office}} until {{date}}.", {
      name: firstName(p),
      office: officeName(o),
      date: shortDate(s, h.until),
    });
  }
  s.relocHolds = s.relocHolds!.filter((x) => x !== h);
  closeHoldFeed(s, h);
  logCareer(s, p, "office", `Relocation to ${cityById(o.city).l} cancelled: no desk free`);
  return tr("Relocation to {{city}} cancelled: {{name}} stays where they are.", { city: cityById(o.city).l, name: firstName(p) });
}

export function relocTick(s: GameState) {
  if (!s.relocHolds?.length) return;
  const keep: RelocHold[] = [];
  for (const h of s.relocHolds) {
    const p = s.people.find((x) => x.id === h.pid),
      o = s.offices.find((x) => x.id === h.office);
    if (!p || !o) {
      closeHoldFeed(s, h);
      continue;
    }
    if (moveFits(s, p, o)) {
      completeMove(s, p, o.id, h.salary);
      closeHoldFeed(s, h);
      continue;
    }
    // Renting/buying another office in the same city after the hold frees a desk: use it.
    const fresh = s.offices.find((x) => x.id !== o.id && x.city === o.city && x.since >= h.since && moveFits(s, p, x));
    if (fresh) {
      completeMove(s, p, fresh.id, h.salary);
      closeHoldFeed(s, h);
      continue;
    }
    if (s.day >= h.until) {
      closeHoldFeed(s, h);
      logCareer(s, p, "office", `Relocation to ${cityById(o.city).l} cancelled: no desk free`);
      feed(
        s,
        "bad",
        feedMsg("Relocation to {{city}} cancelled", { city: cityById(o.city).l }),
        feedMsg("{{name}} stays in {{from}}: no desk became free in time. You can try again from their card.", {
          name: p.name,
          from: livesIn(s, p) ? cityById(livesIn(s, p)!).l : (CNAME[p.cc] ?? p.cc),
        }),
      );
      continue;
    }
    keep.push(h);
  }
  s.relocHolds = keep.length ? keep : undefined;
}

/** You live where your home is: you can only sit in an office in that city. Fix it if offices or homes changed. */
export function founderSeat(s: GameState) {
  const me = s.people.find((p) => p.founder);
  if (!me || me.mode === "remote" || !s.offices.length) return;
  const o = s.offices.find((x) => x.id === me.office) ?? s.offices.find((x) => x.id === s.hq);
  const home = homeCity(s);
  if (o && o.city === home) {
    me.office = o.id;
    return;
  }
  const near = s.offices.find((x) => x.city === home);
  if (near) {
    me.office = near.id;
    return;
  }
  me.mode = "remote";
  s.meAutoRemote = true;
  feed(
    s,
    "",
    feedMsg("You work from home"),
    feedMsg(
      "You live in {{l}} and none of your offices is there. To work in an office, open one in {{v1}} or rent a home in a city where you have one (Personal → Home).",
      { l: cityById(home).l, v1: cityById(home).l },
    ),
  );
}

/** Everyone at one office moves to another in the same country. Same city: they just change desks.
 * Another city: each who'd have to move gets a relocation offer at their fair moving salary (they may say no and stay). */
export function movePlan(s: GameState, from: string, to: string) {
  const a = s.offices.find((x) => x.id === from),
    b = s.offices.find((x) => x.id === to);
  if (!a || !b) return null;
  const ppl = s.people.filter((p) => (p.office ?? s.hq) === from);
  const rows = ppl.map((p) => {
    if (p.founder) return { p, kind: homeCity(s) === b.city ? "desk" : "founder", cost: 0, sal: p.salary };
    if (p.mode === "remote" || !needsMove(s, p, to)) return { p, kind: "desk", cost: 0, sal: p.salary };
    const sal = Math.max(p.salary, fairOffer(s, p, to));
    return { p, kind: "move", cost: relocCost(s, p, to, sal), sal };
  });
  return {
    a,
    b,
    rows,
    free: roomIn(s, b),
    need: rows.filter((r) => r.kind !== "founder").reduce((t, r) => t + deskNeed(r.p.mode), 0),
  };
}
export function moveEveryone(s: GameState, from: string, to: string): string {
  const pl = movePlan(s, from, to);
  if (!pl) return "";
  if (cityById(pl.a.city).cc !== cityById(pl.b.city).cc) return tr("Pick an office in the same country.");
  if (pl.b.sublet?.whole) return tr("{{name}} is let to {{who}}.", { name: pl.b.name, who: pl.b.sublet.who });
  let moved = 0,
    yes = 0,
    no = 0,
    full = 0,
    broke = 0,
    founder = false;
  for (const r of pl.rows) {
    const p = r.p;
    if (r.kind === "founder") {
      founder = true;
      continue;
    }
    if (roomIn(s, pl.b) < deskNeed(p.mode === "remote" ? "remote" : p.mode) - 1e-9) {
      full++;
      continue;
    }
    if (r.kind === "desk") {
      const was = p.office;
      p.office = to;
      if (was !== to) {
        logCareer(s, p, "office", `Moved to ${pl.b.name}`);
        moved++;
      }
      continue;
    }
    if (s.cash < r.cost) {
      broke++;
      continue;
    }
    // [#384] what changed, not the words of the answer: they are in the player's language
    const asked = p.relocAsk;
    relocate(s, p.id, to, r.sal);
    if (p.relocAsk !== asked && p.relocNo !== s.day) yes++;
    else no++;
  }
  const parts = [
    moved && tr("{{v0}} moved desks", { v0: moved }),
    yes && tr("{{v0}} agreed to relocate", { v0: yes }),
    no && tr("{{v0}} said no or were asked too recently and stay", { v0: no }),
    full && tr("{{v0}} didn't fit ({{v1}} is full)", { v0: full, v1: pl.b.name }),
    broke && tr("{{v0}} couldn't be paid a relocation", { v0: broke }),
    founder && tr("you'd need a home in {{v0}} first", { v0: cityById(pl.b.city).l }),
  ].filter(Boolean);
  const left = s.people.filter((p) => (p.office ?? s.hq) === from).length;
  return tr("To {{name}}: {{v1}}.{{v2}}", {
    name: pl.b.name,
    v1: parts.join(", ") || tr("nobody to move"),
    v2: left ? "" : tr(" {{name}} is empty now: rent it out, sublet it or leave it.", { name: pl.a.name }),
  });
}
