import { ImageResponse } from "next/og";
import { BRAND_INK, BRAND_YELLOW } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: ikona na ekranie głównym iPhone'a (plik specjalny app/apple-icon), 180×180.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: BRAND_YELLOW, color: BRAND_INK, fontSize: 128, paddingTop: 10 }}>
        A
      </div>
    ),
    { ...size },
  );
}
