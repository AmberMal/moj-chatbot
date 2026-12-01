// Lekcja 4: narzędzia korzystające z publicznych API bez klucza: pogoda, waluty, swieta, wikipedia, przestepczosc.
// Działają tylko na serwerze. Zwracają tylko potrzebne pola + godzinę pobrania.
// Gdy API nie odpowiada albo nie ma danych – zwracają czytelny komunikat po polsku (ok: false), a nie błąd aplikacji.

import { jsonSchema, tool } from "ai";

// Godzina pobrania – czas Londynu (np. „12.11.2026, 18:30:05”). Ta sama postać co w lib/amber-tools-local.ts
// (kopia, bo pliki lib/ nie importują się nawzajem w czasie działania – testy uruchamiają je bez bundlera).
function fetchedAtLabel(date: Date): string {
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export const API_TIMEOUT_MS = 8000;
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type ApiOptions = { fetch?: FetchLike; now?: () => Date; timeoutMs?: number };

type Check<T> = { success: true; value: T } | { success: false; error: Error };
const ok = <T>(value: T): Check<T> => ({ success: true, value });
const bad = <T>(message: string): Check<T> => ({ success: false, error: new Error(message) });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every((k) => allowed.includes(k));

export type ApiFailure = { ok: false; komunikat: string; pobrano: string };
const UNAVAILABLE = (serwis: string) => `Serwis ${serwis} nie odpowiada. Spróbuj ponownie za chwilę.`;
// Lekcja 4, Warsztat 2 (Standard): przekroczony limit czasu zapytania → „Źródło nie odpowiada (nazwa źródła).”
export const SOURCE_TIMEOUT = (zrodlo: string) => `Źródło nie odpowiada (${zrodlo}).`;

type GetResult = { status: "ok"; data: unknown } | { status: "notFound" } | { status: "error"; timedOut?: boolean };

// Komunikat dla nieudanego zapytania: przekroczony czas → „Źródło nie odpowiada (…)”, inny błąd → „Serwis … nie odpowiada”.
const unavailable = (serwis: string, zrodlo: string, res?: GetResult) =>
  res && res.status === "error" && res.timedOut ? SOURCE_TIMEOUT(zrodlo) : UNAVAILABLE(serwis);

// Pobranie JSON z limitem czasu. 404 = brak danych; inne błędy/timeout/zły JSON = serwis niedostępny.
async function getJson(url: string, options: ApiOptions, headers?: Record<string, string>): Promise<GetResult> {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? API_TIMEOUT_MS);
  try {
    const response = await doFetch(url, { headers: { Accept: "application/json", ...headers }, signal: controller.signal });
    if (response.status === 404) return { status: "notFound" };
    if (!response.ok) return { status: "error" };
    const textBody = await response.text();
    if (!textBody.trim()) return { status: "ok", data: null };
    return { status: "ok", data: JSON.parse(textBody) as unknown };
  } catch {
    return controller.signal.aborted ? { status: "error", timedOut: true } : { status: "error" };
  } finally {
    clearTimeout(timer);
  }
}

const nowLabel = (options: ApiOptions) => fetchedAtLabel((options.now ?? (() => new Date()))());
const fail = (komunikat: string, options: ApiOptions): ApiFailure => ({ ok: false, komunikat, pobrano: nowLabel(options) });

// Dzisiejsza data (YYYY-MM-DD) w danej strefie.
function isoDateIn(timeZone: string, date: Date): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// ---------------------------------------------------------------------------
// pogoda – Open-Meteo: geokodowanie nazwy miasta + prognoza dzienna (do 16 dni)
// ---------------------------------------------------------------------------
export const FORECAST_DAYS = 16;
const WEATHER_CODES: Record<number, string> = {
  0: "bezchmurnie", 1: "przeważnie pogodnie", 2: "częściowe zachmurzenie", 3: "pochmurno",
  45: "mgła", 48: "mgła z szadzią",
  51: "lekka mżawka", 53: "mżawka", 55: "gęsta mżawka", 56: "marznąca mżawka", 57: "gęsta marznąca mżawka",
  61: "lekki deszcz", 63: "deszcz", 65: "ulewny deszcz", 66: "marznący deszcz", 67: "silny marznący deszcz",
  71: "lekki śnieg", 73: "śnieg", 75: "intensywny śnieg", 77: "ziarna śniegu",
  80: "przelotny deszcz", 81: "przelotne opady deszczu", 82: "gwałtowne ulewy",
  85: "przelotny śnieg", 86: "intensywne opady śniegu",
  95: "burza", 96: "burza z gradem", 99: "silna burza z gradem",
};

export type WeatherInput = { miasto: string; data?: string };
export type WeatherResult =
  | {
      ok: true;
      miasto: string;
      kraj: string;
      data: string;
      temperaturaMinC: number;
      temperaturaMaxC: number;
      opadyMm: number;
      opis: string;
      zrodlo: "Open-Meteo";
      pobrano: string;
    }
  | ApiFailure;

