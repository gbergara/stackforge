import type { Eng } from "./employment";
import type { Applicant, Inbound, JobPost, RoleId } from "./types";
import { ROLES } from "./data/people";

/** [#18] A hire who said yes, waiting to be taken on (now, or when their work permit comes). */
export interface PendingHire {
  src: "offer" | "inbound";
  a: Applicant | Inbound;
  role: RoleId;
  sal: number;
  eng?: Eng;
  provider?: string;
  mode: JobPost["remote"];
  mgr?: boolean;
  lvl?: number;
  office?: string;
  team: string;
}
export const ROLE_OPTIONS = ROLES.filter((r) => r.id !== "founder");
