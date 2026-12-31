// [#278/#271] Collection policy controls and the actor/outcome timeline for overdue invoices.
import { fmt$, shortDate, type GameState } from "../engine";
import type { CollectionEvent } from "../engine/types";
import { person } from "../engine/core";
import { collectionsPolicy } from "../engine/collectionsPolicy";
import { canChase, collecting } from "../engine/collections";
import { tr, tx } from "../i18n";
import { Pill } from "./kit";
import { dispatch } from "./store";

export function collectionKindLabel(kind: CollectionEvent["kind"]): string {
  switch (kind) {
    case "remind":
      return tr("Reminder");
    case "letter":
      return tr("Formal demand (burofax)");
    case "court":
      return tr("Court claim");
    case "agency":
      return tr("Collections agency");
    case "paid":
      return tr("Invoice paid");
    case "writeOff":
      return tr("Written off");
  }
}
export function collectionResultLabel(result?: string): string {
  switch (result) {
    case "sent":
      return tr("Sent");
    case "filed":
      return tr("Filed");
    case "paidSoon":
      return tr("Payment promised");
    case "paid":
      return tr("Paid");
    case "ignored":
      return tr("No answer");
    case "willCheck":
      return tr("Will look into it");
    case "recovered":
      return tr("Recovered");
    case "failed":
      return tr("Failed");
    case "writtenOff":
      return tr("Written off");
    default:
      return result ?? "";
  }
}
/** Who did the step: you, a named employee and role, or the automatic rule/policy. */
export function collectionActorLabel(s: GameState, e: CollectionEvent): string {
  const founder = s.people.find((p) => p.founder);
  if (e.by && founder && e.by === founder.id) return tr("You");
  if (e.byName) return e.byRole ? tr("{{name}} ({{role}})", { name: tx(e.byName), role: tx(e.byRole) }) : tx(e.byName);
  if (e.byRole === "rule") return tr("Automatic rule");
  if (e.auto) return tr("Automatic policy");
  return tr("You");
}

export function CollectionEventLine({ s, e }: { s: GameState; e: CollectionEvent }) {
  return (
    <div className="tiny collection-event">
      <span className="mute">{shortDate(s, e.day)}</span> · <b>{collectionKindLabel(e.kind)}</b> · {collectionActorLabel(s, e)}
      {e.result ? ` · ${collectionResultLabel(e.result)}` : ""}
      {e.amount ? ` · ${fmt$(e.amount)}` : ""}
      {e.cost ? ` · ${tr("cost {{v0}}", { v0: fmt$(e.cost) })}` : ""}
      {e.auto ? " · " + tr("automatic") : ""}
    </div>
  );
}

export function CollectionTimeline({ s, events, limit = 8 }: { s: GameState; events: CollectionEvent[]; limit?: number }) {
  const list = events.slice(-limit);
  if (!list.length) return <div className="tiny mute">{tr("No collection actions recorded yet.")}</div>;
  return (
    <div className="stack collection-timeline" style={{ gap: 2 }}>
      {list.map((e) => (
        <CollectionEventLine key={e.id} s={s} e={e} />
      ))}
    </div>
  );
}

/** One-line summary used in Finance → Overview and the policy card. */
export function collectionsPolicyLine(s: GameState): string {
  const p = collectionsPolicy(s),
    { reminder, escalation } = collecting(s),
    people = [...new Map([reminder, escalation].filter((x) => x != null))];
  const who = people.map(([id, role]) => `${tx(person(s, id)?.name)} (${tx(role)})`).join(" · ");
  if (!p.enabled)
    return people.length
      ? tr("Automatic chasing is off; {{who}} can still be used manually from Invoices.", { who })
      : tr("Automatic chasing is off.");
  const bits: string[] = [];
  bits.push(p.remindAfter === 0 ? tr("remind once overdue") : tr("remind after {{n}} days", { n: p.remindAfter }));
  if (p.demandAfter > 0) bits.push(tr("burofax after {{n}} days", { n: p.demandAfter }));
  if (p.escalateAfter > 0)
    bits.push(
      p.escalateTo === "court"
        ? tr("court after {{n}} days", { n: p.escalateAfter })
        : tr("agency after {{n}} days", { n: p.escalateAfter }),
    );
  bits.push(tr("minimum {{v0}}", { v0: fmt$(p.minAmount) }));
  bits.push(p.writeOffAfter > 0 ? tr("write off at-risk at {{n}} days", { n: p.writeOffAfter }) : tr("never write off automatically"));
  const summary = bits.join(" · ");
  return who
    ? tr("{{who}}: {{summary}}.", { who, summary })
    : tr("No finance or legal person yet: hire one to run the policy: {{summary}}.", { summary });
}