// Geokodowanie nazwy miasta (Open-Meteo) – jedno zapytanie. Używa go narzędzie pogoda i Dashboard (lekcja 4, W3).
export type GeoPlace = {
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  countryCode: string;
  timezone: string;
};
export type GeocodeResult = { ok: true; place: GeoPlace } | ApiFailure;

export async function geocodeCity(miasto: string, options: ApiOptions = {}): Promise<GeocodeResult> {
  const geoUrl =
    "https://geocoding-api.open-meteo.com/v1/search?" +
    new URLSearchParams({ name: miasto, count: "1", language: "pl", format: "json" }).toString();
  const geo = await getJson(geoUrl, options);
  if (geo.status === "error") return fail(unavailable("pogodowy Open-Meteo", "Open-Meteo", geo), options);
  const place = geo.status === "ok" && isObject(geo.data) && Array.isArray(geo.data.results) ? geo.data.results[0] : undefined;
  if (!isObject(place) || typeof place.latitude !== "number" || typeof place.longitude !== "number") {
    return fail(`Nie znalazłam miasta „${miasto}”. Sprawdź pisownię albo podaj większe miasto w pobliżu.`, options);
  }
  return {
    ok: true,
    place: {
      name: typeof place.name === "string" ? place.name : miasto,
      latitude: place.latitude,
      longitude: place.longitude,
      country: typeof place.country === "string" ? place.country : "",
      countryCode: typeof place.country_code === "string" ? place.country_code.toUpperCase() : "",
      timezone: typeof place.timezone === "string" ? place.timezone : "UTC",
    },
  };
}

// place – opcjonalnie wynik geocodeCity (Dashboard), żeby nie geokodować drugi raz. Bez niego – jak dotąd.
export async function getWeather(
  { miasto, data }: WeatherInput,
  options: ApiOptions = {},
  knownPlace?: GeoPlace,
): Promise<WeatherResult> {
  let place: GeoPlace;
  if (knownPlace) {
    place = knownPlace;
  } else {
    const geo = await geocodeCity(miasto, options);
    if (!geo.ok) return geo;
    place = geo.place;
  }
  const timeZone = place.timezone;
  const day = data ?? isoDateIn(timeZone, (options.now ?? (() => new Date()))());

  const forecastUrl =
    "https://api.open-meteo.com/v1/forecast?" +
    new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code",
      timezone: "auto",
      forecast_days: String(FORECAST_DAYS),
    }).toString();
  const forecast = await getJson(forecastUrl, options);
  if (forecast.status !== "ok") return fail(unavailable("pogodowy Open-Meteo", "Open-Meteo", forecast), options);
  const daily = isObject(forecast.data) && isObject(forecast.data.daily) ? forecast.data.daily : null;
  const times = daily && Array.isArray(daily.time) ? daily.time : [];
  const i = times.indexOf(day);
  if (!daily || i < 0) {
    const first = typeof times[0] === "string" ? times[0] : null;
    const last = typeof times[times.length - 1] === "string" ? times[times.length - 1] : null;
    return fail(
      first && last
        ? `Prognoza na ${day} jest niedostępna. Mogę podać prognozę od ${first} do ${last}.`
        : `Prognoza na ${day} jest niedostępna.`,
      options,
    );
  }
  const at = (key: string) => (Array.isArray(daily[key]) ? (daily[key] as unknown[])[i] : undefined);
  const max = at("temperature_2m_max");
  const min = at("temperature_2m_min");
  const rain = at("precipitation_sum");
  const code = at("weather_code");
  if (typeof max !== "number" || typeof min !== "number") return fail(`Prognoza na ${day} jest niedostępna.`, options);
  return {
    ok: true,
    miasto: place.name,
    kraj: place.country,
    data: day,
    temperaturaMinC: min,
    temperaturaMaxC: max,
    opadyMm: typeof rain === "number" ? rain : 0,
    opis: typeof code === "number" ? (WEATHER_CODES[code] ?? "brak opisu") : "brak opisu",
    zrodlo: "Open-Meteo",
    pobrano: nowLabel(options),
  };
}

