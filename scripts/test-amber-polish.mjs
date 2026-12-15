// Lekcja 11, Warsztat 3: wykończenie – favicon, podgląd linku, manifest, motyw jasny/ciemny, wspólne zasady wyglądu.
// Uruchamianie: node --experimental-strip-types scripts/test-amber-polish.mjs
import { existsSync, readFileSync } from "node:fs";
import { siteUrlBase, displaySiteUrl, PRODUCT_SLOGAN } from "../lib/amber-product.ts";

let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { if (cond) { ok++; console.log(`✅ ${name}`); } else { bad++; console.log(`❌ NIE: ${name} ${extra}`); } };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const has = (p) => existsSync(new URL(`../${p}`, import.meta.url));

console.log("\n=== 1. Cztery elementy ===");
check("Favicon: app/icon.tsx (ImageResponse) + własny app/favicon.ico (Safari szuka /favicon.ico)", has("app/icon.tsx") && read("app/icon.tsx").includes("ImageResponse") && has("app/favicon.ico") && readFileSync(new URL("../app/favicon.ico", import.meta.url)).subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])));
check("Ikona iPhone: app/apple-icon.tsx 180×180", read("app/apple-icon.tsx").includes("width: 180, height: 180"));
const og = read("app/opengraph-image.tsx");
check("Podgląd linku: app/opengraph-image.tsx 1200×630 z nazwą i hasłem, alt", og.includes("width: 1200, height: 630") && og.includes("PRODUCT_SLOGAN") && og.includes("export const alt"));
const layout = read("app/layout.tsx");
check("metadataBase z NEXT_PUBLIC_SITE_URL; tytuł i opis strony", layout.includes("siteUrlBase(process.env.NEXT_PUBLIC_SITE_URL)") && layout.includes("metadataBase: base") && layout.includes("description:"));
check("siteUrlBase: https → origin, zły adres → null", siteUrlBase("https://amber-chatbot-tau.vercel.app/x")?.href === "https://amber-chatbot-tau.vercel.app/" && siteUrlBase("ftp://x") === null && siteUrlBase(undefined) === null && siteUrlBase("zle") === null);
check("displaySiteUrl do podglądu: sama domena", displaySiteUrl("https://amber-chatbot-tau.vercel.app") === "amber-chatbot-tau.vercel.app");
const manifest = read("app/manifest.ts");
check("Manifest: nazwa, krótka nazwa, start_url, kolory, ikona; bez trybu offline", ["name:", "short_name:", 'start_url: "/"', "background_color:", "theme_color:", 'src: "/icon"'].every((k) => manifest.includes(k)) && !/serviceWorker|workbox|navigator\./i.test(manifest));
check("Hasło w podglądzie = hasło strony powitalnej", PRODUCT_SLOGAN === "Pomoc w sprawie alarmu, o każdej porze.");

check("Gruba czcionka logo w obrazkach (plik w projekcie + licencja), podgląd i ikony jej używają",
  has("assets/fonts/DejaVuSansCondensed-Bold.ttf") && has("assets/fonts/DejaVu-LICENSE.txt") && has("assets/fonts/Geist-Regular.ttf") &&
  ["app/opengraph-image.tsx", "app/icon.tsx", "app/apple-icon.tsx"].every((f) => read(f).includes("fonts: await ogFonts()") && read(f).includes("LOGO_FONT")));

console.log("\n=== 1b. Dla szybkich: wykończenie w stylu Amber ===");
check("Ikony: żółty kwadrat z grubym A, bez obwódki (decyzja właścicielki 15.12)", read("app/icon.tsx").includes("background: BRAND_YELLOW") && !read("app/icon.tsx").includes("BRAND_NAVY") && !read("app/apple-icon.tsx").includes("BRAND_NAVY"));
check("Podgląd linku: hasło + przykładowa rozmowa (pytanie i odpowiedź jak na stronie powitalnej)", og.includes("{PRODUCT_SLOGAN}") && og.includes("{EXAMPLE_QUESTION}") && og.includes("{EXAMPLE_ANSWER}") && og.includes("PRZYKŁAD"));
check("Motyw ciemny: ciemnobursztynowe napisy z wcześniejszych lekcji mają jaśniejsze odpowiedniki", /html\[data-theme="dark"\] \.tool-label[\s\S]*color: var\(--link\)/.test(read("app/globals.css")) && read("app/globals.css").includes('html[data-theme="dark"] .card-error'));

console.log("\n=== 2. Motyw jasny / ciemny ===");
const toggle = read("app/theme-toggle.tsx");
check("Przełącznik na każdej stronie (w layout)", layout.includes("<ThemeToggle />") && toggle.startsWith('"use client"'));
check("Wybór zostaje po odświeżeniu (localStorage, ten sam klucz w skrypcie i przełączniku)", toggle.includes('THEME_KEY = "amber-motyw"') && layout.includes('localStorage.getItem("amber-motyw")'));
check("Bez mignięcia: skrypt w <head> ustawia data-theme przed wyświetleniem; suppressHydrationWarning", layout.includes("<head>") && layout.includes("dataset.theme") && layout.includes("suppressHydrationWarning"));
check("Przełącznik ma opis dla czytników ekranu", toggle.includes("aria-label="));
const css = read("app/globals.css");
check("Tryb ciemny: te same zmienne, inne wartości", /html\[data-theme="dark"\] \{[\s\S]*--bg:[\s\S]*--surface:[\s\S]*--ink:/.test(css));

console.log("\n=== 3. Wspólne zasady (przegląd projektanta) ===");
check("Jedna skala odstępów i tekstu jako zmienne", ["--space-1", "--space-6", "--text-sm", "--text-2xl", "--radius-control", "--btn-primary-bg"].every((v) => css.includes(`${v}:`)));
check("Jeden wygląd przycisku głównego (granat) – czat, logowanie, misje, triage", /\.composer button, \.auth-submit[\s\S]*background: var\(--btn-primary-bg\)/.test(css));
const rootEnd = css.indexOf("}");
const rest = css.slice(rootEnd);
check("Tła #fff na sztywno zamienione na zmienne (działają w trybie ciemnym)", !/background(?:-color)?:\s*#fff(?:fff)?\b/i.test(rest), (rest.match(/background(?:-color)?:\s*#fff(?:fff)?\b/gi) ?? []).length + " zostało");

console.log("\n=== 4. Dostęp bez zmian ===");
const proxy = read("lib/supabase-auth/proxy.ts");
check("Publiczne tylko pliki wykończenia (dokładne adresy), reszta nadal z logowaniem", ['pathname === "/icon"', 'pathname === "/apple-icon"', 'pathname === "/opengraph-image"', 'pathname === "/manifest.webmanifest"'].every((k) => proxy.includes(k)) && !/startsWith\("\/(icon|opengraph|manifest)/.test(proxy));
check("Wykończenie nie czyta bazy ani modelu", !/supabase|openrouter|getCurrentUser/i.test(read("app/icon.tsx") + og + manifest + toggle));

console.log(`\nWynik: ${ok} zaliczonych, ${bad} niezaliczonych.`);
if (bad) process.exitCode = 1;
