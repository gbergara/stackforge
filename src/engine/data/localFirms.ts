// [#89] Clients and employers named for the country you live in, in its language: "Brutăria Ionescu", "Primăria
// Cluj-Napoca", "Schneider Software GmbH". Each language has words for the kinds of business the game uses; names are
// filled with the country's own surnames, first names and cities (data/names, data/world). The legal suffix is the
// local one (registry.ts forms). Spain keeps its original lists (data/gigs.ts). Countries whose language has no kit
// here use the English kit with their own names and cities.
// Placeholders: {S} surname, {T} another surname, {F} first name, {C} a city, {P} a district or city.

type Kit = { small: string; big: string; emp: string };
// "type=pattern; type=pattern" — the type is the game's English id (translated where shown)
const K: Record<string, Kit> = {
  // American forms where they differ from British ones; the rest comes from "en"
  us: {
    small:
      "law firm={S} & {T} LLP; real-estate agency={S} Realty; school={P} High School; restaurant={S}'s Diner; clinic={P} Medical Center; vet={P} Animal Hospital; travel agency={S} Travel; accountant={S} & Co. CPAs",
    big: "bank=First {C} Bank; city council=City of {C}; hospital group={C} Health System; insurer={S} Mutual; retail chain={S}'s Department Stores",
    emp: "",
  },
  en: {
    small:
      "bakery={S}'s Bakery; dentist={P} Dental; law firm={S} & {T} Solicitors; hotel=The {P} Hotel; restaurant=The {S} Arms; café=Café {P}; architect={S} Architects; accountant={S} & Co. Accountants; clinic={P} Health Centre; bookshop={P} Books; gym={P} Fitness; travel agency={S} Travel; real-estate agency={S} Estates; florist={F}'s Flowers; school={P} Academy; newspaper=The {C} Courier; car dealer={S} Motors; vet={P} Vets",
    big: "bank={C} Savings Bank; insurer={S} Mutual; telecom={C} Telecom; retail chain={S}'s Stores; airline={C} Air; hospital group={C} Healthcare; city council={C} City Council; publisher={S} & {T} Publishing; utility={C} Energy; logistics firm={S} Logistics",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Consulting; e-commerce={C} Shop Online; games studio={P} Games; media group={C} Media Group",
  },
  es: {
    small:
      "bakery=Panadería {S}; dentist=Clínica Dental {P}; law firm={S} & {T} Abogados; hotel=Hotel {P}; restaurant=Restaurante {S}; café=Café {P}; architect={S} Arquitectos; accountant=Asesoría {S}; clinic=Clínica {P}; bookshop=Librería {P}; gym=Gimnasio {P}; travel agency=Viajes {S}; real-estate agency=Inmobiliaria {S}; florist=Floristería {F}; school=Colegio {P}; newspaper=Diario de {C}; car dealer=Automóviles {S}; vet=Veterinaria {P}",
    big: "bank=Banco de {C}; insurer=Seguros {S}; telecom=Telecomunicaciones {C}; retail chain=Almacenes {S}; airline=Aerolíneas {C}; hospital group=Grupo Hospitalario {C}; city council=Municipalidad de {C}; publisher=Editorial {S}; utility=Energía de {C}; logistics firm=Transportes {S}",
    emp: "software house={S} Software; startup={S} Labs; consultancy=Consultores {S}; e-commerce=Tienda {C}; games studio=Estudio {P}; media group=Grupo Medios {C}",
  },
  pt: {
    small:
      "bakery=Padaria {S}; dentist=Clínica Dentária {P}; law firm={S} & {T} Advogados; hotel=Hotel {P}; restaurant=Restaurante {S}; café=Café {P}; architect={S} Arquitetos; accountant=Contabilidade {S}; clinic=Clínica {P}; bookshop=Livraria {P}; gym=Ginásio {P}; travel agency=Viagens {S}; real-estate agency=Imobiliária {S}; florist=Florista {F}; school=Colégio {P}; newspaper=Jornal de {C}; car dealer=Automóveis {S}; vet=Clínica Veterinária {P}",
    big: "bank=Banco de {C}; insurer=Seguros {S}; telecom=Telecomunicações de {C}; retail chain=Armazéns {S}; airline=Linhas Aéreas de {C}; hospital group=Grupo Hospitalar {C}; city council=Câmara Municipal de {C}; publisher=Editora {S}; utility=Energia de {C}; logistics firm=Transportes {S}",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Consultores; e-commerce=Loja {C}; games studio=Estúdio {P}; media group=Grupo Média {C}",
  },
  fr: {
    small:
      "bakery=Boulangerie {S}; dentist=Cabinet dentaire {P}; law firm={S} & {T} Avocats; hotel=Hôtel {P}; restaurant=Chez {F}; café=Café du {P}; architect={S} Architectes; accountant=Cabinet comptable {S}; clinic=Clinique {P}; bookshop=Librairie {P}; gym=Salle de sport {P}; travel agency=Voyages {S}; real-estate agency=Immobilier {S}; florist=Fleurs de {F}; school=École {P}; newspaper=Le Journal de {C}; car dealer=Garage {S}; vet=Clinique vétérinaire {P}",
    big: "bank=Banque de {C}; insurer=Mutuelle {S}; telecom={C} Télécom; retail chain=Magasins {S}; airline=Air {C}; hospital group=Groupe hospitalier de {C}; city council=Mairie de {C}; publisher=Éditions {S}; utility=Énergie de {C}; logistics firm=Transports {S}",
    emp: "software house={S} Logiciels; startup={S} Labs; consultancy={S} Conseil; e-commerce=Boutique {C}; games studio=Studio {P}; media group=Groupe Médias {C}",
  },
  de: {
    small:
      "bakery=Bäckerei {S}; dentist=Zahnarztpraxis {S}; law firm={S} & {T} Rechtsanwälte; hotel=Hotel {P}; restaurant=Gasthaus {S}; café=Café {P}; architect={S} Architekten; accountant=Steuerberatung {S}; clinic=Praxisklinik {P}; bookshop=Buchhandlung {S}; gym=Fitnessstudio {P}; travel agency=Reisebüro {S}; real-estate agency={S} Immobilien; florist=Blumen {F}; school=Gymnasium {P}; newspaper={C}er Zeitung; car dealer=Autohaus {S}; vet=Tierarztpraxis {S}",
    big: "bank=Sparkasse {C}; insurer={S} Versicherung; telecom={C} Telekom; retail chain=Kaufhaus {S}; airline={C} Air; hospital group=Klinikum {C}; city council=Stadtverwaltung {C}; publisher={S} Verlag; utility=Stadtwerke {C}; logistics firm={S} Logistik",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Beratung; e-commerce={C} Versand; games studio={P} Games; media group={C} Mediengruppe",
  },
  it: {
    small:
      "bakery=Panificio {S}; dentist=Studio Dentistico {S}; law firm=Studio Legale {S} & {T}; hotel=Hotel {P}; restaurant=Trattoria da {F}; café=Bar {P}; architect=Studio {S} Architetti; accountant=Studio {S} Commercialisti; clinic=Clinica {P}; bookshop=Libreria {P}; gym=Palestra {P}; travel agency=Viaggi {S}; real-estate agency=Immobiliare {S}; florist=Fiori di {F}; school=Liceo {P}; newspaper=Gazzetta di {C}; car dealer=Autosalone {S}; vet=Clinica Veterinaria {P}",
    big: "bank=Banca di {C}; insurer=Assicurazioni {S}; telecom={C} Telecomunicazioni; retail chain=Grandi Magazzini {S}; airline={C} Airlines; hospital group=Gruppo Ospedaliero {C}; city council=Comune di {C}; publisher=Edizioni {S}; utility=Energia {C}; logistics firm=Trasporti {S}",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Consulenze; e-commerce=Negozio {C}; games studio=Studio {P}; media group=Gruppo Editoriale {C}",
  },
  nl: {
    small:
      "bakery=Bakkerij {S}; dentist=Tandartspraktijk {P}; law firm={S} & {T} Advocaten; hotel=Hotel {P}; restaurant=Eetcafé {S}; café=Café {P}; architect={S} Architecten; accountant={S} Accountants; clinic=Kliniek {P}; bookshop=Boekhandel {S}; gym=Sportschool {P}; travel agency=Reisbureau {S}; real-estate agency={S} Makelaardij; florist=Bloemen {F}; school=Lyceum {P}; newspaper={C}s Dagblad; car dealer=Autobedrijf {S}; vet=Dierenkliniek {P}",
    big: "bank={C}se Bank; insurer={S} Verzekeringen; telecom={C} Telecom; retail chain=Warenhuis {S}; airline={C} Air; hospital group=Ziekenhuis {C}; city council=Gemeente {C}; publisher=Uitgeverij {S}; utility=Energie {C}; logistics firm={S} Transport",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Advies; e-commerce={C} Webwinkel; games studio={P} Games; media group={C} Mediagroep",
  },
  pl: {
    small:
      "bakery=Piekarnia {S}; dentist=Gabinet Stomatologiczny {P}; law firm=Kancelaria {S} i {T}; hotel=Hotel {P}; restaurant=Restauracja {P}; café=Kawiarnia {P}; architect=Pracownia Architektoniczna {S}; accountant=Biuro Rachunkowe {S}; clinic=Przychodnia {P}; bookshop=Księgarnia {P}; gym=Siłownia {P}; travel agency=Biuro Podróży {S}; real-estate agency=Nieruchomości {S}; florist=Kwiaciarnia {F}; school=Liceum {P}; newspaper=Gazeta {C}; car dealer=Auto {S}; vet=Przychodnia Weterynaryjna {P}",
    big: "bank=Bank {C}; insurer=Towarzystwo Ubezpieczeń {S}; telecom=Telekomunikacja {C}; retail chain=Dom Handlowy {S}; airline=Linie Lotnicze {C}; hospital group=Szpital Miejski {C}; city council=Urząd Miasta {C}; publisher=Wydawnictwo {S}; utility=Energetyka {C}; logistics firm=Transport {S}",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Consulting; e-commerce=Sklep {C}; games studio={P} Games; media group=Grupa Medialna {C}",
  },
  ro: {
    small:
      "bakery=Brutăria {S}; dentist=Cabinet Stomatologic {P}; law firm=Cabinet de Avocatură {S} & {T}; hotel=Hotel {P}; restaurant=Restaurant {P}; café=Cafeneaua {P}; architect=Birou de Arhitectură {S}; accountant=Contabilitate {S}; clinic=Clinica {P}; bookshop=Librăria {P}; gym=Sala de Sport {P}; travel agency=Agenția de Turism {S}; real-estate agency=Imobiliare {S}; florist=Florăria {F}; school=Liceul {P}; newspaper=Gazeta de {C}; car dealer=Auto {S}; vet=Cabinet Veterinar {P}",
    big: "bank=Banca {C}; insurer=Asigurări {S}; telecom=Telecom {C}; retail chain=Magazinele {S}; airline=Aerolinii {C}; hospital group=Spitalul Municipal {C}; city council=Primăria {C}; publisher=Editura {S}; utility=Energia {C}; logistics firm=Transporturi {S}",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Consultanță; e-commerce=Magazin {C}; games studio=Studio {P}; media group=Grupul Media {C}",
  },
  et: {
    small:
      "bakery={S} Pagariäri; dentist={P} Hambakliinik; law firm=Advokaadibüroo {S} & {T}; hotel=Hotell {P}; restaurant=Restoran {P}; café=Kohvik {P}; architect={S} Arhitektid; accountant={S} Raamatupidamine; clinic={P} Kliinik; bookshop={P} Raamatupood; gym={P} Spordiklubi; travel agency={S} Reisid; real-estate agency={S} Kinnisvara; florist={F} Lilled; school={P} Gümnaasium; newspaper={C} Leht; car dealer={S} Auto; vet={P} Loomakliinik",
    big: "bank={C} Pank; insurer={S} Kindlustus; telecom={C} Telekom; retail chain={S} Kaubamaja; airline={C} Air; hospital group={C} Haigla; city council={C} Linnavalitsus; publisher=Kirjastus {S}; utility={C} Energia; logistics firm={S} Logistika",
    emp: "software house={S} Tarkvara; startup={S} Labs; consultancy={S} Konsultatsioonid; e-commerce={C} E-pood; games studio={P} Games; media group={C} Meedia",
  },
  uk: {
    small:
      "bakery=Pekarnia {S}; dentist=Stomatolohiia {P}; law firm=Advokatske biuro {S} i {T}; hotel=Hotel {P}; restaurant=Restoran {P}; café=Kaviarnia {P}; architect=Arkhitekturne biuro {S}; accountant=Bukhhalteriia {S}; clinic=Klinika {P}; bookshop=Knyharnia {P}; gym=Sportklub {P}; travel agency=Turahentsiia {S}; real-estate agency=Nerukhomist {S}; florist=Kvity {F}; school=Litsei {P}; newspaper=Visti {C}; car dealer=Avtosalon {S}; vet=Vetklinika {P}",
    big: "bank=Bank {C}; insurer=Strakhova kompaniia {S}; telecom={C}telekom; retail chain=Univermah {S}; airline=Avialinii {C}; hospital group=Miska likarnia {C}; city council=Miska rada {C}; publisher=Vydavnytstvo {S}; utility={C}enerho; logistics firm={S} Lohistyk",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Konsaltynh; e-commerce={C} Online; games studio={P} Games; media group=Mediahrupa {C}",
  },
  ru: {
    small:
      "bakery=Pekarnia {S}; dentist=Stomatologiia {P}; law firm=Advokatskoe biuro {S} i {T}; hotel=Gostinitsa {P}; restaurant=Restoran {P}; café=Kafe {P}; architect=Arkhitekturnoe biuro {S}; accountant=Bukhgalteriia {S}; clinic=Klinika {P}; bookshop=Knizhnyi {P}; gym=Fitnes {P}; travel agency=Turagentstvo {S}; real-estate agency=Nedvizhimost {S}; florist=Tsvety {F}; school=Litsei {P}; newspaper=Vesti {C}; car dealer=Avtosalon {S}; vet=Vetklinika {P}",
    big: "bank=Bank {C}; insurer=Strakhovaia kompaniia {S}; telecom={C}telekom; retail chain=Univermag {S}; airline=Avialinii {C}; hospital group=Gorodskaia bolnitsa {C}; city council=Administratsiia {C}; publisher=Izdatelstvo {S}; utility={C}energo; logistics firm={S} Logistik",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Konsalting; e-commerce={C} Online; games studio={P} Games; media group=Mediagruppa {C}",
  },
  sv: {
    small:
      "bakery={S}s Bageri; dentist={P} Tandvård; law firm=Advokatfirman {S} & {T}; hotel=Hotell {P}; restaurant=Restaurang {P}; café=Café {P}; architect={S} Arkitekter; accountant={S} Redovisning; clinic={P} Vårdcentral; bookshop={P} Bokhandel; gym={P} Gym; travel agency={S} Resor; real-estate agency={S} Fastigheter; florist={F}s Blommor; school={P}skolan; newspaper={C}-Tidningen; car dealer={S} Bil; vet={P} Djurklinik",
    big: "bank={C} Sparbank; insurer={S} Försäkring; telecom={C} Tele; retail chain=Varuhuset {S}; airline={C} Air; hospital group={C} Sjukhus; city council={C} kommun; publisher={S} Förlag; utility={C} Energi; logistics firm={S} Logistik",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Konsult; e-commerce={C} Webbshop; games studio={P} Games; media group={C} Media",
  },
  cs: {
    small:
      "bakery=Pekárna {S}; dentist=Zubní ordinace {P}; law firm=Advokátní kancelář {S} & {T}; hotel=Hotel {P}; restaurant=Restaurace {P}; café=Kavárna {P}; architect=Ateliér {S}; accountant=Účetnictví {S}; clinic=Poliklinika {P}; bookshop=Knihkupectví {P}; gym=Posilovna {P}; travel agency=Cestovní kancelář {S}; real-estate agency=Reality {S}; florist=Květinářství {F}; school=Gymnázium {P}; newspaper=Deník {C}; car dealer=Autosalon {S}; vet=Veterinární klinika {P}",
    big: "bank=Banka {C}; insurer=Pojišťovna {S}; telecom={C} Telecom; retail chain=Obchodní dům {S}; airline={C} Airlines; hospital group=Nemocnice {C}; city council=Magistrát města {C}; publisher=Nakladatelství {S}; utility=Energie {C}; logistics firm={S} Logistika",
    emp: "software house={S} Software; startup={S} Labs; consultancy={S} Consulting; e-commerce=E-shop {C}; games studio={P} Games; media group=Mediální skupina {C}",
  },
  hu: {
    small:
      "bakery={S} Pékség; dentist={P} Fogászat; law firm={S} és {T} Ügyvédi Iroda; hotel={P} Hotel; restaurant={P} Étterem; café={P} Kávéház; architect={S} Építésziroda; accountant={S} Könyvelőiroda; clinic={P} Klinika; bookshop={P} Könyvesbolt; gym={P} Fitness; travel agency={S} Utazási Iroda; real-estate agency={S} Ingatlan; florist={F} Virágbolt; school={P} Gimnázium; newspaper={C}i Hírlap; car dealer={S} Autóház; vet={P} Állatorvosi Rendelő",
    big: "bank={C} Takarékbank; insurer={S} Biztosító; telecom={C} Telekom; retail chain={S} Áruház; airline={C} Air; hospital group={C} Kórház; city council={C} Polgármesteri Hivatal; publisher={S} Kiadó; utility={C} Energia; logistics firm={S} Logisztika",
    emp: "software house={S} Szoftver; startup={S} Labs; consultancy={S} Tanácsadó; e-commerce={C} Webáruház; games studio={P} Games; media group={C} Médiacsoport",
  },
  tr: {
    small:
      "bakery={S} Fırını; dentist={P} Diş Kliniği; law firm={S} & {T} Hukuk Bürosu; hotel=Otel {P}; restaurant={P} Lokantası; café={P} Kahvesi; architect={S} Mimarlık; accountant={S} Muhasebe; clinic={P} Kliniği; bookshop={P} Kitabevi; gym={P} Spor Salonu; travel agency={S} Turizm; real-estate agency={S} Emlak; florist={F} Çiçekçilik; school={P} Koleji; newspaper={C} Gazetesi; car dealer={S} Otomotiv; vet={P} Veteriner Kliniği",
    big: "bank={C} Bankası; insurer={S} Sigorta; telecom={C} Telekom; retail chain={S} Mağazaları; airline={C} Hava Yolları; hospital group={C} Hastanesi; city council={C} Belediyesi; publisher={S} Yayınları; utility={C} Enerji; logistics firm={S} Lojistik",
    emp: "software house={S} Yazılım; startup={S} Labs; consultancy={S} Danışmanlık; e-commerce={C} Online; games studio={P} Games; media group={C} Medya Grubu",
  },
};

