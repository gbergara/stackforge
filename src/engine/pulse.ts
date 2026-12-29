// [#248] Year-round company pulse: rolling milestones, launches, funding, joins, promotions, medals,
// anniversaries, acquisitions, client wins and events, plus a monthly summary mail.
import { tr } from "../i18n/core";
import { feedMsg } from "../i18n/messages";
import { dateOf, feed, fmt$, teamOf } from "./core";
import { medalLabel } from "./allhands";
import type { GameState, Person } from "./types";
import { joinedTitle, titleOf } from "./people";
import { orgOf } from "./orgs";
import { teamLabel } from "./teamNames";
import { STAGES } from "./ranking";

export type PulseKind = "join" | "promotion" | "tenure" | "launch" | "funding" | "acquisition" | "medal" | "client" | "event" | "stage";
export interface PulseItem {
  id: string;
  day: number;
  kind: PulseKind;
  icon: string;
  title: string;
  detail: string;
  personId?: string;
  productId?: string;
}

/** Where someone works: their organization and team (or their seat for C-levels / no team). */
function placeOf(s: GameState, p: Person): string {
  const t = teamOf(s, p.id);
  if (!t) return p.role === "ceo" || p.role === "coo" || (p.track === "mgr" && p.level >= 4) ? tr("Leadership") : tr("No team");
  const o = orgOf(s, t);
  return o ? tr("{{team}} ({{org}})", { team: teamLabel(t), org: tr(o.name) }) : teamLabel(t);
}
const withPlace = (place: string) => (place ? tr(" · {{place}}", { place }) : "");

