import type { TaskKind } from "../types";

// Kinds of client work. `mix` says how the job splits across disciplines; `d` is the client's
// estimate in person-days for one competent person; `need` is the minimum skill for the main task.
export interface GigKind {
  t: string; alt: string[]; desc: string; d: [number, number]; need: number; from: number; to: number;
  tech: "frontend" | "backend" | "lang" | "db" | "host" | "client" | null; rep?: number; w: number;
  mix: Partial<Record<TaskKind, number>>; tail?: string;
}
const K = (t: string, alt: string[], desc: string, d: [number, number], need: number, from: number, to: number, tech: GigKind["tech"], w: number, mix: GigKind["mix"], rep = 0, tail = ""): GigKind =>
  ({ t, alt, desc, d, need, from, to, tech, w, mix, rep, tail });

export const GIG_KINDS: GigKind[] = [
  K("Build a website for", ["{c} needs a new website", "A small website for {c}"], "A simple site with a few pages, a contact form and opening hours.", [3, 8], 15, 1995, 9999, "frontend", 3, { Frontend: .7, Design: .3 }),
  K("Fix bugs in the online shop of", ["{c}'s online shop keeps losing orders"], "Orders vanish and the cart forgets items. Find out why and fix it.", [2, 5], 35, 1998, 9999, "backend", 2, { Backend: .8, QA: .2 }),
  K("Add online payments for", ["{c} wants to take card payments online"], "Connect a payment provider and handle refunds.", [5, 10], 45, 1999, 9999, "backend", 1.5, { Backend: .8, QA: .2 }, 3),
  K("Write a script to automate invoices for", ["Automate the monthly invoices of {c}"], "Someone copies numbers into invoices by hand every month.", [2, 6], 30, 1995, 9999, "lang", 2, { Backend: 1 }),
  K("Speed up the slow website of", ["{c}'s website takes forever to load"], "Pages take eight seconds. Find the slow queries and fix them.", [3, 7], 45, 1998, 9999, "db", 1.5, { Backend: .7, Ops: .3 }, 2),
  K("Build an intranet for", ["An intranet for the staff of {c}"], "One place for documents, holidays and announcements.", [8, 16], 50, 1996, 2012, "backend", 1, { Backend: .5, Frontend: .3, Design: .1, QA: .1 }, 6),
  K("Make a Flash intro for", ["{c} wants an animated intro"], "An animated intro with music before the homepage. They insist.", [4, 8], 30, 1998, 2010, null, 1.5, { Design: .6, Frontend: .4 }),
  K("Set up email and a server for", ["{c} needs company email"], "Company email, backups and a small server in the back office.", [2, 4], 25, 1995, 2012, "host", 2, { Ops: 1 }),
  K("Build a booking system for", ["Online bookings for {c}"], "Rooms, dates, availability and confirmations, without double bookings.", [10, 20], 58, 1999, 9999, "backend", .8, { Backend: .5, Frontend: .25, Design: .1, QA: .15 }, 10),
  K("Build a custom CRM for", ["{c} is drowning in spreadsheets: build them a CRM"], "Track clients, cases and deadlines in one place.", [10, 18], 55, 1995, 9999, "backend", .8, { Backend: .5, Frontend: .3, QA: .2 }, 8),
  K("Redesign the website of", ["Give {c}'s website a fresh look"], "Make it modern and readable on any screen.", [4, 9], 30, 2000, 9999, "frontend", 2, { Design: .5, Frontend: .5 }),
  // first jobs for beginners: friends of the family and the corner shop, small and forgiving
  K("Update the prices and opening hours on the website of", ["{c}'s website still shows last year's prices"], "Change some text and a few numbers. The owner's nephew made the site and is gone.", [1, 2], 0, 1996, 9999, null, 2.2, { Frontend: 1 }),
  K("Set up a PC, modem and printer for", ["{c} bought a computer and can't make it work"], "Unbox it, connect it, install the printer and get them online.", [1, 2], 0, 1995, 2008, null, 2, { Ops: 1 }),
  K("Make a one-page website for", ["{c} wants to be on the internet"], "One page: what they do, the address and a phone number. Maybe a photo.", [2, 3], 2, 1996, 2012, null, 2, { Design: .4, Frontend: .6 }),
  K("Put the photos and menu online for", ["Scan {c}'s photos and menu for their website"], "Scan, crop, and add them to the existing pages.", [1, 3], 1, 1997, 9999, null, 1.6, { Design: .5, Frontend: .5 }),
  K("Design a logo and business cards for", ["New logo and stationery for {c}"], "A logo, business cards and a letterhead that match.", [2, 5], 5, 1995, 9999, null, 1.5, { Design: 1 }),
  K("Make a CD-ROM catalogue for", ["{c} wants their catalogue on CD-ROM"], "An interactive catalogue to hand out at trade fairs.", [6, 12], 35, 1995, 2004, null, 1.2, { Design: .4, Frontend: .6 }),
  K("Fix the contact form of", ["{c}'s contact form sends nothing"], "Messages never arrive. Find out why.", [1, 2], 10, 1995, 9999, "backend", 2, { Backend: 1 }),
  K("Build an online catalogue for", ["Put {c}'s products online"], "Every product with photos and prices, easy for staff to update.", [5, 10], 35, 1997, 9999, "backend", 1.5, { Backend: .5, Frontend: .3, Design: .2 }),
  K("Write SQL reports for", ["{c} wants monthly sales reports"], "Turn their database into reports the manager can read.", [2, 5], 40, 1995, 9999, "db", 1.2, { Backend: 1 }),
  K("Build an inventory tool for", ["Stock control for {c}"], "Track stock, suppliers and reorders.", [7, 14], 50, 1995, 9999, "backend", 1, { Backend: .6, Frontend: .25, QA: .15 }, 5),
  K("Set up a WordPress site for", ["A WordPress site for {c}"], "A site they can update themselves, with a custom theme.", [3, 7], 25, 2004, 9999, "frontend", 2, { Frontend: .6, Design: .4 }),
  K("Make the website of", ["{c}'s site looks broken on phones"], "The site is unreadable on phones. Make it responsive.", [3, 7], 35, 2008, 9999, "frontend", 2, { Frontend: .8, Design: .2 }, 0, " work on mobile phones"),
  K("Make an iPhone app for", ["{c} wants an app"], "Native, polished, on the App Store.", [12, 24], 60, 2009, 9999, "client", 1, { Mobile: .6, Design: .2, Backend: .1, QA: .1 }, 10),
  K("Move to the cloud:", ["{c} wants to leave their server room"], "Move their servers to the cloud without downtime.", [5, 10], 55, 2009, 9999, "host", 1, { Ops: .8, Backend: .2 }, 6),
  K("Build an online shop for", ["{c} wants to sell online"], "Products, cart, checkout and order emails.", [8, 16], 50, 1999, 9999, "backend", 1.2, { Backend: .45, Frontend: .3, Design: .15, QA: .1 }, 5),
  K("Add a GDPR cookie banner for", ["Make {c}'s site GDPR-compliant"], "Cookie consent, privacy policy and a data export.", [2, 4], 30, 2018, 9999, "frontend", 2, { Frontend: .7, Backend: .3 }),
  K("Add an AI chatbot for", ["{c} wants an AI assistant on their site"], "Answer customer questions with an AI assistant.", [4, 10], 55, 2023, 9999, "backend", 1.5, { Backend: .7, Frontend: .3 }, 6),
];

