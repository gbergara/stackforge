// [#34] What a product manager's test found out about a feature, or how long it has left.
import type { GameState } from "../engine";
import type { Feature } from "../engine/types";
import { tr } from "../i18n/core";
import { Pill } from "./kit";

export function TestPill({ s, f }: { s: GameState; f: Feature }) {
  if (f.test) {
    const left = Math.max(0, f.test.from + f.test.days - s.day);
    return (
      <Pill
        k="info"
        title={f.test.how === "ab" ? tr("An A/B test with real users") : tr("Customer interviews (right about 9 times in 10)")}
      >
        {tr("Testing · {{v0}} days left", { v0: left })}
      </Pill>
    );
  }
  if (f.seen === 2) return <Pill k="good">{tr("A hit")}</Pill>;
  if (f.seen === 1) return <Pill>{tr("Average")}</Pill>;
  if (f.seen === 0) return <Pill k="bad">{tr("Nobody would use it")}</Pill>;
  return <span className="mute small">{tr("Not tested")}</span>;
}
