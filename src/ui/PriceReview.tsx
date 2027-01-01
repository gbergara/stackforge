import { tr } from "../i18n";
import { say } from "../i18n/messages";
import { fmt$2, fmtN, type GameState, type Product } from "../engine";
import { person } from "../engine/core";
import { judgement } from "../engine/exec";
import { priceReview, product } from "../engine/products";
import { Pill } from "./kit";
import { dispatch } from "./store";

const signed = (x: number) => {
  const n = Math.round(x * 100);
  return `${n < 0 ? "−" : n > 0 ? "+" : ""}${Math.abs(n)}%`;
};
const span = ([lo, hi]: [number, number]) => tr("{{lo}} to {{hi}}", { lo: signed(lo), hi: signed(hi) });

/** What moves the market's price of a product, in percent of the price for its kind. */
export function MarketPrice({ s, p }: { s: GameState; p: Product }) {
  const { usual, base, going } = product(s, p).price;
  return (
    <p className="dim tiny">
      {tr(
        "The market's price for this kind of product starts at {{base}}. Software prices this year: {{year}}; rivals: {{rivals}}; your rating: {{rating}}. It moves there little by little: today it's {{usual}}.",
        {
          base: fmt$2(base),
          year: signed(going.year - 1),
          rivals: signed(going.rivals - 1),
          rating: signed(going.rating - 1),
          usual: fmt$2(usual),
        },
      )}
    </p>
  );
}

/** Customers who kept an older price when it went up, and moving them to today's. */
export function KeptPrice({ s, p }: { s: GameState; p: Product }) {
  const kept = product(s, p).price.kept;
  if (!kept) return null;
  const [n, price, leave] = kept;
  return (
    <div className="row between small wrap" style={{ gap: 8 }}>
      <span>
        {tr("{{n}} customers still pay {{v0}}. At today's price about {{leave}} would cancel.", {
          n: fmtN(n),
          v0: fmt$2(price),
          leave: fmtN(leave),
        })}
      </span>
      <button type="button" className="btn sm" onClick={() => dispatch({ t: "endKept", id: p.id })}>
        {tr("Move them to {{v0}}", { v0: fmt$2(p.price) })}
      </button>
    </div>
  );
}

/** What whoever answers for prices would charge, what they expect from it, and where the other chiefs disagree. */
export function PriceReview({ s, p, keep }: { s: GameState; p: Product; keep: boolean }) {
  const { who, seat, skill, all, auto } = priceReview(s),
    r = all.find((x) => x.id === p.id);
  if (!r) return null;
  const only = keep && r.keep,
    { takings, buyers } = only || r;
  const name = (id: string) => person(s, id)?.name.split(" ")[0] ?? "";
  return (
    <section className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
      <div className="row between small">
        <b>
          {seat && who ? tr("{{name}} ({{seat}}) on the price", { name: name(who), seat: tr(seat) }) : tr("Your own read of the price")}
        </b>
        <Pill k={r.says === "hold" ? "good" : "info"}>
          {r.says === "hold"
            ? tr("Keep it")
            : r.says === "raise"
              ? tr("Raise to {{v0}}", { v0: fmt$2(r.to) })
              : tr("Cut to {{v0}}", { v0: fmt$2(r.to) })}
        </Pill>
      </div>
      <p className="small">{say(r.why)}</p>
      {r.says !== "hold" && (
        <div className="row between small wrap" style={{ gap: 8 }}>
          <span>
            {tr("Expected in a year: revenue {{takings}}, customers {{buyers}}", { takings: span(takings), buyers: span(buyers) })}
          </span>
          <button type="button" className="btn sm" onClick={() => dispatch({ t: "price", id: p.id, price: r.to, keep })}>
            {tr("Set {{v0}}", { v0: fmt$2(r.to) })}
          </button>
        </div>
      )}
      {r.others.map((v) => (
        <p key={v.who} className="small mute">
          {tr("{{name}} ({{seat}}) would charge {{v0}}: {{why}}.", {
            name: name(v.who),
            seat: tr(v.seat),
            v0: fmt$2(v.to),
            why: say(v.why),
          })}
        </p>
      ))}
      {r.side && (
        <p className="small mute">{tr("{{name}} (CSO) backs {{who}}'s price.", { name: name(r.side[0]), who: name(r.side[1]) })}</p>
      )}
      {seat && who && (
        <label className="row small" style={{ gap: 6, flexWrap: "nowrap" }}>
          <input type="checkbox" checked={auto} onChange={(e) => dispatch({ t: "priceAuto", v: e.target.checked })} />
          {tr("Let {{name}} make changes of up to 10% on any product without asking", { name: name(who) })}
        </label>
      )}
      <p className="dim tiny">
        {seat
          ? tr("Judgement: {{word}} ({{n}}/100)", { word: tr(judgement(skill)), n: Math.round(skill) })
          : tr("A CMO, or else a VP of Sales, a Chief Product Officer or a CEO, reads buyers better and reviews every price each quarter.")}
      </p>
    </section>
  );
}