/** Bigger multi-discipline projects, offered only to companies with a team. d is in person-days. */
export const PROJECT_KINDS: GigKind[] = [
  K("Build the online banking portal of", ["{c} needs online banking"], "Accounts, transfers, statements. Security reviews at every step.", [80, 160], 60, 1998, 9999, "backend", 1, { Backend: .45, Frontend: .2, Design: .1, QA: .15, Ops: .1 }, 25),
  K("Build a booking platform for", ["A booking platform for all {c} locations"], "Multi-site bookings, staff calendars, reminders and payments.", [40, 90], 50, 1999, 9999, "backend", 1.5, { Backend: .45, Frontend: .25, Design: .15, QA: .15 }, 12),
  K("Rebuild the e-commerce site of", ["{c} wants a new online store"], "Catalogue, checkout, ERP sync and a fresh design.", [50, 110], 50, 1999, 9999, "backend", 1.5, { Backend: .4, Frontend: .3, Design: .15, QA: .15 }, 12),
  K("Build a mobile app and backend for", ["Apps for iPhone and Android for {c}"], "Two native apps and the API behind them.", [60, 140], 60, 2009, 9999, "client", 1.2, { Mobile: .45, Backend: .3, Design: .15, QA: .1 }, 18),
  K("Build an extranet for the partners of", ["A partner portal for {c}"], "Logins, documents, orders and reporting for their partners.", [40, 80], 45, 1997, 9999, "backend", 1.3, { Backend: .45, Frontend: .3, Design: .1, QA: .15 }, 10),
  K("Migrate the data centre of", ["{c} is moving data centres"], "Plan and run the move of every server, with a rollback plan.", [30, 70], 55, 1998, 9999, "host", 1, { Ops: .75, Backend: .15, QA: .1 }, 12),
  K("Build the intranet and document system of", ["Document management for {c}"], "Versioned documents, workflows and search for hundreds of staff.", [50, 100], 50, 1996, 2014, "backend", 1.2, { Backend: .45, Frontend: .25, Design: .1, QA: .2 }, 12),
];

