// Real products, available from their launch year until roughly when they left the shops.
// Prices are approximate launch prices in euros (pre-2002 converted from pesetas / dollars).
export type GearCat = "pc" | "mon" | "desk" | "chair" | "per";
export interface Gear {
  id: string; cat: GearCat; brand: string; name: string; from: number; to: number; price: number;
  /** pc: form factor and class multiplier on the year's compute index */
  form?: "desktop" | "laptop" | "netbook"; cls?: number;
  /** mon: diagonal in inches and panel */
  inch?: number; panel?: "CRT" | "LCD" | "IPS" | "OLED" | "5K";
  /** desk / chair: ergonomics 0..3, standing desk */
  ergo?: number; stand?: boolean; note: string; look?: number;
}
const G = (g: Gear) => g;
export const GEAR: Gear[] = [
  // ---------- computers ----------
  // [M128] a new game starts without one: you can't code until you buy one (new or second-hand)
  G({ id: "nopc", cat: "pc", brand: "", name: "No computer", from: 1990, to: 1990, price: 0, form: "desktop", cls: 0.01, note: "Buy one (second-hand is fine) before you can write code." }),
  G({ id: "pb486", cat: "pc", brand: "Packard Bell", name: "Legend 486", from: 1993, to: 1994, price: 1600, form: "desktop", cls: 0.8, note: "A 486 with a turbo button. Sold in hypermarkets." }),
  G({ id: "contura", cat: "pc", brand: "Compaq", name: "Contura 4/25", from: 1993, to: 1994, price: 2800, form: "laptop", cls: 0.6, note: "A 486 laptop with a mono screen and a trackball." }),
  G({ id: "pbp75", cat: "pc", brand: "Packard Bell", name: "Legend Pentium 75", from: 1995, to: 1995, price: 1800, form: "desktop", cls: 0.85, note: "Windows 95 came on 13 floppies, or a CD." }),
  G({ id: "t2130", cat: "pc", brand: "Toshiba", name: "Satellite T2130CS", from: 1995, to: 1995, price: 2600, form: "laptop", cls: 0.6, note: "486 laptop with a colour passive-matrix screen." }),
  G({ id: "sat110", cat: "pc", brand: "Toshiba", name: "Satellite 110CT", from: 1996, to: 1997, price: 2400, form: "laptop", cls: 0.5, note: "A Pentium 100 laptop with a dim screen. Second-hand only by now." }),
  G({ id: "armada", cat: "pc", brand: "Compaq", name: "Armada 1500", from: 1997, to: 1997, price: 2200, form: "laptop", cls: 0.6, note: "Last year's business laptop, off-lease and cheap." }),
  G({ id: "beige", cat: "pc", brand: "Generic", name: "Beige Pentium 166 tower", from: 1996, to: 1997, price: 500, form: "desktop", cls: 0.6, note: "A no-name clone from the shop round the corner. Windows 95, a hard drive that clicks.", look: 1 }),
  G({ id: "pres4110", cat: "pc", brand: "Compaq", name: "Presario 4110", from: 1996, to: 1997, price: 1700, form: "desktop", cls: 0.9, note: "Pentium 133, 16 MB, a 28.8k modem built in. The family PC of 1996.", look: 1 }),
  G({ id: "pm7600", cat: "pc", brand: "Apple", name: "Power Macintosh 7600", from: 1996, to: 1997, price: 2600, form: "desktop", cls: 1.05, note: "PowerPC 604, the designers' machine.", look: 1 }),
  G({ id: "tp560", cat: "pc", brand: "IBM", name: "ThinkPad 560", from: 1996, to: 1997, price: 3600, form: "laptop", cls: 0.8, note: "Thin and light for 1996, and very expensive." }),
  G({ id: "presario", cat: "pc", brand: "Compaq", name: "Presario 5000", from: 1998, to: 2000, price: 1200, form: "desktop", cls: 0.9, note: "Pentium II, 64 MB of RAM. Solid home-office machine.", look: 1 }),
  G({ id: "dimxps", cat: "pc", brand: "Dell", name: "Dimension XPS R400", from: 1998, to: 2000, price: 2000, form: "desktop", cls: 1.25, note: "Pentium II 400 MHz. Top of the range for 1998.", look: 1 }),
  G({ id: "imacg3", cat: "pc", brand: "Apple", name: "iMac G3 (Bondi Blue)", from: 1998, to: 2001, price: 1300, form: "desktop", cls: 1, note: "All-in-one, USB only, no floppy. Turns heads.", look: 1 }),
  G({ id: "tp600", cat: "pc", brand: "IBM", name: "ThinkPad 600", from: 1998, to: 2000, price: 3000, form: "laptop", cls: 0.85, note: "A real laptop. Work from a client's office or a café." }),
  G({ id: "pbg3", cat: "pc", brand: "Apple", name: "PowerBook G3 \"Lombard\"", from: 1999, to: 2001, price: 2600, form: "laptop", cls: 1, note: "Bronze keyboard, five hours of battery." }),
  G({ id: "pmg4", cat: "pc", brand: "Apple", name: "Power Mac G4", from: 1999, to: 2004, price: 1700, form: "desktop", cls: 1.3, note: "Velocity Engine. Designers love it.", look: 1 }),
  G({ id: "insp8100", cat: "pc", brand: "Dell", name: "Inspiron 8100", from: 2001, to: 2003, price: 2000, form: "laptop", cls: 1.05, note: "Pentium III-M, big 15\" screen." }),
  G({ id: "tibook", cat: "pc", brand: "Apple", name: "PowerBook G4 Titanium", from: 2001, to: 2003, price: 2700, form: "laptop", cls: 1.1, note: "1 inch thin, titanium. Mac OS X arrives." }),
  G({ id: "dim4600", cat: "pc", brand: "Dell", name: "Dimension 4600", from: 2003, to: 2005, price: 900, form: "desktop", cls: 1, note: "Pentium 4 with Hyper-Threading. Cheap and fast.", look: 2 }),
  G({ id: "t40", cat: "pc", brand: "IBM", name: "ThinkPad T40", from: 2003, to: 2005, price: 1900, form: "laptop", cls: 1, note: "Pentium M, the developer's laptop of choice." }),
  G({ id: "pb12", cat: "pc", brand: "Apple", name: "PowerBook G4 12\"", from: 2003, to: 2006, price: 1700, form: "laptop", cls: 0.95, note: "Small, aluminium, Unix underneath." }),
  G({ id: "macmini", cat: "pc", brand: "Apple", name: "Mac mini G4", from: 2005, to: 2006, price: 500, form: "desktop", cls: 0.8, note: "Tiny and cheap. Bring your own screen.", look: 2 }),
  G({ id: "t43", cat: "pc", brand: "Lenovo", name: "ThinkPad T43", from: 2005, to: 2007, price: 1600, form: "laptop", cls: 1, note: "Now made by Lenovo. Same great keyboard." }),
  G({ id: "mbp06", cat: "pc", brand: "Apple", name: "MacBook Pro 15\" Core Duo", from: 2006, to: 2008, price: 2100, form: "laptop", cls: 1.25, note: "Intel inside a Mac. Runs Windows too." }),
  G({ id: "mb06", cat: "pc", brand: "Apple", name: "MacBook (white)", from: 2006, to: 2010, price: 1100, form: "laptop", cls: 1, note: "The polycarbonate classic." }),
  G({ id: "eee", cat: "pc", brand: "Asus", name: "Eee PC 701", from: 2007, to: 2009, price: 300, form: "netbook", cls: 0.25, note: "A 7\" netbook. Cheap, and painfully slow to code on." }),
  G({ id: "mba08", cat: "pc", brand: "Apple", name: "MacBook Air (2008)", from: 2008, to: 2010, price: 1800, form: "laptop", cls: 0.8, note: "Out of an envelope. Thin, but slow." }),
  G({ id: "x200", cat: "pc", brand: "Lenovo", name: "ThinkPad X200", from: 2008, to: 2010, price: 1300, form: "laptop", cls: 1, note: "12\", nine hours of battery." }),
  G({ id: "mbp10", cat: "pc", brand: "Apple", name: "MacBook Pro 13\" (2010)", from: 2010, to: 2012, price: 1200, form: "laptop", cls: 1, note: "Unibody aluminium. The startup default." }),
  G({ id: "e6410", cat: "pc", brand: "Dell", name: "Latitude E6410", from: 2010, to: 2012, price: 1100, form: "laptop", cls: 1, note: "Corporate workhorse." }),
  G({ id: "rmbp", cat: "pc", brand: "Apple", name: "MacBook Pro 15\" Retina", from: 2012, to: 2015, price: 2300, form: "laptop", cls: 1.3, note: "Retina screen, SSD, quad-core." }),
  G({ id: "x1c", cat: "pc", brand: "Lenovo", name: "ThinkPad X1 Carbon", from: 2012, to: 2016, price: 1400, form: "laptop", cls: 1, note: "Carbon fibre, 1.4 kg." }),
  G({ id: "xps13", cat: "pc", brand: "Dell", name: "XPS 13 (9343)", from: 2015, to: 2018, price: 1000, form: "laptop", cls: 1, note: "Almost no bezel. Linux-friendly." }),
  G({ id: "mbp16tb", cat: "pc", brand: "Apple", name: "MacBook Pro Touch Bar", from: 2016, to: 2019, price: 1800, form: "laptop", cls: 1.1, note: "Butterfly keyboard. Some keys stick." }),
  G({ id: "zen430", cat: "pc", brand: "Asus", name: "ZenBook UX430", from: 2017, to: 2019, price: 1000, form: "laptop", cls: 0.95, note: "Good value ultrabook." }),
  G({ id: "mbp16", cat: "pc", brand: "Apple", name: "MacBook Pro 16\" (2019)", from: 2019, to: 2021, price: 2700, form: "laptop", cls: 1.25, note: "Proper keyboard is back. Runs hot." }),
  G({ id: "mbam1", cat: "pc", brand: "Apple", name: "MacBook Air M1", from: 2020, to: 2024, price: 1130, form: "laptop", cls: 1.7, note: "Apple Silicon. Fast, silent, all-day battery." }),
  G({ id: "g14", cat: "pc", brand: "Asus", name: "ROG Zephyrus G14", from: 2020, to: 2023, price: 1500, form: "laptop", cls: 1.6, note: "Ryzen 9 in 14\". Compiles fast, games faster." }),
  G({ id: "xps15", cat: "pc", brand: "Dell", name: "XPS 15 (9500)", from: 2020, to: 2022, price: 1800, form: "laptop", cls: 1.35, note: "Big screen, big battery." }),
  G({ id: "mbp14", cat: "pc", brand: "Apple", name: "MacBook Pro 14\" M1 Pro", from: 2021, to: 2023, price: 2250, form: "laptop", cls: 2.1, note: "The developer machine of the decade." }),
  G({ id: "framework", cat: "pc", brand: "Framework", name: "Framework Laptop 13", from: 2021, to: 2026, price: 1100, form: "laptop", cls: 1.25, note: "Repairable and upgradeable." }),
  G({ id: "mbam2", cat: "pc", brand: "Apple", name: "MacBook Air M2", from: 2022, to: 2024, price: 1520, form: "laptop", cls: 1.55, note: "New design, MagSafe is back." }),
  G({ id: "mbpm3", cat: "pc", brand: "Apple", name: "MacBook Pro 14\" M3", from: 2023, to: 2025, price: 2000, form: "laptop", cls: 1.75, note: "Builds in seconds." }),
  G({ id: "zen14", cat: "pc", brand: "Asus", name: "Zenbook 14 OLED", from: 2024, to: 2026, price: 1200, form: "laptop", cls: 1.2, note: "OLED screen, Intel Core Ultra." }),
  G({ id: "mbpm4", cat: "pc", brand: "Apple", name: "MacBook Pro 14\" M4 Pro", from: 2024, to: 2026, price: 2400, form: "laptop", cls: 1.8, note: "Runs local AI models comfortably." }),
  G({ id: "mbam4", cat: "pc", brand: "Apple", name: "MacBook Air M4", from: 2025, to: 2026, price: 1200, form: "laptop", cls: 1.4, note: "The sensible default." }),
  // ---------- monitors ----------
  G({ id: "crt15", cat: "mon", brand: "Generic", name: "15\" CRT", from: 1995, to: 2003, price: 200, inch: 15, panel: "CRT", note: "Heavy, flickers at 60 Hz." }),
  G({ id: "trini17", cat: "mon", brand: "Sony", name: "Trinitron Multiscan 17\"", from: 1998, to: 2004, price: 550, inch: 17, panel: "CRT", note: "Crisp aperture grille. Weighs 20 kg." }),
  G({ id: "studio15", cat: "mon", brand: "Apple", name: "Studio Display 15\" LCD", from: 1998, to: 2002, price: 1800, inch: 15, panel: "LCD", note: "A flat screen in 1998. Pure luxury." }),
  G({ id: "d1702", cat: "mon", brand: "Dell", name: "1702FP 17\" LCD", from: 2002, to: 2006, price: 700, inch: 17, panel: "LCD", note: "Flat panels finally get affordable." }),
  G({ id: "cin23", cat: "mon", brand: "Apple", name: "Cinema Display 23\"", from: 2004, to: 2008, price: 1700, inch: 23, panel: "LCD", note: "Aluminium and widescreen." }),
  G({ id: "d2005", cat: "mon", brand: "Dell", name: "2005FPW 20\" widescreen", from: 2005, to: 2008, price: 650, inch: 20, panel: "LCD", note: "The cult classic." }),
  G({ id: "d2407", cat: "mon", brand: "Dell", name: "2407WFP 24\"", from: 2006, to: 2009, price: 800, inch: 24, panel: "LCD", note: "1920×1200. Room for code and a browser." }),
  G({ id: "u2410", cat: "mon", brand: "Dell", name: "UltraSharp U2410", from: 2009, to: 2013, price: 550, inch: 24, panel: "IPS", note: "IPS colours." }),
  G({ id: "cin27", cat: "mon", brand: "Apple", name: "LED Cinema Display 27\"", from: 2010, to: 2016, price: 1000, inch: 27, panel: "IPS", note: "2560×1440, glossy." }),
  G({ id: "u2414", cat: "mon", brand: "Dell", name: "UltraSharp U2414H", from: 2013, to: 2017, price: 300, inch: 24, panel: "IPS", note: "Thin bezels: perfect in pairs." }),
  G({ id: "lg34", cat: "mon", brand: "LG", name: "34UM95 Ultrawide", from: 2014, to: 2018, price: 1000, inch: 34, panel: "IPS", note: "21:9. Three windows side by side." }),
  G({ id: "p2419", cat: "mon", brand: "Dell", name: "P2419H", from: 2018, to: 2024, price: 190, inch: 24, panel: "IPS", note: "The office screen everyone has." }),
  G({ id: "lg27ul", cat: "mon", brand: "LG", name: "27UL850 4K", from: 2019, to: 2023, price: 480, inch: 27, panel: "IPS", note: "4K with USB-C: one cable to the laptop." }),
  G({ id: "lg27k", cat: "mon", brand: "LG", name: "27UD68 4K", from: 2016, to: 2020, price: 450, inch: 27, panel: "IPS", note: "4K for the price of a phone." }),
  G({ id: "uf5k", cat: "mon", brand: "LG", name: "UltraFine 5K", from: 2016, to: 2022, price: 1350, inch: 27, panel: "5K", note: "Retina sharpness on the desk." }),
  G({ id: "xdr", cat: "mon", brand: "Apple", name: "Pro Display XDR", from: 2019, to: 2026, price: 5500, inch: 32, panel: "5K", note: "€1,000 stand sold separately." }),
  G({ id: "studiod", cat: "mon", brand: "Apple", name: "Studio Display", from: 2022, to: 2026, price: 1750, inch: 27, panel: "5K", note: "5K with a camera and speakers." }),
  G({ id: "u2723", cat: "mon", brand: "Dell", name: "UltraSharp U2723QE", from: 2022, to: 2026, price: 650, inch: 27, panel: "IPS", note: "4K, USB-C hub built in." }),
  G({ id: "dualup", cat: "mon", brand: "LG", name: "DualUp 28MQ780", from: 2022, to: 2026, price: 700, inch: 28, panel: "IPS", note: "Square-ish 16:18. Two screens stacked." }),
  // ---------- desks ----------
  G({ id: "kitchen", cat: "desk", brand: "—", name: "Kitchen table", from: 1990, to: 2030, price: 0, ergo: 0, note: "Where it all starts." }),
  G({ id: "galant", cat: "desk", brand: "IKEA", name: "Galant desk", from: 1995, to: 2013, price: 180, ergo: 1, note: "The office desk of a generation." }),
  G({ id: "bekant", cat: "desk", brand: "IKEA", name: "Bekant desk", from: 2014, to: 2026, price: 200, ergo: 1, note: "Replaced Galant." }),
  G({ id: "bekantss", cat: "desk", brand: "IKEA", name: "Bekant sit/stand", from: 2014, to: 2026, price: 550, ergo: 2, stand: true, note: "Motorised. Stand for an hour after lunch." }),
  G({ id: "jarvis", cat: "desk", brand: "Fully", name: "Jarvis standing desk", from: 2015, to: 2026, price: 650, ergo: 2, stand: true, note: "Bamboo top, memory presets." }),
  G({ id: "renew", cat: "desk", brand: "Herman Miller", name: "Renew sit-to-stand", from: 2014, to: 2026, price: 1600, ergo: 3, stand: true, note: "Quiet, rock-solid." }),
  // ---------- chairs ----------
  G({ id: "kchair", cat: "chair", brand: "—", name: "Kitchen chair", from: 1990, to: 2030, price: 0, ergo: 0, note: "Your back will let you know." }),
  G({ id: "basic", cat: "chair", brand: "Generic", name: "Swivel office chair", from: 1990, to: 2030, price: 90, ergo: 1, note: "Wheels and a lever. That's about it." }),
  G({ id: "aeron", cat: "chair", brand: "Herman Miller", name: "Aeron", from: 1994, to: 2030, price: 1100, ergo: 3, note: "The mesh icon of the dot-com era." }),
  G({ id: "leap", cat: "chair", brand: "Steelcase", name: "Leap", from: 1999, to: 2030, price: 950, ergo: 3, note: "Ergonomists' favourite." }),
  G({ id: "embody", cat: "chair", brand: "Herman Miller", name: "Embody", from: 2008, to: 2030, price: 1700, ergo: 3, note: "A spine-shaped back." }),
  G({ id: "gesture", cat: "chair", brand: "Steelcase", name: "Gesture", from: 2013, to: 2030, price: 1200, ergo: 3, note: "Built for phones and tablets too." }),
  G({ id: "titan", cat: "chair", brand: "Secretlab", name: "Titan", from: 2018, to: 2030, price: 450, ergo: 2, note: "Gaming chair. Comfortable, loud." }),
  // ---------- [M135] peripherals: keyboard, mouse, and later a headset and webcam ----------
  G({ id: "nokit", cat: "per", brand: "—", name: "Whatever came in the box", from: 1990, to: 2030, price: 0, ergo: 0, note: "A flat keyboard and a ball mouse that clogs." }),
  G({ id: "kinesis", cat: "per", brand: "Kinesis", name: "Advantage keyboard", from: 1992, to: 2030, price: 330, ergo: 2, note: "Two scooped key wells. Weird for a week, then wrists stop aching." }),
  G({ id: "msnat", cat: "per", brand: "Microsoft", name: "Natural Keyboard + IntelliMouse", from: 1996, to: 2002, price: 120, ergo: 1, note: "The split keyboard and the first scroll wheel." }),
  G({ id: "mx700", cat: "per", brand: "Logitech", name: "Cordless Desktop MX", from: 2002, to: 2007, price: 110, ergo: 1, note: "No more cables. Optical mouse, no ball to clean." }),
  G({ id: "plt", cat: "per", brand: "Plantronics", name: "Headset + Logitech QuickCam", from: 2004, to: 2012, price: 130, ergo: 1, note: "For Skype calls with clients: a proper mic and a webcam." }),
  G({ id: "ms4000", cat: "per", brand: "Microsoft", name: "Natural Ergonomic 4000 + mouse", from: 2005, to: 2017, price: 90, ergo: 1, note: "The split keyboard every office had." }),
  G({ id: "evolve", cat: "per", brand: "Jabra", name: "Evolve 40 + Logitech C920", from: 2013, to: 2030, price: 170, ergo: 1, note: "Noise-cancelling headset and HD webcam for remote meetings." }),
  G({ id: "mxm", cat: "per", brand: "Logitech", name: "MX Keys + MX Master 3", from: 2019, to: 2030, price: 220, ergo: 2, note: "Quiet keys, a thumb rest and a free-spinning wheel." }),
];
export const gearById = (id: string | undefined) => GEAR.find((g) => g.id === (id ?? "nokit")) ?? GEAR.find((g) => g.id === "nokit")!;
export const gearInYear = (cat: GearCat, yr: number) => GEAR.filter((g) => g.cat === cat && g.from <= yr && g.to >= yr);

