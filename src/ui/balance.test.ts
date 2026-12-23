import { describe, it, expect } from "vitest";
import { balancedCols } from "./balance";
// room for 5 cards of 220px + 10px gaps in 1140px
describe("M130 balanced card grids", () => {
  it("evens out wrapped rows and keeps a single row at normal width", () => {
    expect(balancedCols(6, 1140)).toBe(3); // 3 + 3, not 5 + 1
    expect(balancedCols(7, 1140)).toBe(4); // 4 + 3
    expect(balancedCols(11, 1140)).toBe(4); // 4 + 4 + 3
    expect(balancedCols(10, 1140)).toBe(5);
    expect(balancedCols(1, 1140)).toBe(5); // one listing stays card-sized
    expect(balancedCols(3, 1140)).toBe(5);
    expect(balancedCols(4, 300)).toBe(1);
  });
});
