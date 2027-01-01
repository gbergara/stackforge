// [M63] The homes you own besides the one you live in, on Dzygar (dzygar/game/src/property.rs): what each brings a month is
// in `life()`.
import type { GameState } from "./types";

export interface Property {
  id: string;
  /** [#270] precomputed OpenStreetMap building id */
  osmId?: string;
  rooms?: number;
  baths?: number;
  type: string;
  area: string;
  value: number;
  paid: number;
  since: number;
  loan: { bal: number; rate: number; pay: number; left: number; months: number /** [#111] the lending bank */; bank?: string } | null;
  tenant: {
    rent: number;
    until: number;
    arrears: number;
    since: number /** [M120] gave notice: moves out on this day */;
    out?: number;
  } | null;
  vacantSince: number;
  /** [M77] price and rent factors from its listing; city, size */
  f?: number;
  fr?: number;
  city?: string;
  m2?: number;
  /** [M99] own drift (log) and the city cycle when bought */ idio?: number;
  cyc0?: number;
  tipDay?: number;
  /** [M120] let (looking for or with a tenant) or kept empty; older saves: let. noRenew: the lease isn't renewed */
  use?: "let" | "empty";
  noRenew?: boolean;
  cond?: number;
}
export const isLet = (p: Property) => (p.use ?? "let") === "let";
export const lets = (s: GameState): Property[] => s.props ?? [];
