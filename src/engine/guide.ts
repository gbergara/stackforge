import type { GameState } from "./types";
import { isMinor } from "./age";
import { tr } from "../i18n/core";

export type Goal = "computer" | "learn" | "gig" | "register" | "product" | "hire";
export interface GuideState {
  hidden?: boolean;
  skipped?: Goal[];
}

interface Step {
  id: Goal;
  done: boolean;
  title: string;
  detail: string;
  button: string;
  screen: string;
  tab?: string;
}

/** Read the same milestones for new players, returning players and older saves. */
export function firstSteps(s: GameState) {
  const me = s.people.find((p) => p.founder)!;
  const pc = me.gear.pc !== "nopc";
  const active = s.contracts.length > 0;
  const paperwork = !s.company || s.company.form === "sole" || !s.bank;
  const steps: Step[] = [
    {
      id: "computer",
      done: pc,
      title: tr("Get a computer"),
      detail: tr("A used computer lets you start working while keeping more savings for living costs."),
      button: tr("Browse equipment"),
      screen: s.company ? "company" : "life",
      tab: "gear",
    },
    {
      id: "learn",
      done: me.sk.some((x) => x >= 1),
      title: tr("Earn your first skill point"),
      detail: pc
        ? tr("Let time run on workdays. Between jobs you study on your own. Check your skills on your team card.")
        : tr("Get a computer first so you can practice between jobs."),
      button: pc ? tr("View skills") : tr("Browse equipment"),
      screen: pc ? "team" : s.company ? "company" : "life",
      tab: pc ? "people" : "gear",
    },
    {
      id: "gig",
      done: s.gigsDone > 0 || !!s.pastCos?.some((c) => (c.gigsDone ?? 0) > 0),
      title: tr("Deliver your first gig"),
      detail: active
        ? tr("Watch the deadline and let your team finish the work. Delivery counts even before payment arrives.")
        : tr("Look for a small job that matches your skills. Check the deadline before accepting."),
      button: active ? tr("Track delivery") : tr("Browse offers"),
      screen: "work",
      tab: active ? "active" : "offers",
    },
    {
      id: "register",
      done: !!s.company || !!s.pastCos?.length,
      title: tr("Register your business"),
      detail: s.incorp
        ? tr("Finish the remaining paperwork to complete registration.")
        : isMinor(s)
          ? tr(
              "You're under 18: register as a sole trader now (with your parents' consent); a limited company waits until you come of age.",
            )
          : tr("Compare setup costs and monthly expenses. Choose a limited company if you plan to hire."),
      button: tr("Open paperwork"),
      screen: "company",
      tab: "paper",
    },
    {
      id: "product",
      done: !!s.products.length || !!s.retired?.length || !!s.pastCos?.some((c) => c.products > 0),
      title: tr("Start your first product"),
      detail: tr("Pick one essential feature, choose a technology stack and a business model, then start development."),
      button: tr("Design a product"),
      screen: "products",
    },
    {
      id: "hire",
      done: s.people.some((p) => !p.founder) || !!s.exits?.length,
      title: tr("Make your first hire"),
      detail:
        !s.company || s.company.form === "sole"
          ? tr("Register or convert to a limited company before hiring.")
          : !s.bank
            ? tr("Open a business bank account before posting a job.")
            : tr("Post a job, review applicants and hire someone. Choose remote work if you have no spare desks."),
      button: paperwork ? tr("Open paperwork") : tr("Open hiring"),
      screen: paperwork ? "company" : "team",
      tab: paperwork ? "paper" : "hiring",
    },
  ];
  const pending = steps.filter((x) => !x.done);
  return {
    total: steps.length,
    completed: steps.length - pending.length,
    next: pending.find((x) => !s.guide?.skipped?.includes(x.id)),
    hidden: !!s.guide?.hidden,
  };
}
