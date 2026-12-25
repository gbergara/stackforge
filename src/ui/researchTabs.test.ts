// [#254] Research groups technologies into subtabs to cut scrolling; only the chosen group is shown.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { Research } from "./screens/Research";

const view = (tab: string, group?: string) => {
  sessionStorage.setItem("sf.deep.resTab", tab);
  if (group) sessionStorage.setItem("sf.deep.resGroup", group);
  else sessionStorage.removeItem("sf.deep.resGroup");
  return renderToStaticMarkup(createElement(Research, { s: newGame(254, undefined, undefined, 2012), go: () => {} } as never));
};

describe("[#254] research technology subtabs", () => {
  it("has one subtab per technology group", () => {
    const html = view("tech", "backend");
    for (const g of ["Backend", "Frontend", "Client", "Database", "Hosting"]) expect(html).toContain(`>${g}<`);
  });

  it("only renders the selected group's technologies", () => {
    const backend = view("tech", "backend");
    expect(backend).toContain("Python · Django");
    expect(backend).not.toContain(">React<");
    expect(backend).not.toContain(">SQLite<");

    const frontend = view("tech", "frontend");
    expect(frontend).toContain(">React<");
    expect(frontend).not.toContain("Python · Django");

    const database = view("tech", "db");
    expect(database).toContain(">SQLite<");
    expect(database).not.toContain(">React<");

    const hosting = view("tech", "host");
    expect(hosting).toContain("Serverless functions");
    expect(hosting).not.toContain(">React<");
  });

  it("keeps Overview separate from the technology catalogue", () => {
    const overview = view("overview");
    expect(overview).toContain("Innovation time");
    expect(overview).not.toContain(">SQLite<");
  });
});