export function createWeatherTool(options: ApiOptions = {}) {
  return tool({
    description:
      "Prognoza pogody dla miasta na wybrany dzień (dziś lub do 15 dni naprzód): temperatura min/max, opady i opis. " +
      "Użyj, gdy klient pyta o pogodę. Podaj nazwę miasta oraz datę w formacie RRRR-MM-DD (bez daty = dziś). " +
      "Jeśli klient mówi „jutro” albo podaje dzień tygodnia, najpierw ustal datę narzędziem czas.",
    inputSchema: jsonSchema<WeatherInput>(
      {
        type: "object",
        properties: {
          miasto: { type: "string", minLength: 1, maxLength: 100 },
          data: { type: "string", description: "RRRR-MM-DD" },
        },
        required: ["miasto"],
        additionalProperties: false,
      },
      {
        validate: (v) => {
          if (!isObject(v) || !onlyKeys(v, ["miasto", "data"])) return bad("Nieprawidłowe dane pogody.");
          const miasto = typeof v.miasto === "string" ? v.miasto.trim() : "";
          if (!miasto || miasto.length > 100) return bad("Podaj nazwę miasta (do 100 znaków).");
          if (v.data !== undefined && (typeof v.data !== "string" || !isRealDate(v.data))) {
            return bad("Datę podaj w formacie RRRR-MM-DD.");
          }
          return ok({ miasto, ...(typeof v.data === "string" ? { data: v.data } : {}) });
        },
      },
    ),
    execute: async (input) => getWeather(input, options),
  });
}

// ---------------------------------------------------------------------------
// waluty – API NBP: kurs średni waluty w złotych (tabela A, potem B) i przeliczenie kwoty
// ---------------------------------------------------------------------------
export type CurrencyInput = { waluta: string; kwota?: number };
export type CurrencyResult =
  | {
      ok: true;
      waluta: string;
      kod: string;
      kursPLN: number;
      dataKursu: string;
      tabela: "A" | "B";
      kwota?: number;
      kwotaPLN?: number;
      zrodlo: "NBP";
      pobrano: string;
    }
  | ApiFailure;

// Kurs starszy niż tyle dni nie jest podawany jako aktualny (tabela B NBP wychodzi raz w tygodniu).
export const MAX_RATE_AGE_DAYS = 14;

// Tabela A NBP; tabela B TYLKO gdy tabela A odpowie 404 (brak waluty w tabeli A).
// Każdy inny błąd tabeli A = serwis NBP niedostępny (bez przechodzenia do tabeli B).
export async function getCurrency({ waluta, kwota }: CurrencyInput, options: ApiOptions = {}): Promise<CurrencyResult> {
  const code = waluta.toUpperCase();
  if (code === "PLN") return fail("Złoty (PLN) to waluta bazowa – kurs wynosi 1.", options);
  const url = (table: "A" | "B") => `https://api.nbp.pl/api/exchangerates/rates/${table}/${code}/?format=json`;
  let table: "A" | "B" = "A";
  let res = await getJson(url("A"), options);
  if (res.status === "notFound") {
    table = "B";
    res = await getJson(url("B"), options);
  }
  if (res.status === "notFound") {
    return fail(`NBP nie publikuje kursu waluty „${code}”. Podaj trzyliterowy kod, np. EUR, USD, GBP.`, options);
  }
  if (res.status === "error") return fail(unavailable("NBP", "NBP", res), options);
  const d = res.data;
  const rate = isObject(d) && Array.isArray(d.rates) ? d.rates[0] : undefined;
  if (!isObject(d) || !isObject(rate) || typeof rate.mid !== "number" || !Number.isFinite(rate.mid) || rate.mid <= 0) {
    return fail(UNAVAILABLE("NBP"), options);
  }
  const effectiveDate = typeof rate.effectiveDate === "string" ? rate.effectiveDate : "";
  if (!isRealDate(effectiveDate)) return fail(UNAVAILABLE("NBP"), options);
  const nowDate = (options.now ?? (() => new Date()))();
  const ageDays = (Date.parse(isoDateIn("Europe/Warsaw", nowDate)) - Date.parse(effectiveDate)) / 86_400_000;
  if (ageDays > MAX_RATE_AGE_DAYS) {
    return fail(
      `Najnowszy kurs waluty „${code}” w NBP pochodzi z ${effectiveDate} (starszy niż ${MAX_RATE_AGE_DAYS} dni), ` +
        "więc nie podaję go jako aktualnego.",
      options,
    );
  }
  return {
    ok: true,
    waluta: typeof d.currency === "string" ? d.currency : code,
    kod: typeof d.code === "string" ? d.code : code,
    kursPLN: rate.mid,
    dataKursu: effectiveDate,
    tabela: table,
    ...(kwota !== undefined ? { kwota, kwotaPLN: Math.round(kwota * rate.mid * 100) / 100 } : {}),
    zrodlo: "NBP",
    pobrano: nowLabel(options),
  };
}

