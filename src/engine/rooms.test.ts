// [#270] Rooms and bathrooms in listing labels (how many a size has: dzygar/game/src/property.rs).
import { expect, it } from "vitest";
import { listingLabel } from "./homes";

it("[#270] shows rooms, baths and size in labels", () => {
  const l = listingLabel({ type: "flat", area: "Eixample", m2: 75, rooms: 2, baths: 1 });
  expect(l).toContain("2 rooms");
  expect(l).toContain("1 baths");
  expect(l).toContain("75 m²");
});
