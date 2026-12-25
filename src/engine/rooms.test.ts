// [#270] Room/bath count derivation from type and m², reflected in listing labels.
import { describe, expect, it } from "vitest";
import { listingLabel, roomsOf } from "./homes";

describe("[#270] home rooms from m²", () => {
  it("scales rooms and bathrooms realistically by type and size", () => {
    expect(roomsOf("studio", 40)).toEqual({ rooms: 1, baths: 1 });
    expect(roomsOf("flat", 55)).toEqual({ rooms: 1, baths: 1 });
    expect(roomsOf("flat", 75)).toEqual({ rooms: 2, baths: 1 });
    expect(roomsOf("attic", 110)).toEqual({ rooms: 3, baths: 1 });
    expect(roomsOf("attic", 140)).toEqual({ rooms: 4, baths: 2 });
    expect(roomsOf("house", 160)).toEqual({ rooms: 5, baths: 2 });
    expect(roomsOf("house", 200)).toEqual({ rooms: 6, baths: 3 });
  });
  it("shows rooms and baths in labels and derives for old saves with no stored counts", () => {
    const l = listingLabel({ type: "flat", area: "Eixample", m2: 75 });
    expect(l).toContain("2 rooms");
    expect(l).toContain("1 baths");
    expect(l).toContain("75 m²");
  });
});
