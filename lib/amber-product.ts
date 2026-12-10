// Lekcja 11, Warsztat 1: dane produktu z PRODUKT.md używane w kilku miejscach
// (strona powitalna i gotowy przykład w czacie). Bez importów – plik działa w przeglądarce i w testach.
export const PRODUCT_NAME = "Amber";
export const PRODUCT_COMPANY = "Amber Security Systems Ltd";
// Przykładowe pytanie z PRODUKT.md – po zalogowaniu czeka w czacie jako gotowy przykład do kliknięcia.
export const EXAMPLE_QUESTION = "Ile kosztuje instalacja bezprzewodowego alarmu?";
// Krótka odpowiedź do animacji na stronie powitalnej – wyłącznie fakty z bazy wiedzy firmy (lib/amber-instructions.ts).
export const EXAMPLE_ANSWER =
  "Instalacja bezprzewodowego alarmu kosztuje od £666 + VAT. Ostateczna cena zależy od obiektu, rodzaju systemu i Twoich wymagań.";
// Adres rejestracji: strona logowania od razu na zakładce „Załóż konto”.
export const SIGNUP_PATH = "/login?konto=nowe";
export const LOGIN_PAGE_PATH = "/login";

// Hasło ze strony powitalnej (nagłówek) – także w rolce. Lekcja 11, W1 Dla szybkich: hasło wybrane przez właścicielkę z kilku wersji.
export const PRODUCT_SLOGAN = "Pomoc w sprawie alarmu, o każdej porze.";

// Lekcja 11, Warsztat 1 (Standard): adres aplikacji do pokazania w rolce – bez „https://” i końcowego „/”.
// Tylko poprawny adres http(s); inaczej null (rolka pokaże samą nazwę).
export function displaySiteUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.host}${url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "")}`;
  } catch {
    return null;
  }
}

// Lekcja 11, Warsztat 3: adres bazowy dla metadataBase (pełne adresy obrazka podglądu linku). Tylko https/http.
export function siteUrlBase(raw: string | undefined | null): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? new URL(url.origin) : null;
  } catch {
    return null;
  }
}

// Kolory do ikony, podglądu linku i manifestu (te same co strona powitalna).
export const BRAND_YELLOW = "#f0c143";
export const BRAND_NAVY = "#1f2d3d";
export const BRAND_INK = "#111111";
