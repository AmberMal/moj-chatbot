import { ImageResponse } from "next/og";
import { LOGO_FONT, ogFonts } from "../lib/amber-og-fonts";
import { BRAND_INK, BRAND_NAVY, BRAND_YELLOW } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: favicon – żółty kwadrat z czarną literą A, jak logo Amber (plik specjalny app/icon). W3 Dla szybkich: granatowa obwódka.
// Ten sam obraz służy jako ikona w manifeście (dodanie do ekranu telefonu).
export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default async function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: BRAND_YELLOW,
          color: BRAND_INK,
          // W3 Dla szybkich: granatowa obwódka – jak granat strony; ikona widoczna na jasnym i ciemnym tle telefonu.
          border: `28px solid ${BRAND_NAVY}`,
          fontSize: 330,
          fontFamily: LOGO_FONT,
          fontWeight: 700,
          letterSpacing: -10,
          paddingTop: 10,
        }}
      >
        A
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