export const CLIENTS: [string, string][] = [
  ["bakery", "Sweet Crumbs"], ["dentist", "Smile Studio"], ["law firm", "Ortega & Molina"], ["hotel", "Hotel Miramar"], ["bike shop", "Pedal Point"],
  ["florist", "Petal & Stem"], ["gym", "Iron Temple"], ["language school", "Babel Academy"], ["charity", "Open Hands"], ["architect", "Línea Arquitectos"],
  ["record label", "Vinyl Ghost"], ["car dealer", "Motor Ruiz"], ["accountant", "Sums & Co."], ["restaurant", "La Taberna"], ["real-estate agency", "Casa Real"],
  ["museum", "Museu del Mar"], ["travel agency", "Rumbo Travel"], ["newspaper", "El Diario Local"], ["clinic", "Clínica Sant Pau"], ["football club", "CF Barceloneta"],
  ["yoga studio", "Shanti Yoga"], ["bookshop", "Llibreria Gòtic"], ["brewery", "Cerveses Montseny"], ["vet", "VetSalut"], ["notary", "Notaría Ferrer"],
  ["insurance broker", "Seguros Prat"], ["hostel", "Hostel Raval"], ["catering", "Taula Plena"], ["school", "Col·legi Sant Martí"], ["gallery", "Galeria Blanc"],
];
/** Large organisations: offer bigger projects, pay slower, and sometimes hire freelancers full time. */
export const BIG_CLIENTS: [string, string][] = [
  ["bank", "Banca Litoral"], ["insurer", "Mutua Catalana"], ["telecom", "Telecom Ibérica"], ["retail chain", "Grupo Almacenes Sol"], ["airline", "Air Mediterrània"],
  ["hospital group", "Grup Hospitalari Nord"], ["city council", "Ajuntament de Vallmar"], ["publisher", "Editorial Faro"], ["utility", "Energía del Ebro"], ["logistics firm", "TransPirineus"],
];
export const BIG_TYPES = new Set(["law firm", "hotel", "newspaper", "clinic", "museum", "football club", "car dealer", "real-estate agency", ...BIG_CLIENTS.map((c) => c[0])]);

export const NC_FIRST = ["Marta", "Jordi", "Núria", "Pau", "Laia", "Oriol", "Carla", "Marc", "Anna", "Xavi", "Elena", "Sergi"];
export const NC_SUR = ["Puig", "Soler", "Vidal", "Font", "Serra", "Roca", "Costa", "Ferrer", "Pons", "Casals", "Mas", "Riera"];
export const NC_PLACE = ["Gràcia", "Born", "Sants", "Poblenou", "Sarrià", "Eixample", "Montjuïc", "Horta", "Raval", "Sant Andreu"];

/** freelance day rates rise ~4.5% a year from €110 in 1998 */
export const dayRate = (yr: number) => 110 * Math.pow(1.045, yr - 1998);