export interface Perk { id: string; group: string; name: string; from: number; price: number; monthly: number; morale: number; minLayout: "home" | "cowork" | "office"; note: string }
export const PERKS: Perk[] = [
  { id: "drip", group: "coffee", name: "Drip coffee maker", from: 1990, price: 40, monthly: 30, morale: 1, minLayout: "home", note: "Coffee, of a kind." },
  { id: "nespresso", group: "coffee", name: "Nespresso machine", from: 1998, price: 220, monthly: 60, morale: 2, minLayout: "home", note: "Pods in every colour." },
  { id: "marzocco", group: "coffee", name: "La Marzocco Linea Mini", from: 2015, price: 4800, monthly: 120, morale: 4, minLayout: "office", note: "A barista-grade espresso machine." },
  { id: "plants", group: "plants", name: "Office plants", from: 1990, price: 300, monthly: 20, morale: 1, minLayout: "home", note: "Green helps, a little (Nieuwenhuis et al. 2014)." },
  { id: "foosball", group: "games", name: "Foosball table", from: 1990, price: 600, monthly: 0, morale: 2, minLayout: "office", note: "Start-up cliché number one." },
  { id: "ps2", group: "games", name: "PlayStation 2", from: 2000, price: 450, monthly: 0, morale: 2, minLayout: "office", note: "Pro Evolution Soccer at lunch." },
  { id: "wii", group: "games", name: "Nintendo Wii", from: 2006, price: 250, monthly: 0, morale: 2, minLayout: "office", note: "Wii Sports tournaments." },
  { id: "ps5", group: "games", name: "PlayStation 5", from: 2020, price: 500, monthly: 0, morale: 2, minLayout: "office", note: "If you can find one." },
  { id: "library", group: "library", name: "Tech library", from: 1990, price: 800, monthly: 40, morale: 1, minLayout: "office", note: "O'Reilly animals on every shelf. Learning ×1.05." },
  { id: "ac", group: "ac", name: "Air conditioning", from: 1990, price: 1800, monthly: 80, morale: 1, minLayout: "office", note: "Spanish summers cut output without it." },
  { id: "booths", group: "booths", name: "Framery phone booths", from: 2014, price: 9000, monthly: 0, morale: 2, minLayout: "office", note: "Quiet calls in an open office." },
];
