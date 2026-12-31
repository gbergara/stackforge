export interface PermitLog {
  kind: "stay" | "prop";
  dest: string;
  routeName: string;
  start: number;
  ready: number;
  ok: boolean;
  decided: number;
}
