import { t as translate, tr, tx } from "../i18n/core";
import { type FeedText, plain, say } from "../i18n/messages";
import type { Activity, TaskKind } from "./types";

export type ProductWork = "sales" | "marketing" | "support" | "ops" | "sre" | "sec" | "bugs" | "refactor";
export type TaskContext = { client: string } | { product: string; feature?: string } | { product: string; migration: string };

export type ActivityDetail =
  | { kind: ProductWork; product: string }
  | { kind: "task"; context: TaskContext; task: TaskKind; tech?: string | null; pace?: number }
  | { kind: "waiting"; context: TaskContext; tasks: TaskKind[]; busy: boolean }
  | { kind: "account" | "employer" | "placed"; client: string }
  | { kind: "teaching" | "paperwork" | "finance" | "brand" | "prospecting" | "bizdev" }
  | { kind: "hr"; openings: number }
  | { kind: "research" | "innovation"; topic?: string }
  | { kind: "strategy"; title?: FeedText }
  | { kind: "legal"; pending: number; contractors: number }
  | { kind: "department"; department: string; count: number }
  | { kind: "lead"; team: string }
  | { kind: "switch"; count: number };

function format(detail: ActivityDetail, t: typeof tr, compact = false): string {
  const d = detail;
  switch (d.kind) {
    case "sales":
      return compact ? t("Sales") : t("Sales: {{product}}", d);
    case "marketing":
      return compact ? t("Marketing") : t("Marketing: {{product}}", d);
    case "support":
      return compact ? t("Support") : t("Support: {{product}}", d);
    case "ops":
      return compact ? t("Operations") : t("Operations: {{product}}", d);
    case "sre":
      return compact ? t("Reliability engineering") : t("Reliability engineering: {{product}}", d);
    case "sec":
      return compact ? t("Security") : t("Security: {{product}}", d);
    case "bugs":
      return compact ? t("Fixing bugs") : t("Fixing bugs: {{product}}", d);
    case "refactor":
      return compact ? t("Refactoring") : t("Refactoring: {{product}}", d);
    case "account":
      return t("Account management: {{client}}", d);
    case "employer":
      return t("Day job: {{client}}", d);
    case "placed":
      return t("At the client: {{client}}", d);
    case "teaching":
      return t("Teaching yourself");
    case "paperwork":
      return t("Paperwork: tax returns");
    case "finance":
      return t("Finance: books, forecasts and collections");
    case "brand":
      return t("Marketing: company brand");
    case "prospecting":
      return t("Business development: looking for clients");
    case "bizdev":
      return t("Business development: finding clients");
    case "hr":
      return !d.openings
        ? t("HR: onboarding, reviews, stay interviews")
        : d.openings === 1
          ? t("Recruiting for 1 open role, and HR")
          : t("Recruiting for {{openings}} open roles, and HR", d);
    case "research":
      return d.topic ? t("Research: {{topic}}", d) : t("Research: done");
    case "innovation":
      return d.topic ? t("Innovation time: {{topic}}", d) : t("Innovation time: research");
    case "strategy":
      return d.title ? t("Strategy: {{title}}", { title: t === tr ? say(d.title) : plain(d.title) }) : t("Setting the company's strategy");
    case "legal":
      return d.pending
        ? t("Legal: registering {{v0}}", { v0: d.pending === 1 ? t("a subsidiary") : t("{{pending}} subsidiaries", d) })
        : d.contractors
          ? t("Legal: reviewing {{b2b}} contractor agreements", { b2b: d.contractors })
          : t("Legal: contracts, compliance and IP");
    case "department":
      // [Run 0.72.2] a head with nobody in their department still does the seat's company-wide work
      return d.count === 0
        ? t("Running {{department}} for the whole company", { department: t(d.department) })
        : d.count === 1
          ? t("Leading {{department}} (1 person)", { department: t(d.department) })
          : t("Leading {{department}} ({{count}} people)", { department: t(d.department), count: d.count });
    case "lead":
      return t("Leading {{team}}", d);
    case "switch":
      return t("Switching between {{count}} projects", d);
    case "task":
    case "waiting": {
      const c = d.context;
      let work: string;
      if ("client" in c) work = c.client;
      else if ("migration" in c)
        work = t("Moving {{product}} to {{migration}}", { product: c.product, migration: c.migration || t("new tech") });
      else {
        const feature = tx(c.feature) ?? t("Feature");
        work = compact ? feature : t("{{feature}} · {{product}}", { feature, product: c.product });
      }
      if (d.kind === "waiting") {
        const tasks = d.tasks.map((k) => t(k)).join(", ");
        return d.busy
          ? t("{{work}} · waiting: colleagues are on the {{tasks}} left", { work, tasks })
          : t("{{work}} · waiting: what's left ({{tasks}}) isn't work their role does", { work, tasks });
      }
      const task = d.tech ? t("{{task}} ({{tech}})", { task: t(d.task), tech: d.tech }) : t(d.task);
      return d.pace == null
        ? t("{{work}} · {{task}}", { work, task })
        : t("{{work}} · {{task}} · side skill, {{pace}}% pace", { work, task, pace: d.pace });
    }
  }
}

// Keep the English label as the historical skill-gain key and old-save fallback.
const english: typeof tr = (key, params) => (params ? translate(key, { ...params, lng: "en" }) : key);
export function activity(detail: ActivityDetail) {
  return { detail, label: format(detail, english) };
}
export function activityLabel(a: Activity, compact = false) {
  return a.detail ? format(a.detail, tr, compact) : a.label;
}

export const activityLabels = () => [
  tr("Design"),
  tr("Backend"),
  tr("Frontend"),
  tr("Mobile"),
  tr("QA"),
  tr("Ops"),
  tr("Bugfix"),
  tr("Refactor"),
  tr("Run"),
  tr("engineering"),
  tr("infrastructure"),
  tr("quality"),
  tr("design"),
  tr("product"),
  tr("sales"),
  tr("marketing"),
  tr("customer success"),
  tr("finance"),
  tr("people"),
  tr("legal"),
  tr("exec"),
  tr("founder"),
];
