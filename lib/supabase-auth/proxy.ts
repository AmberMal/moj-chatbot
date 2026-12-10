// Lekcja 7: odświeżanie sesji Supabase w proxy.ts (przed każdą stroną i endpointem).
// Proxy to tylko pierwsza linia obrony: przenosi niezalogowanych na /login.
// Tożsamość i tak sprawdza każda strona i każdy endpoint (lib/auth.ts).
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAuthConfig } from "./config";
import { LOGIN_PATH, safeNextPath } from "../amber-auth-redirect";

export const LOGIN_PAGE = LOGIN_PATH;

// Strony dostępne bez logowania. Endpointy (/api) nie są przekierowywane – same zwracają 401.
// Lekcja 7, Warsztat 3: trasy logowania przez Google (/auth/google, /auth/callback) – też bez logowania.
// Lekcja 11: tylko dokładnie „/” – wszystkie pozostałe strony nadal wymagają logowania.
export function isPublicPath(pathname: string): boolean {
  return (
    // Lekcja 11, Warsztat 1: „/” – niezalogowana osoba widzi stronę powitalną (app/page.tsx sam decyduje: czat albo strona powitalna).
    pathname === "/" ||
    // Lekcja 11, Warsztat 1 (Standard): 15-sekundowa rolka – bez logowania, bez danych.
    pathname === "/rolka" ||
    // Lekcja 11, Warsztat 3: pliki wykończenia (ikona, podgląd linku, manifest) – komunikatory i telefon pobierają je bez logowania.
    pathname === "/icon" ||
    pathname === "/apple-icon" ||
    pathname === "/opengraph-image" ||
    pathname === "/manifest.webmanifest" ||
    pathname === LOGIN_PAGE ||
    pathname.startsWith(`${LOGIN_PAGE}/`) ||
    pathname.startsWith("/api/") ||
    pathname === "/auth/google" ||
    pathname === "/auth/callback"
  );
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = getSupabaseAuthConfig();
  const pathname = request.nextUrl.pathname;

  let loggedIn = false;
  if (config) {
    const supabase = createServerClient(config.url, config.key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    });
    // Weryfikacja tokenu (podpis i ważność) – nie samo odczytanie ciasteczka.
    const { data } = await supabase.auth.getClaims();
    loggedIn = Boolean(data?.claims?.sub);
  }

  if (!loggedIn && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = LOGIN_PAGE;
    url.search = "";
    // Standard: zapamiętujemy, dokąd ktoś chciał wejść (tylko adres wewnątrz aplikacji).
    const next = safeNextPath(`${pathname}${request.nextUrl.search}`);
    if (next && next !== "/") url.searchParams.set("next", next);
    const redirect = NextResponse.redirect(url);
    // Zachowujemy ciasteczka ustawione przy odświeżaniu (np. usunięcie wygasłej sesji).
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }
  // Ważne: zwracamy obiekt `response` z setAll – inny obiekt wylogowałby użytkownika.
  return response;
}