export function createCurrencyTool(options: ApiOptions = {}) {
  return tool({
    description:
      "Aktualny średni kurs waluty wobec złotego (PLN) według NBP i opcjonalnie przeliczenie kwoty na złote. " +
      "Użyj, gdy klient pyta o kurs waluty albo ile złotych to podana kwota w obcej walucie. " +
      "Podaj trzyliterowy kod ISO (np. EUR, USD, GBP).",
    inputSchema: jsonSchema<CurrencyInput>(
      {
        type: "object",
        properties: {
          waluta: { type: "string", pattern: "^[A-Za-z]{3}$" },
          kwota: { type: "number", minimum: 0 },
        },
        required: ["waluta"],
        additionalProperties: false,
      },
      {
        validate: (v) => {
          if (!isObject(v) || !onlyKeys(v, ["waluta", "kwota"])) return bad("Nieprawidłowe dane waluty.");
          if (typeof v.waluta !== "string" || !/^[A-Za-z]{3}$/.test(v.waluta)) {
            return bad("Podaj trzyliterowy kod waluty, np. EUR.");
          }
          if (v.kwota !== undefined && (typeof v.kwota !== "number" || !Number.isFinite(v.kwota) || v.kwota < 0 || v.kwota > 1e12)) {
            return bad("Kwota musi być liczbą od 0 do 10^12.");
          }
          return ok({ waluta: v.waluta.toUpperCase(), ...(typeof v.kwota === "number" ? { kwota: v.kwota } : {}) });
        },
      },
    ),
    execute: async (input) => getCurrency(input, options),
  });
}

// ---------------------------------------------------------------------------
// swieta – Nager.Date: dni wolne od pracy w kraju i roku
// ---------------------------------------------------------------------------
export type HolidaysInput = { kraj: string; rok: number };
// regiony – tylko gdy Nager.Date je zwraca (pole counties, np. „GB-SCT”). Brak pola = API nie wskazało regionu.
// ogolnokrajowe – pole „global” z Nager.Date (true = cały kraj, false = tylko część kraju). Brak pola = API nie podało zakresu.
export type Holiday = { data: string; nazwaLokalna: string; nazwa: string; ogolnokrajowe?: boolean; regiony?: string[] };
// Czytelne nazwy kodów regionów (ISO 3166-2). Nieznane kody pokazujemy bez zmian.
const REGION_NAMES: Record<string, string> = {
  "GB-ENG": "Anglia",
  "GB-WLS": "Walia",
  "GB-SCT": "Szkocja",
  "GB-NIR": "Irlandia Północna",
};
function regionsOf(counties: unknown): string[] | undefined {
  if (!Array.isArray(counties)) return undefined;
  const list = counties
    .filter((c): c is string => typeof c === "string" && /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(c))
    .slice(0, 20)
    .map((c) => REGION_NAMES[c] ?? c);
  return list.length > 0 ? list : undefined;
}
export type HolidaysResult =
  | { ok: true; kraj: string; rok: number; swieta: Holiday[]; zrodlo: "Nager.Date"; pobrano: string }
  | ApiFailure;

export async function getHolidays({ kraj, rok }: HolidaysInput, options: ApiOptions = {}): Promise<HolidaysResult> {
  const cc = kraj.toUpperCase();
  const res = await getJson(`https://date.nager.at/api/v3/PublicHolidays/${rok}/${cc}`, options);
  if (res.status === "error") return fail(unavailable("Nager.Date", "Nager.Date", res), options);
  const unknownCountry = `Nie mam listy świąt dla kraju „${cc}”. Podaj dwuliterowy kod kraju, np. PL, GB, DE.`;
  if (res.status === "notFound" || !Array.isArray(res.data) || res.data.length === 0) return fail(unknownCountry, options);
  const swieta: Holiday[] = res.data
    .filter(isObject)
    .filter((h) => typeof h.date === "string")
    .slice(0, 40)
    .map((h) => {
      const regiony = regionsOf(h.counties);
      return {
        data: h.date as string,
        nazwaLokalna: typeof h.localName === "string" ? h.localName : "",
        nazwa: typeof h.name === "string" ? h.name : "",
        ...(typeof h.global === "boolean" ? { ogolnokrajowe: h.global } : {}),
        ...(regiony ? { regiony } : {}),
      };
    });
  if (swieta.length === 0) return fail(unknownCountry, options);
  return { ok: true, kraj: cc, rok, swieta, zrodlo: "Nager.Date", pobrano: nowLabel(options) };
}

