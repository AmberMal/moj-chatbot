import { ImageResponse } from "next/og";
import { LOGO_FONT, TEXT_FONT, ogFonts } from "../lib/amber-og-fonts";
import { BRAND_INK, BRAND_NAVY, BRAND_YELLOW, EXAMPLE_ANSWER, EXAMPLE_QUESTION, PRODUCT_COMPANY, PRODUCT_NAME, PRODUCT_SLOGAN, displaySiteUrl } from "../lib/amber-product";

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
        {/* W3 Dla szybkich: po lewej logo i hasło, po prawej przykładowa rozmowa (jak na stronie powitalnej) */}
        <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 70px", gap: 50 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 560 }}>
            <div style={{ display: "flex" }}>
              <div style={{ display: "flex", background: BRAND_YELLOW, color: BRAND_INK, fontFamily: LOGO_FONT, fontWeight: 700, fontSize: 68, letterSpacing: 3, padding: "8px 30px 4px" }}>AMBER</div>
            </div>
            <div style={{ display: "flex", marginTop: 36, fontSize: 56, lineHeight: 1.1 }}>{PRODUCT_SLOGAN}</div>
            <div style={{ display: "flex", width: 120, height: 9, marginTop: 28, borderRadius: 5, background: BRAND_YELLOW }} />
            <div style={{ display: "flex", marginTop: 26, fontSize: 26, color: "#5b6573" }}>Asystent {PRODUCT_COMPANY}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 16, padding: "34px 26px 26px", border: "2px solid #ece9e2", borderRadius: 24, background: "#ffffff", boxShadow: "0 18px 50px rgba(31,45,61,0.12)", position: "relative" }}>
            <div style={{ display: "flex", position: "absolute", top: -18, left: 160, background: BRAND_YELLOW, color: BRAND_INK, fontSize: 18, padding: "4px 14px", borderRadius: 999 }}>PRZYKŁAD</div>
            <div style={{ display: "flex", alignSelf: "flex-end", maxWidth: 400, background: BRAND_NAVY, color: "#ffffff", fontSize: 24, lineHeight: 1.35, padding: "14px 18px", borderRadius: 18 }}>{EXAMPLE_QUESTION}</div>
            <div style={{ display: "flex", alignSelf: "flex-start", maxWidth: 420, background: "#f4f3ef", color: "#2d3540", fontSize: 24, lineHeight: 1.35, padding: "14px 18px", borderRadius: 18 }}>{EXAMPLE_ANSWER}</div>
          </div>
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
