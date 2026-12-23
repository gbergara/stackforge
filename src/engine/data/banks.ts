// [M146] Banks you can choose for your personal account and for each business account (issue #15).
// Spanish banks with their real founding, merger and rename years; fees and rates are typical of each kind of bank
// in its era (Banco de España, Memoria de Reclamaciones and Portal del Cliente Bancario fee surveys), not exact tariffs.
import { perLang, tr } from "../../i18n/core";
export interface Bank {
  id: string; n: string; cc: string; kind: "bank" | "savings" | "online" | "neo";
  from: number; to?: number; /** where accounts go when it merges or is renamed */ next?: string;
  /** monthly fee, personal / business (€ of 1998, × price index) */ fee: number; biz: number;
  /** personal overdraft rate, a year */ od: number;
  /** online banking from (year) */ web: number;
  /** days to open a business account */ open: number;
  note: string;
}
export const BANKS: Bank[] = perLang(() => [
  { id: "lacaixa", n: "la Caixa", cc: "ES", kind: "savings", from: 1990, to: 2011, next: "caixabank", fee: 1.5, biz: 9, od: 0.2, web: 1996, open: 5, note: tr("Spain's biggest savings bank, a branch on every corner; Línea Abierta internet banking from 1996.") },
  { id: "caixabank", n: "CaixaBank", cc: "ES", kind: "bank", from: 2011, fee: 3, biz: 12, od: 0.2, web: 2011, open: 3, note: tr("la Caixa's banking business, listed in 2011; took over Bankia in 2021.") },
  { id: "cajamadrid", n: "Caja Madrid", cc: "ES", kind: "savings", from: 1990, to: 2011, next: "bankia", fee: 1.5, biz: 9, od: 0.21, web: 1999, open: 5, note: tr("Madrid's savings bank; merged into Bankia in 2010–2011.") },
  { id: "bankia", n: "Bankia", cc: "ES", kind: "bank", from: 2011, to: 2021, next: "caixabank", fee: 3, biz: 12, od: 0.21, web: 2011, open: 3, note: tr("Born from Caja Madrid and six other savings banks; rescued in 2012; merged into CaixaBank in 2021.") },
  { id: "bbv", n: "BBV", cc: "ES", kind: "bank", from: 1990, to: 2000, next: "bbva", fee: 2, biz: 12, od: 0.22, web: 1998, open: 4, note: tr("Banco Bilbao Vizcaya; merged with Argentaria into BBVA (2000).") },
  { id: "bbva", n: "BBVA", cc: "ES", kind: "bank", from: 2000, fee: 3, biz: 13, od: 0.22, web: 2000, open: 3, note: tr("BBV and Argentaria merged in 2000; a mobile-banking leader in the 2010s.") },
  { id: "santander", n: "Banco Santander", cc: "ES", kind: "bank", from: 1990, to: 1999, next: "bsch", fee: 2, biz: 12, od: 0.22, web: 1997, open: 4, note: tr("Merged with Banco Central Hispano in 1999.") },
  { id: "bsch", n: "BSCH", cc: "ES", kind: "bank", from: 1999, to: 2007, next: "santander2", fee: 2.5, biz: 12, od: 0.22, web: 1999, open: 4, note: tr("Banco Santander Central Hispano, renamed Banco Santander in 2007.") },
  { id: "santander2", n: "Banco Santander", cc: "ES", kind: "bank", from: 2007, fee: 3.5, biz: 14, od: 0.22, web: 2007, open: 3, note: tr("Took over Banco Popular for €1 in 2017.") },
  { id: "popular", n: "Banco Popular", cc: "ES", kind: "bank", from: 1990, to: 2017, next: "santander2", fee: 2, biz: 10, od: 0.21, web: 1999, open: 4, note: tr("A bank for small firms; resolved and sold to Santander in June 2017.") },
  { id: "bankinter", n: "Bankinter", cc: "ES", kind: "bank", from: 1990, fee: 1, biz: 8, od: 0.19, web: 1996, open: 3, note: tr("Early on the phone and the internet; popular with small businesses.") },
  { id: "openbank", n: "Openbank", cc: "ES", kind: "online", from: 1995, fee: 0, biz: 0, od: 0.18, web: 1996, open: 2, note: tr("Santander's phone bank (1995), then online: no branches, no fees.") },
  { id: "ing", n: "ING Direct", cc: "ES", kind: "online", from: 1999, fee: 0, biz: 0, od: 0.17, web: 1999, open: 2, note: tr("The Dutch online bank arrived in Spain in 1999 with fee-free accounts. Business accounts only for the self-employed.") },
  { id: "evo", n: "EVO Banco", cc: "ES", kind: "online", from: 2012, fee: 0, biz: 0, od: 0.18, web: 2012, open: 2, note: tr("Launched in 2012 from the savings bank Novagalicia.") },
  { id: "hansa", n: "Hansapank", cc: "EE", kind: "bank", from: 1991, to: 2009, next: "swedbank", fee: 1, biz: 6, od: 0.18, web: 1996, open: 3, note: tr("Estonia's biggest bank, an early internet-banking leader; renamed Swedbank in 2009.") },
  { id: "swedbank", n: "Swedbank", cc: "EE", kind: "bank", from: 2009, fee: 1.5, biz: 7, od: 0.18, web: 2009, open: 3, note: tr("Hansapank's new name from 2009. Strict with e-resident companies.") },
  { id: "lhv", n: "LHV Pank", cc: "EE", kind: "bank", from: 2009, fee: 1, biz: 6, od: 0.17, web: 2009, open: 5, note: tr("An Estonian bank from a brokerage (bank licence 2009); opens accounts for many e-resident companies.") },
  { id: "n26", n: "N26", cc: "*", kind: "neo", from: 2016, fee: 0, biz: 0, od: 0.13, web: 2016, open: 1, note: tr("German mobile bank with a full banking licence (2016), across the euro area.") },
  { id: "revolut", n: "Revolut", cc: "*", kind: "neo", from: 2018, fee: 0, biz: 7, od: 0.15, web: 2018, open: 1, note: tr("A UK fintech; EU banking licence from Lithuania (2018). Cheap foreign exchange.") },
  { id: "local", n: tr("A high-street bank"), cc: "*", kind: "bank", from: 1990, fee: 2, biz: 12, od: 0.2, web: 1999, open: 4, note: tr("The big bank on the main street where you live.") },
  { id: "localsav", n: tr("A local savings bank"), cc: "*", kind: "savings", from: 1990, fee: 1.5, biz: 9, od: 0.2, web: 2000, open: 5, note: tr("A savings or cooperative bank: close to small firms, slower online.") },
]);
export const bankById = (id?: string) => BANKS.find((b) => b.id === id);
