// [#75] The player can name an office; the name shows on top of the listing name everywhere it's shown.
import { act } from "../../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame, serialize, deserialize } from "../../engine";
import { registerNow } from "../../engine/incorporation";
import { officeName } from "../../engine/offices";
import { workPlace } from "../../engine/people";
import { Mine, Offices } from "./Offices";

it("names an office, shows it with the listing name under it, and clears back to the listing name", () => {
  const s = newGame(71);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 100000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  const o = s.offices[0],
    listing = o.name;
  act(s, { t: "nameOffice", id: o.id, name: "  Testco HQ Barcelona  " });
  expect(o.label).toBe("Testco HQ Barcelona");
  expect(o.name).toBe(listing);
  expect(officeName(o)).toBe("Testco HQ Barcelona");
  expect(workPlace(s, s.people[0]).l).toContain("Testco HQ Barcelona");
  const html = renderToStaticMarkup(createElement(Offices, { s } as never));
  expect(html).toContain("<b>Testco HQ Barcelona</b>");
  expect(html).toContain(listing);
  expect(renderToStaticMarkup(createElement(Mine, { s, o } as never))).toContain('value="Testco HQ Barcelona"');
  expect(deserialize(serialize(s)).offices[0].label).toBe("Testco HQ Barcelona");
  act(s, { t: "nameOffice", id: o.id, name: "" });
  expect(o.label).toBeUndefined();
  expect(officeName(o)).toBe(listing);
});
