// [M147] Tax paperwork for a registered business (fixes #16): who files your returns. Your Finance staff, else your
// accountant for a fee per job, else you, losing working days (dzygar/game/src/tax_returns.rs; sources in docs.ts).
import { ask } from "./ask";
import { FIRM_KINDS } from "./data/gestorias";
import type { GameState } from "./types";

/** Who could file them: the country, the working days a return and the yearly one take you, how often you'd get one wrong,
 * whether Finance does it, and the accountants on offer with what each asks. */
export const accountants = (s: GameState) => {
  const page = ask<{
    cc: string;
    days: number;
    yearlyDays: number;
    wrong: number;
    finance: boolean;
    firms: { id: string; name: string; fee: number; yearly: number }[];
  }>(s, { q: "accountants" });
  return { ...page, firms: page.firms.map((f) => ({ ...FIRM_KINDS.find((k) => k.id === f.id)!, ...f })) };
};
