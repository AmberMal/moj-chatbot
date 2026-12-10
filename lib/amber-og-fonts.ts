// Lekcja 11, Warsztat 3: czcionki do obrazków (ikona, podgląd linku) – z folderu assets/fonts (opis i licencje: README.md).
// Tylko serwer (odczyt pliku przy budowaniu obrazka).
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const LOGO_FONT = "AmberLogo";
export const TEXT_FONT = "AmberText";

export async function ogFonts() {
  const [logo, text] = await Promise.all([
    readFile(join(process.cwd(), "assets/fonts/DejaVuSansCondensed-Bold.ttf")),
    readFile(join(process.cwd(), "assets/fonts/Geist-Regular.ttf")),
  ]);
  return [
    { name: LOGO_FONT, data: logo, style: "normal" as const, weight: 700 as const },
    { name: TEXT_FONT, data: text, style: "normal" as const, weight: 400 as const },
  ];
}
