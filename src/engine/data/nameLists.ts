// [M117] The full name lists by country: the original lists and the extended names from data/names.ts. Screens only
// need women's first names for faces (FEMALE in people.ts) or the country keys; this module is for the rules' table
// generation and the local firm names, so it stays out of the game's initial bundle (#363).
import { WORLD } from "./world";
import { MEN_NAMES, SURNAMES, WOMEN_NAMES } from "./names";

export const NAMES: Record<string, [string[], string[]]> = {
  ES: [
    ["Lucía", "Pablo", "Marta", "Diego", "Laura", "Javier"],
    ["García", "Navarro", "Ortega", "Molina", "Romero", "Gil"],
  ],
  DE: [
    ["Lena", "Felix", "Paul", "Mia"],
    ["Schmidt", "Wagner", "Becker", "Hoffmann"],
  ],
  FR: [
    ["Camille", "Hugo", "Léa", "Louis"],
    ["Martin", "Bernard", "Dubois", "Moreau"],
  ],
  PL: [
    ["Zofia", "Jakub", "Kasia", "Piotr"],
    ["Nowak", "Wiśniewski", "Zieliński", "Kamiński"],
  ],
  EE: [
    ["Kadri", "Markus", "Liis", "Rasmus"],
    ["Tamm", "Saar", "Sepp", "Mägi"],
  ],
  UA: [
    ["Olena", "Taras", "Iryna", "Andriy"],
    ["Shevchenko", "Bondarenko", "Kovalenko", "Melnyk"],
  ],
  BR: [
    ["Beatriz", "Thiago", "Larissa", "Gabriel"],
    ["Silva", "Souza", "Oliveira", "Pereira"],
  ],
  IN: [
    ["Ananya", "Rohan", "Isha", "Arjun"],
    ["Sharma", "Iyer", "Reddy", "Mehta"],
  ],
  NG: [
    ["Chioma", "Tunde", "Ngozi", "Emeka"],
    ["Adeyemi", "Okonkwo", "Balogun", "Eze"],
  ],
  GB: [
    ["Olivia", "Harry", "Amelia", "George"],
    ["Taylor", "Evans", "Hughes", "Wright"],
  ],
  PT: [
    ["Inês", "Tiago", "Rita", "João"],
    ["Ferreira", "Santos", "Costa", "Almeida"],
  ],
  IT: [
    ["Giulia", "Marco", "Chiara", "Luca"],
    ["Rossi", "Bianchi", "Romano", "Greco"],
  ],
  AR: [
    ["Valentina", "Mateo", "Sofía", "Tomás"],
    ["González", "Fernández", "López", "Díaz"],
  ],
  RO: [
    ["Ioana", "Andrei", "Elena", "Mihai"],
    ["Popescu", "Ionescu", "Stan", "Dumitru"],
  ],
  MX: [
    ["Ximena", "Santiago", "Fernanda", "Emiliano"],
    ["Hernández", "Martínez", "Ramírez", "Flores"],
  ],
};
for (const w of WORLD) NAMES[w.cc] ??= [[...w.names[0], ...w.names[1]], w.names[2]];
for (const cc of Object.keys(WOMEN_NAMES)) {
  const W = WOMEN_NAMES[cc].split(","),
    Mn = MEN_NAMES[cc].split(","),
    S = SURNAMES[cc].split(","),
    cur = NAMES[cc] ?? [[], []];
  NAMES[cc] = [[...new Set([...cur[0], ...W, ...Mn])], [...new Set([...cur[1], ...S])]];
}