const ICON: Record<PulseKind, string> = {
  join: "👋",
  promotion: "📈",
  tenure: "🎂",
  launch: "🚀",
  funding: "💰",
  acquisition: "🤝",
  medal: "🏅",
  client: "✅",
  event: "🎉",
  stage: "🌟",
};
export function companyPulse(s: GameState, days = 45): PulseItem[] {
  const out: PulseItem[] = [];
  const lo = s.day - days;
  const inWin = (d?: number): d is number => d != null && d >= lo && d <= s.day;
  const add = (x: Omit<PulseItem, "icon">) => out.push({ ...x, icon: ICON[x.kind] });

  // New hires
  for (const p of s.people) {
    if (p.founder || !inWin(p.hired)) continue;
    add({
      id: `join-${p.id}-${p.hired}`,
      day: p.hired,
      kind: "join",
      title: tr("{{name}} joined", { name: p.name }),
      detail: tr("{{role}}{{place}} · welcome to the team", { role: joinedTitle(p), place: withPlace(placeOf(s, p)) }),
      personId: p.id,
    });
  }
  // Promotions and management moves
  for (const p of s.people) {
    for (const e of p.log ?? []) {
      if ((e.k === "promo" || e.k === "mgr") && inWin(e.d))
        add({
          id: `promo-${p.id}-${e.d}-${e.k}`,
          day: e.d,
          kind: "promotion",
          title: tr("{{name}} was promoted", { name: p.name }),
          detail: tx(e.t),
          personId: p.id,
        });
    }
  }
  // Work anniversaries (1, 2, 5, 10+ years)
  for (const p of s.people) {
    if (p.founder || p.hired == null || p.hired >= s.day) continue;
    const years = Math.floor((s.day - p.hired) / 365);
    if (years < 1) continue;
    const anniv = p.hired + years * 365;
    if (inWin(anniv))
      add({
        id: `tenure-${p.id}-${years}`,
        day: anniv,
        kind: "tenure",
        title: tr("{{name}}: {{years}} year{{v1}} with us", { name: p.name, years, v1: years === 1 ? "" : "s" }),
        detail: tr("{{role}}{{place}} · thanks for the long run", { role: titleOf(p), place: withPlace(placeOf(s, p)) }),
        personId: p.id,
      });
  }
  // Product launches and betas
  for (const p of s.products) {
    if (inWin(p.launchDay))
      add({
        id: `launch-${p.id}-${p.launchDay}`,
        day: p.launchDay!,
        kind: "launch",
        title: tr("{{product}} launched 1.0", { product: p.name }),
        detail: tr("The product is live and charging customers"),
        productId: p.id,
      });
    if (inWin(p.betaDay))
      add({
        id: `beta-${p.id}-${p.betaDay}`,
        day: p.betaDay!,
        kind: "launch",
        title: tr("{{product}} opened its public beta", { product: p.name }),
        detail: tr("Early users are trying it for free"),
        productId: p.id,
      });
  }
  // Funding rounds
  for (const r of s.rounds ?? []) {
    if (inWin(r.day))
      add({
        id: `round-${r.l}-${r.day}`,
        day: r.day,
        kind: "funding",
        title: tr("{{round}} closed: {{amount}}", { round: tr(r.l), amount: fmt$(r.inv) }),
        detail: tr("From {{by}} at {{pre}} pre-money", { by: r.by, pre: fmt$(r.pre) }),
      });
  }
  // Acquisitions and mergers
  for (const e of s.maHistory ?? []) {
    if ((e.kind === "bought" || e.kind === "merged") && inWin(e.day))
      add({
        id: `ma-${e.id}`,
        day: e.day,
        kind: "acquisition",
        title:
          e.kind === "bought"
            ? tr("Acquired {{name}}", { name: e.targetName ?? tr("a company") })
            : tr("{{name}} merged into the team", { name: e.targetName ?? tr("a company") }),
        detail:
          e.kind === "bought"
            ? tr("{{price}} · {{heads}} people joined the group", { price: fmt$(e.price ?? 0), heads: e.heads ?? 0 })
            : tr("{{heads}} people and {{n}} products joined", { heads: e.heads ?? 0, n: e.productCount ?? 0 }),
      });
  }
  // Latest quarterly medals
  const qs = Object.keys(s.qStars ?? {}).sort();
  const lastQ = qs[qs.length - 1];
  if (lastQ)
    for (const x of (s.qStars?.[lastQ] ?? []).slice(0, 6)) {
      const i = (s.qStars?.[lastQ] ?? []).filter((y) => y.group === x.group).indexOf(x);
      const p = s.people.find((pp) => pp.id === x.id);
      add({
        id: `medal-${lastQ}-${x.id}`,
        day: s.day,
        kind: "medal",
        title: tr("{{name}} won {{medal}}", { name: x.name, medal: `${["🥇", "🥈", "🥉"][i] ?? "🏅"} ${medalLabel(i, x.group)}` }),
        detail: tr("{{q}} top performers · {{group}}", { q: lastQ, group: tr(x.group) }),
        personId: p?.id ?? x.id,
      });
    }
  // On-time client wins
  const wins = (s.gigHist ?? []).filter((g) => inWin(g.day) && !g.late);
  if (wins.length) {
    const pay = wins.reduce((a, g) => a + g.pay, 0);
    const latest = Math.max(...wins.map((g) => g.day));
    add({
      id: `clients-${lo}-${s.day}`,
      day: latest,
      kind: "client",
      title: tr("{{n}} client job{{v1}} delivered on time", { n: wins.length, v1: wins.length === 1 ? "" : "s" }),
      detail: tr("{{amount}} earned for the team", { amount: fmt$(pay) }),
    });
  }
  // Company size-stage transitions
  for (const e of s.stageHistory ?? []) {
    if (inWin(e.day))
      add({
        id: `stage-${e.day}-${e.to}`,
        day: e.day,
        kind: "stage",
        title: tr("Company reached {{stage}}", { stage: tr(STAGES[e.to]?.l ?? "New stage") }),
        detail: tr("From {{from}} · {{heads}} people · {{rev}} revenue", {
          from: tr(STAGES[e.from]?.l ?? "start"),
          heads: e.heads,
          rev: fmt$(e.rev),
        }),
      });
  }
  // Recent company events
  for (const e of s.events ?? []) {
    if (!inWin(e.day)) continue;
    const name =
      e.k === "allhands"
        ? tr("Quarterly all-hands")
        : e.k === "party"
          ? tr("Company party")
          : e.k === "lunch"
            ? tr("Team lunch")
            : e.k === "offsite"
              ? tr("Team offsite")
              : tr("Hackathon");
    add({
      id: `event-${e.id}`,
      day: e.day,
      kind: "event",
      title: name,
      detail: e.team
        ? tr("{{team}} · {{n}} people", { team: s.teams.find((t) => t.id === e.team)?.name ?? "", n: e.n })
        : tr("{{n}} people celebrated together", { n: e.n }),
    });
  }
  // Keep the largest milestones in the window even when many smaller items share the same day.
  const weight: Record<PulseKind, number> = {
    stage: 0,
    acquisition: 1,
    funding: 2,
    launch: 3,
    client: 4,
    promotion: 5,
    tenure: 6,
    medal: 7,
    event: 8,
    join: 9,
  };
  return out.sort((a, b) => b.day - a.day || weight[a.kind] - weight[b.kind] || a.id.localeCompare(b.id)).slice(0, 30);
}

