// [#18] Work permits decided today: hires join, moves happen, refusals are explained. And future EU accessions as news.
import { feedMsg } from "../i18n/messages";
import type { GameState } from "./types";
import { feed, firstName, rng } from "./core";
import { CNAME } from "./data/people";
import { CANDIDATES, NEW_MEMBER_OPEN } from "./data/permits";
import { admitHire } from "./hiring";
import { tryCompleteMove } from "./relocation";
import { accession, ymd } from "./permits";
import { logCareer } from "./people";
import { decideResidence } from "./residence";
import { decideBuyPermit } from "./buyRules";

export function permitTick(s: GameState) {
  const today = ymd(s);
  for (const [cc] of CANDIDATES)
    if (accession(s, cc) === today) {
      const c = CNAME[cc] ?? cc;
      feed(
        s,
        "",
        feedMsg("{{country}} joins the EU", { country: c }),
        feedMsg(
          "Its citizens can work in most member states without a permit in {{years}} years (Germany and Austria after 7), and EU citizens can work there from today.",
          { years: NEW_MEMBER_OPEN },
        ),
      );
    }
  if (!s.permits?.length) return;
  const due = s.permits.filter((x) => x.ready <= s.day);
  if (!due.length) return;
  s.permits = s.permits.filter((x) => x.ready > s.day);
  const r = rng(s);
  for (const pm of due) {
    const country = CNAME[pm.dest] ?? pm.dest,
      route = { key: pm.routeName };
    if (pm.kind === "prop") {
      decideBuyPermit(s, pm, r.chance(1 - pm.refuse));
      continue;
    }
    if (pm.kind === "stay") {
      decideResidence(s, pm, r.chance(1 - pm.refuse));
      continue;
    }
    if (pm.kind === "move") {
      const p = s.people.find((x) => x.id === pm.pid),
        o = s.offices.find((x) => x.id === pm.office);
      if (!p || !o) continue; // they left, or the office is gone: nothing to do
      if (!r.chance(1 - pm.refuse)) {
        logCareer(s, p, "no", `Work permit for ${country} refused`);
        feed(
          s,
          "bad",
          feedMsg("{{name}}'s work permit was refused", { name: p.name }),
          feedMsg(
            "The {{route}} for {{country}} was turned down, so {{first}} stays where they are. You paid the fees; you can try again from their card.",
            { route, country, first: firstName(p) },
          ),
        );
        continue;
      }
      tryCompleteMove(s, p, o.id, pm.salary ?? p.salary, true);
      continue;
    }
    const h = pm.hire;
    if (!h) continue;
    if (!r.chance(1 - pm.refuse)) {
      feed(
        s,
        "bad",
        feedMsg("{{name}}'s work permit was refused", { name: pm.name }),
        feedMsg(
          "The {{route}} for {{country}} was turned down, so they can't join. You could still hire them remote, from where they live.",
          { route, country },
        ),
      );
      continue;
    }
    admitHire(s, h);
  }
}
