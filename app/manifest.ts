import type { MetadataRoute } from "next";
import { BRAND_YELLOW, PRODUCT_COMPANY, PRODUCT_NAME, PRODUCT_SLOGAN } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: manifest aplikacji (plik specjalny app/manifest) – nazwa, krótka nazwa, adres startowy,
// kolory i ikona. Tylko opis aplikacji – bez trybu offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${PRODUCT_NAME} – asystent ${PRODUCT_COMPANY}`,
    short_name: PRODUCT_NAME,
    description: PRODUCT_SLOGAN,
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: BRAND_YELLOW,
    lang: "pl",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