export function createHolidaysTool(options: ApiOptions = {}) {
  return tool({
    description:
      "Lista dni wolnych od pracy (świąt państwowych) w podanym kraju i roku. Pole ogolnokrajowe: true = cały kraj, " +
      "false = tylko część kraju (regiony podane w polu regiony, jeśli są). Bez tych pól nie określaj zakresu ani regionu. " +
      "Użyj, gdy klient pyta o święta, " +
      "dni wolne lub bank holidays. Podaj dwuliterowy kod kraju ISO (PL, GB, DE…) i rok. " +
      "Dla Wielkiej Brytanii użyj GB. Bieżący rok ustal narzędziem czas, jeśli nie jest podany.",
    inputSchema: jsonSchema<HolidaysInput>(
      {
        type: "object",
        properties: {
          kraj: { type: "string", pattern: "^[A-Za-z]{2}$" },
          rok: { type: "integer", minimum: 1975, maximum: 2075 },
        },
        required: ["kraj", "rok"],
        additionalProperties: false,
      },
      {
        validate: (v) => {
          if (!isObject(v) || !onlyKeys(v, ["kraj", "rok"])) return bad("Nieprawidłowe dane świąt.");
          if (typeof v.kraj !== "string" || !/^[A-Za-z]{2}$/.test(v.kraj)) return bad("Podaj dwuliterowy kod kraju, np. PL.");
          if (typeof v.rok !== "number" || !Number.isInteger(v.rok) || v.rok < 1975 || v.rok > 2075) {
            return bad("Rok musi być liczbą całkowitą od 1975 do 2075.");
          }
          return ok({ kraj: v.kraj.toUpperCase(), rok: v.rok });
        },
      },
    ),
    execute: async (input) => getHolidays(input, options),
  });
}

// ---------------------------------------------------------------------------
// wikipedia – krótkie streszczenie hasła z polskiej Wikipedii + link
// ---------------------------------------------------------------------------
export const WIKI_USER_AGENT = "AmberChatbot/1.0 (projekt szkoleniowy; https://github.com/AmberMal/moj-chatbot)";
const MAX_EXTRACT_CHARS = 1200;
export type WikiResult =
  | { ok: true; tytul: string; streszczenie: string; link: string; zrodlo: "Wikipedia (pl)"; pobrano: string }
  | ApiFailure;

export async function getWikipedia({ haslo }: { haslo: string }, options: ApiOptions = {}): Promise<WikiResult> {
  const title = encodeURIComponent(haslo.trim().replace(/\s+/g, "_"));
  const res = await getJson(`https://pl.wikipedia.org/api/rest_v1/page/summary/${title}`, options, {
    "Api-User-Agent": WIKI_USER_AGENT,
    "User-Agent": WIKI_USER_AGENT,
  });
  if (res.status === "error") return fail(unavailable("Wikipedia", "Wikipedia", res), options);
  const notFound = `W polskiej Wikipedii nie ma hasła „${haslo}”. Spróbuj innej nazwy.`;
  if (res.status === "notFound" || !isObject(res.data)) return fail(notFound, options);
  const d = res.data;
  const link =
    isObject(d.content_urls) && isObject(d.content_urls.desktop) && typeof d.content_urls.desktop.page === "string"
      ? d.content_urls.desktop.page
      : `https://pl.wikipedia.org/wiki/${title}`;
  if (d.type === "disambiguation") {
    return fail(`Hasło „${haslo}” ma kilka znaczeń. Doprecyzuj, o które chodzi (lista znaczeń: ${link}).`, options);
  }
  const extract = typeof d.extract === "string" ? d.extract.trim() : "";
  if (!extract) return fail(notFound, options);
  return {
    ok: true,
    tytul: typeof d.title === "string" ? d.title : haslo,
    streszczenie: extract.length > MAX_EXTRACT_CHARS ? `${extract.slice(0, MAX_EXTRACT_CHARS)}…` : extract,
    link,
    zrodlo: "Wikipedia (pl)",
    pobrano: nowLabel(options),
  };
}

export function createWikipediaTool(options: ApiOptions = {}) {
  return tool({
    description:
      "Krótkie streszczenie hasła z polskiej Wikipedii wraz z linkiem do artykułu. Użyj, gdy klient pyta, czym jest " +
      "pojęcie, miejsce, osoba lub rzecz o charakterze encyklopedycznym. Nie używaj do informacji o Amber " +
      "(ceny, usługi, zasady – tylko baza wiedzy). Podaj samo hasło, np. „Monitoring wizyjny”.",
    inputSchema: jsonSchema<{ haslo: string }>(
      {
        type: "object",
        properties: { haslo: { type: "string", minLength: 1, maxLength: 200 } },
        required: ["haslo"],
        additionalProperties: false,
      },
      {
        validate: (v) => {
          if (!isObject(v) || !onlyKeys(v, ["haslo"])) return bad("Nieprawidłowe dane Wikipedii.");
          const haslo = typeof v.haslo === "string" ? v.haslo.trim() : "";
          if (!haslo || haslo.length > 200) return bad("Podaj hasło do wyszukania (do 200 znaków).");
          return ok({ haslo });
        },
      },
    ),
    execute: async (input) => getWikipedia(input, options),
  });
}

