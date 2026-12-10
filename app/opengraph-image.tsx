import { ImageResponse } from "next/og";
import { LOGO_FONT, TEXT_FONT, ogFonts } from "../lib/amber-og-fonts";
import { BRAND_INK, BRAND_NAVY, BRAND_YELLOW, PRODUCT_COMPANY, PRODUCT_NAME, PRODUCT_SLOGAN, displaySiteUrl } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: obraz podglądu linku (plik specjalny app/opengraph-image), 1200×630,
// w stylu strony powitalnej: biel, logo AMBER, hasło, żółta kreska, granatowy pasek z adresem.
export const alt = `${PRODUCT_NAME} – ${PRODUCT_SLOGAN}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  const url = displaySiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", color: "#2d3540", fontFamily: TEXT_FONT }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 90px" }}>
          <div style={{ display: "flex" }}>
            <div style={{ display: "flex", background: BRAND_YELLOW, color: BRAND_INK, fontFamily: LOGO_FONT, fontWeight: 700, fontSize: 76, letterSpacing: 3, padding: "10px 34px 6px" }}>AMBER</div>
          </div>
          <div style={{ display: "flex", marginTop: 46, fontSize: 70, lineHeight: 1.1, maxWidth: 980 }}>{PRODUCT_SLOGAN}</div>
          <div style={{ display: "flex", width: 140, height: 10, marginTop: 34, borderRadius: 5, background: BRAND_YELLOW }} />
          <div style={{ display: "flex", marginTop: 34, fontSize: 32, color: "#5b6573" }}>Asystent {PRODUCT_COMPANY} · alarmy, CCTV, ochrona przeciwpożarowa</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: 90, padding: "0 90px", background: BRAND_NAVY, color: "#ffffff", fontSize: 30 }}>
          <span>{url ?? PRODUCT_NAME}</span>
          <span style={{ color: BRAND_YELLOW }}>Zacznij za darmo →</span>
        </div>
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
