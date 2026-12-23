// Your private life: homes and cars across the years, at Spanish market prices.
/** Average rent, € per m² a month (Spain). From 2007: idealista national asking rents. Before idealista's series
 *  (2006) the anchors are price × the Banco de España gross rental yield ÷ 12: ≈7% in 1998 (6.5% in early 2000, falling),
 *  ≈6% in 2003, so a 1998 buy-to-let yields ≈7% gross, not 9% (fixes #37). */
export const RENT_M2: [number, number][] = [
  [1998, 4.1],
  [2003, 6.0],
  [2007, 11.5],
  [2014, 7.2],
  [2019, 10.5],
  [2022, 11.3],
  [2025, 14],
];
/** Average price of free-market housing, € per m² (Ministerio de Vivienda / MITMA series anchors). */
export const PRICE_M2: [number, number][] = [
  [1998, 700],
  [2003, 1200],
  [2007, 2085],
  [2013, 1460],
  [2019, 1630],
  [2022, 1750],
  [2025, 2050],
];
/** Typical new mortgage rate in Spain (Banco de España, average new-loan rates). */
export const MORT_RATE: [number, number][] = [
  [1998, 5.5],
  [1999, 4.7],
  [2000, 5.8],
  [2003, 3.6],
  [2006, 4.5],
  [2008, 5.8],
  [2009, 2.8],
  [2013, 3.2],
  [2016, 2.0],
  [2021, 1.5],
  [2023, 3.8],
  [2025, 3.0],
];
export const interp = (t: [number, number][], y: number) => {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    const [y0, v0] = t[i - 1],
      [y1, v1] = t[i];
    if (y <= y1) return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
  }
  return t[t.length - 1][1];
};

export interface Home {
  id: string;
  l: string;
  m2: number;
  mor: number;
  buy: boolean;
  share?: number;
  parents?: boolean;
  note: string;
}
export const HOMES: Home[] = [
  {
    id: "parents",
    l: "Your parents' place",
    m2: 0,
    mor: -4,
    buy: false,
    parents: true,
    note: "No rent, home cooking. You chip in for groceries. Your mother knocks before coming in. Usually.",
  },
  {
    id: "room",
    l: "Room in a shared flat",
    m2: 55,
    share: 0.4,
    mor: -3,
    buy: false,
    note: "Cheap. Flatmates, a shared fridge, and your desk next to the bed.",
  },
  { id: "studio", l: "Studio flat, 40 m²", m2: 40, mor: 0, buy: true, note: "Your own place. The desk is the dining table." },
  { id: "flat", l: "Two-bedroom flat, 75 m²", m2: 75, mor: 3, buy: true, note: "A real home office in the second bedroom." },
  { id: "attic", l: "Penthouse with terrace, 110 m²", m2: 110, mor: 5, buy: true, note: "Light, a terrace for calls, room for guests." },
  { id: "house", l: "House with a garden, 160 m²", m2: 160, mor: 6, buy: true, note: "Space and quiet. Further from the centre." },
];

export interface Car {
  id: string;
  brand: string;
  name: string;
  from: number;
  to: number;
  price: number;
  mor: number;
  ev?: boolean;
}
export const CARS: Car[] = [
  { id: "ibiza1", brand: "SEAT", name: "Ibiza 1.4 (6K)", from: 1993, to: 1997, price: 9500, mor: 1 },
  { id: "clio1", brand: "Renault", name: "Clio 1.2", from: 1990, to: 1997, price: 8500, mor: 1 },
  { id: "golf3", brand: "Volkswagen", name: "Golf III TDI", from: 1993, to: 1997, price: 16000, mor: 2 },
  { id: "e36", brand: "BMW", name: "318i (E36)", from: 1991, to: 1997, price: 26000, mor: 4 },
  { id: "993", brand: "Porsche", name: "911 Carrera (993)", from: 1994, to: 1997, price: 78000, mor: 6 },
  { id: "ibiza2", brand: "SEAT", name: "Ibiza 1.4", from: 1998, to: 2002, price: 10500, mor: 1 },
  { id: "clio2", brand: "Renault", name: "Clio II", from: 1998, to: 2005, price: 11000, mor: 1 },
  { id: "golf4", brand: "Volkswagen", name: "Golf IV TDI", from: 1998, to: 2003, price: 17000, mor: 2 },
  { id: "e46", brand: "BMW", name: "320d (E46)", from: 1998, to: 2005, price: 30000, mor: 4 },
  { id: "996", brand: "Porsche", name: "911 Carrera (996)", from: 1998, to: 2004, price: 82000, mor: 6 },
  { id: "leon1", brand: "SEAT", name: "León 1.9 TDI", from: 1999, to: 2005, price: 15500, mor: 2 },
  { id: "c2000", brand: "Mercedes-Benz", name: "C 220 CDI", from: 2000, to: 2007, price: 32000, mor: 4 },
  { id: "a4b6", brand: "Audi", name: "A4 1.9 TDI", from: 2001, to: 2007, price: 29000, mor: 4 },
  { id: "mini1", brand: "MINI", name: "Cooper", from: 2001, to: 2013, price: 18000, mor: 3 },
  { id: "golf5", brand: "Volkswagen", name: "Golf V", from: 2004, to: 2008, price: 19000, mor: 2 },
  { id: "prius2", brand: "Toyota", name: "Prius (2nd gen)", from: 2004, to: 2009, price: 25000, mor: 3 },
  { id: "997", brand: "Porsche", name: "911 Carrera (997)", from: 2005, to: 2011, price: 92000, mor: 6 },
  { id: "fiat500", brand: "Fiat", name: "500", from: 2007, to: 2025, price: 12000, mor: 2 },
  { id: "sandero", brand: "Dacia", name: "Sandero", from: 2008, to: 2025, price: 8000, mor: 0 },
  { id: "leaf", brand: "Nissan", name: "Leaf", from: 2011, to: 2025, price: 33000, mor: 3, ev: true },
  { id: "f30", brand: "BMW", name: "320d (F30)", from: 2012, to: 2018, price: 36000, mor: 4 },
  { id: "991", brand: "Porsche", name: "911 Carrera (991)", from: 2012, to: 2018, price: 105000, mor: 6 },
  { id: "golf7", brand: "Volkswagen", name: "Golf VII", from: 2013, to: 2019, price: 21000, mor: 2 },
  { id: "models", brand: "Tesla", name: "Model S", from: 2014, to: 2025, price: 78000, mor: 6, ev: true },
  { id: "corollah", brand: "Toyota", name: "Corolla Hybrid", from: 2019, to: 2025, price: 25000, mor: 2 },
  { id: "model3", brand: "Tesla", name: "Model 3", from: 2019, to: 2025, price: 48000, mor: 5, ev: true },
  { id: "992", brand: "Porsche", name: "911 Carrera (992)", from: 2019, to: 2025, price: 125000, mor: 6 },
  { id: "golf8", brand: "Volkswagen", name: "Golf 8", from: 2020, to: 2025, price: 28000, mor: 2 },
  { id: "modely", brand: "Tesla", name: "Model Y", from: 2022, to: 2025, price: 47000, mor: 5, ev: true },
];
export const carById = (id: string) => CARS.find((c) => c.id === id);
