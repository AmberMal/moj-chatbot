import { ImageResponse } from "next/og";
import { LOGO_FONT, ogFonts } from "../lib/amber-og-fonts";
import { BRAND_INK, BRAND_NAVY, BRAND_YELLOW } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: ikona na ekranie głównym iPhone'a (plik specjalny app/apple-icon), 180×180.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default async function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: BRAND_YELLOW, color: BRAND_INK, border: `10px solid ${BRAND_NAVY}`, fontSize: 116, fontFamily: LOGO_FONT, fontWeight: 700, paddingTop: 4 }}>
        A
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
