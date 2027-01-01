import { tr } from "../i18n/core";
import type { JobClauses, GameState } from "./types";

export const NO_CLAUSES: JobClauses = { nc: 0, ip: false, conf: false };
export const template = (s: GameState): JobClauses => s.jobClauses ?? NO_CLAUSES;
export const clauseText = (c: JobClauses) =>
  [
    c.nc ? tr("{{n}}-month non-compete", { n: c.nc }) : tr("no non-compete"),
    c.ip ? tr("IP assignment") : tr("no IP assignment"),
    c.conf ? tr("confidentiality") : tr("no confidentiality"),
  ].join(", ");
