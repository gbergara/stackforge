// [#91] Neighbourhoods of the bigger cities beyond the original list, each with its price relative to the city's average
// (asking price per m², rounded: Idealista for Spain and Portugal, Immowelt/Immoscout for Germany and Austria,
// MeilleursAgents for France, Immobiliare.it for Italy, Rightmove and the ONS for the UK, Funda for the Netherlands,
// Imobiliare.ro for Romania, Otodom for Poland, Zillow for the US, Sreality, ingatlan.com, Spitogatos, Homegate,
// Immoweb and Boliga for the rest; late-2010s levels, used for every year). Cities without a list here get four
// generic areas named in the country's language.
import { firmLang } from "./localFirms";

const D = (x: string): [string, number][] =>
  x.split(";").map((p) => {
    const [n, f] = p.split("=");
    return [n.trim(), Number(f)];
  });
export const DISTRICTS: Record<string, [string, number][]> = {
  // Spain
  vlc: D("Pla del Real=1.35; Eixample=1.3; Ciutat Vella=1.25; Ruzafa=1.1; Benimaclet=0.9; Poblats Marítims=0.85; Quatre Carreres=0.8"),
  bio: D("Abando=1.35; Indautxu=1.35; Deusto=1.05; Casco Viejo=1.0; Santutxu=0.85; Otxarkoaga=0.65"),
  svq: D("Los Remedios=1.35; Casco Antiguo=1.3; Triana=1.2; Nervión=1.15; Macarena=0.8; Cerro-Amate=0.6"),
  agp: D("Centro=1.3; El Limonar=1.35; Teatinos=1.0; El Palo=0.95; Carretera de Cádiz=0.8; Palma-Palmilla=0.6"),
  zaz: D("Centro=1.35; Universidad=1.15; Actur=1.0; Delicias=0.8; Las Fuentes=0.75; Torrero=0.8"),
  scq: D("Zona Vella=1.25; Ensanche=1.15; Santiago Oeste=1.0; Conxo=0.85; Vite=0.85"),
  vgo: D("Centro=1.3; Areal=1.2; Bouzas=1.0; Teis=0.85; Calvario=0.85; Lavadores=0.75"),
  pmi: D("Casco Antiguo=1.45; Santa Catalina=1.3; Son Armadams=1.2; Portixol=1.25; Pere Garau=0.8; Son Gotleu=0.6"),
  lpa: D("Triana=1.25; Las Canteras=1.3; Ciudad Jardín=1.2; Vegueta=1.1; Escaleritas=0.8; Jinámar=0.6"),
  // Germany
  ber: D(
    "Mitte=1.35; Prenzlauer Berg=1.3; Charlottenburg=1.25; Friedrichshain=1.15; Kreuzberg=1.15; Neukölln=0.95; Spandau=0.8; Marzahn=0.65",
  ),
  muc: D("Altstadt-Lehel=1.4; Maxvorstadt=1.3; Schwabing=1.3; Haidhausen=1.2; Sendling=1.0; Moosach=0.85; Neuperlach=0.75"),
  ham: D("HafenCity=1.45; Harvestehude=1.4; Eppendorf=1.25; Altona=1.1; St. Pauli=1.05; Wilhelmsburg=0.7; Billstedt=0.65"),
  fra: D("Westend=1.45; Nordend=1.2; Sachsenhausen=1.15; Bornheim=1.1; Gallus=0.95; Höchst=0.75"),
  cgn: D("Altstadt-Nord=1.25; Lindenthal=1.3; Ehrenfeld=1.05; Deutz=1.05; Mülheim=0.8; Chorweiler=0.6"),
  str: D("Killesberg=1.35; Stuttgart-Mitte=1.2; Stuttgart-West=1.15; Bad Cannstatt=0.9; Feuerbach=0.9; Zuffenhausen=0.8"),
  // France
  par: D(
    "6e Saint-Germain=1.45; 7e Invalides=1.45; 4e Marais=1.35; 16e Passy=1.25; 11e Oberkampf=1.0; 18e Montmartre=0.9; 19e Belleville=0.8; 20e Ménilmontant=0.8",
  ),
  lys: D("Presqu'île=1.25; Brotteaux=1.3; Croix-Rousse=1.1; Vieux Lyon=1.15; Guillotière=0.95; Vaise=0.85; Mermoz=0.7"),
  tls: D("Capitole=1.25; Carmes=1.3; Saint-Cyprien=1.05; Côte Pavée=1.15; Minimes=0.9; Le Mirail=0.6"),
  nte: D("Centre-ville=1.25; Procé=1.2; Île de Nantes=1.05; Chantenay=0.95; Malakoff=0.7; Bellevue=0.7"),
  bod: D("Chartrons=1.25; Saint-Pierre=1.25; Caudéran=1.15; Saint-Michel=0.95; Bastide=0.95; Bacalan=0.8"),
  lil: D("Vieux-Lille=1.3; Vauban=1.15; Centre=1.1; Wazemmes=0.9; Fives=0.8; Moulins=0.75"),
  // United Kingdom
  lon: D("Kensington=1.6; Hampstead=1.4; Islington=1.25; Clapham=1.15; Shoreditch=1.15; Brixton=0.95; Stratford=0.85; Croydon=0.7"),
  man: D("Didsbury=1.25; Chorlton=1.15; Northern Quarter=1.15; Ancoats=1.1; Salford Quays=1.0; Moss Side=0.7"),
  edi: D("New Town=1.4; Stockbridge=1.35; Bruntsfield=1.25; Leith=1.0; Gorgie=0.85; Wester Hailes=0.6"),
  brs: D("Clifton=1.4; Redland=1.25; Bedminster=1.0; Southville=1.05; Easton=0.9; Hartcliffe=0.65"),
  cbg: D("Newnham=1.4; Mill Road=1.05; Chesterton=1.0; Cherry Hinton=0.9; Arbury=0.8"),
  // Italy
  rom: D("Centro Storico=1.5; Parioli=1.35; Prati=1.3; Trastevere=1.3; Monteverde=1.05; Pigneto=0.9; Tor Bella Monaca=0.55"),
  mil: D("Brera=1.5; Centro Storico=1.5; Porta Nuova=1.35; Navigli=1.15; Città Studi=1.0; Lambrate=0.9; Quarto Oggiaro=0.65"),
  trn: D("Crocetta=1.35; Centro=1.3; San Salvario=1.0; Vanchiglia=1.05; Barriera di Milano=0.65; Mirafiori=0.75"),
  bol: D("Centro Storico=1.25; Colli=1.35; Santo Stefano=1.25; Bolognina=0.9; Navile=0.85; Borgo Panigale=0.8"),
  // Portugal
  lis: D("Chiado=1.55; Príncipe Real=1.5; Avenidas Novas=1.25; Alfama=1.2; Alvalade=1.1; Benfica=0.9; Marvila=0.75"),
  opo: D("Foz do Douro=1.4; Boavista=1.25; Baixa=1.2; Bonfim=0.95; Paranhos=0.9; Campanhã=0.7"),
  // Netherlands, Belgium
  rtm: D("Kralingen=1.3; Centrum=1.25; Kop van Zuid=1.2; Delfshaven=0.9; Feijenoord=0.75; Charlois=0.7"),
  utc: D("Binnenstad=1.3; Wittevrouwen=1.3; Lombok=1.05; Leidsche Rijn=0.95; Overvecht=0.75"),
  ein: D("Centrum=1.2; Stratum=1.1; Strijp=1.05; Woensel-Zuid=0.9; Woensel-Noord=0.8"),
  bru: D("Ixelles=1.25; Uccle=1.35; Etterbeek=1.15; Saint-Gilles=1.05; Schaerbeek=0.85; Molenbeek=0.7; Anderlecht=0.7"),
  // Central and eastern Europe
  waw: D("Śródmieście=1.4; Mokotów=1.2; Żoliborz=1.2; Wola=1.1; Praga-Północ=0.85; Białołęka=0.8; Ursus=0.8"),
  vie: D("Innere Stadt=1.6; Josefstadt=1.2; Neubau=1.2; Döblin=1.25; Leopoldstadt=1.05; Favoriten=0.8; Simmering=0.75"),
  bud: D("Belváros=1.35; Budavár=1.4; Újlipótváros=1.15; Erzsébetváros=1.05; Józsefváros=0.9; Kőbánya=0.75; Csepel=0.7"),
  deb: D("Belváros=1.2; Nagyerdő=1.3; Tócóskert=0.9; Újkert=0.9; Józsa=0.85"),
  brq: D("Brno-střed=1.25; Žabovřesky=1.2; Královo Pole=1.1; Líšeň=0.9; Bystrc=0.85"),
  buh: D("Primăverii=1.6; Dorobanți=1.45; Herăstrău=1.45; Cotroceni=1.25; Centrul Vechi=1.2; Titan=0.85; Berceni=0.8; Ferentari=0.55"),
  clj: D("Centru=1.25; Andrei Mureșanu=1.3; Gheorgheni=1.05; Mărăști=1.0; Mănăștur=0.9; Florești=0.75"),
  isi: D("Copou=1.3; Centru=1.25; Tătărași=0.95; Păcurari=1.0; Nicolina=0.85; Alexandru cel Bun=0.85"),
  tsr: D("Cetate=1.3; Fabric=1.05; Elisabetin=1.15; Iosefin=0.95; Circumvalațiunii=1.0; Freidorf=0.8"),
  // Greece, Switzerland, Nordics, Ireland
  ath: D("Kolonaki=1.6; Plaka=1.45; Koukaki=1.15; Pangrati=1.1; Exarchia=0.95; Kypseli=0.8; Patisia=0.7"),
  skg: D("Ladadika=1.25; Kalamaria=1.2; Ano Poli=1.1; Toumba=0.95; Neapoli=0.8"),
  zrh: D("Seefeld=1.4; Enge=1.35; Altstadt=1.35; Kreis 4=1.05; Oerlikon=0.95; Schwamendingen=0.8"),
  gva: D("Champel=1.35; Eaux-Vives=1.25; Plainpalais=1.1; Pâquis=1.0; Servette=1.0; Les Avanchets=0.75"),
  cph: D("Indre By=1.4; Frederiksberg=1.3; Østerbro=1.25; Vesterbro=1.1; Nørrebro=1.0; Amager=0.95; Brønshøj=0.8"),
  got: D("Vasastaden=1.35; Linnéstaden=1.3; Majorna=1.1; Hisingen=0.85; Angered=0.6"),
  crk: D("Douglas=1.2; Blackrock=1.25; City Centre=1.1; Ballintemple=1.25; Mayfield=0.8; Knocknaheeny=0.65"),
  // United States
  aus: D("Downtown=1.35; Tarrytown=1.4; Zilker=1.3; East Austin=1.05; North Loop=1.0; Rundberg=0.65"),
  sea: D("Queen Anne=1.3; Capitol Hill=1.2; Fremont=1.15; Ballard=1.1; Beacon Hill=0.95; Rainier Valley=0.8"),
  bos: D("Back Bay=1.55; Beacon Hill=1.5; South End=1.35; Jamaica Plain=1.05; Dorchester=0.8; Mattapan=0.65"),
  chi: D("Lincoln Park=1.4; Gold Coast=1.4; Wicker Park=1.2; Logan Square=1.05; Pilsen=0.85; Englewood=0.35"),
  lax: D("Beverly Hills=1.8; Santa Monica=1.6; Silver Lake=1.2; Koreatown=0.95; Boyle Heights=0.75; South LA=0.6"),
  mia: D("Brickell=1.3; Coconut Grove=1.45; Wynwood=1.1; Little Havana=0.85; Little Haiti=0.75; Liberty City=0.5"),
  den: D("Cherry Creek=1.45; LoDo=1.3; Highlands=1.25; Capitol Hill=1.05; Five Points=1.0; Montbello=0.75"),
  atl: D("Buckhead=1.45; Midtown=1.3; Virginia-Highland=1.3; Old Fourth Ward=1.15; West End=0.7; Bankhead=0.5"),
  wdc: D("Georgetown=1.6; Dupont Circle=1.4; Capitol Hill=1.3; Columbia Heights=1.05; Anacostia=0.6; Congress Heights=0.55"),
};
/** four generic areas in the country's language, for cities without a list */
const GENERIC: Record<string, [string, string, string, string]> = {
  en: ["Centre", "Old town", "Inner suburbs", "Outskirts"],
  us: ["Downtown", "Historic district", "Inner suburbs", "Outskirts"],
  es: ["Centro", "Casco antiguo", "Ensanche", "Afueras"],
  pt: ["Centro", "Centro histórico", "Bairros", "Periferia"],
  fr: ["Centre-ville", "Vieille ville", "Faubourgs", "Périphérie"],
  de: ["Zentrum", "Altstadt", "Innenstadtrand", "Stadtrand"],
  it: ["Centro", "Centro storico", "Semicentro", "Periferia"],
  nl: ["Centrum", "Oude binnenstad", "Schil", "Buitenwijken"],
  pl: ["Centrum", "Stare Miasto", "Śródmieście", "Przedmieścia"],
  ro: ["Centru", "Centrul vechi", "Cartiere", "Periferie"],
  et: ["Kesklinn", "Vanalinn", "Siselinn", "Äärelinn"],
  uk: ["Центр", "Старе місто", "Спальні райони", "Околиці"],
  ru: ["Центр", "Старый город", "Спальные районы", "Окраины"],
  sv: ["Centrum", "Gamla stan", "Innerstaden", "Förorter"],
  cs: ["Centrum", "Staré Město", "Vnitřní čtvrti", "Okraj"],
  hu: ["Belváros", "Óváros", "Belső kerületek", "Külváros"],
  tr: ["Merkez", "Eski şehir", "İç semtler", "Varoşlar"],
};
export function genericAreas(cc: string): [string, number][] {
  const g = GENERIC[cc === "ES" ? "es" : firmLang(cc)] ?? GENERIC.en;
  return [
    [g[0], 1.2],
    [g[1], 1.1],
    [g[2], 0.95],
    [g[3], 0.75],
  ];
}
/** [#314] Office/shop neighbourhood names for a city: real districts first, then any city list, then the country-language fallback. */
export function cityAreas(city: string, cc: string, streets?: Record<string, string[]>): string[] {
  const named = DISTRICTS[city]?.map(([n]) => n) ?? streets?.[city];
  return named?.length ? named : genericAreas(cc).map(([n]) => n);
}
const STREETS: Record<string, string[]> = {
  iev: ["Podil", "Pechersk", "Lukianivka", "Poznyaky"],
  lwo: ["Old Town", "Pidzamche", "Halytskyi"],
  hrk: ["Centre", "Nauky Avenue", "Pushkinska", "Kholodna Hora"],
  bcn: ["Poblenou", "Eixample", "Gràcia", "22@", "Sants"],
  mad: ["Chamberí", "Salamanca", "Malasaña", "Castellana"],
  vlc: ["Ruzafa", "El Carmen", "Benimaclet"],
  lis: ["Chiado", "Alcântara", "Marvila"],
  ber: ["Kreuzberg", "Mitte", "Friedrichshain"],
  lon: ["Shoreditch", "Soho", "King's Cross"],
  par: ["Le Marais", "Sentier", "Bastille"],
  krk: ["Kazimierz", "Zabłocie"],
  blr: ["Koramangala", "Indiranagar", "Whitefield"],
  mex: ["Roma Norte", "Polanco", "Condesa"],
  bue: ["Palermo", "San Telmo", "Puerto Madero"],
};
/** [#314] Neighbourhood names for an office listing: real districts first, then curated streets, then localized generic areas. */
export const listingAreas = (city: string, cc: string) => cityAreas(city, cc, STREETS);
