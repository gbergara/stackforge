export interface PropEv {
  d: number;
  t: string;
  v?: number;
}
/** Money a property moved, from when tracking began: up = paid upfront (down payment, taxes, deposit), reno =
 * renovations, run = rent or mortgage + upkeep (+ owner costs and tax for rentals), inc = rent received from tenants,
 * back = what came back at the end (net sale after the mortgage, or the deposit). */
export interface PropCF {
  up: number;
  reno: number;
  run: number;
  inc: number;
  back: number;
  from: number /** started after the property was acquired: the purchase isn't included */;
  part?: boolean;
}
export interface PropRec {
  cf?: PropCF;
  id: string;
  name: string;
  kind: "office" | "cowork" | "home" | "rental";
  city?: string;
  ev: PropEv[];
  vals: [number, number][];
  closed?: number;
  snap?: Record<string, unknown>;
}