// ---------------------------------------------------------------------------
// przestepczosc – lekcja 4, Warsztat 1 (Fast): liczba przestępstw zgłoszonych policji (data.police.uk)
// w promieniu ok. 1 mili od PEŁNEGO brytyjskiego kodu pocztowego, w ostatnim opublikowanym miesiącu.
// Trzy zapytania: postcodes.io (kod → współrzędne) i crime-last-updated (miesiąc) równolegle, potem crimes-street.
// Wynik zawiera wyłącznie liczby, kategorie, miesiąc, promień, źródło i uwagi o dokładności – bez nazw ulic,
// identyfikatorów i wyników spraw oraz BEZ żadnych ocen bezpieczeństwa okolicy.
// Obszar działania Amber liczy istniejąca funkcja checkArea (sprawdzObszar) – przekazywana z zewnątrz (deps),
// bo pliki lib/ nie importują się nawzajem w czasie działania.
// ---------------------------------------------------------------------------
export const CRIME_TIMEOUT_MS = 6000; // na jedno zapytanie; 2 etapy → najwyżej ok. 12 s
export const CRIME_RADIUS = "ok. 1 mila (ok. 1,6 km)";
export const CRIME_SOURCE = "data.police.uk (Open Government Licence v3.0)";
export const CRIME_NOTE =
  "Lokalizacje w danych policji są przybliżone (anonimizowane). Liczby to zgłoszenia zarejestrowane przez policję " +
  "w jednym miesiącu w promieniu ok. 1 mili; dane są publikowane z opóźnieniem.";
export const CRIME_EMPTY_NOTE =
  "Brak zgłoszeń w danych za ten miesiąc – nie musi to oznaczać braku przestępstw (dane mogą być niepełne).";
export const CRIME_MESSAGES = {
  invalid: "To nie wygląda na poprawny brytyjski kod pocztowy – poproś klienta o pełny kod pocztowy (np. SW19 1AA).",
  outward:
    "Proszę podać pełny kod pocztowy (np. SW19 1AA) – sama część kodu obejmuje zbyt duży obszar, aby wskazać okolicę obiektu.",
  notCovered:
    "Dane policji (data.police.uk) obejmują tylko Anglię, Walię i Irlandię Północną – dla tego kodu pocztowego nie są dostępne.",
  crimesUnavailable: "Serwis data.police.uk nie odpowiada albo zwrócił zbyt dużo danych. Spróbuj ponownie za chwilę.",
} as const;
const OTHER_CRIME_LABEL = "inne przestępstwa";
// Kategorie data.police.uk (crime-categories) → nazwy po polsku. Nieznana kategoria → „inne przestępstwa”.
export const CRIME_CATEGORY_LABELS: Record<string, string> = {
  "anti-social-behaviour": "zachowania aspołeczne",
  "bicycle-theft": "kradzieże rowerów",
  burglary: "włamania",
  "criminal-damage-arson": "zniszczenie mienia i podpalenia",
  drugs: "przestępstwa narkotykowe",
  "other-theft": "inne kradzieże",
  "possession-of-weapons": "posiadanie broni",
  "public-order": "naruszenie porządku publicznego",
  robbery: "rozboje",
  shoplifting: "kradzieże sklepowe",
  "theft-from-the-person": "kradzieże z osoby (np. kieszonkowe)",
  "vehicle-crime": "przestępstwa związane z pojazdami",
  "violent-crime": "przemoc i przestępstwa seksualne",
  "other-crime": OTHER_CRIME_LABEL,
};
const POLISH_MONTHS = [
  "styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec",
  "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień",
];
// Ten sam wzorzec pełnego kodu co w checkArea (lib/amber-tools.ts) – zgodność sprawdza test.
const CRIME_POSTCODE_FULL = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/;
const CRIME_POSTCODE_OUTWARD = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const POLICE_DATA_COUNTRIES = ["England", "Wales", "Northern Ireland"];

export type AmberAreaStatus = "w_obszarze" | "do_potwierdzenia" | "poza_obszarem";
export type CrimeDeps = { areaCheck: (kodPocztowy: string) => { wynik: string } };
export type CrimeCategoryCount = { kategoria: string; liczba: number };
export type CrimeResult =
  | {
      ok: true;
      kodPocztowy: string;
      typLokalizacji: "pełny kod pocztowy";
      obszar: string;
      obszarDzialaniaAmber: AmberAreaStatus;
      promien: string;
      miesiac: string; // RRRR-MM
      miesiacOpis: string; // np. „wrzesień 2026”
      lacznie: number;
      kategorie: CrimeCategoryCount[];
      uwagi: string;
      zrodlo: string;
      pobrano: string;
    }
  | ApiFailure;

export function normalizePostcode(input: string): string {
  return String(input ?? "").toUpperCase().replace(/\s+/g, "").slice(0, 10);
}
const displayPostcode = (normalized: string) => `${normalized.slice(0, -3)} ${normalized.slice(-3)}`;

export function crimeMonthLabel(month: string): string {
  const m = Number(month.slice(5, 7));
  return `${POLISH_MONTHS[m - 1]} ${month.slice(0, 4)}`;
}