function PolicyNumber({
  s,
  field,
  label,
  hint,
  min,
  max,
}: {
  s: GameState;
  field: "remindAfter" | "demandAfter" | "escalateAfter" | "minAmount" | "writeOffAfter";
  label: string;
  hint?: string;
  min?: number;
  max?: number;
}) {
  const p = collectionsPolicy(s);
  return (
    <label className="tiny stack" style={{ gap: 3 }}>
      <span className="mute">{label}</span>
      <input
        type="number"
        className="num"
        style={{ width: 92 }}
        min={min}
        max={max}
        value={p[field]}
        aria-label={label}
        title={hint}
        onChange={(e) => dispatch({ t: "collectionsPolicy", v: { [field]: Number(e.target.value) } })}
      />
    </label>
  );
}

/** Finance/Invoices: who chases invoices and the rules they follow. */
export function CollectionsPolicyCard({ s }: { s: GameState }) {
  if (!s.company) return null;
  const p = collectionsPolicy(s),
    overdue = s.receivables.filter((i) => s.day > i.due),
    lateAmt = overdue.reduce((x, i) => x + i.amt, 0);
  const hasActor = !!collecting(s).reminder;
  return (
    <section className="card stack" style={{ gap: 10 }} data-collections-policy="">
      <div className="cardh">
        <h3>{tr("Automatic collections policy")}</h3>
        <Pill k={p.enabled && hasActor ? "good" : p.enabled ? "warn" : ""}>
          {p.enabled && hasActor ? tr("Active") : p.enabled ? tr("Needs finance or legal staff") : tr("Off")}
        </Pill>
      </div>
      <div className="small">{collectionsPolicyLine(s)}</div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "end" }}>
        <label className="row small" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={p.enabled}
            onChange={(e) => dispatch({ t: "collectionsPolicy", v: { enabled: e.target.checked } })}
          />
          {tr("Chase overdue invoices automatically")}
        </label>
        {overdue.length > 0 && <span className="small bad">{tr("{{n}} overdue · {{v0}}", { n: overdue.length, v0: fmt$(lateAmt) })}</span>}
      </div>
      <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "end" }}>
        <PolicyNumber s={s} field="remindAfter" label={tr("Remind after (days)")} min={0} max={90} />
        <PolicyNumber s={s} field="demandAfter" label={tr("Burofax after (days, 0 = never)")} min={0} max={180} />
        <PolicyNumber s={s} field="escalateAfter" label={tr("Escalate after (days, 0 = never)")} min={0} max={365} />
        <label className="tiny stack" style={{ gap: 3 }}>
          <span className="mute">{tr("Then")}</span>
          <select
            aria-label={tr("Then")}
            value={p.escalateTo}
            onChange={(e) => dispatch({ t: "collectionsPolicy", v: { escalateTo: e.target.value as "court" | "agency" } })}
          >
            <option value="agency">{tr("Collections agency")}</option>
            <option value="court">{tr("Court claim")}</option>
          </select>
        </label>
        <PolicyNumber s={s} field="minAmount" label={tr("Minimum invoice (€)")} min={0} max={1_000_000} />
        <PolicyNumber s={s} field="writeOffAfter" label={tr("Write off at-risk (days, 0 = never)")} min={0} max={730} />
      </div>
      <p className="tiny mute" style={{ margin: 0 }}>
        {tr(
          "Safe defaults: polite reminders only, after 7 days and for invoices of €100 or more. Formal demands, court or agency escalation and earlier write-off are opt-in. Automatic court/agency waits until a burofax has failed, skips healthy/high-satisfaction clients and only spends when expected recovery beats the cost. Manual buttons still work and override the policy.",
        )}
      </p>
      {!hasActor && (
        <p className="small warn" style={{ margin: 0 }}>
          {tr("Hire an accountant, a CFO or legal counsel for the policy to have someone to do it.")}
        </p>
      )}
      <p className="tiny mute" style={{ margin: 0 }}>
        {tr("The policy needs at least 7 days for a burofax and 30 days to escalate; values are clamped to those rules.")}
      </p>
    </section>
  );
}

