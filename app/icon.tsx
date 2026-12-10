import { ImageResponse } from "next/og";
import { BRAND_INK, BRAND_YELLOW } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: favicon – żółty kwadrat z czarną literą A, jak logo Amber (plik specjalny app/icon).
// Ten sam obraz służy jako ikona w manifeście (dodanie do ekranu telefonu).
export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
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
          fontSize: 360,
          fontWeight: 700,
          letterSpacing: -10,
          paddingTop: 30,
        }}
      >
        A
      </div>
    ),
    { ...size },
  );
}
