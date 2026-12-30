import { useEffect, useRef, useState } from "react";
import { type GameState, fmt$, shortDate } from "../engine";
import { eventBlock, eventCost } from "../engine/events";
import { displayFeed } from "../engine/feedText";
import { tr, tx } from "../i18n";
import { Backdrop, openDeep } from "./kit";
import { afterChoice } from "./links";
import { dispatch } from "./store";

export function DecisionInbox({ s }: { s: GameState }) {
  const pending = s.feed.filter((f) => f.choices?.length && !f.done);
  const [id, setId] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const finish = (next: string) => {
    setId(next);
    if (!next) requestAnimationFrame(() => (trigger.current ?? document.getElementById("alerts-button"))?.focus({ preventScroll: true }));
  };
  const selected = pending.find((f) => f.id === id);
  if (!pending.length) return null;
  return (
    <>
      <button
        className="btn sm primary"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => {
          setId(pending[0].id);
        }}
      >
        {tr("{{open}} to decide", { open: pending.length })}
      </button>
      {selected && <DecisionReview s={s} id={id} select={finish} />}
    </>
  );
}

export function DecisionReview({ s, id, select }: { s: GameState; id: string; select: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<number>();
  const pending = s.feed.filter((f) => f.choices?.length && !f.done);
  const item = pending.find((f) => f.id === id);
  const close = () => {
    ref.current?.close();
    select("");
  };
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  if (!item) return null;
  const f = displayFeed(item);
  const selectedAction = choice == null ? undefined : item.choices?.[choice]?.action;
  const selectedBlocked = selectedAction?.t === "holdEvent" && !!eventBlock(s, selectedAction.k, selectedAction.team);
  return (
    <Backdrop close={close}>
      <dialog className="decision-review" ref={ref} aria-labelledby="decision-title" onCancel={close}>
        <div className="stack">
          <div className="row between">
            <span className="eyebrow">
              {tr("Decision")} · {shortDate(s, f.day)}
            </span>
            <button className="btn sm ghost" onClick={close} title={tr("Later (Esc): it waits in the inbox")}>
              {tr("Later")}
            </button>
          </div>
          {pending.length > 1 && (
            <select
              value={id}
              aria-label={tr("Pending decisions")}
              onChange={(e) => {
                setChoice(undefined);
                select(e.target.value);
              }}
            >
              {pending.map((x) => (
                <option key={x.id} value={x.id}>
                  {tx(displayFeed(x).title)}
                </option>
              ))}
            </select>
          )}
          <h2 id="decision-title">{tx(f.title)}</h2>
          <p>{tx(f.text)}</p>
          {f.choices!.map((c, i) => {
            const a = c.action;
            const block = a.t === "holdEvent" ? eventBlock(s, a.k, a.team) : "";
            return (
              <div key={i} className="stack" style={{ gap: 3 }}>
                <button className="btn" aria-pressed={choice === i} disabled={!!block} onClick={() => setChoice(i)}>
                  {choice === i ? "✓ " : ""}
                  {a.t === "holdEvent"
                    ? tr("{{choice}} · {{cost}}", { choice: tx(c.label), cost: fmt$(eventCost(s, a.k, a.team).cost) })
                    : tx(c.label)}
                </button>
                {block && <span className="small warn">{block}</span>}
              </div>
            );
          })}
          <button
            className="btn primary"
            disabled={!selectedAction || selectedBlocked}
            onClick={() => {
              if (choice != null && selectedAction) {
                const nx = afterChoice(selectedAction);
                dispatch({ t: "resolve", feed: id, choice });
                if (s.feed.find((f) => f.id === id)?.done) {
                  if (nx) openDeep(nx.go, nx.tabs);
                  close();
                }
              }
            }}
          >
            {tr("Confirm reply")}
          </button>
          <span className="small dim">{tr("Your reply stays in Mail. The game keeps running while you decide.")}</span>
        </div>
      </dialog>
    </Backdrop>
  );
}