// Liczenie zgłoszeń po kategoriach (malejąco, przy remisie alfabetycznie). Wpisy bez kategorii są pomijane.
export function countCrimes(items: unknown[]): { lacznie: number; kategorie: CrimeCategoryCount[] } {
  const counts = new Map<string, number>();
  let lacznie = 0;
  for (const item of items) {
    if (!isObject(item) || typeof item.category !== "string" || !item.category) continue;
    const label = CRIME_CATEGORY_LABELS[item.category] ?? OTHER_CRIME_LABEL;
    counts.set(label, (counts.get(label) ?? 0) + 1);
    lacznie++;
  }
  const kategorie = [...counts.entries()]
    .map(([kategoria, liczba]) => ({ kategoria, liczba }))
    .sort((a, b) => b.liczba - a.liczba || a.kategoria.localeCompare(b.kategoria, "pl"));
  return { lacznie, kategorie };
}

function areaStatus(deps: CrimeDeps, normalized: string): AmberAreaStatus {
  let wynik = "";
  try {
    wynik = deps.areaCheck(normalized).wynik;
  } catch {
    wynik = "";
  }
  return wynik === "w_obszarze" || wynik === "poza_obszarem" ? wynik : "do_potwierdzenia";
}

export async function getCrimeStats(
  { kodPocztowy }: { kodPocztowy: string },
  options: ApiOptions,
  deps: CrimeDeps,
): Promise<CrimeResult> {
  const normalized = normalizePostcode(kodPocztowy);
  if (!CRIME_POSTCODE_FULL.test(normalized)) {
    return fail(CRIME_POSTCODE_OUTWARD.test(normalized) ? CRIME_MESSAGES.outward : CRIME_MESSAGES.invalid, options);
  }
  const opts: ApiOptions = { ...options, timeoutMs: options.timeoutMs ?? CRIME_TIMEOUT_MS };

  // Etap 1 (równolegle): kod → współrzędne oraz miesiąc ostatniej aktualizacji danych policji.
  const [pc, updated] = await Promise.all([
    getJson(`https://api.postcodes.io/postcodes/${encodeURIComponent(normalized)}`, opts),
    getJson("https://data.police.uk/api/crime-last-updated", opts),
  ]);
  if (pc.status === "notFound") {
    return fail(`Nie znalazłam kodu pocztowego „${displayPostcode(normalized)}”. Poproś klienta o sprawdzenie kodu.`, opts);
  }
  const result = pc.status === "ok" && isObject(pc.data) && isObject(pc.data.result) ? pc.data.result : null;
  if (!result) return fail(unavailable("postcodes.io", "postcodes.io", pc), opts);
  const country = typeof result.country === "string" ? result.country : "";
  const lat = result.latitude;
  const lng = result.longitude;
  if (
    !POLICE_DATA_COUNTRIES.includes(country) ||
    typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)
  ) {
    return fail(CRIME_MESSAGES.notCovered, opts);
  }
  const lastDate = updated.status === "ok" && isObject(updated.data) && typeof updated.data.date === "string" ? updated.data.date : "";
  const month = lastDate.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail(unavailable("data.police.uk", "data.police.uk", updated), opts);

  // Etap 2: zgłoszenia w promieniu ok. 1 mili (stały promień API) w tym miesiącu.
  const crimes = await getJson(
    `https://data.police.uk/api/crimes-street/all-crime?date=${month}&lat=${lat}&lng=${lng}`,
    opts,
  );
  if (crimes.status === "notFound") return fail(`Brak danych policji za ${crimeMonthLabel(month)}.`, opts);
  if (crimes.status === "error" && crimes.timedOut) return fail(SOURCE_TIMEOUT("data.police.uk"), opts);
  if (crimes.status !== "ok" || !Array.isArray(crimes.data)) return fail(CRIME_MESSAGES.crimesUnavailable, opts);

  const { lacznie, kategorie } = countCrimes(crimes.data);
  return {
    ok: true,
    kodPocztowy: typeof result.postcode === "string" && result.postcode ? result.postcode : displayPostcode(normalized),
    typLokalizacji: "pełny kod pocztowy",
    obszar: typeof result.admin_district === "string" ? result.admin_district : "",
    obszarDzialaniaAmber: areaStatus(deps, normalized),
    promien: CRIME_RADIUS,
    miesiac: month,
    miesiacOpis: crimeMonthLabel(month),
    lacznie,
    kategorie,
    uwagi: lacznie === 0 ? `${CRIME_NOTE} ${CRIME_EMPTY_NOTE}` : CRIME_NOTE,
    zrodlo: CRIME_SOURCE,
    pobrano: nowLabel(opts),
  };
}

