// The Engine screen lists each source as its own bullet, with a link where it can have one.
import { describe, expect, it } from "vitest";
import { DOCS } from "../engine/docs";
import { refLink, splitRefs } from "./refs";

describe("Engine screen references", () => {
  it("splits a line into one bullet per document, never inside brackets", () => {
    expect(splitRefs(DOCS.find((d) => d.id === "reputation")!.ref)).toHaveLength(3);
    expect(splitRefs("A (see x; y) here; Smith, J. (2001). T. Jones, K. (2002). U.")).toEqual([
      "A (see x; y) here",
      "Smith, J. (2001). T.",
      "Jones, K. (2002). U.",
    ]);
    for (const d of DOCS) expect(splitRefs(d.ref).length).toBeGreaterThan(0);
  });
  it("links a DOI, a web address or a dated work, and nothing else", () => {
    expect(refLink("See 10.5465/AMJ.2005.19573108.")).toBe("https://doi.org/10.5465/AMJ.2005.19573108");
    expect(refLink("At https://example.org/a.")).toBe("https://example.org/a");
    expect(refLink("Bass, F. (1969). A new product growth model.")).toMatch(/^https:\/\/scholar\.google\.com\/scholar\?q=Bass/);
    expect(refLink("The values are game tuning")).toBeNull();
  });
});