function tx(x: string): string {
  return tr(x);
}

/** [#248] Pulse sections in presentation order: new hires, anniversaries, promotions, awards, launches, client wins,
 * funding, acquisitions, stage milestones and celebrations. Only sections with at least one moment are returned. */
export const PULSE_SECTION_ORDER: PulseKind[] = [
  "join",
  "tenure",
  "promotion",
  "medal",
  "launch",
  "client",
  "funding",
  "acquisition",
  "stage",
  "event",
];
export function pulseSections(items: PulseItem[]): { kind: PulseKind; items: PulseItem[] }[] {
  return PULSE_SECTION_ORDER.map((kind) => ({ kind, items: items.filter((x) => x.kind === kind) })).filter((s) => s.items.length);
}

export interface PulseSummary {
  days: number;
  items: PulseItem[];
  counts: Record<PulseKind, number>;
  headline: string;
}
export function pulseSummary(s: GameState, days = 30): PulseSummary {
  const items = companyPulse(s, days);
  const counts: Record<PulseKind, number> = {
    join: 0,
    promotion: 0,
    tenure: 0,
    launch: 0,
    funding: 0,
    acquisition: 0,
    medal: 0,
    client: 0,
    event: 0,
    stage: 0,
  };
  for (const x of items) counts[x.kind]++;
  const bits: string[] = [];
  if (counts.join) bits.push(tr("{{n}} joined", { n: counts.join }));
  if (counts.promotion) bits.push(tr("{{n}} promoted", { n: counts.promotion }));
  if (counts.launch) bits.push(tr("{{n}} launch{{v1}}", { n: counts.launch, v1: counts.launch === 1 ? "" : "es" }));
  if (counts.client) bits.push(tr("{{n}} client wins", { n: counts.client }));
  if (counts.funding) bits.push(tr("{{n}} funding round{{v1}}", { n: counts.funding, v1: counts.funding === 1 ? "" : "s" }));
  if (counts.acquisition) bits.push(tr("{{n}} acquisition{{v1}}", { n: counts.acquisition, v1: counts.acquisition === 1 ? "" : "s" }));
  if (counts.medal) bits.push(tr("{{n}} medals", { n: counts.medal }));
  if (counts.tenure) bits.push(tr("{{n}} anniversaries", { n: counts.tenure }));
  if (counts.event) bits.push(tr("{{n}} celebrations", { n: counts.event }));
  if (counts.stage) bits.push(tr("{{n}} stage milestone{{v1}}", { n: counts.stage, v1: counts.stage === 1 ? "" : "s" }));
  return { days, items, counts, headline: bits.join(" · ") || tr("A quiet spell: keep building.") };
}

const monthKey = (s: GameState) => {
  const d = dateOf(s);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
/** First of the month: one rolling pulse summary mail, only when there is something to celebrate. */
export function pulseTick(s: GameState) {
  if (!s.company || dateOf(s).getDate() !== 1) return;
  const month = monthKey(s);
  if (s.pulseMonth === month) return;
  s.pulseMonth = month;
  const sum = pulseSummary(s, 30);
  if (!sum.items.length) return;
  const top = sum.items
    .slice(0, 4)
    .map((x) => `• ${x.icon} ${tx(x.title)} — ${tx(x.detail)}`)
    .join("\n");
  feed(
    s,
    "good",
    feedMsg("Monthly company pulse: {{headline}}", { headline: sum.headline }),
    feedMsg(
      "{{top}}\n\n{{n}} moments in the last 30 days. Open Company → All hands for the year-round celebration hub, quarterly numbers, goals and leadership notes.",
      { top, n: sum.items.length },
    ),
  );
}