export function createCrimeTool(options: ApiOptions = {}, deps: CrimeDeps) {
  return tool({
    description:
      "Liczba przestępstw zgłoszonych policji (data.police.uk) w promieniu ok. 1 mili od PEŁNEGO brytyjskiego kodu " +
      "pocztowego (np. SW19 1AA), w ostatnim opublikowanym miesiącu, w podziale na kategorie. Zwraca też, czy kod " +
      "leży w obszarze działania firmy. Użyj, gdy klient pyta o przestępczość, włamania lub zgłoszenia w okolicy " +
      "swojego obiektu. Dane przekazuj neutralnie – nie oceniaj na ich podstawie bezpieczeństwa okolicy.",
    inputSchema: jsonSchema<{ kodPocztowy: string }>(
      {
        type: "object",
        properties: { kodPocztowy: { type: "string", minLength: 1, maxLength: 12, description: "Pełny kod pocztowy klienta" } },
        required: ["kodPocztowy"],
        additionalProperties: false,
      },
      {
        validate: (v) => {
          if (!isObject(v) || !onlyKeys(v, ["kodPocztowy"])) return bad("Nieprawidłowe dane kodu pocztowego.");
          const kod = typeof v.kodPocztowy === "string" ? v.kodPocztowy.trim() : "";
          if (!kod || kod.length > 12) return bad("Podaj pełny kod pocztowy (np. SW19 1AA).");
          return ok({ kodPocztowy: kod });
        },
      },
    ),
    execute: async (input) => getCrimeStats(input, options, deps),
  });
}

// ---------------------------------------------------------------------------
// Lekcja 9: wiadomości – darmowy kanał RSS Google News (bez klucza, bez bibliotek). Używa go poranny briefing.
// Tytuł, serwis, data i link biorę WPROST z kanału – link to dokładnie <link> z RSS.
// ---------------------------------------------------------------------------
export type NewsItem = { tytul: string; serwis: string; data: string; link: string };
export type NewsResult = { ok: true; temat: string; wiadomosci: NewsItem[]; zrodlo: "Google News"; pobrano: string } | ApiFailure;
export type NewsInput = { temat: string; ile?: number; jezyk?: { hl: string; gl: string; ceid: string } };
export const NEWS_LANG_PL = { hl: "pl", gl: "PL", ceid: "PL:pl" } as const;

// Adres z lekcji: …/rss/search?q=TEMAT%20when%3A7d&hl=pl&gl=PL&ceid=PL:pl (temat zakodowany w adresie).
export function newsRssUrl(temat: string, jezyk: NewsInput["jezyk"] = NEWS_LANG_PL): string {
  const q = encodeURIComponent(`${temat} when:7d`);
  return `https://news.google.com/rss/search?q=${q}&hl=${jezyk.hl}&gl=${jezyk.gl}&ceid=${jezyk.ceid}`;
}

function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}

function xmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? decodeXml(m[1]) : "";
}

// Odczyt elementów <item> z kanału RSS. Pomija wpisy bez tytułu albo bez linku http(s).
export function parseNewsRss(xml: string): NewsItem[] {
  const items: NewsItem[] = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = m[1];
    const serwis = xmlTag(block, "source");
    let tytul = xmlTag(block, "title");
    // Google News dopisuje serwis do tytułu („Tytuł - Serwis”) – serwis pokazujemy osobno.
    if (serwis && tytul.endsWith(` - ${serwis}`)) tytul = tytul.slice(0, -(serwis.length + 3)).trim();
    const link = xmlTag(block, "link");
    const pub = xmlTag(block, "pubDate");
    const date = pub ? new Date(pub) : null;
    if (!tytul || !/^https?:\/\//i.test(link)) continue;
    items.push({ tytul, serwis: serwis || "brak nazwy serwisu", data: date && !Number.isNaN(date.getTime()) ? date.toISOString() : "", link });
  }
  return items;
}

export async function getNews({ temat, ile = 3, jezyk = NEWS_LANG_PL }: NewsInput, options: ApiOptions = {}): Promise<NewsResult> {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? API_TIMEOUT_MS);
  let xml: string;
  try {
    const response = await doFetch(newsRssUrl(temat, jezyk), { headers: { Accept: "application/rss+xml, application/xml" }, signal: controller.signal });
    if (!response.ok) return fail(UNAVAILABLE("Google News"), options);
    xml = await response.text();
  } catch {
    return fail(controller.signal.aborted ? SOURCE_TIMEOUT("Google News") : UNAVAILABLE("Google News"), options);
  } finally {
    clearTimeout(timer);
  }
  if (!/<rss\b|<channel\b/i.test(xml)) return fail(UNAVAILABLE("Google News"), options);
  const wiadomosci = parseNewsRss(xml)
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""))
    .slice(0, ile);
  return { ok: true, temat, wiadomosci, zrodlo: "Google News", pobrano: nowLabel(options) };
}