/** Finance → Overview summary of overdue invoices and the policy. */
export function CollectionsOverviewCard({ s, openInvoices }: { s: GameState; openInvoices: () => void }) {
  const list = s.receivables.filter((i) => s.day > i.due);
  const amt = list.reduce((a, i) => a + i.amt, 0);
  const events = Object.values(s.clients)
    .flatMap((c) => c.dunning ?? [])
    .filter((e) => e.auto)
    .slice(-4)
    .reverse();
  return (
    <section className="card stack" style={{ gap: 8 }} data-collections-summary="">
      <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>{tr("Overdue invoices and collections")}</h3>
        <button type="button" className="btn sm" onClick={openInvoices}>
          {tr("Open Invoices")}
        </button>
      </div>
      <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
        <span className={list.length ? "bad" : "mute"}>
          {list.length ? tr("{{n}} overdue · {{v0}}", { n: list.length, v0: fmt$(amt) }) : tr("No overdue invoices right now.")}
        </span>
        <span className="mute">
          {tr("{{n}} outstanding · {{v0}}", {
            n: s.receivables.length,
            v0: fmt$(s.receivables.reduce((a, i) => a + i.amt, 0)),
          })}
        </span>
      </div>
      <div className="small">{collectionsPolicyLine(s)}</div>
      {events.length > 0 && (
        <div className="stack" style={{ gap: 2 }}>
          <span className="tiny mute">{tr("Recent automatic collection steps")}</span>
          {events.map((e) => (
            <CollectionEventLine key={e.id} s={s} e={e} />
          ))}
        </div>
      )}
    </section>
  );
}

/** [#271] Grouped per customer: every collection step, who did it, outcome and a direct next action. */
export function CollectionHistoryByCustomer({ s }: { s: GameState }) {
  const names = Object.keys(s.clients)
    .filter((n) => (s.clients[n].dunning?.length ?? 0) > 0 || s.receivables.some((i) => i.client === n && s.day > i.due))
    .sort((a, b) => {
      const oa = s.receivables.filter((i) => i.client === a && s.day > i.due).reduce((x, i) => x + i.amt, 0),
        ob = s.receivables.filter((i) => i.client === b && s.day > i.due).reduce((x, i) => x + i.amt, 0);
      return ob - oa || a.localeCompare(b);
    });
  if (!names.length) return null;
  return (
    <section className="card stack" style={{ gap: 8 }} data-collection-history-by-customer="">
      <div>
        <h3 style={{ margin: 0 }}>{tr("Collection history by customer")}</h3>
        <span className="small mute">
          {tr("Reminders, formal demands, court claims and agency handoffs grouped by customer, with who did each step.")}
        </span>
      </div>
      {names.map((name) => {
        const c = s.clients[name],
          events = c.dunning ?? [],
          overdue = s.receivables.filter((i) => i.client === name && s.day > i.due).sort((a, b) => a.due - b.due),
          amt = overdue.reduce((a, i) => a + i.amt, 0),
          inv = overdue.find((i) => i.stage !== "court" && i.stage !== "agency");
        return (
          <details key={name} className="gitem" open={!!overdue.length}>
            <summary className="row between" style={{ cursor: "pointer", gap: 8, flexWrap: "wrap" }}>
              <span>
                <b>{tx(name)}</b>{" "}
                <span className="mute small">
                  · {tr("{{n}} step{{v1}}", { n: events.length, v1: events.length === 1 ? "" : "s" })}
                  {overdue.length ? ` · ${tr("{{n}} overdue · {{v0}}", { n: overdue.length, v0: fmt$(amt) })}` : ""}
                </span>
              </span>
              {overdue.length > 0 && <Pill k="bad">{tr("Overdue")}</Pill>}
            </summary>
            <div className="stack" style={{ gap: 6, marginTop: 6 }}>
              <CollectionTimeline s={s} events={events} limit={20} />
              {inv && (
                <div className="row" style={{ gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="tiny mute">{tr("Next action for {{title}}:", { title: tx(inv.title) })}</span>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={inv.reminded != null && s.day - inv.reminded < 14}
                    onClick={() => dispatch({ t: "remindInvoice", id: inv.id })}
                  >
                    {tr("Remind")}
                  </button>
                  {(["letter", "court", "agency"] as const).map((st) => {
                    const why = canChase(s, inv, st);
                    return (
                      <button
                        key={st}
                        type="button"
                        className="btn sm"
                        disabled={!!why}
                        title={why || tr("Escalate this overdue invoice")}
                        onClick={() => dispatch({ t: "chase", id: inv.id, stage: st })}
                      >
                        {st === "letter" ? tr("Burofax") : st === "court" ? tr("Court") : tr("Agency")}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </details>
        );
      })}
    </section>
  );
}