/** the language of business names in each country (countries not listed use English) */
const LANG: Record<string, string> = Object.fromEntries(
  (
    [
      ["us", "US"],
      ["es", "MX AR CO CL UY PE EC BO PY VE CR PA GT HN SV NI DO CU GQ"],
      ["pt", "PT BR AO MZ CV ST GW TL"],
      ["fr", "FR BE LU MC SN CI CM BJ BF ML NE TG GA CG CD CF TD MG HT DJ KM BI RW MA DZ TN"],
      ["de", "DE AT CH LI"],
      ["it", "IT SM"],
      ["nl", "NL SR"],
      ["pl", "PL"],
      ["ro", "RO MD"],
      ["et", "EE"],
      ["uk", "UA"],
      ["ru", "RU BY KZ KG"],
      ["sv", "SE"],
      ["cs", "CZ SK"],
      ["hu", "HU"],
      ["tr", "TR"],
    ] as [string, string][]
  ).flatMap(([l, cs]) => cs.split(" ").map((cc) => [cc, l])),
);
export const firmLang = (cc: string) => LANG[cc] ?? "en";
export type Pattern = [type: string, pattern: string];
const parse = (x: string): Pattern[] =>
  x
    .split(";")
    .filter((p) => p.includes("="))
    .map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    });
const cache: Record<string, { small: Pattern[]; big: Pattern[]; emp: Pattern[] }> = {};
export function kitOf(cc: string) {
  const l = firmLang(cc);
  // a variant ("us") overrides some patterns of its base language ("en")
  const merge = (base: string, over: string) => {
    const o = new Map(parse(over));
    return parse(base).map(([t, p]): Pattern => [t, o.get(t) ?? p]);
  };
  return (cache[l] ??=
    l === "us"
      ? { small: merge(K.en.small, K.us.small), big: merge(K.en.big, K.us.big), emp: parse(K.en.emp) }
      : { small: parse(K[l].small), big: parse(K[l].big), emp: parse(K[l].emp) });
}
