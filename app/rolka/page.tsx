import type { Metadata } from "next";
import { displaySiteUrl } from "../../lib/amber-product";
import Reel from "./reel";

// Lekcja 11, Warsztat 1 (Standard): 15-sekundowa rolka do nagrania i wysłania razem z linkiem.
// Dostępna bez logowania (lista stron publicznych w proxy), nie czyta bazy, nie wywołuje modelu i nie ma do niej linku w menu.
export const metadata: Metadata = {
  title: "Amber – rolka",
  robots: { index: false },
};

export default function RolkaPage() {
  // Adres aplikacji ze zmiennej NEXT_PUBLIC_SITE_URL; bez niej rolka pokazuje samą nazwę.
  const siteUrl = displaySiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
  return <Reel siteUrl={siteUrl} />;
}
